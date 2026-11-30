import { createContext } from "react";
import { GaugeIcon, StoreIcon, BrandIcon, StaffIcon, OrdersIcon, MediaIcon, ServerIcon, ProjectIcon, DocsIcon, OrderingIcon } from "../../../components/icons";

/**
 * The dashboard shell: who is signed in, which organisation they are looking
 * at, and everywhere they can go from here.
 *
 * Everything under /app is behind this, so the two things every page below
 * assumes — a session, and an account loaded from the server — are established
 * once here rather than checked again on each screen.
 */
/**
 * The desktop app's rail (DesktopRail) on the web too, in place of the
 * sidebar and its phone drawer (Rail). Trying it out: Rail stays until this
 * is settled — set false to go back.
 */
export const DESKTOP_RAIL_EVERYWHERE = true;

/**
 * A grid of cards (CardGrid and the skeletons drawn like it): three across
 * on a wide screen, two on a tablet or phone, one on a very small screen;
 * four in the desktop app on a wide window, where the page has the whole
 * width (its navigation is in the title bar).
 */
export const CARD_GRID = 'grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 lg:grid-cols-3';
export const CARD_GRID_DESKTOP = `${CARD_GRID} xl:grid-cols-4`;

/**
 * One instance's sections, in the rail rather than above the page.
 *
 * **They were a row of tabs and they are a column now.** Nine of them never fit
 * a narrow window, so the row scrolled sideways and the last three were
 * effectively hidden. A column shows all nine at once, and puts them in the
 * same place as everything else somebody navigates with.
 */
export const SECTIONS = [
  // The business at a glance comes first.
  {
    path: '/app/$business/instances/$instanceId',
    label: 'Overview',
    Icon: GaugeIcon,
  },
  {
    path: '/app/$business/instances/$instanceId/stores',
    label: 'Stores',
    Icon: StoreIcon,
  },
  // Menus live under the brand that owns them — a brand IS its menu, so one
  // entry rather than two that had to be kept in step by the person reading.
  {
    path: '/app/$business/instances/$instanceId/franchises',
    label: 'Franchises',
    Icon: BrandIcon,
  },
  // Staff and drivers: one Team page, a tab each.
  {
    path: '/app/$business/instances/$instanceId/staff',
    label: 'Team',
    Icon: StaffIcon,
  },
  {
    path: '/app/$business/instances/$instanceId/orders',
    label: 'Orders',
    Icon: OrdersIcon,
  },
  // How the whole business takes orders (pickup, delivery, charges) and
  // how it's paid (ways to pay, the online provider): one page.
  {
    path: '/app/$business/instances/$instanceId/ordering',
    label: 'Ordering',
    Icon: OrderingIcon,
  },
  // The storefront is in Studio now (its design, icon, name and builds); its
  // route stays only for the one-time design pick.
  {
    path: '/app/$business/instances/$instanceId/media',
    label: 'Bucket',
    Icon: MediaIcon,
  },
  // Modules (and its LLM settings) are out of the rail: not relevant for now.
  // The route still exists; it's on TODO.md to remove.
  // No entry of its own, the same reasoning as Franchises above: a store's
  // stock is what the manager app's till counts and moves, several times a
  // service, and a browser tab is the wrong place to stand for that. What
  // this dashboard owns is the STARTING list a brand hands a new location —
  // see the brand editor's Stock drawer — not the shelf itself.
  {
    path: '/app/$business/instances/$instanceId/instance',
    // Its overview, build, devices and integrations: one page.
    label: 'Instance',
    Icon: ServerIcon,
  },
  //replaces storefronts with Upskale Studio
//   {
//     path: '/app/$business/instances/$instanceId/storefronts',
//     label: 'Storefronts',
//     Icon: SparkIcon,
//   },
  // The old drag-and-drop Builder (designs written straight to Firebase,
  // REPORT.md S01) has been removed: Studio replaces it.
] as const;

export const STUDIO_NAV = [
  { path: '/', label: 'All projects', Icon: ProjectIcon },
  { path: '/docs', label: 'Docs', Icon: DocsIcon },
] as const;

export const RAIL_KEY = 'upskale.rail';

/** Shown at most, beside a section on hover; the section's own page has the rest. */
export const SUB_PAGES = 12;

/**
 * One desktop rail icon and its pages, beside it while the pointer is on
 * either (or focus is inside, for the keyboard). Leaving closes it after a
 * moment, so the way from the icon to the list doesn't.
 */
/** The one flyout open in the desktop rail (its label): opening another closes it at once. */
export const RailOpen = createContext<[string | null, (update: (open: string | null) => string | null) => void]>([
  null,
  () => {},
]);
