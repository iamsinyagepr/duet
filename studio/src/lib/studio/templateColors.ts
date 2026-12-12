/**
 * A template's colour theme, editable without touching its layout: the
 * palette roles its pages paint with (Color.primary, Color.surface, ...),
 * each replaceable by a business's own hex colour. Only the design's
 * `config.colors` changes; its sources stay byte for byte.
 */
import { usesDarkTheme } from "./projectConfig";
import type { StudioExample } from "./types";

/**
 * The palette every design starts from, before its own colours: the Dart
 * runtime's studioDefaultColors (dartRuntime.ts), which a built app paints
 * with when a role isn't set.
 */
export const DEFAULT_COLORS: Record<string, string> = {
  primary: "#00d2a6",
  primaryInk: "#0f1115",
  background: "#f8f9fa",
  surface: "#ffffff",
  surfaceAlt: "#f8f9fa",
  text: "#2b2d31",
  textMuted: "#5c6068",
  border: "#e2e8f0",
  success: "#00d2a6",
  danger: "#e5484d",
  warning: "#e8a33d",
};

/** What each built-in role is, said for a business rather than a designer. */
export const COLOR_ROLES: Record<string, { label: string; note: string }> = {
  primary: { label: "Brand", note: "Buttons, prices, the selected tab" },
  primaryInk: { label: "On brand", note: "Text and icons on the brand colour" },
  background: { label: "Background", note: "Behind every page" },
  surface: { label: "Cards", note: "Cards, bars and sheets" },
  surfaceAlt: { label: "Soft fill", note: "Chips, image placeholders, quiet panels" },
  text: { label: "Text", note: "Headings and body text" },
  textMuted: { label: "Quiet text", note: "Descriptions, hints, unselected tabs" },
  border: { label: "Lines", note: "Borders and dividers" },
  success: { label: "Success", note: "Done, open, confirmed" },
  danger: { label: "Warning red", note: "Errors and removing things" },
  warning: { label: "Highlight", note: "Badges, ratings, offers" },
};

/** Roles a dark-themed design takes in dark too: its accents, not its surfaces. */
const ACCENTS = ["primary", "primaryInk", "success", "danger", "warning"];

export const HEX_COLOR = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

export interface TemplateColor {
  /** The palette role (or the design's own token). */
  name: string;
  label: string;
  note: string;
  /** What the design paints it, before the business's colour. */
  value: string;
}

/**
 * The colours a business can change in a design: the built-in roles in
 * order, then any token of the design's own, each with the design's value.
 */
export function templateColors(example: StudioExample): TemplateColor[] {
  const own = example.config?.colors ?? {};
  const builtIn = Object.keys(COLOR_ROLES).map((name) => ({
    name,
    ...COLOR_ROLES[name],
    value: (HEX_COLOR.test(own[name] ?? "") ? own[name] : DEFAULT_COLORS[name]).toLowerCase(),
  }));
  const custom = Object.entries(own)
    .filter(([name, value]) => !(name in COLOR_ROLES) && HEX_COLOR.test(value))
    .map(([name, value]) => ({ name, label: name, note: "A colour of this design's own", value: value.toLowerCase() }));
  return [...builtIn, ...custom];
}

/**
 * The design painted with the business's colours: each valid one replaces
 * the role in the light palette, and an accent in the dark one too when the
 * design has a dark theme. Anything else in the design is untouched.
 */
export function applyColorOverrides(example: StudioExample, overrides: Record<string, string>): StudioExample {
  const kept = Object.entries(overrides).filter(([, value]) => HEX_COLOR.test(value));
  if (!kept.length || !example.config) return example;
  const config = { ...example.config, colors: { ...example.config.colors, ...Object.fromEntries(kept) } };
  if (usesDarkTheme(example.config)) {
    const accents = kept.filter(([name]) => ACCENTS.includes(name));
    if (accents.length) config.darkColors = { ...example.config.darkColors, ...Object.fromEntries(accents) };
  }
  return { ...example, config };
}
