import type { Tier } from '../../../api/types';
import { TIERS } from '../../../lib/tiers';

export function TierTag({ tier }: { tier: Tier }) {
  return (
    <span className="rounded-md border border-hairline px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.12em] text-steel">
      {TIERS[tier].label}
    </span>
  );
}
