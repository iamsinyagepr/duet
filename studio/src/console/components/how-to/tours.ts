import type { Target } from './targets';

/**
 * The console's how-to guides, for the business side of the desktop app.
 * Each runs on the live page: a cursor goes to the real control, the rest
 * of the window dims, and a card says what it's for.
 *
 * A `look` step explains; Next moves on. A `do`
 * step is the reader's: it points, and waits for them to click it, which
 * is how a guide gets into a form, a tab or a store. "Show me" clicks it
 * for them, so a `do` step is only ever something that opens or switches
 * (a tab, a New store button, a store in the list), never something that
 * saves. Saving stays the reader's: the last step points at Save and says so.
 *
 * Every guide has a page it starts on (`page`); picking it from anywhere
 * goes there first. A guide for one store or one brand starts on the list
 * and opens one, a step skipped when one is open already (`unless`).
 *
 * Targets are found by the words on screen (targets.ts). A guide whose
 * button was renamed waits on that step, naming what it's looking for.
 */

export interface TourStep {
  kind: 'look' | 'do';
  target: Target;
  title: string;
  body: string;
  /** Skipped when it isn't there (a field only some roles are asked for). */
  optional?: boolean;
  /** Skipped when the page open already matches: "Open a store" inside one. */
  unless?: RegExp;
}

/** The instance pages a guide can start on. */
export type TourPage = 'stores' | 'franchises' | 'staff' | 'drivers' | 'instance' | 'orders' | 'ordering' | 'media';

export interface Tour {
  id: string;
  title: string;
  summary: string;
  /** Where it sits in the list: the page, as the reader knows it. */
  group: string;
  page: TourPage;
  /** The paths (inside an instance) the guide runs on. Leaving them ends it. */
  on: RegExp;
  steps: TourStep[];
}

const button = (name: string): Target => ({ kind: 'button', name });
const tab = (name: string): Target => ({ kind: 'tab', name });
const field = (name: string): Target => ({ kind: 'field', name });
const toggle = (name: string): Target => ({ kind: 'switch', name });
const group = (name: string): Target => ({ kind: 'group', name });
const list = (name: string): Target => ({ kind: 'list', name });

const ON_STORES = /\/stores(\/[^/]+)?$/;
const IN_A_STORE = /\/stores\/[^/]+$/;
const ON_BRANDS = /\/franchises(\/[^/]+)?$/;
const IN_A_BRAND = /\/franchises\/[^/]+$/;

const OPEN_A_STORE: TourStep = {
  kind: 'do',
  target: list('Stores'),
  title: 'Open a store',
  body: 'Click the store this is for. Each store is set up on its own.',
  unless: IN_A_STORE,
};

const OPEN_A_BRAND: TourStep = {
  kind: 'do',
  target: list('Brands'),
  title: 'Open a brand',
  body: "Click the brand whose menu this is. Every store of the brand sells from it.",
  unless: IN_A_BRAND,
};

/** A store-editor guide: starts on the stores, opens one, then its section. */
const storeTour = (t: Omit<Tour, 'group' | 'page' | 'on'>): Tour => ({
  ...t,
  group: 'A store',
  page: 'stores',
  on: ON_STORES,
  steps: [OPEN_A_STORE, ...t.steps],
});

export const TOURS: Tour[] = [
  // --- Stores ------------------------------------------------------------------
  {
    id: 'set-up-a-shop',
    title: 'Set up a shop',
    summary: 'Add a store: its name, city and currency.',
    group: 'Stores',
    page: 'stores',
    on: /\/stores$/,
    steps: [
      { kind: 'do', target: button('New store'), title: 'Add a store', body: 'Each shop or branch is a store, with its own hours, delivery, staff and tills. Click New store.' },
      { kind: 'look', target: field('Name'), title: 'Name it', body: 'What staff and customers see. The suburb works well: Fourways, Rosebank.' },
      { kind: 'look', target: field('City'), title: 'Where it trades', body: 'The city the store is in.' },
      { kind: 'look', target: field('Currency'), title: 'Its currency', body: 'Every price in this store is quoted in it.' },
      { kind: 'look', target: button('Create store'), title: 'Create it', body: 'Create store opens it in the store editor. "Set trading hours" and "Turn on delivery" take it from there.' },
    ],
  },
  {
    id: 'find-a-store',
    title: 'Find a store',
    summary: 'Search the stores and open one.',
    group: 'Stores',
    page: 'stores',
    on: /\/stores$/,
    steps: [
      { kind: 'look', target: field('Search stores and addresses'), title: 'Search', body: "By the store's name or its address." },
      { kind: 'look', target: list('Stores'), title: 'Your stores', body: "Whether each is open, and its day so far. Click one to open its editor: hours, delivery, staff, stock, shifts." },
    ],
  },

  // --- A store -------------------------------------------------------------------
  storeTour({
    id: 'trading-hours',
    title: 'Set trading hours',
    summary: 'When a store trades, and whether it takes orders.',
    steps: [
      { kind: 'do', target: tab('Trading'), title: 'Open Trading', body: "A store's hours, and whether it's taking orders, are under Trading." },
      { kind: 'look', target: toggle('Use business hours'), title: "The business's hours, or its own", body: 'On, the store keeps the hours set for the whole business. Off, it gets its own week.' },
      { kind: 'look', target: toggle('Taking orders'), title: 'Taking orders', body: 'Off stops new orders at this store without closing it.' },
      { kind: 'look', target: group('Store state'), title: 'Open, closed or busy', body: 'What customers see on the store right now.' },
      { kind: 'look', target: field('Prep (min)'), title: 'Prep time', body: 'How long an order usually takes the kitchen.', optional: true },
      { kind: 'look', target: field('Minimum…'), title: 'Minimum order', body: 'The smallest order the store accepts.', optional: true },
      { kind: 'look', target: button('Save'), title: 'Save', body: 'Nothing changes until you save. Save keeps the whole store form.' },
    ],
  }),
  storeTour({
    id: 'turn-on-delivery',
    title: 'Turn on delivery',
    summary: "Delivery and pickup at a store, and what delivery costs.",
    steps: [
      { kind: 'do', target: tab('Delivery'), title: 'Open Delivery', body: 'How this store gets orders to customers.' },
      { kind: 'look', target: toggle('Delivery'), title: 'Delivery', body: 'Orders sent to the customer, by your drivers.' },
      { kind: 'look', target: toggle('Pickup'), title: 'Pickup', body: 'Orders the customer collects in person.' },
      { kind: 'look', target: toggle("Use the business's pricing"), title: 'What delivery costs', body: 'On, the store charges what the business does (set on the Ordering page). Off, it gets its own fee.' },
      { kind: 'look', target: group('Delivery fee'), title: 'Its own fee', body: 'Only when the store prices delivery itself: a flat fee or by distance.', optional: true },
      { kind: 'look', target: button('Save'), title: 'Save', body: 'Save to switch it on.' },
    ],
  }),
  storeTour({
    id: 'delivery-places',
    title: 'Set fees for places you deliver to',
    summary: 'A fixed delivery fee for a named place: a campus, an estate.',
    steps: [
      { kind: 'do', target: tab('Delivery'), title: 'Open Delivery', body: 'Places are at the bottom of the Delivery section.' },
      { kind: 'do', target: button('Add a place'), title: 'Add a place', body: 'Somewhere you deliver to often, at a set fee.' },
      { kind: 'look', target: field('Place'), title: 'Where', body: 'As customers would name it.' },
      { kind: 'look', target: field('Delivery fee'), title: 'Its fee', body: 'Charged instead of the distance-based fee when the order goes there.' },
      { kind: 'look', target: button('Save'), title: 'Save', body: 'Save adds it to the store.' },
    ],
  }),
  storeTour({
    id: 'card-machine',
    title: 'Add a card machine',
    summary: "Connect a store's card machine to its till.",
    steps: [
      { kind: 'do', target: tab('Payments'), title: 'Open Payments', body: "How this store takes money, and its card machines." },
      { kind: 'do', target: button('Add a card machine'), title: 'Add a card machine', body: 'One per machine on the counter.' },
      { kind: 'look', target: field('Label'), title: 'Name it', body: 'So the till can tell machines apart: Front counter, Drive-thru.' },
      { kind: 'look', target: field('Merchant ID'), title: 'Merchant ID', body: "From your card provider's account." },
      { kind: 'look', target: field('Terminal serial'), title: 'Terminal serial', body: 'On the back of the machine, or in its settings.' },
      { kind: 'look', target: field('API key'), title: 'API key', body: 'For machines the till talks to over the internet.', optional: true },
      { kind: 'look', target: button('Save'), title: 'Save', body: 'The till offers it at checkout once it is saved.' },
    ],
  }),
  storeTour({
    id: 'store-charge',
    title: 'Add a charge',
    summary: 'A packaging fee, a service fee: added to orders automatically.',
    steps: [
      { kind: 'do', target: tab('Charges'), title: 'Open Charges', body: "Fees this store adds to an order on top of the items." },
      { kind: 'do', target: button('Add a charge'), title: 'Add a charge', body: 'Each charge has its own rule for when it applies.' },
      { kind: 'look', target: field('Name'), title: 'Name it', body: 'As it reads on the receipt: Packaging, Service fee.' },
      { kind: 'look', target: field('Per'), title: 'How it is worked out', body: 'Per order, per item, or a percentage of the order.', optional: true },
      { kind: 'look', target: field('Percent'), title: 'A percentage', body: 'Of the order, with a minimum and a maximum if you want them.', optional: true },
      { kind: 'look', target: field('Minimum fee'), title: 'Limits', body: 'The least and the most it can come to.', optional: true },
    ],
  }),
  storeTour({
    id: 'add-ingredient',
    title: 'Track stock',
    summary: 'Add an ingredient and when to warn that it is low.',
    steps: [
      { kind: 'do', target: tab('Stock'), title: 'Open Stock', body: 'What the kitchen keeps, counted down as items that use it are sold.' },
      { kind: 'do', target: button('Add an ingredient'), title: 'Add an ingredient', body: 'Something you buy and count: buns, patties, cooking oil.' },
      { kind: 'look', target: field('Name'), title: 'Name it', body: 'As it is on your supplier invoices.' },
      { kind: 'look', target: field('Unit'), title: 'How it is counted', body: 'Each, kg, litre.' },
      { kind: 'look', target: field('Low stock at'), title: 'Low stock', body: 'Below this the store is told it is running out.' },
      { kind: 'look', target: button('Add ingredient'), title: 'Add it', body: 'Then link it to the items that use it from its card ("What uses this").' },
    ],
  }),

  // --- The menu ------------------------------------------------------------------
  {
    id: 'build-the-menu',
    title: 'Build the menu',
    summary: 'Sections, items and prices.',
    group: 'Menu',
    page: 'franchises',
    on: ON_BRANDS,
    steps: [
      OPEN_A_BRAND,
      { kind: 'look', target: { kind: 'region', name: 'Sections and items' }, title: "The brand's menu", body: 'Sections (Burgers, Drinks) holding items. Every store of this brand sells from it.' },
      { kind: 'do', target: button('New section'), title: 'Add a section', body: 'Click + beside "Sections" to start one.' },
      { kind: 'look', target: field('Name'), title: 'Name the section', body: 'Customers browse the menu by it.' },
      { kind: 'look', target: button('Add section'), title: 'Add it', body: 'Add section puts it on the menu, empty. Close the panel when it is done.' },
      { kind: 'do', target: button('Add an item to…'), title: 'Add an item', body: 'Hover a section and click its +.' },
      { kind: 'look', target: field('Name'), title: 'Name the item', body: 'As it should read on the menu and the receipt.' },
      { kind: 'look', target: field('Price…'), title: 'Its price', body: "In the brand's currency: 69.00. Stores can add their markup on top." },
      { kind: 'look', target: button('Add item'), title: 'Add it', body: 'Add item puts it in the section. Add a picture and a description from the same form.' },
    ],
  },
  {
    id: 'add-ons',
    title: 'Add add-ons and choices',
    summary: 'Sauces, sizes and extras, as option groups.',
    group: 'Menu',
    page: 'franchises',
    on: ON_BRANDS,
    steps: [
      OPEN_A_BRAND,
      { kind: 'do', target: button('New option group'), title: 'Make an option group', body: 'One group per question the customer answers: Sauce, Size, Extras.' },
      { kind: 'look', target: { kind: 'region', name: 'Sections and items' }, title: 'Link it to items', body: 'Open an item and add the group to it. An item can have several; a group can be shared by many items.' },
    ],
  },

  // --- Staff ---------------------------------------------------------------------
  {
    id: 'add-staff',
    title: 'Add someone to the team',
    summary: 'Give a cashier, cook or manager their way in.',
    group: 'Staff',
    page: 'staff',
    on: /\/staff$/,
    steps: [
      { kind: 'do', target: button('Add someone'), title: 'Add someone', body: 'Staff are added to a store, with a role.' },
      { kind: 'look', target: field('Role'), title: 'Their role', body: 'It decides what they can open (the till, the kitchen, the whole store) and what else is asked.' },
      { kind: 'look', target: field('Store'), title: 'Which store', body: 'Where they work. Add them again for another store.' },
      { kind: 'look', target: field('Name'), title: 'Their name', body: 'As it shows on shifts and receipts.', optional: true },
      { kind: 'look', target: field('Email'), title: 'Their email', body: 'For roles that sign in to the console or the manager app.', optional: true },
      { kind: 'look', target: field('Authorization code'), title: 'A till code', body: '4 to 8 digits they type on the till to approve a refund or a discount.', optional: true },
      { kind: 'look', target: button('Add to store'), title: 'Add them', body: 'They can sign in straight away.' },
    ],
  },
  {
    id: 'till-code',
    title: 'Set a till code',
    summary: 'The digits someone types on the till to approve a refund.',
    group: 'Staff',
    page: 'staff',
    on: /\/staff$/,
    steps: [
      { kind: 'look', target: list('Staff'), title: 'Your team', body: 'Each card lists the stores the person works at.' },
      { kind: 'do', target: button('Set a till code for…'), title: 'Set their code', body: 'Click "code" beside the store it is for.' },
      { kind: 'look', target: field('New code'), title: 'The code', body: '4 to 8 digits, not an easy one: no 1234, no repeats.' },
      { kind: 'look', target: button('Set code'), title: 'Set it', body: 'They use it on that store\'s till from now on.' },
    ],
  },

  // --- Drivers -------------------------------------------------------------------
  {
    id: 'add-driver',
    title: 'Add a driver',
    summary: 'A driver, their vehicle, and their sign-in for the driver app.',
    group: 'Drivers',
    page: 'drivers',
    on: /\/drivers$/,
    steps: [
      { kind: 'do', target: button('New driver'), title: 'Add a driver', body: 'Drivers take deliveries from every store.' },
      { kind: 'look', target: field('Name'), title: 'Their name', body: 'What the customer sees when the order is on its way.' },
      { kind: 'look', target: field('Phone'), title: 'Their phone', body: 'The customer can call it from the tracking screen.' },
      { kind: 'look', target: field('Registration'), title: 'Their vehicle', body: "For a car: make, model, colour and registration, so the customer recognises it.", optional: true },
      { kind: 'look', target: button('Add driver'), title: 'Add them', body: 'You get their sign-in for the driver app to hand over.' },
    ],
  },

  // --- Devices -------------------------------------------------------------------
  ...(
    [
      ['pair-a-till', 'Pair a till', 'Till', 'Set up a tablet as a till, with a code instead of a password.', "Its sales, shifts and cash-ups belong to this store."],
      ['pair-a-kitchen-screen', 'Pair a kitchen screen', 'Kitchen', "A screen in the kitchen showing what to cook.", "It shows this store's orders as they come in."],
      ['pair-a-display', 'Pair an order display', 'Order display', 'A screen for customers: orders preparing, then ready.', "It shows this store's orders, by number."],
      ['pair-a-driver-phone', "Set up a driver's phone", 'Driver phone', 'A driver signs in on their phone with a code.', 'Which store the phone works for.'],
    ] as const
  ).map(
    ([id, title, role, summary, storeBody]): Tour => ({
      id,
      title,
      summary,
      group: 'Devices',
      page: 'instance',
      on: /\/instance$/,
      steps: [
        { kind: 'do', target: tab('Devices'), title: 'Open Devices', body: 'Tills, kitchen screens, displays and driver phones are set up here.' },
        { kind: 'do', target: button(role), title: `Choose ${role}`, body: 'What the new device will be.' },
        { kind: 'look', target: field('Store'), title: 'Which store', body: storeBody, optional: true },
        { kind: 'look', target: button('Add device'), title: 'Get a pairing code', body: 'Add device shows a code and a QR code. On the device, open Upskale Manager and type the code or scan it. Nobody types a password on a shared device.' },
      ],
    }),
  ),

  // --- Orders --------------------------------------------------------------------
  {
    id: 'read-orders',
    title: 'Find an order',
    summary: 'Search, filter and open an order.',
    group: 'Orders',
    page: 'orders',
    on: /\/orders$/,
    steps: [
      { kind: 'look', target: field('Search orders'), title: 'Search', body: "By the customer's name, phone or email." },
      { kind: 'look', target: list('Orders'), title: 'Every order', body: 'Newest first. Open one for what was bought, what it came to, and how it was paid.' },
    ],
  },

  // --- Ordering, for the whole business ---------------------------------------------
  {
    id: 'business-fulfilment',
    title: 'Pickup and delivery for the business',
    summary: 'Switch delivery or pickup on or off at every store at once.',
    group: 'Ordering',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('Pickup & delivery'), title: 'Open Pickup & delivery', body: 'For the whole business, not one store.' },
      { kind: 'look', target: toggle('Delivery for the whole business'), title: 'Delivery', body: 'Switches it at every store that offers it. It takes effect as soon as you flick it.', optional: true },
      { kind: 'look', target: toggle('Pickup for the whole business'), title: 'Pickup', body: 'The same, for collection.', optional: true },
    ],
  },
  {
    id: 'delivery-pricing',
    title: 'Price delivery',
    summary: 'A base fee plus a rate per kilometre, with limits.',
    group: 'Ordering',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('Delivery pricing'), title: 'Open Delivery pricing', body: 'What delivery costs at every store that uses the business pricing.' },
      { kind: 'look', target: field('Base fee'), title: 'Base fee', body: 'Charged on every delivery.' },
      { kind: 'look', target: field('Per kilometre'), title: 'Per kilometre', body: 'Added for each kilometre by road from the store.' },
      { kind: 'look', target: field('Never below'), title: 'The least', body: 'A short trip never costs less than this.' },
      { kind: 'look', target: field('Never above'), title: 'The most', body: 'Blank: no cap.' },
      { kind: 'look', target: button('Save pricing'), title: 'Save', body: 'Checkout shows the new fee straight away.' },
    ],
  },
  {
    id: 'markup',
    title: 'Set a markup',
    summary: 'Add a percentage or an amount to every item.',
    group: 'Ordering',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('Markup'), title: 'Open Markup', body: "On top of the menu's prices, for app and storefront orders." },
      { kind: 'look', target: field('On each item…'), title: 'How much', body: 'A percentage, or a fixed amount per item.' },
      { kind: 'look', target: button('Save markup'), title: 'Save', body: 'Stores using the business markup charge it from now on.' },
    ],
  },

  // --- Payments --------------------------------------------------------------------
  {
    id: 'ways-to-pay',
    title: 'Choose how customers pay',
    summary: 'Online, cash or card on delivery.',
    group: 'Payments',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('Ways to pay'), title: 'Open Ways to pay', body: 'How customers pay for app and storefront orders.' },
      { kind: 'look', target: group('Online payment provider'), title: 'Online, through one provider', body: 'PayFast, Yoco or iKhokha, one at a time, so payouts reconcile in one place. Each has its own tab for its keys.' },
      { kind: 'look', target: toggle('Online…'), title: 'Online', body: 'Paid before the kitchen sees the order.' },
      { kind: 'look', target: toggle('Cash on delivery…'), title: 'Cash on delivery', body: 'Paid to the driver, or at the counter on collection.' },
      { kind: 'look', target: toggle('Card on delivery…'), title: 'Card on delivery', body: "On the driver's card machine." },
    ],
  },
  {
    id: 'payfast',
    title: 'Take payments with PayFast',
    summary: 'Connect your PayFast account.',
    group: 'Payments',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('PayFast'), title: 'Open PayFast', body: 'Your PayFast account, connected.' },
      { kind: 'look', target: field('Merchant ID'), title: 'Merchant ID', body: 'From your PayFast account, under Settings.' },
      { kind: 'look', target: field('Merchant key'), title: 'Merchant key', body: 'Beside the merchant ID in PayFast.' },
      { kind: 'look', target: field('Passphrase'), title: 'Passphrase', body: 'The one set in PayFast. It signs every payment, so both sides must match.' },
      { kind: 'look', target: field('Sandbox'), title: 'Sandbox', body: 'On while testing with PayFast sandbox details; off to take real money.' },
      { kind: 'look', target: button('Save…'), title: 'Save', body: 'Save, then choose PayFast under Ways to pay.' },
    ],
  },
  {
    id: 'yoco',
    title: 'Take payments with Yoco',
    summary: 'Connect your Yoco account.',
    group: 'Payments',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('Yoco'), title: 'Open Yoco', body: 'Your Yoco account, connected.' },
      { kind: 'look', target: field('Secret key'), title: 'Secret key', body: 'From the Yoco app or portal, under the developer or API keys section.' },
      { kind: 'look', target: button('Save…'), title: 'Save', body: 'Save, then choose Yoco under Ways to pay.' },
    ],
  },
  {
    id: 'ikhokha',
    title: 'Take payments with iKhokha',
    summary: 'Connect your iKhokha account.',
    group: 'Payments',
    page: 'ordering',
    on: /\/ordering$/,
    steps: [
      { kind: 'do', target: tab('iKhokha'), title: 'Open iKhokha', body: 'Your iKhokha account, connected.' },
      { kind: 'look', target: field('App ID'), title: 'App ID', body: 'From your iKhokha account, with the app secret.' },
      { kind: 'look', target: field('App secret'), title: 'App secret', body: 'Kept on your server, never in the app.' },
      { kind: 'look', target: button('Save…'), title: 'Save', body: 'Save, then choose iKhokha under Ways to pay.' },
    ],
  },

  // --- Media -----------------------------------------------------------------------
  {
    id: 'upload-pictures',
    title: 'Upload pictures',
    summary: 'Pictures for the menu, stores and storefronts, in folders.',
    group: 'Media',
    page: 'media',
    on: /\/media$/,
    steps: [
      { kind: 'look', target: { kind: 'region', name: 'Folders' }, title: 'Folders', body: 'Keep pictures together: Burgers, Store fronts, Banners.' },
      { kind: 'look', target: button('Upload an image'), title: 'Upload', body: 'PNG, JPEG, WebP and more. Or drag pictures straight onto the page.' },
      { kind: 'look', target: list('Images'), title: 'Use them anywhere', body: 'Any picture here can be chosen for an item, a brand or a storefront.' },
    ],
  },
];

/** Whether a guide runs on the page at this path (inside an instance). */
export const isOn = (tour: Tour, pathname: string) => tour.on.test(pathname.replace(/\/+$/, ''));
