import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

// The preview's checkout rules, shared with package:upskale_storefront's
// StorefrontCheckout and the tenant API's order rules.
const {
  defaultCheckout,
  setCheckoutChoice,
  tipFor,
  previewQuote,
  cancellable,
  reviewFor,
} = loadStudioModule("previewCheckout");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("checkout choices accept only what the order API accepts", () => {
  let checkout = setCheckoutChoice(defaultCheckout, "fulfilment", "collection");
  assert.equal(checkout.fulfilment, "pickup", "the preview's collection is a pickup");
  assert.equal(setCheckoutChoice(checkout, "fulfilment", "dine_in"), null, "dine-in is till only");
  assert.equal(setCheckoutChoice(checkout, "payment_method", "bitcoin"), null);
  checkout = setCheckoutChoice(checkout, "payment_method", "card");
  assert.equal(checkout.payment_method, "card");
  assert.equal(setCheckoutChoice(checkout, "tip_cents", -50).tip_cents, 0, "tips are never negative");
  assert.equal(setCheckoutChoice(checkout, "notes", "   ").notes, null);
  assert.equal(setCheckoutChoice(checkout, "price_cents", 1), null, "prices are never a client's to set");
});

test("the tip is a rounded percentage and the quote adds it like the API", () => {
  assert.equal(tipFor(10, 6950), 695);
  assert.equal(tipFor(15, 999), 150);
  const pickup = plain(previewQuote({ subtotalCents: 6900, checkout: { ...defaultCheckout, tip_cents: 700 }, deliveryFeeCents: 2500 }));
  assert.deepEqual([pickup.delivery_fee_cents, pickup.tip_cents, pickup.total_cents], [0, 700, 7600]);
  const delivery = plain(previewQuote({ subtotalCents: 6900, checkout: { ...defaultCheckout, fulfilment: "delivery", tip_cents: 700 }, deliveryFeeCents: 2500 }));
  assert.equal(delivery.total_cents, 6900 + 2500 + 700);
});

test("orders cancel until the kitchen starts, and reviews follow the API's rules", () => {
  assert.deepEqual(
    ["pending", "confirmed", "preparing", "delivered"].map(cancellable),
    [true, true, false, false],
  );
  const delivered = { status: "delivered", fulfilment: "pickup" };
  assert.match(reviewFor({ ...delivered, status: "ready" }, undefined, { foodRating: 5 }), /once it is delivered/);
  assert.match(reviewFor(delivered, { food_rating: 4 }, { foodRating: 5 }), /already/);
  assert.match(reviewFor(delivered, undefined, {}), /rating/);
  assert.match(reviewFor(delivered, undefined, { foodRating: 6 }), /1 to 5/);
  assert.deepEqual(
    plain(reviewFor(delivered, undefined, { foodRating: 5, foodComment: " Lovely ", deliveryRating: 4 })),
    { food_rating: 5, food_comment: "Lovely" },
    "a pickup has no delivery rating",
  );
});
