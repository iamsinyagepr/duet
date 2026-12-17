import { DEFAULT_LANGUAGE, startLanguage } from "../../../../lib/studio/duetMessages";
import { PreviewMessagesContext } from "../../../constants/studio/preview-messages/index";
import { hasStateStyles, STATES_NAME, withStateStyles } from "../../../../lib/studio/stateStyles";
import { breakpointsOf } from "../../../../lib/studio/projectConfig";
import { markdownBlocks, type MarkdownSpan } from "../../../../lib/studio/duetMarkdown";
import { importedBindings, importStatuses, loadMorePreview, refreshPreviewData, usePreviewImports, type PreviewImportContext } from "../../../../lib/studio/previewImports";
import { readComponentData, spreadsFragment } from "../../../../lib/studio/pageSource";
import type { PageDataImport } from "../../../../lib/studio/pageData";

/** Marks a call drawn in a children list, whose component's Fragment spreads into it. */
const SPREAD = Symbol("spread");
type SpreadCall = Expr & { [SPREAD]?: boolean };

/** A component's own data in the preview: fetched where it's drawn, as the website and the apps do. */
function ComponentData({
  imports,
  options,
  context,
  children,
}: {
  imports: PageDataImport[];
  options: Record<string, unknown>;
  context: PreviewImportContext;
  children: (fetched: { data: Record<string, unknown>; imports: Record<string, unknown> }) => ReactNode;
}) {
  const result = usePreviewImports(imports, { ...context, options });
  return <>{children({ data: importedBindings(result.data), imports: importStatuses(result.entries) })}</>;
}
import { clientBindings } from "../../../../lib/studio/clientData";
import { publishPreviewData } from "../../../../lib/studio/previewDataStatus";
import type { SourceSelection } from "../../../../lib/studio/sourceTree";
import { resolveVariant } from "../../../../lib/studio/variants";
import { isActionCallback, captureAction } from "../../../../lib/studio/actionCallbacks";
import { productSelection, fixtureProductGroups, toggleOption } from "../../../../lib/studio/productOptions";
import { sizeDefaults, configVariables } from "../../../../lib/studio/projectConfig";
import { StudioIcon } from "../../../../components/studio/StudioIcon";
import { drawerSide, PreviewDrawer } from "./PreviewDrawer";
import { type FormApi, SourceField, SourceForm, DefinitionState } from "../../../../components/studio/SourceInputs";
import { useSourceState } from "../../../functions/studio/source-state/index";
import { stateStoreKey, formControllerKey } from "../../../constants/studio/source-state/index";
import type { InputValue } from "../../../../lib/studio/formRuntime";
import { createResponseBindings } from "../../../../lib/studio/previewBindings";
import { previewRoute, routeForTarget, resolvePreviewTarget } from "../../../../lib/studio/previewRoute";
import { previewDevices } from "../../../../lib/studio/devices";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";
import { imageUrl } from "../../../../lib/studio/liveData";
import { useStorefrontFlow, placePreviewOrder, cancelPreviewOrder, reviewPreviewOrder } from "../../../functions/studio/storefront-flow/index";
import { tipFor, setCheckoutChoice, deliveryProblem, confirmDeliveryPoint } from "../../../../lib/studio/previewCheckout";
import { type CSSProperties, useCallback, useContext, useEffect, useRef, useState, type ReactNode, isValidElement, type ReactElement, cloneElement, Fragment } from "react";
import { MdLocalDining } from "react-icons/md";
import { type Scope, evaluate } from "../../../../lib/studio/evaluator";
import { type CallExpr, type Expr, literalValue } from "../../../../lib/studio/parser";
import type { SourceAnalysis } from "../../../../lib/studio/languageService";
import { productsForFixture, previewStore } from "../../../../lib/studio/fixtures";
import { StudioDialog } from "../../../../components/studio/StudioChrome";
import { Button } from "../../../../components/ui";
import type { Props, RuntimeScope } from "../../../../components/studio/SourceRenderer";
import { key, stateDefaults, bounded, tokenColor, gradientCss, boxShadow, textShadow, pickNative } from "../../../functions/studio/source-renderer/index";
import { colors } from "../../../constants/studio/source-renderer/index";
import { productDefinition, anchors, weights } from "../../../constants/studio/source-renderer/index";
import { SourceDismissible } from "./SourceDismissible";
import { SourceCollapsingBar } from "./SourceCollapsingBar";
import { SourceFittedBox } from "./SourceFittedBox";
import { SourceMaxGrid } from "./SourceMaxGrid";
import { SourcePullScroll } from "./SourcePullScroll";
import { SourceSwitcher } from "./SourceSwitcher";
import { SourcePageView } from "./SourcePageView";
import { SourceTabs } from "./SourceTabs";
import { PagedCarousel } from "./PagedCarousel";
import { PreviewGoogleMap, PreviewLottie } from "./LibraryWidgets";

/** Actions on the storefront flow's own state (see Flow). */
const STOREFRONT_FLOW_ACTIONS = new Set([
  "SearchPlaces",
  "ChoosePlace",
  "UseMyLocation",
  "ChooseCity",
  "SearchStores",
  "ChooseStore",
  "ToggleOption",
  "ChangeCartLine",
  "RemoveCartLine",
  "OpenOrder",
  "RemoveAddress",
]);

/** A message for the page about to open (SourceContent remounts per page). */
let carriedNotice = "";
/** The language SetLanguage chose, across pages. */
let chosenLanguage: string | undefined;

export function SourceContent({
  documentId,
  selectedSource,
  analysis,
  settings,
  width,
  components,
  componentVariants,
  height,
  config,
  pageData,
}: Props) {
  const spaces: Record<string, number> = {
    ...sizeDefaults.spacing,
    ...config?.spacing,
  };
  const radii: Record<string, number> = {
    ...sizeDefaults.radii,
    ...config?.radii,
  };
  const sizes: Record<string, number> = {
    ...sizeDefaults.fontSizes,
    ...config?.fontSizes,
  };
  const iconSizes: Record<string, number> = {
    ...sizeDefaults.iconSizes,
    ...config?.iconSizes,
  };
  // Spacing accepts a raw number (`Insets(x: 10)`) as well as a token
  // (`Insets(x: Space.md)`), matching what both Dart compilers emit.
  const tokenSpace = (value: unknown) =>
    typeof value === "number" ? bounded(value) : (spaces[key(value)] ?? 0);
  const padding = (value: unknown): CSSProperties["padding"] => {
    if (value && typeof value === "object") {
      const item = value as Scope;
      return [
        item.top ?? item.y,
        item.right ?? item.x,
        item.bottom ?? item.y,
        item.left ?? item.x,
      ]
        .map(tokenSpace)
        .map((n) => n + "px")
        .join(" ");
    }
    return tokenSpace(value);
  };
  const device = previewDevices[settings.device];
  const viewportHeight = height ?? device.height - device.status - device.home;
  const app = useStorefrontFlow();
  const live = useLivePreview();
  const runtimeState = useSourceState(stateDefaults(analysis));
  const forms = useRef(new Map<symbol, Map<string, FormApi>>());
  const [basket, setBasket] = useState(0),
    [route, setRoute] = useState("");
  const [drawer, setDrawer] = useState<{ node: CallExpr; scope: Scope }>();
  // Where an open Drawer slides in: the device's screen it's shown in, or
  // this preview itself when there's no device around it.
  const previewRoot = useRef<HTMLDivElement>(null);
  const [drawerHost, setDrawerHost] = useState<HTMLElement | null>(null);
  const closeDrawer = useCallback(() => setDrawer(undefined), []);
  useEffect(() => {
    const own = previewRoot.current;
    setDrawerHost((own?.closest(".studio-device-screen") as HTMLElement | null) ?? own);
  }, []);
  const [productDialog, setProductDialog] = useState<{
    name: string;
    selection: boolean;
    quantity: number;
  }>();
  const [portion, setPortion] = useState("regular");
  // A message set as the page changed (the + that opened a product to choose
  // an option): shown on the page that opens.
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!carriedNotice) return;
    setNotice(carriedNotice);
    carriedNotice = "";
  }, []);
  // ToggleDarkMode: the page dark or light over the preview's own theme,
  // until the preview's theme is changed.
  const [themeOver, setThemeOver] = useState<"light" | "dark">();
  // A message shows for Config's notice seconds (4 unless set), then goes.
  const noticeSeconds = config?.notice?.seconds ?? 4;
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), noticeSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [notice, noticeSeconds]);
  useEffect(() => setThemeOver(undefined), [settings.theme]);
  const theme = themeOver ?? settings.theme;
  // Why the preview's last SignIn or SignUp didn't take: read back as authError.
  const [authError, setAuthError] = useState("");
  const routeParams: Record<string, string | undefined> = app
    ? { productId: app.product?.id, orderId: app.orderId, ...app.routeParams }
    : {};
  const activeRoute = app ? previewRoute(app.currentPage, routeParams) : routeForTarget(route || "/");
  // t("key"): the project's messages, in the language on screen.
  const { messages, language: ownLanguage } = useContext(PreviewMessagesContext);
  const defaultLanguage = ownLanguage || DEFAULT_LANGUAGE;
  const [language, setLanguage] = useState(
    () => chosenLanguage ?? startLanguage(messages, typeof navigator === "undefined" ? [] : navigator.languages, defaultLanguage),
  );
  const context = { width, steps: 0, route: activeRoute, dark: theme === "dark", breakpoints: breakpointsOf(config), messages, language, defaultLanguage };
  let nodes = 0;
  const products = (
    live?.mode === "live" ? live.products : productsForFixture(settings.fixture)
  ).map((product) => ({
    ...product,
    image_url:
      product.image_url ??
      (product.image ? "fixture:" + product.id : undefined),
    calories: live?.mode === "live" ? product.calories : 540,
    is_featured: live?.mode === "live" ? (product.is_featured ?? false) : true,
    tags: live?.mode === "live" ? (product.tags ?? []) : ["fresh"],
    prep_time_minutes: live?.mode === "live" ? product.prep_time_minutes : 15,
    category_id: product.category_id ?? "favorites",
  }));
  const store = {
    ...previewStore,
    id: "example-store",
    slug: "sunday-kitchen",
    description: "Made fresh. Shared with love.",
    logo_url: "fixture:logo",
    banner_url: "fixture:banner",
    is_open: true,
    accepts_delivery: true,
    accepts_collect: true,
    delivery_fee_cents: 1500,
    min_order_cents: 0,
    prep_time_minutes: 20,
    rating: 4.8,
    rating_count: 42,
    cuisines: ["Fresh food"],
    ...(app?.store ?? {}),
    ...(live?.mode === "live" ? live.store : {}),
  };
  const bindings = createResponseBindings({
    live: live?.mode === "live",
    apiError: live?.apiError,
    store: live?.mode === "live" ? live.store : store,
    products,
    menu: live?.menu,
    cuisines: live?.cuisines,
    deliveryOptions: live?.deliveryOptions,
    stores: app?.stores ?? live?.stores,
    selectedProductId: app?.product?.id,
    productSelections: app?.productSelections,
    cart: app?.cart,
    orderId: app?.orderId,
    orders: app?.orders,
    addresses: app?.addresses,
    customer: app?.customer,
    authError,
    checkout: app?.checkout,
    reviews: app?.reviews,
    location: app?.location,
    places: app?.places,
    cities: app?.cities,
    locating: app?.locating,
    locationError: app?.locationError,
    storesLoading: app?.storesLoading,
  });
  // The page's own imports (its Data settings), by name over the built-ins.
  const importContext = {
    base: live?.mode === "live" ? live.connection.base : undefined,
    storeId: live?.mode === "live" ? (live.store?.id ?? live.connection.id) : String(store?.id ?? ""),
    params: routeParams,
    bindings,
  };
  const imported = usePreviewImports(pageData, importContext);
  // For the editor's Data panel: the page's own Data as they ran, and where
  // the built-ins come from. Only the page preview has page data to report
  // (not a thumbnail, not the shared shell).
  const builtInsLive = live?.mode === "live";
  useEffect(() => {
    if (pageData === undefined || !documentId || documentId === "shared-shell") return;
    publishPreviewData({
      pageId: documentId,
      builtIns: builtInsLive ? { source: "live", base: live.connection.base } : { source: "sample" },
      entries: imported.entries.map((entry) =>
        // A Data that didn't load leaves the built-in of its name showing: say so.
        entry.state === "failed" && entry.name in bindings
          ? { ...entry, detail: `${entry.detail ?? ""} The page shows the preview's own ${entry.name} instead.`.trim() }
          : entry,
      ),
    });
  });
  const base: RuntimeScope = {
    [stateStoreKey]: runtimeState,
    form: null,
    input: null,
    event: null,
    // Only what the page imports (DUET.md, Data): its Data, and its client
    // imports read live from the storefront flow, as the runtimes read them.
    ...importedBindings(imported.data),
    ...clientBindings(analysis.root, bindings),
    // Where each import is (imports.dish), as the runtimes say it.
    imports: importStatuses(imported.entries),
    // A page's $params read as route.storeId, as in its data; and as route.params.
    route: { ...ownParams(routeParams), ...activeRoute, params: ownParams(routeParams) },
    viewport: { width, height: viewportHeight },
    title: "Fresh favorites",
    items: [
      { label: "Home", route: "Route.home", icon: "Icons.home", active: true },
      { label: "Menu", route: "Route.menu", icon: "Icons.menu", active: false },
      {
        label: "Basket",
        route: "Route.cart",
        icon: "Icons.cart",
        active: false,
      },
    ],
    cartCount: app
      ? app.cart.reduce((count, line) => count + line.quantity, 0)
      : basket,
    activeCategoryId: "favorites",
    options: {},
    state: {},
  };
  const value = (expr: Expr | undefined, scope = base) =>
    evaluate(expr, scope, context);
  const defaults = (options: CallExpr[], scope: Scope) =>
    Object.fromEntries(
      options.map((option) => [
        String(literalValue(option.args.name)),
        value(option.args.default, scope),
      ]),
    );
  base.options = { ...defaults(analysis.options, base), ...settings.values };
  base.state = runtimeState.values;
  const selectedVariant =
    analysis.variants.find(
      (variant) => literalValue(variant.args.id) === settings.variant,
    ) ??
    resolveVariant(
      analysis.variants,
      value(analysis.root?.args.defaultVariant, base),
    );
  const variantOptions =
    selectedVariant?.args.options?.type === "list"
      ? selectedVariant.args.options.items.filter(
          (node): node is CallExpr => node.type === "call",
        )
      : [];
  base.options = {
    ...defaults(analysis.options, base),
    ...defaults(variantOptions, base),
    ...settings.values,
  };
  // Let(...): each value, in order, by its name.
  for (const [name, expr] of analysis.lets) base[name] = value(expr, base);
  function action(
    expr: Expr | undefined,
    scope: RuntimeScope,
    budget = { steps: 0 },
  ) {
    if (++budget.steps > 100) {
      setNotice("This action sequence is too large.");
      return;
    }
    if (budget.steps === 1) context.steps = 0;
    scope.state = (scope[stateStoreKey] ?? runtimeState).values;
    if (expr?.type === "ref") {
      const callback = value(expr, scope);
      if (isActionCallback(callback))
        action(
          callback.expression,
          {
            ...callback.scope,
            event: scope.event ?? callback.scope.event,
            input: scope.input ?? callback.scope.input,
          },
          budget,
        );
      return;
    }
    if (expr?.type === "conditional") {
      action(value(expr.condition, scope) ? expr.yes : expr.no, scope, budget);
      return;
    }
    if (expr?.type !== "call") return;
    if (expr.name === "RunAction") {
      action(
        expr.args.action,
        {
          ...scope,
          event: expr.args.value
            ? { value: value(expr.args.value, scope) }
            : scope.event,
        },
        budget,
      );
      return;
    }
    if (expr.name === "Actions") {
      if (expr.args.actions?.type === "list")
        for (const step of expr.args.actions.items.slice(0, 20))
          action(step, scope, budget);
      return;
    }
    if (expr.name === "AddConfiguredProduct") {
      const product =
        products.find((item) => item.id === app?.product?.id) ?? products[0];
      if (!product || !product.is_available) {
        setNotice("This product is unavailable.");
        return;
      }
      const selected = productSelection(
        live?.mode === "live"
          ? (product.addon_groups ?? [])
          : fixtureProductGroups,
        app?.productSelections ?? {},
      );
      if (!selected.valid) {
        setNotice("Pick at least one option.");
        return;
      }
      if (!app) {
        setNotice("Use this action in an app to keep a configured cart.");
        return;
      }
      const quantity = Math.max(
        1,
        Math.min(99, Math.floor(Number(value(expr.args.quantity, scope)) || 1)),
      );
      app.setCart((lines) => [
        ...lines,
        {
          id: crypto.randomUUID(),
          product,
          quantity,
          unit: product.display_price_cents + selected.price,
          choices: selected.labels,
        },
      ]);
      app.navigate("cart");
      return;
    }
    if (STOREFRONT_FLOW_ACTIONS.has(expr.name)) {
      if (!app) {
        setNotice("Use this action in an app.");
        return;
      }
      // A record from a binding (place, store, line…) or its id.
      const id = (arg: string, key = "id") => {
        const given = value(expr.args[arg], scope);
        return String(given && typeof given === "object" ? (given as Record<string, unknown>)[key] : (given ?? ""));
      };
      const fail = (error: unknown) => setNotice(error instanceof Error ? error.message : "Something went wrong.");
      switch (expr.name) {
        case "SearchPlaces":
          app.searchPlaces(String(value(expr.args.query, scope) ?? ""));
          return;
        case "ChoosePlace":
          void app.choosePlace(id("place", "place_id")).catch(fail);
          return;
        case "UseMyLocation":
          app.useMyLocation();
          return;
        case "ChooseCity": {
          const city = app.cities.find((item) => item.label === id("city", "label"));
          if (city) app.chooseCity(city);
          return;
        }
        case "SearchStores":
          app.searchStores(String(value(expr.args.query, scope) ?? ""));
          return;
        case "ChooseStore": {
          // One of the stores the page shows: a search's, or, live before
          // any search, the connected store it shows on its own
          // (createResponseBindings' stores).
          const chosen = id("store");
          const store =
            app.stores.find((item) => item.id === chosen) ??
            (live?.mode === "live" && live.store?.id === chosen ? live.store : undefined);
          if (store) void app.selectStore(store).catch(fail);
          return;
        }
        case "ToggleOption": {
          const product = products.find((item) => item.id === app.product?.id) ?? products[0];
          const groups = live?.mode === "live" ? (product?.addon_groups ?? []) : fixtureProductGroups;
          app.setProductSelections((current) =>
            toggleOption(groups, current, String(value(expr.args.group, scope)), String(value(expr.args.choice, scope))),
          );
          return;
        }
        case "ChangeCartLine": {
          const line = id("line");
          const by = expr.args.by ? Math.trunc(Number(value(expr.args.by, scope)) || 0) : 1;
          app.setCart((lines) =>
            lines
              .map((item) => (item.id === line ? { ...item, quantity: Math.min(99, item.quantity + by) } : item))
              .filter((item) => item.quantity > 0),
          );
          return;
        }
        case "RemoveCartLine": {
          const line = id("line");
          app.setCart((lines) => lines.filter((item) => item.id !== line));
          return;
        }
        case "OpenOrder":
          app.setOrderId(id("order"));
          app.navigate("tracking");
          return;
        case "RemoveAddress": {
          const address = id("address");
          app.setAddresses((addresses) => {
            const next = addresses.filter((item) => item.id !== address);
            return next.some((item) => item.default) ? next : next.map((item, index) => ({ ...item, default: index === 0 }));
          });
          return;
        }
      }
    }
    if (expr.name === "PlaceOrder" || expr.name === "SubmitExampleOrder") {
      if (!app?.cart.length) {
        setNotice("Add something to your cart first.");
        return;
      }
      // A delivery goes only once its place is chosen or its point confirmed,
      // as the store has set delivery up.
      const problem = deliveryProblem(
        app.checkout,
        (bindings.deliveryOptions as { mode?: string } | null)?.mode,
        expr.args.fulfilment ? String(value(expr.args.fulfilment, scope)) : app.checkout.fulfilment,
      );
      if (problem) {
        setNotice(problem);
        return;
      }
      const data =
        (scope.form as { values?: Record<string, InputValue> } | null)
          ?.values ?? {};
      placePreviewOrder(app, data, {
        fulfilment: expr.args.fulfilment
          ? value(expr.args.fulfilment, scope)
          : undefined,
        deliveryFee: expr.args.deliveryFee
          ? bounded(value(expr.args.deliveryFee, scope), 0, 100000)
          : undefined,
      });
      return;
    }
    if (expr.name === "SetCheckout" || expr.name === "SetTip") {
      if (!app) {
        setNotice("Use this action in an app to keep a checkout.");
        return;
      }
      const subtotal = app.cart.reduce(
        (sum, line) => sum + line.unit * line.quantity,
        0,
      );
      const field =
        expr.name === "SetTip" ? "tip_cents" : String(value(expr.args.field, scope));
      const next =
        expr.name === "SetTip"
          ? expr.args.percent
            ? tipFor(Number(value(expr.args.percent, scope)) || 0, subtotal)
            : Number(value(expr.args.cents, scope)) || 0
          : value(expr.args.value, scope);
      const updated = setCheckoutChoice(app.checkout, field, next);
      if (!updated) setNotice(`${field} is not a checkout choice.`);
      else app.setCheckout(updated);
      return;
    }
    if (expr.name === "ConfirmDeliveryPoint") {
      if (!app) {
        setNotice("Use this action in an app to keep a checkout.");
        return;
      }
      // The point given, or where the customer is, or the store.
      const at = (arg: string, fallback: number) => {
        const given = expr.args[arg] ? Number(value(expr.args[arg], scope)) : NaN;
        return Number.isFinite(given) ? given : fallback;
      };
      app.setCheckout(
        confirmDeliveryPoint(app.checkout, at("latitude", app.location?.latitude ?? -26.2041), at("longitude", app.location?.longitude ?? 28.0473)),
      );
      return;
    }
    if (expr.name === "CancelOrder") {
      const problem = app ? cancelPreviewOrder(app) : "Use this action in an app.";
      setNotice(problem ?? "Order cancelled.");
      return;
    }
    if (expr.name === "SubmitReview") {
      const data =
        (scope.form as { values?: Record<string, InputValue> } | null)
          ?.values ?? {};
      const input: Record<string, unknown> = { ...data };
      for (const key of [
        "foodRating",
        "deliveryRating",
        "foodComment",
        "deliveryComment",
      ])
        if (expr.args[key]) input[key] = value(expr.args[key], scope);
      const problem = app
        ? reviewPreviewOrder(app, input)
        : "Use this action in an app.";
      setNotice(problem ?? "Thanks for your review.");
      return;
    }
    if (expr.name === "SaveAddress" || expr.name === "SavePreviewAddress") {
      const data =
        (scope.form as { values?: Record<string, InputValue> } | null)
          ?.values ?? {};
      const label = String(data.label ?? "").trim(),
        line = String(data.address ?? "").trim();
      if (!app || !label || !line) {
        setNotice("Enter an address label and address first.");
        return;
      }
      app.setAddresses((addresses) => [
        ...addresses,
        { id: crypto.randomUUID(), label, line, default: !addresses.length },
      ]);
      scope[formControllerKey]?.reset();
      setNotice("Address saved in the preview.");
      return;
    }
    if (expr.name === "ResetPassword" || expr.name === "ResetPreviewPassword") {
      scope[formControllerKey]?.reset();
      setNotice("If that email has an account, a reset link is on its way.");
      return;
    }
    if (expr.name === "PayOrder") {
      // No money moves in the preview: the app opens the provider's page.
      setNotice("In the app, this opens where to pay for the order online.");
      return;
    }
    if (expr.name === "SignIn" || expr.name === "SignUp") {
      // The preview signs in an example customer: nothing is sent anywhere.
      const data =
        (scope.form as { values?: Record<string, InputValue> } | null)
          ?.values ?? {};
      const given = (key: string) =>
        String((expr.args[key] ? value(expr.args[key], scope) : data[key]) ?? "").trim();
      const email = given("email"),
        password = given("password");
      const signUp = expr.name === "SignUp";
      const problem = !email.includes("@")
        ? "Enter your email address."
        : signUp && password.length < 8
          ? "Choose a password of 8 characters or more."
          : !password
            ? "Enter your password."
            : "";
      setAuthError(problem);
      if (problem) return;
      if (!app) {
        setNotice("Sign-in works in an app's pages.");
        return;
      }
      app.setCustomer(given("name") || email.split("@")[0]);
      scope[formControllerKey]?.reset();
      setNotice(signUp ? "Account created in the preview." : "Signed in as an example customer.");
      return;
    }
    if (expr.name === "SignOut" || expr.name === "SignOutPreviewCustomer") {
      app?.setCustomer("");
      setAuthError("");
      return;
    }
    if (expr.name === "SetState") {
      const name = String(value(expr.args.state, scope));
      const next = value(expr.args.value, scope) as InputValue;
      const store = scope[stateStoreKey] ?? runtimeState;
      if (store.set(name, next))
        scope.state = { ...(scope.state as Scope), [name]: next };
    } else if (expr.name === "Append" || expr.name === "RemoveAt" || expr.name === "Update") {
      // A new list or record each time, as the website and the apps make.
      const name = String(value(expr.args.state, scope));
      const current = (scope.state as Scope)?.[name];
      const items = Array.isArray(current) ? [...current] : [];
      let next: unknown;
      if (expr.name === "Append") next = [...items, value(expr.args.value, scope)];
      else if (expr.name === "RemoveAt") {
        const at = value(expr.args.index, scope);
        next = items.filter((_, index) => index !== at);
      } else if (expr.args.field) {
        const record = current && typeof current === "object" && !Array.isArray(current) ? current : {};
        next = { ...record, [String(value(expr.args.field, scope))]: value(expr.args.value, scope) };
      } else {
        const at = value(expr.args.index, scope);
        next = items.map((item, index) => (index === at ? value(expr.args.value, scope) : item));
      }
      const store = scope[stateStoreKey] ?? runtimeState;
      if (store.set(name, next as InputValue))
        scope.state = { ...(scope.state as Scope), [name]: next };
    } else if (expr.name === "SetLanguage") {
      chosenLanguage = String(value(expr.args.language, scope) ?? "");
      setLanguage(chosenLanguage);
    } else if (expr.name === "Delay") {
      const seconds = Math.min(3600, Math.max(0, Number(value(expr.args.seconds, scope)) || 0));
      window.setTimeout(() => action(expr.args.action, scope, budget), seconds * 1000);
    } else if (expr.name === "OpenUrl") {
      const address = String(value(expr.args.url, scope) ?? "");
      let url: URL | undefined;
      try {
        url = new URL(address);
      } catch {
        url = undefined;
      }
      if (!url || !["http:", "https:", "mailto:", "tel:", "sms:"].includes(url.protocol)) setNotice("That address can't be opened: " + address);
      else window.open(url.href, "_blank", "noopener,noreferrer");
    } else if (expr.name === "CopyText") {
      const message = String(value(expr.args.message, scope) ?? "") || "Copied.";
      void navigator.clipboard?.writeText(String(value(expr.args.text, scope) ?? "")).then(
        () => setNotice(message),
        () => setNotice("Couldn't copy it."),
      );
    } else if (expr.name === "Share") {
      const shared = [value(expr.args.text, scope), value(expr.args.url, scope)].filter((part) => part != null && part !== "").join(" ");
      void navigator.clipboard?.writeText(shared).then(() => setNotice("Copied, ready to share: the app and the website open the share sheet."));
    } else if (expr.name === "ShowMessage")
      setNotice(String(value(expr.args.message, scope) ?? ""));
    else if (expr.name === "Refetch") refreshPreviewData();
    else if (expr.name === "LoadMore") {
      const name = String(value(expr.args.data, scope) ?? "");
      const status = (scope as { imports?: Record<string, { more?: boolean; loadingMore?: boolean }> }).imports?.[name];
      if (status?.more && !status.loadingMore) loadMorePreview(name);
    }
    else if (expr.name === "Request") {
      // It writes somewhere real, so the preview doesn't send it: it says
      // what the website or the app would.
      const method = expr.args.method?.type === "ref" ? expr.args.method.name.split(".")[1].toUpperCase() : "POST";
      setNotice(`${method} ${String(value(expr.args.url, scope) ?? "")}: sent by the website or the app, not from the preview.`);
    }
    else if (expr.name === "ToggleDarkMode") setThemeOver(theme === "dark" ? "light" : "dark");
    else if (expr.name === "SubmitForm" || expr.name === "ResetForm") {
      const name = expr.args.form
        ? String(value(expr.args.form, scope))
        : undefined;
      const controller = scope[formControllerKey];
      const form =
        !name || controller?.id === name
          ? controller
          : forms.current
              .get((scope[stateStoreKey] ?? runtimeState).key)
              ?.get(name);
      if (!form)
        setNotice("Choose a form in this component to submit or reset.");
      else if (expr.name === "SubmitForm") form.submit();
      else form.reset();
    } else if (expr.name === "Toggle") {
      const name = String(value(expr.args.state, scope));
      const next = !Boolean((scope.state as Scope)[name]);
      if ((scope[stateStoreKey] ?? runtimeState).set(name, next))
        scope.state = { ...(scope.state as Scope), [name]: next };
    } else if (expr.name === "PickDate" || expr.name === "PickTime") {
      // The browser's own picker; what's chosen goes into the state.
      const name = String(value(expr.args.state, scope));
      const store = scope[stateStoreKey] ?? runtimeState;
      pickNative(
        expr.name === "PickDate" ? "date" : "time",
        (scope.state as Scope)?.[name],
        expr.args.first ? value(expr.args.first, scope) : undefined,
        expr.args.last ? value(expr.args.last, scope) : undefined,
      ).then((picked) => {
        if (picked != null) store.set(name, picked);
      });
    } else if (expr.name === "GoBack") {
      if (app?.back) app.back();
      else setNotice("Back goes to the page before, in the app and on the website.");
      setDrawer(undefined);
    } else if (expr.name === "Navigate") {
      const target = String(value(expr.args.to, scope) ?? "");
      if (app) {
        const destination = resolvePreviewTarget(target, app.pages);
        if (!destination)
          setNotice(
            "This route is not part of the app. Add it in Pages first.",
          );
        else if (
          destination.pageId === "product" &&
          destination.params.productId
        ) {
          const product = products.find(
            (product) => product.id === destination.params.productId,
          );
          if (product) app.openProduct(product);
          else setNotice("This product is not in the preview catalogue.");
        } else {
          if (destination.pageId === "tracking" && destination.params.orderId)
            app.setOrderId(destination.params.orderId);
          // Its search params (Navigate(search: Search(city: …))), beside the
          // route's own as "?city": the page's query.city (previewImports.ts).
          const search = expr.args.search;
          const query =
            search?.type === "call" && search.name === "Search"
              ? Object.fromEntries(
                  Object.entries(search.args).flatMap(([key, given]) => {
                    const v = value(given, scope);
                    return v == null || v === "" ? [] : [["?" + key, String(v)]];
                  }),
                )
              : {};
          app.navigate(destination.pageId, { ...destination.params, ...query });
        }
      } else setRoute(target.replace("Route.", ""));
      setDrawer(undefined);
    } else if (expr.name === "OpenProduct" || expr.name === "AddToCart") {
      const product = value(expr.args.product, scope) as Scope | null;
      if (!product) return;
      if (expr.name === "AddToCart" && !product.is_available) {
        setNotice("This example product is unavailable.");
        return;
      }
      const quantity = Math.max(
        1,
        bounded(value(expr.args.quantity, scope), 1, 20),
      );
      if (app) {
        const item = products.find((item) => item.id === product.id);
        if (!item) return;
        if (expr.name === "OpenProduct") app.openProduct(item);
        else if (item.needs_selection) {
          // An option to choose first: never added without it.
          carriedNotice = "Pick at least one option.";
          setNotice(carriedNotice);
          app.openProduct(item);
        }
        else {
          app.setCart((lines) => [
            ...lines,
            {
              id: crypto.randomUUID(),
              product: item,
              quantity,
              unit: item.display_price_cents,
              choices: [],
            },
          ]);
          setNotice("Added to the example cart.");
        }
        return;
      }
      if (expr.name === "OpenProduct" || product.needs_selection) {
        setPortion("regular");
        setProductDialog({
          name: String(product.name),
          selection: Boolean(product.needs_selection),
          quantity,
        });
      } else {
        setBasket((count) => count + quantity);
        setNotice("Added to the example basket.");
      }
    } else if (expr.name === "ScrollTo")
      setNotice("Selected section: " + String(value(expr.args.id, scope)));
  }
  // React can rerender a stateful definition or form without rerendering its
  // parent. Give each deferred subtree its own bounded evaluation pass.
  function renderSubtree(
    expr: Expr | undefined,
    scope: Scope,
    definition: SourceAnalysis,
    depth: number,
  ): ReactNode {
    const previousNodes = nodes,
      previousSteps = context.steps;
    nodes = 0;
    context.steps = 0;
    try {
      return render(expr, scope, definition, depth);
    } finally {
      nodes = previousNodes;
      context.steps = previousSteps;
    }
  }
  function markSource(
    result: ReactNode,
    expr: Expr,
    definition: SourceAnalysis,
  ): ReactNode {
    if (
      documentId === undefined ||
      expr.type !== "call" ||
      !isValidElement(result)
    )
      return result;
    const componentName = Object.keys(components ?? {}).find(
      (name) => components![name] === definition,
    );
    const owner =
      definition === analysis
        ? documentId
        : componentName
          ? "component:" + componentName
          : undefined;
    if (owner === undefined) return result;
    const origin = { documentId: owner, from: expr.from, to: expr.to };
    const element = result as ReactElement<Record<string, unknown>>;
    const supported = [
      SourceField,
      SourceForm,
      SourceTabs,
      PagedCarousel,
      StudioIcon,
    ].includes(element.type as typeof SourceField);
    if (typeof element.type !== "string" && !supported) return result;
    const existing = (
      typeof element.type === "string"
        ? element.props
        : (element.props.sourceAttributes ?? {})
    ) as Record<string, string | undefined>;
    const origins: SourceSelection[] = existing["data-studio-origins"]
      ? JSON.parse(existing["data-studio-origins"]!)
      : [];
    origins.push(origin);
    const primary = origins[0];
    const attrs = {
      "data-studio-source": primary.documentId,
      "data-studio-from": String(primary.from),
      "data-studio-to": String(primary.to),
      "data-studio-origins": JSON.stringify(origins),
      "data-studio-selected": origins.some(
        (item) =>
          item.documentId === selectedSource?.documentId &&
          item.from === selectedSource.from,
      )
        ? "true"
        : undefined,
    };
    return cloneElement(
      element,
      typeof element.type === "string" ? attrs : { sourceAttributes: attrs },
    );
  }
  function render(
    expr: Expr | undefined,
    scope: Scope = base,
    definition = analysis,
    depth = 0,
    stackAnchor = "topLeft",
  ): ReactNode {
    return markSource(
      renderNode(expr, scope, definition, depth, stackAnchor),
      expr ?? { type: "literal", value: null, from: 0, to: 0 },
      definition,
    );
  }
  function renderNode(
    expr: Expr | undefined,
    scope: Scope = base,
    definition = analysis,
    depth = 0,
    stackAnchor = "topLeft",
  ): ReactNode {
    if (!expr) return null;
    if (++nodes > 5000 || depth > 64)
      throw new Error("Preview layout is too large or too deeply nested.");
    if (expr.type === "list")
      return expr.items.map((child, index) => (
        <Fragment key={index}>
          {render(child, scope, definition, depth + 1)}
        </Fragment>
      ));
    if (expr.type !== "call")
      throw new Error("A widget position must contain a widget constructor.");
    const a = expr.args;
    const v = (name: string) => value(a[name], scope);
    const border = v("border") as Scope | null;
    const appearance = {
      "--source-input-background": tokenColor(v("background")),
      "--source-input-color": tokenColor(v("color")),
      "--source-input-border-color": tokenColor(border?.color),
      "--source-input-border-width": v("underline")
        ? `0 0 ${a.border ? bounded(border?.width, 1, 4) : 1}px 0`
        : a.border
          ? bounded(border?.width, 1, 4) + "px"
          : undefined,
      "--source-input-radius": v("underline")
        ? "0px"
        : a.radius
          ? (radii[key(v("radius"))] ?? 0) + "px"
          : undefined,
      ...(v("underline") && !a.background ? { "--source-input-background": "transparent" } : {}),
      "--source-input-padding": a.padding ? padding(v("padding")) : undefined,
      "--source-input-font-size": a.fontSize
        ? (sizes[key(v("fontSize"))] ?? sizes.md) + "px"
        : undefined,
      "--source-input-label-color": tokenColor(v("labelColor")),
      "--source-input-helper-color": tokenColor(v("helperColor")),
      "--source-input-placeholder-color": tokenColor(v("placeholderColor")),
      "--source-input-focus-color": tokenColor(v("focusColor")),
    } as CSSProperties;
    const child = (node: Expr | undefined) =>
      render(node, scope, definition, depth + 1);
    const children = (node: Expr | undefined): ReactNode[] =>
      node?.type === "list"
        ? node.items.flatMap<ReactNode>((item, index) =>
            // A Fragment's children are the list's own.
            item.type === "call" && item.name === "Fragment"
              ? [<Fragment key={index}>{children(item.args.children)}</Fragment>]
              : // A component that builds a Fragment: drawn spread, its widgets the list's own.
                item.type === "call" && components?.[item.name] && spreadsFragment(components[item.name])
                ? [<Fragment key={index}>{child({ ...item, [SPREAD]: true } as Expr)}</Fragment>]
              : item.type === "call" && item.name === "ForEach"
              ? [
                  <Fragment key={index}>
                    {each(item, scope, definition, depth + 1)}
                  </Fragment>,
                ]
              : [<Fragment key={index}>{child(item)}</Fragment>],
          )
        : [];
    function each(
      node: CallExpr,
      current: Scope,
      def: SourceAnalysis,
      level: number,
    ): ReactNode[] {
      const values = value(node.args.items, current),
        alias = String(literalValue(node.args.as)),
        indexAlias = literalValue(node.args.indexAs);
      if (!Array.isArray(values) || !values.length)
        return [render(node.args.empty, current, def, level + 1)];
      return values
        .slice(
          0,
          Math.max(1, bounded(value(node.args.limit, current), 50, 1000)),
        )
        .map((item, index) => (
          <Fragment
            key={
              item && typeof item === "object" && typeof item.id === "string"
                ? item.id
                : index
            }
          >
            {render(
              node.args.child,
              {
                ...current,
                [alias]: item,
                ...(indexAlias ? { [String(indexAlias)]: index } : {}),
              },
              def,
              level + 1,
            )}
          </Fragment>
        ));
    }
    const custom = components?.[expr.name];
    if (custom && definition !== custom) {
      const allOptions = [
        ...custom.options,
        ...custom.variants.flatMap((variant) =>
          variant.args.options?.type === "list"
            ? variant.args.options.items.filter(
                (item): item is CallExpr => item.type === "call",
              )
            : [],
        ),
      ];
      const editingVariant = componentVariants?.[expr.name];
      const requestedVariant = custom.variants.some(
        (variant) => literalValue(variant.args.id) === editingVariant,
      )
        ? editingVariant
        : a.variant
          ? v("variant")
          : undefined;
      const rootOptions = {
        ...defaults(custom.options, scope),
        ...Object.fromEntries(
          Object.keys(a)
            .filter(
              (name) =>
                name !== "variant" &&
                !allOptions.some(
                  (option) =>
                    option.name === "ActionOption" &&
                    literalValue(option.args.name) === name,
                ),
            )
            .map((name) => [name, v(name)]),
        ),
        ...settings.values,
      };
      for (const option of allOptions.filter(
        (item) => item.name === "ActionOption",
      )) {
        const name = String(literalValue(option.args.name));
        rootOptions[name] = captureAction(a[name], scope, value);
      }
      // What the component fetches itself, where it's drawn, its params from its options.
      const own = readComponentData(custom.root).data.filter((item) => item.source !== "client");
      const drawn = (fetched?: { data: Scope; imports: Scope }) => (
        <DefinitionState defaults={stateDefaults(custom)}>
          {(store) => {
            const childScope = {
              ...scope,
              ...(fetched && { ...fetched.data, imports: { ...(scope.imports as Scope), ...fetched.imports } }),
              // What it's given (child:), drawn where its Outlet is, in the caller's scope.
              "#outlet": expr.args.child ? () => render(expr.args.child, scope, definition, depth + 1) : undefined,
              // The component's own client imports (its usingClient).
              ...clientBindings(custom.root, bindings),
              options: rootOptions,
              state: store.values,
              [stateStoreKey]: store,
            };
            const variant = resolveVariant(
              custom.variants,
              requestedVariant ??
                value(custom.root?.args.defaultVariant, childScope),
            );
            const extra =
              variant?.args.options?.type === "list"
                ? variant.args.options.items.filter(
                    (item): item is CallExpr => item.type === "call",
                  )
                : [];
            childScope.options = {
              ...rootOptions,
              ...defaults(extra, childScope),
            };
            for (const name of [
              ...Object.keys(a),
              ...Object.keys(settings.values ?? {}),
            ])
              if (name !== "variant")
                childScope.options[name] = rootOptions[name];
            for (const [name, expr] of custom.lets) (childScope as Scope)[name] = value(expr, childScope);
            // Drawn in a children list (SPREAD): its Fragment's widgets, not a stack.
            const build =
              (expr as SpreadCall)[SPREAD] && variant?.args.build?.type === "call" && variant.args.build.name === "Fragment"
                ? ({ ...variant.args.build, [SPREAD]: true } as Expr)
                : variant?.args.build;
            return markSource(
              renderSubtree(build, childScope, custom, depth + 1),
              expr,
              definition,
            );
          }}
        </DefinitionState>
      );
      return own.length ? (
        <ComponentData imports={own} options={rootOptions} context={importContext}>
          {(fetched) => drawn(fetched)}
        </ComponentData>
      ) : (
        drawn()
      );
    }
    switch (expr.name) {
      case "Form": {
        const id = String(v("id")),
          owner = ((scope as RuntimeScope)[stateStoreKey] ?? runtimeState).key;
        return (
          <SourceForm
            id={id}
            register={(api) => {
              const owned =
                forms.current.get(owner) ?? new Map<string, FormApi>();
              owned.set(id, api);
              forms.current.set(owner, owned);
              return () => {
                if (owned.get(id) === api) owned.delete(id);
                if (!owned.size) forms.current.delete(owner);
              };
            }}
            onSubmit={(data, controller) =>
              action(a.onSubmit, {
                ...scope,
                form: data,
                [formControllerKey]: controller,
              })
            }
            onReset={(data, controller) =>
              action(a.onReset, {
                ...scope,
                form: data,
                [formControllerKey]: controller,
              })
            }
          >
            {(data, controller) =>
              renderSubtree(
                a.child,
                { ...scope, form: data, [formControllerKey]: controller },
                definition,
                depth + 1,
              )
            }
          </SourceForm>
        );
      }
      case "TextField":
      case "SearchField":
      case "Checkbox":
      case "SelectField":
      case "Switch":
      case "Slider":
      case "RadioGroup":
      case "FileInput": {
        const stateName = a.state ? String(v("state")) : undefined;
        // A RadioGroup given a value and an onChanged, no state: it shows that value (Flutter's groupValue).
        const follows = expr.name === "RadioGroup" && !stateName && !!a.value && !!a.onChanged;
        const name = a.name ? String(v("name")) : (stateName ?? "field");
        const store = (scope as RuntimeScope)[stateStoreKey] ?? runtimeState;
        const type =
          expr.name === "SearchField" ? "search" : expr.name === "Slider" ? "range" : key(v("type")) || "text";
        const initial = stateName
          ? stateDefaults(definition)[stateName]
          : a.value
            ? (v("value") as InputValue)
            : expr.name === "Checkbox" || expr.name === "Switch"
              ? false
              : expr.name === "FileInput"
                ? null
                : expr.name === "Slider"
                ? (typeof v("min") === "number" ? Number(v("min")) : 0)
                : "";
        const numeric = (name: string) =>
          a[name] && typeof v(name) === "number" ? Number(v(name)) : undefined;
        // An icon and words before or after what's typed.
        const affix = (icon: string, text: string, side: "before" | "after") => {
          const words = a[text] ? String(v(text) ?? "") : "";
          const glyph = a[icon] ? <StudioIcon token={String(v(icon))} library={config?.iconLibrary} aria-hidden="true" style={{ fontSize: 20, flexShrink: 0 }} /> : null;
          if (!glyph && !words) return undefined;
          return side === "before" ? <>{glyph}{words}</> : <>{words}{glyph}</>;
        };
        const textArg = (name: string) => {
          const value = a[name] ? v(name) : undefined;
          return value == null ? undefined : String(value);
        };
        const event = (
          node: Expr | undefined,
          next: InputValue,
          name: string,
        ) => {
          const eventScope: RuntimeScope = {
            ...scope,
            input: {
              value: next,
              name,
              checked: typeof next === "boolean" ? next : false,
            },
            state: stateName
              ? { ...(scope.state as Scope), [stateName]: next }
              : scope.state,
          };
          action(node, eventScope);
        };
        return (
          <SourceField
            appearance={appearance}
            name={name}
            label={textArg("label")}
            ariaLabel={textArg("ariaLabel")}
            placeholder={textArg("placeholder")}
            helperText={textArg("helperText")}
            kind={
              expr.name === "Checkbox" || expr.name === "Switch"
                ? "checkbox"
                : expr.name === "SelectField"
                  ? "select"
                  : expr.name === "RadioGroup"
                    ? "radio"
                    : expr.name === "FileInput"
                      ? "file"
                      : "text"
            }
            accept={textArg("accept")}
            toggle={expr.name === "Switch"}
            step={numeric("step")}
            type={type}
            initial={initial}
            value={
              stateName
                ? (scope.state as Record<string, InputValue>)[stateName]
                : follows
                  ? (v("value") as InputValue)
                  : undefined
            }
            setBound={
              stateName
                ? (next) => store.set(stateName, next)
                : // Following its value: onChanged changes what it's given.
                  follows
                  ? () => undefined
                  : undefined
            }
            rows={
              a.rows ? Math.min(12, Math.max(1, Number(v("rows")))) : undefined
            }
            clearable={expr.name === "SearchField" || !!v("clearable")}
            prefix={affix("prefixIcon", "prefixText", "before")}
            suffix={affix("suffixIcon", "suffixText", "after")}
            onSuffixTap={a.onSuffixTap && a.suffixIcon ? () => action(a.onSuffixTap, scope) : undefined}
            suffixLabel={textArg("suffixLabel")}
            rules={{
              label: String(v("label") ?? v("ariaLabel") ?? name),
              type,
              required: !!v("required"),
              disabled: !!v("disabled"),
              error: a.error ? String(v("error") ?? "") : undefined,
              minLength: numeric("minLength"),
              maxLength: numeric("maxLength") ?? 8000,
              min: numeric("min"),
              max: numeric("max"),
              ...(expr.name === "FileInput" && { accept: textArg("accept"), maxSize: numeric("maxSize") ?? 5 }),
            }}
            options={
              expr.name === "SelectField" || expr.name === "RadioGroup" ? children(a.options) : undefined
            }
            onChanged={
              a.onChanged
                ? (next, name) => event(a.onChanged, next, name)
                : undefined
            }
            onSubmitted={
              a.onSubmitted
                ? (next, name) => event(a.onSubmitted, next, name)
                : undefined
            }
          />
        );
      }
      case "SelectOption":
        return (
          <option value={String(v("value"))} disabled={!!v("disabled")}>
            {String(v("label"))}
          </option>
        );
      case "SubmitButton":
      case "ResetButton":
        return (
          <button
            type={expr.name === "SubmitButton" ? "submit" : "reset"}
            className={
              "source-button source-button-" + (key(v("style")) || "primary")
            }
            disabled={!!v("disabled")}
            style={{ width: v("fullWidth") ? "100%" : undefined }}
          >
            {String(v("label"))}
          </button>
        );
      case "Empty":
        return null;
      case "If":
        return child(v("condition") ? a.then : a.else);
      case "ForEach":
        return each(expr, scope, definition, depth);
      case "Fragment":
        // A spreading component's, in a children list: its widgets, the list's own.
        if ((expr as SpreadCall)[SPREAD]) return <>{children(a.children)}</>;
        // On its own, a full-width vertical stack, as the app and site draw it.
        return (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "stretch", minWidth: 0 }}>
            {children(a.children)}
          </div>
        );
      case "Use":
        return render(
          definition.parts.get(String(v("part"))),
          scope,
          definition,
          depth + 1,
        );
      case "Embed": {
        const ref = String(v("component") ?? v("ref"));
        if (!["core/product-card", "acme/product-card-pro"].includes(ref))
          throw new Error("Local preview cannot resolve component: " + ref);
        if (depth > 48) throw new Error("Component nesting limit exceeded.");
        const embedded = {
          ...scope,
          // The card's product is its option, as a page passes it.
          options: { ...defaults(productDefinition.options, scope), product: value(a.product, scope) },
        };
        const variant =
          productDefinition.variants.find(
            (item) => literalValue(item.args.id) === v("variant"),
          ) ?? productDefinition.variants[0];
        return render(
          variant?.args.build,
          embedded,
          productDefinition,
          depth + 1,
        );
      }
      case "Row":
      case "Column":
      case "Flex":
      case "Wrap":
      case "Grid": {
        const align: Record<string, string> = {
            start: "flex-start",
            center: "center",
            end: "flex-end",
            stretch: "stretch",
          },
          justify: Record<string, string> = {
            start: "flex-start",
            center: "center",
            end: "flex-end",
            between: "space-between",
            around: "space-around",
            evenly: "space-evenly",
            spaceBetween: "space-between",
            spaceAround: "space-around",
            spaceEvenly: "space-evenly",
          };
        const vertical =
          expr.name === "Column" ||
          (["Flex", "Wrap"].includes(expr.name) &&
            key(v("direction")) === "vertical");
        const wrapping = expr.name === "Wrap";
        const mainSize =
          key(v("mainAxisSize")) || (expr.name === "Flex" ? "max" : "");
        const style: CSSProperties = {
          display: expr.name === "Grid" ? "grid" : "flex",
          flexDirection: vertical ? "column" : "row",
          gap: wrapping
            ? `${tokenSpace(v(vertical ? "spacing" : "runSpacing")) ?? 0}px ${tokenSpace(v(vertical ? "runSpacing" : "spacing")) ?? 0}px`
            : tokenSpace(v("gap")),
          rowGap: expr.name === "Grid" && a.rowGap ? tokenSpace(v("rowGap")) : undefined,
          padding: padding(v("padding")),
          alignItems:
            align[
              key(
                v(
                  wrapping
                    ? "crossAxisAlignment"
                    : a.crossAxisAlignment
                      ? "crossAxisAlignment"
                      : "align",
                ),
              )
            ] ??
            (wrapping
              ? "flex-start"
              : expr.name === "Flex"
                ? "center"
                : "stretch"),
          justifyContent:
            justify[
              key(
                v(
                  wrapping
                    ? "alignment"
                    : a.mainAxisAlignment
                      ? "mainAxisAlignment"
                      : "justify",
                ),
              )
            ],
          alignContent: wrapping
            ? (justify[key(v("runAlignment"))] ?? "flex-start")
            : undefined,
          flexWrap: wrapping || v("wrap") ? "wrap" : undefined,
          width:
            !vertical && mainSize === "min"
              ? "max-content"
              : !vertical && mainSize === "max"
                ? "100%"
                : undefined,
          height:
            vertical && mainSize === "max"
              ? "100%"
              : wrapping && vertical
                ? "100%"
                : undefined,
          minWidth: 0,
          minHeight: 0,
        };
        if (expr.name === "Grid" && a.maxItemWidth && !a.cols)
          return (
            <SourceMaxGrid max={bounded(v("maxItemWidth"), 180, 1200)} gap={tokenSpace(v("gap")) ?? 0} style={style}>
              {children(a.children)}
            </SourceMaxGrid>
          );
        if (expr.name === "Grid")
          style.gridTemplateColumns = a.cols
            ? `repeat(${Math.max(1, Math.floor(bounded(v("cols"), 2, 12)))}, minmax(0, 1fr))`
            : `repeat(auto-fit, minmax(min(100%, ${bounded(v("minItemWidth"), 180, 600)}px), 1fr))`;
        return (
          <div
            className={"source-" + expr.name.toLowerCase()}
            data-axis={vertical ? "vertical" : "horizontal"}
            style={style}
          >
            {children(a.children)}
          </div>
        );
      }
      case "Scaffold":
        return (
          <div
            className="source-scaffold"
            style={{
              height: viewportHeight,
              background: tokenColor(v("background")) ?? "var(--fixture-bg)",
            }}
          >
            {a.appBar && (
              <header className="source-scaffold-header">
                {child(a.appBar)}
              </header>
            )}
            <main className="source-scaffold-body">{child(a.body)}</main>
            {a.bottomNavigationBar && (
              <nav
                className="source-scaffold-bottom"
                aria-label="Bottom navigation"
              >
                {child(a.bottomNavigationBar)}
              </nav>
            )}
          </div>
        );
      case "ScrollView": {
        const horizontal = key(v("direction")) === "horizontal";
        if (a.onRefresh && !horizontal)
          return (
            <SourcePullScroll
              label={String(v("label") ?? "Scrollable page content")}
              style={{ height: "100%", width: "100%", minWidth: 0, minHeight: 0, overflowX: "hidden", overflowY: "auto", overscrollBehavior: "contain", padding: a.header ? undefined : padding(v("padding")) }}
              onRefresh={() => action(a.onRefresh!, scope)}
            >
              {a.header && child(a.header)}
              {a.header ? <div style={{ padding: padding(v("padding")) }}>{child(a.child)}</div> : child(a.child)}
            </SourcePullScroll>
          );
        return (
          <div
            className="source-scrollview"
            role="region"
            aria-label={String(
              v("label") ??
                (horizontal
                  ? "Horizontal page content"
                  : "Scrollable page content"),
            )}
            tabIndex={0}
            style={{
              height: "100%",
              width: "100%",
              minWidth: 0,
              minHeight: 0,
              overflowX: horizontal ? "auto" : "hidden",
              overflowY: horizontal ? "hidden" : "auto",
              overscrollBehavior: "contain",
              padding: a.header ? undefined : padding(v("padding")),
            }}
          >
            {a.header && !horizontal && child(a.header)}
            <div
              className="source-scrollview-content"
              style={{ minWidth: horizontal ? "max-content" : 0, padding: a.header ? padding(v("padding")) : undefined }}
            >
              {child(a.child)}
            </div>
          </div>
        );
      }
      case "Animate": {
        // Flutter's Curves, as CSS: the generated app moves the same way.
        const curves: Record<string, string> = {
          linear: "linear",
          ease: "ease",
          easeIn: "cubic-bezier(0.42, 0, 1, 1)",
          easeOut: "cubic-bezier(0, 0, 0.58, 1)",
          easeInOut: "cubic-bezier(0.42, 0, 0.58, 1)",
          easeOutBack: "cubic-bezier(0.175, 0.885, 0.32, 1.275)",
        };
        const effect = key(v("effect")) || "fade";
        const distance = bounded(v("distance"), 24, 400);
        const from: Record<string, [number, number, number]> = {
          fade: [0, 0, 1],
          slideUp: [0, distance, 1],
          slideDown: [0, -distance, 1],
          slideLeft: [distance, 0, 1],
          slideRight: [-distance, 0, 1],
          scale: [0, 0, 0.9],
          pop: [0, 0, 0.6],
        };
        const [dx, dy, scale] = from[effect] ?? from.fade;
        return (
          <div
            className="source-animate"
            data-effect={effect}
            style={
              {
                "--source-animate-x": dx + "px",
                "--source-animate-y": dy + "px",
                "--source-animate-scale": scale,
                animationDuration: bounded(v("duration"), 400, 10000) + "ms",
                animationDelay: bounded(v("delay"), 0, 10000) + "ms",
                animationTimingFunction: curves[key(v("curve"))] ?? curves.easeOut,
              } as CSSProperties
            }
          >
            {child(a.child)}
          </div>
        );
      }
      case "SizedBox":
        return (
          <div
            className={`source-sizedbox${a.width ? " fills-width" : ""}${a.height ? " fills-height" : ""}`}
            style={{
              width: a.width ? bounded(v("width"), 0, 4000) : undefined,
              height: a.height ? bounded(v("height"), 0, 4000) : undefined,
              minWidth: 0,
              minHeight: 0,
            }}
          >
            {child(a.child)}
          </div>
        );
      case "Stack": {
        const items = a.children?.type === "list" ? a.children.items : [];
        const anchor = key(v("alignment")) || "topLeft",
          fit = key(v("fit")) || "loose";
        const positioned = (node: Expr) =>
          node.type === "call" &&
          node.name === "Positioned" &&
          ["top", "right", "bottom", "left", "width", "height"].some(
            (name) => node.args[name] && value(node.args[name], scope) != null,
          );
        const allPositioned = items.length > 0 && items.every(positioned);
        const horizontal =
          anchor.includes("Left") || anchor === "left"
            ? "start"
            : anchor.includes("Right") || anchor === "right"
              ? "end"
              : "center";
        const vertical = anchor.startsWith("top")
          ? "start"
          : anchor.startsWith("bottom")
            ? "end"
            : "center";
        return (
          <div
            className="source-stack"
            data-fit={fit}
            style={{
              position: "relative",
              display: "grid",
              isolation: "isolate",
              width: a.width
                ? bounded(v("width"), 0, 4000)
                : fit === "expand" || allPositioned
                  ? "100%"
                  : undefined,
              height: a.height
                ? bounded(v("height"), 0, 4000)
                : fit === "expand" || allPositioned
                  ? "100%"
                  : undefined,
              minWidth: 0,
              minHeight: 0,
              overflow: v("clip") === false ? "visible" : "hidden",
            }}
          >
            {items.map((node, index) =>
              positioned(node) ? (
                <Fragment key={index}>
                  {render(node, scope, definition, depth + 1, anchor)}
                </Fragment>
              ) : (
                <div
                  key={index}
                  className="source-stack-child"
                  style={{
                    gridArea: "1 / 1",
                    display: "grid",
                    minWidth: 0,
                    minHeight: 0,
                    alignItems: fit === "expand" ? "stretch" : vertical,
                    justifyItems: fit === "expand" ? "stretch" : horizontal,
                  }}
                >
                  {render(node, scope, definition, depth + 1, anchor)}
                </div>
              ),
            )}
          </div>
        );
      }
      case "Positioned": {
        const names = ["top", "right", "bottom", "left", "width", "height"];
        const values = Object.fromEntries(names.map((name) => [name, v(name)]));
        if (names.every((name) => values[name] == null)) return child(a.child);
        const style: CSSProperties = {
          position: "absolute",
          minWidth: 0,
          minHeight: 0,
        };
        for (const name of names) {
          const number = values[name];
          if (typeof number === "number" && Number.isFinite(number))
            Object.assign(style, {
              [name]: Math.max(
                name === "width" || name === "height" ? 0 : -4000,
                Math.min(4000, number),
              ),
            });
        }
        if (values.left == null && values.right == null) {
          if (stackAnchor.includes("Right") || stackAnchor === "right")
            style.right = 0;
          else if (stackAnchor.includes("Left") || stackAnchor === "left")
            style.left = 0;
          else {
            style.left = "50%";
            style.transform = "translateX(-50%)";
          }
        }
        if (values.top == null && values.bottom == null) {
          if (stackAnchor.startsWith("bottom")) style.bottom = 0;
          else if (stackAnchor.startsWith("top")) style.top = 0;
          else {
            style.top = "50%";
            style.transform = (style.transform ?? "") + " translateY(-50%)";
          }
        }
        return (
          <div className="source-positioned" style={style}>
            {child(a.child)}
          </div>
        );
      }
      case "Box": {
        // hover:, pressed:, focused: drawn again as its state changes.
        if (hasStateStyles(expr))
          return <SourceStates render={(states) => render(withStateStyles(expr), { ...scope, [STATES_NAME]: states }, definition, depth)} />;
        const border = v("border") as Scope | null;
        const gradient = v("gradient") as Scope | null;
        const placed = a.alignment ? anchors[key(v("alignment"))] : undefined;
        // Like Flutter's Container, a set size with no alignment is its
        // child's size: a Button directly inside fills it.
        const fills = placed ? "" : `${a.width || a.widthFactor ? " fills-width" : ""}${a.height || a.heightFactor ? " fills-height" : ""}`;
        // quarterTurns: an odd number lays it out on its side (writing-mode), so its width and height swap.
        const turns = a.quarterTurns ? ((Math.trunc(Number(v("quarterTurns")) || 0) % 4) + 4) % 4 : 0;
        const transform = [
          (a.translateX || a.translateY) && `translate(${Number(v("translateX")) || 0}px, ${Number(v("translateY")) || 0}px)`,
          turns >= 2 && "rotate(180deg)",
          a.rotate && `rotate(${Number(v("rotate")) || 0}deg)`,
          a.scale && `scale(${Number(v("scale")) || 1})`,
        ]
          .filter(Boolean)
          .join(" ");
        // Corners(...): each corner its own Radius, else the side's.
        const corners = v("radius");
        const cornerRadius =
          corners && typeof corners === "object"
            ? (
                [
                  ["topLeft", "top", "left"],
                  ["topRight", "top", "right"],
                  ["bottomRight", "bottom", "right"],
                  ["bottomLeft", "bottom", "left"],
                ] as const
              )
                .map((names) => {
                  const value = names.map((name) => (corners as Scope)[name]).find((value) => value != null);
                  return (typeof value === "number" ? bounded(value, 0, 999) : (radii[key(value)] ?? 0)) + "px";
                })
                .join(" ")
            : undefined;
        const share = (name: string) =>
          a[name] ? `${bounded(v(name), 0, 1) * 100}%` : undefined;
        const blur = a.blur ? `blur(${bounded(v("blur"), 0, 100)}px)` : undefined;
        const line = border && `${Math.max(0, bounded(border.width, 1, 16))}px solid ${tokenColor(border.color) ?? "var(--fixture-border)"}`;
        // Border(top: true, ...): only the sides it names true.
        const sided = border && ["top", "right", "bottom", "left"].some((side) => border[side] != null);
        const style: CSSProperties = {
          padding: padding(v("padding")),
          margin: a.margin ? padding(v("margin")) : undefined,
          background: tokenColor(v("background")),
          backgroundImage: gradient ? gradientCss(gradient) : undefined,
          ...(placed && { display: "flex", justifyContent: placed[0], alignItems: placed[1] }),
          transform: transform || undefined,
          opacity: a.opacity ? Math.max(0, Math.min(1, Number(v("opacity")))) : undefined,
          transition: a.transition ? `all ${Math.max(0, Number(v("transition")) || 0)}ms ease-out` : undefined,
          borderRadius: key(v("shape")) === "circle" ? "50%" : (cornerRadius ?? radii[key(v("radius"))]),
          ...(line && !sided ? { border: line } : {}),
          ...(line && sided
            ? {
              borderTop: border.top ? line : "none",
              borderRight: border.right ? line : "none",
              borderBottom: border.bottom ? line : "none",
              borderLeft: border.left ? line : "none",
            }
            : {}),
          width: a.width ? bounded(v("width")) : share("widthFactor"),
          height: a.height ? bounded(v("height")) : share("heightFactor"),
          ...(a.widthFactor && !a.margin ? { marginInline: "auto", alignSelf: "center" } : {}),
          backdropFilter: blur,
          WebkitBackdropFilter: blur,
          minHeight: a.minHeight ? bounded(v("minHeight")) : undefined,
          maxWidth: a.maxWidth ? bounded(v("maxWidth")) : undefined,
          maxHeight: a.maxHeight ? bounded(v("maxHeight")) : undefined,
          aspectRatio: a.aspectRatio
            ? bounded(v("aspectRatio"), 1, 100)
            : undefined,
          overflow: v("clip") ? "hidden" : undefined,
          pointerEvents: v("ignoreTaps") ? "none" : undefined,
          writingMode: turns % 2 ? "vertical-rl" : undefined,
          minWidth: a.minWidth ? bounded(v("minWidth")) : 0,
          boxShadow: a.shadow ? boxShadow(v("shadow")) : undefined,
        };
        return a.onTap ? (
          <button
            type="button"
            className={`source-box source-clickable${fills}`}
            aria-label={String(v("ariaLabel"))}
            style={style}
            // Only the innermost tap runs, as in the app (a button on a tappable card).
            onClick={(event) => {
              event.stopPropagation();
              action(a.onTap, scope);
            }}
          >
            {child(a.child)}
          </button>
        ) : (
          <div
            className={`source-box${fills}`}
            id={a.id ? "preview-" + String(v("id")) : undefined}
            style={style}
          >
            {child(a.child)}
          </div>
        );
      }
      case "Switcher":
        return (
          <SourceSwitcher value={String(v("value") ?? "")} duration={a.duration ? Math.max(0, bounded(v("duration"), 300, 5000)) : 300} effect={key(v("effect")) || "fade"}>
            {child(a.child)}
          </SourceSwitcher>
        );
      case "FittedBox":
        return (
          <SourceFittedBox fit={key(v("fit")) || "contain"} alignment={key(v("alignment")) || "center"}>
            {child(a.child)}
          </SourceFittedBox>
        );
      case "CollapsingBar":
        return (
          <SourceCollapsingBar
            height={Math.max(0, Number(v("height")) || 0)}
            collapsedHeight={a.collapsedHeight ? Math.max(0, Number(v("collapsedHeight")) || 0) : 56}
            pinned={!a.pinned || !!v("pinned")}
            floating={!!v("floating")}
            color={a.color ? tokenColor(v("color")) : undefined}
            title={a.title ? child(a.title) : undefined}
            background={a.background ? child(a.background) : undefined}
            leading={a.leading ? child(a.leading) : undefined}
            barTitle={a.barTitle ? child(a.barTitle) : undefined}
            actions={a.actions ? children(a.actions) : []}
          />
        );
      case "Dismissible":
        return (
          <SourceDismissible
            direction={key(v("direction")) || "horizontal"}
            background={a.background ? child(a.background) : undefined}
            endBackground={a.endBackground ? child(a.endBackground) : undefined}
            onDismiss={() => a.onDismiss && action(a.onDismiss, scope)}
          >
            {child(a.child)}
          </SourceDismissible>
        );
      case "Expanded":
      case "Flexible":
        return (
          <div
            className={
              expr.name === "Expanded" || key(v("fit")) === "tight"
                ? "source-expanded"
                : "source-flexible"
            }
            style={{
              flex:
                expr.name === "Expanded" || key(v("fit")) === "tight"
                  ? `${Math.max(1, bounded(v("flex"), 1, 100))} 1 0px`
                  : `0 ${Math.max(1, bounded(v("flex"), 1, 100))} auto`,
              minWidth: 0,
              minHeight: 0,
            }}
          >
            {child(a.child)}
          </div>
        );
      case "Spacer":
        return (
          <div
            aria-hidden="true"
            style={{
              flex:
                a.flex || !a.size
                  ? `${Math.max(1, bounded(v("flex"), 1, 100))} 1 0px`
                  : undefined,
              width: tokenSpace(v("size")),
              height: tokenSpace(v("size")),
              flexShrink: 0,
            }}
          />
        );
      case "Divider":
        return (
          <hr
            style={{
              border: 0,
              borderTop: `${Math.max(1, bounded(v("thickness"), 1, 4))}px solid ${tokenColor(v("color")) ?? "var(--fixture-border)"}`,
              margin: 0,
            }}
          />
        );
      case "Layers":
        return (
          <div className="source-layers" style={{ position: "relative" }}>
            {child(a.child)}
            {children(a.layers)}
          </div>
        );
      case "Layer": {
        const anchor = key(v("anchor")),
          style: CSSProperties = {
            position: "absolute",
            padding: tokenSpace(v("inset")),
          };
        if (anchor.includes("Left") || anchor === "left") style.left = 0;
        if (anchor.includes("Right") || anchor === "right") style.right = 0;
        if (anchor.startsWith("top")) style.top = 0;
        if (anchor.startsWith("bottom")) style.bottom = 0;
        if (["top", "bottom", "center"].includes(anchor)) {
          style.left = "50%";
          style.transform = "translateX(-50%)";
        }
        if (["left", "right", "center"].includes(anchor)) {
          style.top = "50%";
          style.transform = (style.transform ?? "") + " translateY(-50%)";
        }
        return <div style={style}>{child(a.child)}</div>;
      }
      case "Text": {
        const text = v("child");
        // spans: runs of their own inline; written out, each keeps its onTap.
        const runs: { args: Scope; onTap?: Expr }[] =
          a.spans?.type === "list"
            ? a.spans.items
                .filter((item): item is CallExpr => item.type === "call" && item.name === "Span")
                .map((item) => ({
                  args: Object.fromEntries(Object.entries(item.args).filter(([name]) => name !== "onTap").map(([name, given]) => [name, value(given, scope)])),
                  onTap: item.args.onTap,
                }))
            : a.spans
              ? ((Array.isArray(v("spans")) ? v("spans") : []) as unknown[])
                  .filter((item): item is Scope => !!item && typeof item === "object")
                  .map((args) => ({ args }))
              : [];
        if ((text == null || text === "") && !runs.length) return null;
        const decoration = a.decoration
          ? ({ none: "none", underline: "underline", overline: "overline", lineThrough: "line-through" } as Record<string, string>)[
              key(v("decoration"))
            ]
          : v("strike")
            ? "line-through"
            : undefined;
        const noWrap = a.softWrap && !v("softWrap");
        const overflow = key(v("overflow"));
        const style: CSSProperties = {
          fontSize: sizes[key(v("size"))] ?? sizes.md,
          fontWeight: weights[key(v("weight"))] ?? 400,
          fontStyle: key(v("fontStyle")) === "italic" ? "italic" : undefined,
          color: tokenColor(v("color")),
          backgroundColor: tokenColor(v("background")),
          textAlign: (
            { start: "left", center: "center", end: "right", left: "left", right: "right", justify: "justify" } as Record<
              string,
              CSSProperties["textAlign"]
            >
          )[key(v("align"))],
          textDecorationLine: decoration,
          textDecorationColor: tokenColor(v("decorationColor")),
          textDecorationStyle: a.decorationStyle ? (key(v("decorationStyle")) as CSSProperties["textDecorationStyle"]) : undefined,
          textDecorationThickness: a.decorationThickness ? bounded(v("decorationThickness"), 1, 20) : undefined,
          letterSpacing: a.letterSpacing ? Number(v("letterSpacing")) || 0 : undefined,
          wordSpacing: a.wordSpacing ? Number(v("wordSpacing")) || 0 : undefined,
          fontFamily: a.fontFamily ? `${String(v("fontFamily"))}, var(--font-sans)` : undefined,
          textShadow: a.shadow ? textShadow(v("shadow")) : undefined,
          direction: a.textDirection ? (key(v("textDirection")) as CSSProperties["direction"]) : undefined,
          whiteSpace: noWrap ? "pre" : "pre-wrap",
          overflowWrap: "anywhere",
          overflow: overflow && overflow !== "visible" ? "hidden" : undefined,
          textOverflow: overflow === "ellipsis" ? "ellipsis" : overflow === "clip" ? "clip" : undefined,
          maskImage: overflow === "fade" && noWrap ? "linear-gradient(to right, black 80%, transparent)" : undefined,
          margin: 0,
          lineHeight: a.lineHeight ? Math.max(0.5, Number(v("lineHeight")) || 1.5) : 1.5,
        };
        if (a.maxLines) {
          style.display = "-webkit-box";
          style.WebkitLineClamp = Math.max(1, bounded(v("maxLines"), 2, 6));
          style.WebkitBoxOrient = "vertical";
          style.overflow = "hidden";
        }
        const content = String(text);
        const label = a.semanticsLabel ? String(v("semanticsLabel")) : undefined;
        if (key(v("role")) === "heading") {
          const level = Math.max(1, bounded(v("level"), 2, 6));
          if (level === 1) return <h1 style={style}>{content}</h1>;
          if (level === 2) return <h2 style={style}>{content}</h2>;
          if (level === 3) return <h3 style={style}>{content}</h3>;
          if (level === 4) return <h4 style={style}>{content}</h4>;
          if (level === 5) return <h5 style={style}>{content}</h5>;
          return <h6 style={style}>{content}</h6>;
        }
        return (
          <p style={style} aria-label={label}>
            {content}
          </p>
        );
      }
      case "Image": {
        const src = v("src");
        const remote = live?.mode === "live" ? imageUrl(src) : undefined;
        if (remote)
          return (
            <img
              className="source-live-image"
              src={remote}
              alt={String(v("alt") ?? "")}
              referrerPolicy="no-referrer"
              style={{
                width: a.width ? bounded(v("width")) : "100%",
                height: a.height ? bounded(v("height")) : undefined,
                aspectRatio: bounded(v("aspectRatio"), 4 / 3, 100),
                objectFit: ({ contain: "contain", fill: "fill", scaleDown: "scale-down" } as Record<string, CSSProperties["objectFit"]>)[key(v("fit"))] ?? "cover",
                borderRadius: radii[key(v("radius"))],
              }}
            />
          );
        if (!src && key(v("fallback")) === "none") return null;
        return (
          <div
            className={"source-image" + (!src ? " is-missing" : "")}
            role={v("decorative") ? "presentation" : "img"}
            aria-label={
              v("decorative") ? undefined : String(v("alt") ?? "Example image")
            }
            style={{
              width: a.width ? bounded(v("width")) : "100%",
              height: a.height ? bounded(v("height")) : undefined,
              aspectRatio: bounded(v("aspectRatio"), 4 / 3, 100),
              borderRadius: radii[key(v("radius"))],
              maxWidth: "100%",
              minWidth: 0,
            }}
          >
            <MdLocalDining />
            <span>
              {src
                ? ""
                : key(v("fallback")) === "initials"
                  ? String(v("alt") ?? "").slice(0, 2)
                  : "Image unavailable"}
            </span>
          </div>
        );
      }
      case "Icon": {
        return (
          <StudioIcon
            // The website's own icon (web), as the preview is the website's, else the one for every platform.
            token={String(v(a.web ? "web" : "name"))}
            library={config?.iconLibrary}
            aria-hidden="true"
            style={{
              fontSize: iconSizes[key(v("size"))] ?? iconSizes.md,
              color: tokenColor(v("color")),
              flexShrink: 0,
            }}
          />
        );
      }
      case "Video": {
        const autoplay = !!v("autoplay");
        return (
          <video
            className="source-video"
            src={String(v("src") ?? "")}
            poster={a.poster ? String(v("poster")) : undefined}
            controls={v("controls") !== false}
            autoPlay={autoplay}
            muted={autoplay || !!v("muted")}
            loop={!!v("loop")}
            playsInline
            aria-label={a.label ? String(v("label")) : undefined}
          />
        );
      }
      case "Audio":
        return (
          <figure className="source-audio">
            {a.title && <figcaption>{String(v("title"))}</figcaption>}
            <audio controls src={String(v("src") ?? "")} />
          </figure>
        );
      case "Svg":
        return (
          <img
            className="source-svg"
            src={String(v("src") ?? "")}
            alt={a.label ? String(v("label")) : ""}
            width={typeof v("width") === "number" ? Number(v("width")) : undefined}
            height={typeof v("height") === "number" ? Number(v("height")) : undefined}
          />
        );
      case "Markdown": {
        const spans = (list: MarkdownSpan[]) =>
          list.map((span, index) => {
            if (span.href)
              return (
                <a
                  key={index}
                  href="#"
                  onClick={(event) => {
                    event.preventDefault();
                    const target = { type: "literal" as const, value: span.href!, from: expr.from, to: expr.to };
                    action(
                      /^[a-z][a-z0-9+.-]*:/i.test(span.href!)
                        ? { type: "call", name: "OpenUrl", args: { url: target }, positional: [], from: expr.from, to: expr.to }
                        : { type: "call", name: "Navigate", args: { to: target }, positional: [], from: expr.from, to: expr.to },
                      scope as RuntimeScope,
                    );
                  }}
                >
                  {span.text}
                </a>
              );
            let node: ReactNode = span.text;
            if (span.code) node = <code>{node}</code>;
            if (span.italic) node = <em>{node}</em>;
            if (span.bold) node = <strong>{node}</strong>;
            return <Fragment key={index}>{node}</Fragment>;
          });
        return (
          <div className="source-markdown" style={{ color: tokenColor(v("color")) ?? undefined }}>
            {markdownBlocks(String(v("text") ?? "")).map((block, index) => {
              if (block.kind === "ul" || block.kind === "ol") {
                const List = block.kind;
                return (
                  <List key={index}>
                    {block.items.map((item, at) => (
                      <li key={at}>{spans(item)}</li>
                    ))}
                  </List>
                );
              }
              const Tag = block.kind;
              return <Tag key={index}>{spans("spans" in block ? block.spans : [])}</Tag>;
            })}
          </div>
        );
      }
      case "Chart": {
        const values = Array.isArray(v("values")) ? (v("values") as unknown[]).map((value) => (typeof value === "number" && Number.isFinite(value) ? value : 0)) : [];
        const labels = Array.isArray(v("labels")) ? (v("labels") as unknown[]).map((label) => String(label ?? "")) : [];
        const height = typeof v("height") === "number" ? Number(v("height")) : 180;
        const most = Math.max(0, ...values) || 1;
        const width = 100 * Math.max(1, values.length);
        const y = (value: number) => height - (Math.max(0, Math.min(most, value)) / most) * (height - 8);
        const color = tokenColor(v("color")) ?? colors.primary;
        return (
          <figure className="source-chart" role="img" aria-label={a.label ? String(v("label")) : "Chart"}>
            <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" style={{ height }} aria-hidden="true">
              <line x1={0} y1={height} x2={width} y2={height} stroke="var(--fixture-border)" vectorEffect="non-scaling-stroke" />
              {key(v("type")) === "line" ? (
                <polyline fill="none" stroke={color} strokeWidth={2.5} vectorEffect="non-scaling-stroke" points={values.map((value, index) => `${index * 100 + 50},${y(value)}`).join(" ")} />
              ) : (
                values.map((value, index) => <rect key={index} x={index * 100 + 20} y={y(value)} width={60} height={height - y(value)} fill={color} />)
              )}
            </svg>
            {labels.length > 0 && (
              <figcaption className="source-chart-labels">
                {values.map((_, index) => (
                  <span key={index}>{labels[index] ?? ""}</span>
                ))}
              </figcaption>
            )}
          </figure>
        );
      }
      case "Redirect":
        // While when is true: the Navigate it stands for, once.
        return v("when") === undefined || v("when") ? (
          <SourceOnce run={() => action({ type: "call", name: "Navigate", args: { to: expr.args.to }, positional: [], from: expr.from, to: expr.to }, scope as RuntimeScope)} />
        ) : null;
      case "Custom":
        // The project's own code draws it, on the website and in the apps.
        return (
          <div className="source-custom" role="img" aria-label={"Custom " + String(v("name") ?? "")}>
            {String(v("name") ?? "")}: drawn by the project's own code (custom/{String(v("name") ?? "")}.tsx and .dart)
          </div>
        );
      case "Outlet": {
        const outlet = (scope as Scope)["#outlet"];
        return typeof outlet === "function" ? (outlet as () => ReactNode)() : null;
      }
      case "Dialog":
        // The preview shows it in place while it's open (no layer over the canvas).
        return v("open") ? (
          <div className="source-dialog" role="dialog" aria-label={a.title ? String(v("title")) : undefined}>
            <div className="source-dialog-head">
              <strong>{a.title ? String(v("title")) : ""}</strong>
              {v("dismissible") !== false && (
                <button type="button" aria-label="Close" onClick={() => action(expr.args.onClose, scope as RuntimeScope)}>
                  ×
                </button>
              )}
            </div>
            {child(expr.args.child)}
          </div>
        ) : null;
      case "Menu":
        return (
          <details className="source-menu">
            {v("icon") != null ? (
              <summary aria-label={String(v("label") ?? "")} title={String(v("label") ?? "")}>
                <StudioIcon token={String(v("icon"))} library={config?.iconLibrary} aria-hidden="true" />
              </summary>
            ) : (
              <summary>{String(v("label") ?? "")}</summary>
            )}
            <div className="source-menu-list" role="menu">
              {children(a.items)}
            </div>
          </details>
        );
      case "MenuItem":
        return (
          <button
            type="button"
            role="menuitem"
            disabled={!!v("disabled")}
            onClick={(event) => {
              (event.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
              action(expr.args.onTap, scope as RuntimeScope);
            }}
          >
            {String(v("label") ?? "")}
          </button>
        );
      case "Accordion":
        return (
          <details className="source-accordion" open={!!v("open") || undefined}>
            <summary>
              {v("icon") != null && <StudioIcon token={String(v("icon"))} library={config?.iconLibrary} aria-hidden="true" />}
              <span className="source-accordion-title">
                {String(v("title") ?? "")}
                {a.subtitle && <small className="source-accordion-subtitle">{String(v("subtitle") ?? "")}</small>}
              </span>
            </summary>
            <div>{child(expr.args.child)}</div>
          </details>
        );
      case "Table": {
        const heads = Array.isArray(v("headers")) ? (v("headers") as unknown[]).map((head) => String(head ?? "")) : [];
        const rows = Array.isArray(v("rows")) ? (v("rows") as unknown[]).map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? "")) : [String(row ?? "")])) : [];
        return (
          <div className="source-table-scroll">
            <table className={"source-table" + (v("striped") ? " is-striped" : "")}>
              {heads.length > 0 && (
                <thead>
                  <tr>
                    {heads.map((head, index) => (
                      <th key={index}>{head}</th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {rows.map((row, index) => (
                  <tr key={index}>
                    {row.map((cell, at) => (
                      <td key={at}>{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case "Progress": {
        const amount = v("value");
        const known = typeof amount === "number";
        return (
          <div
            className={"source-progress" + (known ? "" : " is-unknown")}
            role="progressbar"
            aria-label={a.label ? String(v("label")) : undefined}
            aria-valuenow={known ? Math.round(Math.max(0, Math.min(1, amount)) * 100) : undefined}
            style={{ "--source-tone": tokenColor(v("color")) ?? colors.primary } as CSSProperties}
          >
            <span style={{ width: known ? Math.max(0, Math.min(1, amount)) * 100 + "%" : undefined }} />
          </div>
        );
      }
      case "Spinner": {
        const size = typeof v("size") === "number" ? Number(v("size")) : 24;
        return (
          <span
            className="source-spinner"
            role="status"
            aria-label={a.label ? String(v("label")) : "Loading"}
            style={{ width: size, height: size, borderWidth: Math.max(1.5, Math.min(4, size / 10)), color: tokenColor(v("color")) ?? colors.primary }}
          />
        );
      }
      case "Skeleton":
        return (
          <span
            className="source-skeleton"
            aria-hidden="true"
            style={{
              width: typeof v("width") === "number" ? Number(v("width")) : "100%",
              height: typeof v("height") === "number" ? Number(v("height")) : 16,
              borderRadius: typeof v("radius") === "number" ? Number(v("radius")) : 6,
            }}
          />
        );
      case "Avatar": {
        const size = typeof v("size") === "number" ? Number(v("size")) : 40;
        const name = String(v("name") ?? "");
        const src = String(v("src") ?? "");
        const initials = name.trim().split(/ +/).filter(Boolean).slice(0, 2).map((word) => word[0].toUpperCase()).join("");
        return (
          <span className="source-avatar" role="img" aria-label={name || undefined} style={{ width: size, height: size, fontSize: size * 0.4 }}>
            {src ? <img src={src} alt="" /> : initials}
          </span>
        );
      }
      case "Link":
        return (
          <a
            className="source-link"
            href="#"
            style={{ color: tokenColor(v("color")) ?? undefined }}
            onClick={(event) => {
              event.preventDefault();
              const target = v("to");
              if (typeof target === "string" && /^[a-z][a-z0-9+.-]*:/i.test(target))
                action({ type: "call", name: "OpenUrl", args: { url: expr.args.to }, positional: [], from: expr.from, to: expr.to }, scope as RuntimeScope);
              else action({ type: "call", name: "Navigate", args: { to: expr.args.to }, positional: [], from: expr.from, to: expr.to }, scope as RuntimeScope);
            }}
          >
            {String(v("label") ?? "")}
          </a>
        );
      case "Tooltip":
        return (
          <span className="source-tooltip">
            {child(expr.args.child)}
            <span role="tooltip" className="source-tooltip-text">
              {String(v("message") ?? "")}
            </span>
          </span>
        );
      case "Badge":
        return (
          <span className={"source-badge source-tone-" + key(v("tone"))}>
            {String(v("label") ?? "")}
          </span>
        );
      case "Button":
      case "TriggerButton": {
        const icon = v("icon");
        return (
          <button
            type="button"
            className={
              "source-button source-button-" + (key(v("style")) || "primary")
            }
            disabled={Boolean(v("disabled"))}
            aria-label={a.ariaLabel ? String(v("ariaLabel")) : undefined}
            style={{
              width: v("fullWidth") ? "100%" : undefined,
              fontSize:
                key(v("size")) === "sm"
                  ? (config?.fontSizes.sm ?? 12)
                  : (config?.fontSizes.md ?? 14),
            }}
            onClick={(event) => {
              if (expr.name === "TriggerButton") return;
              // Only the innermost tap runs, as in the app.
              event.stopPropagation();
              action(a.onTap, scope);
            }}
          >
            {icon != null && (
              <StudioIcon
                token={String(icon)}
                library={config?.iconLibrary}
                aria-hidden="true"
              />
            )}
            {String(v("label") ?? "")}
          </button>
        );
      }
      case "Drawer": {
        // Shown on a condition (open): drawn while it holds, onClose run when
        // the person closes it, which is how the page sets it back.
        if (a.open) {
          if (!value(a.open, scope) || !drawerHost) return null;
          return (
            <PreviewDrawer
              host={drawerHost}
              side={drawerSide(value(a.side, scope))}
              width={bounded(v("width"), 300, 480) || 300}
              theme={theme}
              style={configVariables(config, theme)}
              onClose={() => action(a.onClose, scope)}
            >
              {render(a.child, scope)}
            </PreviewDrawer>
          );
        }
        const trigger = a.trigger;
        if (trigger?.type !== "call") return null;
        const triggerValue = (name: string) => value(trigger.args[name], scope);
        return (
          <button
            type="button"
            className="source-button source-button-ghost"
            aria-label={String(
              triggerValue("ariaLabel") ?? triggerValue("label") ?? "Open menu",
            )}
            onClick={() => setDrawer({ node: expr, scope })}
          >
            <StudioIcon
              token={String(triggerValue("icon") ?? "Icons.menu")}
              library={config?.iconLibrary}
              aria-hidden="true"
            />
            {String(triggerValue("label") ?? "")}
          </button>
        );
      }
      // The Library (LibraryWidgets.tsx): drawn as the website draws them.
      case "Lottie":
        return (
          <PreviewLottie
            src={v("src")}
            loop={a.loop ? Boolean(v("loop")) : true}
            autoplay={a.autoplay ? Boolean(v("autoplay")) : true}
            fit={key(v("fit"))}
            width={v("width")}
            height={v("height")}
            alt={v("alt")}
          />
        );
      case "GoogleMap": {
        const markers = (a.markers?.type === "list" ? a.markers.items : [])
          .filter((item): item is CallExpr => item.type === "call" && item.name === "MapMarker")
          .map((marker) => ({
            latitude: Number(value(marker.args.latitude, scope)) || 0,
            longitude: Number(value(marker.args.longitude, scope)) || 0,
            id: String(value(marker.args.id, scope) ?? ""),
            title: String(value(marker.args.title, scope) ?? ""),
          }));
        return (
          <PreviewGoogleMap
            apiKey={config?.googleMapsKey}
            latitude={Number(v("latitude")) || 0}
            longitude={Number(v("longitude")) || 0}
            zoom={a.zoom ? Number(v("zoom")) : undefined}
            mapType={a.mapType ? key(v("mapType")) : undefined}
            height={v("height")}
            interactive={a.interactive ? Boolean(v("interactive")) : true}
            markers={markers}
            onMarkerTap={a.onMarkerTap ? (event) => action(a.onMarkerTap, { ...scope, event }) : undefined}
          />
        );
      }
      case "PageView":
        return (
          <SourcePageView
            pages={children(a.children)}
            showDots={!!v("showDots")}
            vertical={key(v("direction")) === "vertical"}
            onPage={(page) => a.onPage && action(a.onPage, { ...scope, event: { value: page } })}
          />
        );
      case "Carousel":
        return (
          <PagedCarousel
            children={children(a.children)}
            gap={tokenSpace(v("gap"))}
            width={bounded(v("itemWidth"), 220, 600)}
            showDots={!!v("showDots")}
            showArrows={!!v("showArrows")}
          />
        );
      case "Tabs": {
        const tabs =
          a.tabs?.type === "list"
            ? a.tabs.items
                .filter((tab): tab is CallExpr => tab.type === "call")
                .map((tab) => ({
                  label: String(value(tab.args.label, scope) ?? ""),
                  child: child(tab.args.child),
                }))
            : [];
        return <SourceTabs tabs={tabs} initial={bounded(v("initial"), 0, Math.max(0, tabs.length - 1))} tabStyle={key(v("tabStyle")) || "underline"} />;
      }
      default:
        throw new Error("Local preview cannot render " + expr.name + ".");
    }
  }
  const content = render(selectedVariant?.args.build);
  return (
    <div
      ref={previewRoot}
      className={`fixture-content fixture-theme-${theme} source-content`}
      style={configVariables(config, theme)}
    >
      {imported.notes.length > 0 && (
        <div className="studio-live-banner" role="status">
          {imported.notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}
      {content}
      {/* The message an action shows, as the app shows it (Config's notice). */}
      {notice && (
        <div
          className={"source-notice" + (config?.notice?.position === "top" ? " is-top" : "")}
          data-studio-notice
          role="status"
          style={{
            background: config?.notice?.background ? tokenColor(config.notice.background) : undefined,
            color: config?.notice?.color ? tokenColor(config.notice.color) : undefined,
          }}
        >
          {notice}
        </div>
      )}
      {(basket > 0 || route) && (
        <div className="source-preview-status" role="status">
          {route && <span>Example route: {route}</span>}
          {basket > 0 && (
            <span>
              {basket} {basket === 1 ? "item" : "items"} in the example basket
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setBasket(0);
              setNotice("");
              setRoute("");
            }}
          >
            Clear
          </button>
        </div>
      )}
      {/* The app's own drawer, inside the device: not a Studio dialog over the page. */}
      {drawer && drawerHost && (
        <PreviewDrawer
          host={drawerHost}
          side={drawerSide(value(drawer.node.args.side, drawer.scope))}
          width={bounded(value(drawer.node.args.width, drawer.scope), 300, 480) || 300}
          theme={theme}
          style={configVariables(config, theme)}
          onClose={closeDrawer}
        >
          {render(drawer.node.args.child, drawer.scope)}
        </PreviewDrawer>
      )}
      {productDialog && (
        <StudioDialog
          title={
            productDialog.selection
              ? "Choose example options"
              : "Example product"
          }
          description={productDialog.name}
          onClose={() => setProductDialog(undefined)}
        >
          {productDialog.selection && (
            <fieldset className="studio-fixture-options">
              <legend>Portion</legend>
              {["regular", "large"].map((size) => (
                <label key={size}>
                  <input
                    type="radio"
                    name="source-portion"
                    checked={portion === size}
                    onChange={() => setPortion(size)}
                  />
                  {size === "regular" ? "Regular" : "Large"}
                </label>
              ))}
            </fieldset>
          )}
          <div className="studio-dialog-actions">
            <Button
              variant="secondary"
              onClick={() => setProductDialog(undefined)}
            >
              Close
            </Button>
            <Button
              onClick={() => {
                setBasket((count) => count + productDialog.quantity);
                setProductDialog(undefined);
                setNotice("Added to the example basket.");
              }}
            >
              Add example item
            </Button>
          </div>
        </StudioDialog>
      )}
    </div>
  );
}

/** A Box with hover:, pressed: or focused: styles, drawn again as they change. */
function SourceStates({ render }: { render: (states: { hovered: boolean; pressed: boolean; focused: boolean }) => ReactNode }) {
  const [states, setStates] = useState({ hovered: false, pressed: false, focused: false });
  const set = (change: Partial<typeof states>) => setStates((current) => ({ ...current, ...change }));
  return (
    <div
      style={{ display: "contents" }}
      onPointerEnter={() => set({ hovered: true })}
      onPointerLeave={() => set({ hovered: false, pressed: false })}
      onPointerDown={() => set({ pressed: true })}
      onPointerUp={() => set({ pressed: false })}
      onPointerCancel={() => set({ pressed: false })}
      onFocus={() => set({ focused: true })}
      onBlur={() => set({ focused: false })}
    >
      {render(states)}
    </div>
  );
}

/** Runs once, when it's first drawn (a Redirect's navigation). */
function SourceOnce({ run }: { run: () => void }) {
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    run();
  });
  return null;
}

/** The page's route params (not a Navigate's ?search ones), as the runtimes give them. */
function ownParams(params: Record<string, string | undefined> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(params ?? {})) if (!key.startsWith("?") && value !== undefined) out[key] = value;
  return out;
}
