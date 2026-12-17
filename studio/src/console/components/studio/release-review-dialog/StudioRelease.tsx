import { builtProject } from "../../../../lib/studio/packages";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { IconType } from "react-icons";
import { MdAndroid, MdDns, MdKey, MdLanguage, MdManageSearch, MdOpenInNew, MdPhoneIphone, MdSearch, MdSensors, MdShare } from "react-icons/md";
import { ApiError, api } from "../../../../api/client";
import { storefrontBuildsQuery } from "../../../../api/queries";
import type { Business, StorefrontBuild, StorefrontDomain } from "../../../../api/types";
import { Copyable, Problem } from "../../../../components/dashboard";
import { StudioPanel } from "../../../../components/studio/StudioChrome";
import { Button, Field } from "../../../../components/ui";
import type { StudioProject } from "../../../../lib/studio/types";
import { isDesktop, platform as host } from "../../../../platform";
import { canBuildLocally, startLocalBuild, useLocalBuild } from "../../../functions/studio/local-build/index";
import { BUILD_WORDS, ClaudeSpinner } from "../../claude-spinner/ClaudeSpinner";
import { buildsFor, openDownload } from "../../instances/storefront/PlatformDrawer";
import { SigningPanel } from "../../instances/storefront/StorefrontAppPanels";
import { TabButton } from "../config-dialog/TabButton";
import { LivePreviewControls } from "../live-preview-data/LivePreviewControls";
import { useBusinessLiveData } from "../live-preview-data/BusinessLiveData";
import { BuildLogs } from "./BuildLogs";
import { WebSeo } from "./WebSeo";
import { WebSource } from "./WebSource";
import { WebSecrets } from "./WebSecrets";

type Tab = "web" | "android" | "ios" | "live";
const TABS: { id: Tab; label: string; icon: IconType }[] = [
  { id: "web", label: "Web", icon: MdLanguage },
  { id: "android", label: "Android", icon: MdAndroid },
  { id: "ios", label: "iOS", icon: MdPhoneIphone },
  { id: "live", label: "Live data", icon: MdSensors },
];

/** The website's own sections, under Web: Web itself is Deploy. */
type WebSection = "deploy" | "seo" | "indexing" | "sharing" | "domain" | "secrets";
const WEB_SECTIONS: { id: Exclude<WebSection, "deploy">; label: string; icon: IconType }[] = [
  { id: "seo", label: "SEO", icon: MdSearch },
  { id: "indexing", label: "Indexing", icon: MdManageSearch },
  { id: "sharing", label: "Sharing", icon: MdShare },
  { id: "domain", label: "Domain", icon: MdDns },
  { id: "secrets", label: "Secrets", icon: MdKey },
];



/** What each download is. */
const FILES: Record<string, string> = {
  web: "Website files (.zip)",
  android: "Android app (.apk)",
  "android-bundle": "Play Store bundle (.aab)",
  ios: "iOS app (.ipa)",
};

const STATUS: Record<StorefrontBuild["status"], string> = { queued: "Starting", building: "Building", succeeded: "Ready", failed: "Failed" };

/** The price, said wherever a build starts. */
const PRICE = "R5 for each build that succeeds; nothing for one that fails.";

/**
 * Studio's Review release, for a business: where its storefront is built and
 * released, a platform at a time. The website deploys to its own service on
 * Railway (its address, the business's own domains, its SEO); Android and iOS are
 * signed for their stores (iOS with the business's own App Store Connect
 * key). On the desktop with Flutter, Android and the website build on this
 * computer first, their progress in the Claude panel ([onLocalBuild]); the
 * website deploys from the cloud. Live data is what the preview runs on.
 */
export function StudioRelease({
  business,
  project,
  onClose,
  onLocalBuild,
  onPreview,
}: {
  business: Business;
  project: StudioProject;
  onClose: () => void;
  /** A build started on this computer: the workspace opens Claude to show it. */
  onLocalBuild: () => void;
  /** Back to the preview: Preview with live data has connected it. */
  onPreview?: () => void;
}) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("web");
  const [webSection, setWebSection] = useState<WebSection>("deploy");
  const app = useQuery({ queryKey: ["storefront-app", business.id], queryFn: () => api.storefrontApp(business.id), retry: false });
  const builds = useQuery({ ...storefrontBuildsQuery(business.id), retry: false, refetchInterval: 15_000 });
  const [local, setLocal] = useState(false);
  const [viewSource, setViewSource] = useState(false);
  useEffect(() => void canBuildLocally().then(setLocal), []);
  const localBuild = useLocalBuild();
  const appName = app.data?.app_name?.trim() || business.name;
  const running = (builds.data ?? []).some((b) => b.status === "queued" || b.status === "building");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: storefrontBuildsQuery(business.id).queryKey });

  const request = (platform: "web" | "android" | "ios") => ({
    template_id: `studio:${project.id}`,
    template_title: project.name,
    app_name: appName,
    platform,
    project: {
      name: appName,
      description: project.description,
      source: project.source,
      pages: project.pages,
      shellSource: project.shellSource,
      entryPageId: project.entryPageId,
      // With its Duet packages' components beside its own (packages.ts).
      componentSources: builtProject(project).project.componentSources,
      libSource: builtProject(project).project.libSource,
      language: project.language,
      dartProject: project.dartProject,
      config: project.config,
    },
  });
  const build = useMutation({
    mutationFn: async ({ platform, here }: { platform: "web" | "android" | "ios"; here: boolean }) => {
      if (here && platform !== "ios") {
        onLocalBuild();
        await startLocalBuild(business.id, { ...request(platform), platform }, refresh);
        return;
      }
      await api.createStorefrontBuild(business.id, request(platform));
    },
    onSettled: refresh,
    meta: { silent: true },
  });
  const buildError = build.error instanceof ApiError ? build.error.message : build.error ? String(build.error.message) : null;
  const localRunning = localBuild?.phase === "building" || localBuild?.phase === "preparing";

  const buildButton = (platform: "web" | "android" | "ios", label: string, allowLocal: boolean) => {
    const here = allowLocal && local;
    const busy = (build.isPending && build.variables?.platform === platform) || (here && localRunning && localBuild?.platform === platform);
    return (
      <div className="flex flex-wrap items-center gap-3">
        {previewButton}
        <Button onClick={() => build.mutate({ platform, here })} disabled={busy || running || localRunning || !app.data}>
          {busy ? <ClaudeSpinner words={BUILD_WORDS} label={`${label} is building`} glyphClassName="text-accent" showTime={false} /> : label}
        </Button>
        <span className="text-xs text-steel">
          {here ? "On this computer, with your Flutter. " : platform === "ios" ? "On a Mac in the cloud. " : "In the cloud. "}
          {PRICE}
        </span>
        {buildError && build.variables?.platform === platform && <Problem>{buildError}</Problem>}
        {liveData.error && <Problem>{liveData.error}</Problem>}
      </div>
    );
  };

  // Before a build: the preview on this business's own data.
  const liveData = useBusinessLiveData(business);
  const previewButton = liveData.available && onPreview && (
    <Button
      variant="secondary"
      onClick={() => void liveData.connect().then((ok) => ok && onPreview())}
      disabled={liveData.busy}
    >
      <MdSensors aria-hidden="true" /> {liveData.busy ? "Loading live data…" : "Preview with live data"}
    </Button>
  );

  const list = (platform: "web" | "android" | "ios") => <BuildList businessId={business.id} builds={buildsFor(builds.data ?? [], platform)} />;

  return (
    <StudioPanel title="Review release" onClose={onClose}>
      <div className="grid gap-6 lg:grid-cols-[150px_minmax(0,1fr)]">
        <nav aria-label="Platforms" className="flex flex-col gap-1 lg:sticky lg:top-0 lg:self-start">
          {TABS.map((t) => (
            <Fragment key={t.id}>
              <TabButton
                icon={t.icon}
                active={tab === t.id && (t.id !== "web" || webSection === "deploy")}
                onClick={() => {
                  setTab(t.id);
                  if (t.id === "web") setWebSection("deploy");
                }}
              >
                {t.label}
              </TabButton>
              {t.id === "web" &&
                tab === "web" &&
                WEB_SECTIONS.map((section) => (
                  <TabButton
                    key={section.id}
                    nested
                    icon={section.icon}
                    active={webSection === section.id}
                    onClick={() => setWebSection(section.id)}
                  >
                    {section.label}
                  </TabButton>
                ))}
            </Fragment>
          ))}
        </nav>
        <div className="studio-form-column min-w-0 space-y-6">
          {app.isError && <Problem>{app.error.message}</Problem>}
          {tab === "web" && webSection === "deploy" && (
            <>
              <Section title="Website">
                <WebAddress businessId={business.id} />
                {buildButton("web", "Deploy", false)}
                <button type="button" onClick={() => setViewSource(true)} disabled={!app.data} className="text-xs text-accent hover:underline disabled:opacity-50">
                  View the website's source
                </button>
                {viewSource && (
                  <WebSource
                    businessId={business.id}
                    request={{ app_name: appName, project: request("web").project }}
                    onClose={() => setViewSource(false)}
                  />
                )}
                {list("web")}
              </Section>
            </>
          )}
          {tab === "web" && webSection === "secrets" && (
            <Section title="Secrets">
              <WebSecrets businessId={business.id} project={project} />
            </Section>
          )}
          {tab === "web" && webSection === "domain" && (
            <Section title="Your domain">
              <Domains businessId={business.id} />
            </Section>
          )}
          {tab === "web" && app.data && (webSection === "seo" || webSection === "indexing" || webSection === "sharing") && (
            <Section title={WEB_SECTIONS.find((section) => section.id === webSection)!.label}>
              <WebSeo key={webSection} part={webSection} businessId={business.id} settings={app.data} siteUrl={app.data.web_url ?? null} />
            </Section>
          )}
          {tab === "android" && (
            <>
              <Section title="Android app">
                {buildButton("android", "Build Android app", true)}
                {list("android")}
              </Section>
              {app.data && (
                <Section title="Signing">
                  <SigningPanel businessId={business.id} settings={app.data} />
                </Section>
              )}
            </>
          )}
          {tab === "ios" && (
            <>
              <Section title="Your App Store Connect key">
                <IOSSetup businessId={business.id} />
              </Section>
              <Section title="iOS app">
                {buildButton("ios", "Build iOS app", false)}
                {list("ios")}
              </Section>
            </>
          )}
          {tab === "live" && (
            <Section title="Live data">
              <LivePreviewControls />
            </Section>
          )}
        </div>
      </div>
    </StudioPanel>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="studio-release-card space-y-4">
      <header>
        <h2 className="text-sm font-semibold">{title}</h2>
        {note && <p className="mt-1 text-xs leading-relaxed text-steel">{note}</p>}
      </header>
      {children}
    </section>
  );
}

/** A platform's builds so far, the newest first, with their files. */
function BuildList({ businessId, builds }: { businessId: string; builds: StorefrontBuild[] }) {
  const [logs, setLogs] = useState<StorefrontBuild | null>(null);
  if (!builds.length) return <p className="text-xs text-steel">No builds yet.</p>;
  return (
    <>
    {logs && <BuildLogs businessId={businessId} build={builds.find((b) => b.id === logs.id) ?? logs} onClose={() => setLogs(null)} />}
    <ul className="divide-y divide-hairline border-y border-hairline">
      {builds.slice(0, 6).map((b) => (
        <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-xs">
          <span className={b.status === "succeeded" ? "text-accent" : b.status === "failed" ? "text-danger" : "text-steel"}>{STATUS[b.status]}</span>
          <span className="text-steel">{new Date(b.created_at).toLocaleString()}</span>
          {b.local && <span className="rounded-full bg-canvas px-2 py-0.5 text-[10px] text-steel">this computer</span>}
          {b.version_code != null && <span className="font-mono text-steel">#{b.version_code}</span>}
          {b.error && <span className="w-full text-danger">{b.error}</span>}
          {b.web_url && (
            <a href={b.web_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent hover:underline">
              {b.web_url.replace("https://", "")} <MdOpenInNew aria-hidden="true" />
            </a>
          )}
          <span className="ml-auto flex flex-wrap gap-2">
            {!b.local && (
              <button type="button" onClick={() => setLogs(b)} className={b.status === "failed" ? "font-medium text-danger hover:underline" : "text-accent hover:underline"}>
                Logs
              </button>
            )}
            {b.artifacts
              .filter((artifact) => FILES[artifact.name] && artifact.name !== "web")
              .map((artifact) => (
                <button key={artifact.id} type="button" onClick={() => void openDownload(b.id, artifact.id)} className="text-accent hover:underline">
                  {FILES[artifact.name]}
                </button>
              ))}
          </span>
        </li>
      ))}
    </ul>
    </>
  );
}

/** The website's address: where it went live. */
function WebAddress({ businessId }: { businessId: string }) {
  const domains = useQuery({ queryKey: ["storefront-domains", businessId], queryFn: () => api.storefrontDomains(businessId), retry: false });
  if (domains.isPending) return <p className="text-xs text-steel">Reading the website's address…</p>;
  if (domains.isError) return <Problem>{domains.error.message}</Problem>;
  if (!domains.data.hosting) return <Problem>Website hosting isn't set up on this server yet: RAILWAY_SITES_PROJECT_ID.</Problem>;
  const own = domains.data.domains.find((d) => d.own && d.verified && !d.misconfigured)?.name;
  const url = own ? "https://" + own : domains.data.web_url;
  if (!url) return <p className="text-sm text-steel">Not deployed yet. Deploy it to give it an address.</p>;
  const open = () => (isDesktop() ? void host().openExternal(url) : window.open(url, "_blank", "noopener"));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Copyable value={url} />
      <Button variant="secondary" onClick={open}>
        Open <MdOpenInNew aria-hidden="true" />
      </Button>
    </div>
  );
}

/** The business's own domains for its website, and what to set at their DNS. */
function Domains({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const key = ["storefront-domains", businessId];
  const domains = useQuery({ queryKey: key, queryFn: () => api.storefrontDomains(businessId), retry: false });
  const [name, setName] = useState("");
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const add = useMutation({ mutationFn: () => api.addStorefrontDomain(businessId, name), onSuccess: () => (setName(""), refresh()), meta: { silent: true } });
  const verify = useMutation({ mutationFn: (domain: string) => api.verifyStorefrontDomain(businessId, domain), onSettled: refresh, meta: { silent: true } });
  const remove = useMutation({ mutationFn: (domain: string) => api.removeStorefrontDomain(businessId, domain), onSettled: refresh, meta: { silent: true } });
  const own = (domains.data?.domains ?? []).filter((d) => d.own);
  const fieldError = add.error instanceof ApiError ? (add.error.fields?.domain ?? add.error.message) : undefined;
  return (
    <div className="space-y-4">
      {own.length > 0 && (
        <ul className="divide-y divide-hairline border-y border-hairline">
          {own.map((d) => (
            <DomainRow
              key={d.name}
              domain={d}
              checking={verify.isPending && verify.variables === d.name}
              removing={remove.isPending && remove.variables === d.name}
              onVerify={() => verify.mutate(d.name)}
              onRemove={() => remove.mutate(d.name)}
            />
          ))}
        </ul>
      )}
      {verify.error && <Problem>{verify.error.message}</Problem>}
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) add.mutate();
        }}
      >
        <div className="min-w-56 flex-1">
          <Field label="Add a domain" value={name} onChange={setName} placeholder="shop.example.com" hint={fieldError} />
        </div>
        <Button type="submit" disabled={!name.trim() || add.isPending}>
          {add.isPending ? "Adding…" : "Add"}
        </Button>
      </form>
    </div>
  );
}

export function DomainRow({
  domain,
  checking,
  removing,
  onVerify,
  onRemove,
}: {
  domain: StorefrontDomain;
  checking: boolean;
  removing: boolean;
  onVerify: () => void;
  onRemove: () => void;
}) {
  const ready = domain.verified && !domain.misconfigured;
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm">{domain.name}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] ${ready ? "bg-accent/15 text-ink" : "bg-chart-amber/15 text-ink"}`}>
          {ready ? "Live" : domain.misconfigured ? "Add its DNS records" : "Issuing its certificate"}
        </span>
        <span className="ml-auto flex gap-2">
          {!ready && (
            <Button variant="secondary" onClick={onVerify} disabled={checking}>
              {checking ? "Checking…" : "Check again"}
            </Button>
          )}
          <Button variant="quiet" onClick={onRemove} disabled={removing}>
            Remove
          </Button>
        </span>
      </div>
      {!ready && domain.records.length > 0 && (
        <dl className="mt-3 grid gap-2 font-mono text-xs sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)_5rem]">
          <dt className="text-steel">Type</dt>
          <dt className="text-steel">Name</dt>
          <dt className="text-steel">Value</dt>
          <dt className="text-steel">Status</dt>
          {domain.records.map((r) => (
            <Fragment key={r.type + r.name + r.value}>
              <dd>{r.type}</dd>
              <dd className="break-all">{r.name}</dd>
              <dd className="break-all">
                <Copyable value={r.value} />
              </dd>
              <dd className={r.set ? "text-ink" : "text-steel"}>{r.set ? "Set" : "Not yet"}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {!ready && !domain.misconfigured && <p className="mt-2 text-xs text-steel">The records are in. Railway is issuing its certificate; this takes a few minutes.</p>}
    </li>
  );
}

/** The business's own App Store Connect API key and app, for its iOS builds. */
function IOSSetup({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const key = ["storefront-ios", businessId];
  const ios = useQuery({ queryKey: key, queryFn: () => api.storefrontIOS(businessId), retry: false });
  const [form, setForm] = useState({ bundle_id: "", team_id: "", key_id: "", issuer_id: "", private_key: "", upload: true });
  useEffect(() => {
    if (ios.data) setForm((current) => ({ ...current, ...ios.data, private_key: "" }));
  }, [ios.data]);
  const save = useMutation({
    mutationFn: () => api.saveStorefrontIOS(businessId, { ...form, private_key: form.private_key || undefined }),
    onSuccess: (next) => {
      queryClient.setQueryData(key, next);
      setForm((current) => ({ ...current, private_key: "" }));
    },
    meta: { silent: true },
  });
  const fields = save.error instanceof ApiError ? (save.error.fields ?? {}) : {};
  const set = (name: keyof typeof form) => (value: string) => setForm((current) => ({ ...current, [name]: value }));
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Bundle ID" value={form.bundle_id} onChange={set("bundle_id")} placeholder="com.example.shop" hint={fields.bundle_id} note="Registered under Identifiers in your Apple Developer account." />
        <Field label="Team ID" value={form.team_id} onChange={set("team_id")} placeholder="ABCDE12345" hint={fields.team_id} />
        <Field label="Key ID" value={form.key_id} onChange={set("key_id")} placeholder="2X9R4HXF34" hint={fields.key_id} />
        <Field label="Issuer ID" value={form.issuer_id} onChange={set("issuer_id")} placeholder="57246542-96fe-1a63-e053-0824d011072a" hint={fields.issuer_id} />
      </div>
      <label className="block">
        <span className="text-[13px] font-medium">Key (.p8)</span>
        <textarea
          value={form.private_key}
          onChange={(event) => set("private_key")(event.target.value)}
          rows={4}
          placeholder={ios.data ? "Kept. Paste a new one to replace it." : "-----BEGIN PRIVATE KEY-----"}
          className="mt-1.5 w-full rounded-xl border border-hairline bg-canvas px-3.5 py-2 font-mono text-sm outline-none focus:border-accent"
        />
        <span className="mt-1 block text-xs text-steel">
          {fields.private_key ?? "From App Store Connect → Users and Access → Integrations. Never shown again once saved."}
        </span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={form.upload} onChange={(event) => setForm((current) => ({ ...current, upload: event.target.checked }))} />
        Send each build to TestFlight
      </label>
      {save.error && !(save.error instanceof ApiError && save.error.fields) && <Problem>{save.error.message}</Problem>}
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : ios.data ? "Save" : "Add key"}
      </Button>
    </form>
  );
}
