import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ApiError, api } from "../../../../api/client";
import type { Business } from "../../../../api/types";
import { Problem } from "../../../../components/dashboard";
import { Button, Card } from "../../../../components/ui";
import { IconPicker } from "../../instances/storefront/StorefrontAppPanels";
import { CardHead } from "./CardHead";

/**
 * The storefront app's icon and name, as customers see them (Config → App):
 * on home screens, in the stores and on browser tabs. Saved for the
 * business, apart from the design: the next build uses them.
 */
export function AppIdentity({ business }: { business: Business }) {
  const queryClient = useQueryClient();
  const app = useQuery({ queryKey: ["storefront-app", business.id], queryFn: () => api.storefrontApp(business.id), retry: false });
  const [name, setName] = useState(business.name);
  useEffect(() => {
    if (app.data?.app_name) setName(app.data.app_name);
  }, [app.data?.app_name]);
  const save = useMutation({
    mutationFn: () =>
      api.saveStorefrontApp(business.id, {
        app_name: name.trim(),
        version_name: app.data?.version_name ?? "",
        theme_color: app.data?.theme_color ?? "",
      }),
    onSuccess: (next) => queryClient.setQueryData(["storefront-app", business.id], next),
    meta: { silent: true },
  });
  const fieldError = save.error instanceof ApiError ? save.error.fields?.app_name : undefined;
  const dirty = name.trim() !== (app.data?.app_name ?? business.name);
  if (app.isPending) return <p className="text-sm text-steel">Loading your app…</p>;
  if (app.isError) return <Problem>{app.error.message}</Problem>;
  return (
    <Card>
      <CardHead title="App" />
      <div className="mt-4 space-y-5">
        <IconPicker businessId={business.id} settings={app.data} />
        <label className="studio-config-field">
          <span>App name</span>
          <input value={name} onChange={(event) => setName(event.target.value)} maxLength={30} />
          <span className={`mt-1 font-mono ${fieldError ? "text-danger!" : ""}`}>{fieldError ?? "Up to 30 characters."}</span>
        </label>
        <Button type="button" onClick={() => save.mutate()} disabled={!dirty || !name.trim() || save.isPending}>
          {save.isPending ? "Saving…" : dirty ? "Save name" : "Saved"}
        </Button>
        {save.error && !fieldError && <Problem>{save.error.message}</Problem>}
      </div>
    </Card>
  );
}
