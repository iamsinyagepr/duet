import type { InstanceState } from '../../../api/types';
import { STATES } from '../../../lib/instances';
import { Dot } from '../../../components/ui';

/**
 * The dashboard's own small parts.
 *
 * Separate from `ui.tsx` because these know what an instance is: a state badge
 * that reads the provisioning vocabulary, a tier tag that knows the pricing
 * table. The pieces in `ui.tsx` know only the brand, and keeping that line
 * means the marketing pages never pull in the control plane's types.
 */

/** A provisioning state, said in a person's words with its colour beside it. */
export function StateBadge({ state }: { state: InstanceState }) {
  const { label, tone } = STATES[state];
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <Dot tone={tone} />
      {label}
    </span>
  );
}
