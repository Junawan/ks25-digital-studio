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

function dateOnly(value: unknown): string {
  if (typeof value === "string") return value.slice(0, 10);
  if (value instanceof Date) return dateKey(new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate())));
  if (value && typeof value === "object" && "toDate" in value && typeof value.toDate === "function") {
    const date = value.toDate() as Date;
    return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
  }
  return "";
}

function rangeDates(start: string, end: string) {
  const dates: string[] = [];
  const cursor = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  while (cursor <= last && dates.length < 400) {
    dates.push(dateKey(cursor));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function attendanceWorkbookBuffer(data: Record<string, unknown>[], start: string, end: string) {
  const dates = rangeDates(start, end);
  const dateSet = new Set(dates);
  const people = new Map<string, { nik: string; name: string; notes: string[]; times: Map<string, string[]>; overtime: Map<string, string[]> }>();
  const records = data.filter((row) => row._type !== "leave").filter((row) => dateSet.has(dateOnly(row.date)));
  const leaves = data.filter((row) => row._type === "leave");
  for (const row of records) {
    const nik = String(row.employeeNik ?? "");
    const personKey = nik.trim().toLowerCase();
    const item = people.get(personKey) ?? { nik, name: String(row.employeeName ?? ""), notes: [], times: new Map<string, string[]>(), overtime: new Map<string, string[]>() };
    const date = dateOnly(row.date);
    const punches = Array.isArray(row.punches) ? row.punches as Array<Record<string, unknown>> : [];
    const times = punches.map((punch) => String(punch.time ?? "")).filter(Boolean);
    if (times.length) item.times.set(date, [...(item.times.get(date) ?? []), ...times]);
    const overtime = Array.isArray(row.overtime) ? row.overtime as Array<Record<string, unknown>> : [];
    const overtimeTimes = overtime.map((session) => session.endTime ? `${session.startTime ?? ""} – ${session.endTime}` : `${session.startTime ?? ""} – masih berlangsung`).filter(Boolean);
    if (overtimeTimes.length) item.overtime.set(date, [...(item.overtime.get(date) ?? []), ...overtimeTimes]);
    people.set(personKey, item);
  }
  for (const row of leaves) {
    const requestDates = Array.isArray(row.dates) ? row.dates.map(String).filter((date) => dateSet.has(date)) : [];
    if (!requestDates.length) continue;
    const nik = String(row.employeeNik ?? "");
    const personKey = nik.trim().toLowerCase();
    const item = people.get(personKey) ?? { nik, name: String(row.employeeName ?? ""), notes: [], times: new Map<string, string[]>(), overtime: new Map<string, string[]>() };
    const kind = String(row.requestType ?? "cuti");
    const kindLabel = kind === "sakit" ? "Sakit" : kind === "izin" ? "Izin" : "Cuti";
    const duration = row.duration === "half-day" ? "setengah hari" : row.duration === "full-day" ? "satu hari penuh" : "";
    const timing = row.timing === "masuk-siang" ? "masuk siang" : row.timing === "pulang-lebih-awal" ? "pulang setelah 4 jam" : "";
    const datesLabel = requestDates.map((date) => new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: TZ }).format(new Date(`${date}T00:00:00Z`))).join(", ");
    const detail = [duration, timing, String(row.status ?? "").toLowerCase(), row.reason].filter(Boolean).join(" · ");
    item.notes.push(`${kindLabel} · ${datesLabel}${detail ? ` · ${detail}` : ""}`);
    people.set(personKey, item);
  }
  const sortedPeople = [...people.values()].sort((a, b) => a.name.localeCompare(b.name, "id"));
  const periodLabel = `Periode: ${start} – ${end}`;
  const sheetRows: (string | number)[][] = [
    ["Data Absensi"], [periodLabel],
    ["No", "NIK", "Nama", "Keterangan", ...dates.map((date) => `Absensi · ${date}`), ...dates.map((date) => `Lembur · ${date}`)],
    ...sortedPeople.map((person, index) => [index + 1, person.nik, person.name, [...new Set(person.notes)].join("\n"), ...dates.map((date) => [...new Set(person.times.get(date) ?? [])].join("\n")), ...dates.map((date) => [...new Set(person.overtime.get(date) ?? [])].join("\n"))]),
  ];
  const attendanceSheet = XLSX.utils.aoa_to_sheet(sheetRows);
  sheetRows.slice(3).forEach((row, rowIndex) => row.slice(3).forEach((value, colIndex) => {
    const cell = attendanceSheet[XLSX.utils.encode_cell({ r: rowIndex + 3, c: colIndex + 3 })];
    if (cell && typeof value === "string" && value.includes("\n")) cell.s = { alignment: { wrapText: true, vertical: "top" } };
  }));
  attendanceSheet["!cols"] = [{ wch: 6 }, { wch: 18 }, { wch: 28 }, { wch: 52 }, ...dates.map(() => ({ wch: 15 })), ...dates.map(() => ({ wch: 24 }))];
  attendanceSheet["!rows"] = sheetRows.map((row, index) => index < 3 ? {} : ({ hpt: Math.max(18, ...row.slice(3).map((value) => typeof value === "string" ? value.split("\n").length * 16 + 4 : 18)) }));
  const overtimeRows: (string | number)[][] = [["Data Lembur"], [periodLabel], ["Tanggal", "NIK", "Nama", "Mulai", "Selesai", "Status"]];
  for (const row of records) {
    const date = dateOnly(row.date);
    const sessions = Array.isArray(row.overtime) ? row.overtime as Array<Record<string, unknown>> : [];
    for (const session of sessions) overtimeRows.push([date, String(row.employeeNik ?? ""), String(row.employeeName ?? ""), String(session.startTime ?? ""), String(session.endTime ?? ""), session.holidayName ? `${session.endTime ? "Selesai" : "Sedang lembur"} · ${session.holidayName}` : session.endTime ? "Selesai" : "Sedang lembur"]);
  }
  overtimeRows.splice(3, overtimeRows.length - 3, ...overtimeRows.slice(3).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1]))));
  const overtimeSheet = XLSX.utils.aoa_to_sheet(overtimeRows);
  overtimeSheet["!cols"] = [{ wch: 14 }, { wch: 18 }, { wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 18 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, attendanceSheet, "Data Absensi");
  XLSX.utils.book_append_sheet(workbook, overtimeSheet, "Data Lembur");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx", cellStyles: true }) as Buffer;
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

function chronological(data: Record<string, unknown>[]) {
  return [...data].sort((left, right) => dateMillis(left.date ?? left.createdAt ?? (Array.isArray(left.dates) ? left.dates[0] : undefined)) - dateMillis(right.date ?? right.createdAt ?? (Array.isArray(right.dates) ? right.dates[0] : undefined)));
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
    sheet("Pemasukan", chronological(data).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0, Keterangan: row.description ?? "" })));
  } else if (type === "pengeluaran") {
    sheet("Pengeluaran", chronological(data).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0, Keterangan: row.description ?? "" })));
  } else if (type === "absensi") {
    const sortedData = chronological(data);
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
    sheet("Transaksi", chronological(transactions).map((row) => ({ Tanggal: dateText(row.createdAt), Invoice: row.invoiceNumber ?? "", Kasir: row.cashierName ?? "", Status: row.status ?? "", Total: row.total ?? 0 })));
    sheet("Pemasukan", chronological(incomes).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0 })));
    sheet("Pengeluaran", chronological(expenses).map((row) => ({ Tanggal: dateText(row.date ?? row.createdAt), Sumber: row.source ?? "", Jumlah: row.amount ?? 0 })));
    sheet("Piutang", chronological(debts).map((row) => ({ Nama: row.name ?? "", Tanggal: dateText(row.date ?? row.createdAt), Total: row.amount ?? 0, Terbayar: row.totalPaid ?? 0, Sisa: row.remainingAmount ?? 0, Status: row.status ?? "" })));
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

function dateKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

function scheduledPeriod(schedule: { frequency: "weekly" | "monthly"; weekDay: number; monthDay: number; time: string }, now: ReturnType<typeof localNow>) {
  if (schedule.frequency === "monthly") {
    const due = new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)) - 1, Math.min(schedule.monthDay, new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)), 0)).getUTCDate())));
    const current = new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)) - 1, Number(now.dateKey.slice(6, 8))));
    if (current < due || (current.getTime() === due.getTime() && now.time < schedule.time)) return null;
    return now.monthKey;
  }
  const current = new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)) - 1, Number(now.dateKey.slice(6, 8))));
  const sunday = new Date(current);
  sunday.setUTCDate(sunday.getUTCDate() - now.weekday);
  const due = new Date(sunday);
  due.setUTCDate(due.getUTCDate() + schedule.weekDay);
  if (current < due || (current.getTime() === due.getTime() && now.time < schedule.time)) return null;
  return `${sunday.getUTCFullYear()}${String(sunday.getUTCMonth() + 1).padStart(2, "0")}${String(sunday.getUTCDate()).padStart(2, "0")}`;
}

function attendancePeriod(schedule: Record<string, unknown>, now: ReturnType<typeof localNow>) {
  const current = new Date(Date.UTC(Number(now.dateKey.slice(0, 4)), Number(now.dateKey.slice(4, 6)) - 1, Number(now.dateKey.slice(6, 8))));
  if (schedule.frequency === "monthly") {
    const sendDay = Number(schedule.monthDay);
    const due = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), Math.min(sendDay, new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 0)).getUTCDate())));
    if (current < due || (current.getTime() === due.getTime() && now.time < String(schedule.time))) return null;
    const endDay = Number(schedule.periodEndDay ?? 31);
    const endMonth = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + (sendDay < endDay ? -1 : 0), 1));
    const end = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth(), Math.min(endDay, new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() + 1, 0)).getUTCDate())));
    const startDay = Number(schedule.periodStartDay ?? 1);
    const startMonth = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() - (startDay > endDay ? 1 : 0), 1));
    const start = new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth(), Math.min(startDay, new Date(Date.UTC(startMonth.getUTCFullYear(), startMonth.getUTCMonth() + 1, 0)).getUTCDate())));
    return { start: dateKey(start), end: dateKey(end), key: `${dateKey(start)}_${dateKey(end)}` };
  }
  const endDay = Number(schedule.periodEndWeekDay ?? 0);
  const startDay = Number(schedule.periodStartWeekDay ?? 1);
  const end = new Date(current);
  end.setUTCDate(end.getUTCDate() - ((now.weekday - endDay + 7) % 7));
  const sendDay = Number(schedule.weekDay);
  const due = new Date(current);
  due.setUTCDate(due.getUTCDate() - ((now.weekday - sendDay + 7) % 7));
  if (due < end) end.setUTCDate(end.getUTCDate() - 7);
  if (due.getTime() === current.getTime() && now.time < String(schedule.time)) return null;
  let length = (endDay - startDay + 7) % 7;
  if (length === 0) length = 6;
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - length);
  return { start: dateKey(start), end: dateKey(end), key: `${dateKey(start)}_${dateKey(end)}` };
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
      const attendanceRange = type === "absensi" ? attendancePeriod(schedule as Record<string, unknown>, now) : null;
      const periodKey = type === "absensi" ? attendanceRange?.key : scheduledPeriod(schedule, now);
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
        const data = await exportData(type, companyId);
        const content = type === "absensi" && attendanceRange
          ? attendanceWorkbookBuffer(data, attendanceRange.start, attendanceRange.end)
          : workbookBuffer(type, data);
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
