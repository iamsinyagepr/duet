// Synced from Upskale Studio (upskaleapp/src/console/functions/studio/studio-hooks/index.ts). Edit it there, then npm run sync.
import { useState, useEffect } from "react";

export function useStudioMedia(query: string) {
  const [matches, setMatches] = useState(
    () => window.matchMedia(query).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}
export function useStudioTheme() {
  const read = () =>
    document.documentElement.dataset.theme === "dark"
      ? ("dark" as const)
      : ("light" as const);
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
}
