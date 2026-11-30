import { fixtureProductGroups, optionGroupBindings, productSelection } from "./productOptions";
import type { PreviewApiError } from "./liveData";
import type {
  Menu,
  DeliveryOptions,
  Cuisine,
  Page,
} from "@sinyagepr/storefront-sdk";
import type { PreviewProduct, PreviewStore } from "./fixtures";
import { responseFixture } from "./dataBindings";
import {
  defaultCheckout,
  previewQuote,
  type CheckoutChoices,
  type PreviewReview,
} from "./previewCheckout";
type RecordValue = Record<string, any>;
interface LocalLine {
  id: string;
  product: PreviewProduct;
  quantity: number;
  unit: number;
  choices: string[];
}
interface LocalOrder {
  id: string;
  lines: LocalLine[];
  total: number;
  fee: number;
  tip?: number;
  notes?: string | null;
  payment?: string | null;
  status: string;
  fulfilment: string;
}
interface LocalAddress {
  id: string;
  label: string;
  line: string;
  default: boolean;
}
export interface ResponseBindingInput {
  live: boolean;
  apiError?: PreviewApiError;
  store?: PreviewStore | RecordValue;
  products: PreviewProduct[];
  menu?: Menu;
  cuisines?: Page<Cuisine>;
  deliveryOptions?: DeliveryOptions;
  stores?: PreviewStore[];
  selectedProductId?: string;
  productSelections?: Record<string, string[]>;
  cart?: LocalLine[];
  orderId?: string;
  orders?: LocalOrder[];
  addresses?: LocalAddress[];
  customer?: string;
  /** Why the preview's last SignIn or SignUp didn't take. */
  authError?: string;
  checkout?: CheckoutChoices;
  reviews?: Record<string, PreviewReview>;
  /** Finding a store, as the storefront flow keeps it. */
  location?: { label: string; latitude: number; longitude: number };
  places?: RecordValue[];
  cities?: { label: string; latitude: number; longitude: number }[];
  locating?: boolean;
  locationError?: string;
  storesLoading?: boolean;
}
export function createResponseBindings(
  input: ResponseBindingInput,
): RecordValue {
  const fixture = (type: string) => responseFixture(type) as RecordValue;
  const store = input.live
    ? (input.store ?? null)
    : { ...fixture("Store"), ...input.store };
  const products = input.products.map((product, index) => ({
    ...(input.live ? {} : fixture("MenuProduct")),
    ...product,
    ...product.response,
    addon_groups:
      product.response?.addon_groups ??
      (input.live
        ? []
        : product.needs_selection
          ? fixture("MenuProduct").addon_groups
          : []),
    store_id: product.store_id ?? store?.id,
    category_id: product.category_id ?? "favorites",
    sort_order: product.sort_order ?? index,
    needs_selection: product.needs_selection,
  }));
  const categories = input.live
    ? (input.menu?.categories ?? [])
    : [
        {
          ...fixture("MenuCategory"),
          id: "favorites",
          name: "Favorites",
          store_id: store?.id,
          products,
        },
      ];
  const menu = input.live
    ? (input.menu ?? { store, categories: [], uncategorised: [] })
    : { store, categories, uncategorised: [] };
  const product =
    products.find((product) => product.id === input.selectedProductId) ??
    products[0] ??
    null;
  const groups = product?.addon_groups ?? [];
  const sampleOrder = fixture("Order");
  sampleOrder.currency = store?.currency ?? "ZAR";
  const orders =
    input.orders === undefined
      ? [sampleOrder]
      : input.orders.map((local) => ({
          ...sampleOrder,
          id: local.id,
          order_number: local.id,
          store_id: store?.id,
          store_name: store?.name,
          customer_name: input.customer || "Guest",
          status: local.status,
          fulfilment_type: local.fulfilment,
          subtotal_cents: local.total - local.fee - (local.tip ?? 0),
          delivery_fee_cents: local.fee,
          tip_cents: local.tip ?? 0,
          total_cents: local.total,
          notes: local.notes ?? undefined,
          payment_method: local.payment ?? undefined,
          items: local.lines.map((line) => ({
            ...fixture("OrderItem"),
            id: line.id,
            order_id: local.id,
            product_id: line.product.id,
            product_name: line.product.name,
            unit_price_cents: line.product.display_price_cents,
            quantity: line.quantity,
            addons_total_cents: line.unit - line.product.display_price_cents,
            line_total_cents: line.unit * line.quantity,
            addons: line.choices.map((name, i) => ({
              ...fixture("OrderItemAddon"),
              id: line.id + "-addon-" + i,
              order_item_id: line.id,
              addon_name: name,
              children: [],
            })),
          })),
        }));
  const order =
    orders.find((order) => order.id === input.orderId) ?? orders[0] ?? null;
  const addresses =
    input.addresses === undefined
      ? [fixture("Address")]
      : input.addresses.map((address) => ({
          ...fixture("Address"),
          id: address.id,
          label: address.label,
          line1: address.line,
          is_default: address.default,
        }));
  const me = {
    ...fixture("Me"),
    display_name: input.customer || "Guest",
    is_anonymous: !input.customer,
  };
  const cuisines = input.live
    ? (input.cuisines?.data ?? [])
    : (store?.cuisines ?? ["Fresh food"]).map((name: string) => ({
        name,
        store_count: 1,
      }));
  const deliveryOptions: RecordValue | null = input.live
    ? (input.deliveryOptions ?? null)
    : {
        ...fixture("DeliveryOptions"),
        mode: store?.delivery_mode ?? "preset",
        // A couple of named places to choose from, as a store sets them.
        presets: [
          { id: "preset-rosebank", store_id: store?.id, place_name: "Rosebank", fee_cents: 1500 },
          { id: "preset-sandton", store_id: store?.id, place_name: "Sandton", fee_cents: 2500 },
        ],
      };
  if (deliveryOptions && deliveryOptions.mode !== "preset")
    deliveryOptions.presets = [];
  const events = order
    ? [{ ...fixture("OrderEvent"), order_id: order.id, status: order.status }]
    : [];
  const items = order?.items ?? [];
  const page = (data: unknown[]) => ({ data, next_cursor: null });
  const cartTotal =
    input.cart?.reduce((sum, line) => sum + line.unit * line.quantity, 0) ?? 0;
  const checkout = input.checkout ?? defaultCheckout;
  // The chosen named place's fee, or the store's (the SDK's deliveryFeeCents).
  const chosenPreset = (deliveryOptions?.presets ?? []).find(
    (preset: RecordValue) => preset.id === checkout.delivery_preset_id,
  );
  const deliveryFeeCents = chosenPreset
    ? Number(chosenPreset.fee_cents) || 0
    : Number(store?.delivery_fee_cents) || 0;
  const quote = previewQuote({
    subtotalCents: cartTotal,
    checkout,
    deliveryFeeCents,
    currency: store?.currency,
  });
  // The order's own review once left, and the store's reviews: a couple of
  // examples followed by the ones left in this preview.
  const reviewOf = (orderId: string, review: PreviewReview) => ({
    id: "review-" + orderId,
    order_id: orderId,
    store_id: store?.id,
    customer_name: input.customer || "Guest",
    created_at: "2026-10-19T12:00:00Z",
    ...review,
  });
  const review =
    order && input.reviews?.[order.id] ? reviewOf(order.id, input.reviews[order.id]) : null;
  const reviews = [
    ...Object.entries(input.reviews ?? {}).map(([id, item]) => reviewOf(id, item)),
    ...(input.live
      ? []
      : [
          { id: "review-a", order_id: "EX-0998", store_id: store?.id, customer_name: "Thandi", food_rating: 5, food_comment: "Hot, fresh and on time.", delivery_rating: 5, created_at: "2026-10-18T18:20:00Z" },
          { id: "review-b", order_id: "EX-0997", store_id: store?.id, customer_name: "Sam", food_rating: 4, food_comment: "Great portions.", created_at: "2026-10-17T12:05:00Z" },
        ]),
  ];
  const selected =
    input.products.find((product) => product.id === input.selectedProductId) ??
    input.products[0];
  const selectedGroups = input.live ? (selected?.addon_groups ?? []) : fixtureProductGroups;
  const selection = productSelection(selectedGroups, input.productSelections ?? {});
  return {
    configuration: {
      valid: selection.valid,
      addon_price_cents: selection.price,
    },
    cartTotal,
    deliveryFeeCents,
    optionGroups: optionGroupBindings(selectedGroups, input.productSelections ?? {}),
    location: input.location ?? null,
    places: input.places ?? [],
    // The same fields as package:upskale_storefront's StoreCity, plus label.
    cities: (input.cities ?? []).map((city) => ({ name: city.label, ...city })),
    // Signed in once the preview has a customer (SignIn's example one).
    signedIn: Boolean(input.customer),
    signingIn: false,
    authError: input.authError || null,
    locating: input.locating ?? false,
    locationError: input.locationError || null,
    storesLoading: input.storesLoading ?? false,
    // The same fields as package:upskale_storefront's CartLine.toJson.
    cart: (input.cart ?? []).map((line) => ({
      id: line.id,
      product_id: line.product.id,
      name: line.product.name,
      quantity: line.quantity,
      unit_cents: line.unit,
      line_total_cents: line.unit * line.quantity,
      choices: line.choices,
      notes: null,
    })),
    checkout,
    quote,
    review,
    reviews,
    reviewsPage: page(reviews),
    store,
    stores: input.stores?.length ? input.stores : store ? [store] : [],
    menu,
    categories,
    category: categories[0] ?? null,
    products,
    product,
    addonGroups: groups,
    addonGroup: groups[0] ?? null,
    addon: groups[0]?.options?.[0] ?? null,
    cuisines,
    cuisine: cuisines[0] ?? null,
    cuisinesPage: input.live ? (input.cuisines ?? page([])) : page(cuisines),
    deliveryOptions,
    deliveryPresets: deliveryOptions?.presets ?? [],
    deliveryPreset: deliveryOptions?.presets?.[0] ?? null,
    orders,
    order,
    ordersPage: page(orders),
    orderItems: items,
    orderItem: items[0] ?? null,
    orderAddon: items[0]?.addons?.[0] ?? null,
    orderEvents: events,
    orderEvent: events[0] ?? null,
    orderHistoryPage: page(events),
    addresses,
    address: addresses[0] ?? null,
    addressesPage: page(addresses),
    me,
    session: { ...fixture("SessionIssued"), token: null, user: me },
    error: input.live
      ? input.apiError
        ? {
            error: input.apiError.error,
            message: input.apiError.message,
            fields: input.apiError.fields,
          }
        : null
      : fixture("ErrorBody"),
    apiError: input.live ? (input.apiError ?? null) : fixture("ApiError"),
    statusEvent: order
      ? {
          ...fixture("StatusEvent"),
          order_id: order.id,
          order_number: order.order_number,
          status: order.status,
        }
      : null,
    driverLocation: {
      ...fixture("DriverLocationEvent"),
      order_id: order?.id ?? "example-order",
      latitude: -26.2,
      longitude: 28.04,
    },
  };
}
