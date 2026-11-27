// Synced from Upskale Studio (upskaleapp/src/lib/studio/claudeModels.ts). Edit it there, then npm run sync.
/**
 * The models Claude mode offers, by family and version, each with what it's
 * best for: each id goes to Claude Code as `--model <id>`. "default" leaves
 * it to Claude Code (whatever the person has set there).
 */

export interface ClaudeModel {
  id: string;
  family: "Fable" | "Opus" | "Sonnet" | "Haiku";
  version: string;
  /** What it's best for in Studio, in a few words. */
  use: string;
  /** The newest of its family. */
  latest?: boolean;
}

export const DEFAULT_MODEL = "default";

export const CLAUDE_MODELS: ClaudeModel[] = [
  { id: "claude-fable-5-1", family: "Fable", version: "5.1", use: "Whole apps and redesigns", latest: true },
  { id: "claude-fable-5", family: "Fable", version: "5", use: "Large, many-page changes" },
  { id: "claude-opus-5-5", family: "Opus", version: "5.5", use: "New pages and tricky layouts", latest: true },
  { id: "claude-opus-5", family: "Opus", version: "5", use: "Multi-page changes" },
  { id: "claude-opus-4-8", family: "Opus", version: "4.8", use: "Careful refactors" },
  { id: "claude-opus-4-7", family: "Opus", version: "4.7", use: "Detailed component work" },
  { id: "claude-opus-4-6", family: "Opus", version: "4.6", use: "Long, steady edits" },
  { id: "claude-sonnet-5-5", family: "Sonnet", version: "5.5", use: "Everyday changes", latest: true },
  { id: "claude-sonnet-5", family: "Sonnet", version: "5", use: "Edits to a page or two" },
  { id: "claude-sonnet-4-6", family: "Sonnet", version: "4.6", use: "Routine edits" },
  { id: "claude-haiku-5-5", family: "Haiku", version: "5.5", use: "Quick tweaks: text, colours, spacing", latest: true },
  { id: "claude-haiku-4-5", family: "Haiku", version: "4.5", use: "Tiny fixes" },
];

/** Each family in a sentence: the tooltip under each version's own use. */
export const FAMILY_HINTS: Record<ClaudeModel["family"], string> = {
  Fable: "The most capable, and the slowest.",
  Opus: "Very capable: for big or tricky changes.",
  Sonnet: "Fast and capable: a good fit for most changes.",
  Haiku: "The quickest and lightest.",
};

/** The aliases an earlier Claude mode saved: now the newest of that family. */
const ALIASES: Record<string, string> = { sonnet: "claude-sonnet-5-5", opus: "claude-opus-5-5", haiku: "claude-haiku-5-5" };

/** A saved choice, made current: a known id, an old alias's model, or the default. */
export function knownModel(saved: unknown): string {
  if (typeof saved !== "string") return DEFAULT_MODEL;
  if (ALIASES[saved]) return ALIASES[saved];
  return CLAUDE_MODELS.some((model) => model.id === saved) ? saved : DEFAULT_MODEL;
}

/** "Opus 5.5", or "Default". */
export function modelLabel(id: string): string {
  const model = CLAUDE_MODELS.find((item) => item.id === id);
  return model ? `${model.family} ${model.version}` : "Default";
}
