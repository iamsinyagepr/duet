import type { Store, MenuProduct } from "@sinyagepr/storefront-sdk";
export interface PreviewAddonGroup {
  id: string;
  label: string;
  min: number;
  max: number;
  choices: {
    id: string;
    label: string;
    price: number;
    groups?: PreviewAddonGroup[];
  }[];
}
export interface PreviewStore extends Partial<Store> {
  id: string;
  name: string;
  slug: string;
  currency: string;
  city?: string;
  description?: string;
  is_open: boolean;
  latitude?: number;
  longitude?: number;
  logo_url?: string;
  banner_url?: string;
  accepts_delivery?: boolean;
  accepts_collect?: boolean;
  delivery_fee_cents?: number;
}
import type { FixtureId } from "./types";
export interface PreviewProduct extends Partial<
  Omit<MenuProduct, "addon_groups">
> {
  response?: MenuProduct;
  id: string;
  name: string;
  description?: string;
  image: boolean;
  display_price_cents: number;
  compare_at_price_cents?: number;
  is_available: boolean;
  needs_selection: boolean;
  image_url?: string;
  category_id?: string;
  calories?: number;
  is_featured?: boolean;
  prep_time_minutes?: number;
  tags?: string[];
  addon_groups?: PreviewAddonGroup[];
}
export const fixtureChoices: { id: FixtureId; label: string }[] = [
  { id: "standard", label: "Standard product" },
  { id: "no-image", label: "Without an image" },
  { id: "no-description", label: "Without a description" },
  { id: "long-name", label: "Very long name" },
  { id: "discounted", label: "Discounted" },
  { id: "unavailable", label: "Unavailable" },
  { id: "needs-selection", label: "Options required" },
  { id: "empty", label: "Empty collection" },
  { id: "single", label: "One product" },
  { id: "many", label: "Twelve products" },
];
export const previewStore = {
  name: "Sunday Kitchen",
  currency: "ZAR",
  city: "Johannesburg",
};
const names = [
  "Smoky chicken burger",
  "Loaded fries",
  "Garden bowl",
  "Grilled chicken wrap",
  "Fresh lemonade",
  "Classic kota",
];
export function productsForFixture(fixture: FixtureId): PreviewProduct[] {
  if (fixture === "empty") return [];
  const count = fixture === "single" ? 1 : fixture === "many" ? 12 : 4;
  return Array.from({ length: count }, (_, index) => ({
    id: `example-product-${index}`,
    name:
      fixture === "long-name"
        ? "Slow-grilled chicken burger with crispy slaw, smoked paprika and house-made dressing"
        : names[index % names.length],
    description:
      fixture === "no-description"
        ? undefined
        : "Made fresh, with a little extra love.",
    image: fixture !== "no-image",
    display_price_cents: [6900, 3500, 5500, 6200][index % 4],
    compare_at_price_cents: fixture === "discounted" ? 8900 : undefined,
    is_available: fixture !== "unavailable",
    needs_selection: fixture === "needs-selection",
  }));
}
export const formatMoney = (cents: number) =>
  new Intl.NumberFormat("en-ZA", {
    style: "currency",
    currency: previewStore.currency,
  }).format(cents / 100);
