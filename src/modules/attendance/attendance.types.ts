export type AttendanceStage = "checkIn" | "breakOut" | "breakIn" | "checkOut";
export type LeaveStatus = "Menunggu" | "Disetujui" | "Ditolak";
export type LeaveRequestType = "cuti" | "izin" | "sakit";
export type LeaveDuration = "full-day" | "half-day";

export interface AttendancePunch {
  stage: AttendanceStage;
  time: string;
  photoUrl: string;
  workLocationId?: string;
  workLocationName?: string;
  workLocationSource?: "recorded" | "current-assignment";
}

export interface OvertimeSession {
  startTime: string;
  endTime?: string;
  source?: "manual" | "holiday";
  holidayName?: string;
}

export interface AttendanceRecord {
  id: string;
  companyId: string;
  employeeNik: string;
  employeeName: string;
  date: string;
  punches: AttendancePunch[];
  overtime?: OvertimeSession[];
  holidayName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface AttendanceEmployee {
  fullName: string;
  nik: string;
  hireDate?: string;
  workLocationId?: string;
  division?: string;
  daysOff?: number[];
}

export interface AttendanceWorkLocation {
  id: string;
  companyId: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  createdAt: Date;
}

export interface AttendanceArticle {
  id: string;
  companyId: string;
  title: string;
  body: string;
  author: string;
  createdAt: Date;
}

export interface LeaveRequest {
  id: string;
  companyId: string;
  employeeNik: string;
  employeeName: string;
  dates: string[];
  reason: string;
  requestType?: LeaveRequestType;
  duration?: LeaveDuration;
  timing?: "masuk-siang" | "pulang-lebih-awal";
  proofUrl?: string;
  proofFileName?: string;
  proofNeedsUpdate?: boolean;
  status: LeaveStatus;
  adminNote?: string;
  updatedAt?: Date;
  createdAt: Date;
}
