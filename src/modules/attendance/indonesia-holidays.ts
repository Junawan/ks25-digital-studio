export interface IndonesiaHoliday {
  date: string;
  name: string;
  isJointLeave: boolean;
}

// Hari libur nasional sesuai SKB 3 Menteri 2026 dan 2027. Cuti bersama sengaja
// tidak dimasukkan sebagai libur otomatis karena pelaksanaannya di perusahaan
// swasta mengikuti kebijakan perusahaan.
export const INDONESIA_HOLIDAYS: IndonesiaHoliday[] = [
  { date: "2026-01-01", name: "Tahun Baru 2026 Masehi", isJointLeave: false },
  { date: "2026-01-16", name: "Isra Mikraj Nabi Muhammad saw.", isJointLeave: false },
  { date: "2026-02-17", name: "Tahun Baru Imlek 2577 Kongzili", isJointLeave: false },
  { date: "2026-03-19", name: "Hari Suci Nyepi (Tahun Baru Saka 1948)", isJointLeave: false },
  { date: "2026-03-21", name: "Idulfitri 1447 H", isJointLeave: false },
  { date: "2026-03-22", name: "Idulfitri 1447 H", isJointLeave: false },
  { date: "2026-04-03", name: "Wafat Yesus Kristus", isJointLeave: false },
  { date: "2026-04-05", name: "Kebangkitan Yesus Kristus (Paskah)", isJointLeave: false },
  { date: "2026-05-01", name: "Hari Buruh Internasional", isJointLeave: false },
  { date: "2026-05-14", name: "Kenaikan Yesus Kristus", isJointLeave: false },
  { date: "2026-05-27", name: "Iduladha 1447 H", isJointLeave: false },
  { date: "2026-05-31", name: "Hari Raya Waisak 2570 BE", isJointLeave: false },
  { date: "2026-06-01", name: "Hari Lahir Pancasila", isJointLeave: false },
  { date: "2026-06-16", name: "1 Muharam 1448 H", isJointLeave: false },
  { date: "2026-08-17", name: "Proklamasi Kemerdekaan", isJointLeave: false },
  { date: "2026-08-25", name: "Maulid Nabi Muhammad saw.", isJointLeave: false },
  { date: "2026-12-25", name: "Kelahiran Yesus Kristus", isJointLeave: false },
  { date: "2027-01-01", name: "Tahun Baru 2027 Masehi", isJointLeave: false },
  { date: "2027-01-05", name: "Isra Mikraj Nabi Muhammad saw.", isJointLeave: false },
  { date: "2027-02-06", name: "Tahun Baru Imlek 2578 Kongzili", isJointLeave: false },
  { date: "2027-03-08", name: "Hari Suci Nyepi (Tahun Baru Saka 1949)", isJointLeave: false },
  { date: "2027-03-10", name: "Idulfitri 1448 H", isJointLeave: false },
  { date: "2027-03-11", name: "Idulfitri 1448 H", isJointLeave: false },
  { date: "2027-03-26", name: "Wafat Yesus Kristus", isJointLeave: false },
  { date: "2027-03-28", name: "Kebangkitan Yesus Kristus (Paskah)", isJointLeave: false },
  { date: "2027-05-01", name: "Hari Buruh Internasional", isJointLeave: false },
  { date: "2027-05-06", name: "Kenaikan Yesus Kristus", isJointLeave: false },
  { date: "2027-05-17", name: "Iduladha 1448 H", isJointLeave: false },
  { date: "2027-05-20", name: "Hari Raya Waisak 2571 BE", isJointLeave: false },
  { date: "2027-06-01", name: "Hari Lahir Pancasila", isJointLeave: false },
  { date: "2027-06-06", name: "1 Muharam 1449 H", isJointLeave: false },
  { date: "2027-08-15", name: "Maulid Nabi Muhammad saw.", isJointLeave: false },
  { date: "2027-08-17", name: "Proklamasi Kemerdekaan", isJointLeave: false },
  { date: "2027-12-25", name: "Kelahiran Yesus Kristus", isJointLeave: false },
  { date: "2027-12-26", name: "Isra Mikraj Nabi Muhammad saw.", isJointLeave: false },
];
