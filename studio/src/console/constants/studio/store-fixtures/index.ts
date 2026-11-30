import type { PreviewStore } from "../../../../lib/studio/fixtures";

export const fixtureStores: PreviewStore[] = [
  {
    id: "example-store",
    name: "Sunday Kitchen",
    slug: "sunday-kitchen",
    currency: "ZAR",
    city: "Johannesburg",
    is_open: true,
    description: "Fresh food, made with love.",
    latitude: -26.2041,
    longitude: 28.0473,
  },
  {
    id: "example-store-2",
    name: "Corner Pizza",
    slug: "corner-pizza",
    currency: "ZAR",
    city: "Johannesburg",
    is_open: true,
    description: "Wood-fired favourites.",
    latitude: -26.1941,
    longitude: 28.0473,
  },
  {
    id: "example-store-3",
    name: "Garden Bowl",
    slug: "garden-bowl",
    currency: "ZAR",
    city: "Sandton",
    is_open: false,
    description: "Colourful bowls and fresh juices.",
    latitude: -26.1076,
    longitude: 28.0567,
  },
];
