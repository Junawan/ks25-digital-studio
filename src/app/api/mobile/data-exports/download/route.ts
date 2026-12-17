import * as XLSX from "xlsx";
import { getAdminDb } from "@/core/firebase/admin";
import { FieldValue } from "firebase-admin/firestore";
import { verifyFirebaseIdToken } from "@/core/firebase/verifyIdToken";
import { EXPORT_LABELS, EXPORT_TYPES, type ExportType } from "@/modules/data-export/data-export.types";

export const runtime = "nodejs";

function sheet(rows: Record<string, unknown>[]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows.length ? rows : [{ Keterangan: "Tidak ada data" }]), "Data");
  return XLSX.write(book, { type: "base64", bookType: "xlsx" }) as string;
}

export async function POST(request: Request) {
  try {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
    const identity = await verifyFirebaseIdToken(token);
    const { companyId, downloadedRunIds } = await request.json() as { companyId?: string; downloadedRunIds?: string[] };
    if (!companyId) return Response.json({ error: "Perusahaan tidak valid." }, { status: 400 });
    const db = getAdminDb();
    const [userDoc, pinDoc, configDoc] = await Promise.all([
      db.collection("users").doc(identity.uid).get(),
      db.collection("attendance_admin_pin").doc(encodeURIComponent(companyId)).get(),
      db.collection("scheduled_data_exports").doc(encodeURIComponent(companyId)).get(),
    ]);
    const user = userDoc.data(); const pin = pinDoc.data(); const config = configDoc.data();
    if (!userDoc.exists || user?.status !== "active" || user.companyId !== companyId || !["owner", "admin"].includes(String(user.role)) || !pin?.usedBy?.includes(identity.uid)) {
      return Response.json({ error: "Akses admin belum diverifikasi." }, { status: 403 });
    }
    if (Array.isArray(downloadedRunIds) && downloadedRunIds.length) {
      await Promise.all(downloadedRunIds.filter((id) => /^[^/]{1,200}$/.test(id)).map((id) => db.collection("scheduled_data_export_runs").doc(id).update({ downloadedBy: FieldValue.arrayUnion(identity.uid), downloadedAt: new Date() })));
      return Response.json({ ok: true });
    }
    if (!configDoc.exists || !config?.schedules) return Response.json({ files: [] });
    const runs = await db.collection("scheduled_data_export_runs").where("companyId", "==", companyId).where("emailSent", "==", true).get();
    const files: Array<{ type: ExportType; filename: string; base64: string; runId: string }> = [];
    for (const run of runs.docs) {
      const runData = run.data();
      const type = runData.type as ExportType;
      if (!EXPORT_TYPES.includes(type) || (runData.downloadedBy || []).includes(identity.uid)) continue;
      const getRows = async (collection: string) => (await db.collection(collection).where("companyId", "==", companyId).get()).docs.map((doc) => doc.data());
      let data: Record<string, unknown>[] = [];
      if (type === "pemasukan") data = await getRows("pos_other_incomes");
      else if (type === "pengeluaran") data = await getRows("pos_expenses");
      else if (type === "absensi") data = [...await getRows("attendance_records"), ...await getRows("attendance_leave_requests")];
      else {
        const [transactions, incomes, expenses, debts] = await Promise.all([getRows("pos_transactions"), getRows("pos_other_incomes"), getRows("pos_expenses"), getRows("pos_debts")]);
        data = [...transactions, ...incomes, ...expenses, ...debts];
      }
      const outputRows = type === "absensi" ? data.map((row) => ({ Tanggal: row.date ?? (Array.isArray(row.dates) ? row.dates.join(", ") : ""), NIK: row.employeeNik ?? "", Nama: row.employeeName ?? "", Status: row.status ?? "", Masuk: Array.isArray(row.punches) ? (row.punches as Array<{stage: string; time: string}>).find((p) => p.stage === "checkIn")?.time ?? "" : "", Pulang: Array.isArray(row.punches) ? (row.punches as Array<{stage: string; time: string}>).find((p) => p.stage === "checkOut")?.time ?? "" : "" }))
        : type === "laporan" ? data.map((row) => ({ Nama: row.name ?? row.source ?? row.invoiceNumber ?? "", Tanggal: row.date ?? row.createdAt ?? "", Jumlah: row.amount ?? row.total ?? 0, Sisa: row.remainingAmount ?? "" }))
        : data.map((row) => ({ Tanggal: row.date ?? row.createdAt ?? "", Sumber: row.source ?? "", Jumlah: row.amount ?? 0, Keterangan: row.description ?? "" }));
      files.push({ type, filename: `KS25-${type}-${runData.periodKey}.xlsx`, base64: sheet(outputRows), runId: run.id });
    }
    return Response.json({ files, labels: EXPORT_LABELS });
  } catch (error) {
    console.error("mobile-data-export-download", error);
    return Response.json({ error: "File tertunda belum dapat disiapkan." }, { status: 500 });
  }
}
