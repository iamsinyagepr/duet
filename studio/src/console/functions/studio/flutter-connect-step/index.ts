import { useQuery, useQueries } from "@tanstack/react-query";
import { meQuery, instancesQuery } from "../../../../api/queries";
import type { Business, Instance } from "../../../../api/types";
import { storage } from "../../../../platform";

/** The instance last chosen for a project, remembered in this browser only. */
export const remembered = (projectId: string) => "upskale.studio.flutterInstance." + projectId;
export function readRemembered(projectId: string): string {
  try {
    return storage.get(remembered(projectId)) ?? "";
  } catch {
    return "";
  }
}

export function rememberInstance(projectId: string, instanceId: string) {
  try {
    storage.set(remembered(projectId), instanceId);
  } catch {
    // Remembering the choice is a convenience only.
  }
}

/** The account's instances, and which of them an app can talk to (ready, with an address). */
export function useFlutterInstances() {
  const me = useQuery(meQuery);
  const businesses: Business[] = me.data?.memberships.map((m) => m.business) ?? [];
  const lists = useQueries({
    queries: businesses.map((business) => instancesQuery(business.id)),
  });
  const instances = businesses.flatMap((business, index) =>
    (lists[index]?.data ?? []).map((instance) => ({ business, instance })),
  );
  const ready = instances.filter(({ instance }) => usable(instance));
  return {
    instances,
    ready,
    loading: me.isPending || lists.some((list) => list.isPending),
    failed: me.isError || lists.some((list) => list.isError),
  };
}

export const usable = (instance: Instance) => instance.state === "ready" && !!instance.url;
