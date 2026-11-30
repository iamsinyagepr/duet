import { Code } from "../components/Code";
import { Icon } from "../components/Icon";
import { url } from "../base";
import { GITHUB } from "../pages";

/** The desktop app's installer: its releases repo's latest (Velopack's Setup.exe). */
const WINDOWS = "https://github.com/iamsinyagepr/studio-desktop/releases/latest/download/UpskaleStudio-win-Setup.exe";
/** The web app, built into this site (pages.yml). */
const WEB = url("/studio/app/index.html");

const PAGE = `Page(name: "Menu", route: Route(path: "/menu"))

Build(
  Column(gap: Space.md, children: [
    Text(child: "Today's menu", size: FontSize.xl),
    ProductCard(product: dish),
  ])
)`;

const TREE = [
  ["Page", "Menu", 0],
  ["Column", "gap: md", 1],
  ["Text", "Today's menu", 2],
  ["ProductCard", "dish", 2],
] as const;

/** The workbench: the tree, the canvas and the code, the way Studio lays them out. */
function Workbench() {
  return (
    <figure className="bench" aria-label="Duet Studio: a page's widget tree, its live preview, and its .duet source side by side">
      <div className="bench-bar" aria-hidden="true">
        <span className="bench-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="bench-path">~/projects/sunday-kitchen</span>
        <span className="bench-git">
          main · <b>2 changed</b>
        </span>
      </div>
      <div className="bench-panes" aria-hidden="true">
        <div className="bench-tree">
          <p className="bench-label">pages/menu.duet</p>
          {TREE.map(([widget, note, depth], i) => (
            <div key={widget + i} className={`bench-node${i === 3 ? " is-selected" : ""}`} style={{ paddingLeft: 8 + depth * 14 }}>
              <b>{widget}</b> <span>{note}</span>
            </div>
          ))}
          <p className="bench-label">components/</p>
          <div className="bench-node" style={{ paddingLeft: 8 }}>
            <b>ProductCard</b>
          </div>
        </div>
        <div className="bench-canvas">
          <div className="bench-phone">
            <p className="bench-title">Today's menu</p>
            <div className="bench-card is-selected">
              <span className="bench-thumb" />
              <span>
                <b>Breakfast bowl</b>
                <small>Fresh, seasonal</small>
              </span>
              <em>R89</em>
            </div>
            <div className="bench-card">
              <span className="bench-thumb" />
              <span>
                <b>Sunday toast</b>
                <small>Sourdough, butter</small>
              </span>
              <em>R65</em>
            </div>
          </div>
        </div>
        <div className="bench-code">
          <Code lang="duet" title="pages/menu.duet">
            {PAGE}
          </Code>
        </div>
      </div>
      <figcaption className="bench-caption">The same files the duet CLI builds. Studio only edits them.</figcaption>
    </figure>
  );
}

const OWN = [
  {
    icon: "layers" as const,
    title: "A folder, not an account",
    body: "Open any Duet project folder, or save a new one to a folder you choose. duet.json, pages/, components/: plain files. Studio writes back only what you changed, and never touches anything else in the folder.",
  },
  {
    icon: "github" as const,
    title: "Your git, your remote",
    body: "Source control runs your own git, signed in however your git already is: commit, push and pull to GitHub, GitLab or your own server. In the browser, commit to your GitHub repo with a token that never leaves it.",
  },
  {
    icon: "sparkles" as const,
    title: "Your Claude, if you want it",
    body: "Edit with your own Claude Code, beside the canvas or in foreman. Right-click a widget, Prompt at…, and it arrives with the file, line and widget attached. Studio's tools keep each change checked.",
  },
];

const NEVER = ["No sign-up", "No cloud copy of your work", "No lock-in: it's the duet CLI's format", "No telemetry", "MIT licensed"];

export function Studio() {
  return (
    <div className="studio-page">
      <section className="studio-hero">
        <div className="wrap">
          <p className="studio-kicker">
            <Icon name="edit" /> Duet Studio
          </p>
          <h1>
            Build it visually.
            <br />
            <span>Keep it in your files.</span>
          </h1>
          <p className="studio-lede">
            The visual editor for Duet: a live preview, the widget tree, properties and the code side by side, for websites and Flutter apps.
            Open source, no account, and your project is always a folder you own.
          </p>
          <div className="studio-actions">
            <a className="button primary" href={WINDOWS}>
              <Icon name="monitor" /> Download for Windows
            </a>
            <a className="button secondary" href={WEB}>
              Open in the browser <Icon name="arrow-right" />
            </a>
          </div>
          <p className="studio-fine">
            The browser version needs Chrome or Edge to open folders. macOS: build it from source (below) for now.
          </p>
        </div>
        <div className="wrap">
          <Workbench />
        </div>
      </section>

      <section className="studio-own wrap" aria-labelledby="own">
        <h2 id="own">Yours, start to finish</h2>
        <div className="studio-own-grid">
          {OWN.map((item) => (
            <article key={item.title}>
              <span className="studio-own-icon">
                <Icon name={item.icon} />
              </span>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
        <ul className="studio-never" aria-label="What Duet Studio never does">
          {NEVER.map((item) => (
            <li key={item}>
              <Icon name="check" /> {item}
            </li>
          ))}
        </ul>
      </section>

      <section className="studio-flow wrap" aria-labelledby="flow">
        <h2 id="flow">From a folder to a pushed commit</h2>
        <ol className="studio-steps">
          <li>
            <h3>Start or open</h3>
            <p>
              Make a project with the CLI, or start from a template in Studio and save it to a folder. Already have one? Open folder.
            </p>
            <Code lang="sh" title="Terminal">{`$ npm create @upskale/duet@latest my-app`}</Code>
          </li>
          <li>
            <h3>Edit</h3>
            <p>
              Drag, wrap and restyle widgets on the canvas, or type in the code. Every change is checked by the same checker as <code>duet check</code>.
            </p>
          </li>
          <li>
            <h3>Commit and push</h3>
            <p>Source control shows what changed, file by file. Commit with a message, push to your remote. Or use any git tool you like: it's a folder.</p>
            <Code lang="sh" title="Terminal">{`$ git log --oneline
3f2c9a1 Menu: bigger dish cards`}</Code>
          </li>
          <li>
            <h3>Build anywhere</h3>
            <p>
              <code>duet build</code> turns the same folder into a React website or a Flutter app, on your machine or in your CI.
            </p>
          </li>
        </ol>
      </section>

      <section className="studio-source wrap" aria-labelledby="source">
        <div>
          <h2 id="source">Open source</h2>
          <p>
            Duet Studio lives in the Duet repository, under MIT. Read it, run it from source, change it, ship your own. Optional extras, like
            connecting a business for live data and releases, are off until you turn them on.
          </p>
          <p className="studio-actions">
            <a className="button secondary" href={`${GITHUB}/tree/main/studio`}>
              <Icon name="github" /> studio/ on GitHub
            </a>
            <a className="button secondary" href={url("/docs/getting-started")}>
              <Icon name="book" /> Getting started
            </a>
          </p>
        </div>
        <Code lang="sh" title="From source">{`$ git clone https://github.com/iamsinyagepr/duet
$ cd duet/studio
$ npm install
$ npm run dev            # the web app
$ npm run desktop:dev    # the desktop app (Rust)`}</Code>
      </section>
    </div>
  );
}
