import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { ApiError, api } from "../../../../api/client";
import type { StorefrontAppSettings, StorefrontWebBusiness, StorefrontWebMeta } from "../../../../api/types";
import { Problem } from "../../../../components/dashboard";
import { Button, Field } from "../../../../components/ui";
import { AuthSelect } from "../../auth/auth-layout/AuthSelect";
import { AuthTextarea } from "../../auth/auth-layout/AuthTextarea";

/** The kinds of business schema.org knows, as search engines read them. */
const BUSINESS_TYPES: { value: string; label: string }[] = [
  { value: "Restaurant", label: "Restaurant" },
  { value: "FastFoodRestaurant", label: "Fast food" },
  { value: "CafeOrCoffeeShop", label: "Café or coffee shop" },
  { value: "Bakery", label: "Bakery" },
  { value: "BarOrPub", label: "Bar or pub" },
  { value: "FoodEstablishment", label: "Other food business" },
  { value: "GroceryStore", label: "Grocery store" },
  { value: "Store", label: "Shop" },
  { value: "LocalBusiness", label: "Other business" },
];

/**
 * The website's SEO: what a search result and a shared link show (with a
 * preview of each), the business as structured data for search's rich
 * results, and how search engines index it. Used from the next deploy, which
 * also writes its canonical link, robots.txt and sitemap from its address.
 */
export function WebSeo({
  businessId,
  settings,
  siteUrl,
  part,
}: {
  businessId: string;
  settings: StorefrontAppSettings;
  siteUrl: string | null;
  /** Which of it to show (Review release's Web sections); all of it when absent. */
  part?: "seo" | "indexing" | "sharing";
}) {
  const shows = (group: "seo" | "indexing" | "sharing") => !part || part === group;
  const queryClient = useQueryClient();
  const [meta, setMeta] = useState<StorefrontWebMeta>(settings.web_meta ?? {});
  const [profiles, setProfiles] = useState((settings.web_meta?.business?.same_as ?? []).join("\n"));
  const save = useMutation({
    mutationFn: () => {
      const same_as = profiles.split(/\s+/).filter(Boolean);
      return api.saveStorefrontWebMeta(businessId, { ...meta, site_url: undefined, business: { ...meta.business, same_as } });
    },
    onSuccess: (next) => queryClient.setQueryData(["storefront-app", businessId], next),
    meta: { silent: true },
  });
  const fields = save.error instanceof ApiError ? (save.error.fields ?? {}) : {};
  const set = (key: keyof StorefrontWebMeta) => (value: string) => setMeta((current) => ({ ...current, [key]: value }));
  const business = meta.business ?? {};
  const setBusiness = (key: keyof StorefrontWebBusiness) => (value: string) =>
    setMeta((current) => ({ ...current, business: { ...current.business, [key]: value } }));
  const name = settings.app_name || "Your app";
  const title = meta.title || name;
  const description = meta.description || "";

  return (
    <form
      className="space-y-6"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      {shows("seo") && (
      <Group title="Search result">
        <Field label="Title" value={meta.title ?? ""} onChange={set("title")} placeholder={name} hint={fields.title} note={`${(meta.title ?? "").length}/70: search results cut it there.`} />
        <Field label="Description" value={meta.description ?? ""} onChange={set("description")} placeholder="Order from us online, for delivery or collection." hint={fields.description} note={`${description.length}/200, best under 160.`} />
        <Field label="Keywords" value={meta.keywords ?? ""} onChange={set("keywords")} placeholder="pizza, delivery, Johannesburg" hint={fields.keywords} note="Comma-separated. Most search engines weigh these little; the description matters more." />
        <SearchPreview title={title} description={description} url={siteUrl} />
      </Group>
      )}

      {shows("sharing") && (
      <Group plain={!!part} title="Sharing">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Site name" value={meta.site_name ?? ""} onChange={set("site_name")} placeholder={name} hint={fields.site_name} />
          <Field label="X handle" value={meta.twitter_handle ?? ""} onChange={set("twitter_handle")} placeholder="@yourbusiness" hint={fields.twitter_handle} />
        </div>
        <Field label="Image" value={meta.image_url ?? ""} onChange={set("image_url")} placeholder="https://…" hint={fields.image_url} note="1200 × 630 works everywhere." />
        <Field label="Image description" value={meta.image_alt ?? ""} onChange={set("image_alt")} placeholder="A table of our pizzas" hint={fields.image_alt} note="Read aloud to people who can't see it." />
        <SharePreview title={title} description={description} image={meta.image_url} url={siteUrl} siteName={meta.site_name || name} />
      </Group>
      )}

      {shows("seo") && (
      <Group title="Your business">
        <div className="grid gap-3 sm:grid-cols-2">
          <AuthSelect label="Kind of business" value={business.type ?? ""} onChange={(event) => setBusiness("type")(event.target.value)}>
            <option value="">Choose…</option>
            {BUSINESS_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </AuthSelect>
          <Field label="Cuisine" value={business.cuisine ?? ""} onChange={setBusiness("cuisine")} placeholder="Pizza, Italian" hint={fields["business.cuisine"]} />
          <Field label="Phone" type="tel" value={business.phone ?? ""} onChange={setBusiness("phone")} placeholder="+27 11 555 0100" hint={fields["business.phone"]} />
          <Field label="Email" type="email" value={business.email ?? ""} onChange={setBusiness("email")} placeholder="hello@example.com" hint={fields["business.email"]} />
          <Field label="Street address" value={business.street ?? ""} onChange={setBusiness("street")} placeholder="12 Main Road" hint={fields["business.street"]} />
          <Field label="City" value={business.city ?? ""} onChange={setBusiness("city")} placeholder="Johannesburg" hint={fields["business.city"]} />
          <Field label="Province or region" value={business.region ?? ""} onChange={setBusiness("region")} placeholder="Gauteng" hint={fields["business.region"]} />
          <Field label="Postal code" value={business.postal_code ?? ""} onChange={setBusiness("postal_code")} placeholder="2001" hint={fields["business.postal_code"]} />
          <Field label="Country" value={business.country ?? ""} onChange={setBusiness("country")} placeholder="ZA" hint={fields["business.country"]} note="Its two-letter code." />
          <Field label="Price range" value={business.price_range ?? ""} onChange={setBusiness("price_range")} placeholder="RR" hint={fields["business.price_range"]} note="R (cheap) to RRRR." />
        </div>
        <AuthTextarea label="Profiles elsewhere" rows={3} value={profiles} onChange={(event) => setProfiles(event.target.value)} placeholder={"https://facebook.com/yourbusiness\nhttps://instagram.com/yourbusiness"} />
        <p className={`-mt-1 text-xs ${fields["business.same_as"] ? "text-danger" : "text-steel"}`}>
          {fields["business.same_as"] ?? "One address per line, up to 10: links the website to your other profiles in search."}
        </p>
        {(fields["business.type"] || fields.business) && <Problem>{fields["business.type"] ?? fields.business}</Problem>}
      </Group>
      )}

      {shows("indexing") && (
      <Group plain={!!part} title="Indexing">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={meta.indexable !== false} onChange={(event) => setMeta((current) => ({ ...current, indexable: event.target.checked }))} />
          Let search engines list it
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={meta.follow !== false} onChange={(event) => setMeta((current) => ({ ...current, follow: event.target.checked }))} />
          Let them follow its links
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Language" value={meta.locale ?? ""} onChange={set("locale")} placeholder="en_ZA" hint={fields.locale} />
          <Field label="Google verification" value={meta.google_verification ?? ""} onChange={set("google_verification")} placeholder="From Search Console" hint={fields.google_verification} note="The content of its HTML tag." />
          <Field label="Bing verification" value={meta.bing_verification ?? ""} onChange={set("bing_verification")} placeholder="From Webmaster Tools" hint={fields.bing_verification} note="The content of its meta tag." />
        </div>
        <p className="text-xs text-steel">
          Each deploy writes robots.txt and a sitemap{siteUrl ? ` at ${siteUrl.replace(/\/$/, "")}/sitemap.xml` : ""}, and points search engines at your own domain once it's live.
        </p>
      </Group>
      )}

      {save.error && !(save.error instanceof ApiError && save.error.fields) && <Problem>{save.error.message}</Problem>}
      {Object.keys(fields).length > 0 && <Problem>Some details need fixing: see above.</Problem>}
      <Button type="submit" disabled={save.isPending}>
        {save.isPending ? "Saving…" : save.isSuccess ? "Saved" : "Save"}
      </Button>
    </form>
  );
}

/** A part of the form: ruled off from the one before, inside the card, never a box in it. */
function Group({ title, plain = false, children }: { title: string; plain?: boolean; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="space-y-3 border-t border-hairline pt-6 first:border-t-0 first:pt-0">
      {/* Alone in a card that already says what it is: no heading again. */}
      {!plain && <h3 className="text-sm font-semibold">{title}</h3>}
      {children}
    </div>
  );
}

/** Roughly how a search engine lists the website. */
function SearchPreview({ title, description, url }: { title: string; description: string; url: string | null }) {
  const host = url ? url.replace(/^https?:\/\//, "").replace(/\/$/, "") : "your-site";
  return (
    <figure aria-label="Search result preview" className="rounded-xl bg-canvas p-3">
      <p className="truncate text-xs text-steel">{host}</p>
      <p className="mt-0.5 truncate text-base text-accent">{clip(title, 60)}</p>
      <p className="mt-0.5 line-clamp-2 text-xs text-steel">{description ? clip(description, 160) : "Add a description to choose what shows here."}</p>
    </figure>
  );
}

/** Roughly the card a shared link to the website makes. */
function SharePreview({ title, description, image, url, siteName }: { title: string; description: string; image?: string; url: string | null; siteName: string }) {
  const host = url ? url.replace(/^https?:\/\//, "").replace(/\/$/, "") : siteName;
  return (
    <figure aria-label="Shared link preview" className="max-w-sm overflow-hidden rounded-xl border border-hairline bg-canvas">
      {image?.startsWith("https://") ? (
        <img src={image} alt="" className="aspect-[1200/630] w-full object-cover" />
      ) : (
        <div className="grid aspect-[1200/630] place-items-center text-xs text-steel">No image</div>
      )}
      <div className="border-t border-hairline p-3">
        <p className="truncate text-[11px] uppercase text-steel">{host}</p>
        <p className="truncate text-sm font-semibold">{title}</p>
        {description && <p className="line-clamp-2 text-xs text-steel">{description}</p>}
      </div>
    </figure>
  );
}

function clip(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1).trimEnd() + "…" : text;
}
