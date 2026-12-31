import fs from "node:fs";
import path from "node:path";

const OUT = path.resolve("output/pdf/ks25-omnichannel-tiktok-review-design.pdf");
const W = 595.28;
const H = 841.89;
const C = {
  ink: [0.09, 0.12, 0.22],
  muted: [0.31, 0.36, 0.45],
  purple: [0.38, 0.08, 0.82],
  magenta: [0.78, 0.05, 0.73],
  teal: [0.02, 0.58, 0.55],
  pale: [0.96, 0.95, 0.99],
  paleTeal: [0.91, 0.98, 0.96],
  paleAmber: [1.0, 0.97, 0.88],
  border: [0.85, 0.87, 0.91],
  white: [1, 1, 1],
};

const pages = [];
let ops = [];

function rgb(values, stroke = false) {
  return `${values.map((v) => v.toFixed(3)).join(" ")} ${stroke ? "RG" : "rg"}`;
}

function rect(x, top, width, height, fill, stroke = null, lineWidth = 0.8) {
  const y = H - top - height;
  ops.push("q", rgb(fill), `${x} ${y} ${width} ${height} re f`);
  if (stroke) ops.push(rgb(stroke, true), `${lineWidth} w`, `${x} ${y} ${width} ${height} re S`);
  ops.push("Q");
}

function line(x1, top1, x2, top2, color = C.border, width = 1) {
  ops.push("q", rgb(color, true), `${width} w`, `${x1} ${H - top1} m ${x2} ${H - top2} l S`, "Q");
}

function escapePdf(text) {
  return String(text).normalize("NFKD").replace(/[^\x20-\x7E]/g, "").replace(/([\\()])/g, "\\$1");
}

function text(x, top, value, size = 10, font = "F1", color = C.ink) {
  const y = H - top - size;
  ops.push("q", rgb(color), "BT", `/${font} ${size} Tf`, `${x} ${y} Td`, `(${escapePdf(value)}) Tj`, "ET", "Q");
}

function wrap(value, maxChars = 78) {
  const words = String(value).split(/\s+/);
  const lines = [];
  let lineText = "";
  for (const word of words) {
    if (!lineText) lineText = word;
    else if ((lineText + " " + word).length <= maxChars) lineText += " " + word;
    else { lines.push(lineText); lineText = word; }
  }
  if (lineText) lines.push(lineText);
  return lines;
}

function paragraph(value, x, top, maxChars = 78, size = 9.5, leading = 14, color = C.muted) {
  const lines = wrap(value, maxChars);
  lines.forEach((row, i) => text(x, top + i * leading, row, size, "F1", color));
  return top + lines.length * leading;
}

function bullet(value, x, top, maxChars = 70, size = 9.2, leading = 13) {
  text(x, top, "-", size, "F2", C.teal);
  return paragraph(value, x + 13, top, maxChars, size, leading, C.muted);
}

function startPage(kicker, titleText, subtitle) {
  ops = [];
  rect(0, 0, W, 7, C.purple);
  text(42, 27, kicker.toUpperCase(), 8, "F2", C.teal);
  text(42, 43, titleText, 23, "F2", C.ink);
  paragraph(subtitle, 42, 77, 90, 9.5, 14, C.muted);
  line(42, 108, W - 42, 108, C.border, 0.8);
}

function section(titleText, top) {
  text(42, top, titleText, 13, "F2", C.ink);
  return top + 22;
}

function footer(pageNo) {
  line(42, 802, W - 42, 802, C.border, 0.7);
  text(42, 812, "KS25 Digital Studio | KS25 Omnichannel | Marketplace review design", 7.5, "F1", C.muted);
  text(W - 60, 812, `${pageNo} / 4`, 7.5, "F1", C.muted);
  pages.push(ops.join("\n"));
}

// Page 1: current scope and verified implementation status.
startPage("Product design and implementation", "KS25 Omnichannel", "Dokumen desain integrasi marketplace | Target pasar: Indonesia | Status diperbarui: 19 Desember 2026");
rect(42, 123, W - 84, 63, C.paleTeal, [0.51, 0.82, 0.73]);
text(56, 136, "STATUS IMPLEMENTASI", 8, "F2", C.teal);
paragraph("Alur kanal TikTok aktif: penjual menghubungkan toko dari tab Kanal, menyetujui akses melalui halaman otorisasi, lalu kembali ke KS25 otomatis. Workspace menampilkan status toko dan katalog produk aktual dari API.", 56, 151, 88, 9, 12, C.ink);

let y = section("1. Tujuan produk", 207);
y = paragraph("KS25 Omnichannel dirancang sebagai ruang kerja web bagi penjual untuk menghubungkan toko marketplace yang didukung, membaca katalog, dan mengembangkan pengelolaan operasional secara bertahap. Penjual memilih toko dan memberikan izin melalui alur otorisasi resmi platform. KS25 hanya akan memproses data yang diperlukan untuk fitur yang telah diaktifkan dan disetujui.", 42, y, 91, 9.5, 14, C.muted) + 13;

y = section("2. Cakupan fitur dan status", y);
const cards = [
  { x: 42, title: "Ruang kerja dan koneksi", status: "Otorisasi TikTok aktif", desc: "Tab Kanal memulai izin resmi, kembali ke KS25, dan menampilkan toko beserta status koneksinya." },
  { x: 222, title: "Katalog produk", status: "Baca katalog TikTok aktif", desc: "Meminta katalog toko yang diotorisasi dan menampilkan produk yang benar-benar dikembalikan API." },
  { x: 402, title: "Operasi lanjutan", status: "Belum tersedia", desc: "Edit lintas kanal, stok, pesanan, promosi, dan chat akan dibuat per tahap." },
];
for (const card of cards) {
  rect(card.x, y, 151, 139, C.white, C.border);
  rect(card.x, y, 151, 5, card.title === "Katalog produk" ? C.teal : C.purple);
  text(card.x + 12, y + 17, card.title, 9.3, "F2", C.ink);
  paragraph(card.status, card.x + 12, y + 36, 24, 8, 11, C.teal);
  paragraph(card.desc, card.x + 12, y + 73, 27, 8.2, 12, C.muted);
}
y += 157;

rect(42, y, W - 84, 112, C.pale, null);
text(56, y + 13, "Prinsip rancangan", 10, "F2", C.ink);
bullet("Mulai dengan akses baca katalog dan informasi toko yang paling dibutuhkan.", 56, y + 34, 77, 8.8, 12);
bullet("Perubahan pada listing hanya dilakukan setelah fitur, cakupan, dan konfirmasi penjual tersedia.", 56, y + 57, 77, 8.8, 12);
bullet("Setiap kanal memiliki status, izin, dan hasil sinkronisasi tersendiri.", 56, y + 84, 77, 8.8, 12);
footer(1);

// Page 2: architecture and data flow.
startPage("System design", "3. Arsitektur dan aliran data", "Komunikasi marketplace dilakukan dari server KS25; browser tidak menyimpan App Secret atau token akses marketplace.");
const boxes = [
  { x: 42, y: 163, w: 128, h: 62, title: "Penjual", sub: "Dashboard KS25" },
  { x: 233, y: 163, w: 137, h: 62, title: "KS25 Web", sub: "UI + backend API" },
  { x: 425, y: 163, w: 128, h: 62, title: "TikTok", sub: "Otorisasi penjual" },
  { x: 425, y: 310, w: 128, h: 62, title: "TikTok Open API", sub: "Shop + Product" },
  { x: 233, y: 310, w: 137, h: 62, title: "Penyimpanan server", sub: "Token + pemetaan toko" },
  { x: 42, y: 310, w: 128, h: 62, title: "Katalog KS25", sub: "Daftar produk terbaca" },
];
for (const b of boxes) {
  rect(b.x, b.y, b.w, b.h, C.white, C.border);
  text(b.x + 10, b.y + 13, b.title, 9, "F2", C.ink);
  text(b.x + 10, b.y + 35, b.sub, 7.8, "F1", C.muted);
}
// Connectors and labels.
line(170, 194, 233, 194, C.teal, 1.5); text(181, 177, "1. Hubungkan", 7.2, "F1", C.teal);
line(370, 194, 425, 194, C.purple, 1.5); text(374, 177, "2. Izin toko", 7.2, "F1", C.purple);
line(489, 225, 489, 310, C.purple, 1.5); text(495, 265, "3. Callback", 7.2, "F1", C.purple);
line(425, 341, 370, 341, C.teal, 1.5); text(374, 324, "4. API", 7.2, "F1", C.teal);
line(233, 341, 170, 341, C.teal, 1.5); text(175, 324, "5. Katalog", 7.2, "F1", C.teal);
line(106, 310, 106, 225, C.purple, 1.5); text(50, 264, "6. Tampilkan", 7.2, "F1", C.purple);

y = section("Data yang mengalir", 407);
y = bullet("Kode otorisasi bersifat sementara dan ditukar server dengan token sesuai dokumentasi TikTok.", 42, y, 86, 9, 13) + 4;
y = bullet("Token akses dan refresh ditangani di server dan tidak dikirim ke browser.", 42, y, 86, 9, 13) + 4;
y = bullet("Shop cipher dan identitas toko dipakai untuk mengikat permintaan API ke toko yang telah memberi izin.", 42, y, 86, 9, 13) + 4;
y = bullet("Data produk yang ditampilkan dibatasi pada toko, cakupan, dan izin yang diberikan penjual.", 42, y, 86, 9, 13) + 4;

rect(42, 548, W - 84, 112, C.paleTeal, null);
text(56, 562, "Penanganan kegagalan", 10, "F2", C.ink);
paragraph("KS25 akan menampilkan status per toko dan pesan kegagalan yang dapat ditindaklanjuti. Permintaan API yang gagal tidak boleh ditampilkan sebagai sinkronisasi berhasil. Pembacaan ulang katalog dapat digunakan untuk rekonsiliasi setelah koneksi pulih.", 56, 582, 88, 9, 13, C.muted);
footer(2);

// Page 3: seller journeys and product management.
startPage("Seller journeys", "4. Alur penggunaan utama", "Alur kanal TikTok berikut telah diterapkan untuk penjual Indonesia dan dapat direkam dari workspace KS25.");
y = section("A. Hubungkan toko TikTok", 132);
const flow = [
  "Pemilik atau anggota yang berwenang masuk ke KS25 dan memilih workspace usaha yang benar.",
  "Di tab Kanal, penjual memilih Hubungkan toko TikTok. KS25 memulai otorisasi aman dengan state satu kali.",
  "Penjual diarahkan ke halaman otorisasi, masuk dengan akun seller yang sesuai, memeriksa izin, lalu menyetujui akses.",
  "TikTok mengembalikan browser ke callback HTTPS KS25. Server memvalidasi state dan menukar kode secara otomatis; penjual tidak perlu menyalin kode.",
  "KS25 mengambil daftar toko yang memberi izin, lalu menampilkan nama, ID, wilayah, dan status koneksi di workspace.",
  "Pada tab Produk, penjual memilih toko dan meminta katalog. KS25 menampilkan jumlah produk serta produk/SKU yang dikembalikan API; katalog dapat dimuat ulang atau dipaginasi.",
];
for (let i = 0; i < flow.length; i++) {
  rect(42, y, 25, 25, i < 3 ? C.purple : C.teal);
  text(51, y + 6, String(i + 1), 9, "F2", C.white);
  y = paragraph(flow[i], 78, y + 1, 82, 9, 13, C.muted) + 11;
}

y += 4;
y = section("B. Katalog dan perubahan produk", y);
rect(42, y, W - 84, 157, C.white, C.border);
text(56, y + 14, "Tersedia - baca katalog", 9.3, "F2", C.teal);
paragraph("Produk diminta dari toko yang terhubung dan dipilih dalam mode yang sesuai. Layar menampilkan nama toko, ID, status koneksi, jumlah hasil, nama produk, ID produk, status produk, SKU, harga/stok bila dikembalikan API, serta pesan yang jelas saat hasil kosong atau permintaan gagal.", 56, y + 33, 79, 8.8, 13, C.muted);
text(56, y + 100, "Belum termasuk dalam versi ini", 9.3, "F2", C.purple);
paragraph("Versi ini hanya membaca katalog. Edit listing, stok, atau status belum tersedia; fitur tersebut perlu izin tulis dan peninjauan terpisah.", 56, y + 119, 79, 8.8, 13, C.muted);
y += 178;

rect(42, y, W - 84, 96, C.paleAmber, null);
text(56, y + 13, "Batasan versi", 9.5, "F2", [0.55, 0.34, 0.02]);
paragraph("Versi ini menghubungkan toko TikTok dan membaca katalog. Pembaruan harga dan stok produk tersedia sesuai izin aplikasi. Sinkronisasi pesanan, chat, dan promosi TikTok belum dinyatakan tersedia. Shopee tetap ditampilkan sebagai kanal terpisah.", 56, y + 33, 83, 8.8, 13, C.ink);
footer(3);

// Page 4: scope, safety and readiness checklist.
startPage("Permissions and readiness", "5. Izin, keamanan, dan kesiapan review", "Akses diminta bertahap sesuai fitur yang benar-benar berfungsi; cakupan tambahan diajukan saat fiturnya siap.");
const tableTop = 132;
const cols = [42, 207, 347, 553];
rect(42, tableTop, W - 84, 30, C.purple);
text(cols[0] + 10, tableTop + 9, "Cakupan API", 8.6, "F2", C.white);
text(cols[1] + 8, tableTop + 9, "Kebutuhan", 8.6, "F2", C.white);
text(cols[2] + 8, tableTop + 9, "Status rancangan", 8.6, "F2", C.white);
const rows = [
  ["Shop Authorized Information", "Menemukan toko yang memberi izin", "Digunakan untuk koneksi"],
  ["Product Basic", "Membaca katalog produk", "Digunakan untuk katalog"],
  ["Product Modify", "Mengedit listing/stok/status", "Belum diminta; perlu review"],
  ["Order Information", "Membaca data pesanan", "Tahap berikutnya"],
  ["Fulfillment / Promotions / Chat", "Operasi tambahan", "Belum ditentukan"],
];
let rowY = tableTop + 30;
for (let i = 0; i < rows.length; i++) {
  rect(42, rowY, W - 84, 45, i % 2 ? C.white : C.pale, C.border, 0.4);
  paragraph(rows[i][0], cols[0] + 10, rowY + 8, 25, 7.8, 10, C.ink);
  paragraph(rows[i][1], cols[1] + 8, rowY + 8, 22, 7.8, 10, C.muted);
  paragraph(rows[i][2], cols[2] + 8, rowY + 8, 33, 7.8, 10, C.teal);
  rowY += 45;
}

y = section("Kontrol keamanan", 407);
y = bullet("App Secret, access token, dan refresh token hanya digunakan oleh layanan server; jangan menaruhnya pada kode browser atau NEXT_PUBLIC variables.", 42, y, 87, 8.8, 12.5) + 3;
y = bullet("Gunakan HTTPS, validasi state OAuth, batasi akses database berdasarkan workspace, dan catat waktu otorisasi.", 42, y, 87, 8.8, 12.5) + 3;
y = bullet("Ketika penjual melepas otorisasi, hentikan penggunaan token dan hapus atau nonaktifkan kredensial sesuai kebijakan retensi.", 42, y, 87, 8.8, 12.5) + 3;
y = bullet("Webhook baru diproses setelah endpoint tersedia, tanda tangan diverifikasi, dan deduplikasi event dibuat.", 42, y, 87, 8.8, 12.5) + 7;

rect(42, 542, W - 84, 119, C.paleAmber, null);
text(56, 555, "Sebelum peninjauan aplikasi", 9.5, "F2", [0.55, 0.34, 0.02]);
const readiness = [
  "Otorisasi dan callback menghubungkan Development Shop tanpa menyalin kode.",
  "KS25 meminta daftar toko dan katalog melalui TikTok Open API setelah seller memberi izin.",
  "Rekam toko terhubung, lalu muat katalog dan tampilkan produk aktual dalam satu sesi.",
  "Unggah dokumen ini dan rekam deployment yang akan dikirim untuk ditinjau.",
];
let ry = 576;
for (const item of readiness) { ry = bullet(item, 56, ry, 82, 8.2, 10.5) + 1; }

text(42, 682, "Referensi teknis", 9, "F2", C.ink);
paragraph("Partner API App Review Process: partner.tiktokshop.com/docv2/page/app-review-process", 42, 699, 88, 7.4, 10, C.muted);
paragraph("Partner API Access Scopes: partner.tiktokshop.com/docv2/page/64f19916cb677b0286e76d9d", 42, 711, 88, 7.4, 10, C.muted);
paragraph("Partner Authorization Overview: partner.tiktokshop.com/docv2/page/authorization-overview-202407", 42, 723, 88, 7.4, 10, C.muted);
footer(4);

function makePdf(streams) {
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  const catalogRef = add("");
  const pagesRef = add("");
  const fontRegular = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const fontBold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageRefs = [];
  for (const stream of streams) {
    const streamBuffer = Buffer.from(stream, "ascii");
    const contentRef = add(`<< /Length ${streamBuffer.length} >>\nstream\n${stream}\nendstream`);
    const pageRef = add(`<< /Type /Page /Parent ${pagesRef} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >> >> /Contents ${contentRef} 0 R >>`);
    pageRefs.push(pageRef);
  }
  objects[catalogRef - 1] = `<< /Type /Catalog /Pages ${pagesRef} 0 R >>`;
  objects[pagesRef - 1] = `<< /Type /Pages /Kids [${pageRefs.map((ref) => `${ref} 0 R`).join(" ")}] /Count ${pageRefs.length} >>`;
  let pdf = "%PDF-1.4\n%KS25\n";
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, "ascii"));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, "ascii");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogRef} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, makePdf(pages));
console.log(OUT);
