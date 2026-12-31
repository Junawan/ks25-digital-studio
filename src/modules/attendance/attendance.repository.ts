import {
  addDoc, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, orderBy, query, runTransaction, setDoc, updateDoc, where,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "@/core/firebase";
import type { AttendanceArticle, AttendanceEmployee, AttendancePunch, AttendanceRecord, AttendanceWorkLocation, LeaveRequest, LeaveStatus, OvertimeSession } from "./attendance.types";

const COLLECTIONS = { records: "attendance_records", articles: "attendance_articles", leave: "attendance_leave_requests", employees: "company_employee_profiles", admin: "attendance_admin_pin" } as const;
const fromSnapshot = <T extends { id: string }>(snapshots: { docs: Array<{ id: string; data(): Record<string, unknown> }> }): T[] => snapshots.docs.map((entry) => ({ ...entry.data(), id: entry.id, createdAt: dateValue(entry.data().createdAt), updatedAt: dateValue(entry.data().updatedAt) } as unknown as T));
const dateValue = (value: unknown) => value && typeof (value as { toDate?: () => Date }).toDate === "function" ? (value as { toDate: () => Date }).toDate() : value instanceof Date ? value : new Date(typeof value === "string" || typeof value === "number" ? value : Date.now());
const normalized = (value: string) => value.trim().toLocaleUpperCase("id-ID");
const recordId = (companyId: string, date: string, nik: string) => encodeURIComponent(`${companyId}:${date}:${normalized(nik)}`);
const profileId = (companyId: string, nik: string) => encodeURIComponent(`${companyId}:${normalized(nik)}`);
const localDate = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const numericDaysOff = (value: unknown): number[] => Array.isArray(value)
  ? value.filter((day: unknown): day is number => typeof day === "number" && day >= 0 && day <= 6)
  : [];

export const attendanceRepository = {
  async employee(companyId: string, nik: string): Promise<AttendanceEmployee | null> {
    const snapshot = await getDoc(doc(db, COLLECTIONS.employees, profileId(companyId, nik)));
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    return { fullName: String(data.fullName ?? "Karyawan"), nik: String(data.nik ?? normalized(nik)), hireDate: typeof data.hireDate === "string" ? data.hireDate : "", workLocationId: typeof data.workLocationId === "string" ? data.workLocationId : "", division: typeof data.division === "string" ? data.division : "", daysOff: numericDaysOff(data.daysOff) };
  },
  async employees(companyId: string): Promise<AttendanceEmployee[]> {
    const snapshot = await getDocs(query(collection(db, COLLECTIONS.employees), where("companyId", "==", companyId)));
    return snapshot.docs.map((entry) => { const data = entry.data(); return { fullName: String(data.fullName ?? "Karyawan"), nik: String(data.nik ?? ""), hireDate: typeof data.hireDate === "string" ? data.hireDate : "", workLocationId: typeof data.workLocationId === "string" ? data.workLocationId : "", division: typeof data.division === "string" ? data.division : "", daysOff: numericDaysOff(data.daysOff) }; });
  },
  async today(companyId: string, date = localDate()): Promise<AttendanceRecord[]> {
    try {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.records), where("companyId", "==", companyId), where("date", "==", date)));
      return fromSnapshot<AttendanceRecord>(snapshot);
    } catch {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.records), where("companyId", "==", companyId)));
      return fromSnapshot<AttendanceRecord>(snapshot).filter((record) => record.date === date);
    }
  },
  async history(companyId: string, nik: string, start: string, end: string): Promise<AttendanceRecord[]> {
    try {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.records), where("companyId", "==", companyId), where("employeeNik", "==", normalized(nik)), where("date", ">=", start), where("date", "<=", end), orderBy("date", "desc")));
      return fromSnapshot<AttendanceRecord>(snapshot);
    } catch {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.records), where("companyId", "==", companyId)));
      return fromSnapshot<AttendanceRecord>(snapshot)
        .filter((record) => record.employeeNik === normalized(nik) && record.date >= start && record.date <= end)
        .sort((a, b) => b.date.localeCompare(a.date));
    }
  },
  async punch(companyId: string, employee: AttendanceEmployee, date: string, punch: AttendancePunch, holidayName?: string) {
    const ref = doc(db, COLLECTIONS.records, recordId(companyId, date, employee.nik));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const current = snapshot.exists() ? (snapshot.data().punches as AttendancePunch[] ?? []) : [];
      if (current.some((entry) => entry.stage === punch.stage)) throw new Error("Tahap absensi ini sudah tercatat hari ini.");
      const expected: AttendancePunch["stage"] = current.length === 0 ? "checkIn" : current.at(-1)?.stage === "checkIn" ? "breakOut" : current.at(-1)?.stage === "breakOut" ? "breakIn" : current.at(-1)?.stage === "breakIn" ? "checkOut" : "checkOut";
      if (punch.stage !== expected) throw new Error("Lanjutkan absensi sesuai urutan yang tersedia.");
      const now = new Date();
      const data = snapshot.exists() ? snapshot.data() : {};
      let overtime = (data.overtime as OvertimeSession[] | undefined) ?? [];
      if (holidayName && punch.stage === "checkIn") overtime = [...overtime, { startTime: punch.time, source: "holiday", holidayName }];
      if (holidayName && punch.stage === "checkOut") {
        const activeHolidaySession = overtime.findIndex((session) => session.source === "holiday" && !session.endTime);
        if (activeHolidaySession >= 0) overtime = overtime.map((session, index) => index === activeHolidaySession ? { ...session, endTime: punch.time } : session);
      }
      transaction.set(ref, { companyId, employeeNik: normalized(employee.nik), employeeName: employee.fullName, date, punches: [...current, punch], ...(overtime.length ? { overtime } : {}), ...(holidayName ? { holidayName } : {}), createdAt: snapshot.exists() ? data.createdAt : now, updatedAt: now });
    });
  },
  async startOvertime(companyId: string, employee: AttendanceEmployee, date: string, time: string) {
    const ref = doc(db, COLLECTIONS.records, recordId(companyId, date, employee.nik));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const current = snapshot.exists() ? (snapshot.data().overtime as OvertimeSession[] ?? []) : [];
      if (current.some((session) => !session.endTime)) throw new Error("Anda masih tercatat sedang lembur.");
      const now = new Date();
      transaction.set(ref, { companyId, employeeNik: normalized(employee.nik), employeeName: employee.fullName, date, punches: snapshot.exists() ? snapshot.data().punches ?? [] : [], overtime: [...current, { startTime: time }], createdAt: snapshot.exists() ? snapshot.data().createdAt : now, updatedAt: now });
    });
  },
  async endOvertime(companyId: string, employee: AttendanceEmployee, date: string, time: string) {
    const ref = doc(db, COLLECTIONS.records, recordId(companyId, date, employee.nik));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error("Belum ada sesi lembur yang dimulai hari ini.");
      const current = (snapshot.data().overtime as OvertimeSession[] ?? []);
      const activeIndex = current.findIndex((session) => !session.endTime);
      if (activeIndex < 0) throw new Error("Tidak ada sesi lembur yang sedang berjalan.");
      const overtime = current.map((session, index) => index === activeIndex ? { ...session, endTime: time } : session);
      transaction.update(ref, { overtime, updatedAt: new Date() });
    });
  },
  async uploadSelfie(companyId: string, date: string, nik: string, stage: string, file: Blob) {
    const compressedFile = await compressSelfie(file);
    const target = ref(storage, `attendance/${companyId}/${date}/${encodeURIComponent(nik)}_${stage}_${Date.now()}.jpg`);
    await uploadBytes(target, compressedFile, { contentType: "image/jpeg" });
    return getDownloadURL(target);
  },
  async uploadLeaveProof(companyId: string, nik: string, file: Blob) {
    const compressedFile = await compressSelfie(file);
    const target = ref(storage, `attendance/${companyId}/leave/${encodeURIComponent(nik)}_${Date.now()}.jpg`);
    await uploadBytes(target, compressedFile, { contentType: "image/jpeg" });
    return getDownloadURL(target);
  },
  async articles(companyId: string): Promise<AttendanceArticle[]> {
    try {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.articles), where("companyId", "==", companyId), orderBy("createdAt", "desc")));
      return fromSnapshot<AttendanceArticle>(snapshot);
    } catch {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.articles), where("companyId", "==", companyId)));
      return fromSnapshot<AttendanceArticle>(snapshot).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }
  },
  addArticle: (companyId: string, title: string, body: string, author: string) => addDoc(collection(db, COLLECTIONS.articles), { companyId, title, body, author, createdAt: new Date() }),
  async workLocations(companyId: string): Promise<AttendanceWorkLocation[]> {
    const snapshot = await getDocs(query(collection(db, "attendance_work_locations"), where("companyId", "==", companyId)));
    return snapshot.docs.map((entry) => ({ ...entry.data(), id: entry.id, createdAt: dateValue(entry.data().createdAt) } as AttendanceWorkLocation)).sort((a, b) => a.name.localeCompare(b.name, "id"));
  },
  addWorkLocation: (companyId: string, data: Omit<AttendanceWorkLocation, "id" | "companyId" | "createdAt">) => addDoc(collection(db, "attendance_work_locations"), { companyId, ...data, createdAt: new Date() }),
  updateEmployeeLocation: async (companyId: string, nik: string, workLocationId: string) => updateDoc(doc(db, COLLECTIONS.employees, profileId(companyId, nik)), { workLocationId, updatedAt: new Date() }),
  async leaveRequests(companyId: string, employeeNik?: string): Promise<LeaveRequest[]> {
    try {
      const constraints = employeeNik ? [where("companyId", "==", companyId), where("employeeNik", "==", normalized(employeeNik))] : [where("companyId", "==", companyId)];
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.leave), ...constraints, orderBy("createdAt", "desc")));
      return fromSnapshot<LeaveRequest>(snapshot);
    } catch {
      const snapshot = await getDocs(query(collection(db, COLLECTIONS.leave), where("companyId", "==", companyId)));
      return fromSnapshot<LeaveRequest>(snapshot)
        .filter((request) => !employeeNik || request.employeeNik === normalized(employeeNik))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    }
  },
  addLeave: (data: Omit<LeaveRequest, "id" | "createdAt">) => addDoc(collection(db, COLLECTIONS.leave), { ...data, employeeNik: normalized(data.employeeNik), createdAt: new Date() }),
  updateLeaveProof: (id: string, proofUrl: string, proofFileName: string) => updateDoc(doc(db, COLLECTIONS.leave, id), { proofUrl, proofFileName, proofNeedsUpdate: false, updatedAt: new Date() }),
  updateLeaveStatus: (id: string, status: LeaveStatus) => updateDoc(doc(db, COLLECTIONS.leave, id), { status, updatedAt: new Date() }),
  updateEmployeeHireDate: async (companyId: string, nik: string, hireDate: string) => {
    const profile = doc(db, COLLECTIONS.employees, profileId(companyId, nik));
    await updateDoc(profile, { hireDate, updatedAt: new Date() });
  },
  async companyHolidays(companyId: string): Promise<string[]> {
    const snapshot = await getDocs(query(collection(db, "attendance_company_holidays"), where("companyId", "==", companyId)));
    return snapshot.docs.map((entry) => String(entry.data().date ?? "")).filter(Boolean).sort();
  },
  addCompanyHoliday: (companyId: string, date: string) => setDoc(doc(db, "attendance_company_holidays", encodeURIComponent(`${companyId}:${date}`)), { companyId, date, createdAt: new Date() }, { merge: true }),
  removeCompanyHoliday: (companyId: string, date: string) => deleteDoc(doc(db, "attendance_company_holidays", encodeURIComponent(`${companyId}:${date}`))),
  adminPin: (companyId: string) => getDoc(doc(db, COLLECTIONS.admin, encodeURIComponent(companyId))),
  saveAdminPin: async (companyId: string, hash: string, salt: string, createdBy: string) => {
    const ref = doc(db, COLLECTIONS.admin, encodeURIComponent(companyId));
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (snapshot.exists()) throw new Error("PIN admin sudah dibuat.");
      transaction.set(ref, { companyId, hash, salt, createdBy, usedBy: createdBy ? [createdBy] : [], createdAt: new Date() });
    });
  },
  markAdminPinUsed: (companyId: string, userId: string) => updateDoc(
    doc(db, COLLECTIONS.admin, encodeURIComponent(companyId)),
    { usedBy: arrayUnion(userId) },
  ),
};

async function compressSelfie(file: Blob): Promise<Blob> {
  const maxDimension = 1280;
  const maxBytes = 500 * 1024;
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Tidak dapat memproses foto selfie.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    let quality = 0.78;
    let result = await canvasToJpeg(canvas, quality);
    while (result.size > maxBytes && quality > 0.45) {
      quality = Math.max(0.45, quality - 0.1);
      result = await canvasToJpeg(canvas, quality);
    }
    while (result.size > maxBytes && Math.max(canvas.width, canvas.height) > 640) {
      canvas.width = Math.round(canvas.width * 0.8);
      canvas.height = Math.round(canvas.height * 0.8);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      result = await canvasToJpeg(canvas, 0.65);
    }
    return result;
  } finally {
    bitmap.close();
  }
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Gagal mengompres foto selfie.")), "image/jpeg", quality);
  });
}
