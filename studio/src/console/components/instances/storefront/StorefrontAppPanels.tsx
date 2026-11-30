import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../../../api/client';
import type { StorefrontAppSettings } from '../../../../api/types';
import { Button, Field, Panel } from '../../../../components/ui';
import { Copyable, Problem } from '../../../../components/dashboard';

/** A control inside a card (as the build rows draw theirs). */
const SMALL_CONTROL =
  'rounded-md border border-hairline bg-surface px-2 py-1 text-xs font-medium text-ink transition-colors hover:border-steel disabled:opacity-50';

const fieldError = (error: unknown, field: string) =>
  error instanceof ApiError ? error.fields?.[field] : undefined;

/** Saves a downloaded file (a certificate) under its name. */
function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * The app's icon: shown as it'll appear, replaced by choosing a file (a
 * square PNG or JPEG, 512px or more, which the server redraws) or removed.
 */
export function IconPicker({ businessId, settings }: { businessId: string; settings: StorefrontAppSettings }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (!settings.has_icon) {
      setPreview(undefined);
      return;
    }
    let url: string | undefined;
    let cancelled = false;
    void api
      .storefrontIcon(businessId)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPreview(url);
      })
      .catch(() => setPreview(undefined));
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [businessId, settings.has_icon, settings.icon_updated_at]);
  const saved = (next: StorefrontAppSettings) => queryClient.setQueryData(['storefront-app', businessId], next);
  const upload = useMutation({
    mutationFn: (file: File) => api.uploadStorefrontIcon(businessId, file),
    onSuccess: saved,
    meta: { silent: true },
  });
  const remove = useMutation({
    mutationFn: () => api.removeStorefrontIcon(businessId),
    onSuccess: saved,
    meta: { silent: true },
  });
  const problem = fieldError(upload.error, 'icon') ?? (upload.error ?? remove.error)?.message;
  return (
    <div>
      <span className="mb-1 block text-sm font-medium">App icon</span>
      <div className="flex items-center gap-3">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-hairline bg-canvas">
          {preview ? (
            <img src={preview} alt="App icon" className="h-full w-full object-cover" />
          ) : (
            <span className="text-xs text-steel">None</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={SMALL_CONTROL} disabled={upload.isPending} onClick={() => input.current?.click()}>
            {upload.isPending ? 'Uploading…' : settings.has_icon ? 'Replace' : 'Upload icon'}
          </button>
          {settings.has_icon && (
            <button type="button" className={SMALL_CONTROL} disabled={remove.isPending} onClick={() => remove.mutate()}>
              Remove
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) upload.mutate(file);
          }}
        />
      </div>
      {problem ? (
        <p className="mt-1 text-xs text-danger">{problem}</p>
      ) : (
        <p className="mt-1 text-xs text-steel">A square PNG or JPEG, at least 512 × 512. Used on phones and browser tabs.</p>
      )}
    </div>
  );
}

/**
 * How the app is published on Android: its id, its upload key's
 * certificate, and the business's own key or a new one. The key itself is
 * never shown or downloadable; an imported one's passwords are only used to
 * read it.
 */
export function SigningPanel({ businessId, settings }: { businessId: string; settings: StorefrontAppSettings }) {
  const queryClient = useQueryClient();
  const android = settings.android;
  const saved = (next: StorefrontAppSettings) => queryClient.setQueryData(['storefront-app', businessId], next);
  const [applicationId, setApplicationId] = useState(android?.application_id ?? '');
  useEffect(() => setApplicationId(android?.application_id ?? ''), [android?.application_id]);
  const setId = useMutation({
    mutationFn: () => api.setStorefrontApplicationId(businessId, applicationId.trim()),
    onSuccess: saved,
    meta: { silent: true },
  });
  const certificate = useMutation({
    mutationFn: async () => saveBlob(await api.storefrontCertificate(businessId), 'upload_certificate.pem'),
    meta: { silent: true },
  });
  const [confirmReset, setConfirmReset] = useState(false);
  const reset = useMutation({
    mutationFn: () => api.resetUploadKey(businessId),
    onSuccess: (next) => {
      saved(next);
      setConfirmReset(false);
    },
    meta: { silent: true },
  });
  const idChanged = applicationId.trim() !== (android?.application_id ?? '');
  return (
    <Panel title="Google Play & signing">
      <div className="space-y-4">
        <div className="space-y-2">
          <Field
            label="App ID"
            value={applicationId}
            onChange={setApplicationId}
            placeholder="com.yourbusiness.app"
            hint={fieldError(setId.error, 'application_id')}
            note={
              android
                ? "Play knows the app by this. Changing it after publishing makes a new app on Play."
                : 'Set it now, or keep the one your first build makes.'
            }
          />
          {idChanged && applicationId.trim() && (
            <button type="button" className={SMALL_CONTROL} disabled={setId.isPending} onClick={() => setId.mutate()}>
              {setId.isPending ? 'Saving…' : 'Save app ID'}
            </button>
          )}
          {setId.isError && !fieldError(setId.error, 'application_id') && <Problem>{setId.error.message}</Problem>}
        </div>

        {android && (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-xs text-steel">Upload key SHA-256</dt>
              <dd className="mt-0.5">
                <Copyable value={android.cert_sha256} className="w-full" />
              </dd>
            </div>
            <div>
              <dt className="text-xs text-steel">Latest version code</dt>
              <dd className="mt-0.5 tabular-nums">{android.last_version_code}</dd>
            </div>
          </dl>
        )}
        {android && (
          <div>
            <button type="button" className={SMALL_CONTROL} disabled={certificate.isPending} onClick={() => certificate.mutate()}>
              Download upload certificate (.pem)
            </button>
            <p className="mt-1 text-xs text-steel">Public. Play Console asks for it to register or reset an upload key.</p>
            {certificate.isError && <Problem>{certificate.error.message}</Problem>}
          </div>
        )}

        <OwnKeyForm businessId={businessId} onSaved={saved} />

        {android && (
          <div className="border-t border-hairline pt-3">
            {confirmReset ? (
              <div className="space-y-2">
                <p className="text-xs leading-relaxed text-steel">
                  A new upload key replaces this one. If the app is already on Play, request an upload key reset in Play
                  Console with the new certificate before uploading another build.
                </p>
                <div className="flex gap-1.5">
                  <button type="button" className={SMALL_CONTROL} disabled={reset.isPending} onClick={() => reset.mutate()}>
                    {reset.isPending ? 'Making a new key…' : 'Yes, make a new key'}
                  </button>
                  <button type="button" className={SMALL_CONTROL} onClick={() => setConfirmReset(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" className={SMALL_CONTROL} onClick={() => setConfirmReset(true)}>
                Reset upload key
              </button>
            )}
            {reset.isError && <Problem>{reset.error.message}</Problem>}
          </div>
        )}
      </div>
    </Panel>
  );
}

/**
 * The business's own upload key, for an app already on Play: the keystore
 * and its passwords, sent once over the encrypted connection, read, and
 * kept sealed like a key made here. The passwords are cleared from the form
 * once it's sent.
 */
function OwnKeyForm({ businessId, onSaved }: { businessId: string; onSaved: (next: StorefrontAppSettings) => void }) {
  const [open, setOpen] = useState(false);
  const [keystore, setKeystore] = useState<File>();
  const [storePassword, setStorePassword] = useState('');
  const [alias, setAlias] = useState('');
  const [keyPassword, setKeyPassword] = useState('');
  const [nextVersionCode, setNextVersionCode] = useState('');
  const save = useMutation({
    mutationFn: () => {
      if (!keystore) throw new Error('Choose a keystore file.');
      return api.importUploadKey(businessId, { keystore, storePassword, alias, keyPassword, nextVersionCode });
    },
    onSuccess: (next) => {
      onSaved(next);
      setOpen(false);
      setKeystore(undefined);
      setAlias('');
      setNextVersionCode('');
    },
    // Never kept in the page after it's sent, worked or not.
    onSettled: () => {
      setStorePassword('');
      setKeyPassword('');
    },
    meta: { silent: true },
  });
  if (!open)
    return (
      <div className="border-t border-hairline pt-3">
        <button type="button" className={SMALL_CONTROL} onClick={() => setOpen(true)}>
          Use my own upload key
        </button>
        <p className="mt-1 text-xs text-steel">For an app you already publish on Play with your own key.</p>
      </div>
    );
  return (
    <form
      className="space-y-3 border-t border-hairline pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
      }}
    >
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Keystore</span>
        <input
          type="file"
          accept=".jks,.keystore,.p12,.pfx"
          onChange={(event) => setKeystore(event.target.files?.[0])}
          className="block w-full text-xs"
        />
        {fieldError(save.error, 'keystore') && (
          <span className="mt-1 block text-xs text-danger">{fieldError(save.error, 'keystore')}</span>
        )}
      </label>
      <Field label="Keystore password" type="password" value={storePassword} onChange={setStorePassword} />
      <Field
        label="Key alias"
        value={alias}
        onChange={setAlias}
        hint={fieldError(save.error, 'alias')}
        note="Leave empty when the keystore holds one key."
      />
      <Field label="Key password" type="password" value={keyPassword} onChange={setKeyPassword} note="If it differs from the keystore's." />
      <Field
        label="Next version code"
        value={nextVersionCode}
        onChange={setNextVersionCode}
        placeholder="e.g. 42"
        hint={fieldError(save.error, 'next_version_code')}
        note="Above the version code of your app's latest Play release."
      />
      <p className="text-xs leading-relaxed text-steel">
        Sent over an encrypted connection and kept encrypted. Your passwords are only used to read the key, then
        discarded; the key can't be downloaded again.
      </p>
      <div className="flex gap-1.5">
        <Button type="submit" disabled={!keystore || !storePassword || save.isPending}>
          {save.isPending ? 'Checking…' : 'Use this key'}
        </Button>
        <button type="button" className={SMALL_CONTROL} onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
      {save.isError && !(save.error instanceof ApiError && save.error.fields) && <Problem>{save.error.message}</Problem>}
    </form>
  );
}
