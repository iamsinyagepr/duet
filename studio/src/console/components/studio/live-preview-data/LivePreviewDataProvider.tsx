import { type ReactNode, useState, useRef, useEffect } from "react";
import type { Menu, Page, Cuisine, DeliveryOptions, Store } from "@sinyagepr/storefront-sdk";
import { type PreviewApiError, previewRead, type PreviewLocation, publicStore, sdkMenu, sdkErrorResponse, endpoint, type PlacePrediction } from "../../../../lib/studio/liveData";
import type { PreviewStore, PreviewProduct } from "../../../../lib/studio/fixtures";
import { type LiveData, type ConnectionDetails } from "../../../../components/studio/livePreviewContext";
import { LivePreviewContext } from "../../../constants/studio/live-preview-context/index";
import { SANDBOX_STORE, SANDBOX_URL } from "../../../../lib/sandbox";

export function LivePreviewDataProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<"fixtures" | "live">("fixtures"),
    [status, setStatus] = useState<LiveData["status"]>("idle"),
    [error, setError] = useState("");
  const [apiError, setApiError] = useState<PreviewApiError>();
  const [menu, setMenu] = useState<Menu>();
  const [cuisines, setCuisines] = useState<Page<Cuisine>>();
  const [deliveryOptions, setDeliveryOptions] = useState<DeliveryOptions>();
  const [store, setStore] = useState<PreviewStore>(),
    [products, setProducts] = useState<PreviewProduct[]>([]),
    [stores, setStores] = useState<PreviewStore[]>([]);
  // The sandbox by default: a real API with believable data (lib/sandbox.ts).
  const [connection, setConnection] = useState<ConnectionDetails>({
    base: SANDBOX_URL,
    id: SANDBOX_STORE,
    token: "",
  });
  const config = useRef({ base: "", token: "" }),
    generation = useRef(0),
    controllers = useRef(new Set<AbortController>());
  function cancel() {
    generation.current++;
    controllers.current.forEach((controller) => controller.abort());
    controllers.current.clear();
  }
  useEffect(() => () => cancel(), []);
  // The preview opens on the sandbox's menu; if it can't be reached, it stays
  // on the fixtures, as it always did, with nothing to dismiss.
  useEffect(() => {
    config.current = { base: endpoint(SANDBOX_URL), token: "" };
    void load(config.current.base, SANDBOX_STORE).catch(() => reset());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function reset() {
    cancel();
    config.current = { base: "", token: "" };
    setMode("fixtures");
    setStatus("idle");
    setError("");
    setApiError(undefined);
    setStore(undefined);
    setMenu(undefined);
    setCuisines(undefined);
    setDeliveryOptions(undefined);
    setProducts([]);
    setStores([]);
  }
  async function read<T>(
    path: string,
    query: Record<string, string>,
    auth = false,
  ): Promise<T> {
    if (auth && !config.current.token)
      throw new Error(
        "Address search needs a tenant customer session token. Enter it in Live data settings or pick coordinates on the map.",
      );
    const controller = new AbortController();
    controllers.current.add(controller);
    try {
      return await previewRead<T>(
        config.current.base,
        path,
        query,
        controller.signal,
        auth ? config.current.token : "",
      );
    } finally {
      controllers.current.delete(controller);
    }
  }
  async function searchStores(query: string, location?: PreviewLocation) {
    const values: Record<string, string> = {
      q: query,
      status: "active",
      limit: "30",
    };
    if (location) {
      values.latitude = String(location.latitude);
      values.longitude = String(location.longitude);
    }
    const result = await read<{ data: Store[] }>("/stores", values);
    if (!Array.isArray(result.data))
      throw new Error("The store directory response is invalid.");
    const next = result.data.map(publicStore);
    setStores(next);
    return next;
  }
  async function load(base: string, storeId: string) {
    const request = ++generation.current;
    setMode("live");
    setStatus("loading");
    setError("");
    setApiError(undefined);
    setStore(undefined);
    setMenu(undefined);
    setCuisines(undefined);
    setDeliveryOptions(undefined);
    setProducts([]);
    try {
      const menu = await sdkMenu(base, storeId);
      if (request !== generation.current) return;
      setMenu(menu.menu);
      setCuisines(menu.cuisines);
      setDeliveryOptions(menu.deliveryOptions);
      setStore(menu.store);
      setProducts(menu.products);
      setStatus("ready");
    } catch (error) {
      if (request !== generation.current) return;
      setStatus("error");
      setApiError(sdkErrorResponse(error));
      setError(
        error instanceof Error ? error.message : "Could not load live data.",
      );
      throw error;
    }
  }
  return (
    <LivePreviewContext.Provider
      value={{
        connection,
        setConnection: (patch) =>
          setConnection((current) => ({ ...current, ...patch })),
        mode,
        status,
        error,
        apiError,
        store,
        menu,
        cuisines,
        deliveryOptions,
        products,
        stores,
        connect: async (base, id, token) => {
          cancel();
          config.current = { base: endpoint(base), token: token.trim() };
          setStores([]);
          await load(config.current.base, id);
        },
        disconnect: reset,
        selectStore: async (store) => {
          await load(config.current.base, store.id);
        },
        searchStores,
        searchAddresses: async (query) => {
          const result = await read<{ data: PlacePrediction[] }>(
            "/places/autocomplete",
            { input: query },
            true,
          );
          return Array.isArray(result.data) ? result.data : [];
        },
        resolveAddress: async (id) => {
          const result = await read<{
            name: string;
            address: string;
            latitude: number;
            longitude: number;
          }>("/places/details", { place_id: id }, true);
          if (
            !Number.isFinite(result.latitude) ||
            !Number.isFinite(result.longitude)
          )
            throw new Error("This address has no coordinates.");
          return {
            label: result.address || result.name,
            latitude: result.latitude,
            longitude: result.longitude,
          };
        },
        storeCities: async () => {
          const result = await read<{
            data?: { name: string; latitude: number; longitude: number }[];
          }>("/cities", {});
          return (result.data ?? []).map((city) => ({
            label: city.name,
            latitude: city.latitude,
            longitude: city.longitude,
          }));
        },
      }}
    >
      {children}
    </LivePreviewContext.Provider>
  );
}
