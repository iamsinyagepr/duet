// Synced from Upskale Studio (upskaleapp/src/console/components/claude-spinner/ClaudeSpinner.tsx). Edit it there, then npm run sync.
import { useEffect, useRef, useState } from "react";

/**
 * Something working, the way Claude Code shows it: a star that pulses
 * (· ✢ ✳ ✶ ✻ ✽ and back), a word for what it's doing that changes as it
 * goes, typed out (the old word backspaced away, the new one typed in), and,
 * after a few seconds, how long it's been. Still, with one word, for reduced
 * motion.
 */

/** The star's frames, out and back again. */
const FRAMES = ["·", "✢", "✳", "✶", "✻", "✽", "✻", "✶", "✳", "✢"];

/** Claude at work. */
export const CLAUDE_WORDS = [
  "Thinking",
  "Pondering",
  "Considering",
  "Mulling it over",
  "Reading",
  "Working it out",
  "Tinkering",
  "Untangling",
  "Weighing it up",
  "Puzzling",
  "Brewing",
  "Shaping",
  "Sketching",
  "Composing",
  "Arranging",
  "Noodling",
  "Calculating",
  "Figuring",
  "Wrangling",
  "Polishing",
  "Contemplating",
  "Deliberating",
  "Musing",
  "Ruminating",
  "Cogitating",
  "Percolating",
  "Simmering",
  "Marinating",
  "Synthesising",
  "Connecting the dots",
  "Piecing it together",
  "Looking closer",
  "Checking",
  "Double-checking",
  "Cross-referencing",
  "Lining things up",
  "Sorting it out",
  "Crunching",
  "Distilling",
  "Refining",
  "Tidying up",
  "Joining it up",
  "Mapping it out",
  "Drafting",
  "Finessing",
  "Fine-tuning",
  "Getting there",
  "Almost there",
];

/** An app or website being built. */
export const BUILD_WORDS = [
  "Building",
  "Bundling",
  "Compiling",
  "Assembling",
  "Packaging",
  "Optimising",
  "Signing",
  "Polishing",
  "Wiring up",
  "Putting it together",
  "Fetching packages",
  "Resolving dependencies",
  "Linking",
  "Minifying",
  "Tree-shaking",
  "Compressing",
  "Generating icons",
  "Rendering",
  "Bootstrapping",
  "Running checks",
  "Stitching",
  "Hammering",
  "Bolting on",
  "Finishing up",
];

const reduced = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function ClaudeSpinner({
  words = CLAUDE_WORDS,
  label = "Working",
  glyphClassName = "text-claude",
  className = "",
  showTime = true,
}: {
  words?: string[];
  /** For screen readers: what's happening, once (the changing words aren't announced). */
  label?: string;
  glyphClassName?: string;
  className?: string;
  /** "12s" after the first few seconds. */
  showTime?: boolean;
}) {
  const [still] = useState(reduced);
  const [frame, setFrame] = useState(0);
  const [word, setWord] = useState(() => Math.floor(Math.random() * words.length));
  // How much of the word is showing: it backspaces to nothing, then types the next.
  const target = words[word % words.length] ?? "";
  const [typed, setTyped] = useState(target);
  const [next, setNext] = useState<number>();
  const wordAt = useRef(word);
  wordAt.current = word;
  const [started] = useState(() => Date.now());
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (still) return;
    const pulse = window.setInterval(() => setFrame((at) => (at + 1) % FRAMES.length), 120);
    // A new word every few seconds, never the same one twice running.
    const change = window.setInterval(() => {
      if (words.length < 2) return;
      setNext((wordAt.current + 1 + Math.floor(Math.random() * (words.length - 1))) % words.length);
    }, 2800);
    return () => {
      window.clearInterval(pulse);
      window.clearInterval(change);
    };
  }, [still, words.length]);

  // Backspace the word away, then type the next in, a letter at a time.
  useEffect(() => {
    if (still) return;
    if (next !== undefined && typed.length > 0) {
      const timer = window.setTimeout(() => setTyped((text) => text.slice(0, -1)), 28);
      return () => window.clearTimeout(timer);
    }
    if (next !== undefined) {
      setWord(next);
      setNext(undefined);
      return;
    }
    if (typed.length < target.length) {
      const timer = window.setTimeout(() => setTyped(target.slice(0, typed.length + 1)), 45);
      return () => window.clearTimeout(timer);
    }
  }, [still, next, typed, target]);

  useEffect(() => {
    if (!showTime) return;
    const tick = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(tick);
  }, [showTime, started]);

  return (
    <span role="status" aria-label={label} className={`inline-flex items-center gap-1.5 ${className}`}>
      <span aria-hidden="true" className={`inline-block w-[1.1em] text-center font-mono leading-none ${glyphClassName}`}>
        {still ? "✻" : FRAMES[frame]}
      </span>
      <span aria-hidden="true">
        {still ? target : typed}
        {/* The caret while it types; the ellipsis once it's said. */}
        {!still && typed.length < target.length ? <span className="ml-px inline-block w-[0.5ch] animate-pulse">▍</span> : "…"}
        {showTime && seconds >= 5 && <span className="ml-1.5 opacity-60">{seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`}</span>}
      </span>
    </span>
  );
}
