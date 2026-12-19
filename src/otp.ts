export function extractOtpCode(subject: string = "", text: string = ""): string | null {
  const combined = `${subject}\n${text}`;

  // 1. Direct keyword + code patterns (e.g. "OTP: 482910", "verification code is 201511")
  const contextualMatch = combined.match(
    /(?:otp|code|verification|verify|pin|security)[\s:,-]*(?:is[\s:,-]*)?([0-9]{4,8})\b|\b([0-9]{6})\s*(?:is your|verification code|code)/i
  );
  if (contextualMatch) {
    return contextualMatch[1] || contextualMatch[2] || null;
  }

  // 2. Fallback for 6-digit verification / TikTok-style subjects
  if (/tiktok|verify|code|otp|confirm/i.test(subject)) {
    const sixDigit = combined.match(/\b([0-9]{6})\b/);
    if (sixDigit) {
      return sixDigit[1];
    }
  }

  // 3. Secondary fallback for 4-8 digit tokens right after "code" or "otp" words
  const tokenAfterLabel = combined.match(/\b(?:otp|code|pin)\b[^0-9]{0,16}([0-9]{4,8})\b/i);
  if (tokenAfterLabel) {
    return tokenAfterLabel[1];
  }

  return null;
}
