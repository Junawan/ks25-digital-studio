"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/shared/components/ui/dialog";
import type { OmnichannelProduct, OmnichannelProductInput } from "../types/product";

const makeVariant = (name = "Default", sku = "", price = "", stock = "") => ({ variantId: crypto.randomUUID(), name, sku, price, stock, active: true });

export default function OmnichannelProductDialog({ open, onOpenChange, product, onSave }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product?: OmnichannelProduct;
  onSave: (input: OmnichannelProductInput, existing?: OmnichannelProduct) => Promise<unknown>;
}) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [active, setActive] = useState(true);
  const [variants, setVariants] = useState<ReturnType<typeof makeVariant>[]>([makeVariant()]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(product?.name ?? ""); setCategory(product?.category ?? ""); setDescription(product?.description ?? ""); setImageUrl(product?.imageUrl ?? ""); setActive(product?.active ?? true);
    setVariants(product?.variants.map((item) => ({ ...item, price: String(item.price), stock: String(item.stock) })) ?? [makeVariant()]);
  }, [open, product]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalizedName = name.trim();
    if (!normalizedName) { toast.error("Nama produk harus diisi."); return; }
    if (variants.length === 0 || variants.some((variant) => !variant.name.trim() || !Number.isFinite(Number(variant.price)) || Number(variant.price) < 0 || !Number.isInteger(Number(variant.stock)) || Number(variant.stock) < 0)) {
      toast.error("Lengkapi nama, harga online, dan stok setiap varian dengan nilai yang valid."); return;
    }
    setSaving(true);
    try {
      const input: OmnichannelProductInput = {
        name: normalizedName, category: category.trim(), description: description.trim(), imageUrl: imageUrl.trim(), active,
        variants: variants.map((variant) => ({ variantId: variant.variantId, name: variant.name.trim(), sku: variant.sku.trim(), price: Number(variant.price), stock: Number(variant.stock), active: variant.active })),
      };
      await onSave(input, product);
      onOpenChange(false);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Produk gagal disimpan."); }
    finally { setSaving(false); }
  }

  function patchVariant(index: number, patch: Partial<ReturnType<typeof makeVariant>>) {
    setVariants((current) => current.map((variant, currentIndex) => currentIndex === index ? { ...variant, ...patch } : variant));
  }

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader><DialogTitle>{product ? "Edit Produk Online" : "Tambah Produk Online"}</DialogTitle><DialogDescription>Atur informasi yang digunakan untuk toko online Anda.</DialogDescription></DialogHeader>
      <form onSubmit={(event) => void submit(event)} className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">Nama produk<Input value={name} onChange={(event) => setName(event.target.value)} maxLength={150} required /></label>
          <label className="space-y-1.5 text-sm font-medium">Kategori<Input value={category} onChange={(event) => setCategory(event.target.value)} maxLength={100} placeholder="Contoh: Perawatan kulit" /></label>
          <label className="space-y-1.5 text-sm font-medium">URL foto produk<Input type="url" value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://…" /></label>
          <label className="space-y-1.5 text-sm font-medium sm:col-span-2">Deskripsi<textarea className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={3000} /></label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="h-4 w-4 rounded border"/>Produk aktif di katalog pusat</label>
        </div>

        <section className="space-y-3 rounded-xl border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">Varian dan harga online</h3><p className="text-xs text-muted-foreground">Atur harga dan stok online untuk setiap varian.</p></div><Button type="button" size="sm" variant="outline" onClick={() => setVariants((current) => [...current, makeVariant(`Varian ${current.length + 1}`)])}><Plus className="mr-1 h-4 w-4"/>Tambah varian</Button></div>
          {variants.map((variant, index) => <div key={variant.variantId} className="grid gap-2 rounded-lg bg-muted/40 p-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">Nama varian<Input value={variant.name} onChange={(event) => patchVariant(index, { name: event.target.value })} placeholder="Contoh: 100 ml" required /></label>
            <label className="space-y-1 text-xs font-medium">SKU online<Input value={variant.sku} onChange={(event) => patchVariant(index, { sku: event.target.value })} placeholder="SKU toko online" /></label>
            <label className="space-y-1 text-xs font-medium">Harga online (Rp)<Input type="number" min="0" step="1" value={variant.price} onChange={(event) => patchVariant(index, { price: event.target.value })} required /></label>
            <label className="space-y-1 text-xs font-medium">Stok online<Input type="number" min="0" step="1" value={variant.stock} onChange={(event) => patchVariant(index, { stock: event.target.value })} required /></label>
            {variants.length > 1 && <Button type="button" size="sm" variant="ghost" className="justify-self-start text-destructive sm:col-span-2" onClick={() => setVariants((current) => current.filter((_, currentIndex) => currentIndex !== index))}><Trash2 className="mr-2 h-4 w-4"/>Hapus varian</Button>}
          </div>)}
        </section>
        <DialogFooter><Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Batal</Button><Button type="submit" disabled={saving}>{saving ? "Menyimpan…" : "Simpan produk online"}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
