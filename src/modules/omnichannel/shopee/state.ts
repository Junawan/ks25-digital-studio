import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { ShopeeEnvironment } from "./config";

function signState(payload: string, key: string) {
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function createShopeeState(userId: string, companyId: string, environment: ShopeeEnvironment, partnerKey: string) {
  const stateData = {
    userId,
    companyId,
    environment,
    nonce: randomBytes(16).toString("hex"),
    expiresAt: Math.floor(Date.now() / 1000) + 10 * 60,
  };
  const payload = Buffer.from(JSON.stringify(stateData)).toString("base64url");
  return `${payload}.${signState(payload, partnerKey)}`;
}

export function getShopeeStateEnvironment(state: string): ShopeeEnvironment | null {
  if (state.length > 4096) return null;
  const payload = state.split(".")[0];
  if (!payload) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { environment?: unknown };
    // Older in-flight sandbox callbacks did not carry an environment field.
    if (data.environment === undefined) return "sandbox";
    return data.environment === "live" || data.environment === "sandbox" ? data.environment : null;
  } catch { return null; }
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
      userId?: unknown; companyId?: unknown; environment?: unknown; nonce?: unknown; expiresAt?: unknown;
    };
    const environment = data.environment === undefined ? "sandbox" : data.environment;
    if (typeof data.userId !== "string" || typeof data.companyId !== "string"
      || (environment !== "sandbox" && environment !== "live") || typeof data.nonce !== "string"
      || typeof data.expiresAt !== "number" || data.expiresAt < Math.floor(Date.now() / 1000)) return null;
    return { ...data, environment } as { userId: string; companyId: string; environment: ShopeeEnvironment; nonce: string; expiresAt: number };
  } catch { return null; }
}
