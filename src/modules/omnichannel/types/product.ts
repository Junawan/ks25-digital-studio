export interface OmnichannelVariant {
  variantId: string;
  name: string;
  sku: string;
  price: number;
  stock: number;
  active: boolean;
}

export interface OmnichannelProduct {
  productId: string;
  companyId: string;
  name: string;
  category: string;
  description: string;
  imageUrl: string;
  active: boolean;
  variants: OmnichannelVariant[];
  createdAt: Date;
  updatedAt: Date;
}

export type OmnichannelProductInput = Omit<OmnichannelProduct, "productId" | "companyId" | "createdAt" | "updatedAt">;
