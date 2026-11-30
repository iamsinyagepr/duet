// Pushing to and pulling from the person's own GitHub (src/lib/studio/github.ts),
// against a fake of GitHub's API: a pull takes their changes, keeps ours,
// and asks about files both sides changed; a push sends only what changed
// and refuses when the branch moved since.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/lib/studio/github.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
  logLevel: "silent",
});
const github = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));

/** A tiny GitHub: one branch, its commits as trees of path → text. */
function fakeGitHub(files) {
  const blobs = new Map();
  const commits = new Map();
  let n = 0;
  const id = (prefix) => `${prefix}${++n}`;
  const commit = (tree, parents) => {
    const sha = id("c");
    commits.set(sha, { tree, parents });
    return sha;
  };
  let head = commit({ ...files }, []);
  const sent = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    sent.push({ method, path, body });
    const json = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
    let m;
    if ((m = /\/git\/ref\/heads\/(.+)$/.exec(path))) return json({ object: { sha: head } });
    if ((m = /\/git\/commits\/(.+)$/.exec(path)) && method === "GET") return json({ tree: { sha: "t:" + m[1] } });
    if ((m = /\/git\/trees\/t:(.+)$/.exec(path))) {
      const tree = commits.get(m[1]).tree;
      return json({
        truncated: false,
        tree: Object.entries(tree).map(([p, text]) => {
          const sha = id("b");
          blobs.set(sha, text);
          return { path: p, type: "blob", sha };
        }),
      });
    }
    if ((m = /\/git\/blobs\/(.+)$/.exec(path))) return json({ content: Buffer.from(blobs.get(m[1])).toString("base64"), encoding: "base64" });
    if (path.endsWith("/git/trees") && method === "POST") {
      const base = { ...commits.get(body.base_tree.slice(2)).tree };
      for (const entry of body.tree) if (entry.sha === null) delete base[entry.path];
      else base[entry.path] = entry.content;
      const sha = id("t");
      commits.set("pending:" + sha, { tree: base });
      return json({ sha });
    }
    if (path.endsWith("/git/commits") && method === "POST") return json({ sha: commit(commits.get("pending:" + body.tree).tree, body.parents) });
    if (/\/git\/refs\/heads\//.test(path) && method === "PATCH") {
      head = body.sha;
      return json({});
    }
    if (/^\/repos\/[^/]+\/[^/]+$/.test(path)) return json({ default_branch: "main" });
    return json({ message: "Not Found" }, 404);
  };
  return {
    sent,
    get head() {
      return head;
    },
    tree: () => commits.get(head).tree,
    /** Someone else commits on GitHub. */
    change(edit) {
      head = commit({ ...commits.get(head).tree, ...edit }, [head]);
    },
  };
}

const keep = () => true;
const link = { repo: "you/site", branch: "main", dir: "" };

test("a first pull takes the branch; a push after sends only what changed", async () => {
  const gh = fakeGitHub({ "duet.json": "{}", "pages/home.duet": "Home" });
  const first = await github.pull("t", link, [], keep);
  assert.deepEqual(first.conflicts, []);
  assert.deepEqual(first.files.map((f) => f.path).sort(), ["duet.json", "pages/home.duet"]);
  const synced = { ...link, head: first.head, base: first.base };

  const pushed = await github.push("t", synced, [{ path: "duet.json", content: "{}" }, { path: "pages/home.duet", content: "Home!" }], "Edit home");
  assert.equal(pushed.changed, 1, "only the edited page");
  assert.equal(gh.tree()["pages/home.duet"], "Home!");
  const posted = gh.sent.find((s) => s.method === "POST" && s.path.endsWith("/git/trees"));
  assert.deepEqual(posted.body.tree.map((e) => e.path), ["pages/home.duet"]);
});

test("a push to a branch that moved is refused: pull first", async () => {
  const gh = fakeGitHub({ "duet.json": "{}" });
  const first = await github.pull("t", link, [], keep);
  gh.change({ "duet.json": '{"name":"x"}' });
  await assert.rejects(github.push("t", { ...link, head: first.head, base: first.base }, [{ path: "duet.json", content: "{}" }], "m"), /pull them first/);
});

test("a pull keeps ours, takes theirs, and asks about files both changed", async () => {
  const gh = fakeGitHub({ "a.duet": "a", "b.duet": "b", "c.duet": "c" });
  const first = await github.pull("t", link, [], keep);
  gh.change({ "b.duet": "b (theirs)", "c.duet": "c (theirs)" });
  const ours = [
    { path: "a.duet", content: "a (ours)" },
    { path: "b.duet", content: "b" },
    { path: "c.duet", content: "c (ours)" },
  ];
  const result = await github.pull("t", { ...link, head: first.head, base: first.base }, ours, keep);
  const files = Object.fromEntries(result.files.map((f) => [f.path, f.content]));
  assert.equal(files["a.duet"], "a (ours)", "only we changed it: kept");
  assert.equal(files["b.duet"], "b (theirs)", "only they changed it: taken");
  assert.deepEqual(result.conflicts, [{ path: "c.duet", ours: "c (ours)", theirs: "c (theirs)" }]);
});

test("repository names are checked before anything is sent", () => {
  assert.equal(github.validRepo("you/site"), true);
  assert.equal(github.validRepo("you/my.site"), true, "dots are allowed in names");
  assert.equal(github.validRepo("you/../x"), false, "never a path");
  assert.equal(github.validRepo("https://github.com/you/site"), false);
  assert.equal(github.validRepo("you"), false);
});
