import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { useMemberships } from "../../../../connect";
import { instancesQuery } from "../../../../api/queries";
import type { Membership } from "../../../../api/types";
import { previewRead } from "../../../../lib/studio/liveData";
import { useLivePreview } from "../../../functions/studio/live-preview-context/index";

/** The business whose data Studio previews: the account's own (any plan with a business system). */
export function liveBusiness(memberships: Membership[]) {
  return memberships.find((m) => m.business.kind !== "developer" && m.business.plan !== "developer")?.business;
}

/**
 * Studio's preview on the business's own data, for Enterprise and Business:
 * its first running instance, its stores, and the first store's menu, read
 * through the instance's public storefront API (what customers see; no
 * sign-in). Once per visit to the editor: switching the preview back to
 * sample data keeps it there until the editor is opened again. A developer's
 * workspace has no business of its own, and keeps the sample data.
 */
export function StudioLiveConnection() {
  const memberships = useMemberships();
  const business = liveBusiness(memberships);
  const instances = useQuery({ ...instancesQuery(business?.id ?? ""), enabled: Boolean(business) });
  const instance = instances.data?.find((item) => item.state === "ready" && item.url);
  const value = useLivePreview();
  // The provider's value is new on every render; read the latest from a ref
  // so only a different instance reconnects.
  const live = useRef(value);
  live.current = value;
  const tried = useRef<string | null>(null);

  useEffect(() => {
    const url = instance?.url;
    if (!url || !live.current || tried.current === url || live.current.mode !== "fixtures") return;
    tried.current = url;
    const controller = new AbortController();
    let started = false;
    void (async () => {
      try {
        const stores = await previewRead<{ data?: { id: string }[] }>(url, "/stores", { status: "active", limit: "30" }, controller.signal);
        const first = stores.data?.[0];
        if (controller.signal.aborted || !first || !live.current || live.current.mode !== "fixtures") return;
        started = true;
        await live.current.connect(url, first.id, "");
        await live.current.searchStores("");
      } catch {
        // The preview keeps its sample data, or shows the error itself
        // (live.status, live.error) when connecting failed part-way.
      }
    })();
    return () => {
      controller.abort();
      // Cancelled before connecting (a remount): the next run may try again.
      if (!started) tried.current = null;
    };
  }, [instance?.url]);

  return null;
}
