import type { Menu, Page, Cuisine, DeliveryOptions } from "@sinyagepr/storefront-sdk";
import { type PreviewApiError, type PreviewLocation, type PlacePrediction } from "../../lib/studio/liveData";
import type { PreviewStore, PreviewProduct } from "../../lib/studio/fixtures";


export interface ConnectionDetails {
  base: string;
  id: string;
  token: string;
}
export interface LiveData {
  connection: ConnectionDetails;
  setConnection(patch: Partial<ConnectionDetails>): void;
  mode: "fixtures" | "live";
  status: "idle" | "loading" | "ready" | "error";
  error: string;
  apiError?: PreviewApiError;
  store?: PreviewStore;
  menu?: Menu;
  cuisines?: Page<Cuisine>;
  deliveryOptions?: DeliveryOptions;
  products: PreviewProduct[];
  stores: PreviewStore[];
  connect(base: string, storeId: string, token: string): Promise<void>;
  disconnect(): void;
  selectStore(store: PreviewStore): Promise<void>;
  searchStores(
    query: string,
    location?: PreviewLocation,
  ): Promise<PreviewStore[]>;
  searchAddresses(query: string): Promise<PlacePrediction[]>;
  resolveAddress(id: string): Promise<PreviewLocation>;
  /** The cities with live stores (GET /cities), each as a place to find stores near. */
  storeCities(): Promise<PreviewLocation[]>;
}

export { useLivePreview } from "../../console/functions/studio/live-preview-context/index";
export { LivePreviewContext } from "../../console/constants/studio/live-preview-context/index";
