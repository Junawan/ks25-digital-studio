import Link from "next/link";
import { ArrowLeft, Check, Clock3, PackageCheck, ShoppingBag, Store, Tag } from "lucide-react";

const plannedFeatures = [
  {
    icon: Store,
    title: "Kelola banyak toko",
    description: "Siapkan satu ruang kerja untuk toko Shopee, TikTok Shop, dan marketplace lain.",
  },
  {
    icon: PackageCheck,
    title: "Atur produk toko online",
    description: "Kelola informasi, varian, harga online, dan stok khusus marketplace.",
  },
  {
    icon: Tag,
    title: "Siapkan promo terpusat",
    description: "Rencanakan pembaruan promo dari satu tempat setelah koneksi kanal tersedia.",
  },
];

const channels = ["Shopee Seller", "TikTok Shop", "Marketplace lainnya"];

export default function OmnichannelPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-8">
      <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Kembali ke dashboard
      </Link>

      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-orange-500 via-rose-500 to-violet-700 p-6 text-white shadow-lg sm:p-10">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-sm font-semibold">
          <Clock3 className="h-4 w-4" /> Dalam Pengembangan
        </span>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl">Kelola toko online dari satu tempat</h1>
        <p className="mt-4 max-w-2xl text-sm leading-7 text-white/90 sm:text-base">
          KS25 Omnichannel sedang disiapkan untuk membantu mengelola produk dan promo di berbagai marketplace. Integrasi akan dilanjutkan setelah akses platform dan proses otorisasi toko tersedia.
        </p>
        <div className="mt-7 flex flex-wrap gap-2">
          {channels.map((channel) => (
            <span key={channel} className="rounded-full border border-white/30 bg-white/10 px-3 py-1.5 text-sm">{channel}</span>
          ))}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {plannedFeatures.map(({ icon: Icon, title, description }) => (
          <article key={title} className="rounded-2xl border bg-card p-5 shadow-sm">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700">
              <Icon className="h-5 w-5" />
            </span>
            <h2 className="mt-4 font-semibold">{title}</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p>
          </article>
        ))}
      </section>

      <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
          <div>
            <h2 className="font-semibold text-amber-950">Fitur belum diaktifkan</h2>
            <p className="mt-1 text-sm leading-6 text-amber-900">
              Halaman ini hanya menampilkan pengenalan modul. Belum ada data toko yang dibaca atau diubah, dan seluruh fitur tambah, edit, hapus, koneksi toko, serta sinkronisasi dinonaktifkan sampai persetujuan Open Platform selesai.
            </p>
          </div>
        </div>
        <ul className="mt-4 grid gap-2 text-sm text-amber-950 sm:grid-cols-2">
          <li className="flex items-center gap-2"><Check className="h-4 w-4 text-amber-700" /> Menunggu akses API Shopee</li>
          <li className="flex items-center gap-2"><Check className="h-4 w-4 text-amber-700" /> Persiapan integrasi kanal marketplace</li>
          <li className="flex items-center gap-2"><ShoppingBag className="h-4 w-4 text-amber-700" /> Koneksi toko belum tersedia</li>
          <li className="flex items-center gap-2"><PackageCheck className="h-4 w-4 text-amber-700" /> Pengelolaan produk belum tersedia</li>
        </ul>
      </section>
    </main>
  );
}
