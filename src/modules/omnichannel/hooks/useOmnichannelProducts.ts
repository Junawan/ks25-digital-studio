"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { omnichannelProductRepository } from "../repositories/OmnichannelProductRepository";
import type { OmnichannelProduct, OmnichannelProductInput } from "../types/product";

export function useOmnichannelProducts(companyId: string) {
  const [products, setProducts] = useState<OmnichannelProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    if (!companyId) { setProducts([]); setLoading(false); return; }
    setLoading(true); setError("");
    try { setProducts(await omnichannelProductRepository.getByCompany(companyId)); }
    catch (e) { setError(e instanceof Error ? e.message : "Katalog Omnichannel gagal dimuat."); }
    finally { setLoading(false); }
  }, [companyId]);

  useEffect(() => { void reload(); }, [reload]);

  const save = useCallback(async (input: OmnichannelProductInput, existing?: OmnichannelProduct) => {
    if (!companyId) throw new Error("Workspace belum siap.");
    if (existing) {
      const updated = await omnichannelProductRepository.update({ ...existing, ...input });
      setProducts((current) => current.map((product) => product.productId === updated.productId ? updated : product));
      toast.success("Produk toko online berhasil diperbarui.");
      return updated;
    }
    const created = await omnichannelProductRepository.create(companyId, input);
    setProducts((current) => [created, ...current]);
    toast.success("Produk berhasil ditambahkan ke katalog Omnichannel.");
    return created;
  }, [companyId]);

  const remove = useCallback(async (productId: string) => {
    await omnichannelProductRepository.remove(productId);
    setProducts((current) => current.filter((product) => product.productId !== productId));
    toast.success("Produk dihapus dari katalog Omnichannel.");
  }, []);

  return { products, loading, error, reload, save, remove };
}
