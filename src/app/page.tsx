"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  Mail,
  KeyRound,
  Copy,
  Check,
  Plus,
  Send,
  RefreshCw,
  Search,
  Trash2,
  Shield,
  X,
  UserCheck,
} from "lucide-react";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "https://jmail-worker.YOUR_SUBDOMAIN.workers.dev";
const MAIL_DOMAIN = process.env.NEXT_PUBLIC_MAIL_DOMAIN || "jmail.uk";

interface AliasItem {
  id: string;
  full_address: string;
  label?: string | null;
  is_active: number;
  created_at: number;
}

interface MessageItem {
  id: string;
  alias_id: string;
  sender_name: string | null;
  sender_email: string;
  subject: string | null;
  snippet: string | null;
  body_text: string | null;
  detected_otp: string | null;
  is_read: number;
  received_at: number;
}

export default function JMailApp() {
  const [userId, setUserId] = useState<string>("user001");
  const [tab, setTab] = useState<"inbox" | "otp" | "aliases">("inbox");

  const [aliases, setAliases] = useState<AliasItem[]>([]);
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [selectedAlias, setSelectedAlias] = useState<string>("ALL");
  const [search, setSearch] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const [prefix, setPrefix] = useState<string>("");
  const [label, setLabel] = useState<string>("");
  const [statusMsg, setStatusMsg] = useState<string>("");

  const [transferOpen, setTransferOpen] = useState<boolean>(false);
  const [transferAliasId, setTransferAliasId] = useState<string>("");
  const [buyerEmail, setBuyerEmail] = useState<string>("");
  const [includeHistory, setIncludeHistory] = useState<boolean>(false);
  const [transferFeedback, setTransferFeedback] = useState<string>("");

  const [activeMail, setActiveMail] = useState<MessageItem | null>(null);

  const [adminOpen, setAdminOpen] = useState<boolean>(false);
  const [adminKey, setAdminKey] = useState<string>("");
  const [adminStats, setAdminStats] = useState<{
    totalUsers: number;
    totalAliases: number;
    totalMessages: number;
  } | null>(null);

  const loadWorkspace = useCallback(async () => {
    setRefreshing(true);
    try {
      const [aRes, mRes] = await Promise.all([
        fetch(`${API_BASE}/api/aliases?userId=${encodeURIComponent(userId)}`),
        fetch(
          `${API_BASE}/api/messages?userId=${encodeURIComponent(userId)}${
            selectedAlias !== "ALL" ? `&aliasId=${encodeURIComponent(selectedAlias)}` : ""
          }${tab === "otp" ? "&otpOnly=1" : ""}`
        ),
      ]);
      if (aRes.ok) {
        const aJson = await aRes.json();
        setAliases(aJson.aliases || []);
      }
      if (mRes.ok) {
        const mJson = await mRes.json();
        setMessages(mJson.messages || []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setRefreshing(false);
    }
  }, [userId, selectedAlias, tab]);

  useEffect(() => {
    loadWorkspace();
    const interval = setInterval(loadWorkspace, 10000);
    return () => clearInterval(interval);
  }, [loadWorkspace]);

  async function createAddress(e: React.FormEvent) {
    e.preventDefault();
    setStatusMsg("");
    const clean = prefix.trim().toLowerCase().replace(/[^a-z0-9._-]/g, "");
    if (!clean) return;

    const res = await fetch(`${API_BASE}/api/aliases`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, localPart: clean, label: label.trim() || "Account" }),
    });
    const data = await res.json();
    if (res.ok) {
      setPrefix("");
      setLabel("");
      setStatusMsg(`Created: ${data.full_address}`);
      loadWorkspace();
    } else {
      setStatusMsg(data.error || "Could not create address");
    }
  }

  async function submitTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (!transferAliasId || !buyerEmail.trim()) return;
    setTransferFeedback("Processing transfer...");

    const res = await fetch(`${API_BASE}/api/aliases/transfer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        aliasId: transferAliasId,
        fromUserId: userId,
        toUserEmail: buyerEmail.trim().toLowerCase(),
        transferMessages: includeHistory,
      }),
    });

    if (res.ok) {
      setTransferFeedback("Address transferred successfully!");
      setBuyerEmail("");
      setTimeout(() => {
        setTransferOpen(false);
        setTransferFeedback("");
        loadWorkspace();
      }, 900);
    } else {
      setTransferFeedback("Transfer failed. Verify ownership & email.");
    }
  }

  async function deleteMail(id: string) {
    await fetch(`${API_BASE}/api/messages/${id}?userId=${encodeURIComponent(userId)}`, {
      method: "DELETE",
    });
    if (activeMail?.id === id) setActiveMail(null);
    loadWorkspace();
  }

  function copyOtp(id: string, otp: string) {
    navigator.clipboard.writeText(otp);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  }

  function copyAddress(addr: string) {
    navigator.clipboard.writeText(addr);
    setCopiedAddr(addr);
    setTimeout(() => setCopiedAddr(null), 1500);
  }

  async function unlockAdmin(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch(`${API_BASE}/api/admin/overview`, {
      headers: { "x-admin-key": adminKey },
    });
    if (res.ok) {
      const data = await res.json();
      setAdminStats({
        totalUsers: data.totalUsers,
        totalAliases: data.totalAliases,
        totalMessages: data.totalMessages,
      });
    }
  }

  const visibleMessages = messages.filter((m) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (m.subject || "").toLowerCase().includes(q) ||
      (m.sender_email || "").toLowerCase().includes(q) ||
      (m.detected_otp || "").toLowerCase().includes(q) ||
      (m.snippet || "").toLowerCase().includes(q)
    );
  });

  const otpTotal = messages.filter((m) => Boolean(m.detected_otp)).length;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 font-bold text-white shadow">
              JM
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-wide">JMail</span>
                <span className="rounded-full border border-blue-800 bg-blue-950 px-2 py-0.5 text-[10px] font-semibold text-blue-300">
                  @{MAIL_DOMAIN}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Alias & Verification Inbox</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setTransferAliasId(aliases[0]?.id || "");
                setTransferOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
            >
              <Send className="h-3.5 w-3.5" /> Transfer
            </button>

            <button
              onClick={() => setAdminOpen(true)}
              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
              title="Admin Panel"
            >
              <Shield className="h-4 w-4" />
            </button>

            <button
              onClick={loadWorkspace}
              className="rounded-xl border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:bg-slate-800"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <UserCheck className="h-4 w-4 text-blue-700" />
            <span>Active Workspace ID:</span>
          </div>
          <input
            value={userId}
            onChange={(e) => setUserId(e.target.value.trim() || "user001")}
            className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-900 focus:border-blue-600 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Email Aliases</p>
            <p className="mt-1 text-2xl font-bold text-slate-950">{aliases.length}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Total Emails</p>
            <p className="mt-1 text-2xl font-bold text-blue-950">{messages.length}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">OTP Detected</p>
            <p className="mt-1 text-2xl font-bold text-blue-600">{otpTotal}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500">Domain</p>
            <p className="mt-1 truncate text-lg font-bold text-slate-900">{MAIL_DOMAIN}</p>
          </div>
        </div>

        <form
          onSubmit={createAddress}
          className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-12"
        >
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-3 sm:col-span-5">
            <input
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
              placeholder="user001"
              className="w-full bg-transparent py-2 text-sm font-semibold text-slate-900 focus:outline-none"
            />
            <span className="text-xs font-medium text-slate-500">@{MAIL_DOMAIN}</span>
          </div>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Note / Account tag (optional)"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none sm:col-span-4"
          />
          <button
            type="submit"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-900 sm:col-span-3"
          >
            <Plus className="h-4 w-4" /> Create Address
          </button>
          {statusMsg && (
            <p className="text-xs font-semibold text-blue-700 sm:col-span-12">{statusMsg}</p>
          )}
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
            <button
              onClick={() => setTab("inbox")}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === "inbox" ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Mail className="h-3.5 w-3.5" /> Inbox
            </button>
            <button
              onClick={() => setTab("otp")}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === "otp" ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" /> OTPs
            </button>
            <button
              onClick={() => setTab("aliases")}
              className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === "aliases" ? "bg-slate-950 text-white" : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              My Addresses ({aliases.length})
            </button>
          </div>

          <div className="flex flex-1 flex-wrap items-center justify-end gap-2 sm:max-w-md">
            <div className="relative min-w-[150px] flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search OTP or sender..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs focus:border-blue-600 focus:outline-none"
              />
            </div>
            <select
              value={selectedAlias}
              onChange={(e) => setSelectedAlias(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="ALL">All Aliases</option>
              {aliases.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.full_address}
                </option>
              ))}
            </select>
          </div>
        </div>

        {tab === "aliases" ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {aliases.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 md:col-span-2">
                Koi email alias nahi bana. Upar apna pehla <b>@{MAIL_DOMAIN}</b> address banayein.
              </div>
            ) : (
              aliases.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-950">{item.full_address}</p>
                    <p className="text-xs text-slate-500">{item.label || "Account"}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => copyAddress(item.full_address)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedAddr === item.full_address ? "Copied" : "Copy"}
                    </button>
                    <button
                      onClick={() => {
                        setTransferAliasId(item.id);
                        setTransferOpen(true);
                      }}
                      className="rounded-lg bg-blue-950 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
                    >
                      Transfer
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleMessages.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 shadow-sm">
                Abhi koi email nahi aayi. Jab <b>@{MAIL_DOMAIN}</b> address par asli email aayegi to yahan show hogi.
              </div>
            ) : (
              visibleMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-blue-950">
                        {msg.sender_name || msg.sender_email}
                      </span>
                      <span className="text-[11px] text-slate-400">&lt;{msg.sender_email}&gt;</span>
                      <span className="text-[11px] text-slate-400">
                        • {new Date(msg.received_at).toLocaleString()}
                      </span>
                    </div>
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {msg.subject || "(No Subject)"}
                    </p>
                    <p className="truncate text-xs text-slate-500">{msg.snippet}</p>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    {msg.detected_otp && (
                      <button
                        onClick={() => copyOtp(msg.id, msg.detected_otp!)}
                        className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3.5 w-3.5" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" /> OTP: {msg.detected_otp}
                          </>
                        )}
                      </button>
                    )}
                    <button
                      onClick={() => setActiveMail(msg)}
                      className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Read
                    </button>
                    <button
                      onClick={() => deleteMail(msg.id)}
                      className="rounded-xl border border-slate-200 p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                      title="Delete Email"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {transferOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-950">Transfer Address to Buyer</h2>
              <button onClick={() => setTransferOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={submitTransfer} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-600">Select Address</label>
                <select
                  value={transferAliasId}
                  onChange={(e) => setTransferAliasId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium"
                >
                  {aliases.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.full_address}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600">Buyer Email</label>
                <input
                  type="email"
                  required
                  value={buyerEmail}
                  onChange={(e) => setBuyerEmail(e.target.value)}
                  placeholder="buyer@example.com"
                  className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
                />
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={includeHistory}
                  onChange={(e) => setIncludeHistory(e.target.checked)}
                />
                Transfer old emails too
              </label>
              {transferFeedback && (
                <p className="text-xs font-semibold text-blue-700">{transferFeedback}</p>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-blue-950 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  Transfer Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeMail && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-950">{activeMail.subject}</h3>
                <p className="text-xs text-slate-500">From: {activeMail.sender_email}</p>
              </div>
              <button onClick={() => setActiveMail(null)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">
              {activeMail.body_text || activeMail.snippet}
            </div>
          </div>
        </div>
      )}

      {adminOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-bold text-slate-950">Admin Overview</h2>
              <button onClick={() => setAdminOpen(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={unlockAdmin} className="mt-4 space-y-3">
              <input
                type="password"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder="Enter ADMIN_KEY"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="w-full rounded-xl bg-slate-950 py-2 text-xs font-semibold text-white"
              >
                Load Stats
              </button>
            </form>
            {adminStats && (
              <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Users</p>
                  <p className="text-lg font-bold">{adminStats.totalUsers}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Aliases</p>
                  <p className="text-lg font-bold">{adminStats.totalAliases}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3">
                  <p className="text-[11px] text-slate-500">Emails</p>
                  <p className="text-lg font-bold">{adminStats.totalMessages}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
