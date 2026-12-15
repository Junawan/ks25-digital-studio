import Link from "next/link";
import { ArrowLeft, CheckCircle2, Circle, ExternalLink, KeyRound, PlugZap, Store } from "lucide-react";
import ShopeeConnectButton from "../components/ShopeeConnectButton";
import ShopeeConnectedShops from "../components/ShopeeConnectedShops";

const setupSteps = [
  {
    title: "Daftarkan domain callback sandbox",
    description: "Edit aplikasi Kelola Shopee di console, lalu isi Test Redirect URL Domain dengan domain publik KS25 yang menjalankan modul ini. Kolom tersebut harus cocok dengan domain callback.",
  },
  {
    title: "Tetapkan alamat callback",
    description: "Alamat callback lengkapnya adalah https://domain-KS25-Anda/api/omnichannel/shopee/callback. Simpan alamat itu sebagai SHOPEE_REDIRECT_URI di konfigurasi server.",
  },
  {
    title: "Mulai otorisasi toko uji",
    description: "Setelah domain terdaftar dan callback server dikonfigurasi, gunakan tombol di bawah untuk membuka otorisasi sandbox Shopee.",
  },
];

const hasPartnerCredentials = Boolean(process.env.SHOPEE_PARTNER_ID && process.env.SHOPEE_PARTNER_KEY);
const hasRedirectUri = Boolean(process.env.SHOPEE_REDIRECT_URI);
const canStartAuthorization = hasPartnerCredentials && hasRedirectUri;

export default function OmnichannelPage() {
  return (
    <main className="mx-auto max-w-5xl space-y-7">
      <Link href="/dashboard" className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Kembali ke dashboard
      </Link>

      <section className="overflow-hidden rounded-3xl bg-gradient-to-br from-orange-500 via-rose-500 to-violet-700 p-6 text-white shadow-lg sm:p-9">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-sm font-semibold">
          <PlugZap className="h-4 w-4" /> Shopee Sandbox · Developing
        </span>
        <h1 className="mt-5 max-w-3xl text-3xl font-bold tracking-tight sm:text-4xl">Hubungkan toko ke KS25 Omnichannel</h1>
        <p className="mt-3 max-w-2xl text-sm leading-7 text-white/90 sm:text-base">
          Aplikasi Kelola Shopee sudah dibuat dengan Test Partner ID. Kita siapkan callback dan sambungkan toko uji melalui sandbox sebelum mengaktifkan integrasi live.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="https://open.shopee.com/console/app" target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-orange-700 transition hover:bg-orange-50">
            Buka App List Shopee <ExternalLink className="h-4 w-4" />
          </a>
          <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 text-sm font-medium">
            <Store className="h-4 w-4" /> {hasPartnerCredentials ? "Kredensial sandbox tersedia" : "Kredensial sandbox belum lengkap"}
          </span>
        </div>
        <div className="mt-5">
          <ShopeeConnectButton disabled={!canStartAuthorization} />
          {!hasRedirectUri && <p className="mt-2 text-xs text-white/85">Lengkapi domain dan URL callback terlebih dahulu untuk mengaktifkan tombol.</p>}
        </div>
      </section>

      <ShopeeConnectedShops />

      <section className="grid gap-6 lg:grid-cols-[1.35fr_0.85fr]">
        <div className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
          <h2 className="text-lg font-semibold">Langkah berikutnya di console</h2>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Aplikasi uji sudah tersedia. Callback perlu disamakan antara console Shopee dan konfigurasi server KS25.</p>
          <ol className="mt-5 space-y-5">
            {setupSteps.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-100 text-sm font-bold text-orange-700">{index + 1}</span>
                <div><h3 className="font-medium">{step.title}</h3><p className="mt-1 text-sm leading-6 text-muted-foreground">{step.description}</p></div>
              </li>
            ))}
          </ol>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex items-center gap-2">
              {hasPartnerCredentials && hasRedirectUri ? <CheckCircle2 className="h-5 w-5 text-emerald-600" /> : <Circle className="h-5 w-5 text-amber-600" />}
              <h2 className="font-semibold">Status integrasi</h2>
            </div>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              {!hasPartnerCredentials
                ? "Partner ID atau Partner Key sandbox belum ditemukan pada konfigurasi server."
                : !hasRedirectUri
                  ? "Partner ID dan Partner Key sandbox tersedia. Tambahkan callback setelah domain publik KS25 ditetapkan."
                  : "Kredensial sandbox dan URL callback tersedia. Otorisasi uji siap dimulai."}
            </p>
            <div className="mt-4 flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
              Partner Key hanya dibaca server. Gunakan konfigurasi server SHOPEE_PARTNER_ID, SHOPEE_PARTNER_KEY, dan SHOPEE_REDIRECT_URI; jangan gunakan awalan NEXT_PUBLIC_.
            </div>
          </div>
          <div className="rounded-2xl border border-violet-200 bg-violet-50 p-5">
            <h2 className="font-semibold text-violet-950">Sesudah toko terhubung</h2>
            <p className="mt-2 text-sm leading-6 text-violet-900">Kita lanjutkan dengan daftar toko, katalog produk, dan sinkronisasi bertahap. Perubahan ke toko baru dilakukan setelah pemilik toko memberi otorisasi.</p>
          </div>
        </aside>
      </section>
    </main>
  );
}
