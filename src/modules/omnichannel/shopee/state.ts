import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function signState(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createShopeeState(userId: string, companyId: string, partnerKey: string) {
  const stateData = {
    userId,
    companyId,
    nonce: randomBytes(16).toString("hex"),
    expiresAt: Math.floor(Date.now() / 1000) + 10 * 60,
  };
  const payload = Buffer.from(JSON.stringify(stateData)).toString("base64url");
  return `${payload}.${signState(payload, partnerKey)}`;
}

export function verifyShopeeState(state: string, partnerKey: string) {
  if (state.length > 4096) return null;
  const [payload, signature, extra] = state.split(".");
  if (!payload || !signature || extra) return null;
  const expectedBuffer = Buffer.from(signState(payload, partnerKey));
  const actualBuffer = Buffer.from(signature);
  if (actualBuffer.length !== expectedBuffer.length || !timingSafeEqual(actualBuffer, expectedBuffer)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: unknown; companyId?: unknown; nonce?: unknown; expiresAt?: unknown;
    };
    if (typeof data.userId !== "string" || typeof data.companyId !== "string" || typeof data.nonce !== "string"
      || typeof data.expiresAt !== "number" || data.expiresAt < Math.floor(Date.now() / 1000)) return null;
    return data as { userId: string; companyId: string; nonce: string; expiresAt: number };
  } catch { return null; }
}
