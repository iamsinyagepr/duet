import { pickResponse } from "./dataBindings";
import {
  api,
  configureStorefrontSDK,
  type Menu,
  type Store,
  type AddonGroup,
  type DeliveryOptions,
  type Cuisine,
  type Page,
} from "@sinyagepr/storefront-sdk";
import type {
  PreviewProduct,
  PreviewStore,
  PreviewAddonGroup,
} from "./fixtures";
import { credentialSafe } from "../credentialUrl";
export interface PreviewLocation {
  label: string;
  latitude: number;
  longitude: number;
}
export interface PlacePrediction {
  place_id: string;
  main_text: string;
  secondary_text: string;
}
export function endpoint(input: string): string {
  const url = new URL(input.trim());
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error(
      "Enter an HTTP(S) tenant API base URL without credentials or query parameters.",
    );
  return url.href.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "");
}
export function publicStore(store: Store): PreviewStore {
  if (!store || typeof store.id !== "string" || typeof store.name !== "string")
    throw new Error("The store response is invalid.");
  return {
    ...(pickResponse("Store", store) as Partial<Store>),
    id: store.id,
    name: store.name,
    slug: store.slug,
    currency: /^[A-Z]{3}$/.test(store.currency) ? store.currency : "ZAR",
    city: store.city,
    description: store.description,
    is_open: !!store.is_open,
    latitude: store.latitude,
    longitude: store.longitude,
    logo_url: imageUrl(store.logo_url),
    banner_url: imageUrl(store.banner_url),
    accepts_delivery: store.accepts_delivery,
    accepts_collect: store.accepts_collect,
    delivery_fee_cents: store.delivery_fee_cents,
  };
}
export function imageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}
function addonGroups(
  groups: AddonGroup[] | undefined,
  depth = 0,
): PreviewAddonGroup[] {
  if (!Array.isArray(groups) || depth > 6) return [];
  return groups
    .filter((group) => group.is_active !== false)
    .slice(0, 20)
    .map((group) => ({
      id: group.id,
      label: group.name,
      min: Math.max(group.min_select || 0, group.is_required ? 1 : 0),
      max: group.max_select || 1,
      choices: (group.options ?? [])
        .filter((option) => option.is_available !== false)
        .slice(0, 40)
        .map((option) => ({
          id: option.id,
          label: option.name,
          price: option.price_delta_cents || 0,
          groups: option.child_group
            ? addonGroups([option.child_group], depth + 1)
            : undefined,
        })),
    }));
}
export function publicMenu(menu: Menu): {
  store: PreviewStore;
  products: PreviewProduct[];
  menu: Menu;
} {
  if (!menu || !Array.isArray(menu.categories))
    throw new Error("The menu response is invalid.");
  const products = [
    ...menu.categories.flatMap((category) => category.products ?? []),
    ...(menu.uncategorised ?? []),
  ]
    .slice(0, 200)
    .filter((product) => product.is_available_online !== false)
    .map((product) => {
      if (
        typeof product.id !== "string" ||
        typeof product.name !== "string" ||
        !Number.isFinite(product.display_price_cents)
      )
        throw new Error("A product in the menu response is invalid.");
      const groups = addonGroups(product.addon_groups);
      const response = pickResponse(
        "MenuProduct",
        product,
      ) as Menu["categories"][number]["products"][number];
      return {
        ...Object.fromEntries(
          Object.entries(response).filter(([name]) => name !== "price_cents"),
        ),
        response,
        id: product.id,
        name: product.name,
        description: product.description,
        image: !!imageUrl(product.image_url),
        image_url: imageUrl(product.image_url),
        display_price_cents: product.display_price_cents,
        compare_at_price_cents: product.compare_at_price_cents,
        is_available: !!product.is_available,
        needs_selection: groups.some((group) => group.min > 0),
        category_id: product.category_id,
        calories: product.calories,
        is_featured: product.is_featured,
        prep_time_minutes: product.prep_time_minutes,
        tags: product.tags,
        addon_groups: groups,
      };
    });
  return {
    store: publicStore(menu.store),
    products,
    menu: {
      ...(pickResponse("Menu", menu) as Menu),
      store: publicStore(menu.store) as Store,
    },
  };
}
export async function sdkMenu(baseUrl: string, storeId: string) {
  if (!/^[A-Za-z0-9_.:-]{1,160}$/.test(storeId))
    throw new Error("Enter a store ID or slug.");
  configureStorefrontSDK({ apiBaseUrl: endpoint(baseUrl), storeId });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const menu = await Promise.race([
      api.storeMenu(storeId.trim()),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () =>
            reject(
              new Error(
                "The catalogue request timed out. Check the tenant API URL and try again.",
              ),
            ),
          20000,
        );
      }),
    ]);
    const optional = async <T>(
      read: () => Promise<T>,
    ): Promise<T | undefined> => {
      let deadline: ReturnType<typeof setTimeout> | undefined;
      try {
        return await Promise.race([
          read(),
          new Promise<undefined>((resolve) => {
            deadline = setTimeout(() => resolve(undefined), 4000);
          }),
        ]);
      } catch {
        return undefined;
      } finally {
        if (deadline !== undefined) clearTimeout(deadline);
      }
    };
    const [cuisines, deliveryOptions] = await Promise.all([
      optional(() => api.cuisines()),
      optional(() => api.deliveryOptions(storeId.trim())),
    ]);
    return {
      ...publicMenu(menu),
      cuisines: cuisines
        ? (pickResponse("Page<Cuisine>", cuisines) as Page<Cuisine>)
        : undefined,
      deliveryOptions: deliveryOptions
        ? (pickResponse("DeliveryOptions", deliveryOptions) as DeliveryOptions)
        : undefined,
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
/** Public directory and optional authenticated Places reads are not exposed by SDK 1.0.0. */
export async function previewRead<T>(
  baseUrl: string,
  path: string,
  query: Record<string, string>,
  signal: AbortSignal,
  token = "",
): Promise<T> {
  const url = new URL(endpoint(baseUrl) + "/api/v1" + path);
  Object.entries(query).forEach(([key, value]) =>
    url.searchParams.set(key, value),
  );
  // A sign-in only goes over HTTPS (or to this computer while developing).
  if (token && !credentialSafe(url.href))
    throw new Error("This tenant's address isn't secure (https), so the sign-in was not sent.");
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      typeof result.message === "string"
        ? result.message
        : "Preview request failed (" + response.status + ").",
    );
  return result as T;
}

export interface PreviewApiError {
  status: number;
  error: string;
  message: string;
  fields?: Record<string, string>;
}
export function sdkErrorResponse(value: unknown): PreviewApiError {
  const input =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    status: typeof input.status === "number" ? input.status : 0,
    error: typeof input.error === "string" ? input.error : "preview_error",
    message:
      typeof input.message === "string"
        ? input.message
        : "Could not load preview data.",
    ...(input.fields
      ? {
          fields: pickResponse(
            "Record<string, string>",
            input.fields,
          ) as Record<string, string>,
        }
      : {}),
  };
}
