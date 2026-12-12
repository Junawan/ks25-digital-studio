"use client";

import { useState, useRef, useEffect } from "react";

import PageHeader
from "@/modules/pos/shared/components/PageHeader";

import { Button }
from "@/shared/components/ui/button";

import CartCard
from "../components/CartCard";

import CartSummary
from "../components/CartSummary";

import TransactionToolbar
from "../components/TransactionToolbar";

import { useTransaction }
from "../hooks/useTransaction";

import { useProducts } from "@/modules/pos/product/hooks/useProducts";

import { useWorkspace } from "@/core/workspace/WorkspaceProvider";

import { useProductSearch } from "../hooks/useProductSearch";

import SearchResult from "../components/SearchResult";

import VariantPickerDialog from "../components/VariantPickerDialog";
import { Product } from "../../product/types/product";

import { scannerDI, usbScanner }
from "@/modules/pos/shared/scanner/di/scanner";
import ScannerPairingDialog from "../../shared/scanner/components/ScannerPairingDialog";
import { beep } from "../../shared/utils/beep";
import { Capacitor } from "@capacitor/core";
import { BarcodeService } from "../../shared/barcode/services/BarcodeService";
import CheckoutForm
from "../components/CheckoutForm";
import PaymentDialog
from "../components/PaymentDialog";
import { transactionDI } from "../di/transaction";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import PaymentSuccessDialog from "../components/PaymentSuccessDialog";
import { printReceipt } from "../../shared/print/printerReceipt";
import { getPosSettingsUseCase } from "../../settings/di";
import { printInvoice } from "../../shared/print/printInvoice";
import type { CommercialInvoiceDetails } from "../../shared/print/printInvoice";
import type { CartItem, Transaction } from "../types/transaction";
import CommercialInvoiceOptionsDialog from "../../shared/print/CommercialInvoiceOptionsDialog";
import PackingListOptionsDialog from "../../shared/print/PackingListOptionsDialog";
import { printPackingList } from "../../shared/print/printPackingList";
import type { PackingListDetails } from "../../shared/print/printPackingList";
import { resolveTransactionHsCodes } from "../../shared/print/resolveTransactionHsCodes";
import { draftTransactionDI }
from "../di/draftTransaction";

import type { DraftTransaction }
from "../types/draftTransaction";
import DraftTransactionDialog
from "../components/DraftTransactionDialog";
import { PosSettings } from "@/modules/pos/settings/types/PosSettings";

export default function TransactionPage() {

  const router = useRouter();

  const { workspace } =
  useWorkspace();

const company =
  workspace?.company;

  const [keyword, setKeyword] =
    useState("");

  const {
  cart,
  summary,
  addVariant,
  addCartItems,
  removeItem,

  increaseQty,
  decreaseQty,
  updateQty,
    updatePrice,

  discount,
  setDiscount,

  dp,
  setDp,

  keterangan,
  setKeterangan,

  cashierId,
  setCashierId,

  customer,
  customerPhone,
  setCustomer,
  setCustomerPhone,

  paymentMethod,
  setPaymentMethod,

  paidAmount,
  setPaidAmount,

  changeAmount,

  resetTransaction,
  loadDraft,
} = useTransaction();

useEffect(() => {
  const key = "pos-product-catalog-cart";
  const stored = sessionStorage.getItem(key);
  if (!stored) return;
  sessionStorage.removeItem(key);
  try {
    const items = JSON.parse(stored) as CartItem[];
    if (Array.isArray(items) && items.length) {
      addCartItems(items);
      toast.success("Produk dari katalog ditambahkan ke transaksi.");
    }
  } catch (error) {
    console.error("Keranjang katalog tidak dapat dibaca:", error);
    toast.error("Keranjang katalog tidak dapat dimuat.");
  }
}, [addCartItems]);

useEffect(() => {
  const key = "pos-qr-incoming-order";
  const stored = sessionStorage.getItem(key);
  if (!stored) return;
  sessionStorage.removeItem(key);
  try {
    const incoming = JSON.parse(stored) as { items?: CartItem[]; customerName?: string; phone?: string; orderNumber?: string };
    if (!Array.isArray(incoming.items) || !incoming.items.length) return;
    addCartItems(incoming.items);
    const name = incoming.customerName?.trim() ?? "";
    const phone = incoming.phone?.trim() ?? "";
    if (name) setCustomer(name);
    if (phone) setCustomerPhone(phone);
    if (incoming.orderNumber) setKeterangan(`Pesanan QR ${incoming.orderNumber}`);
    toast.success(`Pesanan QR ${incoming.orderNumber ?? ""} dimuat ke transaksi.`);
  } catch (error) {
    console.error("Pesanan QR tidak dapat dibaca:", error);
    toast.error("Pesanan QR tidak dapat dimuat ke kasir.");
  }
}, [addCartItems, setCustomer, setCustomerPhone, setKeterangan]);

function addBarcode(
  barcode: string
) {
  const found =
    findByBarcode(barcode);

  if (!found) {
    console.warn(
      "Barcode tidak ditemukan:",
      barcode
    );

    return;
  }

  addVariant(
    found.product,
    found.variant
  );
  beep();
}

    const {
  products,
  findByBarcode,
} = useProducts({
  companyId:
    company?.id ?? "",
});

const results =
  useProductSearch({
    keyword,
    products,
});

const [
  selectedProduct,
  setSelectedProduct,
] =
useState<Product>();

const [
  variantOpen,
  setVariantOpen,
] =
useState(false);

const [
scannerOpen,
setScannerOpen,
]=useState(false);

const [
  paymentOpen,
  setPaymentOpen,
] = useState(false);

const [posSettings, setPosSettings] =
  useState<PosSettings | null>(null);

const [
  draftOpen,
  setDraftOpen,
] = useState(false);

const [
  drafts,
  setDrafts,
] = useState<DraftTransaction[]>(
  []
);

const [
  draftsLoading,
  setDraftsLoading,
] = useState(false);

const [
  androidScanning,
  setAndroidScanning,
] = useState(false);

useEffect(() => {
  window.dispatchEvent(new CustomEvent("ks25:scanner-mode", { detail: { active: androidScanning || scannerOpen } }));
  return () => {
    window.dispatchEvent(new CustomEvent("ks25:scanner-mode", { detail: { active: false } }));
  };
}, [androidScanning, scannerOpen]);

const [
  pairingStartedAt,
  setPairingStartedAt,
] = useState(0);

const [
  checkoutLoading,
  setCheckoutLoading,
] = useState(false);

const [successOpen, setSuccessOpen] =
  useState(false);

const [lastTransaction, setLastTransaction] =
  useState<{
    invoiceNumber: string;
    transactionDate: string;
    total: number;
    paymentMethod: typeof paymentMethod;
    paidAmount: number;
    changeAmount: number;
    cashierName: string,
    customerName: string;
    customerPhone: string;
  } | null>(null);
const [invoiceChoiceTransaction, setInvoiceChoiceTransaction] =
  useState<Transaction | null>(null);
const [packingListTransaction, setPackingListTransaction] =
  useState<Transaction | null>(null);

const runningRef =
  useRef(false);

  async function handleAndroidScan() {

  if (
    !runningRef.current
  ) {
    return;
  }

  try {

    const barcodeService =
      new BarcodeService();

    const barcode =
      await barcodeService.scan({

        mode: "single",

        vibrate: true,

      });

    if (
      !runningRef.current
    ) {
      return;
    }

    if (!barcode) {

      runningRef.current =
        false;

      setAndroidScanning(
        false
      );

      router.replace("/dashboard");

      return;

    }

    addBarcode(
      barcode.text
    );

    if (
      runningRef.current
    ) {

      handleAndroidScan();

    }

  } catch (error) {

    console.error(error);

    runningRef.current =
      false;

    setAndroidScanning(
      false
    );

  }

}

async function handlePrintReceipt() {
  if (!company || !lastTransaction) {
    return;
  }

  try {
    const settings =
      await getPosSettingsUseCase.execute(
        company.id
      );

    if (!settings) {
      toast.error(
        "Pengaturan POS belum tersedia."
      );

      return;
    }

    const transaction =
      await transactionDI.repository.getByInvoiceNumber(
        company.id,
        lastTransaction.invoiceNumber
      );

    if (!transaction) {
      toast.error(
        "Transaksi tidak ditemukan."
      );

      return;
    }

    await printReceipt({
      company,
      settings,
      transaction,
    });

  } catch (error) {

    console.error(error);

    toast.error(
      "Gagal mencetak struk."
    );

  }
}

async function handlePrintInvoice() {
  if (!company || !lastTransaction) {
    return;
  }

  try {
    const transaction =
      await transactionDI.repository.getByInvoiceNumber(
        company.id,
        lastTransaction.invoiceNumber
      );

    if (!transaction) {
      toast.error("Transaksi tidak ditemukan.");
      return;
    }

    setInvoiceChoiceTransaction(await resolveTransactionHsCodes(transaction));
  } catch (error) {
    console.error(error);

    toast.error("Gagal mencetak invoice.");
  }
}

async function handlePrintSelectedInvoice(type: "domestic" | "commercial", details?: CommercialInvoiceDetails) {
  if (!company || !invoiceChoiceTransaction) return;
  try {
    const settings = await getPosSettingsUseCase.execute(company.id);
    if (!settings) {
      toast.error("Pengaturan POS belum tersedia.");
      return;
    }
    await printInvoice({ company, settings, transaction: invoiceChoiceTransaction }, type === "commercial" ? details : undefined);
  } catch (error) {
    console.error(error);
    toast.error("Gagal mencetak invoice.");
  } finally {
    setInvoiceChoiceTransaction(null);
  }
}

async function handlePreparePackingList() {
  if (!company || !lastTransaction) return;
  try {
    const transaction = await transactionDI.repository.getByInvoiceNumber(company.id, lastTransaction.invoiceNumber);
    if (!transaction) {
      toast.error("Transaksi tidak ditemukan.");
      return;
    }
    setPackingListTransaction(await resolveTransactionHsCodes(transaction));
  } catch (error) {
    console.error(error);
    toast.error("Gagal menyiapkan Packing List.");
  }
}

async function handlePrintPackingList(details: PackingListDetails) {
  if (!company || !packingListTransaction) return;
  try {
    await printPackingList({ company, transaction: packingListTransaction, details });
  } catch (error) {
    console.error(error);
    toast.error(error instanceof Error ? error.message : "Gagal mencetak Packing List.");
  } finally {
    setPackingListTransaction(null);
  }
}

function handleNewTransaction() {
  setSuccessOpen(false);
}

async function handleSaveDraft() {

  if (!company) {
    return;
  }

  if (cart.length === 0) {
    toast.error(
      "Keranjang masih kosong."
    );

    return;
  }

  try {

    const now =
      new Date();

    const draft: DraftTransaction = {

      draftId:
        crypto.randomUUID(),

      companyId:
        company.id,

      cashierId,

      customer,
      customerPhone,

      paymentMethod,

      paidAmount,

      discount,
      
      dp,

      keterangan,

      cart,

      createdAt:
        now,

      updatedAt:
        now,

    };

    await draftTransactionDI
      .repository
      .create(
        draft
      );

    resetTransaction();

    toast.success(
      "Transaksi berhasil disimpan sebagai draft."
    );

  } catch (error) {

    console.error(error);

    toast.error(
      "Gagal menyimpan transaksi sebagai draft."
    );

  }

}

async function loadDrafts() {

  if (!company) {
    return;
  }

  try {

    setDraftsLoading(
      true
    );

    const result =
      await draftTransactionDI
        .repository
        .getAll(
          company.id
        );

    setDrafts(
      result
    );

  } catch (error) {

    console.error(error);

    toast.error(
      "Gagal mengambil transaksi tersimpan."
    );

  } finally {

    setDraftsLoading(
      false
    );

  }

}

async function handleContinueDraft(
  draft: DraftTransaction
) {

  try {

    loadDraft(
      draft
    );

    await draftTransactionDI
      .repository
      .delete(
        draft.draftId
      );

    setDraftOpen(
      false
    );

    toast.success(
      "Transaksi berhasil dilanjutkan."
    );

  } catch (error) {

    console.error(error);

    toast.error(
      "Gagal melanjutkan transaksi."
    );

  }

}

async function handleDeleteDraft(
  draft: DraftTransaction
) {

  const confirmed =
    window.confirm(
      "Yakin ingin menghapus transaksi tersimpan ini?"
    );

  if (!confirmed) {
    return;
  }

  try {

    await draftTransactionDI
      .repository
      .delete(
        draft.draftId
      );

    setDrafts(
      (currentDrafts) =>
        currentDrafts.filter(
          (item) =>
            item.draftId !==
            draft.draftId
        )
    );

    toast.success(
      "Transaksi tersimpan berhasil dihapus."
    );

  } catch (error) {

    console.error(error);

    toast.error(
      "Gagal menghapus transaksi tersimpan."
    );

  }

}

async function handleCheckout() {

  if (!company) {
    return;
  }

  if (!cashierId) {
    toast.error(
      "Pilih kasir terlebih dahulu."
    );
    return;
  }

  if (customer.trim() && !customerPhone.trim() && !keterangan.trim().startsWith("Pesanan QR ")) {
    toast.error("Nomor HP pelanggan wajib diisi.");
    return;
  }

  try {

    setCheckoutLoading(true);

    const transaction =
      await transactionDI
        .checkoutUseCase
        .execute({

          companyId:
            company.id,

          cashierId,

          customerName:
            customer,

          customerPhone,

          paymentMethod,

          discount,

          dp,

keterangan,

          paidAmount,

          cart,

        });

    console.log(
      transaction
    );

    setLastTransaction({
  invoiceNumber:
    transaction.invoiceNumber,

  transactionDate:
    new Date().toLocaleString("id-ID"),

  total: summary.total,

  paymentMethod,

  paidAmount,

  changeAmount,

  cashierName: transaction.cashierName,

  customerName: customer,
  customerPhone,
});

setPaymentOpen(false);

setSuccessOpen(true);

// reset setelah data berhasil disalin
resetTransaction();

toast.success(
  "Transaksi berhasil."
);

  } catch (error) {

    console.error(error);

    toast.error(
      error instanceof Error
        ? error.message
        : "Checkout gagal."
    );

  } finally {

    setCheckoutLoading(false);

  }

}

useEffect(() => {

  if (!company) {
    return;
  }

  const unsubscribe =
    scannerDI
      .scannerService
      .waitForScan(
        company.id,
        "kasir-1",
        async (session) => {

          if (
            session.status !== "scanned"
          ) {
            return;
          }

          const found =
            findByBarcode(
              session.barcode
            );

            console.log(
  "Barcode:",
  session.barcode
);

console.log(
  "Found:",
  found
);

            if (found) {
  console.log({
    scannedBarcode: session.barcode,
    product: found.product.name,
    variant: found.variant.name,
    variantBarcode: found.variant.barcode,
  });
}

          if (!found) {
            beep(
    400,
    250
);

            await scannerDI
              .scannerService
              .reset(
                company.id,
                "kasir-1"
              );

            return;
          }

          addVariant(
            found.product,
            found.variant
          );

          await scannerDI
            .scannerService
            .markReceived(
              company.id,
              "kasir-1"
            );

        }
      );

  return unsubscribe;

}, [
  company,
  findByBarcode,
  addVariant,
]);

useEffect(() => {
  async function loadPosSettings() {
    if (!company?.id) return;

    try {
      const settings =
        await getPosSettingsUseCase.execute(company.id);

      setPosSettings(settings);
    } catch (error) {
      console.error(
        "Gagal memuat pengaturan POS:",
        error
      );
    }
  }

  void loadPosSettings();
}, [company?.id]);

useEffect(() => {

    usbScanner.start(
        addBarcode
    );

    return () => {

        usbScanner.stop();

    };

}, []);

useEffect(() => {

  if (
    !scannerOpen ||
    !company
  ) {
    return;
  }

  const unsubscribe =
    scannerDI
      .scannerService
      .waitForScan(
        company.id,
        "kasir-1",
        (session) => {

          if (
  session.status === "pairing"
) {

  setScannerOpen(false);

}

        }
      );

  return unsubscribe;

}, [
  scannerOpen,
  company,
  pairingStartedAt,
]);

useEffect(() => {

  if (!draftOpen) {
    return;
  }

  loadDrafts();

}, [
  draftOpen,
  company,
]);

if (!company) {
  return null;
}

  return (

    <div className="space-y-6">

      <PageHeader
        title="Transaksi"
        description="Penjualan POS"
      />

      <TransactionToolbar
  keyword={keyword}
  onKeywordChange={
    setKeyword
  }
  onScan={() => {

    if (
      Capacitor.isNativePlatform()
    ) {

      if (
        androidScanning
      ) {
        return;
      }

      runningRef.current =
        true;

      setAndroidScanning(
        true
      );

      handleAndroidScan();

      return;

    }

    setScannerOpen(true);

  }}
/>

<Button
  variant="outline"
  className="w-full"
  onClick={() =>
    setDraftOpen(true)
  }
>
  Transaksi Tersimpan
</Button>

      <SearchResult
  products={results}
  onSelect={(product) => {

    if (
      product.variants.length === 1
    ) {

      addVariant(
        product,
        product.variants[0]
      );

      return;
    }

    setSelectedProduct(
      product
    );

    setVariantOpen(true);

  }}
/>

      <CartCard
  cart={cart}
  onDelete={removeItem}
  onIncreaseQty={
    increaseQty
  }
  onDecreaseQty={
    decreaseQty
  }
  onUpdateQty={
    updateQty
  }
  onUpdatePrice={
    updatePrice
  }
/>

      <CartSummary
  summary={summary}
/>

<CheckoutForm
  companyId={company.id}

  discount={discount}
  dp={dp}

  keterangan={keterangan}
  cashierId={cashierId}
  customer={customer}
  customerPhone={customerPhone}

  onDiscountChange={
    setDiscount
  }

  onDpChange={
    setDp
  }

  onKeteranganChange={
    setKeterangan
  }

  onCashierChange={
    setCashierId
  }

  onCustomerChange={
    setCustomer
  }
  onCustomerPhoneChange={setCustomerPhone}

/>

<div className="grid grid-cols-2 gap-3">

  <Button
    variant="outline"
    className="h-12"
    disabled={
      cart.length === 0
    }
    onClick={
      handleSaveDraft
    }
  >
    Simpan sebagai Draft
  </Button>

  <Button
    className="h-12"
    disabled={
      cart.length === 0
    }
    onClick={() =>
      setPaymentOpen(true)
    }
  >
    Bayar
  </Button>

</div>

<PaymentDialog
  open={paymentOpen}
  onOpenChange={
    setPaymentOpen
  }

  total={
    dp > 0 && paymentMethod !== "kasbon"
      ? dp
      : summary.total
  }

  dp={dp}

  paymentMethod={
    paymentMethod
  }

  paidAmount={
    paidAmount
  }

  changeAmount={
    changeAmount
  }

  staticQrisUrl={posSettings?.qrisImageUrl ?? undefined}

  onPaymentMethodChange={
    setPaymentMethod
  }

  onPaidAmountChange={
    setPaidAmount
  }

  onConfirm={
    handleCheckout
  }

  loading={
    checkoutLoading
  }
/>

<DraftTransactionDialog
  open={draftOpen}
  onOpenChange={
    setDraftOpen
  }
  drafts={drafts}
  loading={draftsLoading}
  onContinue={
    handleContinueDraft
  }
  onDelete={
    handleDeleteDraft
  }
/>

{lastTransaction && (
  <PaymentSuccessDialog
    open={successOpen}
    onOpenChange={setSuccessOpen}
    transactionNumber={
      lastTransaction.invoiceNumber
    }
    transactionDate={
      lastTransaction.transactionDate
    }
    cashierName={lastTransaction.cashierName}
    customerName={
      lastTransaction.customerName
    }
    total={lastTransaction.total}
    paymentMethod={
      lastTransaction.paymentMethod
    }
    paidAmount={
      lastTransaction.paidAmount
    }
    changeAmount={
      lastTransaction.changeAmount
    }
    onPrintReceipt={
      handlePrintReceipt
    }
    onPrintInvoice={
      handlePrintInvoice
    }
    onPrintPackingList={handlePreparePackingList}
    onNewTransaction={
      handleNewTransaction
    }
  />
)}

<CommercialInvoiceOptionsDialog
  open={invoiceChoiceTransaction !== null}
  onOpenChange={(open) => { if (!open) setInvoiceChoiceTransaction(null); }}
  transaction={invoiceChoiceTransaction}
  settings={posSettings}
  onSelect={(type, details) => { void handlePrintSelectedInvoice(type, details); }}
/>

<PackingListOptionsDialog
  open={packingListTransaction !== null}
  onOpenChange={(open) => { if (!open) setPackingListTransaction(null); }}
  transaction={packingListTransaction}
  settings={posSettings}
  onPrint={(details) => { void handlePrintPackingList(details); }}
/>

      <VariantPickerDialog
  open={variantOpen}
  product={selectedProduct}
  onOpenChange={
    setVariantOpen
  }
  onSelect={(variant) => {

    if (!selectedProduct) {
      return;
    }

    addVariant(
      selectedProduct,
      variant
    );

  }}
/>

<ScannerPairingDialog

open={scannerOpen}

onOpenChange={
setScannerOpen
}

companyId={
  company?.id ?? ""
}

workstationId="kasir-1"

/>

    </div>

  );

}
