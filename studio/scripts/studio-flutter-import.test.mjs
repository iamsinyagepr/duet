import test from "node:test";
import assert from "node:assert/strict";
import { loadStudioModule } from "./studio-dart-modules.mjs";

const { importFlutter, formatImportNotes } = loadStudioModule("flutterImport");
const { checkWorkspace, formatProblems } = loadStudioModule("claudeWorkspace");
const { withTheme } = loadStudioModule("flutterTheme");

const fileOf = (result, path) => result.files.find((file) => file.path === path)?.content;

/** The import, then Studio's own checker over what it wrote. */
function importAndCheck(files, config) {
  const result = importFlutter(files, { config });
  // What it wrote, with the theme it grew (config.json).
  const written = result.theme ? [...result.files, { path: "config.json", content: JSON.stringify(withTheme(config, result.theme)) }] : result.files;
  const problems = checkWorkspace(written);
  return { result, problems };
}

const APP = `
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

final router = GoRouter(routes: [
  GoRoute(path: '/', builder: (context, state) => const HomePage()),
  GoRoute(path: '/about', builder: (context, state) => const AboutPage()),
]);

class BakeryApp extends StatelessWidget {
  const BakeryApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp.router(routerConfig: router);
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});
  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  int _count = 0;
  String _query = '';
  bool _open = false;

  void _increment() {
    setState(() {
      _count++;
    });
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Crumb')),
      body: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 48),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 16,
          children: [
            Text('Hello from Flutter', style: theme.textTheme.headlineMedium),
            Text('Clicked $_count times', style: TextStyle(color: theme.colorScheme.onSurfaceVariant)),
            TextField(
              decoration: const InputDecoration(labelText: 'Search', hintText: 'Croissants'),
              onChanged: (value) => setState(() => _query = value),
            ),
            if (_query.isNotEmpty) Text('Searching for $_query'),
            SwitchListTile(title: const Text('Open now'), value: _open, onChanged: (v) => setState(() => _open = v)),
            Row(children: [
              ElevatedButton(onPressed: _increment, child: const Text('Add one')),
              const SizedBox(width: 8),
              OutlinedButton(onPressed: () => context.go('/about'), child: const Text('About')),
            ]),
            const DishCard(title: 'Sourdough', price: 450),
          ],
        ),
      ),
    );
  }
}

class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Padding(
        padding: const EdgeInsets.all(16),
        child: Text('Baked daily.', style: Theme.of(context).textTheme.bodyLarge),
      ),
    );
  }
}

class DishCard extends StatelessWidget {
  const DishCard({super.key, required this.title, this.price = 0, this.onTap});
  final String title;
  final int price;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(8),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Theme.of(context).colorScheme.outline),
      ),
      child: Column(children: [
        Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
        Text('\${price / 100}'),
      ]),
    );
  }
}
`;

test("a Flutter app becomes a Duet project that Studio's checker passes", () => {
  const { result, problems } = importAndCheck([{ path: "lib/main.dart", content: APP }]);
  assert.equal(formatImportNotes(result.notes.filter((note) => note.severity === "refused")), "");
  assert.ok(result.ok);
  assert.equal(formatProblems(problems), "");
  assert.deepEqual(JSON.parse(fileOf(result, "pages.json")), [
    { id: "home", name: "Home", path: "/", entry: true },
    { id: "about", name: "About", path: "/about" },
  ]);
  const home = fileOf(result, "pages/home.duet");
  assert.match(home, /count: Number\(default: 0\)/);
  assert.match(home, /query: String\(default: ""\)/);
  assert.match(home, /SetState\(\s*state: "count",\s*value: state\.count \+ 1\s*\)/);
  assert.match(home, /Navigate\(to: "\/about"\)/);
  assert.match(home, /TextField\(\s*state: "query"/);
  assert.match(home, /gap: Space\.md/);
  assert.match(home, /If\(\s*condition: !isEmpty\(state\.query\)/);
  assert.match(home, /DishCard\(\s*title: "Sourdough",\s*price: 450\s*\)/);
  const card = fileOf(result, "components/DishCard.duet");
  assert.match(card, /title: String\(label: "Title", maxLength: 200, default: ""\)/);
  assert.match(card, /radius: Radius\.lg/);
  // colorScheme.outline is Material's own role, worked out from the project's primary.
  assert.match(card, /Border\(\s*width: 1,\s*color: Color\.outline\s*\)/);
  assert.match(result.theme.colors.outline, /^#[0-9a-f]{6}$/);
});

test("what Duet can't say is refused, with where and what to write instead", () => {
  const { result } = importFlutter
    ? { result: importFlutter([
        {
          path: "lib/home_page.dart",
          content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Text('Hi', style: TextStyle(color: Colors.notAColor)),
      CustomPaint(painter: MyPainter()),
      Dismissible(key: Key('a'), child: Text('Swipe me')),
      ElevatedButton(onPressed: () => Navigator.pop(context), child: Text('Back')),
    ]);
  }
}
`,
        },
      ]) }
    : {};
  assert.equal(result.ok, false);
  const text = formatImportNotes(result.notes);
  assert.match(text, /lib\/home_page\.dart:6:\d+: refused: Colors\.notAColor isn't one of Flutter's colours/);
  assert.match(text, /lib\/home_page\.dart:7:\d+: refused: A CustomPaint becomes an SVG picture of a fixed size/);
  assert.match(text, /lib\/home_page\.dart:8:\d+: refused: Dismissible needs onDismissed/);
  // The page is still written, so the rest of the work isn't lost; going back is Duet's own.
  assert.match(fileOf(result, "pages/home.duet"), /onTap: GoBack\(\)/);
  assert.doesNotMatch(text, /:9:/);
});

test("a see-through colour stays see-through (#rrggbbaa); any size is exact", () => {
  const result = importFlutter([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return Card(
      child: Container(
        color: colors.primary.withOpacity(0.1),
        child: Text('Hi', style: TextStyle(fontSize: 18, color: Colors.black54, backgroundColor: const Color(0x80000000))),
      ),
    );
  }
}
`,
    },
  ]);
  assert.ok(result.ok, formatImportNotes(result.notes));
  const text = formatImportNotes(result.notes);
  assert.equal(text, "");
  const home = fileOf(result, "pages/home.duet");
  assert.match(home, /background: Color\.primary10/);
  assert.match(home, /size: FontSize\.f18/);
  assert.deepEqual(JSON.parse(JSON.stringify(result.theme.fontSizes)), { f18: 18 });
  // The project's primary (#00d2a6) at 10%; Colors.black54 is Flutter's 0x8A000000.
  assert.deepEqual(JSON.parse(JSON.stringify(result.theme.colors)), { primary10: "#00d2a61a", black54: "#0000008a", c00000080: "#00000080" });
});

test("lists: map, for, ListView.builder and GridView.count become ForEach and Grid", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/menu_page.dart",
      content: `
class MenuPage extends StatefulWidget {
  @override
  State<MenuPage> createState() => _MenuPageState();
}
class _MenuPageState extends State<MenuPage> {
  List<String> _items = ['Bread', 'Cake'];
  @override
  Widget build(BuildContext context) {
    return Column(children: [
      ..._items.map((item) => Text(item)),
      for (final item in _items) Text(item.toUpperCase()),
      ListView.builder(
        shrinkWrap: true,
        itemCount: _items.length,
        itemBuilder: (context, index) => ListTile(title: Text(_items[index]), onTap: () => setState(() => _items.removeAt(index))),
      ),
      GridView.count(crossAxisCount: 2, mainAxisSpacing: 8, crossAxisSpacing: 8, children: [Text('a'), Text('b')]),
    ]);
  }
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes.filter((note) => note.severity === "refused")), "");
  assert.equal(formatProblems(problems), "");
  // The only page, with no routes, is the home page.
  const menu = fileOf(result, "pages/home.duet");
  assert.match(menu, /ForEach\(\s*items: state\.items,\s*as: "item",\s*child: Text\(child: item\)\s*\)/);
  assert.match(menu, /upper\(item\)/);
  assert.match(menu, /RemoveAt\(\s*state: "items",\s*index: index\s*\)/);
  assert.match(menu, /Grid\(\s*cols: 2,\s*gap: Space\.sm/);
});

test("private helper widgets and ones with IconData or Widget fields are written in place", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final isWide = MediaQuery.of(context).size.width >= 1024;
    return Column(children: [
      _Feature(icon: Icons.access_time, title: 'Baked at 5am'),
      Section(child: Text('Inside'), title: 'Hours'),
      if (isWide) ...[Text('Wide'), Text('Screen')],
    ]);
  }
}
class _Feature extends StatelessWidget {
  const _Feature({required this.icon, required this.title});
  final IconData icon;
  final String title;
  @override
  Widget build(BuildContext context) => Row(children: [Icon(icon), Text(title)]);
}
class Section extends StatelessWidget {
  const Section({super.key, required this.title, required this.child});
  final String title;
  final Widget child;
  @override
  Widget build(BuildContext context) => Column(children: [Text(widget.title), child]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  assert.equal(fileOf(result, "components/Feature.duet"), undefined);
  const home = fileOf(result, "pages/home.duet");
  assert.match(home, /Icon\(name: Icons\.clock\)/);
  assert.match(home, /Text\(child: "Hours"\)/);
  assert.match(home, /Text\(child: "Inside"\)/);
  assert.match(home, /If\(\s*condition: isDesktop\(\),\s*then: Column\(/);
});

test("chips, a counted Badge and a validated Form convert, with what changed said", () => {
  const result = importFlutter([
    {
      path: "lib/contact_page.dart",
      content: `
class ContactPage extends StatefulWidget {
  @override
  State<ContactPage> createState() => _ContactPageState();
}
class _ContactPageState extends State<ContactPage> {
  final _formKey = GlobalKey<FormState>();
  String _name = '';
  bool _sent = false;
  int _count = 0;
  void _submit() {
    if (_formKey.currentState!.validate()) {
      setState(() => _sent = true);
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Thanks!')));
    }
  }
  @override
  Widget build(BuildContext context) {
    return Form(
      key: _formKey,
      child: Column(children: [
        TextFormField(
          decoration: const InputDecoration(labelText: 'Name'),
          onChanged: (v) => setState(() => _name = v),
          validator: (v) => v == null || v.isEmpty ? 'Required' : null,
        ),
        ChoiceChip(label: Text('Hot'), selected: _sent, onSelected: (_) => setState(() => _sent = !_sent)),
        Badge.count(count: _count, child: Icon(Icons.shopping_cart)),
        FilledButton(onPressed: _submit, child: Text('Send')),
      ]),
    );
  }
}
`,
    },
  ]);
  assert.ok(result.ok, formatImportNotes(result.notes));
  const text = formatImportNotes(result.notes);
  // The form is Duet's: nothing approximated about validate().
  assert.doesNotMatch(text, /validate\(\)/);
  // A chip is drawn as Material 3's: nothing to say about it.
  assert.doesNotMatch(text, /ChoiceChip/);
  const page = fileOf(result, "pages/contact.duet") ?? fileOf(result, "pages/home.duet");
  assert.match(page, /error: state\.name == null \|\| isEmpty\(state\.name\) \? "Required" : ""/);
  assert.match(page, /Toggle\(state: "sent"\)/);
  assert.match(page, /Form\(\s*id: "formKey",\s*onSubmit: Actions\(\s*actions: \[\s*SetState\(\s*state: "sent",\s*value: true\s*\),\s*ShowMessage\(message: "Thanks!"\)/);
  assert.match(page, /onTap: SubmitForm\(form: "formKey"\)/);
});

const { build } = await import("esbuild");
const tools = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      (await build({ entryPoints: ["src/cli/studioMcp.ts"], bundle: true, write: false, format: "esm", platform: "node", logLevel: "silent" })).outputFiles[0].text,
    ).toString("base64")
);

const existing = [
  { path: "pages.json", content: JSON.stringify([{ id: "home", name: "Home", path: "/", entry: true }, { id: "faq", name: "FAQ", path: "/faq" }]) },
  { path: "pages/home.duet", content: 'Page(name: "Home", route: Route(path: "/"), seo: Seo(title: "Home"))\n\nBuild(\n  Text(child: "Old home")\n)\n' },
  { path: "pages/faq.duet", content: 'Page(name: "FAQ", route: Route(path: "/faq"), seo: Seo(title: "FAQ"))\n\nBuild(\n  Text(child: "Questions")\n)\n' },
];
const flutterAbout = {
  path: "flutter/lib/main.dart",
  content: `
final router = GoRouter(routes: [GoRoute(path: '/about', builder: (context, state) => const AboutPage())]);
class AboutPage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Text('About us');
}
`,
};

test("import_flutter adds the Flutter app's pages to the project's, keeps its entry, and removes flutter/", () => {
  const outcome = tools.importFlutterTool([...existing, flutterAbout], "add");
  assert.ok(outcome.ok, outcome.text);
  const manifest = JSON.parse(outcome.write.find((file) => file.path === "pages.json").content);
  assert.deepEqual(manifest.map((page) => [page.id, page.path, Boolean(page.entry)]), [["home", "/", true], ["faq", "/faq", false], ["about", "/about", false]]);
  assert.ok(outcome.write.some((file) => file.path === "pages/about.duet"));
  assert.deepEqual(outcome.remove, ["flutter/lib/main.dart"]);
  assert.match(outcome.text, /Imported 1 page \(pages\/about\.duet\)/);
});

test("import_flutter replace makes them the only pages; what's refused writes nothing", () => {
  const replaced = tools.importFlutterTool([...existing, flutterAbout], "replace");
  assert.ok(replaced.ok, replaced.text);
  assert.deepEqual(replaced.remove.sort(), ["flutter/lib/main.dart", "pages/faq.duet", "pages/home.duet"]);
  const refused = tools.importFlutterTool([...existing, { path: "flutter/lib/main.dart", content: flutterAbout.content.replace("Text('About us')", "Text('x', style: TextStyle(color: Colors.notAColor))") }]);
  assert.equal(refused.ok, false);
  assert.deepEqual(refused.write, []);
  assert.match(refused.text, /Nothing was written[\s\S]*flutter\/lib\/main\.dart:5:\d+: refused: Colors\.notAColor/);
  assert.equal(tools.importFlutterTool(existing).ok, false);
  assert.ok(tools.STUDIO_TOOLS.some((tool) => tool.name === "import_flutter"));
});

test("store data: FutureBuilder over Tenant, Client reads, route params, typed fields, Shop actions", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/main.dart",
      content: `
final router = GoRouter(routes: [
  GoRoute(path: '/stores/:storeId', builder: (context, state) => MenuPage(storeId: state.pathParameters['storeId']!)),
]);
class MenuPage extends StatelessWidget {
  const MenuPage({super.key, required this.storeId});
  final String storeId;
  @override
  Widget build(BuildContext context) {
    final cart = Client.cart();
    return FutureBuilder<Menu>(
      future: Tenant.menu(store: storeId),
      builder: (context, snapshot) {
        if (!snapshot.hasData) return const CircularProgressIndicator();
        final menu = snapshot.data!;
        return Column(children: [
          Text(menu.store.name),
          Text('\${cart.count} in your cart'),
          for (final category in menu.categories)
            Column(children: category.products.where((p) => p.isAvailable).map((p) => Tile(product: p)).toList()),
        ]);
      },
    );
  }
}
class Tile extends StatelessWidget {
  const Tile({super.key, required this.product});
  final Product product;
  @override
  Widget build(BuildContext context) => Row(children: [
    Text(formatMoney(product.displayPriceCents)),
    TextButton(onPressed: product.isAvailable ? () => Shop.addToCart(product: product, quantity: 1) : null, child: Text('Add')),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes.filter((note) => note.severity === "refused")), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/menu.duet");
  assert.match(page, /route: Route\(path: "\/stores\/\$storeId"\)/);
  assert.match(page, /usingServer\(\n  menu<Menu>\(src: Tenant\.menu\(store: route\.storeId\)\),\n\)/);
  assert.match(page, /usingClient\(\n  cart<Cart>\(src: Client\.cart\(\)\),\n\)/);
  assert.match(page, /filter\(\s*category\.products,\s*p => p\.is_available\s*\)/);
  assert.match(result.notes.map((note) => note.message).join("\n"), /loading and error branches/);
  const tile = fileOf(result, "components/Tile.duet");
  assert.match(tile, /product<Product>\(required: true\)/);
  assert.match(tile, /formatMoney\(options\.product\.display_price_cents\)/);
  assert.match(tile, /AddToCart\(\s*product: options\.product,\s*quantity: 1\s*\),\s*disabled: !\(options\.product\.is_available\)/);
});

test("data mistakes are refused with the right names: unknown fields, Tenant in a component, wrong params", () => {
  const result = importFlutter([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return FutureBuilder(
      future: Tenant.products(shop: 'x'),
      builder: (context, snapshot) => Text(snapshot.data!.title),
    );
  }
}
class Card2 extends StatelessWidget {
  const Card2({super.key, required this.product});
  final Product product;
  @override
  Widget build(BuildContext context) => Column(children: [Text(product.price), FutureBuilder(future: Tenant.store(store: 'x'), builder: (context, s) => Text('x'))]);
}
`,
    },
  ]);
  const text = formatImportNotes(result.notes);
  assert.match(text, /Tenant\.products has no parameter shop: it takes store, category_id, limit/);
  assert.match(text, /Card2 loads Tenant data: load it in the page/);
  assert.match(text, /Product has no field price\. Its fields: id, store_id/);
});

test("styles: Flutter's colours and sizes become the project's tokens, ThemeData its theme", () => {
  const { result, problems } = importAndCheck(
    [
      {
        path: "lib/main.dart",
        content: `
class App extends StatelessWidget {
  Widget build(BuildContext context) => MaterialApp(
    theme: ThemeData(colorScheme: ColorScheme.light(primary: Color(0xFF6D4C41), secondary: Colors.amber.shade700), scaffoldBackgroundColor: Color(0xFFFFF8F0)),
    darkTheme: ThemeData(colorScheme: ColorScheme.dark(primary: Colors.brown.shade300)),
    themeMode: ThemeMode.system,
    home: const HomePage(),
  );
}
class HomePage extends StatelessWidget {
  Widget build(BuildContext context) => Column(spacing: 12, children: [
    Container(padding: EdgeInsets.all(16), decoration: BoxDecoration(color: Colors.red[700], borderRadius: BorderRadius.circular(12)), child: Text('A', style: TextStyle(color: Theme.of(context).colorScheme.secondary))),
    Container(color: Color(0xFFD32F2F), height: 4),
    Container(color: Color.fromRGBO(211, 47, 47, 1), height: 4),
    Icon(Icons.star, size: 28, color: Colors.amberAccent),
    Container(padding: EdgeInsets.all(20), child: Text('B')),
  ]);
}
`,
      },
    ],
    { colors: {}, spacing: { gutter: 12 }, radii: {}, fontSizes: {}, iconSizes: {}, iconLibrary: "material" },
  );
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const home = fileOf(result, "pages/home.duet");
  // The project's own token for 12; a built-in one for 16; numbers for padding no token has.
  assert.match(home, /gap: Space\.gutter/);
  assert.match(home, /padding: Space\.md/);
  assert.match(home, /Insets\(\s*x: 20,\s*y: 20\s*\)/);
  // One colour, written three ways, is one token.
  assert.equal(home.match(/Color\.red700/g).length, 3);
  assert.match(home, /color: Color\.secondary/);
  assert.match(home, /size: Size\.i28/);
  assert.deepEqual(JSON.parse(JSON.stringify(result.theme)), {
    colors: { primary: "#6d4c41", secondary: "#ffa000", background: "#fff8f0", red700: "#d32f2f", amberAccent: "#ffd740" },
    darkColors: { primary: "#a1887f" },
    themeMode: "system",
    radii: { r12: 12 },
    iconSizes: { i28: 28 },
  });
});

test("past 24 tokens of its own, a family's values are the nearest, said", () => {
  const sizes = Array.from({ length: 26 }, (_, i) => 101 + i);
  const { result } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `class HomePage extends StatelessWidget {
  Widget build(BuildContext context) => Column(children: [${sizes.map((n) => `SizedBox(height: 1, child: Text('x', style: TextStyle(fontSize: ${n})))`).join(", ")}]);
}`,
    },
  ]);
  assert.equal(Object.keys(result.theme.fontSizes).length, 24);
  assert.match(formatImportNotes(result.notes), /fontSize 125 is FontSize\.f124 \(124\): the project has 24 tokens of its own/);
});

test("Material's widgets: dialogs, sheets, drawers, FABs, nav bars, tabs, dropdowns, radios, controllers", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/shop_page.dart",
      content: `
final router = GoRouter(routes: [GoRoute(path: '/', builder: (context, state) => const ShopPage())]);
class ShopPage extends StatefulWidget {
  const ShopPage({super.key});
  @override
  State<ShopPage> createState() => _ShopPageState();
}
class _ShopPageState extends State<ShopPage> {
  int _tab = 0;
  String _size = 'm';
  String _milk = 'oat';
  final _note = TextEditingController(text: 'hi');
  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Shop'), backgroundColor: Colors.brown, foregroundColor: Colors.white),
      drawer: Drawer(child: ListView(children: [ListTile(title: const Text('Home'), onTap: () => context.go('/'))])),
      floatingActionButton: FloatingActionButton(onPressed: () {}, tooltip: 'Add', child: const Icon(Icons.add)),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.person), label: 'Me'),
        ],
      ),
      body: DefaultTabController(
        length: 2,
        child: Column(children: [
          const TabBar(tabs: [Tab(text: 'Hot'), Tab(text: 'Cold')]),
          Expanded(child: TabBarView(children: [
            Column(children: [
              DropdownButton<String>(value: _size, items: const [DropdownMenuItem(value: 's', child: Text('Small')), DropdownMenuItem(value: 'm', child: Text('Medium'))], onChanged: (v) => setState(() => _size = v!)),
              RadioListTile<String>(title: const Text('Oat'), value: 'oat', groupValue: _milk, onChanged: (v) => setState(() => _milk = v!)),
              RadioListTile<String>(title: const Text('Soy'), value: 'soy', groupValue: _milk, onChanged: (v) => setState(() => _milk = v!)),
              TextField(controller: _note),
              TextButton(onPressed: () => _note.clear(), child: const Text('Clear')),
            ]),
            Card(child: Text.rich(TextSpan(text: 'Iced ', children: [TextSpan(text: 'latte', style: TextStyle(fontWeight: FontWeight.bold))]))),
          ])),
          ElevatedButton(
            onPressed: () => showDialog(context: context, builder: (context) => AlertDialog(
              title: const Text('Order?'),
              content: const Text('Send it to the kitchen.'),
              actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel'))],
            )),
            child: const Text('Order'),
          ),
          OutlinedButton(onPressed: () => showModalBottomSheet(context: context, builder: (context) => const Text('Details')), child: const Text('More')),
        ]),
      ),
    );
  }
}
`,
    },
  ]);
  assert.ok(result.ok, formatImportNotes(result.notes));
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet");
  // The dialog and the sheet each get a Bool state, and sit over the page.
  assert.match(page, /dialog: Bool\(default: false\)/);
  assert.match(page, /sheet: Bool\(default: false\)/);
  assert.match(page, /Dialog\(\s*open: state\.dialog,\s*title: "Order\?"/);
  assert.match(page, /Drawer\(\s*open: state\.sheet,[\s\S]*side: Side\.bottom/);
  // Navigator.pop in the dialog closes it.
  assert.match(page, /label: "Cancel",[\s\S]*?SetState\(\s*state: "dialog",\s*value: false/);
  // The drawer's button is in the AppBar, which is the brown it was, its title white.
  assert.match(page, /trigger: TriggerButton\(\s*icon: Icons\.menu/);
  assert.match(page, /background: Color\.brown/);
  assert.match(page, /child: "Shop",[\s\S]*?color: Color\.white/);
  // The FAB, as Material 3 draws it, fixed in its corner.
  assert.match(page, /Positioned\(\s*fixed: true,[\s\S]*?width: 56,\s*height: 56/);
  assert.match(page, /ariaLabel: "Add"/);
  // Nav bar, tabs, dropdown, radios and the controller's text.
  assert.match(page, /SetState\(\s*state: "tab",\s*value: 1\s*\)/);
  assert.match(page, /Tabs\(\s*tabs: \[\s*Tab\(\s*label: "Hot"/);
  assert.match(page, /SelectField\(\s*state: "size"/);
  assert.match(page, /RadioGroup\(\s*state: "milk"[\s\S]*?value: "soy"/);
  assert.match(page, /note: String\(default: "hi"\)/);
  assert.match(page, /TextField\(\s*state: "note"/);
  assert.match(page, /SetState\(\s*state: "note",\s*value: ""\s*\)/);
  // A FAB with () {} does nothing yet, as in the Flutter.
  assert.match(page, /onTap: Actions\(actions: \[\]\)/);
  // The span in bold, beside the rest, in Material 3's card.
  assert.match(page, /spans: \[\s*Span\(\s*text: "latte",\s*weight: FontWeight\.bold\s*\)\s*\]/);
  assert.match(page, /radius: Radius\.r12/);
});

test("icons: a curated one where it's the same glyph, else Material's own, else the nearest named", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Row(children: [
    Icon(Icons.add),
    Icon(Icons.shopping_cart),
    Icon(Icons.local_pizza),
    Icon(Icons.home_outlined),
    Icon(Icons.restaurant_rounded),
    IconButton(icon: Icon(Icons.ramen_dining), onPressed: () {}),
  ]);
}
`,
    },
  ]);
  assert.ok(result.ok, formatImportNotes(result.notes));
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet");
  assert.match(page, /name: Icons\.plus/);
  // Material's shopping_cart is Duet's basket, not its cart (a bag).
  assert.match(page, /name: Icons\.basket/);
  assert.match(page, /name: MaterialIcons\.local_pizza/);
  assert.match(page, /name: MaterialIcons\.home_outlined/);
  assert.match(page, /name: MaterialIcons\.restaurant\b/);
  assert.match(page, /icon: MaterialIcons\.ramen_dining,\s*ariaLabel: "Ramen dining"/);
  assert.match(formatImportNotes(result.notes), /approximated: Icons\.restaurant_rounded/);

  const wrong = importFlutter([{ path: "lib/home_page.dart", content: "class HomePage extends StatelessWidget {\n  Widget build(BuildContext context) => Icon(Icons.pizza_slice);\n}\n" }]);
  assert.match(formatImportNotes(wrong.notes), /refused: Icons\.pizza_slice isn't one of Material's icons Duet draws\. Nearest: Icons\.local_pizza/);
});

test("ColorScheme.fromSeed is Flutter's palette exactly, light and dark, with the roles Duet lacks as tokens", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/main.dart",
      content: `
final router = GoRouter(routes: [GoRoute(path: '/', builder: (context, state) => const HomePage())]);
class App extends StatelessWidget {
  @override
  Widget build(BuildContext context) => MaterialApp.router(
    routerConfig: router,
    theme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFFB5651D))),
    darkTheme: ThemeData(colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFFB5651D), brightness: Brightness.dark)),
  );
}
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Container(color: scheme.primaryContainer, child: Text('Hi', style: TextStyle(color: scheme.tertiary)));
  }
}
`,
    },
  ]);
  assert.ok(result.ok, formatImportNotes(result.notes));
  assert.equal(formatProblems(problems), "");
  // Nothing to say: the palette is Flutter's own (these are flutter test's ColorScheme.fromSeed values).
  assert.equal(formatImportNotes(result.notes), "");
  const theme = JSON.parse(JSON.stringify(result.theme));
  assert.deepEqual(
    { ...theme.colors },
    {
      primary: "#895020", primaryInk: "#ffffff", background: "#fff8f5", surface: "#fff1e9", surfaceAlt: "#f0dfd6",
      text: "#221a14", textMuted: "#52443b", border: "#d6c3b7", danger: "#ba1a1a",
      primaryContainer: "#ffdcc5", tertiary: "#5e6135",
    },
  );
  assert.equal(theme.darkColors.primary, "#ffb781");
  assert.equal(theme.darkColors.background, "#19120d");
  assert.equal(theme.darkColors.primaryContainer, "#6d390a");
  assert.equal(theme.darkColors.tertiary, "#c7ca95");
  assert.equal(theme.themeMode, "system");
  const page = fileOf(result, "pages/home.duet");
  assert.match(page, /background: Color\.primaryContainer/);
  assert.match(page, /color: Color\.tertiary/);
});

test("a field's decoration: outlined border, fill, padding, icons and words before and after", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  String _price = '';
  bool _hidden = true;
  @override
  Widget build(BuildContext context) => Column(children: [
    TextField(
      onChanged: (v) => setState(() => _price = v),
      decoration: InputDecoration(
        labelText: 'Price',
        prefixText: 'R ',
        suffixIcon: Icon(Icons.payments_outlined),
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        filled: true,
        fillColor: Colors.amber.shade50,
        contentPadding: EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      ),
    ),
    TextField(
      obscureText: _hidden,
      decoration: InputDecoration(
        hintText: 'Password',
        prefixIcon: const Icon(Icons.lock_outline),
        suffixIcon: IconButton(icon: Icon(_hidden ? Icons.visibility : Icons.visibility_off), onPressed: () => setState(() => _hidden = !_hidden)),
      ),
    ),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes.filter((note) => note.severity === "refused")), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet");
  assert.match(page, /prefixText: "R "/);
  assert.match(page, /suffixIcon: MaterialIcons\.payments_outlined/);
  assert.match(page, /radius: Radius\.r12/);
  assert.match(page, /background: Color\.amber50/);
  assert.match(page, /padding: Insets\(\s*x: 16,\s*y: 12\s*\)/);
  assert.match(page, /prefixIcon: MaterialIcons\.lock_outline/);
  assert.match(page, /suffixIcon: state\.hidden \? Icons\.eye : MaterialIcons\.visibility_off/);
  // The eye is the field's own button: tapping it shows or hides the password.
  assert.match(page, /onSuffixTap: Toggle\(state: "hidden"\)/);
  assert.match(page, /suffixLabel: "Visibility"/);
  // Hidden while the state says so.
  assert.match(page, /type: state\.hidden \? InputType\.password : InputType\.text/);
  assert.doesNotMatch(formatImportNotes(result.notes), /suffixIcon/);
});

test("shadows, corners, sides, offsets, shares and blur are Duet's own, exactly", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Stack(children: [
    Container(
      padding: EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        border: Border(bottom: BorderSide(color: Colors.black12, width: 2)),
        boxShadow: [
          BoxShadow(color: Colors.black.withOpacity(0.08), blurRadius: 24, offset: Offset(0, 8), spreadRadius: -4),
          BoxShadow(color: Colors.black.withOpacity(0.04), blurRadius: 2, offset: Offset(0, 1)),
        ],
      ),
      child: Text('Sheet', style: TextStyle(shadows: [Shadow(color: Colors.black26, blurRadius: 6, offset: Offset(1, 2))])),
    ),
    Transform.translate(offset: Offset(0, -12), child: Text('Lifted')),
    FractionallySizedBox(widthFactor: 0.8, child: Text('Most of the width')),
    ClipRRect(
      borderRadius: BorderRadius.circular(16),
      child: BackdropFilter(
        filter: ImageFilter.blur(sigmaX: 10, sigmaY: 10),
        child: Container(color: Colors.white.withOpacity(0.2), child: Text('Frosted')),
      ),
    ),
    Container(
      decoration: BoxDecoration(borderRadius: BorderRadius.only(topLeft: Radius.circular(12), bottomRight: Radius.circular(4))),
      child: Text('Corners'),
    ),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /radius: Corners\(top: Radius\.\w+\)/);
  assert.match(page, /border: Border\(width: 2, color: Color\.black12, bottom: true\)/);
  assert.match(page, /shadow: \[BoxShadow\(color: Color\.black8, blur: 24, y: 8, spread: -4\), BoxShadow\(color: Color\.black4, blur: 2, y: 1\)\]/);
  assert.match(page, /shadow: BoxShadow\(color: Color\.black26, blur: 6, x: 1, y: 2\)/);
  assert.match(page, /translateY: -12/);
  assert.match(page, /widthFactor: 0\.8/);
  assert.match(page, /radius: Radius\.lg, clip: true, child: Box\(blur: 10, child: Box\(background: Color\.white20/);
  assert.match(page, /radius: Corners\(topLeft: Radius\.r12, bottomRight: Radius\.sm\)/);
});

test("the app's typeface is the theme's font; GoogleFonts styles are Text's fontFamily", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/main.dart",
      content: `
void main() => runApp(MaterialApp(
  theme: ThemeData(useMaterial3: true, textTheme: GoogleFonts.playfairDisplayTextTheme()),
  home: const HomePage(),
));
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(children: [
    Text('Menu', style: GoogleFonts.lato(fontSize: 18, fontWeight: FontWeight.w700)),
    Text('Fresh', style: GoogleFonts.getFont('Fira Code')),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  assert.equal(result.theme?.font, "Playfair Display");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ");
  assert.match(page, /fontFamily: "Lato"/);
  assert.match(page, /weight: FontWeight\.bold/);
  assert.match(page, /fontFamily: "Fira Code"/);
});

test("date and time pickers are PickDate and PickTime; DateTime fields are ISO text, shown with formatDate", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  DateTime? _day;
  TimeOfDay? _at;
  DateTime _since = DateTime(2024, 3, 1);
  @override
  Widget build(BuildContext context) => Column(children: [
    TextButton(
      onPressed: () async {
        final picked = await showDatePicker(context: context, initialDate: DateTime.now(), firstDate: DateTime.now(), lastDate: DateTime.now().add(const Duration(days: 60)));
        if (picked != null) setState(() => _day = picked);
      },
      child: Text(_day == null ? 'Pick a day' : DateFormat('EEE d MMM').format(_day!)),
    ),
    TextButton(
      onPressed: () => showTimePicker(context: context, initialTime: TimeOfDay.now()).then((t) {
        if (t != null) setState(() => _at = t);
      }),
      child: Text(_at == null ? 'Pick a time' : _at!.format(context)),
    ),
    Text('Since \${DateFormat.yMMMd().format(_since)}, day \${_since.day}'),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes.filter((note) => note.severity === "refused")), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /day: String\(default: ""\)/);
  assert.match(page, /since: String\(default: "2024-03-01"\)/);
  assert.match(page, /onTap: PickDate\(state: "day", first: today\(\), last: addDays\(today\(\), 60\)\)/);
  assert.match(page, /label: state\.day == "" \? "Pick a day" : formatDate\(state\.day, "EEE d MMM"\)/);
  assert.match(page, /onTap: PickTime\(state: "at"\)/);
  assert.match(page, /formatDate\(state\.since, "MMM d, yyyy"\)/);
  assert.match(page, /formatDate\(state\.since, "d"\)/);
  // As the platform shows it: 2:30 PM.
  assert.match(page, /formatDate\(state\.at, "h:mm a"\)/);
});

test("Text.rich and RichText are one Text with Spans, a tappable one included", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(children: [
    Text.rich(TextSpan(text: 'Iced ', children: [TextSpan(text: 'latte', style: TextStyle(fontWeight: FontWeight.bold))])),
    RichText(
      text: TextSpan(
        style: TextStyle(color: Colors.black87, fontSize: 14),
        children: [
          TextSpan(text: 'I agree to the '),
          TextSpan(text: 'Terms', style: TextStyle(color: Colors.blue, decoration: TextDecoration.underline), recognizer: TapGestureRecognizer()..onTap = () => context.go('/terms')),
        ],
      ),
    ),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Text\(child: "Iced ", spans: \[Span\(text: "latte", weight: FontWeight\.bold\)\]\)/);
  assert.match(page, /Text\(child: "I agree to the ", spans: \[Span\(text: "Terms", color: Color\.\w+, decoration: TextDecoration\.underline, onTap: Navigate\(to: "\/terms"\)\)\], color: Color\.black87, size: FontSize\.\w+\)/);
  assert.doesNotMatch(page, /wrap: true/);
});

test("Dismissible is Duet's Dismissible: onDismissed removes the item", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  List<String> todos = ['Milk', 'Eggs'];
  @override
  Widget build(BuildContext context) => ListView.builder(
    itemCount: todos.length,
    itemBuilder: (context, i) => Dismissible(
      key: ValueKey(todos[i]),
      direction: DismissDirection.endToStart,
      background: Container(color: Colors.red, alignment: Alignment.centerRight, child: Icon(Icons.delete)),
      onDismissed: (_) => setState(() => todos.removeAt(i)),
      child: ListTile(title: Text(todos[i])),
    ),
  );
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Dismissible\(onDismiss: RemoveAt\(state: "todos", index: index\), background: Box\(/);
  assert.match(page, /direction: SwipeDirection\.endToStart, child: /);
});

test("FittedBox is Duet's FittedBox, its fit kept", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => SizedBox(
    width: 120,
    height: 40,
    child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text('R 1 249,00', style: TextStyle(fontSize: 24))),
  );
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /FittedBox\(fit: Fit\.scaleDown, alignment: Anchor\.left, child: Text\(child: "R 1 249,00"/);
});

test("RefreshIndicator is the ScrollView's onRefresh: it refetches what it asks for again", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  late Future<List<Store>> _stores = Tenant.stores();
  @override
  Widget build(BuildContext context) => RefreshIndicator(
    onRefresh: () async {
      setState(() { _stores = Tenant.stores(); });
      await _stores;
    },
    child: FutureBuilder(
      future: _stores,
      builder: (context, snapshot) {
        final stores = snapshot.data!;
        return ListView(children: [for (final store in stores) Text(store.name)]);
      },
    ),
  );
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /ScrollView\(onRefresh: Refetch\(data: "stores"\), /);
});

test("AnimatedSwitcher is a Switcher on its child's key, or on the condition choosing the child", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  int count = 0;
  bool open = false;
  @override
  Widget build(BuildContext context) => Column(children: [
    AnimatedSwitcher(duration: const Duration(milliseconds: 250), child: Text('$count', key: ValueKey(count))),
    AnimatedSwitcher(duration: const Duration(milliseconds: 300), child: open ? Text('Open') : Text('Closed')),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Switcher\(value: state\.count, duration: 250, child: Text\(/);
  assert.match(page, /Switcher\(value: state\.open, duration: 300, child: If\(/);
});

test("PageView is Duet's PageView: onPageChanged's page number is event.value", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  int page = 0;
  @override
  Widget build(BuildContext context) => Column(children: [
    SizedBox(height: 300, child: PageView(onPageChanged: (i) => setState(() => page = i), children: [Text('Welcome'), Text('Order ahead')])),
    Text('Page \${page + 1}'),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /PageView\(onPage: SetState\(state: "page", value: event\.value\), children: \[Text\(child: "Welcome"/);
});

test("CustomPaint is a fixed SVG picture: the painter's shapes, loops and transforms drawn once", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
import 'dart:math' as math;
class RingPainter extends CustomPainter {
  RingPainter({required this.progress, this.color = Colors.teal});
  final double progress;
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final center = size.center(Offset.zero);
    final radius = size.shortestSide / 2 - 6;
    final track = Paint()
      ..color = color.withOpacity(0.2)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 8;
    canvas.drawCircle(center, radius, track);
    final arc = Paint()..color = color..style = PaintingStyle.stroke..strokeWidth = 8..strokeCap = StrokeCap.round;
    canvas.drawArc(Rect.fromCircle(center: center, radius: radius), -math.pi / 2, 2 * math.pi * progress, false, arc);
    for (var i = 0; i < 4; i++) {
      canvas.save();
      canvas.translate(center.dx, center.dy);
      canvas.rotate(i * math.pi / 2);
      canvas.drawLine(Offset(0, -radius + 14), Offset(0, -radius + 20), Paint()..color = Colors.black);
      canvas.restore();
    }
    final path = Path()..moveTo(0, 0)..lineTo(10, 0)..lineTo(5, 8)..close();
    canvas.drawPath(path, Paint()..color = const Color(0xFFE53935));
  }
  @override
  bool shouldRepaint(RingPainter old) => old.progress != progress;
}
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(children: [
    CustomPaint(size: const Size(120, 120), painter: RingPainter(progress: 0.75)),
    Semantics(label: 'Wave', child: SizedBox(width: 40, height: 20, child: CustomPaint(painter: RingPainter(progress: 0.5, color: Colors.orange)))),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Svg\(src: "data:image\/svg\+xml,<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' width='120' height='120' viewBox='0 0 120 120'>/);
  assert.match(page, /<circle cx='60' cy='60' r='54' fill='none' stroke='rgb\(0,150,136\)' stroke-width='8' stroke-opacity='0\.2'\/>/);
  assert.match(page, /<path d='M 60 6 A 54 54 0 1 1 6 60' fill='none' stroke='rgb\(0,150,136\)' stroke-width='8' stroke-linecap='round'\/>/);
  assert.equal((page.match(/<g transform='translate\(60 60\)'><g transform='rotate\(\d+\)'><line /g) ?? []).length, 4);
  assert.match(page, /<path d='M 0 0 L 10 0 L 5 8 Z' fill='rgb\(229,57,53\)'\/>/);
  assert.match(page, /width: 40, height: 20, label: "Wave"/);
});

test("CustomPaint without a fixed size, or drawing text, is refused in the painter's own words", () => {
  const { result } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class TextPainterX extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawParagraph(null, Offset.zero);
  }
  @override
  bool shouldRepaint(TextPainterX old) => false;
}
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  double level = 0;
  @override
  Widget build(BuildContext context) => Column(children: [
    CustomPaint(painter: TextPainterX()),
    CustomPaint(size: const Size(10, 10), painter: TextPainterX()),
  ]);
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.match(notes, /fixed size: give it size: Size\(w, h\)/);
  assert.match(notes, /canvas\.drawParagraph isn't turned into a picture/);
});

test("A painter given state draws live: its numbers are Duet expressions in the picture", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
import 'dart:math' as math;
class RingPainter extends CustomPainter {
  RingPainter(this.progress, {this.full = false});
  final double progress;
  final bool full;
  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    canvas.drawRect(Rect.fromLTWH(0, size.height - 4, size.width * progress, 4), Paint()..color = Colors.teal);
    canvas.drawArc(rect.deflate(4), -math.pi / 2, 2 * math.pi * progress, false, Paint()..color = Colors.teal..style = PaintingStyle.stroke..strokeWidth = full ? 8 : 4);
  }
  @override
  bool shouldRepaint(RingPainter old) => true;
}
class BadPainter extends CustomPainter {
  BadPainter(this.on);
  final bool on;
  @override
  void paint(Canvas canvas, Size size) {
    if (on) canvas.drawCircle(Offset.zero, 4, Paint());
  }
  @override
  bool shouldRepaint(BadPainter old) => true;
}
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  double _progress = 0.25;
  bool _on = false;
  @override
  Widget build(BuildContext context) => Column(children: [
    CustomPaint(size: const Size(100, 100), painter: RingPainter(_progress, full: _on)),
    CustomPaint(size: const Size(10, 10), painter: BadPainter(_on)),
    ElevatedButton(onPressed: () => setState(() => _progress += 0.25), child: const Text('More')),
  ]);
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.match(notes, /lib\/home_page\.dart:21:\d+: refused: BadPainter branches on a value that changes \(state\.on\)/);
  assert.equal(notes.split("\n").length, 1);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet");
  assert.match(page, /<rect x='0' y='96' width='\$\{\(100 \* state\.progress\)\}' height='4' fill='rgb\(0,150,136\)'\/>/);
  assert.match(page, /<path d='M 50 4 A 46 46 0 \$\{\(abs\(\(6\.2832 \* state\.progress\)\) > 3\.1416 \? 1 : 0\)\} \$\{\(\(6\.2832 \* state\.progress\) >= 0 \? 1 : 0\)\} \$\{\(50 \+ \(46 \* cos\(\(-1\.5708 \+ clamp\(\(6\.2832 \* state\.progress\), -6\.2831, 6\.2831\)\)\)\)\)\}/);
  assert.match(page, /stroke-width='\$\{\(state\.on \? 8 : 4\)\}'/);
});

test("A Form with a key is a Duet Form: validators are fields' error:, what runs after validate() its onSubmit", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  final _formKey = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();
  bool _sent = false;
  void _submit() {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _sent = true);
  }
  @override
  Widget build(BuildContext context) => Form(
    key: _formKey,
    child: Column(children: [
      TextFormField(controller: _email, validator: (value) {
        if (value == null || value.isEmpty) return 'Enter your email';
        if (!value.contains('@')) return 'That email looks wrong';
        return null;
      }),
      TextFormField(controller: _password, validator: (v) => v!.length < 8 ? 'Use 8 or more characters' : null),
      ElevatedButton(onPressed: _submit, child: const Text('Sign up')),
      FilledButton(onPressed: () { if (_formKey.currentState!.validate()) { setState(() => _sent = true); } }, child: const Text('Also')),
    ]),
  );
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Form\(id: "formKey", onSubmit: SetState\(state: "sent", value: true\), child: Column\(/);
  assert.match(page, /error: state\.email == null \|\| isEmpty\(state\.email\) \? "Enter your email" : !contains\(state\.email, "@"\) \? "That email looks wrong" : ""/);
  assert.match(page, /error: length\(state\.password\) < 8 \? "Use 8 or more characters" : ""/);
  assert.equal((page.match(/onTap: SubmitForm\(form: "formKey"\)/g) ?? []).length, 2);
});

test("AnimatedContainer is a Box with transition; ListView.separated draws its separator between the items", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  bool _big = false;
  List<String> items = ['Tea', 'Cake'];
  @override
  Widget build(BuildContext context) => Column(children: [
    AnimatedContainer(duration: const Duration(milliseconds: 250), width: _big ? 200 : 100, height: 40, color: Colors.teal),
    Expanded(child: ListView.separated(
      itemCount: items.length,
      separatorBuilder: (context, index) => const Divider(),
      itemBuilder: (context, index) => Text(items[index]),
    )),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Box\(transition: 250, /);
  assert.match(page, /ForEach\(items: state\.items, as: "item", indexAs: "index", child: Column\(crossAxisAlignment: CrossAxisAlignment\.stretch, children: \[If\(condition: index > 0, then: Divider\(\)\), Text\(child: item\)\]\)\)/);
});

test("An if in a callback is a conditional action, a guard's return the rest; a grid keeps both its spacings", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  int _count = 0;
  String? _size;
  List<String> items = ['Tea', 'Cake'];
  void _add() {
    if (_size == null) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('Pick a size')));
      return;
    }
    context.go('/cart');
  }
  @override
  Widget build(BuildContext context) => Column(children: [
    IconButton(icon: Icon(Icons.remove), tooltip: 'Less', onPressed: () { if (_count > 0) setState(() => _count--); }),
    IconButton(icon: Icon(Icons.add), tooltip: 'More', onPressed: () {
      if (_count >= 9) {
        ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('That is the most')));
      } else {
        setState(() => _count++);
      }
    }),
    ElevatedButton(onPressed: _add, child: Text('Add')),
    Expanded(child: GridView.count(crossAxisCount: 2, crossAxisSpacing: 8, mainAxisSpacing: 16, children: [Text('a'), Text('b')])),
  ]);
}
`,
    },
  ]);
  assert.equal(formatImportNotes(result.notes), "");
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /onTap: state\.count > 0 \? SetState\(state: "count", value: state\.count - 1\) : null/);
  assert.match(page, /onTap: state\.count >= 9 \? ShowMessage\(message: "That is the most"\) : SetState\(state: "count", value: state\.count \+ 1\)/);
  assert.match(page, /onTap: state\.size == null \? ShowMessage\(message: "Pick a size"\) : Navigate\(to: "\/cart"\)/);
  assert.match(page, /Grid\(cols: 2, gap: Space\.\w+, rowGap: Space\.\w+, children:/);
});

test("Grids by widest column, menus from an icon, a tile's subtitle and icon, today's date and every weight convert exactly", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  DateTime _day = DateTime.now();
  @override
  Widget build(BuildContext context) => Column(children: [
    Text('Light', style: TextStyle(fontWeight: FontWeight.w300)),
    Text('Black', style: TextStyle(fontWeight: FontWeight.w900)),
    Text(DateFormat('d MMM').format(_day)),
    PopupMenuButton<String>(
      onSelected: (v) => setState(() => _day = DateTime.now()),
      itemBuilder: (context) => [PopupMenuItem(value: 'a', child: Text('Today'))],
    ),
    ExpansionTile(title: Text('Hours'), subtitle: Text('Open now'), leading: Icon(Icons.schedule), children: [Text('9 to 5')]),
    SizedBox(height: 200, child: GridView.extent(maxCrossAxisExtent: 160, mainAxisSpacing: 12, crossAxisSpacing: 12, children: [Text('a'), Text('b')])),
    SizedBox(height: 200, child: GridView.builder(
      gridDelegate: SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 200, crossAxisSpacing: 8, mainAxisSpacing: 16, mainAxisExtent: 90),
      itemCount: 4,
      itemBuilder: (context, i) => Text('$i'),
    )),
  ]);
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /approximated|refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /weight: FontWeight\.light/);
  assert.match(page, /weight: FontWeight\.black/);
  assert.match(page, /state\.day == "" \? now\(\) : state\.day/);
  assert.match(page, /Menu\(label: "Show menu", icon: MaterialIcons\.more_vert, items:/);
  assert.match(page, /Accordion\(title: "Hours", subtitle: "Open now", icon: MaterialIcons\.schedule/);
  assert.match(page, /Grid\(maxItemWidth: 160, gap: Space\.\w+, children:/);
  assert.match(page, /Grid\(maxItemWidth: 200, gap: Space\.\w+, rowGap: Space\.\w+, children: \[ForEach/);
  assert.match(page, /ForEach\(items: \[0, 1, 2, 3\], as: "item", indexAs: "index", child: Box\(height: 90, child: Text\(child: "\$\{index\}"/);
});

test("Material's underlined field is underline: true; the theme's inputDecorationTheme goes under each field's own", () => {
  const page = (theme) => {
    const { result, problems } = importAndCheck([
      ...(theme ? [{ path: "lib/main.dart", content: `void main() => runApp(MaterialApp(theme: ThemeData(inputDecorationTheme: ${theme}), home: HomePage()));` }] : []),
      {
        path: "lib/home_page.dart",
        content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Column(children: [
    TextField(decoration: InputDecoration(labelText: 'Name')),
    TextField(decoration: InputDecoration(labelText: 'Email', border: OutlineInputBorder())),
    TextField(decoration: InputDecoration(labelText: 'Code', border: UnderlineInputBorder(borderSide: BorderSide(color: Colors.red, width: 2)))),
  ]);
}
`,
      },
    ]);
    const notes = formatImportNotes(result.notes);
    assert.doesNotMatch(notes, /approximated|refused/, notes);
    assert.equal(formatProblems(problems), "");
    return fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  };
  const plain = page();
  assert.match(plain, /TextField\(label: "Name", underline: true\)/);
  assert.match(plain, /TextField\(label: "Email", border: Border\(width: 1, color: Color\.border\), radius: Radius\.\w+\)/);
  assert.match(plain, /TextField\(label: "Code", underline: true, border: Border\(width: 2, color: Color\.\w+\)\)/);
  const themed = page("InputDecorationTheme(border: OutlineInputBorder(), filled: true)");
  assert.match(themed, /TextField\(label: "Name", border: Border\(width: 1, color: Color\.border\), radius: Radius\.\w+, background: Color\.surfaceAlt\)/);
  assert.match(themed, /TextField\(label: "Code", underline: true, border: Border\(width: 2, color: Color\.\w+\), background: Color\.surfaceAlt\)/);
});

test("Vertical pages, a placed fraction, taps held off, turned text, both swipe backgrounds, a horizontal stepper, a tinted picture and the FAB's places convert exactly", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  int _step = 0;
  bool _busy = false;
  List<String> items = ['a', 'b'];
  @override
  Widget build(BuildContext context) => Scaffold(
    floatingActionButton: FloatingActionButton(onPressed: () {}, tooltip: 'Add', child: Icon(Icons.add)),
    floatingActionButtonLocation: FloatingActionButtonLocation.miniEndTop,
    body: Column(children: [
      SizedBox(height: 300, child: PageView(scrollDirection: Axis.vertical, children: [Text('one'), Text('two')])),
      FractionallySizedBox(widthFactor: 0.5, alignment: Alignment.centerLeft, child: Text('half')),
      AbsorbPointer(absorbing: _busy, child: ElevatedButton(onPressed: () {}, child: Text('Send'))),
      RotatedBox(quarterTurns: 3, child: Text('Side')),
      Dismissible(
        key: ValueKey('x'),
        background: Container(color: Colors.green),
        secondaryBackground: Container(color: Colors.red),
        onDismissed: (d) => setState(() => items.removeAt(0)),
        child: Text('Swipe'),
      ),
      Stepper(
        type: StepperType.horizontal,
        currentStep: _step,
        onStepContinue: () => setState(() => _step++),
        steps: [Step(title: Text('Cart'), content: Text('c')), Step(title: Text('Pay'), content: Text('p'))],
      ),
      Container(
        height: 120,
        decoration: BoxDecoration(image: DecorationImage(
          image: NetworkImage('https://example.com/a.jpg'),
          fit: BoxFit.cover,
          opacity: 0.8,
          colorFilter: ColorFilter.mode(Colors.black.withOpacity(0.4), BlendMode.darken),
        )),
        child: Text('Hero'),
      ),
    ]),
  );
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /approximated|refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /Positioned\(fixed: true, top: 36, right: 20/);
  assert.match(page, /PageView\(direction: Axis\.vertical, children:/);
  assert.match(page, /Row\(crossAxisAlignment: CrossAxisAlignment\.center, children: \[Expanded\(flex: 1, child: Text\(child: "half"\)\), Spacer\(flex: 1\)\]\)/);
  assert.match(page, /Box\(ignoreTaps: state\.busy, child: Button/);
  assert.match(page, /Box\(quarterTurns: 3, child: Text\(child: "Side"\)\)/);
  assert.match(page, /Dismissible\(onDismiss: [^]*?, background: Box\([^]*?endBackground: Box\(/);
  assert.match(page, /Expanded\(child: Box\(height: 1, margin: Insets\(x: 8\), background: Color\.border\)\)/);
  assert.match(page, /Box\(opacity: 0\.8, child: Image\(/);
  assert.match(page, /Positioned\(top: 0, left: 0, right: 0, bottom: 0, child: Box\(background: Color\.\w+\)\)/);
});

test("AnimatedSwitcher's scale, pop and slide transitions are the Switcher's effect", () => {
  const switcher = (builder) => {
    const { result, problems } = importAndCheck([
      {
        path: "lib/home_page.dart",
        content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  int _count = 0;
  @override
  Widget build(BuildContext context) => AnimatedSwitcher(
    duration: const Duration(milliseconds: 250),
    transitionBuilder: ${builder},
    child: Text('$_count', key: ValueKey<int>(_count)),
  );
}
`,
      },
    ]);
    const notes = formatImportNotes(result.notes);
    assert.doesNotMatch(notes, /approximated|refused/, notes);
    assert.equal(formatProblems(problems), "");
    return fileOf(result, "pages/home.duet").replace(/\s+/g, " ");
  };
  assert.match(switcher("(child, animation) => ScaleTransition(scale: animation, child: child)"), /effect: Effect\.scale/);
  assert.match(switcher("(child, anim) => FadeTransition(opacity: anim, child: ScaleTransition(scale: anim, child: child))"), /effect: Effect\.pop/);
  assert.match(
    switcher("(child, animation) => SlideTransition(position: Tween<Offset>(begin: const Offset(1, 0), end: Offset.zero).animate(animation), child: child)"),
    /effect: Effect\.slideLeft/,
  );
  assert.doesNotMatch(switcher("(child, animation) => FadeTransition(opacity: animation, child: child)"), /effect:/);
});

test("A dialog awaited for its answer: each button that closes it with a value runs the rest of the callback with that value", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  List<String> items = ['a', 'b'];
  Future<void> _remove() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Remove it?'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: Text('Keep')),
          FilledButton(onPressed: () => Navigator.of(context).pop(true), child: Text('Remove')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => items.removeAt(0));
  }
  @override
  Widget build(BuildContext context) => ElevatedButton(onPressed: _remove, child: Text('Remove'));
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /approximated|refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /onClose: SetState\(state: "dialog", value: false\)/);
  assert.match(page, /label: "Keep", style: ButtonStyle\.ghost, onTap: SetState\(state: "dialog", value: false\)\)/);
  assert.match(page, /label: "Remove", style: ButtonStyle\.primary, onTap: Actions\(actions: \[SetState\(state: "dialog", value: false\), RemoveAt\(state: "items", index: 0\)\]\)/);
});

test("A CustomScrollView's SliverAppBar with a FlexibleSpaceBar is the ScrollView's collapsing header", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatelessWidget {
  @override
  Widget build(BuildContext context) => Scaffold(
    body: CustomScrollView(slivers: [
      SliverAppBar(
        pinned: true,
        expandedHeight: 220,
        actions: [IconButton(icon: Icon(Icons.search), tooltip: 'Search', onPressed: () {})],
        flexibleSpace: FlexibleSpaceBar(
          title: Text('Our menu'),
          background: Image.network('https://example.com/food.jpg', fit: BoxFit.cover),
        ),
      ),
      SliverToBoxAdapter(child: Text('Starters')),
    ]),
  );
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /approximated|refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /ScrollView\(header: CollapsingBar\(height: 220, actions: \[/);
  assert.match(page, /title: Text\(child: "Our menu", size: FontSize\.\w+\), background: Image\(/);
  assert.match(page, /child: Column\(crossAxisAlignment: CrossAxisAlignment\.stretch, children: \[Text\(child: "Starters"\)\]\)/);
});

test("A counting for in a list is a ForEach: over the numbers it counts, or over a list's places", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  List<String> items = ['Tea', 'Cake'];
  @override
  Widget build(BuildContext context) => Column(children: [
    for (var i = 1; i <= 3; i++) Text('Star $i'),
    for (int i = 0; i < items.length; i++) Text('\${i + 1}. \${items[i]}'),
  ]);
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /approximated|refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /ForEach\(items: \[1, 2, 3\], as: "i", child: Text\(child: "Star \$\{i\}"\)\)/);
  assert.match(page, /ForEach\(items: state\.items, as: "item", indexAs: "index", child: Text\(child: "\$\{index \+ 1\}\. \$\{item\}"\)\)/);
});

test("Store Flutter as Claude writes it: fold and toList, radios and segments that run store actions, icon buttons, sizes each way", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/checkout_page.dart",
      content: `
class CheckoutPage extends StatefulWidget {
  @override
  State<CheckoutPage> createState() => _CheckoutPageState();
}
class _CheckoutPageState extends State<CheckoutPage> {
  String _fulfilment = 'delivery';
  String _payment = 'cash';
  @override
  Widget build(BuildContext context) {
    final cart = Client.cart();
    final store = Client.store();
    final subtotal = cart.lines.fold(0, (total, line) => total + line.lineTotalCents);
    final named = cart.lines.where((line) => line.quantity > 1).toList();
    return Column(children: [
      SegmentedButton<String>(
        segments: const [
          ButtonSegment(value: 'delivery', label: Text('Delivery')),
          ButtonSegment(value: 'pickup', label: Text('Collection')),
        ],
        selected: {_fulfilment},
        onSelectionChanged: (v) {
          Shop.setCheckout(field: 'fulfilment', value: v.first);
          setState(() => _fulfilment = v.first);
        },
      ),
      if (store.isOpen)
        RadioListTile<String>(
          value: 'card',
          groupValue: _payment,
          title: const Text('Card'),
          onChanged: (v) {
            Shop.setCheckout(field: 'payment_method', value: 'card');
            setState(() => _payment = 'card');
          },
        ),
      Text('\${named.length} doubled, subtotal \${formatMoney(subtotal)}', style: TextStyle(fontSize: _fulfilment == 'delivery' ? 18 : 15, fontWeight: _fulfilment == 'delivery' ? FontWeight.w700 : FontWeight.w400)),
      IconButton(tooltip: 'Cart', onPressed: () => context.go('/'), icon: Badge(label: Text('\${cart.count}'), child: Icon(Icons.shopping_bag_outlined))),
      IconButton.filled(tooltip: 'Place order', onPressed: () => Shop.placeOrder(fulfilment: _fulfilment), icon: Icon(Icons.check)),
    ]);
  }
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /sum\(cart\.lines, line => line\.line_total_cents\)/);
  assert.match(page, /length\(filter\(cart\.lines, line => line\.quantity > 1\)\)/);
  assert.match(page, /onTap: Actions\(actions: \[SetCheckout\(field: "fulfilment", value: "delivery"\), SetState\(state: "fulfilment", value: "delivery"\)\]\)/);
  assert.match(page, /If\(condition: store\.is_open, then: RadioGroup\(state: "payment", ariaLabel: "Payment", options: \[SelectOption\(value: "card", label: "Card"\)\], onChanged: SetCheckout\(field: "payment_method", value: "card"\)\)\)/);
  assert.match(page, /size: state\.fulfilment == "delivery" \? FontSize\.\w+ : FontSize\.\w+, weight: state\.fulfilment == "delivery" \? FontWeight\.bold : FontWeight\.regular/);
  assert.match(page, /Box\(padding: Space\.sm, radius: Radius\.full, onTap: Navigate\(to: "\/"\), ariaLabel: "Cart", child: Stack\(/);
  assert.match(page, /Button\(icon: \w+\.check, ariaLabel: "Place order", style: ButtonStyle\.primary, onTap: PlaceOrder\(fulfilment: state\.fulfilment\)\)/);
});

test("Radios following the checkout, a floating button only with a cart, and a route param in the layout", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/main.dart",
      content: `
final router = GoRouter(routes: [
  GoRoute(path: '/stores/:storeId/menu', builder: (context, state) => MenuPage(storeId: state.pathParameters['storeId']!)),
]);
class MenuPage extends StatelessWidget {
  final String storeId;
  const MenuPage({super.key, required this.storeId});
  @override
  Widget build(BuildContext context) {
    final cart = Client.cart();
    final checkout = Client.checkout();
    return Scaffold(
      floatingActionButton: cart.count > 0 ? FloatingActionButton.extended(onPressed: () => context.go('/stores/$storeId/cart'), label: Text('View cart')) : null,
      body: Column(children: [
        RadioListTile<String>(value: 'card', groupValue: checkout.paymentMethod, title: const Text('Card'), onChanged: (v) => Shop.setCheckout(field: 'payment_method', value: 'card')),
        RadioListTile<String>(value: 'cash', groupValue: checkout.paymentMethod, title: const Text('Cash'), onChanged: (v) => Shop.setCheckout(field: 'payment_method', value: 'cash')),
      ]),
    );
  }
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/menu.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /RadioGroup\(value: checkout\.payment_method, ariaLabel: "Payment method", options: \[SelectOption\(value: "card", label: "Card"\), SelectOption\(value: "cash", label: "Cash"\)\], onChanged: SetCheckout\(field: "payment_method", value: input\.value\)\)/);
  assert.match(page, /child: If\(condition: cart\.count > 0, then: /);
  assert.match(page, /Navigate\(to: "\/stores\/\$\{route\.storeId\}\/cart"\)/);
});

test("A State list's remove and clear: the list without it, or empty", () => {
  const { result, problems } = importAndCheck([
    {
      path: "lib/home_page.dart",
      content: `
class HomePage extends StatefulWidget {
  @override
  State<HomePage> createState() => _HomePageState();
}
class _HomePageState extends State<HomePage> {
  List<String> selected = [];
  @override
  Widget build(BuildContext context) => Column(children: [
    for (final id in ['a', 'b'])
      FilterChip(label: Text(id), selected: selected.contains(id), onSelected: (on) => setState(() { if (selected.contains(id)) { selected.remove(id); } else { selected.add(id); } })),
    TextButton(onPressed: () => setState(() => selected.clear()), child: const Text('Clear')),
  ]);
}
`,
    },
  ]);
  const notes = formatImportNotes(result.notes);
  assert.doesNotMatch(notes, /refused/, notes);
  assert.equal(formatProblems(problems), "");
  const page = fileOf(result, "pages/home.duet").replace(/\s+/g, " ").replace(/([[(]) /g, "$1").replace(/ ([\])])/g, "$1");
  assert.match(page, /contains\(state\.selected, id\) \? SetState\(state: "selected", value: filter\(state\.selected, item => item != id\)\) : Append\(state: "selected", value: id\)/);
  assert.match(page, /SetState\(state: "selected", value: \[\]\)/);
});
