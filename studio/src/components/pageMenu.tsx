import { shapeOf } from "../console/functions/page-menu/index";



/**
 * What the open page adds to the desktop title bar's File and View menus
 * (src/components/DesktopTitleBar.tsx): a store editor's tabs, the stores
 * page's "New store" and "Open store ▸ <each store>", Studio's views. A page
 * declares them with usePageMenu while it's mounted; on the web, where there's
 * no title bar, nothing listens and the call does nothing.
 */
export interface PageMenuItem {
  label: string;
  /** A shortcut shown beside it, as menus do (the page handles the key). */
  keys?: string;
  /** A view or tab that's showing now. */
  checked?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** A submenu, beside it on hover (each store, each brand…). */
  items?: PageMenuItem[];
}

export interface PageMenus {
  File?: PageMenuItem[];
  View?: PageMenuItem[];
}

/** What's open, what it contributes, and who's watching (the title bar). */
export class PageMenuRegistry {
  private entries = new Map<string, PageMenus>();
  private shape = new Map<string, string>();
  private listeners = new Set<() => void>();
  private snapshot: PageMenus[] = [];

  set(id: string, menus: PageMenus | null) {
    if (!menus) {
      if (!this.entries.delete(id)) return;
      this.shape.delete(id);
      return this.changed();
    }
    // The latest handlers always; a redraw only when what's shown changed.
    this.entries.set(id, menus);
    const shape = shapeOf(menus);
    if (this.shape.get(id) === shape) return;
    this.shape.set(id, shape);
    this.changed();
  }

  /** The handlers as they are now, not as they were when last drawn. */
  current(): PageMenus[] {
    return [...this.entries.values()];
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  private changed() {
    this.snapshot = this.current();
    for (const listener of this.listeners) listener();
  }
}

export { PageMenuProvider } from "../console/components/page-menu/PageMenuProvider";

export { usePageMenu, usePageMenus } from "../console/functions/page-menu/index";
export { Registry } from "../console/constants/page-menu/index";
