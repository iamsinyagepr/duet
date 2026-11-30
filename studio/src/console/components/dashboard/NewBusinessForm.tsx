import { useState } from 'react';
import { useQueryClient, useMutation } from '@tanstack/react-query';
import { api, ApiError } from '../../../api/client';
import type { Business } from '../../../api/types';
import { slugify } from '../../../lib/instances';
import { Field, Button, Arrow } from '../../../components/ui';
import { Problem } from "./Problem";

/**
 * Another organisation, on the same account.
 *
 * Memberships are many-to-many for a reason — somebody consulting for three
 * restaurant groups belongs to three — so this is offered wherever the switcher
 * is, rather than being a second sign-up.
 */
export function NewBusinessForm({
  onCreated,
  autoFocus,
}: {
  onCreated: (business: Business) => void;
  autoFocus?: boolean;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');

  const create = useMutation({
    mutationFn: (value: string) => api.createBusiness({ name: value }),
    onSuccess: async (business) => {
      setName('');

      // **Refetched, not invalidated.** /v1/me is read by route loaders rather
      // than by a mounted query, so it usually has no observer — and marking
      // it stale with nobody watching refetches nothing. The next loader would
      // then hand back the cached list, which does not contain the shop that
      // was just made, and the navigation below would land on "no such shop".
      await queryClient.refetchQueries({ queryKey: ['me'] });

      onCreated(business);
    },
  });

  const trimmed = name.trim();
  const error = create.error instanceof ApiError ? create.error : null;

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed) create.mutate(trimmed);
      }}
    >
      <Field
        label="Organisation name"
        value={name}
        onChange={setName}
        placeholder="Tip Tap"
        autoFocus={autoFocus}
        hint={error?.fields?.name}
        note={
          trimmed ? (
            <>
              Its reference will be{' '}
              <code className="font-mono">{slugify(trimmed)}</code>.
            </>
          ) : null
        }
      />

      {error && !error.fields && <Problem>{error.message}</Problem>}

      <Button
        type="submit"
        disabled={!trimmed || create.isPending}
        className="w-full"
      >
        {create.isPending ? 'Adding…' : 'Add organisation'}{' '}
        <Arrow className="text-accent" />
      </Button>
    </form>
  );
}
