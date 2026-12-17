import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";

export const runtime = "nodejs";

export async function GET(request: Request) {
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

    const snapshot = await db.collection("omnichannel_shopee_tokens")
      .where("companyId", "==", user.companyId)
      .get();
    const shops = snapshot.docs.map((entry) => {
      const data = entry.data();
      const updatedAt = data.updatedAt && typeof data.updatedAt.toDate === "function"
        ? data.updatedAt.toDate().toISOString()
        : null;
      return {
        shopId: String(data.shopId ?? ""),
        environment: data.environment === "live" ? "live" : "sandbox",
        updatedAt,
      };
    });
    return Response.json({ shops }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "invalid_session" }, { status: 401 });
  }
}
