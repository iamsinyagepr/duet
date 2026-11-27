import { useEffect, useRef, useState } from "react";
import { Code, highlightDuet } from "../components/Code";
import { Icon } from "../components/Icon";
import { GITHUB } from "../pages";

const EXAMPLE = `
Page(name: "Menu", route: Route(path: "/menu"), seo: Seo(title: "Today's menu"))

usingServer(
  dishes<Json>(src: Http(url: "https://api.example.com/dishes")),
)

State(
  added: Number(default: 0),
)

Build(
  Column(gap: Space.sm, children: [
    Text(child: "Today's menu", size: FontSize.xl, weight: FontWeight.bold),
    ForEach(items: dishes, as: "dish", child: Row(justify: Justify.between, children: [
      Text(child: dish.name),
      Button(label: "Add", onTap: SetState(state: "added", value: state.added + 1)),
    ])),
    Text(child: "\${state.added} in your order", color: Color.textMuted),
  ])
)
`;
const ANIMATED_SOURCE = EXAMPLE.trim();

const DISHES = [
  { name: "Shakshuka", note: "Eggs, tomato, harissa" },
  { name: "Bunny chow", note: "Bean curry, quarter loaf" },
  { name: "Malva pudding", note: "With custard" },
];

type FeatureArtKind = "targets" | "checks" | "data";

function FeatureArtwork({ kind }: { kind: FeatureArtKind }) {
  return (
    <svg className={`feature-art art-${kind}`} viewBox="0 0 110 86" aria-hidden="true">
      {kind === "targets" && (
        <>
          <circle className="art-wash" cx="31" cy="43" r="31" />
          <circle className="art-orbit" cx="31" cy="43" r="21" />
          <circle className="art-fill" cx="31" cy="43" r="10" />
          <circle className="art-core" cx="31" cy="43" r="3" />
          <path className="art-draw" d="M55 43h38m-9-9 9 9-9 9" />
          <circle className="art-dot" cx="91" cy="19" r="4" />
          <circle className="art-dot" cx="91" cy="67" r="4" />
        </>
      )}
      {kind === "checks" && (
        <>
          <path className="art-draw" d="M10 25h28M10 37h21M10 49h25" />
          <circle className="art-wash" cx="75" cy="43" r="33" />
          <circle className="art-fill" cx="75" cy="43" r="23" />
          <path className="art-check" d="m64 43 8 8 15-18" />
          <circle className="art-dot" cx="41" cy="63" r="3" />
        </>
      )}
      {kind === "data" && (
        <>
          <circle className="art-wash" cx="55" cy="43" r="36" />
          <path className="art-draw" d="m19 43 36-25 36 25-36 25-36-25Zm36-25v50m-36-25h72" />
          <circle className="art-fill" cx="19" cy="43" r="7" />
          <circle className="art-fill" cx="55" cy="18" r="7" />
          <circle className="art-fill" cx="91" cy="43" r="7" />
          <circle className="art-fill" cx="55" cy="68" r="7" />
          <circle className="art-core" cx="55" cy="43" r="6" />
        </>
      )}
    </svg>
  );
}

function AnimatedSandbox() {
  const [visibleLength, setVisibleLength] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);
  const codeRef = useRef<HTMLPreElement>(null);
  const source = ANIMATED_SOURCE.slice(0, visibleLength);
  const title =
    /Text\s*\(\s*child:\s*"((?:[^"\\]|\\.)*)"/.exec(source)?.[1]?.replace(/\\"/g, '"') ?? "Your page";
  const buttonLabel =
    /Button\s*\(\s*label:\s*"((?:[^"\\]|\\.)*)"/.exec(source)?.[1]?.replace(/\\"/g, '"') ?? "Add";
  const hasList = /\bForEach\s*\(/.test(source);
  const hasState = /\badded\s*:\s*Number\s*\(/.test(source);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener("change", updatePreference);
    return () => preference.removeEventListener("change", updatePreference);
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      setVisibleLength(ANIMATED_SOURCE.length);
      return;
    }

    let cursor = 0;
    let timeout = 0;
    const typeNext = () => {
      cursor = Math.min(cursor + 3, ANIMATED_SOURCE.length);
      setVisibleLength(cursor);
      if (cursor === ANIMATED_SOURCE.length) {
        timeout = window.setTimeout(() => {
          cursor = 0;
          setVisibleLength(0);
          timeout = window.setTimeout(typeNext, 350);
        }, 1800);
      } else {
        timeout = window.setTimeout(typeNext, 30);
      }
    };

    setVisibleLength(0);
    timeout = window.setTimeout(typeNext, 500);
    return () => window.clearTimeout(timeout);
  }, [reducedMotion]);

  useEffect(() => {
    if (codeRef.current) codeRef.current.scrollTop = reducedMotion ? 0 : codeRef.current.scrollHeight;
  }, [visibleLength, reducedMotion]);

  return (
    <section className="sandbox" aria-label="Animated Duet code and live preview">
      <div className="sandbox-grid">
        <div className="sandbox-editor">
          <div className="sandbox-toolbar">
            <span>
              <i /> pages/menu.duet
            </span>
            <div className="editor-toolbar-actions">
              <span>Duet DSL</span>
              <span className="writing-indicator">
                <i aria-hidden="true" />
                {reducedMotion ? "READY" : "WRITING"}
              </span>
            </div>
          </div>
          <div
            className="editor-surface"
            role="img"
            aria-label="Duet DSL is typed here while the live preview updates"
          >
            <pre ref={codeRef} className="editor-highlight animated-code" aria-hidden="true">
              <code>
                {highlightDuet(source)}
                <span className="typing-cursor" />
              </code>
            </pre>
          </div>
          <div className="sandbox-editor-foot">
            <span>Changes update the preview</span>
            <a href="/docs/language">DSL guide ↗</a>
          </div>
        </div>

        <div className="sandbox-output">
          <div className="preview-bar">
            <i />
            <i />
            <i />
            <span>localhost:5173/menu</span>
            <b>LIVE</b>
          </div>
          <div className="preview-body">
            <strong className="preview-title">{title}</strong>
            {hasList &&
              DISHES.map((dish) => (
                <div className="dish" key={dish.name}>
                  <span>
                    <b>{dish.name}</b>
                    <br />
                    <small>{dish.note}</small>
                  </span>
                  {/\bButton\s*\(/.test(source) && (
                    <span className="mini-button static-preview-button" aria-hidden="true">
                      <Icon name="plus" />
                      {buttonLabel}
                    </span>
                  )}
                </div>
              ))}
            {hasState && (
              <small className="preview-count">0 in your order</small>
            )}
          </div>
          <p className="sandbox-note">
            Watch the live preview change as this Duet file is written.
          </p>
        </div>
      </div>
    </section>
  );
}

const STUDIO_CODE_LINES = [
  { kind: "accent", text: 'Page(name: "Menu", route: Route(path: "/stores/$storeId"))' },
  { kind: "", text: "" },
  { kind: "accent", text: "usingServer(" },
  { kind: "", text: "  cats < Page < Category > > (" },
  { kind: "", text: "    src: Tenant.categories(store: route.storeId)," },
  { kind: "", text: "  )" },
  { kind: "", text: ")" },
  { kind: "", text: "" },
  { kind: "accent", text: "usingClient(" },
  { kind: "", text: "  cart < Cart > (src: Client.cart())," },
  { kind: "", text: "  store < Store > (src: Client.store())," },
  { kind: "", text: "  products < Product[] > (src: Tenant.products(store: store.id))," },
  { kind: "", text: ")" },
  { kind: "", text: "" },
  { kind: "accent", text: "State(" },
  { kind: "", text: '  category: String(default: "*"),' },
  { kind: "", text: '  query: String(default: ""),' },
  { kind: "", text: ")" },
  { kind: "", text: "" },
  { kind: "accent", text: "Build(" },
  { kind: "", text: "  search: SearchField(" },
  { kind: "", text: '    state: "query",' },
  { kind: "", text: '    ariaLabel: "Search the menu",' },
  { kind: "", text: '    placeholder: "Search the menu",' },
  { kind: "", text: "    style: Style(" },
  { kind: "", text: "      background: Color.surface," },
  { kind: "", text: "      border: Border(" },
  { kind: "", text: "        width: 1," },
  { kind: "", text: "        color: Color.border" },
  { kind: "", text: "      )" },
  { kind: "", text: "    )" },
  { kind: "", text: "  )" },
  { kind: "accent", text: ")" },
];

function StudioScreenshot() {
  return (
    <figure
      className="studio-mockup"
      role="img"
      aria-label="Upskale Studio interface showing a storefront preview beside its Duet source editor"
    >
      <div className="studio-mockup-topbar">
        <div className="studio-mockup-brand"><span>F</span> Upskale Studio</div>
        <div className="studio-mockup-toplinks">
          <span>◆ &nbsp;Studio</span>
          <span>Usage</span>
          <span>◐ &nbsp;Dark theme</span>
        </div>
        <div className="studio-mockup-search">⌕ &nbsp;Search Duet and the web</div>
        <span className="studio-mockup-help">Help</span>
        <span className="studio-mockup-avatar">K</span>
      </div>
      <div className="studio-mockup-toolbar">
        <span className="studio-mockup-project">☰ &nbsp;menu.duet &nbsp;⌄</span>
        <span className="studio-mockup-tool-separator" />
        <span>＋</span><span>Inspect</span>
        <span className="studio-mockup-device">▯</span>
        <span className="studio-mockup-device">▯</span>
        <span className="studio-mockup-device">▰</span>
        <span className="studio-mockup-tool-separator" />
        <span>▣</span><span>⌕</span><span>◐</span>
        <span className="studio-mockup-toolbar-spacer" />
        <span>▶</span><span>⋮</span>
      </div>
      <div className="studio-mockup-workspace">
        <aside className="studio-mockup-rail" aria-hidden="true">
          <span>‹</span><span>▦</span><span>☷</span><span>◫</span><span>✿</span><span>▣</span><span>◉</span><span>⚙</span>
          <i />
        </aside>
        <div className="studio-mockup-preview">
          <div className="studio-mockup-laptop">
            <div className="studio-mockup-browser">
              <div className="studio-mockup-browserbar">
                <span>◉</span><span>‹</span><span>›</span>
                <b>Sunday Kitchen Storefront</b><span>↻</span>
              </div>
              <div className="studio-mockup-store">
                <div className="studio-mockup-store-nav">
                  <b>Sunday Kitchen</b>
                  <span>MENU&nbsp;&nbsp; ABOUT&nbsp;&nbsp; LOCATIONS&nbsp;&nbsp; CONTACT</span>
                  <strong>ORDER NOW</strong>
                </div>
                <div className="studio-mockup-store-heading">
                  <small>FRESH FROM OUR KITCHEN</small>
                  <b>Sunday Kitchen Storefront</b>
                  <span>Made fresh daily, with love.</span>
                </div>
                <div className="studio-mockup-menu">
                  <div className="studio-mockup-categories">
                    <b>All items</b><span>Breakfast</span><span>Lunch</span><span>Drinks</span>
                  </div>
                  <div className="studio-mockup-products">
                    {[
                      ["☕", "Breakfast bowl", "Fresh, seasonal and delicious"],
                      ["🥐", "Sunday toast", "Sourdough, whipped butter"],
                      ["🥗", "Garden salad", "Greens from our local farm"],
                      ["🍰", "Daily bake", "Made fresh every morning"],
                      ["🥑", "Avocado toast", "Chilli, lemon and herbs"],
                      ["🍵", "House blend", "Coffee or tea, your way"],
                    ].map(([icon, name, description]) => (
                      <div className="studio-mockup-product" key={name}>
                        <span className="studio-mockup-food">{icon}</span>
                        <span><b>{name}</b><small>{description}</small></span>
                        <strong>R 85</strong>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
            <div className="studio-mockup-laptop-base" />
            <small className="studio-mockup-device-label">1470×956 / 33% / MacBook Air 13-inch</small>
          </div>
        </div>
        <section className="studio-mockup-editor" aria-hidden="true">
          <div className="studio-mockup-tabs"><b>menu.duet</b><span>+</span><span>Route</span><span>Data</span><span>SEO</span></div>
          <div className="studio-mockup-code">
            {STUDIO_CODE_LINES.map((line, index) => (
              <div className="studio-mockup-code-line" key={index}>
                <span className="studio-mockup-line-number">{index + 1}</span>
                <code className={line.kind ? "is-block" : undefined}>{highlightDuet(line.text || "\u00a0")}</code>
              </div>
            ))}
          </div>
          <div className="studio-mockup-editor-status">
            <span>F Format</span><span>−</span><span>Zoom</span><span>+</span><span>◉ Preview</span><span>Ln 1, Col 1</span>
          </div>
        </section>
      </div>
    </figure>
  );
}

export function Home() {
  return (
    <div className="home-page">
      <section className="hero">
        <div className="wrap">
          <div className="hero-intro">
            <span className="eyebrow">.duet · open source · MIT</span>
            <h1>
              Write it once.
              <br />
              Ship <span className="hl">everywhere.</span>
            </h1>
            <p className="lede">
              Duet is a small, readable language for interfaces. One source builds a server-rendered website and a Flutter app.
            </p>
            <div className="actions">
              <a className="button primary" href="/docs/getting-started">
                <Icon name="arrow-right" />
                Get started
              </a>
              <a className="button secondary" href={GITHUB}>
                <Icon name="github" />
                View on GitHub
              </a>
            </div>
          </div>
          <AnimatedSandbox />
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="visual-editor-card">
            <div>
              <span className="eyebrow">DUET DEV · LIVE SERVER</span>
              <h2>Edit the page where you see it.</h2>
              <p>
                Start your site with <code>duet dev</code> and edit the running page directly. Select widgets, change their
                properties, move them around, and save the result back to your <code>.duet</code> files.
              </p>
              <Code lang="sh">{`$ npx duet dev`}</Code>
              <a className="button primary" href="/docs/getting-started#visual-editing">
                <Icon name="edit" />
                Explore visual editing
              </a>
            </div>
            <div className="visual-editor-tools" aria-label="Duet live editor tools">
              <div>
                <span className="visual-editor-mark">F</span>
                <strong>Page editor</strong>
                <small>Running locally</small>
              </div>
              <p>
                <kbd>E</kbd>
                <span>Edit the page</span>
                <small>Select and change widgets</small>
              </p>
              <p>
                <kbd>T</kbd>
                <span>Page tree</span>
                <small>Find widgets in the layout</small>
              </p>
              <p>
                <kbd>Drag</kbd>
                <span>Move and wrap</span>
                <small>Rearrange widgets on the page</small>
              </p>
              <p>
                <kbd>Ctrl ↵</kbd>
                <span>Save to .duet</span>
                <small>The browser updates on rebuild</small>
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>A language with one job</h2>
          <p>
            Duet describes what a screen shows and what it does. It doesn't try to be a general-purpose language, so a page reads
            top to bottom: its route, its data, its state, then what it draws.
          </p>
          <div className="cards">
            <div className="card">
              <FeatureArtwork kind="targets" />
              <h3>Two targets, one source</h3>
              <p>
                <code>duet build --target web</code> writes a TanStack Start site, rendered on the server with its SEO in the HTML.{" "}
                <code>--target flutter</code> writes a Flutter app. Both come from the same files.
              </p>
            </div>
            <div className="card">
              <FeatureArtwork kind="checks" />
              <h3>Checked as you type</h3>
              <p>
                An unknown widget, a misspelt token, a parameter that's missing, data read before it's fetched: each comes with a
                message that says what to write instead, in the editor and in CI.
              </p>
              <Code lang="text">{`pages/home.duet:11:43: error: Unknown token: FontSize.huge`}</Code>
            </div>
            <div className="card">
              <FeatureArtwork kind="data" />
              <h3>Typed data from any API</h3>
              <p>
                Declare what a page reads, <code>dish&lt;Product&gt;</code>, and where from. The website fetches it on its server and
                sends the browser only the fields the page reads.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>From nothing to a running site</h2>
          <div className="steps">
            <div className="step">
              <h3>Start a project</h3>
              <p>A website, a Flutter app, or a storefront.</p>
              <Code lang="sh">{`$ npm create @upskale/duet@latest my-app`}</Code>
            </div>
            <div className="step">
              <h3>Run it</h3>
              <p>Every save rebuilds only what changed.</p>
              <Code lang="sh">{`$ cd my-app
$ npx duet dev`}</Code>
            </div>
            <div className="step">
              <h3>Build it</h3>
              <p>A Node server for the web, or a Flutter project.</p>
              <Code lang="sh">{`$ npx duet build --target web`}</Code>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <h2>Editors included</h2>
          <p>
            The VS Code extension adds highlighting, the checker's diagnostics as you type, completion and hover. It runs{" "}
            <code>duet lsp</code>, so any editor with a language client gets the same.
          </p>
          <div className="actions" style={{ marginTop: 20 }}>
            <a className="button secondary" href="/docs/editors">
              <Icon name="book" />
              Editor support
            </a>
            <a className="button secondary" href="/docs/reference">
              <Icon name="code" />
              Widget reference
            </a>
          </div>
        </div>
      </section>

      <div className="band">
        <div className="wrap">
          <p>
            <strong>Duet runs Upskale Studio.</strong> Every page and storefront built in Studio is written in Duet, and the same
            compiler builds them.
          </p>
          <StudioScreenshot />
          <a className="button secondary" href="https://upskalelabs.dev/products/studio">
            <Icon name="sparkles" />
            See Upskale Studio
          </a>
        </div>
      </div>
    </div>
  );
}
