import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { MdArrowBack } from "react-icons/md";
import { api, ApiError } from "../../../../api/client";
import { isTwoFactorChallenge } from "../../../../api/types";
import { Button } from "../../../../components/ui";
import { apiBase, connected, disconnect, setApiAddress, useConnection, useMemberships } from "../../../../connect";
import { whoAmI } from "../../../../lib/studio/github";
import { platform } from "../../../../platform";
import { GITHUB_TOKEN_KEY } from "../source-control/SourceControlDialog";

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Duet Studio's settings. Everything here is optional: Studio works on your
 * own folders without any of it.
 */
export function StudioSettings() {
  return (
    <div className="studio-page">
      <div className="studio-page-heading">
        <div>
          <Link to="/" className="studio-muted inline-flex items-center gap-1 text-sm">
            <MdArrowBack /> Projects
          </Link>
          <h1>Settings</h1>
          <p>Nothing here is needed to build. Your projects are files in folders you own; these only add what you choose to.</p>
        </div>
      </div>
      <div className="grid max-w-2xl gap-8">
        <YourData />
        {!platform().git && <GitHubToken />}
        <Business />
      </div>
    </div>
  );
}

function YourData() {
  return (
    <section className="grid gap-2">
      <h2 className="text-lg font-semibold">Your data</h2>
      <p className="studio-muted text-sm">
        A project you open from a folder, or save to one, lives in that folder as plain Duet files (duet.json, pages/, components/), the same
        ones the duet CLI builds. Commit them, copy them, open them in any editor. Projects not in a folder are kept on this device only; save
        one to a folder, or export it as a file, to take it anywhere.
        {platform().git
          ? " Source control uses your own git, signed in however your git already is."
          : " In a browser, Source control can commit to your own GitHub repository with a token you add below."}
      </p>
    </section>
  );
}

/** A browser's GitHub token: the person's own, kept only here, sent only to api.github.com. */
function GitHubToken() {
  const [saved, setSaved] = useState(() => Boolean(platform().secrets.get(GITHUB_TOKEN_KEY)));
  const [token, setToken] = useState("");
  const [who, setWho] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">GitHub, from this browser</h2>
      <p className="studio-muted text-sm">
        Optional. To push projects to your own repositories from the browser, make a fine-grained personal access token on github.com
        (Settings → Developer settings) with <em>Contents: read and write</em> on the repositories you choose. It's kept in this browser only
        and sent only to GitHub. The desktop app uses your own git instead and needs no token.
      </p>
      {saved ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">A token is saved{who ? ` for ${who}` : ""}.</span>
          <Button
            variant="secondary"
            onClick={() => {
              platform().secrets.remove(GITHUB_TOKEN_KEY);
              setSaved(false);
              setWho(undefined);
            }}
          >
            Forget it
          </Button>
        </div>
      ) : (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setError("");
            whoAmI(token.trim())
              .then((login) => {
                platform().secrets.set(GITHUB_TOKEN_KEY, token.trim());
                setWho(login);
                setSaved(true);
                setToken("");
              }, (e) => setError(describe(e)))
              .finally(() => setBusy(false));
          }}
        >
          <input className="studio-input flex-1" type="password" autoComplete="off" placeholder="github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />
          <Button type="submit" disabled={busy || !token.trim()}>
            {busy ? "Checking…" : "Save token"}
          </Button>
        </form>
      )}
      {error && <p className="studio-error" role="alert">{error}</p>}
    </section>
  );
}

/** "Connect a business": a Tillset business's live data and releases, with a sign-in there. */
function Business() {
  const address = useConnection();
  const memberships = useMemberships();
  const [api_, setApi] = useState(() => apiBase());
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<string>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signIn = async () => {
    setBusy(true);
    setError("");
    try {
      setApiAddress(api_);
      if (challenge) {
        const session = await api.twoFactorSignIn(challenge, code.trim());
        connected(session.token);
        setChallenge(undefined);
      } else {
        const result = await api.login({ email: email.trim(), password });
        if (isTwoFactorChallenge(result)) setChallenge(result.challenge);
        else connected(result.token);
      }
      setPassword("");
      setCode("");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 401 ? "That email and password didn't work." : describe(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="grid gap-3">
      <h2 className="text-lg font-semibold">Connect a business</h2>
      <p className="studio-muted text-sm">
        Optional. Connected to a business on Tillset, the preview can show its live stores and menu, and projects can be released to its
        storefront apps and website. Without it, the preview uses sample data and everything else works the same.
      </p>
      {address ? (
        <div className="grid gap-2">
          <p className="text-sm">
            Connected to {address}
            {memberships.length ? `: ${memberships.map((m) => m.business.name).join(", ")}` : ""}.
          </p>
          <div>
            <Button variant="secondary" onClick={() => disconnect()}>
              Disconnect
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void signIn();
          }}
        >
          <label className="studio-field">
            Tillset address
            <input value={api_} onChange={(e) => setApi(e.target.value)} placeholder="https://api.example.com" />
          </label>
          {challenge ? (
            <label className="studio-field">
              Two-factor code
              <input value={code} inputMode="numeric" autoComplete="one-time-code" onChange={(e) => setCode(e.target.value)} autoFocus />
            </label>
          ) : (
            <>
              <label className="studio-field">
                Email
                <input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="studio-field">
                Password
                <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </label>
            </>
          )}
          <div>
            <Button type="submit" disabled={busy || !api_.trim() || (challenge ? !code.trim() : !email.trim() || !password)}>
              {busy ? "Connecting…" : challenge ? "Confirm" : "Connect"}
            </Button>
          </div>
        </form>
      )}
      {error && <p className="studio-error" role="alert">{error}</p>}
    </section>
  );
}

export default StudioSettings;
