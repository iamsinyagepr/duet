import { DocsShell, Layout } from "./components/Layout";
import { DocsArticle } from "./routes/Docs";
import { guideFor } from "./docs";
import { Home } from "./routes/Home";
import { Reference } from "./routes/Reference";
import { Studio } from "./routes/Studio";
import { Templates } from "./routes/Templates";
import { HOME, pageFor, type Page } from "./pages";
import { url } from "./base";

const NOT_FOUND: Page = { path: "/404", title: "Not found | Duet", description: "There's no page at this address." };

export function App({ path }: { path: string }) {
  const page = pageFor(path) ?? NOT_FOUND;
  let body;
  if (page === HOME) body = <Home />;
  else if (page.path === "/templates") body = <Templates />;
  else if (page.path === "/studio") body = <Studio />;
  else if (page.path === "/docs/reference")
    body = (
      <DocsShell page={page}>
        <Reference />
      </DocsShell>
    );
  else if (guideFor(page.path)) {
    body = (
      <DocsShell page={page}>
        <DocsArticle page={guideFor(page.path)!} />
      </DocsShell>
    );
  } else
    body = (
      <div className="wrap prose" style={{ paddingTop: 64 }}>
        <h1>Not found</h1>
        <p className="intro">There's no page at this address.</p>
        <p>
          <a href={url("/docs")}>Go to the docs</a>
        </p>
      </div>
    );
  return <Layout page={page}>{body}</Layout>;
}
