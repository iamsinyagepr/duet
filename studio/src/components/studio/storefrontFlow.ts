import type { StudioPage } from "../../lib/studio/types";
import type { PreviewLocation } from "../../lib/studio/liveData";
import type { PreviewStore } from "../../lib/studio/fixtures";
import { type Dispatch, type SetStateAction } from "react";
import { type PreviewProduct } from "../../lib/studio/fixtures";
import { type CheckoutChoices, type PreviewReview } from "../../lib/studio/previewCheckout";


export interface Line {
  id: string;
  product: PreviewProduct;
  quantity: number;
  unit: number;
  choices: string[];
}
export interface Order {
  id: string;
  lines: Line[];
  total: number;
  fee: number;
  tip: number;
  notes: string | null;
  payment: string | null;
  status: string;
  fulfilment: string;
}
export interface PreviewPlace {
  place_id: string;
  main_text: string;
  secondary_text: string;
  label: string;
}
export interface Address {
  id: string;
  label: string;
  line: string;
  default: boolean;
}
export interface Flow {
  currentPage?: Pick<StudioPage, "id" | "path">;
  pages: StudioPage[];
  routeParams: Record<string, string>;
  location?: PreviewLocation;
  setLocation(point: PreviewLocation): void;
  /** Address suggestions from searchPlaces (sample places offline). */
  places: PreviewPlace[];
  searchPlaces(query: string): void;
  /** Resolves a suggestion to the location, then opens the stores near it. */
  choosePlace(placeId: string): Promise<void>;
  /** The business's cities (sample places offline). */
  cities: PreviewLocation[];
  chooseCity(city: PreviewLocation): void;
  /** The browser's location, or why it couldn't be had. */
  locating: boolean;
  locationError: string;
  useMyLocation(): void;
  /** The stores near the location, matching the last searchStores. */
  stores: PreviewStore[];
  storesLoading: boolean;
  searchStores(query: string): void;
  store: PreviewStore;
  selectStore(store: PreviewStore): Promise<void>;
  navigate(id: string, params?: Record<string, string>): void;
  /** GoBack: the page shown before this one, when the preview went through one. */
  back?(): void;
  productSelections: Record<string, string[]>;
  setProductSelections: Dispatch<SetStateAction<Record<string, string[]>>>;
  product?: PreviewProduct;
  openProduct(product: PreviewProduct): void;
  cart: Line[];
  setCart: Dispatch<SetStateAction<Line[]>>;
  orders: Order[];
  setOrders: Dispatch<SetStateAction<Order[]>>;
  orderId?: string;
  setOrderId(id: string): void;
  addresses: Address[];
  setAddresses: Dispatch<SetStateAction<Address[]>>;
  customer: string;
  setCustomer(name: string): void;
  checkout: CheckoutChoices;
  setCheckout: Dispatch<SetStateAction<CheckoutChoices>>;
  reviews: Record<string, PreviewReview>;
  setReviews: Dispatch<SetStateAction<Record<string, PreviewReview>>>;
}

export { useStorefrontFlow, previewDeliveryFee, placePreviewOrder, cancelPreviewOrder, reviewPreviewOrder } from "../../console/functions/studio/storefront-flow/index";
export { StorefrontFlowContext } from "../../console/constants/studio/storefront-flow/index";
