import type { Target } from './targets';
import type { TourStep } from './tours';

/**
 * Studio's how-to guides, played over the editor by the same TourPlayer as
 * the business pages' (tours.ts): found in Studio's Ctrl+K search, beside the
 * project's pages and the Duet reference. Targets are the words on screen
 * (targets.ts), so a renamed button means a look here.
 */
export interface StudioTour {
  id: string;
  title: string;
  summary: string;
  steps: TourStep[];
}

const button = (name: string): Target => ({ kind: 'button', name });
const field = (name: string): Target => ({ kind: 'field', name });
const group = (name: string): Target => ({ kind: 'group', name });

const SEARCH = field('Search Duet and the guides');
const OPEN_SEARCH: TourStep = {
  kind: 'do',
  target: SEARCH,
  title: 'Open the search',
  body: 'In the app bar. Ctrl+K puts the cursor in it from anywhere in Studio.',
};

export const STUDIO_TOURS: StudioTour[] = [
  {
    id: 'studio-search',
    title: 'Search Duet and the guides',
    summary: 'Ctrl+K searches the Duet reference and these guides; Ctrl+P, your pages and components.',
    steps: [
      OPEN_SEARCH,
      {
        kind: 'look',
        target: SEARCH,
        title: 'Type what you are after',
        body: 'A widget, action or function shows its parameters and an example, and Enter opens its docs. A guide plays, like this one. Your pages and components are in the file tree, and Ctrl+P.',
      },
    ],
  },
  {
    id: 'studio-add-page',
    title: 'Add a page',
    summary: 'A new page with its own route, in the block form: Page(...), then Build(...).',
    steps: [
      {
        kind: 'do',
        target: button('New page or component'),
        title: 'Click +',
        body: 'Beside the file name: a new page or a new component.',
      },
      { kind: 'do', target: button('New page'), title: 'Choose New page', body: 'A page is something with its own address.' },
      { kind: 'look', target: field('Page name'), title: 'Name it', body: 'What the page list and the app call it.' },
      {
        kind: 'look',
        target: field('Route path'),
        title: 'Give it a route',
        body: 'Where it lives, like /offers or /dishes/$dish. Its $params are read as route.dish; its search params go in Route(search: Search(…)) in its file.',
      },
      {
        kind: 'look',
        target: button('Add page'),
        title: 'Add it',
        body: 'Its file opens with a Page(...) header and a Build(...) block. Add data, state and parts as blocks between them.',
      },
    ],
  },
  {
    id: 'studio-add-component',
    title: 'Add a component',
    summary: 'A reusable piece a page places, with options it is passed: Component(...), Options(...), Build(...).',
    steps: [
      {
        kind: 'do',
        target: button('New page or component'),
        title: 'Click +',
        body: 'Beside the file name: a new page or a new component.',
      },
      {
        kind: 'look',
        target: button('New component'),
        title: 'Choose New component',
        body: 'Start from a template or a blank one. What a page passes in goes in its Options(...) block, data as product<Product>(required: true).',
      },
    ],
  },
  {
    id: 'studio-page-data',
    title: "Give a page data",
    summary: 'usingServer(...) and usingClient(...): what a page fetches, typed, from the business or another API.',
    steps: [
      {
        kind: 'look',
        target: group('Page settings'),
        title: 'Route, Data and SEO',
        body: "In Code view, these go to the page's route, its data and its head in its file (they add one when it has none).",
      },
      {
        kind: 'do',
        target: button('Data'),
        title: 'Go to its data',
        body: 'Each entry is name<Type>(src: Tenant.…). usingServer is rendered into the page (its SEO can read it); usingClient is fetched by the browser, as is the signed-in customer’s own data.',
      },
    ],
  },
  {
    id: 'studio-reference',
    title: 'Look up a widget',
    summary: "A widget's parameters and an example, without leaving the page.",
    steps: [
      OPEN_SEARCH,
      {
        kind: 'look',
        target: SEARCH,
        title: 'Type its name',
        body: 'Navigate, Text, Seo… Its parameters and an example show as you move through the results. Hovering a widget in the code shows the same card.',
      },
    ],
  },
];
