import { pbkdf2, timingSafeEqual } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { DEFAULT_EXPORT_SETTINGS, EXPORT_TYPES, type DataExportSettings, type ExportType } from "@/modules/data-export/data-export.types";

export const runtime = "nodejs";

function verifyPinHash(pin: string, saltHex: string, expectedHex: string) {
  return new Promise<boolean>((resolve, reject) => {
    pbkdf2(pin, Buffer.from(saltHex, "hex"), 120_000, 32, "sha256", (error, key) => {
      if (error) return reject(error);
      const expected = Buffer.from(expectedHex, "hex");
      resolve(expected.length === key.length && timingSafeEqual(key, expected));
    });
  });
}

function validSettings(value: unknown): value is DataExportSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as DataExportSettings;
  if (typeof settings.email !== "string" || settings.email.length > 254) return false;
  if (!settings.schedules || typeof settings.schedules !== "object") return false;
  return EXPORT_TYPES.every((type: ExportType) => {
    const schedule = settings.schedules[type];
    return Boolean(schedule)
      && typeof schedule.enabled === "boolean"
      && (schedule.frequency === "weekly" || schedule.frequency === "monthly")
      && Number.isInteger(schedule.weekDay) && schedule.weekDay >= 0 && schedule.weekDay <= 6
      && Number.isInteger(schedule.monthDay) && schedule.monthDay >= 1 && schedule.monthDay <= 28
      && /^\d{2}:\d{2}$/.test(schedule.time)
      && Number(schedule.time.slice(0, 2)) < 24
      && Number(schedule.time.slice(3)) < 60;
  });
}

async function pinAttemptAllowed(db: ReturnType<typeof getAdminDb>, companyId: string, uid: string) {
  const ref = db.collection("data_export_pin_attempts").doc(encodeURIComponent(`${companyId}:${uid}`));
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data();
    const fresh = Boolean(data && Date.now() - Number(data.windowStartedAtMs ?? 0) < 15 * 60_000);
    return !fresh || Number(data?.attempts ?? 0) < 5;
  });
}

async function recordPinFailure(db: ReturnType<typeof getAdminDb>, companyId: string, uid: string) {
  const ref = db.collection("data_export_pin_attempts").doc(encodeURIComponent(`${companyId}:${uid}`));
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const data = snapshot.data();
    const fresh = Boolean(data && Date.now() - Number(data.windowStartedAtMs ?? 0) < 15 * 60_000);
    transaction.set(ref, { attempts: fresh ? Number(data?.attempts ?? 0) + 1 : 1, windowStartedAtMs: fresh ? data?.windowStartedAtMs : Date.now() });
  });
}

export async function POST(request: Request) {
  try {
    const authorization = request.headers.get("authorization") ?? "";
    const token = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
    const identity = await verifyFirebaseIdToken(token);
    const body = await request.json() as { action?: string; companyId?: string; pin?: string; settings?: unknown };
    if (!body.companyId || typeof body.pin !== "string" || !/^\d{6,12}$/.test(body.pin)) {
      return Response.json({ error: "Masukkan PIN admin yang valid." }, { status: 400 });
    }

    const db = getAdminDb();
    const [userSnapshot, pinSnapshot] = await Promise.all([
      db.collection("users").doc(identity.uid).get(),
      db.collection("attendance_admin_pin").doc(encodeURIComponent(body.companyId)).get(),
    ]);
    if (!userSnapshot.exists || userSnapshot.data()?.status !== "active" || userSnapshot.data()?.companyId !== body.companyId || !["owner", "admin"].includes(String(userSnapshot.data()?.role))) {
      return Response.json({ error: "Fitur ini hanya tersedia untuk pemilik atau admin perusahaan." }, { status: 403 });
    }
    if (!pinSnapshot.exists) return Response.json({ error: "PIN admin belum dibuat di menu Admin Absensi." }, { status: 403 });
    const pinData = pinSnapshot.data()!;
    const salt = String(pinData.salt ?? "");
    if (!/^(?:[a-f\d]{2})+$/i.test(salt) || typeof pinData.hash !== "string") {
      return Response.json({ error: "Data PIN admin tidak valid." }, { status: 403 });
    }
    if (!await pinAttemptAllowed(db, body.companyId, identity.uid)) return Response.json({ error: "Terlalu banyak percobaan PIN. Coba lagi setelah 15 menit." }, { status: 429 });
    // Match the PBKDF2-SHA256 format used by the Admin Absensi PIN gate.
    if (!await verifyPinHash(body.pin, salt, pinData.hash)) {
      await recordPinFailure(db, body.companyId, identity.uid);
      return Response.json({ error: "PIN admin tidak sesuai." }, { status: 403 });
    }
    await db.collection("data_export_pin_attempts").doc(encodeURIComponent(`${body.companyId}:${identity.uid}`)).delete();
    await pinSnapshot.ref.update({ usedBy: FieldValue.arrayUnion(identity.uid) });

    const ref = db.collection("scheduled_data_exports").doc(encodeURIComponent(body.companyId));
    if (body.action === "load") {
      const snapshot = await ref.get();
      const stored = snapshot.data() as Partial<DataExportSettings> | undefined;
      return Response.json({ settings: stored?.schedules ? { email: stored.email ?? "", schedules: stored.schedules } : DEFAULT_EXPORT_SETTINGS });
    }
    if (body.action !== "save" || !validSettings(body.settings)) return Response.json({ error: "Periksa kembali email dan jadwal pengiriman." }, { status: 400 });
    const settings = body.settings;
    const email = settings.email.trim().toLowerCase();
    if (EXPORT_TYPES.some((type) => settings.schedules[type].enabled) && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return Response.json({ error: "Isi alamat email yang valid sebelum mengaktifkan jadwal." }, { status: 400 });
    }
    await ref.set({ companyId: body.companyId, email, schedules: settings.schedules, updatedAt: new Date(), updatedBy: identity.uid });
    return Response.json({ ok: true });
  } catch (error) {
    console.error("data-export-settings", error);
    return Response.json({ error: "Pengaturan belum dapat diproses. Periksa koneksi lalu coba kembali." }, { status: 401 });
  }
}
