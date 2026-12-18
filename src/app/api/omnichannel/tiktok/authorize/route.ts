import { createHash, randomBytes } from "node:crypto";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getTikTokShopConfig } from "@/modules/omnichannel/tiktok/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const config = getTikTokShopConfig();
  if (!config) return Response.json({ error: "tiktok_setup_incomplete" }, { status: 503 });
  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const db = getAdminDb();
    const userSnapshot = await db.collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }

    const state = randomBytes(32).toString("base64url");
    const stateHash = createHash("sha256").update(state).digest("hex");
    await db.collection("omnichannel_tiktok_oauth_states").doc(stateHash).create({
      userId: identity.uid,
      companyId: user.companyId,
      expiresAt: Date.now() + 10 * 60 * 1000,
      createdAt: new Date(),
    });

    const url = new URL(config.authorizationUrl);
    url.searchParams.set("state", state);
    return Response.json({ url: url.toString() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof Error && error.message.includes("ALREADY_EXISTS")) {
      return Response.json({ error: "authorization_start_failed" }, { status: 503 });
    }
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
