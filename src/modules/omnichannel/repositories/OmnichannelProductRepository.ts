import { collection, deleteDoc, doc, getDocs, query, setDoc, Timestamp, where } from "firebase/firestore";
import { db } from "@/core/firebase";
import type { OmnichannelProduct, OmnichannelProductInput } from "../types/product";

const PRODUCTS = "omnichannel_products";

function toDate(value: unknown): Date {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;
  return new Date();
}

function fromSnapshot(id: string, data: Record<string, unknown>): OmnichannelProduct {
  return {
    productId: id,
    companyId: String(data.companyId ?? ""),
    name: String(data.name ?? ""),
    category: String(data.category ?? ""),
    description: String(data.description ?? ""),
    imageUrl: String(data.imageUrl ?? ""),
    active: data.active !== false,
    variants: Array.isArray(data.variants) ? data.variants as OmnichannelProduct["variants"] : [],
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export const omnichannelProductRepository = {
  async getByCompany(companyId: string): Promise<OmnichannelProduct[]> {
    const snapshot = await getDocs(query(collection(db, PRODUCTS), where("companyId", "==", companyId)));
    return snapshot.docs.map((entry) => fromSnapshot(entry.id, entry.data())).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  },
  async create(companyId: string, input: OmnichannelProductInput): Promise<OmnichannelProduct> {
    const ref = doc(collection(db, PRODUCTS));
    const now = new Date();
    const product: OmnichannelProduct = { ...input, productId: ref.id, companyId, createdAt: now, updatedAt: now };
    await setDoc(ref, product);
    return product;
  },
  async update(product: OmnichannelProduct): Promise<OmnichannelProduct> {
    const updated = { ...product, updatedAt: new Date() };
    const { productId, ...data } = updated;
    await setDoc(doc(db, PRODUCTS, productId), data, { merge: true });
    return updated;
  },
  async remove(productId: string): Promise<void> {
    await deleteDoc(doc(db, PRODUCTS, productId));
  },
};
