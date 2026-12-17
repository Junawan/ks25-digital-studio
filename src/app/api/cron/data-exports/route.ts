import * as XLSX from "xlsx";
import type { QuerySnapshot } from "firebase-admin/firestore";
import { getAdminDb } from "@/core/firebase/admin";
import { EXPORT_LABELS, EXPORT_TYPES, type ExportType } from "@/modules/data-export/data-export.types";

export const runtime = "nodejs";
export const maxDuration = 300;

const TZ = "Asia/Jakarta";
const MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function localNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const year = Number(get("year")); const month = Number(get("month")); const day = Number(get("day"));
  return { dateKey: `${get("year")}${get("month")}${get("day")}`, weekday: new Date(Date.UTC(year, month - 1, day)).getUTCDay(), time: `${get("hour")}:${get("minute")}`, monthKey: `${get("year")}-${get("month")}` };
}

function rows(snapshot: QuerySnapshot): Array<Record<string, unknown>> {
  return snapshot.docs.map((document): Record<string, unknown> => ({ id: document.id, ...document.data() }));
}

function dateText(value: unknown) {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") return value.toDate().toLocaleString("id-ID", { timeZone: TZ });
  if (value instanceof Date) return value.toLocaleString("id-ID", { timeZone: TZ });
  return value ?? "";
}

function dateMillis(value: unknown): number {
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") return value.toDate().getTime();
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value).getTime();
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

function newestFirst(data: Record<string, unknown>[]) {
  return [...data].sort((left, right) => dateMillis(right.date ?? right.createdAt ?? (Array.isArray(right.dates) ? right.dates[0] : undefined)) - dateMillis(left.date ?? left.createdAt ?? (Array.isArray(left.dates) ? left.dates[0] : undefined)));
}

function monthText(value: unknown) {
  let date: Date | null = null;
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") date = value.toDate();
  else if (value instanceof Date) date = value;
  else if (typeof value === "string" || typeof value === "number") date = new Date(value);
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(date)
    : "";
}

function workbookBuffer(type: ExportType, data: Record<string, unknown>[]) {
  const workbook = XLSX.utils.book_new();
  const sheet = (name: string, sheetRows: Record<string, unknown>[]) => XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sheetRows.length ? sheetRows : [{ Keterangan: "Tidak ada data" }]), name.slice(0, 31));
  if (type === "pemasukan") {
    sheet("Pemasukan", newestFirst(data).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0, Keterangan: row.description ?? "" })));
  } else if (type === "pengeluaran") {
    sheet("Pengeluaran", newestFirst(data).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0, Keterangan: row.description ?? "" })));
  } else if (type === "absensi") {
    const sortedData = newestFirst(data);
    const punches = sortedData.filter((row) => row._type !== "leave").flatMap((row) => {
      const stages = Array.isArray(row.punches) ? row.punches as Array<Record<string, unknown>> : [];
      const overtime = Array.isArray(row.overtime) ? row.overtime as Array<Record<string, unknown>> : [];
      const time = (stage: string) => stages.find((punch) => punch.stage === stage)?.time ?? "";
      return [{ Tanggal: row.date ?? "", NIK: row.employeeNik ?? "", Nama: row.employeeName ?? "", Masuk: time("checkIn"), "Istirahat mulai": time("breakOut"), "Istirahat selesai": time("breakIn"), Pulang: time("checkOut"), Lembur: overtime.map((session) => `${session.startTime ?? ""}-${session.endTime ?? ""}`).join(", ") }];
    });
    sheet("Absensi", punches);
    sheet("Cuti dan izin", sortedData.filter((row) => row._type === "leave").map((row) => ({ Tanggal: Array.isArray(row.dates) ? row.dates.join(", ") : "", NIK: row.employeeNik ?? "", Nama: row.employeeName ?? "", Jenis: row.requestType ?? "", Durasi: row.duration ?? "", Alasan: row.reason ?? "", Status: row.status ?? "", "Catatan admin": row.adminNote ?? "" })));
  } else {
    const monthPrefix = localNow().monthKey;
    const transactions = data.filter((row) => row._type === "transaction");
    const incomes = data.filter((row) => row._type === "income");
    const expenses = data.filter((row) => row._type === "expense");
    const debts = data.filter((row) => row._type === "debt");
    const total = (collection: Record<string, unknown>[], key: string) => collection.reduce((sum, row) => sum + Number(row[key] ?? 0), 0);
    const monthTotal = (collection: Record<string, unknown>[], dateKey: string, amountKey: string) => collection.reduce((sum, row) => monthText(row[dateKey]) === monthPrefix ? sum + Number(row[amountKey] ?? 0) : sum, 0);
    sheet("Ringkasan", [
      { Metrik: "Total penjualan", Nilai: total(transactions, "total") },
      { Metrik: "Pemasukan lain", Nilai: total(incomes, "amount") },
      { Metrik: "Pengeluaran", Nilai: total(expenses, "amount") },
      { Metrik: "Sisa piutang", Nilai: total(debts, "remainingAmount") },
      { Metrik: "Saldo bersih", Nilai: total(transactions, "total") + total(incomes, "amount") - total(expenses, "amount") - total(debts, "remainingAmount") },
      { Metrik: `Penjualan bulan ${monthPrefix}`, Nilai: monthTotal(transactions, "_monthDate", "total") },
      { Metrik: `Pemasukan bulan ${monthPrefix}`, Nilai: monthTotal(incomes, "_monthDate", "amount") },
      { Metrik: `Pengeluaran bulan ${monthPrefix}`, Nilai: monthTotal(expenses, "_monthDate", "amount") },
    ]);
    sheet("Transaksi", newestFirst(transactions).map((row) => ({ Tanggal: dateText(row.createdAt), Invoice: row.invoiceNumber ?? "", Kasir: row.cashierName ?? "", Status: row.status ?? "", Total: row.total ?? 0 })));
    sheet("Pemasukan", newestFirst(incomes).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0 })));
    sheet("Pengeluaran", newestFirst(expenses).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0 })));
    sheet("Piutang", newestFirst(debts).map((row) => ({ Nama: row.name ?? "", Tanggal: dateText(row.date ?? row.createdAt), Total: row.amount ?? 0, Terbayar: row.totalPaid ?? 0, Sisa: row.remainingAmount ?? 0, Status: row.status ?? "" })));
  }
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

async function sendEmail(email: string, filename: string, content: Buffer) {
  const url = process.env.GOOGLE_APPS_SCRIPT_EMAIL_URL;
  const secret = process.env.GOOGLE_APPS_SCRIPT_EMAIL_SECRET;
  if (!url || !secret) throw new Error("URL dan kunci Google Apps Script belum dikonfigurasi.");
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ secret, email, subject: `Laporan KS25: ${filename.replace(/\.xlsx$/i, "")}`, body: "File Excel terjadwal dari KS25 Digital Studio terlampir.", filename, mimeType: MIME, fileBase64: content.toString("base64") }) });
  const result = await response.json() as { ok?: boolean; error?: string };
  if (!response.ok || !result.ok) throw new Error(result.error || `Apps Script gagal mengirim email (HTTP ${response.status}).`);
}

function scheduledPeriod(schedule: { frequency: "weekly" | "monthly"; weekDay: number; monthDay: number; time: string }, now: ReturnType<typeof localNow>) {
  const current = new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)) - 1, Number(now.dateKey.slice(6, 8))));
  const dateKey = (date: Date) => `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}`;
  if (schedule.frequency === "monthly") {
    const due = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), schedule.monthDay));
    if (current < due || (current.getTime() === due.getTime() && now.time < schedule.time)) return null;
    return now.monthKey;
  }
  const sunday = new Date(current);
  sunday.setUTCDate(sunday.getUTCDate() - now.weekday);
  const due = new Date(sunday);
  due.setUTCDate(due.getUTCDate() + schedule.weekDay);
  if (current < due || (current.getTime() === due.getTime() && now.time < schedule.time)) return null;
  return dateKey(sunday);
}

async function exportData(type: ExportType, companyId: string) {
  const db = getAdminDb();
  const queryCompany = (collection: string) => db.collection(collection).where("companyId", "==", companyId).get();
  if (type === "pemasukan") return rows(await queryCompany("pos_other_incomes"));
  if (type === "pengeluaran") return rows(await queryCompany("pos_expenses"));
  if (type === "absensi") {
    const [records, leave] = await Promise.all([queryCompany("attendance_records"), queryCompany("attendance_leave_requests")]);
    return [...rows(records), ...rows(leave).map((row) => ({ ...row, _type: "leave" }))];
  }
  const [transactions, incomes, expenses, debts] = await Promise.all([
    queryCompany("pos_transactions"), queryCompany("pos_other_incomes"), queryCompany("pos_expenses"), queryCompany("pos_debts"),
  ]);
  const byType = (snapshot: QuerySnapshot, kind: string, dateField: string) => rows(snapshot).map((row) => ({ ...row, _type: kind, _monthDate: row[dateField] ?? row.createdAt }));
  return [...byType(transactions, "transaction", "createdAt"), ...byType(incomes, "income", "date"), ...byType(expenses, "expense", "date"), ...byType(debts, "debt", "date")];
}

export async function GET(request: Request) {
  const secret = process.env.DATA_EXPORT_CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const now = localNow();
  const db = getAdminDb();
  const configs = await db.collection("scheduled_data_exports").get();
  const results: Array<{ companyId: string; type: ExportType; result: string }> = [];

  for (const configDoc of configs.docs) {
    const config = configDoc.data();
    const companyId = String(config.companyId ?? "");
    const email = String(config.email ?? "");
    if (!companyId || !email || !config.schedules) continue;
    for (const type of EXPORT_TYPES) {
      const schedule = config.schedules[type];
      if (!schedule?.enabled || !["weekly", "monthly"].includes(schedule.frequency)) continue;
      const periodKey = scheduledPeriod(schedule, now);
      if (!periodKey) continue;
      const runId = `${type}_${periodKey}`;
      const runRef = db.collection("scheduled_data_export_runs").doc(`${encodeURIComponent(companyId)}_${runId}`);
      const acquired = await db.runTransaction(async (transaction) => {
        const existing = await transaction.get(runRef);
        const data = existing.data();
        if (data?.emailSent) return "sent";
        if (data?.status === "processing" && Date.now() - Number(data.startedAtMs ?? Date.now()) < 15 * 60_000) return "busy";
        transaction.set(runRef, { companyId, type, periodKey, status: "processing", startedAtMs: Date.now(), scheduledFor: `${now.dateKey} ${now.time}`, updatedAt: new Date() }, { merge: true });
        return "acquired";
      });
      if (acquired === "sent") { results.push({ companyId, type, result: "already_sent" }); continue; }
      if (acquired === "busy") continue;
      try {
        const content = workbookBuffer(type, await exportData(type, companyId));
        const filename = `KS25-${type}-${periodKey}.xlsx`;
        await sendEmail(email, filename, content);
        await runRef.set({ status: "sent", emailSent: true, emailSentAt: new Date(), filename, updatedAt: new Date() }, { merge: true });
        results.push({ companyId, type, result: "sent" });
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 500) : "Gagal mengirim file.";
        await runRef.set({ status: "failed", error: message, updatedAt: new Date() }, { merge: true });
        results.push({ companyId, type, result: "failed" });
        console.error("scheduled-data-export", { companyId, type, message });
      }
    }
  }
  return Response.json({ ok: results.every((result) => result.result !== "failed"), results }, { status: results.some((result) => result.result === "failed") ? 502 : 200 });
}
