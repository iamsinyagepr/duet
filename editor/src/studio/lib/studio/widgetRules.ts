// Synced from Upskale Studio (upskaleapp/src/lib/studio/widgetRules.ts). Edit it there, then npm run sync.
/**
 * Rules for widgets: where each can go and what it needs together, beyond
 * its parameters' types. Each is a check Studio's own checker makes
 * (languageService), said in words for Claude's reference, with a source that
 * breaks it and one that keeps it. A test runs both through the checker, so
 * a rule here can't say something the checker doesn't hold to.
 *
 * `states` declares what the sources use (`StringState(...)`); `form` wraps
 * them in a Form where a field's rules are about being in one.
 */
export interface WidgetRule {
  rule: string;
  /** A build that breaks the rule: the checker rejects it. */
  wrong: string;
  /** The same, kept: the checker accepts it. Shown to Claude as the shape to use. */
  right: string;
  states?: string;
}

const text = 'Text(child: "x")';

export const WIDGET_RULES: Record<string, WidgetRule[]> = {
  Expanded: [
    {
      rule: "Only a direct child of Row, Column or Flex (an item of its children). Not inside Box, Padding or another wrapper first.",
      wrong: `Row(children: [Box(child: Expanded(child: ${text}))])`,
      right: `Row(children: [Expanded(child: ${text}), ${text}])`,
    },
  ],
  Flexible: [
    {
      rule: "Only a direct child of Row, Column or Flex. flex is a whole number from 1 to 100.",
      wrong: `Column(children: [Flexible(flex: 0, child: ${text})])`,
      right: `Column(children: [Flexible(flex: 2, child: ${text})])`,
    },
  ],
  Positioned: [
    {
      rule: "Only a direct child of Stack. At most two of left/right/width, and two of top/bottom/height.",
      wrong: `Column(children: [Positioned(top: 0, child: ${text})])`,
      right: `Stack(height: 120, children: [Positioned(top: 8, right: 8, child: ${text})])`,
    },
  ],
  Layer: [
    {
      rule: "Only in Layers.layers (a badge over an image, say). Use Positioned in a Stack for anything else.",
      wrong: `Stack(children: [Layer(anchor: Anchor.topLeft, child: ${text})])`,
      right: `Layers(child: ${text}, layers: [Layer(anchor: Anchor.topRight, child: ${text})])`,
    },
  ],
  Grid: [
    {
      rule: "Exactly one of cols (a fixed count, or Responsive(...)) and minItemWidth (as many as fit).",
      wrong: `Grid(children: [${text}])`,
      right: `Grid(cols: Responsive(base: 2, md: 3), gap: Space.md, children: [${text}, ${text}])`,
    },
  ],
  Box: [
    {
      rule: "A Box with onTap needs ariaLabel: what tapping it does, for screen readers.",
      wrong: `Box(onTap: Navigate(to: "/"), child: ${text})`,
      right: `Box(onTap: Navigate(to: "/"), ariaLabel: "Go home", child: ${text})`,
    },
  ],
  Button: [
    {
      rule: "Needs label, or icon and ariaLabel together (an icon-only button).",
      wrong: `Button(icon: Icons.cart, onTap: Navigate(to: "/cart"))`,
      right: `Button(icon: Icons.cart, ariaLabel: "Cart", onTap: Navigate(to: "/cart"))`,
    },
  ],
  TriggerButton: [
    {
      rule: "Only as Drawer.trigger, and needs label, or icon and ariaLabel. Use Button anywhere else.",
      wrong: `Column(children: [TriggerButton(label: "Menu")])`,
      right: `Drawer(trigger: TriggerButton(icon: Icons.menu, ariaLabel: "Open menu"), child: ${text})`,
    },
  ],
  Drawer: [
    {
      rule: "Needs a trigger (a TriggerButton the person taps), or open: a condition it shows while true, with onClose setting it back. Side.bottom is a sheet from the bottom.",
      wrong: `Drawer(side: Side.bottom, child: ${text})`,
      right: `Drawer(open: state.sheetOpen, onClose: SetState(state: "sheetOpen", value: false), side: Side.bottom, child: ${text})`,
      states: 'BoolState(name: "sheetOpen", default: false)',
    },
  ],
  Image: [
    {
      rule: 'alt describes the image. Empty alt ("") only with decorative: true.',
      wrong: `Image(src: "https://example.com/a.png", alt: "")`,
      right: `Image(src: "https://example.com/a.png", alt: "", decorative: true)`,
    },
  ],
  Form: [
    {
      rule: "Never inside another Form. Its id is an identifier, unique on the page.",
      wrong: `Form(id: "a", onSubmit: ShowMessage(message: "x"), child: Form(id: "b", onSubmit: ShowMessage(message: "y"), child: ${text}))`,
      right: `Form(id: "contact", onSubmit: ShowMessage(message: form.values.email), child: Column(children: [TextField(name: "email", label: "Email"), SubmitButton(label: "Send")]))`,
    },
  ],
  TextField: [
    {
      rule: "Needs label or ariaLabel. In a Form it needs a name, unique in that form. state must name a declared state of the same type (a NumberState for type: InputType.number, else a StringState).",
      wrong: `TextField(state: "search", label: "Search")`,
      right: `TextField(state: "query", label: "Search", placeholder: "Find products")`,
      states: 'StringState(name: "query", default: "")',
    },
  ],
  SearchField: [
    {
      rule: "Needs label or ariaLabel; state, when given, a declared StringState.",
      wrong: `SearchField(placeholder: "Search")`,
      right: `SearchField(state: "query", ariaLabel: "Search the menu", placeholder: "Search")`,
      states: 'StringState(name: "query", default: "")',
    },
  ],
  Checkbox: [
    {
      rule: "state, when given, is a declared BoolState.",
      wrong: `Checkbox(state: "query", label: "Remember me")`,
      right: `Checkbox(state: "remember", label: "Remember me")`,
      states: 'StringState(name: "query", default: ""), BoolState(name: "remember", default: false)',
    },
  ],
  SelectOption: [
    {
      rule: "Only inside SelectField.options.",
      wrong: `Column(children: [SelectOption(value: "a", label: "A")])`,
      right: `SelectField(name: "type", label: "Order type", options: [SelectOption(value: "pickup", label: "Pickup"), SelectOption(value: "delivery", label: "Delivery")])`,
    },
  ],
  SubmitButton: [
    {
      rule: "Only inside a Form (it submits that form). Use Button with an onTap anywhere else.",
      wrong: `Column(children: [SubmitButton(label: "Send")])`,
      right: `Form(id: "contact", onSubmit: ShowMessage(message: "Sent"), child: SubmitButton(label: "Send"))`,
    },
  ],
  ResetButton: [
    {
      rule: "Only inside a Form.",
      wrong: `Column(children: [ResetButton(label: "Reset")])`,
      right: `Form(id: "contact", onSubmit: ShowMessage(message: "Sent"), child: ResetButton(label: "Reset"))`,
    },
  ],
  Toggle: [
    {
      rule: "state names a declared BoolState (Toggle flips it).",
      wrong: `Button(label: "More", onTap: Toggle(state: "query"))`,
      right: `Button(label: "More", onTap: Toggle(state: "expanded"))`,
      states: 'StringState(name: "query", default: ""), BoolState(name: "expanded", default: false)',
    },
  ],
  SetState: [
    {
      rule: "state names a declared state, and value is of its type (text for a StringState, a number for a NumberState…).",
      wrong: `Button(label: "Clear", onTap: SetState(state: "query", value: 0))`,
      right: `Button(label: "Clear", onTap: SetState(state: "query", value: ""))`,
      states: 'StringState(name: "query", default: "")',
    },
  ],
  ForEach: [
    {
      rule: 'as (and indexAs) is a new name, not one already in scope: "p" for a product, not "product" inside another product.',
      wrong: `ForEach(items: ["Tea", "Coffee"], as: "state", child: ${text})`,
      right: `ForEach(items: ["Tea", "Coffee"], as: "drink", child: Text(child: drink), empty: Text(child: "Nothing yet"))`,
    },
  ],
  Embed: [
    {
      rule: "Needs ref or component.",
      wrong: `Embed(variant: "vertical")`,
      right: `Embed(component: "core/product-card", variant: "vertical")`,
    },
  ],
};
