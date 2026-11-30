/**
 * The checkout rules the Studio preview shares with package:upskale_storefront
 * (StorefrontCheckout): which choices a page may set, how a tip is worked out,
 * what the quote adds up to, and when an order can be cancelled or reviewed.
 * The preview keeps orders local; a connected Flutter app sends the same
 * choices to the tenant API, which re-derives every amount but the tip.
 */

export interface CheckoutChoices {
  fulfilment: "delivery" | "pickup";
  payment_method: string | null;
  tip_cents: number;
  notes: string | null;
  delivery_instructions: string | null;
  delivery_preset_id: string | null;
  /** The delivery point the customer confirmed on the map (by distance). */
  delivery_latitude: number | null;
  delivery_longitude: number | null;
  delivery_point_confirmed: boolean;
}

export const defaultCheckout: CheckoutChoices = {
  fulfilment: "pickup",
  payment_method: null,
  tip_cents: 0,
  notes: null,
  delivery_instructions: null,
  delivery_preset_id: null,
  delivery_latitude: null,
  delivery_longitude: null,
  delivery_point_confirmed: false,
};

/** [current] with a delivery point confirmed on the map, and so a delivery. */
export function confirmDeliveryPoint(current: CheckoutChoices, latitude: number, longitude: number): CheckoutChoices {
  return { ...current, fulfilment: "delivery", delivery_latitude: latitude, delivery_longitude: longitude, delivery_point_confirmed: true };
}

/**
 * Why a delivery can't be placed yet, as the store has set delivery up
 * (package:upskale_storefront's Storefront.deliveryProblem): named places
 * need one chosen, pricing by distance a point confirmed on the map.
 */
export function deliveryProblem(checkout: CheckoutChoices, mode: string | undefined, fulfilment: string = checkout.fulfilment): string | null {
  if (fulfilment !== "delivery") return null;
  if (mode === "preset") return checkout.delivery_preset_id ? null : "Choose where we should deliver.";
  return checkout.delivery_point_confirmed ? null : "Confirm your delivery location on the map.";
}

/** The order API's payment methods (models.PaymentMethod). */
export const paymentMethods = ["cash", "card", "mobile_money", "wallet"];

/** What SetCheckout may change. */
export const checkoutFields = [
  "fulfilment",
  "payment_method",
  "tip_cents",
  "notes",
  "delivery_instructions",
  "delivery_preset_id",
] as const;

const MAX_TIP = 100_000_000;

/** [current] with one choice set, or null when [field] or [value] is not allowed. */
export function setCheckoutChoice(
  current: CheckoutChoices,
  field: string,
  value: unknown,
): CheckoutChoices | null {
  const text = (input: unknown) => {
    const string = input == null ? "" : String(input).trim();
    return string ? string : null;
  };
  switch (field) {
    case "fulfilment": {
      // The preview's widgets have long called a pickup "collection".
      const next = value === "collection" ? "pickup" : value;
      return next === "delivery" || next === "pickup"
        ? { ...current, fulfilment: next }
        : null;
    }
    case "payment_method": {
      const next = text(value);
      return next === null || paymentMethods.includes(next)
        ? { ...current, payment_method: next }
        : null;
    }
    case "tip_cents": {
      const cents = Number(value);
      return Number.isFinite(cents)
        ? { ...current, tip_cents: Math.round(Math.min(MAX_TIP, Math.max(0, cents))) }
        : null;
    }
    case "notes":
    case "delivery_instructions":
    case "delivery_preset_id":
      return { ...current, [field]: text(value) };
    default:
      return null;
  }
}

/** A tip of [percent] of [subtotalCents], to the cent. */
export function tipFor(percent: number, subtotalCents: number): number {
  return Math.round((Math.max(0, subtotalCents) * Math.max(0, percent)) / 100);
}

export interface PreviewQuote {
  currency: string;
  items_subtotal_cents: number;
  charges: { name: string; amount_cents: number }[];
  delivery_fee_cents: number;
  tip_cents: number;
  total_cents: number;
}

/** What POST /orders/quote would answer, from what the preview knows. */
export function previewQuote(input: {
  subtotalCents: number;
  checkout: CheckoutChoices;
  deliveryFeeCents: number;
  currency?: string;
}): PreviewQuote {
  const fee =
    input.checkout.fulfilment === "delivery" ? Math.max(0, input.deliveryFeeCents) : 0;
  return {
    currency: input.currency ?? "ZAR",
    items_subtotal_cents: input.subtotalCents,
    charges: [],
    delivery_fee_cents: fee,
    tip_cents: input.checkout.tip_cents,
    total_cents: input.subtotalCents + fee + input.checkout.tip_cents,
  };
}

/** OrderStatus.CancellableByCustomer: until the kitchen starts. */
export const cancellable = (status: string) =>
  status === "pending" || status === "confirmed";

export interface PreviewReview {
  food_rating?: number;
  food_comment?: string;
  delivery_rating?: number;
  delivery_comment?: string;
}

/**
 * The review as the API would store it, or the reason it would refuse:
 * delivered orders only, once, ratings 1–5, at least one rating, and no
 * delivery rating on a pickup.
 */
export function reviewFor(
  order: { status: string; fulfilment: string },
  existing: PreviewReview | undefined,
  input: Record<string, unknown>,
): PreviewReview | string {
  if (order.status !== "delivered") return "You can review an order once it is delivered.";
  if (existing) return "This order has already been reviewed.";
  const rating = (value: unknown) => {
    const number = Number(value);
    return value == null || value === "" || !Number.isFinite(number)
      ? undefined
      : Math.round(number);
  };
  const comment = (value: unknown) => {
    const text = value == null ? "" : String(value).trim();
    return text ? text.slice(0, 1000) : undefined;
  };
  const delivery = order.fulfilment === "delivery";
  const review: PreviewReview = {
    food_rating: rating(input.foodRating ?? input.food_rating),
    food_comment: comment(input.foodComment ?? input.food_comment),
    delivery_rating: delivery ? rating(input.deliveryRating ?? input.delivery_rating) : undefined,
    delivery_comment: delivery ? comment(input.deliveryComment ?? input.delivery_comment) : undefined,
  };
  for (const value of [review.food_rating, review.delivery_rating])
    if (value !== undefined && (value < 1 || value > 5)) return "Ratings are from 1 to 5.";
  if (review.food_rating === undefined && review.delivery_rating === undefined)
    return "Choose a rating first.";
  return review;
}
