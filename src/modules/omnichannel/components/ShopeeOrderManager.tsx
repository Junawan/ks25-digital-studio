"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LoaderCircle, RefreshCw, Search, ShoppingBag } from "lucide-react";
import { useAuth } from "@/core/providers/AuthProvider";
import { Button } from "@/components/ui/button";
import type { ShopeeEnvironment } from "../shopee/config";
import { toast } from "sonner";

type OrderStatusFilter = "ALL" | "UNPAID" | "TO_SHIP" | "SHIPPED" | "COMPLETED" | "RETURNS";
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

const statusOptions: Array<{ value: OrderStatusFilter; label: string }> = [
  { value: "TO_SHIP", label: "Perlu dikirim" },
  { value: "UNPAID", label: "Belum bayar" },
  { value: "SHIPPED", label: "Dikirim" },
  { value: "COMPLETED", label: "Selesai" },
  { value: "RETURNS", label: "Pembatalan/pengembalian" },
  { value: "ALL", label: "Semua" },
];

const orderStatusLabels: Record<string, string> = {
  UNPAID: "Belum bayar", READY_TO_SHIP: "Perlu dikirim", PROCESSED: "Telah diproses",
  SHIPPED: "Dikirim", TO_CONFIRM_RECEIVE: "Menunggu konfirmasi diterima", COMPLETED: "Selesai",
  IN_CANCEL: "Pengajuan pembatalan", CANCELLED: "Dibatalkan", TO_RETURN: "Pengembalian", INVOICE_PENDING: "Menunggu invoice",
};
const numberFormat = new Intl.NumberFormat("id-ID");
type ShipmentType = "ALL" | "REGULAR" | "INSTANT" | "EXPRESS" | "OTHER";

function shipmentType(order: ShopeeOrder): Exclude<ShipmentType, "ALL"> {
  const carrier = order.shippingCarrier.toLowerCase();
  if (/\binstant\b/.test(carrier)) return "INSTANT";
  if (/kilat|same[ -]?day|\bsameday\b/.test(carrier)) return "EXPRESS";
  if (/reguler|regular|standard|hemat|ekonomi/.test(carrier)) return "REGULAR";
  return "OTHER";
}

function money(value: number | null, currency: string) {
  if (value === null) return "Total belum tersedia";
  try {
    return new Intl.NumberFormat("id-ID", { style: "currency", currency, maximumFractionDigits: 0 }).format(value);
  } catch {
    return `${currency} ${numberFormat.format(value)}`;
  }
}

export default function ShopeeOrderManager({ shopId, shopName, environment }: { shopId: string; shopName: string; environment: ShopeeEnvironment }) {
  const { user } = useAuth();
  const [orders, setOrders] = useState<ShopeeOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>("TO_SHIP");
  const [fulfillmentFilter, setFulfillmentFilter] = useState<"ALL" | "READY_TO_SHIP" | "PROCESSED">("ALL");
  const [loadedStatuses, setLoadedStatuses] = useState<string[]>([]);
  const [massLabelMode, setMassLabelMode] = useState(false);
  const [courierFilter, setCourierFilter] = useState("ALL");
  const [shipmentTypeFilter, setShipmentTypeFilter] = useState<ShipmentType>("ALL");
  const [search, setSearch] = useState("");
  const [more, setMore] = useState(false);
  const [selectedOrderSns, setSelectedOrderSns] = useState<string[]>([]);
  const [selectedLabelOrderSns, setSelectedLabelOrderSns] = useState<string[]>([]);
  const [cancelReason, setCancelReason] = useState("OUT_OF_STOCK");
  const [batching, setBatching] = useState(false);
  const [printingLabels, setPrintingLabels] = useState(false);
  const [printingOrderSn, setPrintingOrderSn] = useState("");
  const loadSequence = useRef(0);

  const load = useCallback(async () => {
    if (!user) return;
    const sequence = ++loadSequence.current;
    const timeTo = Math.floor(Date.now() / 1000);
    const timeFrom = timeTo - 15 * 24 * 60 * 60;
    const queryStatuses: string[] = statusFilter === "TO_SHIP" ? ["READY_TO_SHIP", "PROCESSED"]
      : statusFilter === "UNPAID" ? ["UNPAID"]
        : statusFilter === "SHIPPED" ? ["SHIPPED", "TO_CONFIRM_RECEIVE"]
          : statusFilter === "COMPLETED" ? ["COMPLETED"]
            : statusFilter === "RETURNS" ? ["IN_CANCEL", "CANCELLED", "TO_RETURN"]
              : ["UNPAID", "READY_TO_SHIP", "PROCESSED", "SHIPPED", "TO_CONFIRM_RECEIVE", "COMPLETED", "IN_CANCEL", "CANCELLED", "TO_RETURN", "INVOICE_PENDING"];

    setLoading(true);
    setError("");
    setOrders([]); setLoadedStatuses(queryStatuses); setSelectedOrderSns([]); setSelectedLabelOrderSns([]); setMore(false); setLoaded(false);
    try {
      const idToken = await user.getIdToken();
      const collected = new Map<string, ShopeeOrder>();
      let capped = false;
      for (const queryStatus of queryStatuses) {
        const seenCursors = new Set<string>();
        let nextCursor = "";
        let hasMore = true;
        let pageCount = 0;
        while (hasMore && pageCount < 1000) {
          const response = await fetch("/api/omnichannel/shopee/orders", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ shopId, environment, status: queryStatus, cursor: nextCursor, timeFrom, timeTo }),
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
                : "Pesanan Shopee gagal dimuat.";
            throw new Error(message);
          }
          if (sequence !== loadSequence.current) return;
          payload.orders.forEach((order) => collected.set(order.orderSn, order));
          setOrders([...collected.values()].sort((a, b) => (b.createTime ?? 0) - (a.createTime ?? 0)));
          hasMore = payload.more;
          nextCursor = payload.nextCursor;
          pageCount += 1;
          if (hasMore && (!nextCursor || seenCursors.has(nextCursor))) throw new Error("Shopee mengulang kursor halaman. Muat ulang pesanan untuk mencoba lagi.");
          if (nextCursor) seenCursors.add(nextCursor);
        }
        if (hasMore) capped = true;
      }
      if (sequence !== loadSequence.current) return;
      setMore(capped);
      setLoaded(true);
    } catch (loadError) {
      if (sequence === loadSequence.current) setError(loadError instanceof Error ? loadError.message : "Pesanan Shopee gagal dimuat.");
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }, [environment, shopId, statusFilter, user]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, user]);

  function matchesStatus(order: ShopeeOrder, filter: OrderStatusFilter) {
    if (filter === "ALL") return true;
    if (filter === "TO_SHIP") return ["READY_TO_SHIP", "PROCESSED"].includes(order.status);
    if (filter === "RETURNS") return ["IN_CANCEL", "CANCELLED", "TO_RETURN"].includes(order.status);
    if (filter === "SHIPPED") return ["SHIPPED", "TO_CONFIRM_RECEIVE"].includes(order.status);
    return order.status === filter;
  }

  const fulfillmentOrders = orders.filter((order) => statusFilter !== "TO_SHIP" || fulfillmentFilter === "ALL" || order.status === fulfillmentFilter);
  const courierOptions = Array.from(new Set(fulfillmentOrders.map((order) => order.shippingCarrier.trim() || "Kurir belum tersedia")));
  const visibleOrders = orders.filter((order) => {
    const query = search.trim().toLowerCase();
    const matchesQuery = !query || order.orderSn.toLowerCase().includes(query)
      || order.items.some((item) => item.name.toLowerCase().includes(query) || item.sku.toLowerCase().includes(query));
    const matchesShipment = shipmentTypeFilter === "ALL" || shipmentType(order) === shipmentTypeFilter;
    const matchesFulfillment = statusFilter !== "TO_SHIP" || fulfillmentFilter === "ALL" || order.status === fulfillmentFilter;
    const orderCourier = order.shippingCarrier.trim() || "Kurir belum tersedia";
    const matchesCourier = !massLabelMode || courierFilter === "ALL" || orderCourier === courierFilter;
    return matchesQuery && matchesShipment && matchesStatus(order, statusFilter) && matchesFulfillment && matchesCourier;
  });
  const cancellableOrders = visibleOrders.filter((order) => order.status === "UNPAID" || order.status === "READY_TO_SHIP");
  const countByShipment = (filter: ShipmentType) => orders.filter((order) => filter === "ALL" || shipmentType(order) === filter).length;
  const statusesForFilter = (filter: OrderStatusFilter) => filter === "TO_SHIP" ? ["READY_TO_SHIP", "PROCESSED"] : filter === "UNPAID" ? ["UNPAID"] : filter === "SHIPPED" ? ["SHIPPED", "TO_CONFIRM_RECEIVE"] : filter === "COMPLETED" ? ["COMPLETED"] : filter === "RETURNS" ? ["IN_CANCEL", "CANCELLED", "TO_RETURN"] : ["UNPAID", "READY_TO_SHIP", "PROCESSED", "SHIPPED", "TO_CONFIRM_RECEIVE", "COMPLETED", "IN_CANCEL", "CANCELLED", "TO_RETURN", "INVOICE_PENDING"];
  const countByStatus = (filter: OrderStatusFilter) => statusesForFilter(filter).every((status) => loadedStatuses.includes(status)) ? orders.filter((order) => matchesStatus(order, filter)).length : null;

  function toggleLabelSelection(order: ShopeeOrder, checked: boolean) {
    if (checked) {
      const selectedOrders = orders.filter((candidate) => selectedLabelOrderSns.includes(candidate.orderSn));
      const selectedCourier = selectedOrders[0]?.shippingCarrier.trim() || "Kurir belum tersedia";
      const orderCourier = order.shippingCarrier.trim() || "Kurir belum tersedia";
      if (selectedOrders.length && selectedCourier !== orderCourier) {
        toast.error(`Proses massal harus memakai satu kurir. Selesaikan atau batalkan pilihan ${selectedCourier} terlebih dahulu.`);
        return;
      }
      setSelectedLabelOrderSns((current) => current.includes(order.orderSn) ? current : [...current, order.orderSn].slice(0, 50));
    } else {
      setSelectedLabelOrderSns((current) => current.filter((orderSn) => orderSn !== order.orderSn));
    }
  }

  async function printSelectedLabels(orderSn?: string) {
    if (!user || printingLabels || printingOrderSn) return;
    const selected = orderSn
      ? orders.filter((order) => order.orderSn === orderSn)
      : orders.filter((order) => selectedLabelOrderSns.includes(order.orderSn));
    if (!selected.length) return;
    if (!window.confirm(`Minta label/resi Shopee untuk ${selected.length} pesanan? Shopee hanya dapat membuat label jika pesanan dan layanan kirim memenuhi syarat.`)) return;
    const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || window.matchMedia("(max-width: 767px)").matches;
    const previewTab = isMobile ? null : window.open("about:blank", "_blank");
    if (orderSn) setPrintingOrderSn(orderSn);
    else setPrintingLabels(true);
    try {
      const request = async (action: string, rows: Array<{ orderSn: string; packageNumber?: string; trackingNumber?: string; documentType?: string; status?: string }>) => fetch("/api/omnichannel/shopee/orders/shipping-documents", {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ action, shopId, environment, orders: rows }), cache: "no-store",
      });
      const records = selected.map((order) => ({ orderSn: order.orderSn, status: order.status, ...(order.packageNumber ? { packageNumber: order.packageNumber } : {}) }));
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
      const downloaded: Array<{ orderSn: string; url: string }> = [];
      const downloadFailures: string[] = [];
      for (const order of ordersToDownload) {
        const downloadResponse = await request("download", [order]);
        const contentType = downloadResponse.headers.get("content-type") ?? "";
        if (!downloadResponse.ok || contentType.includes("application/json")) {
          const failure = await downloadResponse.json().catch(() => null) as { shopeeMessage?: string; error?: string } | null;
          downloadFailures.push(`${order.orderSn}: ${failure?.shopeeMessage ?? failure?.error ?? "Unduhan resi gagal"}`);
          continue;
        }
        const blob = await downloadResponse.blob();
        downloaded.push({ orderSn: order.orderSn, url: URL.createObjectURL(blob) });
      }
      if (!downloaded.length) throw new Error(downloadFailures.join("; ") || "File label gagal diunduh.");
      if (previewTab) {
        if (downloaded.length === 1) {
          previewTab.location.href = downloaded[0].url;
        } else {
          const htmlEscape = (value: string) => value.replace(/[&<>\"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" })[character] ?? character);
          const sections = downloaded.map(({ orderSn: labelOrderSn, url }) => `<section><h2>Pesanan ${htmlEscape(labelOrderSn)}</h2><p><a href="${url}" target="_blank" rel="noopener">Buka resi di tab baru</a></p><iframe src="${url}" title="Resi ${htmlEscape(labelOrderSn)}"></iframe></section>`).join("");
          const viewer = new Blob([`<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Resi Shopee</title><style>body{font:16px Arial,sans-serif;margin:24px;color:#222}section{margin:0 0 28px;padding:16px;border:1px solid #ddd;border-radius:12px}iframe{width:100%;height:78vh;border:0}a{color:#087e76}</style><h1>Resi Shopee (${downloaded.length} pesanan)</h1><p>Gunakan tombol cetak atau unduh pada penampil PDF untuk tiap resi.</p>${sections}</html>`], { type: "text/html" });
          previewTab.location.href = URL.createObjectURL(viewer);
        }
        window.setTimeout(() => downloaded.forEach(({ url }) => URL.revokeObjectURL(url)), 10 * 60 * 1000);
      } else {
        downloaded.forEach(({ orderSn: labelOrderSn, url }) => {
          const anchor = document.createElement("a"); anchor.href = url; anchor.download = `shopee-resi-${labelOrderSn}.pdf`; document.body.appendChild(anchor); anchor.click(); anchor.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        });
      }
      toast.success(`${previewTab ? "Pratinjau resi dibuka di tab baru" : "Label berhasil diunduh"} untuk ${downloaded.length} pesanan${downloadFailures.length || parameterFailures.length || failedStatuses.length ? `; ${downloadFailures.length + parameterFailures.length + failedStatuses.length} pesanan gagal: ${[...downloadFailures, ...parameterFailures.map((row) => row.fail_message ?? "Format resi tidak tersedia"), ...failedStatuses.map((row) => row.fail_message ?? "Pembuatan resi gagal")].join("; ")}` : ""}.`);
      setSelectedLabelOrderSns([]);
    } catch (labelError) { previewTab?.close(); toast.error(labelError instanceof Error ? labelError.message : "Label gagal dibuat."); }
    finally { if (orderSn) setPrintingOrderSn(""); else setPrintingLabels(false); }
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
        <p className="inline-flex items-center gap-2 text-sm font-semibold"><ShoppingBag className="h-4 w-4 text-violet-700" />Pesanan Shopee {environment === "live" ? "Live" : "Sandbox"} · {shopName} · ID {shopId}</p>
        <p className="mt-1 text-xs text-muted-foreground">Muat pesanan, saring hasil, lalu proses pembatalan beberapa pesanan belum dikirim sekaligus.</p>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading || !user}>
        {loading ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
        {loaded ? "Muat ulang pesanan" : "Muat pesanan"}
      </Button>
    </div>

    <p className="text-xs text-muted-foreground">Daftar dimuat sesuai status yang dipilih. Shopee mewajibkan rentang waktu maksimal 15 hari per permintaan; modul memakai 15 hari terakhir tanpa menampilkan filter tanggal.</p>

    {error && <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
    {loading && <div className="flex items-center gap-2 rounded-xl border border-dashed p-5 text-sm text-muted-foreground"><LoaderCircle className="h-4 w-4 animate-spin" />Memuat pesanan dari Shopee…</div>}
    {!loading && <div className="space-y-3"><div className="flex flex-wrap gap-2" role="group" aria-label="Filter status pesanan">{statusOptions.map(({ value, label }) => <button key={value} type="button" aria-pressed={statusFilter === value} onClick={() => { setStatusFilter(value); setFulfillmentFilter("ALL"); setCourierFilter("ALL"); setSelectedLabelOrderSns([]); }} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${statusFilter === value ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{label} <span className="ml-1 font-semibold">{countByStatus(value) ?? "—"}</span></button>)}</div>
      {statusFilter === "TO_SHIP" && <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter status pengiriman"><span className="mr-1 text-xs text-muted-foreground">Status pesanan</span>{([ ["ALL", "Semua"], ["READY_TO_SHIP", "Perlu diproses"], ["PROCESSED", "Telah diproses"] ] as Array<[typeof fulfillmentFilter, string]>).map(([value, label]) => <button key={value} type="button" aria-pressed={fulfillmentFilter === value} onClick={() => { setFulfillmentFilter(value); setCourierFilter("ALL"); setSelectedLabelOrderSns([]); }} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${fulfillmentFilter === value ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{label} <span className="ml-1 font-semibold">{value === "ALL" ? orders.length : orders.filter((order) => order.status === value).length}</span></button>)}</div>}
      {statusFilter === "TO_SHIP" && <div className="rounded-xl border bg-muted/20 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-sm font-medium">Proses / cetak resi massal</p><p className="text-xs text-muted-foreground">Pilih satu kurir agar paket dapat diproses bersama.</p></div><Button type="button" size="sm" variant={massLabelMode ? "default" : "outline"} onClick={() => { setMassLabelMode((current) => !current); setCourierFilter("ALL"); setSelectedLabelOrderSns([]); }}>{massLabelMode ? "Tutup pilihan kurir" : "Pilih kurir untuk cetak massal"}</Button></div>
        {massLabelMode && <><div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter kurir pengiriman"><button type="button" aria-pressed={courierFilter === "ALL"} onClick={() => { setCourierFilter("ALL"); setSelectedLabelOrderSns([]); }} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${courierFilter === "ALL" ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>Semua kurir <span className="ml-1 font-semibold">{fulfillmentOrders.length}</span></button>{courierOptions.map((courier) => <button key={courier} type="button" aria-pressed={courierFilter === courier} onClick={() => { setCourierFilter(courier); setSelectedLabelOrderSns([]); }} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${courierFilter === courier ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{courier} <span className="ml-1 font-semibold">{fulfillmentOrders.filter((order) => (order.shippingCarrier.trim() || "Kurir belum tersedia") === courier).length}</span></button>)}</div>{courierFilter !== "ALL" && <Button type="button" size="sm" variant="outline" className="mt-3" onClick={() => { const eligible = visibleOrders.filter((order) => ["READY_TO_SHIP", "PROCESSED", "SHIPPED"].includes(order.status)); setSelectedLabelOrderSns(eligible.slice(0, 50).map((order) => order.orderSn)); if (eligible.length > 50) toast.info("Maksimal 50 resi dipilih. Proses sisanya dalam kelompok berikutnya."); }} disabled={!fulfillmentOrders.length}>Pilih semua {courierFilter} untuk resi</Button>}</>}
      </div>}
      <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-xs text-muted-foreground">Cari pesanan yang dimuat<span className="relative block"><Search className="absolute left-3 top-3 h-4 w-4" /><input className="h-10 w-full rounded-lg border bg-background pl-9 pr-3 text-sm text-foreground" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nomor pesanan, nama, SKU" /></span></label></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter tipe pesanan">{([
      ["ALL", "Semua"], ["REGULAR", "Reguler"], ["INSTANT", "Instant"], ["EXPRESS", "Pengiriman kilat"], ["OTHER", "Lainnya"],
    ] as Array<[ShipmentType, string]>).map(([value, label]) => <button key={value} type="button" aria-pressed={shipmentTypeFilter === value} onClick={() => setShipmentTypeFilter(value)} className={`rounded-full border px-3 py-1.5 text-xs font-medium ${shipmentTypeFilter === value ? "border-orange-500 bg-orange-50 text-orange-800" : "bg-background text-muted-foreground hover:bg-muted"}`}>{label} <span className="ml-1 font-semibold">{countByShipment(value)}</span></button>)}</div>
    <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-medium">{visibleOrders.length} pesanan ditampilkan dari {orders.length} pesanan yang dimuat</p>
      <div className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={cancellableOrders.length > 0 && cancellableOrders.every((order) => selectedOrderSns.includes(order.orderSn))} onChange={(event) => setSelectedOrderSns((current) => event.target.checked ? Array.from(new Set([...current, ...cancellableOrders.map((order) => order.orderSn)])).slice(0, 20) : current.filter((orderSn) => !cancellableOrders.some((order) => order.orderSn === orderSn)))} disabled={!cancellableOrders.length || batching}/>Pilih semua untuk pembatalan</label>
        <select aria-label="Alasan pembatalan" className="h-9 rounded-lg border bg-background px-2 text-xs" value={cancelReason} onChange={(event) => setCancelReason(event.target.value)}><option value="OUT_OF_STOCK">Stok habis</option><option value="UNDELIVERABLE_AREA">Tidak dapat dikirim ke area</option></select>
        <Button type="button" size="sm" variant="destructive" onClick={() => void cancelSelectedOrders()} disabled={!selectedOrderSns.length || batching}>{batching ? "Memproses…" : `Batalkan ${selectedOrderSns.length} terpilih`}</Button>
      </div>
    </div></div>}
    {selectedOrderSns.length > 20 && <p role="alert" className="text-xs text-red-700">Pilih maksimal 20 pesanan per proses.</p>}
    {selectedLabelOrderSns.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50 p-3"><div><p className="text-sm font-medium text-orange-950">{selectedLabelOrderSns.length} pesanan dipilih untuk label · Maksimal 50</p><p className="mt-1 text-xs text-orange-900">Desktop membuka pratinjau di tab baru; perangkat mobile mengunduh file. Aksi ini belum mengatur pickup/dropoff atau menandai pesanan dikirim.</p></div><Button type="button" size="sm" onClick={() => void printSelectedLabels()} disabled={printingLabels || Boolean(printingOrderSn)}>{printingLabels ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ShoppingBag className="mr-2 h-4 w-4"/>}Buat & tampilkan resi</Button></div>}
    {loaded && !loading && visibleOrders.length === 0 && <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Tidak ada pesanan untuk status ini dalam 15 hari terakhir.</div>}
    {visibleOrders.length > 0 && <div className="space-y-3">{visibleOrders.map((order) => <article key={order.orderSn} className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">{(order.status === "UNPAID" || order.status === "READY_TO_SHIP") && <input type="checkbox" aria-label={`Pilih pesanan ${order.orderSn} untuk pembatalan`} checked={selectedOrderSns.includes(order.orderSn)} disabled={batching || (!selectedOrderSns.includes(order.orderSn) && selectedOrderSns.length >= 20)} onChange={(event) => setSelectedOrderSns((current) => event.target.checked ? [...current, order.orderSn] : current.filter((orderSn) => orderSn !== order.orderSn))}/>}<div>{["READY_TO_SHIP", "PROCESSED", "SHIPPED"].includes(order.status) && <label className="mr-2 inline-flex items-center gap-1 text-xs"><input type="checkbox" aria-label={`Pilih pesanan ${order.orderSn} untuk label`} checked={selectedLabelOrderSns.includes(order.orderSn)} disabled={printingLabels || Boolean(printingOrderSn) || (!selectedLabelOrderSns.includes(order.orderSn) && selectedLabelOrderSns.length >= 50)} onChange={(event) => toggleLabelSelection(order, event.target.checked)}/>Resi</label>}<p className="font-semibold">{order.orderSn}</p><p className="mt-1 text-xs text-muted-foreground">{order.createTime ? new Date(order.createTime * 1000).toLocaleString("id-ID") : "Tanggal tidak tersedia"}</p></div></div>
        <div className="text-right"><span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-900">{orderStatusLabels[order.status] ?? order.status}</span>{order.shippingCarrier && <p className="mt-1 text-xs text-muted-foreground">{order.shippingCarrier}</p>}<p className="mt-2 text-sm font-semibold">{money(order.totalAmount, order.currency)}</p>{["READY_TO_SHIP", "PROCESSED", "SHIPPED"].includes(order.status) && <Button type="button" size="sm" className="mt-2" onClick={() => void printSelectedLabels(order.orderSn)} disabled={printingLabels || Boolean(printingOrderSn)}>{printingOrderSn === order.orderSn ? <LoaderCircle className="mr-2 h-4 w-4 animate-spin"/> : <ShoppingBag className="mr-2 h-4 w-4"/>}{order.status === "PROCESSED" || order.status === "SHIPPED" ? "Cetak resi" : "Proses & cetak resi"}</Button>}</div>
      </div>
      {order.items.length > 0 ? <ul className="mt-3 divide-y rounded-lg bg-muted/30 px-3">{order.items.map((item, index) => <li key={`${order.orderSn}-${item.sku}-${index}`} className="flex flex-wrap justify-between gap-2 py-2 text-sm"><div><p className="font-medium">{item.name}{item.variant ? ` · ${item.variant}` : ""}</p><p className="text-xs text-muted-foreground">{item.sku ? `SKU ${item.sku} · ` : ""}Qty {numberFormat.format(item.quantity)}</p></div>{item.price !== null && <span className="text-muted-foreground">{money(item.price, order.currency)} / unit</span>}</li>)}</ul> : <p className="mt-3 rounded-lg bg-muted/30 p-3 text-xs text-muted-foreground">Rincian item tidak dikirim oleh API untuk pesanan ini.</p>}
    </article>)}</div>}
    {loaded && more && <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">Daftar mencapai batas pengaman pemuatan. Saring status atau muat ulang untuk melanjutkan.</p>}
  </section>;
}
