export const EXPORT_TYPES = ["pemasukan", "pengeluaran", "absensi", "laporan"] as const;

export type ExportType = (typeof EXPORT_TYPES)[number];

export interface ExportSchedule {
  enabled: boolean;
  frequency: "weekly" | "monthly";
  weekDay: number;
  monthDay: number;
  time: string;
  periodStartWeekDay?: number;
  periodEndWeekDay?: number;
  periodStartDay?: number;
  periodEndDay?: number;
}

export type ExportSchedules = Record<ExportType, ExportSchedule>;

export interface DataExportSettings {
  email: string;
  schedules: ExportSchedules;
}

export const DEFAULT_EXPORT_SETTINGS: DataExportSettings = {
  email: "",
  schedules: {
    pemasukan: { enabled: false, frequency: "weekly", weekDay: 1, monthDay: 1, time: "08:00" },
    pengeluaran: { enabled: false, frequency: "weekly", weekDay: 1, monthDay: 1, time: "08:00" },
    absensi: { enabled: false, frequency: "weekly", weekDay: 1, monthDay: 1, time: "08:00", periodStartWeekDay: 1, periodEndWeekDay: 0, periodStartDay: 1, periodEndDay: 31 },
    laporan: { enabled: false, frequency: "monthly", weekDay: 1, monthDay: 1, time: "08:00" },
  },
};

export const EXPORT_LABELS: Record<ExportType, string> = {
  pemasukan: "Pemasukan",
  pengeluaran: "Pengeluaran",
  absensi: "Absensi",
  laporan: "Laporan",
};

export const WEEKDAYS = ["Minggu", "Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
