import type { StudioPage } from "../../../../lib/studio/types";
import { fixtureStores } from "../../../constants/studio/store-fixtures/index";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import type { PreviewLocation } from "../../../../lib/studio/liveData";
import type { PreviewStore } from "../../../../lib/studio/fixtures";
import { type ReactNode, useState, useEffect } from "react";
import { type PreviewProduct } from "../../../../lib/studio/fixtures";
import { type CheckoutChoices, defaultCheckout, type PreviewReview } from "../../../../lib/studio/previewCheckout";
import { type Line, type Order, type Address, type PreviewPlace } from "../../../../components/studio/storefrontFlow";
import { places as samplePlaces } from "../../../constants/studio/store-selection/index";
import { StorefrontFlowContext } from "../../../constants/studio/storefront-flow/index";

export function StorefrontPreviewProvider({
  navigate,
  back,
  currentPage,
  pages = [],
  routeParams = {},
  enabled = true,
  children,
}: {
  navigate(id: string, params?: Record<string, string>): void;
  back?(): void;
  currentPage?: Pick<StudioPage, "id" | "path">;
  pages?: StudioPage[];
  routeParams?: Record<string, string>;
  enabled?: boolean;
  children: ReactNode;
}) {
  const live = useLivePreview();
  const [location, setLocation] = useState<PreviewLocation>();
  const [store, setStore] = useState<PreviewStore>(fixtureStores[0]);
  const [product, setProduct] = useState<PreviewProduct>();
  const [productSelections, setProductSelections] = useState<
    Record<string, string[]>
  >({});
  const [cart, setCart] = useState<Line[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderId, setOrderId] = useState<string>();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [customer, setCustomer] = useState("");
  const [checkout, setCheckout] = useState<CheckoutChoices>(defaultCheckout);
  const [reviews, setReviews] = useState<Record<string, PreviewReview>>({});
  // Finding a store, for pages that lay it out themselves: address
  // suggestions, the business's cities, the browser's location and the
  // stores near it. Offline, the sample places and stores stand in.
  const isLive = live?.mode === "live" && live.status === "ready";
  const [placeQuery, setPlaceQuery] = useState("");
  const [livePlaces, setLivePlaces] = useState<PreviewPlace[]>([]);
  const [cities, setCities] = useState<PreviewLocation[]>(samplePlaces);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [storeQuery, setStoreQuery] = useState("");
  const [storesLoading, setStoresLoading] = useState(false);
  useEffect(() => {
    if (!isLive) {
      setCities(samplePlaces);
      return;
    }
    let cancelled = false;
    void live
      .storeCities()
      .then((found) => !cancelled && setCities(found))
      .catch(() => !cancelled && setCities([]));
    return () => {
      cancelled = true;
    };
    // live's identity changes every render; its mode and status don't.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLive]);
  const sample = (place: PreviewLocation): PreviewPlace => ({
    place_id: place.label,
    main_text: place.label,
    secondary_text: "",
    label: place.label,
  });
  const places = isLive
    ? livePlaces
    : samplePlaces.filter((place) => place.label.toLowerCase().includes(placeQuery.trim().toLowerCase())).map(sample);
  const stores = isLive
    ? (live?.stores ?? [])
    : fixtureStores.filter((item) =>
        (item.name + " " + item.description).toLowerCase().includes(storeQuery.trim().toLowerCase()),
      );
  function searchStores(query: string, near = location) {
    setStoreQuery(query);
    if (!isLive) return;
    setStoresLoading(true);
    void live
      .searchStores(query, near)
      .catch(() => undefined)
      .finally(() => setStoresLoading(false));
  }
  function arrive(point: PreviewLocation) {
    setLocation(point);
    setLocationError("");
    searchStores("", point);
    navigate("stores");
  }
  useEffect(() => {
    setCart([]);
    setProduct(undefined);
    setProductSelections({});
  }, [live?.mode, live?.store?.id]);
  return (
    <StorefrontFlowContext.Provider
      value={
        enabled
          ? {
              navigate,
              back,
              currentPage,
              pages,
              routeParams,
              location,
              setLocation,
              places,
              searchPlaces: (query) => {
                setPlaceQuery(query);
                if (!isLive) return;
                if (query.trim().length < 3) {
                  setLivePlaces([]);
                  return;
                }
                void live
                  .searchAddresses(query)
                  .then((found) =>
                    setLivePlaces(
                      found.map((place) => ({
                        ...place,
                        label: place.secondary_text ? `${place.main_text}, ${place.secondary_text}` : place.main_text,
                      })),
                    ),
                  )
                  .catch(() => setLivePlaces([]));
              },
              choosePlace: async (placeId) => {
                if (!isLive) {
                  const point = samplePlaces.find((place) => place.label === placeId);
                  if (point) arrive(point);
                  return;
                }
                arrive(await live.resolveAddress(placeId));
              },
              cities,
              chooseCity: arrive,
              locating,
              locationError,
              useMyLocation: () => {
                setLocationError("");
                if (!("geolocation" in navigator)) {
                  setLocationError("This browser can't share its location.");
                  return;
                }
                setLocating(true);
                navigator.geolocation.getCurrentPosition(
                  (position) => {
                    setLocating(false);
                    arrive({ label: "Your location", latitude: position.coords.latitude, longitude: position.coords.longitude });
                  },
                  (failure) => {
                    setLocating(false);
                    setLocationError(
                      failure.code === failure.PERMISSION_DENIED
                        ? "Location permission was not given."
                        : "Your location couldn't be found.",
                    );
                  },
                  { enableHighAccuracy: true, timeout: 12_000 },
                );
              },
              stores,
              storesLoading,
              searchStores: (query) => searchStores(query),
              store: live?.store ?? store,
              selectStore: async (store) => {
                if (live?.mode === "live") await live.selectStore(store);
                setStore(store);
                setProductSelections({});
                setCart([]);
                setProduct(undefined);
                navigate("menu");
              },
              productSelections,
              setProductSelections,
              product,
              openProduct: (product) => {
                setProduct(product);
                setProductSelections({});
                navigate("product");
              },
              cart,
              setCart,
              orders,
              setOrders,
              orderId,
              setOrderId,
              addresses,
              setAddresses,
              customer,
              setCustomer,
              checkout,
              setCheckout,
              reviews,
              setReviews,
            }
          : null
      }
    >
      {children}
    </StorefrontFlowContext.Provider>
  );
}
