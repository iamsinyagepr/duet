import { parseSource, type CallExpr, type Expr } from "./parser";

/**
 * What a page of a storefront app has to be able to do, judged from its
 * route: a product page must add to the cart, a cart must lead to checkout,
 * and so on. Each requirement is met by its action or by a storefront widget
 * (AddToCart, PlaceOrder, ChooseStore…), on the page itself
 * or inside one of the project's components the page uses.
 */
export interface PageRequirement {
  id: string;
  label: string;
  description: string;
  /** Inserted into the page's layout to meet the requirement. */
  snippet: string;
}

export interface RequirementResult extends PageRequirement {
  met: boolean;
  /** Where it's met: a call on this page, or the component that has it. */
  at?: { from: number; to: number; name: string };
  via?: string;
}

interface Rule extends PageRequirement {
  applies: (page: PageInfo) => boolean;
  meets: (call: CallExpr, source: string) => boolean;
}

export interface PageInfo {
  id: string;
  path: string;
}

const named =
  (...names: string[]) =>
  (call: CallExpr) =>
    names.includes(call.name);
const navigatesTo = (route: string, path: string) => (call: CallExpr, source: string) => {
  if (call.name !== "Navigate" || !call.args.to) return false;
  const target = source.slice(call.args.to.from, call.args.to.to);
  return target === "Route." + route || target === JSON.stringify(path);
};
const either =
  (...tests: ((call: CallExpr, source: string) => boolean)[]) =>
  (call: CallExpr, source: string) =>
    tests.some((test) => test(call, source));

const route = (page: PageInfo) => page.path.replace(/\/+$/, "") || "/";
const RULES: Rule[] = [
  {
    id: "add-to-cart",
    label: "Add to cart",
    description: "A product page needs a way to put the product in the cart.",
    applies: (page) => /^\/product(\/|$)/.test(route(page)) || page.id === "product",
    meets: named("AddToCart", "AddConfiguredProduct"),
    snippet: 'Button(label: "Add to cart", fullWidth: true, onTap: AddConfiguredProduct(quantity: 1))',
  },
  {
    id: "open-product",
    label: "Open a product",
    description: "A menu needs a way to open a product's details.",
    applies: (page) => route(page) === "/" || page.id === "menu" || /^\/(menu|category)(\/|$)/.test(route(page)),
    meets: either(named("OpenProduct", "Route.product")),
    snippet: 'ForEach(items: products, as: "p", child: Button(label: p.name, onTap: OpenProduct(product: p)))',
  },
  {
    id: "checkout",
    label: "Continue to checkout",
    description: "A cart needs a way to move on to checkout.",
    applies: (page) => route(page) === "/cart" || page.id === "cart",
    meets: navigatesTo("checkout", "/checkout"),
    snippet: 'Button(label: "Continue to checkout", fullWidth: true, onTap: Navigate(to: Route.checkout))',
  },
  {
    id: "place-order",
    label: "Place the order",
    description: "Checkout needs to collect the customer's details and submit the order.",
    applies: (page) => route(page) === "/checkout" || page.id === "checkout",
    meets: named("PlaceOrder", "SubmitExampleOrder"),
    snippet: 'Button(label: "Place order", fullWidth: true, onTap: PlaceOrder())',
  },
  {
    id: "open-order",
    label: "Open an order",
    description: "Order history needs a way to open an order and follow it.",
    applies: (page) => route(page) === "/orders" || page.id === "orders",
    meets: either(named("OpenOrder", "Route.order"), navigatesTo("tracking", "/orders")),
    snippet: 'ForEach(items: orders, as: "o", child: Button(label: o.order_number, onTap: OpenOrder(order: o.id)))',
  },
  {
    id: "order-status",
    label: "Show the order's progress",
    description: "Order tracking needs to show where the order is.",
    applies: (page) => /^\/orders\/\$/.test(route(page)) || page.id === "tracking",
    meets: (call, source) => /\border\.status\b/.test(source.slice(call.from, call.to)),
    snippet: 'Text(child: "Your order is ${order.status}")',
  },
  {
    id: "sign-out",
    label: "Sign out",
    description: "An account page needs a way to sign out.",
    applies: (page) => route(page) === "/account" || page.id === "account",
    meets: named("SignOut", "SignOutPreviewCustomer"),
    snippet: 'Button(label: "Sign out", onTap: SignOut())',
  },
  {
    id: "save-address",
    label: "Save an address",
    description: "An address book needs a form that saves an address.",
    applies: (page) => route(page) === "/addresses" || page.id === "addresses",
    meets: named("SaveAddress", "SavePreviewAddress"),
    snippet: 'Button(label: "Save address", onTap: SaveAddress())',
  },
  {
    id: "reset-password",
    label: "Update the password",
    description: "A password reset page needs a form that sets the new password.",
    applies: (page) => /^\/reset-password$/.test(route(page)) || page.id === "reset-password",
    meets: named("ResetPassword", "ResetPreviewPassword"),
    snippet: 'Button(label: "Send reset link", onTap: ResetPassword())',
  },
  {
    id: "pick-location",
    label: "Pick a delivery location",
    description: "The location page needs a way to choose where to deliver.",
    applies: (page) => route(page) === "/select-location" || page.id === "location",
    meets: named("ChoosePlace", "UseMyLocation", "ChooseCity"),
    snippet: 'Button(label: "Use my current location", onTap: UseMyLocation())',
  },
  {
    id: "pick-store",
    label: "Pick a store",
    description: "The store page needs a way to choose a store.",
    applies: (page) => route(page) === "/select-store" || page.id === "stores",
    meets: named("ChooseStore"),
    snippet: 'ForEach(items: stores.results, as: "s", child: Button(label: s.name, onTap: ChooseStore(store: s)))',
  },
];

function calls(expr: Expr | undefined, out: CallExpr[] = []): CallExpr[] {
  if (!expr) return out;
  if (expr.type === "call") {
    out.push(expr);
    for (const child of Object.values(expr.args)) calls(child, out);
    for (const child of expr.positional) calls(child, out);
  } else {
    for (const value of Object.values(expr))
      if (value && typeof value === "object") {
        if (Array.isArray(value)) value.forEach((item) => item && typeof item === "object" && "type" in item && calls(item as Expr, out));
        else if ("type" in value && "from" in value) calls(value as Expr, out);
      }
  }
  return out;
}

/** The requirements that apply to this page, and whether each is met. */
export function pageRequirements(
  page: PageInfo,
  source: string,
  componentSources: Record<string, string> = {},
): RequirementResult[] {
  const rules = RULES.filter((rule) => rule.applies(page));
  if (!rules.length) return [];
  const root = parseSource(source).root;
  const own = root ? calls(root) : [];
  // A project component used on the page counts with everything inside it.
  const inside = new Map<string, { source: string; calls: CallExpr[] }>();
  const expand = (name: string, seen: Set<string>) => {
    if (seen.has(name) || !Object.hasOwn(componentSources, name)) return;
    seen.add(name);
    if (!inside.has(name)) {
      const text = componentSources[name];
      const parsed = parseSource(text).root;
      inside.set(name, { source: text, calls: parsed ? calls(parsed) : [] });
    }
    for (const call of inside.get(name)!.calls) expand(call.name, seen);
  };
  return rules.map(({ applies: _applies, meets, ...rule }) => {
    const here = own.find((call) => meets(call, source));
    if (here) return { ...rule, met: true, at: { from: here.from, to: here.to, name: here.name } };
    for (const call of own) {
      const seen = new Set<string>();
      expand(call.name, seen);
      for (const name of seen) {
        const found = inside.get(name);
        if (found?.calls.some((inner) => meets(inner, found.source)))
          return { ...rule, met: true, at: { from: call.from, to: call.to, name: call.name }, via: call.name };
      }
    }
    return { ...rule, met: false };
  });
}
