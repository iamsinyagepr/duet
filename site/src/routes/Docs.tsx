import type { ReactNode } from "react";
import { Code } from "../components/Code";
import { GITHUB } from "../pages";
import { url } from "../base";

function Intro() {
  return (
    <>
      <h1>Duet</h1>
      <p className="intro">
        Duet is a small language for interfaces. You write pages and components in <code>.duet</code> files, and the{" "}
        <code>duet</code> CLI checks them and compiles them to a React website, a Flutter app, or both.
      </p>
      <Code title="pages/home.duet">{`
Page(name: "Home", route: Route(path: "/"), seo: Seo(title: "Hello"))

State(
  count: Number(default: 0),
)

Build(
  Column(gap: Space.md, padding: Insets(x: 24, y: 48), children: [
    Text(child: "Hello from Duet", size: FontSize.display, weight: FontWeight.bold),
    Button(label: "Clicked \${state.count} times", onTap: SetState(state: "count", value: state.count + 1)),
  ])
)`}</Code>
      <h2>What it is for</h2>
      <ul>
        <li>
          <strong>Websites</strong> rendered on the server, each page with its own head (title, description, image, structured
          data) and a sitemap.
        </li>
        <li>
          <strong>Apps</strong> in Flutter, for Android, iOS and the desktop, from the same pages.
        </li>
        <li>
          <strong>Storefronts</strong> on an Upskale business's API, through the <a href={url("/docs/providers")}>Upskale provider</a>.
        </li>
      </ul>
      <h2>What it isn't</h2>
      <p>
        Duet isn't a general-purpose language. A page declares what it shows, the data it reads and what a tap does. There are no
        loops to write, no classes and no imports: <code>ForEach</code>, <code>If</code> and the built-in actions cover a screen,
        and anything beyond that belongs in the API the page reads.
      </p>
      <h2>A project</h2>
      <Code lang="tree">{`
my-app/
  duet.json              the project's settings
  pages/home.duet         a page: its file name is its id
  pages/about.duet
  components/Header.duet  a component of the project's own
  shell.duet              what every page is drawn inside (optional)`}</Code>
      <p>
        Next: <a href={url("/docs/getting-started")}>install the CLI and start one</a>.
      </p>
    </>
  );
}

function GettingStarted() {
  return (
    <>
      <h1>Getting started</h1>
      <p className="intro">You need Node.js 18 or later. The CLI is a native binary, and npm picks the one for your machine.</p>
      <h2>Start a project</h2>
      <Code lang="sh">{`$ npm create @upskale/duet@latest my-app`}</Code>
      <p>It asks which template to start from:</p>
      <table>
        <thead>
          <tr>
            <th>Template</th>
            <th>Makes</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>site</code>
            </td>
            <td>A website: two pages and a header component.</td>
          </tr>
          <tr>
            <td>
              <code>app</code>
            </td>
            <td>The same pages, set up to build as a Flutter app.</td>
          </tr>
          <tr>
            <td>
              <code>store</code>
            </td>
            <td>A storefront on an Upskale business's API: its stores, and each store's products.</td>
          </tr>
        </tbody>
      </table>
      <h2>Run it</h2>
      <Code lang="sh">{`$ cd my-app
$ npm install
$ npx duet dev`}</Code>
      <p>
        <code>duet dev</code> builds the website into <code>.duet/web</code>, installs its packages the first time, and serves it
        at <code>http://localhost:5173</code>. Save a <code>.duet</code> file and only the files it changed are rewritten, so the
        page updates in place. With an error in a file, the page keeps its last good build and the error is printed with its
        line and column.
      </p>
      <h2>Edit it on the page</h2>
      <p>
        <code>duet dev</code> puts an editor over the site it serves. Its one control is the round button with the Upskale mark
        at the bottom left. Its menu turns editing on and off (<kbd>E</kbd>), opens the page tree (<kbd>T</kbd>), opens the
        theme and settings, and adds data lists.
      </p>
      <ul>
        <li>hovering a widget outlines it, and clicking selects it;</li>
        <li>
          <kbd>Shift</kbd> + click (or <kbd>Ctrl</kbd> + click) selects several in the same file, and a bar above them can{" "}
          <strong>Wrap in</strong> a Column, Row, Wrap, Stack or Grid, <strong>Move to</strong> another widget (each one outlined
          on the page as you hover it in the list), or <strong>Delete</strong> them. <kbd>Delete</kbd> deletes what's selected
          too;
        </li>
        <li>
          drag a selected widget to move it: a line shows whether it lands before or after the widget under the pointer, and a
          dashed outline that it goes inside one that takes children;
        </li>
        <li>
          right-clicking opens the <strong>menu</strong>: on the selected widget or anything inside it, the selected
          widget&apos;s (the selection stays); on any other widget, that one&apos;s, selected first. Insert a widget before or after
          it, wrap it, replace it, duplicate or delete it, or choose a property under <strong>Add property</strong> or{" "}
          <strong>Properties</strong>;
        </li>
        <li>
          double-clicking a text edits its words where they are: <kbd>Enter</kbd> (or clicking away) saves them,{" "}
          <kbd>Esc</kbd> leaves them as they were, <kbd>Shift</kbd> + <kbd>Enter</kbd> starts a new line. A text that comes from
          data (<code>store.name</code>) says so instead. While editing, the page&apos;s words can&apos;t be selected, so a
          click or a drag always picks a widget;
        </li>
        <li>
          <kbd>Ctrl</kbd> + right-click (<kbd>⌘</kbd> on a Mac) lists the properties the selected widget has, and the ones it can
          still have;
        </li>
        <li>
          choosing a property opens its <strong>card</strong> beside the widget, with the right control for it (sizes, colours,
          text, an action, highlighted code with completion). Change it there, then <strong>Done</strong> saves it (
          <kbd>Ctrl</kbd> + <kbd>Enter</kbd>), and <strong>Cancel</strong> or <kbd>Esc</kbd> leaves it as it was;
        </li>
        <li>
          the <strong>page tree</strong> lists the widgets of each page and component on screen: hovering one outlines it on the
          page, clicking selects it there, and right-clicking opens its menu: the way to a widget with nothing to point at, such
          as an empty <code>Box</code> or <code>Column</code>;
        </li>
        <li>
          <strong>Theme and settings</strong> opens the theme: colours (light and dark), sizes, icons, page transitions, and the
          project's name and description, saved into <code>duet.json</code>;
        </li>
        <li>
          <strong>Add a data list</strong> puts a list of the business's products, categories, orders or stores on the page, after
          the selected widget, with the page's import of that data added for it. A page that reads data it doesn't import (the
          cart, a store, a menu) gets the import as it's saved;
        </li>
        <li>
          a condition or a loop is added from the menu like any widget: <strong>Logic</strong> under <strong>Insert before</strong>,{" "}
          <strong>Insert after</strong> or <strong>Add to</strong> puts in an <code>If</code> or a <code>For each</code>, and{" "}
          <strong>Wrap with → Logic</strong> puts one around the selected widget. Either way its card opens on what it needs,
          the condition or the list, with completion for what the page reads;
        </li>
        <li>
          drop an image file from your computer onto an image on the page to replace it: it&apos;s saved into{" "}
          <code>public/uploads</code> and the image&apos;s <code>src</code> points at it. An image whose <code>src</code> comes
          from data (<code>item.image_url</code>) is each item&apos;s, so it says so instead;
        </li>
        <li>
          <strong>Undo</strong> and <strong>Redo</strong> sit beside the editor&apos;s button (<kbd>Ctrl</kbd> + <kbd>Z</kbd>,{" "}
          <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Z</kbd>). A file changed elsewhere since the edit is left alone;
        </li>
        <li>
          <kbd>Alt</kbd> + click selects the parent of the selected widget, one level out each time, and <kbd>Esc</kbd> deselects.
        </li>
      </ul>
      <p>
        Saved changes are written to the <code>.duet</code> files, and the page updates as soon as it's rebuilt, so your code
        editor shows them too. While a file has an error, the page keeps its last version that built, a banner says where the
        error is, and editing waits until it's fixed. A file that changed on disk after you started an edit is never
        overwritten: the editor reloads it and asks you to make the change again. Images you add go into{" "}
        <code>public/uploads</code>. These are the same editors as Upskale Studio's. <code>duet dev --no-editor</code> serves
        the site without them.
      </p>
      <h2>Check it</h2>
      <Code lang="sh">{`$ npx duet check
pages/home.duet:11:43: error: Unknown token: FontSize.huge
1 error in 3 files`}</Code>
      <p>
        <code>duet check</code> exits with status 1 when there are errors, so it can gate a pull request.
      </p>
      <h2>Build it</h2>
      <Code lang="sh">{`$ npx duet build --target web       # dist/web: a Node server
$ npx duet build --target flutter   # dist/flutter: a Flutter project`}</Code>
      <h2>Without npm</h2>
      <p>
        Download the binary for your platform from the <a href={GITHUB + "/releases"}>releases</a> and put it on your PATH, or with
        Go:
      </p>
      <Code lang="sh">{`$ go install github.com/iamsinyagepr/duet/cmd/duet@latest`}</Code>
    </>
  );
}

function Language() {
  return (
    <>
      <h1>Files and blocks</h1>
      <p className="intro">
        A <code>.duet</code> file is a header, then the blocks it needs, in this order, with no commas between them. A page starts
        with <code>Page(...)</code> and a component with <code>Component(...)</code>.
      </p>
      <Code title="pages/dish.duet">{`
Page(name: "Dish", route: Route(path: "/dishes/$dish"), seo: Seo(title: "\${dish.name}"))

usingServer(
  dish<Product>(src: Tenant.product(id: route.dish)),
)

usingClient(
  cart<Cart>(src: Client.cart()),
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
    Text(child: "\${cart.count} in your cart"),
  ])
)`}</Code>
      <table>
        <thead>
          <tr>
            <th>Block</th>
            <th>Holds</th>
            <th>Required</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>Page(...)</code>
            </td>
            <td>
              <code>name</code>, <code>route</code> and <code>seo</code>
            </td>
            <td>yes</td>
          </tr>
          <tr>
            <td>
              <code>usingServer(...)</code>
            </td>
            <td>data the website fetches on its server and renders into the page; the head can read it</td>
            <td>no</td>
          </tr>
          <tr>
            <td>
              <code>usingClient(...)</code>
            </td>
            <td>data the browser fetches once the page is showing</td>
            <td>no</td>
          </tr>
          <tr>
            <td>
              <code>State(...)</code>
            </td>
            <td>the page's own state</td>
            <td>no</td>
          </tr>
          <tr>
            <td>
              <code>Let(...)</code>
            </td>
            <td>named values worked out from the rest</td>
            <td>no</td>
          </tr>
          <tr>
            <td>
              <code>Parts(...)</code>
            </td>
            <td>
              named pieces of layout, placed with <code>Use(part: "…")</code>
            </td>
            <td>no</td>
          </tr>
          <tr>
            <td>
              <code>Build(...)</code>
            </td>
            <td>the one widget the page draws</td>
            <td>yes</td>
          </tr>
        </tbody>
      </table>
      <h2>State</h2>
      <p>
        Each entry is <code>name: Type(default: …)</code>, with type <code>String</code>, <code>Number</code>, <code>Bool</code>,{" "}
        <code>List</code> or <code>Record</code>. It's read as <code>state.quantity</code> and set with an action:
      </p>
      <Code>{`Button(label: "More", onTap: SetState(state: "quantity", value: state.quantity + 1))`}</Code>
      <p>
        A <code>List</code> changes with <code>Append(state:, value:)</code>, <code>RemoveAt(state:, index:)</code> and{" "}
        <code>Update(state:, index:, value:)</code>; a <code>Record</code>'s field with <code>Update(state:, field:, value:)</code>.
      </p>
      <Code>{`
State(
  rows: List(default: []),
  draft: Record(default: { title: "", done: false }),
)

Button(label: "Add tea", onTap: Append(state: "rows", value: { name: "Tea", qty: 1 }))`}</Code>
      <h2>Let</h2>
      <p>
        <code>Let(...)</code> names values worked out from the data, state, options and the <code>Let</code> values before it. Each
        is read by its name, and worked out again when what it reads changes.
      </p>
      <Code>{`
Let(
  total: sum(state.rows, row => row.qty),
  summary: "\${total} in all",
)`}</Code>
      <h2>Parts</h2>
      <p>
        A part is a piece of layout with a name, for something a page draws in more than one place or wants out of the way of the
        main tree. <code>Use(part: "price")</code> places it.
      </p>
      <h2>Across the project</h2>
      <p>
        <code>lib.duet</code>, beside <code>pages/</code>, is a <code>Let(...)</code> block every page and component can read: the
        project's own values and functions. A component with an <code>Outlet()</code> is a layout: placed with{" "}
        <code>child:</code>, it draws that content there. A page at <code>Route(path: "*")</code> opens for any address no other
        page has, and <code>Redirect(to:, when:)</code> lets a page send a visitor elsewhere.
      </p>
      <Code>{`
// lib.duet
Let(
  vat: 0.15,
  withVat: cents => cents * (1 + vat),
)

// pages/account.duet
Build(CafeLayout(child: Column(children: [
  Redirect(to: "/sign-in", when: !session.signed_in),
  Text(child: formatMoney(withVat(1200))),
])))`}</Code>
      <h2>Translations</h2>
      <p>
        <code>messages/&lt;language&gt;.json</code> say what <code>t("key")</code> shows in each language, with{" "}
        <code>{"{name}"}</code> placeholders and <code>zero</code>/<code>one</code>/<code>other</code> plural forms by{" "}
        <code>count</code>. A visitor sees their own language when there are messages in it; <code>SetLanguage(language:)</code>{" "}
        switches it, and <code>duet check</code> says which keys have no message.
      </p>
      <Code>{`Text(child: t("cart.items", { count: count(cart.items) }))`}</Code>
      <h2>Syntax</h2>
      <ul>
        <li>Blocks are separated by whitespace or new lines, never commas. Entries inside a block are separated by commas, and a trailing one is fine.</li>
        <li>
          <code>// line</code> and <code>/* block */</code> comments go anywhere.
        </li>
        <li>
          Every argument is named: <code>Text(child: "Hi")</code>, never <code>Text("Hi")</code>.
        </li>
      </ul>
    </>
  );
}

function Data() {
  return (
    <>
      <h1>Data</h1>
      <p className="intro">
        A page says what it reads, what type it is and where it comes from. Nothing is read without being declared: a name the
        page didn't import is an error that says which import to add.
      </p>
      <Code>{`
usingServer(
  stores<Store[]>(src: Tenant.stores(city: query.city)),
  weather<Json>(src: Http(url: "https://api.example.com/w?city={city}", params: [Param(name: "city", value: query.city)]), select: "data"),
)`}</Code>
      <h2>An entry</h2>
      <p>
        Each entry is <code>name&lt;Type&gt;(src: …)</code>:
      </p>
      <ul>
        <li>
          The name is how the page reads it: <code>stores.length</code>, <code>weather.temp</code>.
        </li>
        <li>
          The type is what it is. For another API it's what the page reads it as: one of the provider's types, or{" "}
          <code>Json</code> for any shape. <code>Type[]</code> is a list of them.
        </li>
        <li>
          <code>select: "results.0"</code> keeps one part of the answer.
        </li>
      </ul>
      <h2>Where a parameter comes from</h2>
      <table>
        <thead>
          <tr>
            <th>Write</th>
            <th>For</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>route.x</code>
            </td>
            <td>
              a <code>$x</code> in the page's path
            </td>
          </tr>
          <tr>
            <td>
              <code>query.x</code>
            </td>
            <td>
              <code>?x=</code> in the address (declared with the route's <code>search</code>)
            </td>
          </tr>
          <tr>
            <td>
              <code>dish.store_id</code>
            </td>
            <td>a field of an entry above it</td>
          </tr>
          <tr>
            <td>
              <code>"en"</code>, <code>20</code>
            </td>
            <td>a value</td>
          </tr>
        </tbody>
      </table>
      <h2>Server or client</h2>
      <p>
        <code>usingServer</code> data is fetched by the website's server before the page is sent, so the page arrives with it,
        and its head (<code>seo</code>) can read it. <code>usingClient</code> data is fetched by the browser once the page is
        showing: use it for anything about the signed-in visitor, which only the browser can ask for. A server entry can't read a
        client one, because the server fetches first. The Flutter app fetches both when the page opens.
      </p>
      <h2>Only what the page reads</h2>
      <p>
        On a website, each server entry goes to the browser with only the fields the page reads. A list of stores shown by name
        sends names, and the rest of each record never leaves the server.
      </p>
      <h2>Another API</h2>
      <Code>{`
usingServer(
  stock<Json>(src: Http(url: "https://stock.example.com/{sku}", secret: "STOCK_KEY", params: [Param(name: "sku", value: query.sku)])),
)`}</Code>
      <p>
        <code>Http</code> takes an https address with <code>{"{placeholders}"}</code>, filled from <code>params</code>.{" "}
        <code>secret</code> names one of the website's environment variables. It's sent as a bearer token (or in{" "}
        <code>header</code>) by the website's server only, and never reaches the browser.
      </p>
      <h2>Pages of a list</h2>
      <Code>{`
usingClient(
  posts<Json[]>(src: Http(url: "https://api.example.com/posts"), select: "items", pages: Pages(param: "page", size: 20)),
  notes<Json[]>(src: Http(url: "https://api.example.com/notes"), select: "data", pages: Pages(param: "cursor", next: "meta.next")),
)`}</Code>
      <p>
        <code>pages</code> fetches a <code>usingClient</code> list a page at a time, and <code>LoadMore(data: "posts")</code>{" "}
        adds the next page to its end. By number, <code>param</code> counts up from <code>start</code> (1) in the query until a
        page has fewer than <code>size</code> items. By cursor, each next page is asked with the answer's value at{" "}
        <code>next</code> until there is none. <code>imports.posts.more</code> says whether there's another page, and{" "}
        <code>imports.posts.loadingMore</code> whether one is coming.
      </p>
    </>
  );
}

function Routes() {
  return (
    <>
      <h1>Routes and SEO</h1>
      <Code>{`Page(name: "Stores", route: Route(path: "/stores", search: Search(city: String(default: ""), page: Number(default: 1))))`}</Code>
      <ul>
        <li>
          <code>path</code> is where the page lives. Each <code>$param</code> in it is read as <code>route.param</code>.
        </li>
        <li>
          <code>search</code> declares its search params, <code>?city=</code> in its address. Each is a <code>String</code>,{" "}
          <code>Number</code> or <code>Bool</code> with an optional default. A <code>query.x</code> the route doesn't declare is a
          mistake, and one the address leaves out is its default.
        </li>
        <li>
          <code>Navigate(to: "/stores", search: Search(city: state.city, page: 2))</code> opens it with them.
        </li>
      </ul>
      <p>
        A page's id is its file name: <code>pages/stores.duet</code> is <code>stores</code>. Without a route, a page is at{" "}
        <code>/&lt;id&gt;</code>, and <code>home</code> is at <code>/</code>.
      </p>
      <h2>SEO</h2>
      <Code>{`seo: Seo(title: "\${dish.name} | \${store.name}", description: dish.description, image: dish.image_url, schema: Schema.product(of: dish))`}</Code>
      <ul>
        <li>
          <code>title</code>, <code>description</code> and <code>image</code> are expressions over the page's server data.
        </li>
        <li>
          <code>schema</code> adds schema.org structured data: <code>Schema.product(of:)</code> or{" "}
          <code>Schema.restaurant(of:)</code>.
        </li>
        <li>
          <code>sitemap: false</code> leaves the page out of <code>sitemap.xml</code>. A page with <code>$params</code> is at many
          addresses, so it's never listed.
        </li>
        <li>
          <code>index: false</code> asks search engines not to index it, and leaves it out of the sitemap too.
        </li>
        <li>
          The website has a <code>sitemap.xml</code> once it knows its address: <code>"site": {"{"} "url": "https://…" {"}"}</code>{" "}
          in <code>duet.json</code>. Without one it has only a <code>robots.txt</code>.
        </li>
      </ul>
    </>
  );
}

function Components() {
  return (
    <>
      <h1>Components</h1>
      <p className="intro">
        A component is a piece of interface a project uses on several pages. It lives in <code>components/&lt;Name&gt;.duet</code>{" "}
        and is placed by its name, like any widget: <code>DishCard(product: dish)</code>.
      </p>
      <Code title="components/DishCard.duet">{`
Component(id: "acme/dish-card", name: "DishCard", kind: Kind.section, description: "A dish, passed in.")

Options(
  product<Product>(required: true),
  title: String(label: "Title", maxLength: 40, default: "Today's pick"),
  featured: Bool(label: "Featured", default: false),
  onTap: Action(label: "When tapped"),
)

State(
  expanded: Bool(default: false),
)

Build(
  Column(gap: Space.sm, children: [
    Text(child: options.title, color: Color.textMuted),
    Text(child: options.product.name, weight: FontWeight.bold),
  ])
)`}</Code>
      <p>
        A component has no route. What it shows of a page's data is passed in through a typed option, read as{" "}
        <code>options.product.name</code>. It may read the visitor's own data in its own <code>usingClient</code>, such as a
        header's cart count, and fetch data of its own there too, its parameters from its options. It's fetched where the
        component is drawn, by each one it's drawn as, and asked for again when the options it reads change.
      </p>
      <Code>{`usingClient(
  stock<Json>(src: Http(url: "https://api.example.com/stock/{sku}", params: [Param(name: "sku", value: options.sku)])),
)

Build(If(condition: imports.stock.loading, then: Spinner(), else: Text(child: "In stock: \${stock.count}")))`}</Code>
      <h2>Options</h2>
      <table>
        <thead>
          <tr>
            <th>Option</th>
            <th>Takes</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["name<Type>() / name<Type[]>()", "data: required, label"],
            ["name: String(...)", "label, maxLength, default"],
            ["name: Number(...)", "label, min, max, step, default"],
            ["name: Bool(...)", "label, default"],
            ["name: Color(...)", "label, default, allowCustom"],
            ["name: Enum(...)", "label, values, default"],
            ["name: Slot(...)", "another component placed in this one: label, kind, default"],
            ["name: Action(...)", "something a placement runs (onTap): label"],
          ].map(([option, takes]) => (
            <tr key={option}>
              <td>
                <code>{option}</code>
              </td>
              <td>{takes}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Variants</h2>
      <p>
        One layout is <code>Build(...)</code>. Several are <code>Variants(...)</code>, each with an id and, if it needs them, its
        own options:
      </p>
      <Code>{`
Variants(
  default: Variant(label: "Default", Build(
    Column(children: [Text(child: options.title)])
  )),
  compact: Variant(label: "Compact", options: Options(dense: Bool(default: true)), Build(
    Row(children: [Text(child: options.title)])
  )),
)`}</Code>
      <p>
        A placement picks one with <code>DishCard(variant: "compact")</code>. <code>defaultVariant:</code> in the header says which
        one it gets otherwise.
      </p>
    </>
  );
}

function Expressions() {
  return (
    <>
      <h1>Expressions</h1>
      <table>
        <thead>
          <tr>
            <th>Write</th>
            <th>For</th>
          </tr>
        </thead>
        <tbody>
          {[
            ['"Hello"', "text"],
            ['"${dish.name} · ${store.city}"', "text with values in it"],
            ["12, 0.5, true, null", "numbers, true or false, nothing"],
            ["[a, b, c]", "a list"],
            ["state.count + 1", "arithmetic: + - * / %"],
            ["a == b, a != b, a < b", "comparison"],
            ["a && b, a || b, !a, a ?? b", "logic, and a fallback for null"],
            ["open ? \"Close\" : \"Open\"", "a condition"],
            ["items[0], items[0].name, last(orders).total", "an item of a list, and a field of what a call gives"],
            ['{ name: "Tea", qty: 2 }', "a record"],
            ["row => row.qty * 2", "a function of each item, for map, filter, find, any, all, groupBy, sort, sum and unique"],
            ["Space.md, Color.primary", "a design token"],
          ].map(([write, means]) => (
            <tr key={write}>
              <td>
                <code>{write}</code>
              </td>
              <td>{means}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Lists and conditions</h2>
      <Code>{`
ForEach(items: stores, as: "store", child: Text(child: store.name), empty: Text(child: "No stores yet."))

If(condition: state.open, then: Text(child: "Open"), else: Text(child: "Closed"))`}</Code>
      <h2>Functions</h2>
      <p>
        Functions are lower case, their arguments in order: text (<code>replace</code>, <code>split</code>, <code>trim</code>,{" "}
        <code>padStart</code>…), numbers (<code>formatNumber</code>, <code>percent</code>, <code>round</code>…), lists (
        <code>map</code>, <code>filter</code>, <code>sort</code>, <code>sum</code>, <code>groupBy</code>, <code>unique</code>…) and
        dates (<code>now</code>, <code>today</code>, <code>formatDate</code>, <code>addDays</code>, <code>daysBetween</code>,{" "}
        <code>timeAgo</code>). Dates are ISO text. The <a href={url("/docs/reference")}>reference</a> has each, with an example.
      </p>
      <Code>{`
Text(child: formatDate(order.created_at, "EEE d MMM, HH:mm"))
Text(child: join(map(cart.items, line => line.name), ", "))
ForEach(items: sort(products, "price_cents", true), as: "product", child: Text(child: product.name))`}</Code>
      <h2>Actions</h2>
      <p>
        What a tap does is an action: <code>Navigate(to:)</code>, <code>SetState(state:, value:)</code>, <code>Toggle(state:)</code>,{" "}
        <code>ShowMessage(message:)</code>, <code>ScrollTo(id:)</code>, <code>SubmitForm(form:)</code> and more. Run several with{" "}
        <code>Actions(actions: [...])</code>. The <a href={url("/docs/reference")}>reference</a> lists them all.
      </p>
      <p>
        Beyond the page: <code>OpenUrl(url:)</code> (a web page, <code>mailto:</code>, <code>tel:</code>),{" "}
        <code>CopyText(text:)</code>, <code>Share(url:)</code> and <code>Delay(seconds:, action:)</code>. A <code>Box</code> also
        has <code>onLongPress</code>, <code>onHover</code> and <code>onAppear</code>; a <code>ScrollView</code>{" "}
        <code>onScrollEnd</code>; a <code>TextField</code> <code>onFocus</code> and <code>onBlur</code>.{" "}
        <code>Every(seconds:, onTick:)</code> and <code>Shortcut(key:, onPress:)</code> run while they're on screen, and a state
        with <code>saved: true</code> is kept between visits.
      </p>
      <Code>{`
Every(seconds: 30, onTick: Refetch(data: "orders"))
ScrollView(onScrollEnd: LoadMore(data: "posts"), child: PostList(posts: posts))
Shortcut(key: "ctrl+k", onPress: Navigate(to: "/search"))
State(theme: String(default: "light", saved: true))`}</Code>
      <h2>Light and dark</h2>
      <Code>{`Button(label: isDarkMode() ? "Light mode" : "Dark mode", onTap: ToggleDarkMode())`}</Code>
    </>
  );
}

function Cli() {
  const rows: [string, ReactNode][] = [
    ["duet new <name> [--template site|app|store|<slug>]", "Starts a project from a built-in starter or one of 25 Upskale Studio storefront templates. npm create @upskale/duet runs this."],
    ["duet check", "Parses and checks every .duet file in the project and prints file:line:col: severity: message. Exits 1 on errors."],
    ["duet test", "Runs tests/*.duet: each a Tests(name: Expect(value: …, equals: …, given: { … })) worked out with lib.duet in scope; given adds names (state, data). Expect(draws: Frame(title: \"Menu\"), shows: [\"TOP Menu\"], hides: …) draws a widget or component and checks the words it shows. Prints each check, exits 1 if any fails."],
    ["duet fmt", "Lays every .duet file out one way: a group on one line when it fits in 100 columns, else an entry per line; comments kept. --check only lists the files that would change (exit 1 if any), for CI. It never writes a file whose meaning would change."],
    ["duet build [--target web|flutter] [--out dir]", "Compiles the project. The default target is web for a project with pages, flutter for a single main.duet."],
    ["duet dev [--port 5173] [--no-editor]", "Builds the website into .duet/web, installs its packages, serves it with the editor over it (press E on the page), and rebuilds as you save. In the editor, C opens the code (Studio's code editor, with completion and checks) and K opens Claude: your own Claude Code, run in the project's folder, with duet check after each of its edits."],
    ["duet migrate [dir]", "Renames .cdsl files to .duet."],
    ["duet migrate <file>.upskale.json", "Lays out a project exported from Upskale Studio as a Duet project."],
    ["duet lsp", "The language server, over stdio, for editors."],
    ["duet version", "The CLI's version, and the compiler's."],
  ];
  return (
    <>
      <h1>The CLI</h1>
      <p className="intro">
        Every command finds its project by walking up from the current folder to the nearest <code>duet.json</code>.
      </p>
      <table>
        <thead>
          <tr>
            <th>Command</th>
            <th>Does</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([command, does]) => (
            <tr key={command}>
              <td>
                <code>{command}</code>
              </td>
              <td>{does}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Browse the <a href={url("/templates")}>storefront template gallery</a>. For example,{" "}
        <code>duet new my-bakery --template maison-crumb</code> creates the Maison Crumb project. Storefront
        templates start on sample data; set <code>providers.upskale.api</code> in <code>duet.json</code> to connect a
        business.
      </p>
      <h2>duet.json</h2>
      <Code lang="json">{`
{
  "name": "my-shop",
  "description": "Our storefront",
  "entry": "home",
  "theme": { "colors": { "primary": "#0f766e" } },
  "transitions": { "cart": "slideUp" },
  "site": { "url": "https://shop.example.com" },
  "providers": { "upskale": { "api": "https://api.example.com" } }
}`}</Code>
      <table>
        <thead>
          <tr>
            <th>Field</th>
            <th>Is</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["name", "the project's name; its folder's by default"],
            ["entry", "the page the app opens on, by id; home, or else the first page"],
            ["theme", "colours, fonts, sizes, the icon library, the page transition and the breakpoints (tablet, desktop)"],
            ["transitions", "pages' own transitions, by page id"],
            ["site", "the website's address, head and structured data"],
            ["providers", "data sources beyond Http (see Providers)"],
          ].map(([field, is]) => (
            <tr key={field}>
              <td>
                <code>{field}</code>
              </td>
              <td>{is}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>In CI</h2>
      <Code lang="sh">{`$ npx duet fmt --check && npx duet check && npx duet test && npx duet build --target web`}</Code>
    </>
  );
}

function Targets() {
  return (
    <>
      <h1>Targets</h1>
      <h2>web</h2>
      <p>
        <code>duet build --target web</code> writes a <a href="https://tanstack.com/start">TanStack Start</a> project in{" "}
        <code>dist/web</code>: one route per page, server-rendered, with each page's head, a <code>robots.txt</code>, and a{" "}
        <code>sitemap.xml</code> when <code>duet.json</code> gives the site's <code>url</code>. Only the
        widgets and packages the pages use are included.
      </p>
      <Code lang="sh">{`$ cd dist/web
$ npm install
$ npm run build     # one self-contained server bundle
$ npm start         # node server.mjs`}</Code>
      <h2>flutter</h2>
      <p>
        <code>duet build --target flutter</code> writes a Flutter project in <code>dist/flutter</code>: a <code>pubspec.yaml</code>,
        the pages and components as Dart, and the runtime they share.
      </p>
      <Code lang="sh">{`$ cd dist/flutter
$ flutter create .   # adds the platform folders, once
$ flutter run`}</Code>
      <div className="note">
        <p>
          The output is regenerated on every build, so edit the <code>.duet</code> files, not the output. <code>duet build</code>{" "}
          only ever clears a folder it made itself.
        </p>
      </div>
    </>
  );
}

function Providers() {
  return (
    <>
      <h1>Providers</h1>
      <p className="intro">
        Core Duet reads any API through <code>Http(...)</code>. A provider adds named sources with known types, which the checker
        holds pages to.
      </p>
      <h2>Upskale</h2>
      <p>
        The <code>upskale</code> provider reads an <a href="https://upskalelabs.dev">Upskale</a> business's API: its stores, menus,
        products and orders (<code>Tenant.…</code>), and the visitor's own cart, location, checkout and session (
        <code>Client.…</code>). It also brings the storefront components.
      </p>
      <Code lang="json">{`{ "providers": { "upskale": { "api": "https://api.example.com", "store": "green-basket" } } }`}</Code>
      <p>
        Leave <code>api</code> empty and the project runs on sample data. <code>store</code> pins an app to one store; without it,
        the app opens on a store picker.
      </p>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Type</th>
          </tr>
        </thead>
        <tbody>
          {[
            ["Tenant.store(store:)", "Store"],
            ["Tenant.menu(store:)", "Menu"],
            ["Tenant.stores(q:, city:, cuisine:, limit:)", "Store[]"],
            ["Tenant.product(id:)", "Product"],
            ["Tenant.products(store:, category_id:, limit:)", "Product[]"],
            ["Tenant.categories(store:)", "Category[]"],
            ["Tenant.reviews(store:, limit:)", "OrderReview[]"],
            ["Tenant.me()", "Me (signed in, client only)"],
            ["Tenant.history(limit:)", "Order[] (signed in, client only)"],
            ["Client.cart()", "Cart"],
            ["Client.store()", "Store"],
            ["Client.checkout()", "ClientCheckout"],
            ["Client.session()", "Session"],
          ].map(([source, type]) => (
            <tr key={source}>
              <td>
                <code>{source}</code>
              </td>
              <td>
                <code>{type}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Signed-in sources are the visitor's own, so only the browser or the app can ask for them, and they go in{" "}
        <code>usingClient</code>.
      </p>
      <h2>Your own sign-in</h2>
      <p>
        The <code>auth</code> provider signs visitors in with your own API, in place of a shop's: <code>SignIn</code>,{" "}
        <code>SignUp</code> and <code>SignOut</code> go to it, <code>Client.session()</code> says who's signed in, and an{" "}
        <code>Http(…, auth: true)</code> import is sent with their token.
      </p>
      <Code lang="json">{`{
  "providers": {
    "auth": {
      "signIn": "https://api.example.com/auth/login",
      "signUp": "https://api.example.com/auth/register",
      "me": "https://api.example.com/me",
      "signOut": "https://api.example.com/auth/logout",
      "token": "token",
      "user": "user"
    }
  }
}`}</Code>
      <Code>{`usingClient(
  session<Session>(src: Client.session()),
  notes<Json[]>(src: Http(url: "https://api.example.com/notes", auth: true)),
)

If(condition: session.signed_in, then: Text(child: "Hello \${session.user.name}"), else:
  Form(id: "login", onSubmit: SignIn(), child: Column(children: [
    TextField(name: "email", label: "Email"),
    TextField(name: "password", label: "Password", type: InputType.password),
    SubmitButton(label: "Sign in"),
    If(condition: session.error != null, then: Text(child: session.error)),
  ])))`}</Code>
      <ul>
        <li>
          <code>signIn</code> is posted <code>{"{ email, password }"}</code> (<code>signUp</code> the same, with{" "}
          <code>name</code>). The answer's <code>token</code> (or the path you name) is the session, and <code>user</code> is who
          it's for. Without <code>user</code>, <code>me</code> is asked, with the token as <code>Authorization: Bearer</code>.
        </li>
        <li>
          On a website, the site's own server signs in (<code>/studio-auth/…</code>) and keeps the token in an HttpOnly cookie,
          so no page script can read it. It sends the token with <code>auth: true</code> imports, on the server too. The apps
          keep it in the device's secure storage.
        </li>
        <li>
          The website draws a page signed out on the server, then as the visitor once their session is known. Signing in or out
          asks every import again.
        </li>
      </ul>
      <h2>Writing a provider</h2>
      <p>
        Providers are compiled into the CLI for now. Upskale's is the model for one: its sources, their parameters and the types
        they answer with. If you'd like to add one for your API, <a href={GITHUB + "/issues"}>open an issue</a> describing it.
      </p>
    </>
  );
}

function Editors() {
  return (
    <>
      <h1>Editor support</h1>
      <h2>VS Code</h2>
      <p>
        Install <strong>Duet</strong> (<code>upskale.duet</code>) from the Visual Studio Marketplace, or from Open VSX for VSCodium
        and Cursor. It brings:
      </p>
      <ul>
        <li>highlighting for blocks, widgets, parameters, typed data, tokens and interpolation;</li>
        <li>
          the checker's diagnostics as you type, across the project, the same ones <code>duet check</code> gives;
        </li>
        <li>completion of widgets, actions, functions, a call's parameters (required ones first) and a token family's values;</li>
        <li>hover with a widget's parameters and their types;</li>
        <li>
          snippets (<code>page</code>, <code>component</code>, <code>server</code>, <code>client</code>, <code>state</code>,{" "}
          <code>foreach</code>), and commands to check, build, run the dev server and migrate;
        </li>
        <li>
          validation of <code>duet.json</code>.
        </li>
      </ul>
      <p>
        The extension ships with <code>duet</code> inside. In a project that installed <code>@upskale/duet</code>, it uses that
        copy instead, so the editor and the build always agree. The <code>duet.path</code> setting overrides both.
      </p>
      <h2>Any other editor</h2>
      <p>
        <code>duet lsp</code> is a Language Server Protocol server over stdio. Point your editor's LSP client at it for files
        ending in <code>.duet</code>. In Neovim:
      </p>
      <Code lang="lua">{`
vim.filetype.add({ extension = { duet = "duet" } })
vim.lsp.start({ name = "duet", cmd = { "duet", "lsp" }, root_dir = vim.fs.root(0, { "duet.json" }) })`}</Code>
    </>
  );
}

function Migrating() {
  return (
    <>
      <h1>Migrating from CDSL</h1>
      <p className="intro">
        Duet was CDSL, the language Upskale Studio projects were written in. The language is the same; the name and the file
        extension changed.
      </p>
      <h2>.duet files</h2>
      <Code lang="sh">{`$ duet migrate
pages/home.cdsl → pages/home.duet
components/Header.cdsl → components/Header.duet`}</Code>
      <h2>A Studio project</h2>
      <p>
        In Studio, download the project (it saves as <code>&lt;name&gt;.upskale.json</code>), then:
      </p>
      <Code lang="sh">{`$ duet migrate my-shop.upskale.json
$ cd my-shop
$ duet check`}</Code>
      <p>
        Its pages, components and shell become files, and its theme, transitions and store go into <code>duet.json</code>. A
        project converted to Dart in Studio has no Duet sources left, and can't be migrated.
      </p>
    </>
  );
}

function Contributing() {
  return (
    <>
      <h1>Contributing</h1>
      <p className="intro">
        Duet is MIT licensed and developed in the open at <a href={GITHUB}>{GITHUB.replace("https://", "")}</a>.
      </p>
      <h2>The repository</h2>
      <Code lang="tree">{`
cmd/duet/         the CLI
cdsl/             lexer, parser and checker
registry/         the widgets, functions and tokens the checker knows
pagedata/         a page's route, data and SEO
dart/, flutter/   the Flutter compiler and its runtime
web/              the website compiler and its React runtime
testdata/golden/  the parity cases
editors/vscode/   the VS Code extension
site/             this site`}</Code>
      <h2>Tests</h2>
      <Code lang="sh">{`$ go test ./...`}</Code>
      <p>
        The golden cases in <code>testdata/golden</code> are the exact output of Upskale Studio's in-browser compiler for 360
        projects. The Go compiler must reproduce every file byte for byte, and every diagnostic exactly. A change to what a
        compiler writes changes both, with the cases regenerated in the same change.
      </p>
      <h2>Sending a change</h2>
      <ul>
        <li>Open an issue first for anything bigger than a fix, so the design can be agreed before the code.</li>
        <li>
          Sign off your commits (<code>git commit -s</code>): the Developer Certificate of Origin, no CLA.
        </li>
        <li>
          Run <code>gofmt</code>, <code>go vet ./...</code> and <code>go test ./...</code> before you push.
        </li>
      </ul>
    </>
  );
}

export const DOC_PAGES: Record<string, () => ReactNode> = {
  "/docs": Intro,
  "/docs/getting-started": GettingStarted,
  "/docs/language": Language,
  "/docs/data": Data,
  "/docs/routes": Routes,
  "/docs/components": Components,
  "/docs/expressions": Expressions,
  "/docs/cli": Cli,
  "/docs/targets": Targets,
  "/docs/providers": Providers,
  "/docs/editors": Editors,
  "/docs/migrating": Migrating,
  "/docs/contributing": Contributing,
};
