import type { PreviewStore } from "../../../../lib/studio/fixtures";
import { useContext } from "react";
import { setCheckoutChoice, previewQuote, cancellable, reviewFor } from "../../../../lib/studio/previewCheckout";
import { StorefrontFlowContext } from "../../../constants/studio/storefront-flow/index";
import type { Flow, Order } from "../../../../components/studio/storefrontFlow";

export const useStorefrontFlow = () => useContext(StorefrontFlowContext);
/** The store's delivery fee, or [example] when a page passes its own. */
export const previewDeliveryFee = (store: PreviewStore, example?: unknown) => {
  const fee = Number(example);
  return fee > 0
    ? Math.min(100000, fee)
    : Math.max(
        0,
        Number((store as { delivery_fee_cents?: number }).delivery_fee_cents) ||
          0,
      );
};
/**
 * Places the cart as a local order with the checkout's choices: what
 * the PlaceOrder action does in the preview. [details] are
 * the checkout form's values (name, phone, address, payment, notes…).
 */
export function placePreviewOrder(
  f: Flow,
  details: Record<string, unknown>,
  options: { fulfilment?: unknown; deliveryFee?: unknown } = {},
): Order | null {
  if (!f.cart.length) return null;
  let checkout = f.checkout;
  for (const [field, value] of [
    ["fulfilment", options.fulfilment ?? details.fulfilment],
    ["payment_method", details.payment ?? details.payment_method],
    ["notes", details.notes],
    [
      "delivery_instructions",
      details.instructions ?? details.delivery_instructions,
    ],
  ] as const)
    if (value !== undefined && value !== null && value !== "")
      checkout = setCheckoutChoice(checkout, field, value) ?? checkout;
  const subtotal = f.cart.reduce(
    (sum, line) => sum + line.unit * line.quantity,
    0,
  );
  const quote = previewQuote({
    subtotalCents: subtotal,
    checkout,
    deliveryFeeCents: previewDeliveryFee(f.store, options.deliveryFee),
  });
  const order: Order = {
    id: "EX-" + String(f.orders.length + 1001),
    lines: structuredClone(f.cart),
    total: quote.total_cents,
    fee: quote.delivery_fee_cents,
    tip: quote.tip_cents,
    notes: checkout.notes,
    payment: checkout.payment_method,
    status: "pending",
    fulfilment: checkout.fulfilment,
  };
  if (details.saveDetails) f.setCustomer(String(details.name ?? ""));
  f.setOrders((orders) => [order, ...orders]);
  f.setOrderId(order.id);
  f.setCart([]);
  // Like the SDK: the tip and notes are per order, the rest is kept.
  f.setCheckout({
    ...checkout,
    tip_cents: 0,
    notes: null,
    delivery_instructions: null,
  });
  f.navigate("tracking");
  return order;
}
/** Cancels [orderId] (the open order by default), or says why it can't be. */
export function cancelPreviewOrder(f: Flow, orderId?: string): string | null {
  const order =
    f.orders.find((item) => item.id === (orderId ?? f.orderId)) ?? f.orders[0];
  if (!order) return "There is no order to cancel.";
  if (!cancellable(order.status))
    return "This order can no longer be cancelled; please contact the store.";
  f.setOrders((orders) =>
    orders.map((item) =>
      item.id === order.id ? { ...item, status: "cancelled" } : item,
    ),
  );
  return null;
}
/** Reviews the open order, or says why it can't be. */
export function reviewPreviewOrder(
  f: Flow,
  input: Record<string, unknown>,
): string | null {
  const order =
    f.orders.find((item) => item.id === f.orderId) ?? f.orders[0];
  if (!order) return "Place an order to review it.";
  const review = reviewFor(order, f.reviews[order.id], input);
  if (typeof review === "string") return review;
  f.setReviews((reviews) => ({ ...reviews, [order.id]: review }));
  return null;
}
