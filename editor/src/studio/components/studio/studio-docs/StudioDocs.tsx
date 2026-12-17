// Synced from Duet Studio (studio/src/components/studio/studio-docs/StudioDocs.tsx). Edit it there, then npm run sync.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { MdMenuBook, MdSearch } from "react-icons/md";
import { docsSearchText } from "../../../lib/studio/docsMarkdown";
import { DocsGuide, useGuides, type GuideLink } from "./DocsGuide";
import { constructors, functions, tokenFamilies } from "../../../lib/studio/registry";
import { sdkResponseReferences, bindingFields } from "../../../lib/studio/dataBindings";
import { CLIENT_RESOURCES } from "../../../lib/studio/pageData";
import { sdkBindingVersion, sdkResponseMethods } from "../../../lib/studio/sdkBindingSchema";
import { Example } from "./Example";

export function StudioDocs({
  initialSearch = "",
  embedded = false,
  publicDocs = false,
  initialGroup = "All references",
  initialGuide = "",
  action,
  studioIntro = true,
}: {
  initialSearch?: string;
  embedded?: boolean;
  publicDocs?: boolean;
  initialGroup?: string;
  /** A guide to open on: its path, "/docs/best-practices", and a heading's id after # if at one. */
  initialGuide?: string;
  /** The heading's link, beside the title (not embedded). */
  action?: ReactNode;
  /** The Getting started notes on Studio's own screens: not in duet code's editor. */
  studioIntro?: boolean;
}) {
  const [search, setSearch] = useState(initialSearch),
    [group, setGroup] = useState(initialGroup),
    // The guide open (its path), or "" for the reference.
    [guide, setGuide] = useState(initialGuide.split("#")[0]);
  const { guides, failed } = useGuides();
  const content = useRef<HTMLDivElement>(null);
  const [heading, setHeading] = useState(initialGuide.split("#")[1] ?? "");
  const openGuide = guides.find((page) => page.path === guide);
  const showGuide = (path: string, hash = "") => {
    setGuide(path);
    setSearch("");
    setHeading(hash);
  };
  const followLink = (link: GuideLink) => {
    if ("guide" in link) showGuide(link.guide, link.hash);
    else if ("reference" in link) {
      setGuide("");
      setGroup("All references");
    }
  };
  // A guide opened: at its top, or at the heading its link names.
  useEffect(() => {
    if (!openGuide) return;
    const target = heading ? content.current?.querySelector(`#guide-${CSS.escape(heading)}`) : content.current;
    target?.scrollIntoView({ block: "start" });
  }, [openGuide, heading]);
  const [allGuides, setAllGuides] = useState(false);
  const entries = [...constructors, ...functions, ...sdkResponseReferences],
    groups = [
      "All references",
      "Getting started",
      ...new Set(entries.map((item) => item.group)),
      "Tokens",
      "Data bindings",
    ];
  const matches = (name: string, text: string) =>
    !search || `${name} ${text}`.toLowerCase().includes(search.toLowerCase());
  const filtered = entries.filter(
    (item) =>
      (group === "All references" || group === item.group) &&
      matches(
        item.name,
        item.description +
          " " +
          item.usage +
          " " +
          Object.keys(item.parameters).join(" "),
      ),
  );
  // The entry named exactly what's searched first (Text before SignIn, which
  // mentions text), then names that start with it, then the rest as they are.
  const query = search.trim().toLowerCase();
  const rank = (name: string) => (name.toLowerCase() === query ? 0 : name.toLowerCase().startsWith(query) ? 1 : 2);
  if (query) filtered.sort((a, b) => rank(a.name) - rank(b.name));
  const exact = query ? filtered.find((item) => item.name.toLowerCase() === query) : undefined;
  // Guides: for a widget's own name, those that show it in code (`Text(`);
  // otherwise those that say the words. The first few, unless asked for all.
  const guideMatches = !query
    ? []
    : exact
      ? guides.filter((page) => page.body.includes("`" + exact.name + "(") || page.body.includes(exact.name + "(")).slice(0, 4)
      : guides.filter((page) => docsSearchText(page).includes(query));
  const matchingGuides = exact || allGuides ? guideMatches : guideMatches.slice(0, 5);
  const moreGuides = guideMatches.length - matchingGuides.length;
  const bindings: [string, string[]][] = [
    ["viewport", ["width", "height"]],
    ["route", ["path", "pattern", "pageId"]],
    ["form", ["values", "errors", "valid", "submitted"]],
    ["input", ["value", "name", "checked"]],
    ["event", ["value"]],
    // What a page or component imports from the client (Client.cart(), …).
    ...Object.entries(CLIENT_RESOURCES).map(
      ([name, entry]) =>
        [`Client.${name}()`, Object.keys(bindingFields(entry.type))] as [string, string[]],
    ),
    ["navigation items", ["label", "route", "icon", "active"]],
  ];
  const filteredBindings = bindings.filter(([name, fields]) =>
    matches(
      name,
      fields
        .map(
          (field) =>
            (name === "navigation items" ? "item" : name) + "." + field,
        )
        .join(" "),
    ),
  );
  const filteredTokens = Object.entries(tokenFamilies).filter(
    ([family, values]) =>
      matches(family, values.map((value) => family + "." + value).join(" ")),
  );
  const showBindings =
    (group === "All references" || group === "Data bindings") &&
    filteredBindings.length > 0;
  const showTokens = group === "All references" || group === "Tokens";
  const intro = group === "All references" || group === "Getting started";
  return (
    <div
      className={`studio-page studio-docs-page${embedded ? " studio-docs-popup" : ""}${publicDocs ? " studio-public-reference" : ""}`}
    >
      {!embedded && (
        <div className="studio-page-heading">
          <div>
            <p className="studio-eyebrow">UPSKALE STUDIO DOCS</p>
            {publicDocs ? (
              <h2>Language &amp; component reference</h2>
            ) : (
              <h1>References</h1>
            )}
            <p>
              The Duet language, with practical examples for every supported
              construct.
            </p>
          </div>
          {action}
        </div>
      )}
      <div className="studio-docs-layout">
        <aside className="studio-docs-nav">
          <label className="studio-search">
            <MdSearch />
            <input
              aria-label="Search references"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                if (
                  publicDocs &&
                  group === "Getting started" &&
                  event.target.value
                ) {
                  setGroup("All references");
                }
              }}
              placeholder="Search the guides and reference"
            />
          </label>
          {guides.length > 0 && (
            <nav aria-label="Guides" className="studio-docs-guides">
              <h3>Guides</h3>
              {guides.map((page) => (
                <button
                  type="button"
                  key={page.path}
                  aria-pressed={!search && guide === page.path}
                  title={page.description}
                  onClick={() => showGuide(page.path)}
                >
                  {page.nav}
                </button>
              ))}
            </nav>
          )}
          <nav aria-label="Reference categories">
            {guides.length > 0 && <h3>Reference</h3>}
            {groups
              .filter((value) => studioIntro || value !== "Getting started")
              .map((value) => (
              <button
                type="button"
                key={value}
                aria-pressed={!(openGuide && !search) && group === value}
                onClick={() => {
                  setGroup(value);
                  setGuide("");
                }}
              >
                {value}
              </button>
            ))}
          </nav>
        </aside>
        <div className="studio-docs-content" ref={content}>
          {openGuide && !search ? (
            <DocsGuide page={openGuide} onLink={followLink} />
          ) : (
          <>
          {failed && guide && <p className="studio-muted">The guides couldn't be loaded: {failed}</p>}
          {exact && matchingGuides.length > 0 && (
            <p className="studio-docs-guide-chips">
              <MdMenuBook aria-hidden="true" />
              <span>{exact.name} in the guides:</span>
              {matchingGuides.map((page) => (
                <button type="button" key={page.path} onClick={() => showGuide(page.path)}>
                  {page.nav}
                </button>
              ))}
            </p>
          )}
          {!exact && matchingGuides.length > 0 && (
            <section className="studio-docs-guide-results" aria-label="Guides">
              {matchingGuides.map((page) => (
                <button type="button" key={page.path} onClick={() => showGuide(page.path)}>
                  <MdMenuBook aria-hidden="true" />
                  <span>
                    <strong>{page.nav}</strong>
                    <small>{page.description}</small>
                  </span>
                </button>
              ))}
              {moreGuides > 0 && (
                <button type="button" className="studio-docs-guide-more" onClick={() => setAllGuides(true)}>
                  {moreGuides} more {moreGuides === 1 ? "guide" : "guides"} say “{search.trim()}”
                </button>
              )}
            </section>
          )}
          {studioIntro && intro && !search && (
            <section className="studio-docs-intro">
              <span className="studio-pill">GETTING STARTED</span>
              <h2>A file is a header and its blocks.</h2>
              <p>
                To build a complete app, choose the Storefront app template.
                Press Ctrl+K (or click the search in the app bar) to search the
                Duet reference and Studio's guides. A reference result shows its
                parameters and an example, like the editor's info card, and
                Enter opens it here in the docs; a guide plays over the editor,
                pointing at each control. Your pages and components are in the
                file tree, on the right of the code, and in the switcher by the
                file name (Ctrl+P); add one with + Page or + Component. The Tree view shows its layout, alongside Options and
                States. Select an entry to reveal and highlight its source;
                source selections select the matching entry. On phones, the
                switcher is in Source's header. SharedHeader edits apply
                wherever a page places that component. Clicking navigation in
                the preview opens the corresponding page source. Opening a
                reusable definition keeps the preview on that page. Selecting a
                variant in its source or the Variants list shows that variant wherever
                the component appears on the page. Choose Inspect in the preview
                toolbar to pick an element and find its source and tree entry.
                While inspecting, right-click an element for the editor's menu,
                there on the preview: insert a widget before, after or inside
                it, add a property, change or remove one it already has (from
                its choices, or on its card with the value as written), wrap it,
                replace it, duplicate or delete it, and cut, copy or paste it.
                Its page or component opens in the editor and each change is
                one undo. The element picked also shows its properties as a form
                in the sidebar's Files tab: colours as swatches, alignments and
                sizes as choices, text and data as fields, each on its own card
                with a delete button to remove it. Its children are listed
                below: click one to edit it, its arrows move it up or down
                its list, or Add child for a widget inside. In its header, Parent
                moves up to the widget it sits in, + adds a property, the code
                button shows it in the Duet editor and the close button goes
                back to the files. In the menu, Cut, Copy, Paste and Select all
                are the Edit row's icons. Colours in a menu show as
                themselves too. Choose Preview to use the app, or hold Alt while clicking to
                pick an element temporarily. Screen-size buttons switch between
                mobile, tablet and desktop; the sun or moon button changes the
                preview theme. Browser mode adds a browser's bar with the page's
                address. Rotate turns a phone or tablet on its side (landscape),
                and focusing a field on either brings up its on-screen keyboard,
                whose keys type into the field. The size line under the device
                picks its screen: real phones, tablets and desktops, smaller
                and larger, each at its real size and ratio. On a wide screen the preview has the
                content area to itself (desktop shows as a laptop, keyboard and
                all; the keyboard shows while there's room for it, and the keyboard button hides it for a bigger screen). The sidebar on the right has three tabs: Files, the Duet
                editor (the sidebar widens for it) and Claude; hide it with the
                arrows to see the whole preview, and bring it back from the tab
                on the edge. The preview's header has the rest: the page or
                component open (type in it to find another, or Ctrl+P; + makes
                a new one), Inspect, the screen size, browser mode, rotate and theme,
                Run (in the desktop app: one dropdown with the device, Run or Stop, hot reload and its output) and the windows. Open the preview in a window of its own with its
                button; in the desktop app that window is a browser: resize it,
                or maximize it from its bar.
              </p>
              <p>
                A page shows what it imports: the business's data from Tenant,
                the customer's cart, store, location and checkout from Client,
                built from Column, Box and the other Duet widgets. A store's
                pages (menu, product, cart, checkout) carry the store in their
                address, /stores/$storeId/…, and read it on the server; the
                cart is kept on the business's server, so a reload or another
                device shows the same one. Cart, orders,
                addresses and account examples exist only in the current
                preview session. Save and
                revision history include all page sources. Review Flutter code
                downloads the generated app as a lib folder. Before a build, Preview with live data (in Review release) shows the app on the business's own stores and menu, from its own instance.
              </p>
              <p>
                Right-click a component on the canvas or in the Tree view, then
                choose Make unique to create a separate editable copy.
                Only that call switches to the copy; its arguments stay intact.
                Ctrl+click opens a shared definition. Select the root Component declaration to duplicate a
                definition; selecting a native input does not copy its page.
                Component files are included in history and export. Page
                arguments override component defaults; the build tree controls
                the layout.
              </p>
              <p>
                Create component opens a drawer of starter templates and
                reusable components from your other projects. Search, preview
                and choose a template, then give your copy a name. Required
                components are copied with it.
              </p>
              <p>
                The Library is components Upskale builds and reviews for the
                app, the website and the preview alike: Lottie plays an
                animation from an https address, and GoogleMap draws a map
                with MapMarker markers. GoogleMap needs the project's Google
                Maps display key, under Config → Maps; restrict it to your
                site and apps in Google Cloud. Find them in the reference's
                Library group. To ask for one that isn't there yet, use
                Request a component in Create component.
              </p>
              <p>
                Config sets shared Color, Space, Radius, FontSize and Size
                values for this project. Use its Colors and Sizes tabs to change
                named tokens, reset overrides to the current preview theme
                defaults, or add your own variables such as Color.brand or
                Space.gutter. Icons uses the selected default library;
                MaterialIcons, FeatherIcons and BootstrapIcons choose a library
                explicitly. Config includes a searchable icon browser with
                copyable usage. Settings are saved in revisions and carried
                into the generated Flutter code.
              </p>
              <p>
                The Live storefront data button in the preview header opens
                connection settings. Enter a tenant API base URL and store ID or
                slug, then Load live data. Menu reads use the storefront SDK.
                Location and store selection use the tenant directory and Places
                routes; address search requires an optional tenant customer
                session token. Cart, account and checkout actions remain local
                examples. Tokens and connection details stay in this tab.
              </p>
              <p>
                A .duet file starts with its header, Page(...) for a page or
                Component(...) for a component, then the blocks it needs, in
                order, with no commas between them. Inside a block, entries are
                separated by commas. An entry's name is its name: quantity in
                State is read as state.quantity, title in Options as
                options.title. Studio writes every file this way, and turns a
                file in the older single-call form into blocks when it's opened.
              </p>
              <pre>
                <code>{`Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "\${dish.name} | \${store.name}"))

usingServer(
  dish<Product>(src: Tenant.product(id: route.dish)),
  store<Store>(src: Tenant.store(store: dish.store_id)),
)

usingClient(
  orders<Order[]>(src: Tenant.history()),
)

State(
  quantity: Number(default: 1),
  notes: String(default: ""),
)

Parts(
  price: Text(child: formatMoney(dish.display_price_cents), weight: FontWeight.bold),
)

Build(
  Column(gap: Space.md, children: [
    Text(child: dish.name, size: FontSize.xl),
    Use(part: "price"),
    DishCard(product: dish, title: "Today's pick"),
  ])
)`}</code>
              </pre>
              <p>
                A page's blocks are usingServer and usingClient (its data),
                State, Parts and Build (the one widget it draws). A page has no
                options or variants: those are a component's. A component's
                blocks are Options (what a placement passes in), State, Parts,
                and Build, or Variants for several layouts. A component never
                fetches data of its own: a page passes it in through a typed
                option, product&lt;Product&gt;(required: true), read as
                options.product.name.
              </p>
              <pre>
                <code>{`Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish, passed in.")

Options(
  product<Product>(required: true),
  title: String(label: "Title", maxLength: 40, default: "Today's pick"),
  featured: Bool(label: "Featured", default: false),
  size: Enum(label: "Size", values: ["sm", "lg"], default: "sm"),
  onTap: Action(label: "When tapped"),
)

State(
  expanded: Bool(default: false),
)

Variants(
  default: Variant(label: "Default", Build(
    Column(gap: Space.sm, children: [Text(child: options.title), Text(child: options.product.name)])
  )),
  compact: Variant(label: "Compact", Build(Text(child: options.product.name))),
)`}</code>
              </pre>
              <p>
                Options are String, Number, Bool, Color, Enum, Slot (another
                component placed in this one) and Action (something a placement
                runs), or typed data: product&lt;Product&gt;(),
                tags&lt;Category[]&gt;(). State is String, Number or Bool, each
                with a default.
              </p>
              <h3>Pages, data, search params and SEO</h3>
              <p>
                Each data entry is name&lt;Type&gt;(src: …), read by its name.
                usingServer is fetched on the website's server and rendered into
                the page, so its SEO can read it; usingClient is fetched by the
                browser once the page is showing, and can read server data, not
                the other way round. The apps fetch both when the page opens.
                For the business's API (Tenant.…) the type is the source's:
                Tenant.stores() is a list of stores, &lt;Store[]&gt;, and the
                checker says when it isn't. Http(...) reads another API, typed
                as one of the API's types or &lt;Json&gt;, with select: for a
                part of the answer. A parameter reads route.x (a $param of the
                path), query.x (a search param), site.store, an earlier entry's
                field, or a value. A website sends each entry with only the
                fields its page and the components it places read (a store list
                shown by name and image is names and images); a record handed
                whole to an action, such as AddToCart(product: item), or read
                whole, is sent whole.
              </p>
              <p>
                The signed-in customer's own data, Tenant.me(), Tenant.history()
                (their orders), Tenant.order(id: …) and Tenant.addresses(), goes
                in usingClient: only the browser and the apps have their
                session. Signed out, it's empty. The preview shows its sample
                customer's.
              </p>
              <p>
                A route declares its search params, ?city= in its address, each
                with its type and an optional default; the page's data reads
                them as query.city. A Navigate passes them, and hovering it in
                the editor shows the search params of the page it opens.
              </p>
              <pre>
                <code>{`Page(name: "Stores", route: Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1))))

usingServer(
  stores<Store[]>(src: Tenant.stores(city: query.city, limit: query.page)),
)

// Elsewhere, a button that opens it:
Button(label: "Stores near me", onTap: Navigate(to: "/stores", search: Search(city: state.city)))`}</code>
              </pre>
              <p>
                Seo(...) is the page's head: title, description and image over
                its server data, and schema.org data with schema. sitemap: false
                leaves the page out of the website's sitemap.xml; index: false
                asks search engines not to index it, and leaves it out of the
                sitemap too. A page with $params is at many addresses, so the
                sitemap can't list it.
              </p>
              <pre>
                <code>{`seo: Seo(title: "\${dish.name} | \${store.name}", description: dish.description,
  image: dish.image_url, schema: Schema.product(of: dish), sitemap: true, index: true)`}</code>
              </pre>
              <p>
                Hover over a constructor in the editor to see its parameters and
                usage, including your project components. Row, Column and Flex
                arrange children along an axis; Expanded and Flexible share
                available space. Wrap creates new runs when items do not fit.
                Use Stack with Positioned for overlays and explicit top, right,
                bottom or left offsets. A SizedBox gives vertical flex and
                positioned-only stacks finite bounds.
              </p>
              <pre>
                <code>{`SizedBox(height: 180, child: Stack(children: [
  Positioned(top: 12, right: 12, child: Badge(label: "New")),
]))

Flex(direction: Axis.horizontal, gap: Space.md, children: [
  Expanded(flex: 2, child: Text(child: "Main")),
  Flexible(fit: FlexFit.loose, child: Text(child: "Side")),
])`}</code>
              </pre>
              <p>
                To keep bottom navigation visible, use Scaffold for the page.
                Put the menu inside ScrollView in its body, and put navigation
                in bottomNavigationBar. appBar and navigation stay outside the
                scroll area. The layout fits the selected device automatically;
                viewport.width and viewport.height are also available for custom
                sizing.
              </p>
              <pre>
                <code>{`Scaffold(
  body: ScrollView(label: "Menu content", child: Column(children: [ForEach(items: products, as: "p", child: Text(child: p.name))])),
  bottomNavigationBar: Box(background: Color.surface, padding: Space.sm,
    child: Row(children: [
      Expanded(child: Button(label: "Menu", onTap: Navigate(to: Route.menu))),
      Expanded(child: Button(label: "Cart", onTap: Navigate(to: Route.cart))),
      Expanded(child: Button(label: "Account", onTap: Navigate(to: Route.account))),
    ])
  ),
)`}</code>
              </pre>
              <p>
                Wrap Scaffold in Stack to place elements above the whole page,
                including its app bar and bottom navigation. Positioned offsets
                are measured from the outer Stack. The preview adds no padding
                around a Scaffold, even when wrapped; padding you set in Box or
                other source widgets still applies. Keep a ScrollView in the
                Scaffold body so content scrolls beneath the fixed layers.
              </p>
              <pre>
                <code>{`Stack(children: [
  Scaffold(
    appBar: Box(height: 64, child: Text(child: "App bar")),
    body: ScrollView(child: Text(child: "Page content")),
    bottomNavigationBar: Box(height: 64, child: Text(child: "Navigation")),
  ),
  Positioned(top: 8, right: 8, child: Badge(label: "Above app bar")),
  Positioned(bottom: 8, right: 8,
    child: Button(label: "Help", onTap: ShowMessage(message: "Hello"))),
])`}</code>
              </pre>
              <p>
                Use isMobile(), isTablet() and isDesktop() to adapt a layout to
                its available width. Mobile is below 768px, tablet is 768px to
                below 1024px, and desktop starts at 1024px. These functions take
                no arguments and follow the logical preview width, including
                inside reusable components. Use the screen-size buttons in the
                preview toolbar to try each layout. A scaled-down desktop
                preview still uses its desktop width; these checks do not
                identify hardware.
              </p>
              <pre>
                <code>{`If(condition: isMobile(), then: Text(child: "Compact menu"))
If(condition: isTablet(), then: Text(child: "Tablet controls"))
If(condition: isDesktop(), then: Text(child: "Sidebar"))
Grid(cols: isMobile() ? 1 : isTablet() ? 2 : 4,
  children: [Text(child: "One"), Text(child: "Two")])
// The same breakpoints also work with responsive values:
Grid(cols: Responsive(base: 1, md: 2, lg: 4),
  children: [Text(child: "One"), Text(child: "Two")])`}</code>
              </pre>
              <p>
                The message an action shows (ShowMessage, an order that
                couldn't be placed) appears as the app shows it. To change its
                look, turn Inspect on and click the message: its colours (the
                project's colour tokens), whether it shows at the top or the
                bottom, and for how long. The app and the website use the
                same.
              </p>
              <p>
                ToggleDarkMode() switches the app between light and dark for
                the rest of the visit (the preview too), and isDarkMode() reads
                which one is on: Button(label: isDarkMode() ? "Light mode" :
                "Dark mode", onTap: ToggleDarkMode()), or an Icons.sun and
                Icons.moon to show it. An app that switches always has a dark
                theme, from Config's dark palette.
              </p>
              <p>
                currentRoute() returns the preview path, such as /cart.
                isCurrentRoute(Route.menu) is useful for active navigation and
                conditional actions. Both follow the preview page, including
                inside custom components. route.path, route.pattern and
                route.pageId expose the path, its declared template and page ID.
              </p>
              <pre>
                <code>{`Button(label: "Menu",
  style: isCurrentRoute(Route.menu) ? ButtonStyle.primary : ButtonStyle.ghost,
  onTap: isCurrentRoute(Route.menu) ? Navigate(to: Route.cart) : Navigate(to: Route.menu),
)
If(condition: currentRoute() == "/cart", then: Text(child: "Your basket"))`}</code>
              </pre>
              <p>
                To share a parent action with a reusable component, declare an
                Action option in its Options block (onToggle: Action()) and pass
                the action as a prop. Use the option in
                onTap, or forward it through another component. Callbacks keep
                their parent's state and data scope; omitted callbacks do
                nothing. RunAction can send a value back as event.value.
              </p>
              <p>
                Click a variant or its children in the Explorer, or place the
                cursor inside its source, to preview that variant automatically.
                The preview stays on the current page and shows the edited
                variant in that component's placements. Developers control
                display rules in source with defaultVariant and per-instance
                variant expressions.
              </p>
              <pre>
                <code>{`// On a Component definition:
defaultVariant: Responsive(base: "compact", lg: "detailed")
// On one placement:
VariantCard(variant: "detailed")
// Choose from state (State(expanded: Bool(default: false)) in the parent):
VariantCard(variant: state.expanded ? "detailed" : "compact")`}</code>
              </pre>
              <p>
                SearchField and other inputs can omit state. Use onChanged with
                a callback option to send input.value directly to the parent;
                the child needs no state declaration. Fields inside a Form need
                a name or a state binding so their values can be collected.
              </p>
              <pre>
                <code>{`// Child component's options:
Options(onToggle: Action(label: "Toggle menu"))
// Child build:
Button(label: "Menu", onTap: options.onToggle)
// Parent build:
MenuToggle(onToggle: Toggle(state: "menuOpen"))
// Forward a callback through another component:
MenuToggle(onToggle: options.onToggle)
// Send a value to a callback:
Button(label: "Profile", onTap: RunAction(action: options.onSelect, value: "profile"))`}</code>
              </pre>
              <p>
                In the Explorer, drag a block onto the middle of a wrapper to
                move inside it. Drop near the top or bottom of a row to insert
                before or after a sibling in a children list. Empty child slots
                also accept blocks. Moves stay within one file and preserve
                valid layout and data scopes. Each move is one undo step in the
                editor. For keyboard moves, press Space on a block, navigate
                with arrow keys, then Enter to drop inside or Alt+Up/Down to
                drop before/after. Escape cancels.
              </p>
              <ol>
                <li>Create a blank project or start from an example.</li>
                <li>
                  Declare state in the State block, State(query:
                  String(default: "")), with String, Number or Bool, then bind
                  a field with state: "query". SearchField updates as you
                  type; search(products, state.query, ["name", "description"])
                  filters local or live catalogue data.
                </li>
                <li>
                  Use Form with named inputs and SubmitButton. It validates
                  required values, email/URL syntax, lengths and numeric bounds
                  before onSubmit. Form fields expose form.values and
                  form.errors, and onChanged actions expose input.value.
                </li>
                <li>
                  Add pages with the + beside the file name (New page). Give
                  each a unique route, edit names/routes with the pencil button,
                  and choose a start page.
                  Navigate to custom routes with a path such as Navigate(to:
                  "/offers").
                </li>
                <li>
                  Ctrl+click (Cmd+click on Mac) a component call to open its
                  source. Customizable Storefront widgets gain a local editable
                  definition; primitives open their reference.
                </li>
                <li>
                  Use the named constructor parameters below. Commas separate
                  arguments; trailing commas are allowed.
                </li>
                <li>
                  Choose a variant, fixture, device and source options in
                  Preview settings.
                </li>
                <li>
                  Fix editor diagnostics when a change cannot be parsed or
                  rendered.
                </li>
              </ol>
              <pre>
                <code>
                  {
                    constructors.find((item) => item.name === "Component")
                      ?.usage
                  }
                </code>
              </pre>
              <h3>Syntax and expressions</h3>
              <p>
                Use double-quoted strings, numbers, true, false and null. Lists
                use square brackets. Comments use // or /* ... */. Strings
                accept escaped quotes, backslashes, newline, tab and dollar
                signs.
              </p>
              <pre>
                <code>
                  {
                    'Text(child: "Welcome to ${store.name}")\nIf(condition: product.is_available, then: Text(child: formatMoney(product.display_price_cents)))\n// Expressions: + - * / % == != < <= > >= && || ?? ! and condition ? yes : no'
                  }
                </code>
              </pre>
              <p>
                Bindings are null-safe. Use ?? for defaults. Theme colors and
                spacing use named tokens. Constructors have named parameters;
                pure functions use positional arguments. Scroll inside the
                device to explore long pages. It executes only the platform's
                supported widgets and actions.
              </p>
              <pre>
                <code>{`State(query: String(default: ""))

SearchField(state: "query", label: "Search menu")
ForEach(items: search(products, state.query, ["name"]), as: "p", child: Text(child: p.name))

Form(id: "contact", onSubmit: ShowMessage(message: "Thanks, \${form.values.name}!"),
  child: Column(gap: Space.md, children: [
    TextField(name: "name", label: "Name", required: true),
    TextField(name: "email", label: "Email", type: InputType.email, required: true),
    SubmitButton(label: "Send"), ResetButton(label: "Reset"),
  ])
)`}</code>
              </pre>
              <p>
                Style fields directly with background, color, border, radius,
                padding and fontSize. Set labelColor, helperColor,
                placeholderColor and focusColor separately. Use Config to change
                the named colors and sizes shared by your project. These
                properties also style fields inside Storefront controls, such as
                product choices.
              </p>
              <pre>
                <code>{`TextField(name: "email", label: "Email", type: InputType.email,
  background: Color.surfaceAlt,
  border: Border(width: 2, color: Color.primary),
  radius: Radius.lg, padding: Insets(x: Space.md, y: Space.sm),
  focusColor: Color.primary)`}</code>
              </pre>
              <p>
                Inputs, form values and submit messages stay in preview memory.
                Source/page or preview-setting changes reset them. These
                authoring controls do not submit auth, orders or other network
                mutations.
              </p>
              <p className="studio-docs-note">
                Local checks cover syntax, known constructs, parameters, tokens,
                scopes and part cycles. They do not replace the future server
                compiler, full type checking, accessibility review or publishing
                authorization.
              </p>
            </section>
          )}
          {filtered.map((item) => (
            <article
              className="studio-reference-article"
              id={"reference-" + item.name.replace(".", "-")}
              key={item.name}
            >
              <span className="studio-eyebrow">{item.group.toUpperCase()}</span>
              <h2>{item.name}</h2>
              <p>{item.description}</p>
              {Object.keys(item.parameters).length > 0 && (
                <div className="studio-docs-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>
                          {item.group === "Functions"
                            ? "Argument"
                            : "Parameter"}
                        </th>
                        <th>Type / purpose</th>
                        <th>Required</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(item.parameters).map(([name, type]) => (
                        <tr key={name}>
                          <td>
                            <code>{name}</code>
                          </td>
                          <td>{type}</td>
                          <td>
                            {item.required.includes(name) ? "Yes" : "Optional"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Example item={item} />
            </article>
          ))}
          {showTokens &&
            filteredTokens.map(([family, values]) => (
              <article className="studio-reference-article" key={family}>
                <span className="studio-eyebrow">TOKENS</span>
                <h2>{family}</h2>
                <p>
                  {family === "Color"
                    ? "Colors resolve against the preview theme."
                    : family === "Kind"
                      ? "The component kind selects its fixture data scope."
                      : family === "Route"
                        ? "Internal routes are handled within the example preview."
                        : "Use these named values instead of raw styling strings."}
                </p>
                <div className="studio-docs-token-list">
                  {values.map((value) => (
                    <code key={value}>
                      {family}.{value}
                    </code>
                  ))}
                </div>
                <pre>
                  <code>
                    {family === "Space"
                      ? "Column(gap: Space.md, children: [...])"
                      : family === "Color"
                        ? 'Text(child: "Hello", color: Color.primary)'
                        : family === "Kind"
                          ? "kind: Kind.productCard"
                          : family === "Route"
                            ? "Navigate(to: Route.menu)"
                            : family + "." + values[0]}
                  </code>
                </pre>
              </article>
            ))}
          {showBindings && (
            <article className="studio-reference-article">
              <span className="studio-eyebrow">DATA BINDINGS</span>
              <h2>Data a page imports</h2>
              <p>
                Nothing is assumed: a page reads what it imports, in usingServer
                or usingClient, besides its options, state, route and viewport.
                Tenant.… is the business's API; Client.… is what the app itself
                holds, the customer's cart, chosen store, location, checkout and
                session, read live as it changes (in usingClient, without
                parameters; a component may import these too). Reading
                something not imported is an error that says what to import.
                ForEach introduces a typed alias inside its child, including
                for nested categories, add-ons and order items. The registry
                follows storefront-sdk {sdkBindingVersion}.
              </p>
              {filteredBindings.map(([name, fields]) => (
                <div key={String(name)}>
                  <h3>{name}</h3>
                  {name.startsWith("Client.") && (
                    <p>
                      <code>{CLIENT_RESOURCES[name.slice(7, -2) as keyof typeof CLIENT_RESOURCES].type}</code>:{" "}
                      {CLIENT_RESOURCES[name.slice(7, -2) as keyof typeof CLIENT_RESOURCES].label}
                    </p>
                  )}
                  <div className="studio-docs-token-list">
                    {(fields as string[]).map((field) => (
                      <code key={field}>
                        {name === "navigation items" ? "item" : name.startsWith("Client.") ? name.slice(7, -2) : name}.{field}
                      </code>
                    ))}
                  </div>
                </div>
              ))}
              <h3>SDK methods and response types</h3>
              <div className="studio-docs-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Method</th>
                      <th>Response type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(sdkResponseMethods).map(
                      ([method, type]) => (
                        <tr key={method}>
                          <td>
                            <code>api.{method}</code>
                          </td>
                          <td>{type === "void" ? "No response body" : type}</td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
              <p>
                Catalogue bindings use actual SDK responses when live data is
                connected. Customer, session and stream examples describe the
                response shape; they do not call auth/order mutations or
                subscribe to live tracking. Session credentials are not source
                bindings. Optional fields can be absent; use ?? for defaults.
                Inspect the SDK responses category for each field's type and
                optionality.
              </p>
              <h3>Usage</h3>
              <pre>
                <code>
                  {
                    'Text(child: store.address_line1 ?? "")\nForEach(items: menu.categories, as: "c", child:\n  ForEach(items: c.products, as: "p", child:\n    ForEach(items: p.addon_groups, as: "g", child: Text(child: g.name))))\nForEach(items: ordersPage.data, as: "o", child: Text(child: formatMoney(o.total_cents)))\nText(child: error.fields["email"] ?? "")'
                  }
                </code>
              </pre>
              <p>
                display_price_cents is the customer-facing price in integer
                cents. formatMoney uses store.currency. Missing data resolves to
                null. Fixture images are illustrated locally. Live catalogue
                images use the public URLs returned by the tenant; uploaded
                assets are not connected.
              </p>
            </article>
          )}
          {search &&
            !filtered.length &&
            !matchingGuides.length &&
            !(showTokens && filteredTokens.length) &&
            !showBindings && (
              <p className="studio-muted">
                Nothing matches this search. Try a widget, parameter, token
                or binding name, or a word from a guide.
              </p>
            )}
          </>
          )}
        </div>
      </div>
    </div>
  );
}

export default StudioDocs;
