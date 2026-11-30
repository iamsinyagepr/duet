export interface Choice {
  id: string;
  label: string;
  price: number;
  groups?: Group[];
}
export interface Group {
  id: string;
  label: string;
  min: number;
  max: number;
  choices: Choice[];
}
export const fixtureProductGroups: Group[] = [
  {
    id: "portion",
    label: "Choose your portion",
    min: 1,
    max: 1,
    choices: [
      { id: "regular", label: "Regular", price: 0 },
      {
        id: "large",
        label: "Large",
        price: 2000,
        groups: [
          {
            id: "side",
            label: "Choose your included side",
            min: 1,
            max: 1,
            choices: [
              { id: "fries", label: "Fries", price: 0 },
              { id: "salad", label: "Salad", price: 500 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "extras",
    label: "Extras (up to two)",
    min: 0,
    max: 2,
    choices: [
      { id: "cheese", label: "Cheese", price: 800 },
      { id: "sauce", label: "House sauce", price: 500 },
      { id: "avocado", label: "Avocado", price: 1200 },
    ],
  },
];

export function productSelection(
  groups: Group[],
  selected: Record<string, string[]>,
): { valid: boolean; labels: string[]; price: number } {
  let valid = true,
    price = 0;
  const labels: string[] = [];
  for (const group of groups) {
    const ids = selected[group.id] ?? [];
    if (
      ids.length < group.min ||
      ids.length > group.max ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !group.choices.some((choice) => choice.id === id))
    )
      valid = false;
    for (const choice of group.choices.filter((choice) =>
      ids.includes(choice.id),
    )) {
      labels.push(choice.label);
      price += choice.price;
      const nested = productSelection(choice.groups ?? [], selected);
      valid = valid && nested.valid;
      labels.push(...nested.labels);
      price += nested.price;
    }
  }
  return { valid, labels, price };
}

/**
 * A product's groups as a page reads them (the optionGroups binding), like
 * the Flutter SDK's optionGroupBindings: each group with its choices marked
 * selected or disabled (a full multi-choice group), and right after it the
 * groups of each selected choice, one depth deeper.
 */
export function optionGroupBindings(
  groups: Group[],
  selected: Record<string, string[]>,
  depth = 0,
): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const group of groups) {
    const ids = selected[group.id] ?? [];
    out.push({
      id: group.id,
      label: group.label,
      min: group.min,
      max: group.max,
      single: group.max === 1,
      required: group.min > 0,
      depth,
      selected_count: ids.length,
      choices: group.choices.map((choice) => ({
        id: choice.id,
        label: choice.label,
        price_cents: choice.price,
        selected: ids.includes(choice.id),
        disabled: !ids.includes(choice.id) && group.max > 1 && ids.length >= group.max,
      })),
    });
    for (const choice of group.choices)
      if (ids.includes(choice.id)) out.push(...optionGroupBindings(choice.groups ?? [], selected, depth + 1));
  }
  return out;
}

function findGroup(groups: Group[], id: string): Group | undefined {
  for (const group of groups) {
    if (group.id === id) return group;
    for (const choice of group.choices) {
      const nested = findGroup(choice.groups ?? [], id);
      if (nested) return nested;
    }
  }
  return undefined;
}

/** Toggles a choice the way its group allows: one (a radio) or up to max. */
export function toggleOption(
  groups: Group[],
  selected: Record<string, string[]>,
  groupId: string,
  choiceId: string,
): Record<string, string[]> {
  const group = findGroup(groups, groupId);
  if (!group || !group.choices.some((choice) => choice.id === choiceId)) return selected;
  const ids = selected[groupId] ?? [];
  if (group.max === 1) return { ...selected, [groupId]: [choiceId] };
  if (ids.includes(choiceId)) return { ...selected, [groupId]: ids.filter((id) => id !== choiceId) };
  return ids.length < group.max ? { ...selected, [groupId]: [...ids, choiceId] } : selected;
}
