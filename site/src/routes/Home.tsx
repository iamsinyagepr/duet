import { useEffect, useRef, type CSSProperties, type RefObject } from "react";
import { Code } from "../components/Code";
import { Icon } from "../components/Icon";
import { url } from "../base";

const EXAMPLE = `
Page(
  name: "Menu",
  route: Route(path: "/menu"),
  seo: Seo(title: "Today's menu"),
)

usingServer(
  dishes<Json>(src: Http(url: "https://api.example.com/dishes")),
)

State(
  added: Number(default: 0),
)

Build(
  Column(gap: Space.sm, children: [
    Text(child: "Today's menu", size: FontSize.xl),
    ForEach(items: dishes, as: "dish", child: Row(children: [
      Text(child: dish.name),
      Button(
        label: "Add",
        onTap: SetState(state: "added", value: state.added + 1),
      ),
    ])),
    Text(child: "\${state.added} in your order", color: Color.textMuted),
  ])
)
`;
const EDITOR_SHORTCUTS = [
  ["E", "Edit the page", "Select widgets and change them"],
  ["T", "Page tree", "Find widgets in the layout"],
  ["C", "Code", "The page's source, with completion and checks"],
  ["K", "Claude", "Your Claude Code, with duet check after each edit"],
  ["D", "Devices", "The page at phone, tablet and desktop sizes"],
  ["Shift click", "Select several", "Then wrap, move or delete them"],
  ["Ctrl drag", "Move", "Before, after or into another widget"],
  ["Ctrl ↵", "Save to .duet", "The browser updates on rebuild"],
];

const MOCKUP_PRODUCTS = [
  ["☕", "Breakfast bowl", "Fresh, seasonal and delicious"],
  ["🥐", "Sunday toast", "Sourdough, whipped butter"],
  ["🥗", "Garden salad", "Greens from our local farm"],
  ["🍰", "Daily bake", "Made fresh every morning"],
  ["🥑", "Avocado toast", "Chilli, lemon and herbs"],
  ["🍵", "House blend", "Coffee or tea, your way"],
];

const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

function VisualEditorScreenshot() {
  return (
    <figure
      className="editor-mockup"
      data-parallax="0.06"
      role="img"
      aria-label="Duet's visual editor over a running storefront: a selected product card with resize handles and its property card, and the editor's menu"
    >
      <div className="editor-mockup-browserbar">
        <span>◉</span><span>‹</span><span>›</span>
        <b>localhost:5173/stores/sunday-kitchen/menu</b><span>↻</span>
      </div>
      <div className="editor-mockup-preview">
        <div className="editor-mockup-store">
          <div className="editor-mockup-store-nav">
            <b>Sunday Kitchen</b>
            <span>MENU&nbsp;&nbsp; ABOUT&nbsp;&nbsp; LOCATIONS&nbsp;&nbsp; CONTACT</span>
            <strong>ORDER NOW</strong>
          </div>
          <div className="editor-mockup-store-heading">
            <small>FRESH FROM OUR KITCHEN</small>
            <b>Sunday Kitchen</b>
            <span>Made fresh daily, with love.</span>
          </div>
          <div className="editor-mockup-menu">
            <div className="editor-mockup-categories">
              <b>All items</b><span>Breakfast</span><span>Lunch</span><span>Drinks</span>
            </div>
            <div className="editor-mockup-products">
              {MOCKUP_PRODUCTS.map(([icon, name, description], index) => (
                <div className={"editor-mockup-product" + (index === 0 ? " is-selected" : "")} key={name}>
                  <span className="editor-mockup-food">{icon}</span>
                  <span><b>{name}</b><small>{description}</small></span>
                  <strong>R 85</strong>
                  {index === 0 && (
                    <>
                      <em className="editor-mockup-chip">Box</em>
                      {HANDLES.map((at) => (
                        <i key={at} className={`editor-mockup-handle at-${at}`} />
                      ))}
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="editor-mockup-property">
          <div className="editor-mockup-property-head"><b>Box</b><span>radius</span></div>
          <div className="editor-mockup-property-options">
            <span>none</span><span>sm</span><b>md</b><span>lg</span><span>full</span>
          </div>
          <div className="editor-mockup-property-actions">
            <span>Cancel <kbd>Esc</kbd></span>
            <b>Done <kbd>Ctrl ↵</kbd></b>
          </div>
        </div>
        <div className="editor-mockup-launcher">
          <div className="editor-mockup-launcher-menu">
            {EDITOR_SHORTCUTS.slice(0, 5).map(([key, label], index) => (
              <p key={key} className={index === 0 ? "is-on" : undefined}>
                <span>{label}</span><kbd>{key}</kbd>
              </p>
            ))}
          </div>
          <span className="editor-mockup-launcher-button">D</span>
        </div>
      </div>
    </figure>
  );
}

/* The pages/stores.duet the Foreman picture's editor pane shows, line by line, as [kind, text] runs. */
type Run = [string, string];
const FOREMAN_CODE: Run[][] = [
  [["w", "Page"], ["", "("]],
  [["", "  "], ["k", "name"], ["", ": "], ["s", '"Stores"'], ["", ","]],
  [["", "  "], ["k", "route"], ["", ": "], ["w", "Route"], ["", "(path: "], ["s", '"/stores"'], ["", "),"]],
  [["", "  "], ["k", "seo"], ["", ": "], ["w", "Seo"], ["", "(title: "], ["s", '"Stores"'], ["", "),"]],
  [["", ")"]],
  [],
  [["w", "usingServer"], ["", "("]],
  [["", "  stores"], ["t", "<Store[]>"], ["", "(src: "], ["w", "Tenant"], ["", ".stores(city: query.city)),"]],
  [["", ")"]],
  [],
  [["w", "State"], ["", "("]],
  [["", "  "], ["k", "city"], ["", ": "], ["t", "String"], ["", "(default: "], ["s", '""'], ["", "),"]],
  [["", ")"]],
  [],
  [["w", "Build"], ["", "("]],
  [["", "  "], ["w", "Column"], ["", "("], ["k", "gap"], ["", ": Space.md, "], ["k", "children"], ["", ": ["]],
  [["", "    "], ["w", "SearchField"], ["", "("], ["k", "state"], ["", ": "], ["s", '"city"'], ["", "),"]],
  [["", "    "], ["w", "ForEach"], ["", "("], ["k", "items"], ["", ": stores, "], ["k", "as"], ["", ": "], ["s", '"store"'], ["", ", "], ["k", "child"], ["", ":"]],
  [["", "      "], ["w", "Box"], ["", "("], ["k", "padding"], ["", ": Space.md, "], ["k", "child"], ["", ": "], ["w", "Column"], ["", "("]],
  [["", "        "], ["k", "children"], ["", ": ["]],
  [["", "          "], ["w", "Text"], ["", "("], ["k", "child"], ["", ": store.name),"]],
  [["", "          "], ["w", "Text"], ["", "("], ["k", "child"], ["", ": store.address),"]],
  [["", "        ]"]],
  [["", "      )),"]],
  [["", "    ),"]],
  [["", "  ])"]],
  [["", ")"]],
];

/**
 * Foreman, drawn as it looks in a terminal (upskale-agents' panes view, its colours from that repo's theme.go): the
 * header and agent tabs, the agent's conversation, the file it's editing, the stage, limits and plan cards, then the
 * message box and the key bar.
 */
function ForemanScreenshot() {
  return (
    <figure
      className="foreman-mockup"
      role="img"
      aria-label="Foreman in a terminal: an agent's plan and tool calls building a stores page, the page's Duet source beside it, and the agent's stage, usage limits and plan"
    >
      <div className="fm-line fm-header">
        <span className="fm-accent">♦ foreman</span>
        <span className="fm-grow" />
        <span>
          <span className="fm-dim">5h </span>
          <span className="fm-accent">38%</span>
          <span className="fm-dim"> │ week </span>
          <span className="fm-accent">16%</span>
        </span>
      </div>
      <div className="fm-line fm-tabs">
        <span className="fm-tab is-on">► 1 ○ storefront 2/4</span>
        <span className="fm-tab fm-claude">2 ≡ stores.duet</span>
        <span className="fm-tab fm-blue">3 ○ backend</span>
        <span className="fm-dim">+ new  ctrl+n</span>
      </div>
      <div className="fm-body">
        <section className="fm-pane fm-chat" style={{ "--pane": "var(--fm-accent)" } as CSSProperties}>
          <b className="fm-title">► 1 storefront</b>
          <p>
            <span className="fm-you-mark">»</span> <span className="fm-you">Add a stores page that lists every store, with a search box at the top</span>
          </p>
          <p className="fm-gap">
            <span className="fm-claude">●</span> Plan:
          </p>
          <p className="fm-dim"><span className="fm-accent">√</span> Read the existing pages and components</p>
          <p className="fm-dim"><span className="fm-accent">√</span> Add pages/stores.duet with a search box</p>
          <p className="fm-white"><span className="fm-yellow">►</span> Show each store as a card</p>
          <p>○ Check it with duet check</p>
          <p><b className="fm-blue">► Read</b>  <span className="fm-dim">pages/home.duet</span></p>
          <p className="fm-dim">  └ Page(  (+2 lines)</p>
          <p><b className="fm-blue">► Write</b>  <span className="fm-dim">pages/stores.duet</span></p>
          <p className="fm-dim">  └ File created successfully at: pages/stores.duet</p>
          <p className="fm-wrap">
            <span className="fm-claude">●</span> The page reads <code>Tenant.stores(city: query.city)</code>, so the search box filters by
            city as you type. Each store is a <code>Box</code> with its name and address.
          </p>
          <p><b className="fm-blue">► Bash</b>  <span className="fm-dim">duet check</span></p>
          <p className="fm-dim">  └ 0 problems in 6 files</p>
          <p className="fm-dim">
            ── <span className="fm-accent">√ done</span> · 42s · 5h +2% · week +1% · 1.8k out ──
          </p>
          <span className="fm-foot">
            <span className="fm-chip">opus</span>
            <span className="fm-chip fm-violet-bg">acceptEdits</span>
          </span>
        </section>

        <section className="fm-pane fm-editor" style={{ "--pane": "var(--fm-steel)" } as CSSProperties}>
          <b className="fm-title fm-plain">≡ 2 stores.duet</b>
          {FOREMAN_CODE.map((runs, index) => (
            <p key={index}>
              <span className="fm-num">{index + 1}</span>
              {runs.map(([kind, text], at) => (
                <span key={at} className={kind ? `fm-c-${kind}` : undefined}>
                  {text}
                </span>
              ))}
            </p>
          ))}
          <span className="fm-foot fm-dim">Ln 18, Col 1 · Duet</span>
        </section>

        <div className="fm-side">
          <section className="fm-pane" style={{ "--pane": "var(--fm-accent)" } as CSSProperties}>
            <b className="fm-title">► 1 storefront</b>
            <p><span className="fm-label">stage </span> <b className="fm-accent">Building</b> <span className="fm-accent">●●●○○</span></p>
            <p><span className="fm-label">status</span> ○ idle</p>
            <p><span className="fm-label">model </span> opus</p>
            <p><span className="fm-label">perms </span> <b className="fm-violet">acceptEdits</b></p>
            <span className="fm-foot fm-dim">ctrl+s stage</span>
          </section>
          <section className="fm-pane" style={{ "--pane": "var(--fm-steel)" } as CSSProperties}>
            <b className="fm-title fm-white">Limits</b>
            <p className="fm-meter"><span className="fm-label">5h  </span><i style={{ "--fill": "38%" } as CSSProperties} /><span className="fm-accent">38%</span></p>
            <p className="fm-dim fm-indent">resets in 2h09m</p>
            <p className="fm-meter"><span className="fm-label">week</span><i style={{ "--fill": "16%" } as CSSProperties} /><span className="fm-accent">16%</span></p>
            <p className="fm-dim fm-indent">resets Thu 01:23</p>
            <span className="fm-foot fm-dim">ctrl+u</span>
          </section>
          <section className="fm-pane fm-plan" style={{ "--pane": "var(--fm-steel)" } as CSSProperties}>
            <b className="fm-title fm-white">
              Plan <span className="fm-dim">2/4</span>
            </b>
            <p className="fm-meter fm-meter-full"><i style={{ "--fill": "50%" } as CSSProperties} /></p>
            <p className="fm-dim"><span className="fm-accent">√</span> Read the existing pages…</p>
            <p className="fm-dim"><span className="fm-accent">√</span> Add pages/stores.duet…</p>
            <p className="fm-white"><span className="fm-yellow">►</span> Show each store as a card</p>
            <p>○ Check it with duet check</p>
          </section>
        </div>
      </div>
      <section className="fm-pane fm-input" style={{ "--pane": "var(--fm-accent)" } as CSSProperties}>
        <b className="fm-title">
          » message 1 storefront <span className="fm-chip">opus</span> <span className="fm-chip fm-violet-bg">acceptEdits</span>
        </b>
        <p className="fm-dim">Message storefront · enter to send · ctrl+j for newline · /help</p>
        <span className="fm-foot fm-dim">enter send · ctrl+j new line · tap ctrl for shortcuts</span>
      </section>
      <div className="fm-line fm-keys">
        <span className="fm-key">ctrl</span> <span className="fm-dim">all shortcuts</span>
        <span className="fm-key">enter</span> <span className="fm-dim">send</span>
        <span className="fm-key">ctrl+l</span> <span className="fm-dim">next pane</span>
      </div>
    </figure>
  );
}

const EDITOR_FEATURES: { keys: string[]; title: string; text: string }[] = [
  {
    keys: ["E"],
    title: "Select and edit",
    text: "Click a widget and its properties open on a card beside it. Shift+click selects several to wrap, move or delete.",
  },
  {
    keys: ["Ctrl", "drag"],
    title: "Resize and move",
    text: "Drag a widget's handles to resize it, or type its size. Ctrl+drag moves it before, after or into another.",
  },
  {
    keys: ["C"],
    title: "Code beside the page",
    text: "The page's source next to what it draws, with completion and the checker's messages as you type.",
  },
  {
    keys: ["K"],
    title: "Ask Claude",
    text: "Your own Claude Code, run in the project's folder, with duet check after each of its edits.",
  },
];

const LANGUAGE_POINTS: { icon: "layers" | "check" | "database"; title: string; text: string }[] = [
  {
    icon: "layers",
    title: "Two targets, one source",
    text: "duet build --target web writes a TanStack Start site, rendered on the server with its SEO in the HTML. --target flutter writes a Flutter app.",
  },
  {
    icon: "check",
    title: "Checked as you type",
    text: "An unknown widget, a misspelt token, data read before it's fetched: each comes with a message that says what to write instead, in VS Code, any editor running duet lsp, and CI.",
  },
  {
    icon: "database",
    title: "Typed data from any API",
    text: "Declare what a page reads and where from. The website fetches it on its server and sends the browser only the fields the page reads.",
  },
];

const STEPS = [
  ["Start a project", "A website, a Flutter app, or one of 25 storefront templates."],
  ["Run it", "The site with the visual editor over it, rebuilt as you save."],
  ["Build it", "A Node server for the web, or a Flutter project."],
];

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="keys">
      {keys.map((key) => (
        <kbd key={key}>{key}</kbd>
      ))}
    </span>
  );
}

const delay = (index: number) => ({ "--reveal-delay": `${index * 80}ms` }) as CSSProperties;

/**
 * The home page's scroll effects: [data-reveal] blocks fade and rise in as they enter the screen, and [data-parallax]
 * ones drift at their own speed (the value, a fraction of how far the page has scrolled past them). Neither runs for
 * prefers-reduced-motion, and without JavaScript everything is simply shown: the hiding class is only added here.
 */
function useScrollEffects(root: RefObject<HTMLDivElement>) {
  useEffect(() => {
    const page = root.current;
    if (!page || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const revealed = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("is-revealed");
          revealed.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    page.querySelectorAll("[data-reveal]").forEach((element) => revealed.observe(element));
    page.classList.add("reveal-ready");

    const drifting = [...page.querySelectorAll<HTMLElement>("[data-parallax]")];
    const wide = window.matchMedia("(min-width: 961px)");
    let frame = 0;
    const place = () => {
      frame = 0;
      const middle = window.innerHeight / 2;
      for (const element of drifting) {
        if (!wide.matches) {
          element.style.removeProperty("--parallax-y");
          continue;
        }
        const box = element.getBoundingClientRect();
        if (box.bottom < -200 || box.top > window.innerHeight + 200) continue;
        const speed = Number(element.dataset.parallax) || 0;
        element.style.setProperty("--parallax-y", `${((box.top + box.height / 2 - middle) * speed).toFixed(1)}px`);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      revealed.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      page.classList.remove("reveal-ready");
    };
  }, [root]);
}

export function Home() {
  const root = useRef<HTMLDivElement>(null);
  useScrollEffects(root);

  return (
    <div className="home-page" ref={root}>
      <section className="hero">
        <div className="wrap">
          <div className="hero-intro" data-parallax="-0.08">
            <span className="eyebrow">.duet · visual editor · open source · MIT</span>
            <h1>
              Write it once.
              <br />
              Ship <span className="hl">everywhere.</span>
            </h1>
            <p className="lede">
              Duet is a small, readable language for interfaces, with a visual editor over your running site. One source builds a
              server-rendered website and a Flutter app.
            </p>
            <div className="hero-install window-code">
              <Code lang="sh" title="Terminal">{`$ npm create @upskale/duet@latest my-app`}</Code>
            </div>
          </div>
          <VisualEditorScreenshot />
        </div>
      </section>

      <section className="home-section">
        <div className="wrap">
          <header className="section-head" data-reveal>
            <div>
              <span className="eyebrow">Visual editor</span>
              <h2>
                Edit the page where you see it.
                <span className="muted"> Saved to your .duet files.</span>
              </h2>
            </div>
            <div>
              <p>
                <code>npx duet dev</code> serves your site with the editor over it. Press <kbd>E</kbd> on the page to start.
              </p>
              <a className="text-link" href={url("/docs/getting-started#visual-editing")}>
                Explore visual editing <Icon name="arrow-right" />
              </a>
            </div>
          </header>
          <div className="feature-grid">
            {EDITOR_FEATURES.map((feature, index) => (
              <article className="feature-card" key={feature.title} data-reveal style={delay(index)}>
                <Keys keys={feature.keys} />
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </article>
            ))}
          </div>
          <p className="shortcut-strip" data-reveal>
            <span><kbd>T</kbd> Page tree</span>
            <span><kbd>D</kbd> Devices</span>
            <span><kbd>Ctrl</kbd><kbd>Z</kbd> Undo</span>
            <span><kbd>Ctrl</kbd><kbd>↵</kbd> Save to .duet</span>
            <span><kbd>Esc</kbd> Cancel</span>
          </p>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap">
          <header className="section-head" data-reveal>
            <div>
              <span className="eyebrow">The language</span>
              <h2>
                A language with one job.
                <span className="muted"> Reads top to bottom.</span>
              </h2>
            </div>
            <div>
              <p>
                Duet describes what a screen shows and what it does: its route, its data, its state, then what it draws. It
                doesn't try to be a general-purpose language.
              </p>
              <a className="text-link" href={url("/docs/language")}>
                Read the language guide <Icon name="arrow-right" />
              </a>
            </div>
          </header>
          <div className="split">
            <div className="window-code split-code" data-reveal>
              <Code lang="duet" title="pages/menu.duet">{EXAMPLE}</Code>
            </div>
            <ul className="point-list">
              {LANGUAGE_POINTS.map((point, index) => (
                <li key={point.title} data-reveal style={delay(index + 1)}>
                  <span className="icon-tile">
                    <Icon name={point.icon} />
                  </span>
                  <div>
                    <h3>{point.title}</h3>
                    <p>{point.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="home-section">
        <div className="wrap">
          <div className="split split-steps">
            <div data-reveal>
              <span className="eyebrow">Getting started</span>
              <h2>
                From nothing to a running site.
                <span className="muted"> In three commands.</span>
              </h2>
              <ol className="step-list">
                {STEPS.map(([title, text]) => (
                  <li key={title}>
                    <h3>{title}</h3>
                    <p>{text}</p>
                  </li>
                ))}
              </ol>
            </div>
            <div className="window-code" data-reveal style={delay(1)}>
              <Code lang="sh" title="Terminal">{`# start a project
$ npm create @upskale/duet@latest my-app

# run it, with the visual editor
$ cd my-app
$ npx duet dev

# build it
$ npx duet build --target web`}</Code>
            </div>
          </div>
        </div>
      </section>

      <section className="home-section home-foreman">
        <div className="wrap">
          <header className="section-head" data-reveal>
            <div>
              <span className="eyebrow">Foreman</span>
              <h2>
                Build it with agents.
                <span className="muted"> Side by side.</span>
              </h2>
            </div>
            <div>
              <p>
                Foreman runs several Claude Code agents in one terminal, each on its own tab with its plan and progress, beside
                the files they're editing.
              </p>
              <a className="text-link" href="https://github.com/iamsinyagepr/foreman">
                See Foreman on GitHub <Icon name="arrow-right" />
              </a>
            </div>
          </header>
          <div data-reveal data-parallax="0.04">
            <ForemanScreenshot />
          </div>
        </div>
      </section>

      <section className="home-section home-cta">
        <div className="wrap">
          <div className="cta-panel" data-reveal>
            <div>
              <h2>Start building with Duet.</h2>
              <p>Open source, MIT licensed. A website and a Flutter app from the same files.</p>
              <div className="cta-links">
                <a className="text-link" href={url("/docs/getting-started")}>
                  Read the docs <Icon name="arrow-right" />
                </a>
                <a className="text-link" href={url("/templates")}>
                  Browse templates <Icon name="arrow-right" />
                </a>
              </div>
            </div>
            <div className="window-code">
              <Code lang="sh" title="Terminal">{`$ npm create @upskale/duet@latest my-app`}</Code>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
