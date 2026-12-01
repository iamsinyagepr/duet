import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { MdDeleteOutline, MdLock, MdWarningAmber } from "react-icons/md";
import { ApiError, api } from "../../../../api/client";
import { Problem } from "../../../../components/dashboard";
import { Button } from "../../../../components/ui";
import type { StudioProject } from "../../../../lib/studio/types";

/**
 * The website's secrets: the keys its pages' external data imports are sent
 * with. Set here, kept sealed by the platform and handed to the website's
 * server, never to a browser; nobody can read one back, only replace it.
 * The project's own imports say which it needs.
 */
export function WebSecrets({ businessId, project }: { businessId: string; project: StudioProject }) {
  const queryClient = useQueryClient();
  const key = ["website-secrets", businessId];
  const secrets = useQuery({ queryKey: key, queryFn: () => api.websiteSecrets(businessId), retry: false });
  // Which pages' imports use each secret.
  const used = new Map<string, string[]>();
  for (const page of project.pages ?? [])
    for (const item of page.data ?? [])
      if (item.secret) used.set(item.secret, [...(used.get(item.secret) ?? []), `${page.name} (${item.name})`]);
  const have = new Set((secrets.data ?? []).map((secret) => secret.name));
  const missing = [...used.keys()].filter((name) => !have.has(name));

  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [notice, setNotice] = useState("");
  const save = useMutation({
    mutationFn: () => api.setWebsiteSecret(businessId, name, value),
    onSuccess: (saved) => {
      setEditing(null);
      setValue("");
      setNotice(
        saved.live ? `${saved.name} is set, and the website has it now.` : `${saved.name} is set. The website gets it when it's next deployed.`,
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
    meta: { silent: true },
  });
  const remove = useMutation({
    mutationFn: (secret: string) => api.deleteWebsiteSecret(businessId, secret),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: key }),
    meta: { silent: true },
  });
  const open = (secret: string) => {
    setEditing(secret);
    setName(secret);
    setValue("");
    setNotice("");
    save.reset();
  };
  const error = save.error instanceof ApiError ? save.error.message : save.error ? String(save.error.message) : null;

  if (secrets.isPending) return <p className="text-xs text-steel">Reading the website's secrets…</p>;
  if (secrets.isError) return <Problem>{secrets.error.message}</Problem>;

  return (
    <div className="space-y-3">
      {missing.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-chart-amber/10 px-3 py-2 text-xs">
          <MdWarningAmber aria-hidden="true" className="mt-0.5 shrink-0 text-chart-amber" />
          <span>
            The project's pages use {missing.map((secret, i) => (
              <span key={secret}>
                {i > 0 && ", "}
                <button type="button" className="font-mono text-accent hover:underline" onClick={() => open(secret)}>
                  {secret}
                </button>
              </span>
            ))}
            , which {missing.length === 1 ? "isn't" : "aren't"} set: their data can't load until {missing.length === 1 ? "it is" : "they are"}.
          </span>
        </div>
      )}
      {(secrets.data ?? []).length === 0 && missing.length === 0 && (
        <p className="text-xs text-steel">
          None yet. A page that imports from an external API with a key names its secret in its Data settings; set its
          value here.
        </p>
      )}
      <ul className="divide-y divide-hairline border-y border-hairline">
        {(secrets.data ?? []).map((secret) => (
          <li key={secret.name} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
            <MdLock aria-hidden="true" className="text-steel" />
            <span className="font-mono text-xs">{secret.name}</span>
            <span className="text-xs text-steel">
              {used.has(secret.name) ? `Used by ${used.get(secret.name)!.join(", ")}` : "Not used by any page"} · set{" "}
              {new Date(secret.updated_at).toLocaleDateString()}
            </span>
            <span className="ml-auto flex gap-2 text-xs">
              <button type="button" className="text-accent hover:underline" onClick={() => open(secret.name)}>
                Replace
              </button>
              <button
                type="button"
                aria-label={`Remove ${secret.name}`}
                className="text-steel hover:text-danger"
                disabled={remove.isPending}
                onClick={() => {
                  if (window.confirm(`Remove ${secret.name}? Pages that use it stop loading that data.`)) remove.mutate(secret.name);
                }}
              >
                <MdDeleteOutline aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ul>
      {editing === null ? (
        <Button variant="secondary" onClick={() => open("")}>
          Add a secret
        </Button>
      ) : (
        <form
          className="grid gap-3 border-t border-hairline pt-4"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <label className="studio-field">
            Name
            <input
              aria-label="Secret name"
              value={name}
              maxLength={40}
              placeholder="API_KEY"
              spellCheck={false}
              readOnly={!!editing}
              onChange={(event) => setName(event.target.value.toUpperCase())}
            />
          </label>
          <label className="studio-field">
            Value
            <input
              aria-label="Secret value"
              type="password"
              autoComplete="off"
              value={value}
              maxLength={4096}
              required
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          {error && <Problem>{error}</Problem>}
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending || !name || !value}>
              {editing ? "Replace" : "Save"}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {notice && <p className="text-xs text-steel">{notice}</p>}
    </div>
  );
}
