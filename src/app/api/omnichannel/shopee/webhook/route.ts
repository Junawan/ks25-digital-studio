import { createHmac, createHash, timingSafeEqual } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { getShopeeEnvironmentConfig, type ShopeeEnvironment } from "@/modules/omnichannel/shopee/config";

export const runtime = "nodejs";

type ShopeePush = {
  code?: unknown;
  shop_id?: unknown;
  timestamp?: unknown;
  data?: Record<string, unknown>;
};

const pushLabels: Record<number, { title: string; message: (data: Record<string, unknown>) => string }> = {
  1: { title: "Toko Shopee terhubung", message: () => "Shopee mengirim pembaruan otorisasi toko." },
  2: { title: "Otorisasi Shopee dicabut", message: () => "Periksa koneksi toko Shopee dan hubungkan kembali bila diperlukan." },
  3: { title: "Status pesanan Shopee berubah", message: (data) => `Pesanan ${String(data.ordersn ?? "Shopee")} menerima pembaruan status.` },
  4: { title: "Nomor resi Shopee diperbarui", message: (data) => `Informasi pengiriman pesanan ${String(data.ordersn ?? "Shopee")} diperbarui.` },
  5: { title: "Pembaruan dari Shopee", message: () => "Ada pembaruan terkait toko atau layanan Shopee." },
  6: { title: "Produk Shopee perlu diperiksa", message: () => "Shopee mengirim pemberitahuan tentang status produk." },
  7: { title: "Promosi produk Shopee diperbarui", message: () => "Shopee mengirim pembaruan promosi produk." },
  8: { title: "Stok Shopee berubah", message: () => "Shopee mengirim pembaruan stok yang dicadangkan." },
  9: { title: "Promosi Shopee berubah", message: () => "Periksa status promosi toko di modul Omnichannel." },
  10: { title: "Pesan Shopee masuk", message: () => "Shopee mengirim pemberitahuan chat. Balasan chat melalui Omnichannel memerlukan izin Chat API." },
  11: { title: "Video Shopee diperbarui", message: () => "Shopee mengirim pembaruan status video." },
  12: { title: "Otorisasi Shopee segera berakhir", message: () => "Segarkan koneksi toko Shopee agar sinkronisasi tetap berjalan." },
  13: { title: "Pembaruan pendaftaran merek Shopee", message: () => "Shopee mengirim pembaruan status merek." },
  30: { title: "Status paket Shopee berubah", message: (data) => `Paket pesanan ${String(data.ordersn ?? "Shopee")} menerima pembaruan pemenuhan.` },
};

function safeEqualHex(left: string, right: string) {
  if (!/^[a-f\d]{64}$/i.test(left) || !/^[a-f\d]{64}$/i.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, "hex"), Buffer.from(right, "hex"));
}

function verifySignature(signatureHeader: string, callbackUrl: string, rawBody: string, key: string) {
  const supplied = signatureHeader.replace(/^SHA256\s+/i, "").trim();
  const expected = createHmac("sha256", key).update(callbackUrl + rawBody).digest("hex");
  return safeEqualHex(supplied, expected);
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return Response.json({ error: "payload_too_large" }, { status: 413 });
  let event: ShopeePush;
  try { event = JSON.parse(rawBody) as ShopeePush; }
  catch { return Response.json({ error: "invalid_push_payload" }, { status: 400 }); }
  const code = Number(event.code);
  const shopId = Number(event.shop_id);
  const timestamp = Number(event.timestamp);
  if (!Number.isSafeInteger(code) || !Number.isSafeInteger(shopId) || shopId < 1 || !Number.isSafeInteger(timestamp) || !event.data || typeof event.data !== "object") {
    return Response.json({ error: "invalid_push_payload" }, { status: 400 });
  }

  const callbackUrl = request.url;
  const signature = request.headers.get("authorization") ?? "";
  const environments: ShopeeEnvironment[] = ["live", "sandbox"];
  const verifiedEnvironment = environments.find((environment) => {
    const config = getShopeeEnvironmentConfig(environment);
    return config && verifySignature(signature, callbackUrl, rawBody, config.partnerKey);
  });
  if (!verifiedEnvironment) return Response.json({ error: "invalid_push_signature" }, { status: 401 });

  try {
    const db = getAdminDb();
    const tokenSnapshot = await db.collection("omnichannel_shopee_tokens").where("shopId", "==", shopId).get();
    const companies = [...new Set(tokenSnapshot.docs.flatMap((document) => {
      const token = document.data();
      const environment = token.environment === "live" ? "live" : "sandbox";
      return token.shopId === shopId && environment === verifiedEnvironment && typeof token.companyId === "string" ? [token.companyId] : [];
    }))];
    if (!companies.length) return Response.json({ error: "shop_not_connected" }, { status: 404 });

    const label = pushLabels[code];
    if (!label) return Response.json({ received: true, ignored: true });
    const data = event.data ?? {};
    const orderSn = typeof data.ordersn === "string" ? data.ordersn.slice(0, 64) : "";
    const source = `${shopId}:${code}:${timestamp}:${orderSn}:${JSON.stringify(data)}`;
    const notificationId = `shopee_${createHash("sha256").update(source).digest("hex")}`;
    const notificationRef = db.collection("notifications").doc(notificationId);
    const now = Timestamp.now();
    await db.runTransaction(async (transaction) => {
      const existing = await transaction.get(notificationRef);
      if (existing.exists) return;
      transaction.set(notificationRef, {
        notificationId,
        companyId: companies[0],
        receiverId: null,
        receiverType: "company",
        module: "omnichannel",
        type: code === 12 || code === 2 ? "update" : "import",
        priority: code === 2 || code === 12 ? "high" : "normal",
        title: label.title,
        message: label.message(data),
        actionUrl: "/omnichannel",
        sourceId: orderSn || String(shopId),
        isRead: false,
        readBy: [],
        createdAt: now,
        readAt: null,
        shopId,
        environment: verifiedEnvironment,
        shopeePushCode: code,
        shopeePushTimestamp: timestamp,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return Response.json({ received: true });
  } catch (error) {
    console.error("Shopee push processing failed:", error);
    return Response.json({ error: "push_processing_failed" }, { status: 500 });
  }
}
