import { Hono } from "hono";
import { cors } from "hono/cors";
import PostalMime from "postal-mime";
import { extractOtpCode } from "./otp";

export interface Env {
  DB: D1Database;
  MAIL_DOMAIN: string;
  ADMIN_KEY: string;
}

const app = new Hono<{ Bindings: Env }>();
app.use("/*", cors());

function cleanHtml(html?: string | null): string {
  if (!html) return "";
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*(['"]).*?\1/gi, "")
    .replace(/javascript:/gi, "");
}

app.get("/api/health", (c) =>
  c.json({ ok: true, service: "JMail", domain: c.env.MAIL_DOMAIN || "jmail.uk" })
);

app.get("/api/aliases", async (c) => {
  const userId = c.req.query("userId");
  if (!userId) return c.json({ error: "userId required" }, 400);
  const { results } = await c.env.DB.prepare(
    "SELECT id, full_address, label, is_active, created_at FROM aliases WHERE user_id = ? ORDER BY created_at DESC"
  ).bind(userId).all();
  return c.json({ aliases: results });
});

app.post("/api/aliases", async (c) => {
  const body = await c.req.json<{ userId: string; localPart: string; label?: string }>();
  const cleanLocal = (body.localPart || "").trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
  if (!body.userId || cleanLocal.length < 2) return c.json({ error: "Invalid prefix" }, 400);

  const domain = (c.env.MAIL_DOMAIN || "jmail.uk").toLowerCase();
  const fullAddress = `${cleanLocal}@${domain}`;

  const exists = await c.env.DB.prepare("SELECT id FROM aliases WHERE full_address = ?").bind(fullAddress).first();
  if (exists) return c.json({ error: "Address already exists" }, 409);

  await c.env.DB.prepare(
    "INSERT OR IGNORE INTO users (id, email, password_hash, role, status, created_at) VALUES (?, ?, 'managed', 'user', 'active', ?)"
  ).bind(body.userId, `${body.userId}@jmail.local`, Date.now()).run();

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO aliases (id, user_id, local_part, domain, full_address, label, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)"
  ).bind(id, body.userId, cleanLocal, domain, fullAddress, body.label || "Account", Date.now()).run();

  return c.json({ id, full_address: fullAddress }, 201);
});

app.get("/api/messages", async (c) => {
  const userId = c.req.query("userId");
  const aliasId = c.req.query("aliasId");
  const otpOnly = c.req.query("otpOnly") === "1";
  if (!userId) return c.json({ error: "userId required" }, 400);

  let sql = "SELECT * FROM messages WHERE user_id = ?";
  const params: (string | number)[] = [userId];
  if (aliasId) { sql += " AND alias_id = ?"; params.push(aliasId); }
  if (otpOnly) { sql += " AND detected_otp IS NOT NULL"; }
  sql += " ORDER BY received_at DESC LIMIT 100";

  const { results } = await c.env.DB.prepare(sql).bind(...params).all();
  return c.json({ messages: results });
});

app.delete("/api/messages/:id", async (c) => {
  const id = c.req.param("id");
  const userId = c.req.query("userId");
  if (!userId) return c.json({ error: "userId required" }, 400);
  await c.env.DB.prepare("DELETE FROM messages WHERE id = ? AND user_id = ?").bind(id, userId).run();
  return c.json({ deleted: true });
});

app.post("/api/aliases/transfer", async (c) => {
  const body = await c.req.json<{
    aliasId: string; fromUserId: string; toUserEmail: string; transferMessages?: boolean;
  }>();
  const buyerEmail = (body.toUserEmail || "").trim().toLowerCase();
  if (!body.aliasId || !body.fromUserId || !buyerEmail) return c.json({ error: "Missing fields" }, 400);

  const alias = await c.env.DB.prepare(
    "SELECT id, full_address FROM aliases WHERE id = ? AND user_id = ?"
  ).bind(body.aliasId, body.fromUserId).first<{ id: string; full_address: string }>();
  if (!alias) return c.json({ error: "Alias not owned by user" }, 404);

  let buyer = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(buyerEmail).first<{ id: string }>();
  if (!buyer) {
    const newId = `u_${crypto.randomUUID().slice(0, 8)}`;
    await c.env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, role, status, created_at) VALUES (?, ?, 'transferred', 'user', 'active', ?)"
    ).bind(newId, buyerEmail, Date.now()).run();
    buyer = { id: newId };
  }

  await c.env.DB.prepare("UPDATE aliases SET user_id = ? WHERE id = ?").bind(buyer.id, alias.id).run();
  if (body.transferMessages) {
    await c.env.DB.prepare("UPDATE messages SET user_id = ? WHERE alias_id = ?").bind(buyer.id, alias.id).run();
  }
  await c.env.DB.prepare(
    "INSERT INTO system_logs (id, actor_user_id, action, details, created_at) VALUES (?, ?, 'ALIAS_TRANSFERRED', ?, ?)"
  ).bind(crypto.randomUUID(), body.fromUserId, JSON.stringify({ address: alias.full_address, to: buyerEmail }), Date.now()).run();

  return c.json({ success: true, transferred: alias.full_address });
});

app.get("/api/admin/overview", async (c) => {
  const key = c.req.header("x-admin-key");
  if (!key || key !== c.env.ADMIN_KEY) return c.json({ error: "Unauthorized" }, 401);

  const usersCount = await c.env.DB.prepare("SELECT COUNT(*) as total FROM users").first<{ total: number }>();
  const aliasesCount = await c.env.DB.prepare("SELECT COUNT(*) as total FROM aliases").first<{ total: number }>();
  const msgsCount = await c.env.DB.prepare("SELECT COUNT(*) as total FROM messages").first<{ total: number }>();

  return c.json({
    totalUsers: usersCount?.total || 0,
    totalAliases: aliasesCount?.total || 0,
    totalMessages: msgsCount?.total || 0,
  });
});

async function handleInboundEmail(message: ForwardableEmailMessage, env: Env): Promise<void> {
  const toAddress = message.to.trim().toLowerCase();
  const fromAddress = message.from.trim().toLowerCase();

  const aliasRow = await env.DB.prepare(
    `SELECT a.id, a.user_id, a.is_active, u.status
     FROM aliases a JOIN users u ON u.id = a.user_id WHERE a.full_address = ?`
  ).bind(toAddress).first<{ id: string; user_id: string; is_active: number; status: string }>();

  if (!aliasRow || aliasRow.is_active !== 1 || aliasRow.status !== "active") {
    message.setReject("Mailbox unavailable");
    return;
  }

  const rawBuffer = await new Response(message.raw).arrayBuffer();
  const parsed = await PostalMime.parse(rawBuffer);

  const subject = parsed.subject || message.headers.get("subject") || "(No Subject)";
  const senderName = parsed.from?.name || fromAddress.split("@")[0];
  const bodyText = parsed.text || "";
  const bodyHtmlSanitized = cleanHtml(parsed.html);
  const snippet = (bodyText || bodyHtmlSanitized.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim().slice(0, 140);
  const detectedOtp = extractOtpCode(subject, bodyText || snippet);

  await env.DB.prepare(
    `INSERT INTO messages
     (id, alias_id, user_id, sender_name, sender_email, subject, snippet, body_text, body_html_sanitized, detected_otp, is_read, received_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).bind(
    crypto.randomUUID(), aliasRow.id, aliasRow.user_id, senderName, fromAddress,
    subject, snippet, bodyText, bodyHtmlSanitized, detectedOtp, Date.now()
  ).run();
}

export default { fetch: app.fetch, email: handleInboundEmail };
