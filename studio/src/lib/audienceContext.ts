import { createContext, useContext } from "react";

/**
 * Which words the marketing site uses, not which pages it can reach.
 *
 * Everything is a normal visitor's regardless of this choice — it only picks
 * the vocabulary that describes it in. `basic` speaks in terms of a till and
 * an online ordering page; `technical` names the instance and the database
 * underneath. Stored under `upskale.audience`, the same pattern `upskale.theme`
 * uses in lib/theme.ts.
 */
export type Audience = 'basic' | 'technical';
export const KEY = 'upskale.audience';
export const AudienceContext = createContext<{
  audience: Audience;
  setAudience: (next: Audience) => void;
} | null>(null);
export function useAudience(): [Audience, (next: Audience) => void] {
  const ctx = useContext(AudienceContext);
  if (!ctx) {
    throw new Error('useAudience must be used within an AudienceProvider');
  }
  return [ctx.audience, ctx.setAudience];
}
