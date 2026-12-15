import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { getShopeeSandboxConfig } from "@/modules/omnichannel/shopee/config";
import { createShopeeState } from "@/modules/omnichannel/shopee/state";

export const runtime = "nodejs";

const AUTH_URL = "https://open.test-stable.shopee.com/auth";
export async function POST(request: Request) {
  const config = getShopeeSandboxConfig();
  if (!config) return Response.json({ error: "shopee_setup_incomplete" }, { status: 503 });

  const authorization = request.headers.get("authorization") ?? "";
  const idToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!idToken) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const identity = await verifyFirebaseIdToken(idToken);
    const userSnapshot = await getAdminDb().collection("users").doc(identity.uid).get();
    const user = userSnapshot.data();
    if (!userSnapshot.exists || user?.status !== "active" || typeof user.companyId !== "string" || !user.companyId) {
      return Response.json({ error: "workspace_unavailable" }, { status: 403 });
    }

    const state = createShopeeState(identity.uid, user.companyId, config.partnerKey);
    const authUrl = new URL(AUTH_URL);
    authUrl.searchParams.set("partner_id", config.partnerId);
    authUrl.searchParams.set("auth_type", "seller");
    authUrl.searchParams.set("redirect_uri", config.redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("state", state);
    return Response.json({ url: authUrl.toString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
