# Email Excel terjadwal dan unduhan mobile

Pengaturan berada di menu profil pada tampilan mobile saja. Akses membutuhkan akun owner/admin dan PIN Admin Absensi. Setiap jenis data dapat diatur mingguan atau bulanan. Waktu menggunakan WIB. Aplikasi mobile memeriksa email dan unduhan yang tertunda saat dibuka, kembali aktif, lalu tiap satu menit selama aplikasi aktif.

## Menyiapkan Google Apps Script

1. Buat proyek di [script.google.com](https://script.google.com) dan salin `apps-script/Code.gs` ke `Code.gs`.
2. Di **Project Settings → Script Properties**, tambahkan:
   - `KS25_EMAIL_SHARED_SECRET`: string acak panjang.
   - `KS25_BACKEND_CRON_URL`: `https://<domain-aplikasi>/api/cron/data-exports`.
   - `KS25_BACKEND_CRON_SECRET`: nilai sama dengan rahasia server `DATA_EXPORT_CRON_SECRET`.
3. Jalankan `installKs25PollingTrigger` sekali dari editor, lalu setujui izin pengiriman email dan pemicu waktu. Pemicu memeriksa jadwal tiap lima menit dan menjalankan pengejaran jadwal yang terlewat.
4. Deploy sebagai **Web app**, pilih **Execute as: Me** dan akses **Anyone**. Salin URL `/exec`.
5. Tambahkan URL tersebut dan `KS25_EMAIL_SHARED_SECRET` sebagai rahasia runtime di Firebase App Hosting (`GOOGLE_APPS_SCRIPT_EMAIL_URL` dan `GOOGLE_APPS_SCRIPT_EMAIL_SECRET`).

Apps Script mengirim email dengan lampiran Excel memakai kuota akun Google yang menjalankan skrip. Batas dan kuota dapat berubah menurut jenis akun; lihat [kuota Google Apps Script](https://developers.google.com/apps-script/guides/services/quotas). Jangan masukkan token rahasia ke kode klien.

## Unduhan aplikasi mobile

Saat jadwal sudah jatuh tempo dan email berhasil dikirim, aplikasi mobile yang aktif mengambil file yang belum diunduh oleh akun admin/pemilik yang membuka akses PIN. Jika aplikasi sedang tertutup atau tidak aktif, proses dicoba lagi saat aplikasi dibuka/kembali aktif. Browser/WebView tetap dapat meminta izin untuk unduhan otomatis atau beberapa file.

File:

- **Pemasukan**: pemasukan lain.
- **Pengeluaran**: pengeluaran.
- **Absensi**: catatan presensi, lembur, dan pengajuan cuti/izin.
- **Laporan**: ringkasan transaksi, pemasukan, pengeluaran, dan piutang.
