"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, RefreshCw, Search, ShoppingBag } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";
import { toast } from "sonner";

type OrderStatus = "ALL" | "UNPAID" | "READY_TO_SHIP" | "PROCESSED" | "SHIPPED" | "COMPLETED" | "IN_CANCEL" | "CANCELLED" | "INVOICE_PENDING";
interface ShopeeOrder {
  orderSn: string;
  status: string;
  createTime: number | null;
  totalAmount: number | null;
  currency: string;
  shippingCarrier: string;
  packageNumber: string;
  trackingNumber: string;
  items: Array<{ name: string; variant: string; quantity: number; price: number | null; sku: string }>;
}
interface OrdersResponse {
  orders: ShopeeOrder[];
  more: boolean;
  nextCursor: string;
}

const statusOptions: Array<{ value: OrderStatus; label: string }> = [
  { value: "ALL", label: "Semua status" },
  { value: "UNPAID", label: "Belum dibayar" },
  { value: "READY_TO_SHIP", label: "Perlu dikirim" },
  { value: "PROCESSED", label: "Diproses" },
  { value: "SHIPPED", label: "Dikirim" },
  { value: "COMPLETED", label: "Selesai" },
  { value: "IN_CANCEL", label: "Pengajuan pembatalan" },
  { value: "CANCELLED", label: "Dibatalkan" },
  { value: "INVOICE_PENDING", label: "Menunggu invoice" },
];

const orderStatusLabels: Record<string, string> = Object.fromEntries(statusOptions.map(({ value, label }) => [value, label]));
const numberFormat = new Intl.NumberFormat("id-ID");
type ShipmentType = "ALL" | "REGULAR" | "INSTANT" | "EXPRESS" | "OTHER";
type FulfillmentStage = "ALL" | "TO_PROCESS" | "PROCESSED";

function shipmentType(order: ShopeeOrder): Exclude<ShipmentType, "ALL"> {
  const carrier = order.shippingCarrier.toLowerCase();
  if (/\binstant\b/.test(carrier)) return "INSTANT";
  if (/kilat|same[ -]?day|\bsameday\b/.test(carrier)) return "EXPRESS";
  if (/reguler|regular|standard|hemat|ekonomi/.test(carrier)) return "REGULAR";
  return "OTHER";
}

function dateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toUnixStart(date: string) {
  return Math.floor(new Date(`${date}T00:00:00`).getTime() / 1000);
}

function toUnixEnd(date: string) {
  if (date === dateInputValue(new Date())) return Math.floor(Date.now() / 1000);
  return Math.floor(new Date(`${date}T23:59:59`).getTime() / 1000);
}

function money(value: number | null, currency: string) {
  if (value === null) return "Total belum tersedia";
  try {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${currency} ${numberFormat.format(value)}`;
  }
}

export default function ShopeeOrderManager({ shopId, environment }: { shopId: string; environment: ShopeeEnvironment }) {
  const { user } = useAuth();
  const [orders, setOrders] = useState<ShopeeOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<OrderStatus>("ALL");
  const [shipmentTypeFilter, setShipmentTypeFilter] = useState<ShipmentType>("ALL");
  const [fulfillmentStage, setFulfillmentStage] = useState<FulfillmentStage>("ALL");
  const [search, setSearch] = useState("");
  const [cursor, setCursor] = useState("");
  const [more, setMore] = useState(false);
  const [selectedOrderSns, setSelectedOrderSns] = useState<string[]>([]);
  const [selectedLabelOrderSns, setSelectedLabelOrderSns] = useState<string[]>([]);
  const [cancelReason, setCancelReason] = useState("OUT_OF_STOCK");
  const [batching, setBatching] = useState(false);
  const [printingLabels, setPrintingLabels] = useState(false);
  const [dateTo, setDateTo] = useState(() => dateInputValue(new Date()));
  const [dateFrom, setDateFrom] = useState(() => {
    const date = new Date();
    date.setDate(date.getDate() - 6);
    return dateInputValue(date);
  });
  const lastRequestedStatus = useRef<OrderStatus | null>(null);

  const load = useCallback(async (nextCursor = "", append = false) => {
    if (!user || loading) return;
    const timeFrom = toUnixStart(dateFrom);
    const timeTo = toUnixEnd(dateTo);
    if (!Number.isFinite(timeFrom) || !Number.isFinite(timeTo) || timeTo <= timeFrom) {
      setError("Rentang tanggal tidak valid.");
      return;
    }
    if (timeTo - timeFrom > 15 * 24 * 60 * 60) {
      setError("Rentang tanggal maksimal 15 hari untuk setiap pencarian Shopee.");
      return;
    }

    setLoading(true);
    setError("");
    if (!append) {
      setOrders([]);
      setSelectedOrderSns([]);
      setCursor("");
      setMore(false);
      setLoaded(false);
    }
    try {
      const idToken = await user.getIdToken();
      const response = await fetch("/api/omnichannel/shopee/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ shopId, environment, status, cursor: nextCursor, timeFrom, timeTo }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as (OrdersResponse & {
        error?: string; shopeeError?: string; shopeeMessage?: string; requestId?: string;
      }) | null;
      if (!response.ok || !payload || !Array.isArray(payload.orders)) {
        const message = payload?.error === "shopee_api_error"
          ? `Shopee menolak permintaan pesanan${payload.shopeeError ? `: ${payload.shopeeError}` : ""}${payload.shopeeMessage ? ` — ${payload.shopeeMessage}` : ""}${payload.requestId ? ` (ID ${payload.requestId})` : ""}.`
          : payload?.error === "shopee_refresh_failed"
            ? "Otorisasi Shopee perlu diperbarui. Hubungkan ulang toko Live."
            : payload?.error === "invalid_time_range"
              ? "Rentang pencarian harus maksimal 15 hari."
              : "Pesanan Shopee gagal dimuat.";
        throw new Error(message);
      }
      setOrders((current) => append ? [...current, ...payload.orders] : payload.orders);
      setCursor(payload.nextCursor);
      setMore(payload.more);
      setLoaded(true);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Pesanan Shopee gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, environment, loading, shopId, status, user]);

  useEffect(() => {
    if (!user || lastRequestedStatus.current === status) return;
    lastRequestedStatus.current = status;
    void load();
  }, [load, status, user]);

  const visibleOrders = orders.filter((order) => {
    const query = search.trim().toLowerCase();
    const matchesQuery = !query || order.orderSn.toLowerCase().includes(query)
      || order.items.some((item) => item.name.toLowerCase().includes(query) || item.sku.toLowerCase().includes(query));
    const matchesShipment = shipmentTypeFilter === "ALL" || shipmentType(order) === shipmentTypeFilter;
    const matchesStage = fulfillmentStage === "ALL"
      || (fulfillmentStage === "TO_PROCESS" && order.status === "READY_TO_SHIP")
      || (fulfillmentStage === "PROCESSED" && ["PROCESSED", "SHIPPED"].includes(order.status));
    return matchesQuery && matchesShipment && matchesStage;
  });
  const cancellableOrders = visibleOrders.filter((order) => order.status === "UNPAID" || order.status === "READY_TO_SHIP");
  const countByShipment = (filter: ShipmentType) => orders.filter((order) => filter === "ALL" || shipmentType(order) === filter).length;
  const countByStage = (filter: FulfillmentStage) => orders.filter((order) => filter === "ALL"
    || (filter === "TO_PROCESS" && order.status === "READY_TO_SHIP")
    || (filter === "PROCESSED" && ["PROCESSED", "SHIPPED"].includes(order.status))).length;

  async function printSelectedLabels() {
    if (!user || !selectedLabelOrderSns.length || printingLabels) return;
    const selected = orders.filter((order) => selectedLabelOrderSns.includes(order.orderSn));
    if (!window.confirm(`Minta label/resi Shopee untuk ${selected.length} pesanan? Shopee hanya dapat membuat label jika pesanan dan layanan kirim memenuhi syarat.`)) return;
    setPrintingLabels(true);
    try {
      const request = async (action: string, rows: Array<{ orderSn: string; packageNumber?: string; trackingNumber?: string; documentType?: string }>) => fetch("/api/omnichannel/shopee/orders/shipping-documents", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action, shopId, environment, orders: rows }), cache: "no-store",
      });
      const records = selected.map((order) => ({ orderSn: order.orderSn, ...(order.packageNumber ? { packageNumber: order.packageNumber } : {}), ...(order.trackingNumber ? { trackingNumber: order.trackingNumber } : {}) }));
      const parameterResponse = await request("prepare", records);
      const parameterPayload = await parameterResponse.json().catch(() => null) as { result?: { result_list?: Array<{ order_sn?: string; suggest_shipping_document_type?: string; selectable_shipping_document_type?: string[]; fail_message?: string }> }; error?: string; shopeeMessage?: string } | null;
      if (!parameterResponse.ok) throw new Error(parameterPayload?.shopeeMessage ?? parameterPayload?.error ?? "Pilihan format resi gagal dimuat.");
      const parameterByOrder = new Map((parameterPayload?.result?.result_list ?? []).map((row) => [String(row.order_sn ?? ""), row]));
      const parameterFailures = (parameterPayload?.result?.result_list ?? []).filter((row) => row.fail_message);
      const documentOrders = records.flatMap((record) => {
        const parameter = parameterByOrder.get(record.orderSn);
        const documentType = parameter?.suggest_shipping_document_type ?? parameter?.selectable_shipping_document_type?.[0];
        return documentType && !parameter?.fail_message ? [{ ...record, documentType }] : [];
      });
      if (!documentOrders.length) throw new Error(parameterPayload?.result?.result_list?.[0]?.fail_message ?? "Shopee belum menyediakan format resi untuk pesanan terpilih.");
      const createResponse = await request("create", documentOrders);
      const createPayload = await createResponse.json().catch(() => null) as { error?: string; shopeeMessage?: string; requestId?: string; resultList?: Array<{ order_sn?: string; fail_error?: string; fail_message?: string }>; result?: { result_list?: Array<{ order_sn?: string; fail_error?: string; fail_message?: string }> } } | null;
      if (!createResponse.ok) {
        const rowErrors = (createPayload?.resultList ?? []).map((row) => `${row.order_sn ? `${row.order_sn}: ` : ""}${row.fail_message ?? row.fail_error ?? "gagal"}`);
        throw new Error(rowErrors.length ? `${rowErrors.join("; ")}${createPayload?.requestId ? ` · ID ${createPayload.requestId}` : ""}` : `${createPayload?.shopeeMessage ?? createPayload?.error ?? "Pembuatan label gagal."}${createPayload?.requestId ? ` · ID ${createPayload.requestId}` : ""}`);
      }
      const createFailures = createPayload?.result?.result_list?.filter((row) => row.fail_error || row.fail_message) ?? [];
      if (createFailures.length === documentOrders.length) {
        throw new Error(createFailures.map((row) => `${row.order_sn ?? "Pesanan"}: ${row.fail_message ?? row.fail_error}`).join("; "));
      }
      let statuses: Array<{ order_sn?: string; status?: string; fail_message?: string }> = [];
      for (let attempt = 0; attempt < 8; attempt += 1) {
        if (attempt > 0) await new Promise((resolve) => window.setTimeout(resolve, 1200));
        const resultResponse = await request("result", documentOrders);
        const resultPayload = await resultResponse.json().catch(() => null) as { result?: { result_list?: Array<{ order_sn?: string; status?: string; fail_message?: string }> }; error?: string; shopeeMessage?: string } | null;
        if (!resultResponse.ok) throw new Error(resultPayload?.shopeeMessage ?? resultPayload?.error ?? "Status label gagal diperiksa.");
        statuses = resultPayload?.result?.result_list ?? [];
        if (statuses.length && statuses.every((row) => row.status === "READY" || row.status === "FAILED")) break;
      }
      const failedStatuses = statuses.filter((row) => row.status === "FAILED");
      const readyCount = statuses.filter((row) => row.status === "READY").length;
      if (readyCount === 0) {
        const reason = failedStatuses.map((row) => row.fail_message).filter(Boolean).join("; ");
        throw new Error(reason || "Shopee masih memproses label setelah menunggu. Coba muat ulang dan cetak lagi beberapa saat nanti.");
      }
      const readyOrderSns = new Set(statuses.filter((row) => row.status === "READY").map((row) => row.order_sn).filter((orderSn): orderSn is string => Boolean(orderSn)));
      const ordersToDownload = readyOrderSns.size ? documentOrders.filter((order) => readyOrderSns.has(order.orderSn)) : documentOrders;
      const downloadResponse = await request("download", ordersToDownload);
      if (!downloadResponse.ok) {
        const failure = await downloadResponse.json().catch(() => null) as { shopeeMessage?: string; error?: string } | null;
        throw new Error(failure?.shopeeMessage ?? failure?.error ?? "File label gagal diunduh.");
      }
      const blob = await downloadResponse.blob();
      const extension = (downloadResponse.headers.get("content-type") ?? "").includes("html") ? "html" : "pdf";
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `shopee-resi-${Date.now()}.${extension}`; document.body.appendChild(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(`Label berhasil diunduh untuk ${readyCount} pesanan${parameterFailures.length || failedStatuses.length ? `; ${parameterFailures.length + failedStatuses.length} pesanan tidak dapat dicetak` : ""}.`);
      setSelectedLabelOrderSns([]);
    } catch (labelError) { toast.error(labelError instanceof Error ? labelError.message : "Label gagal dibuat."); }
    finally { setPrintingLabels(false); }
  }

  async function cancelSelectedOrders() {
    if (!user || !selectedOrderSns.length || batching) return;
    const confirmed = window.confirm(`Ajukan pembatalan untuk ${selectedOrderSns.length} pesanan terpilih? Tindakan ini dikirim langsung ke Shopee.`);
    if (!confirmed) return;
    setBatching(true);
    try {
      const response = await fetch("/api/omnichannel/shopee/orders/manage", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action: "cancel", shopId, environment, orderSns: selectedOrderSns, cancelReason }), cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { error?: string; successCount?: number; failureCount?: number; results?: Array<{ orderSn: string; success: boolean; error?: string }> } | null;
      if (!response.ok || !payload?.results) throw new Error(payload?.error === "shopee_refresh_failed" ? "Otorisasi Shopee perlu diperbarui." : "Pemrosesan massal pesanan gagal.");
      const succeeded = new Set(payload.results.filter((result) => result.success).map((result) => result.orderSn));
      setOrders((current) => current.map((order) => succeeded.has(order.orderSn) ? { ...order, status: "CANCELLED" } : order));
      setSelectedOrderSns([]);
      if (payload.failureCount) toast.error(`${payload.successCount ?? 0} berhasil, ${payload.failureCount} gagal. Periksa status pesanan dan coba ulang yang gagal.`);
      else toast.success(`${payload.successCount ?? 0} pesanan berhasil dibatalkan.`);
    } catch (batchError) { toast.error(batchError instanceof Error ? batchError.message : "Pembatalan massal gagal."); }
    finally { setBatching(false); }
  }

  return <section className="space-y-4">
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
      <div>
        <p className="inline-flex items-center gap-2 text-sm font-semibold"><ShoppingBag className="h-4 w-4 text-violet-700" />Pesanan Shopee {environment === "live" ? "Live" : "Sandbox"} · Toko {shopId}</p>
        <p className="mt-1 text-xs text-muted-foreground">Muat pesanan, saring hasil, lalu proses pembatalan beberapa pesanan belum dikirim sekaligus.</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading || !user}>
        {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
        {loaded ? "Terapkan filter & muat ulang" : "Muat ulang pesanan"}
      </Button>
    </div>

    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="space-y-1 text-xs text-muted-foreground">Dari tanggal<input type="date" className="h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground" value={dateFrom} max={dateTo} onChange={(event) => setDateFrom(event.target.value)} /></label>
      <label className="space-y-1 text-xs text-muted-foreground">Sampai tanggal<input type="date" className="h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground" value={dateTo} min={dateFrom} max={dateInputValue(new Date())} onChange={(event) => setDateTo(event.target.value)} /></label>
      <label className="space-y-1 text-xs text-muted-foreground">Status pesanan<select disabled={loading} className="h-10 w-full rounded-lg border bg-background px-3 text-sm text-foreground disabled:opacity-60" value={status} onChange={(event) => setStatus(event.target.value as OrderStatus)}>{statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
      <label className="space-y-1 text-xs text-muted-foreground">Cari pada hasil yang dimuat<span className="relative block"><Search className="absolute left-3 top-3 h-4 w-4" /><input className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm text-foreground" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nomor pesanan, nama, SKU" /></span></label>
    </div>
    <p className="text-xs text-muted-foreground">Rentang pencarian maksimal 15 hari. Hitungan menunjukkan pesanan yang sudah dimuat, bukan total toko. Muat halaman berikutnya untuk menambah hasil. Layanan yang tidak cukup jelas masuk ke “Lainnya”.</p>

    {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    {loading && <div className="flex items-center gap-2 rounded-xl border border-dashed p-5 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Memuat pesanan dari Shopee…</div>}
    {loaded && !loading && <div className="space-y-3"><div className="flex flex-wrap gap-2" role="group" aria-label="Filter tipe pesanan">{([
      ["ALL", "Semua"], ["REGULAR", "Reguler"], ["INSTANT", "Instant"], ["EXPRESS", "Pengiriman kilat"], ["OTHER", "Lainnya"],
    ] as Array<[ShipmentType, string]>).map(([value, label]) => <button key={value} type="button" aria-pressed={shipmentTypeFilter === value} onClick={() => setShipmentTypeFilter(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${shipmentTypeFilter === value ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{label} <span className="ml-1 font-semibold">{countByShipment(value)}</span></button>)}</div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter tahap pemrosesan">{([
        ["ALL", "Semua"], ["TO_PROCESS", "Perlu diproses"], ["PROCESSED", "Telah diproses"],
      ] as Array<[FulfillmentStage, string]>).map(([value, label]) => <button key={value} type="button" aria-pressed={fulfillmentStage === value} onClick={() => setFulfillmentStage(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${fulfillmentStage === value ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{label} <span className="ml-1 font-semibold">{countByStage(value)}</span></button>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-medium">{visibleOrders.length} pesanan ditampilkan dari {orders.length} hasil dimuat</p>
      <div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={cancellableOrders.length > 0 && cancellableOrders.every((order) => selectedOrderSns.includes(order.orderSn))} onChange={(event) => setSelectedOrderSns((current) => event.target.checked ? Array.from(new Set([...current, ...cancellableOrders.map((order) => order.orderSn)])).slice(0, 20) : current.filter((orderSn) => !cancellableOrders.some((order) => order.orderSn === orderSn)))} disabled={!cancellableOrders.length || batching}/>Pilih semua untuk pembatalan</label>
        <select aria-label="Alasan pembatalan" className="h-9 rounded-lg border bg-background px-2 text-xs" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)}><option value="OUT_OF_STOCK">Stok habis</option><option value="UNDELIVERABLE_AREA">Tidak dapat dikirim ke area</option></select>
        <Button type="button" size="sm" variant="destructive" onClick={() => void cancelSelectedOrders()} disabled={!selectedOrderSns.length || batching}>{batching ? "Memproses…" : `Batalkan ${selectedOrderSns.length} terpilih`}</Button>
      </div>
    </div></div>}
    {selectedOrderSns.length > 20 && <p role="alert" className="text-xs text-red-700">Pilih maksimal 20 pesanan per proses.</p>}
    {selectedLabelOrderSns.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50 p-3"><div><p className="text-sm font-medium text-orange-950">{selectedLabelOrderSns.length} pesanan dipilih untuk label · Maksimal 50</p><p className="mt-1 text-xs text-orange-900">Aksi ini meminta dan mengunduh label yang sudah diizinkan Shopee; belum mengatur pickup/dropoff atau menandai pesanan dikirim.</p></div><Button type="button" size="sm" onClick={() => void printSelectedLabels()} disabled={printingLabels}>{printingLabels ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ShoppingBag className="mr-2 h-4 w-4"/>}Buat & unduh resi</Button></div>}
    {loaded && !loading && orders.length === 0 && <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Tidak ada pesanan untuk rentang tanggal dan status ini.</div>}
    {visibleOrders.length > 0 && <div className="space-y-3">{visibleOrders.map((order) => <article key={order.orderSn} className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">{(order.status === "UNPAID" || order.status === "READY_TO_SHIP") && <input type="checkbox" aria-label={`Pilih pesanan ${order.orderSn} untuk pembatalan`} checked={selectedOrderSns.includes(order.orderSn)} disabled={batching || (!selectedOrderSns.includes(order.orderSn) && selectedOrderSns.length >= 20)} onChange={(event) => setSelectedOrderSns((current) => event.target.checked ? [...current, order.orderSn] : current.filter((orderSn) => orderSn !== order.orderSn))}/>}<div>{["READY_TO_SHIP", "PROCESSED", "SHIPPED"].includes(order.status) && <label className="mr-2 inline-flex items-center gap-1 text-xs"><input type="checkbox" aria-label={`Pilih pesanan ${order.orderSn} untuk label`} checked={selectedLabelOrderSns.includes(order.orderSn)} disabled={printingLabels || (!selectedLabelOrderSns.includes(order.orderSn) && selectedLabelOrderSns.length >= 50)} onChange={(event) => setSelectedLabelOrderSns((current) => event.target.checked ? [...current, order.orderSn] : current.filter((orderSn) => orderSn !== order.orderSn))}/>Resi</label>}<p className="font-semibold">{order.orderSn}</p><p className="mt-1 text-xs text-muted-foreground">{order.createTime ? new Date(order.createTime * 1000).toLocaleString("id-ID") : "Tanggal tidak tersedia"}</p></div></div>
        <div className="text-right"><span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-900">{orderStatusLabels[order.status] ?? order.status}</span>{order.shippingCarrier && <p className="mt-1 text-xs text-muted-foreground">{order.shippingCarrier}</p>}<p className="mt-2 text-sm font-semibold">{money(order.totalAmount, order.currency)}</p></div>
      </div>
      {order.items.length > 0 ? <ul className="mt-3 divide-y rounded-lg bg-muted/30 px-3">{order.items.map((item, index) => <li key={`${order.orderSn}-${item.sku}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><div><p className="font-medium">{item.name}{item.variant ? ` · ${item.variant}` : ""}</p><p className="text-xs text-muted-foreground">{item.sku ? `SKU ${item.sku} · ` : ""}Qty {numberFormat.format(item.quantity)}</p></div>{item.price !== null && <span className="text-muted-foreground">{money(item.price, order.currency)} / unit</span>}</li>)}</ul> : <p className="mt-3 rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">Rincian item tidak dikirim oleh API untuk pesanan ini.</p>}
    </article>)}</div>}
    {loaded && more && <Button type="button" variant="outline" onClick={() => void load(cursor, true)} disabled={loading || !cursor}>{loading ? "Memuat…" : "Muat pesanan berikutnya"}</Button>}
  </section>;
}
