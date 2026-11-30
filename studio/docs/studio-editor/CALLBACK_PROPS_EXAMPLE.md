# Callback props

Declare `ActionOption` in a reusable component to accept a parent action. Use
`onTap: options.onToggle` to run it, or forward it to another component with
`onToggle: options.onToggle`. The callback runs with the state, options, loop
variables and form scope of the component that supplied the action. It is not
executed while rendering. An omitted callback does nothing.

Create components named **MenuToggle** and **MenuHeader**, and paste their
respective sources below. Use the third source for the page. The menu state lives
on the page; the trigger reaches it through two reusable components. Each
component's own state remains independent.

```cdsl
Component(
  dsl: 1, id: "example/menu-toggle", name: "MenuToggle", kind: Kind.section,
  description: "A menu trigger with parent-owned actions.",
  options: [
    BoolOption(name: "open", default: false),
    ActionOption(name: "onToggle"),
    ActionOption(name: "onSelect"),
  ],
  variants: [Variant(id: "default", label: "Default", build:
    Row(gap: Space.sm, children: [
      Button(label: options.open ? "Close menu" : "Open menu", onTap: options.onToggle),
      Button(label: "Choose profile", onTap: RunAction(action: options.onSelect, value: "profile")),
    ])
  )],
)
```

```cdsl
Component(
  dsl: 1, id: "example/menu-header", name: "MenuHeader", kind: Kind.section,
  description: "Forward values and callbacks to the trigger.",
  options: [
    BoolOption(name: "open", default: false),
    ActionOption(name: "onToggle"),
    ActionOption(name: "onSelect"),
  ],
  variants: [Variant(id: "default", label: "Default", build:
    MenuToggle(open: options.open, onToggle: options.onToggle, onSelect: options.onSelect)
  )],
)
```

```cdsl
Component(
  dsl: 1, id: "example/menu-page", name: "MenuPage", kind: Kind.section,
  description: "Page-owned state controlled through callback props.",
  states: [
    BoolState(name: "menuOpen", default: false),
    StringState(name: "selected", default: "none"),
  ],
  variants: [Variant(id: "default", label: "Default", build:
    Stack(children: [
      Scaffold(
        appBar: Box(height: 64, background: Color.surface, child:
          MenuHeader(
            open: state.menuOpen,
            onToggle: Toggle(state: "menuOpen"),
            onSelect: Actions(actions: [
              SetState(state: "selected", value: event.value),
              SetState(state: "menuOpen", value: false),
            ]),
          )
        ),
        body: Text(child: "Selected: ${state.selected}"),
      ),
      Positioned(top: 64, right: 8, width: 220, child:
        If(condition: state.menuOpen, then:
          Box(background: Color.surface, padding: Space.md, child:
            Column(gap: Space.sm, children: [
              Text(child: "Dropdown content"),
              Button(label: "Dismiss dropdown", onTap: SetState(state: "menuOpen", value: false)),
            ])
          )
        )
      ),
    ])
  )],
)
```

`RunAction` can send a value as `event.value`; direct callbacks also receive
`input` when used as a form field's `onChanged`. Callbacks are preview actions,
not arbitrary JavaScript functions, and do not persist state across pages.

Search and input fields do not require `state`. A child can declare only
`ActionOption(name: "onSearch")` and render
`SearchField(label: "Search", onChanged: options.onSearch)`. The parent supplies
`onSearch: SetState(state: "selected", value: input.value)`. The field retains its
editable text automatically; only the parent needs a declared StringState.
Alternatively, use `RunAction(action: options.onSearch, value: input.value)` in
the child and read `event.value` in the parent. Fields inside a Form still need
a `name` or a state binding so their values can be collected.
