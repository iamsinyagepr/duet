import { useContext, useId, useEffect, useSyncExternalStore } from "react";
import type { PageMenus, PageMenuItem } from "../../../components/pageMenu";
import { Registry, EMPTY } from "../../constants/page-menu/index";

export function shapeOf(menus: PageMenus): string {
  const items = (list?: PageMenuItem[]): unknown =>
    list?.map((item) => [item.label, item.keys, item.checked, item.disabled, Boolean(item.onSelect), items(item.items)]);
  return JSON.stringify([items(menus.File), items(menus.View)]);
}

/** Add `menus` to the title bar's File and View while this component is mounted. */
export function usePageMenu(menus: PageMenus) {
  const registry = useContext(Registry);
  const id = useId();
  // Every render: cheap when nothing shown changed, and handlers stay current.
  useEffect(() => {
    registry?.set(id, menus);
  });
  useEffect(() => () => registry?.set(id, null), [registry, id]);
}

/**
 * The pages' contributions, merged in the order they were added, and a way to
 * run one: by its place (menu, then indexes into submenus), looked up when
 * chosen, so it runs the page's handler as it is now. Re-renders when what's
 * shown changes.
 */
export function usePageMenus(): { menus: PageMenus; run(menu: keyof PageMenus, path: number[]): void } {
  const registry = useContext(Registry);
  const contributions = useSyncExternalStore(registry?.subscribe ?? noSubscribe, registry?.getSnapshot ?? noSnapshot);
  const merge = (all: PageMenus[]): PageMenus => ({
    File: all.flatMap((menus) => menus.File ?? []),
    View: all.flatMap((menus) => menus.View ?? []),
  });
  return {
    menus: merge(contributions),
    run(menu, path) {
      let items = merge(registry?.current() ?? [])[menu];
      let item: PageMenuItem | undefined;
      for (const index of path) {
        item = items?.[index];
        items = item?.items;
      }
      if (item && !item.disabled) item.onSelect?.();
    },
  };
}
export const noSubscribe = () => () => {};
export const noSnapshot = () => EMPTY;
