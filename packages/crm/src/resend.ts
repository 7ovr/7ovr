import type { AlertTransport } from "@/owner-alerts";

export function resend(key: string): AlertTransport {
  if (!key?.trim()) throw new Error("Missing Resend API key");
  return async (message, { idempotencyKey, signal }) => {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal,
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(message),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && typeof data?.id === "string" && data.id)
      return { status: "accepted", id: data.id };
    if (
      response.status === 429 &&
      ["daily_quota_exceeded", "monthly_quota_exceeded"].includes(data?.name)
    )
      return { status: "failed", category: "quota" };
    if (response.status === 409 && data?.name !== "concurrent_idempotent_requests")
      return { status: "failed", category: "uncertain" };
    if (response.ok || response.status >= 500 || [408, 409, 429].includes(response.status)) {
      const header = response.headers.get("retry-after");
      const seconds = Number(header);
      const delay =
        header && !Number.isFinite(seconds) ? Date.parse(header) - Date.now() : seconds * 1000;
      return { status: "retry", retryAfterMs: Number.isFinite(delay) ? Math.max(0, delay) : 0 };
    }
    return { status: "failed", category: "rejected" };
  };
}
