/**
 * The theme side of the Flutter importer (flutterImport.ts): Flutter's
 * colours and sizes as the project's design tokens. A size Duet has a token
 * for uses it; any other becomes a token of the project's own (Space.s12),
 * as Studio's Config does, so nothing is rounded to the nearest token while
 * there's room (24 a family). Flutter's colours (Colors.*, Color(0x…)) become
 * named colour tokens with their exact values, and ThemeData sets the
 * theme's roles.
 */
import {
  Hct,
  MaterialDynamicColors,
  SchemeContent,
  SchemeExpressive,
  SchemeFidelity,
  SchemeFruitSalad,
  SchemeMonochrome,
  SchemeNeutral,
  SchemeRainbow,
  SchemeTonalSpot,
  SchemeVibrant,
  type DynamicScheme,
} from "@material/material-color-utilities";
import { DEFAULT_COLORS } from "./templateColors";
import {
  MAX_CUSTOM_TOKENS,
  builtInToken,
  defaultStudioConfig,
  sizeDefaults,
  validCustomTokenName,
  type StudioConfig,
  type ThemeMode,
} from "./projectConfig";

// --- Flutter's colours -------------------------------------------------------------

const SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900"];
const ACCENTS = ["A100", "A200", "A400", "A700"];

/** Material's palette as Flutter's Colors has it: each swatch's shades 50…900, then A100…A700. */
const SWATCHES: Record<string, string> = {
  red: "ffebee ffcdd2 ef9a9a e57373 ef5350 f44336 e53935 d32f2f c62828 b71c1c ff8a80 ff5252 ff1744 d50000",
  pink: "fce4ec f8bbd0 f48fb1 f06292 ec407a e91e63 d81b60 c2185b ad1457 880e4f ff80ab ff4081 f50057 c51162",
  purple: "f3e5f5 e1bee7 ce93d8 ba68c8 ab47bc 9c27b0 8e24aa 7b1fa2 6a1b9a 4a148c ea80fc e040fb d500f9 aa00ff",
  deepPurple: "ede7f6 d1c4e9 b39ddb 9575cd 7e57c2 673ab7 5e35b1 512da8 4527a0 311b92 b388ff 7c4dff 651fff 6200ea",
  indigo: "e8eaf6 c5cae9 9fa8da 7986cb 5c6bc0 3f51b5 3949ab 303f9f 283593 1a237e 8c9eff 536dfe 3d5afe 304ffe",
  blue: "e3f2fd bbdefb 90caf9 64b5f6 42a5f5 2196f3 1e88e5 1976d2 1565c0 0d47a1 82b1ff 448aff 2979ff 2962ff",
  lightBlue: "e1f5fe b3e5fc 81d4fa 4fc3f7 29b6f6 03a9f4 039be5 0288d1 0277bd 01579b 80d8ff 40c4ff 00b0ff 0091ea",
  cyan: "e0f7fa b2ebf2 80deea 4dd0e1 26c6da 00bcd4 00acc1 0097a7 00838f 006064 84ffff 18ffff 00e5ff 00b8d4",
  teal: "e0f2f1 b2dfdb 80cbc4 4db6ac 26a69a 009688 00897b 00796b 00695c 004d40 a7ffeb 64ffda 1de9b6 00bfa5",
  green: "e8f5e9 c8e6c9 a5d6a7 81c784 66bb6a 4caf50 43a047 388e3c 2e7d32 1b5e20 b9f6ca 69f0ae 00e676 00c853",
  lightGreen: "f1f8e9 dcedc8 c5e1a5 aed581 9ccc65 8bc34a 7cb342 689f38 558b2f 33691e ccff90 b2ff59 76ff03 64dd17",
  lime: "f9fbe7 f0f4c3 e6ee9c dce775 d4e157 cddc39 c0ca33 afb42b 9e9d24 827717 f4ff81 eeff41 c6ff00 aeea00",
  yellow: "fffde7 fff9c4 fff59d fff176 ffee58 ffeb3b fdd835 fbc02d f9a825 f57f17 ffff8d ffff00 ffea00 ffd600",
  amber: "fff8e1 ffecb3 ffe082 ffd54f ffca28 ffc107 ffb300 ffa000 ff8f00 ff6f00 ffe57f ffd740 ffc400 ffab00",
  orange: "fff3e0 ffe0b2 ffcc80 ffb74d ffa726 ff9800 fb8c00 f57c00 ef6c00 e65100 ffd180 ffab40 ff9100 ff6d00",
  deepOrange: "fbe9e7 ffccbc ffab91 ff8a65 ff7043 ff5722 f4511e e64a19 d84315 bf360c ff9e80 ff6e40 ff3d00 dd2c00",
  brown: "efebe9 d7ccc8 bcaaa4 a1887f 8d6e63 795548 6d4c41 5d4037 4e342e 3e2723",
  grey: "fafafa f5f5f5 eeeeee e0e0e0 bdbdbd 9e9e9e 757575 616161 424242 212121",
  blueGrey: "eceff1 cfd8dc b0bec5 90a4ae 78909c 607d8b 546e7a 455a64 37474f 263238",
};
/** Flutter's grey has two shades more. */
const GREY_EXTRA: Record<string, string> = { "350": "d6d6d6", "850": "303030" };

/** Colors' plain and see-through colours: [rgb, alpha 0…1]. */
const PLAIN: Record<string, [string, number]> = {
  black: ["000000", 1],
  white: ["ffffff", 1],
  black87: ["000000", 0xdd / 255],
  black54: ["000000", 0x8a / 255],
  black45: ["000000", 0x73 / 255],
  black38: ["000000", 0x61 / 255],
  black26: ["000000", 0x42 / 255],
  black12: ["000000", 0x1f / 255],
  white70: ["ffffff", 0xb3 / 255],
  white60: ["ffffff", 0x99 / 255],
  white54: ["ffffff", 0x8a / 255],
  white38: ["ffffff", 0x62 / 255],
  white30: ["ffffff", 0x4d / 255],
  white24: ["ffffff", 0x3d / 255],
  white12: ["ffffff", 0x1f / 255],
  white10: ["ffffff", 0x1a / 255],
};

/** A colour as Flutter has it: its rgb ("#rrggbb") and how opaque it is. */
export interface FlutterColor {
  hex: string;
  alpha: number;
  /** What to call its token: red700, black54, brand. */
  name: string;
}

/** Colors.<name>, Colors.<name>.shade<n> or Colors.<name>[n]. */
export function materialColor(name: string, shade?: string): FlutterColor | undefined {
  if (!shade && PLAIN[name]) return { hex: "#" + PLAIN[name][0], alpha: PLAIN[name][1], name };
  const accent = /^(.+)Accent$/.exec(name);
  const swatch = SWATCHES[accent ? accent[1] : name];
  if (!swatch) return undefined;
  const values = swatch.split(" ");
  const key = accent ? (shade ? `A${shade.replace(/^A/, "")}` : "A200") : (shade ?? "500");
  let at = accent ? ACCENTS.indexOf(key) + SHADES.length : SHADES.indexOf(key);
  if (!accent && at < 0 && /^A\d+$/.test(key)) at = ACCENTS.indexOf(key) + SHADES.length;
  const rgb = at >= 0 ? values[at] : name === "grey" ? GREY_EXTRA[key] : undefined;
  if (!rgb) return undefined;
  const base = accent ? `${accent[1]}A` : name;
  return { hex: "#" + rgb, alpha: 1, name: key === (accent ? "A200" : "500") ? (accent ? `${accent[1]}Accent` : name) : `${base}${key.replace(/^A/, "")}` };
}

/** Color(0xAARRGGBB). */
export function argbColor(value: number): FlutterColor {
  const alpha = Math.floor(value / 0x1000000) & 0xff;
  const rgb = (value % 0x1000000).toString(16).padStart(6, "0");
  // A see-through one is named for its alpha too: c00000080 isn't c000000.
  return { hex: "#" + rgb, alpha: alpha / 255, name: "c" + rgb + (alpha < 255 ? alpha.toString(16).padStart(2, "0") : "") };
}

/** Color.fromARGB(a, r, g, b) and Color.fromRGBO(r, g, b, opacity). */
export function rgbColor(r: number, g: number, b: number, alpha: number): FlutterColor {
  const rgb = [r, g, b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0")).join("");
  return { hex: "#" + rgb, alpha, name: "c" + rgb + (alpha < 1 ? Math.round(alpha * 255).toString(16).padStart(2, "0") : "") };
}

function channels(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** A colour at an opacity as Duet's theme has it: #rrggbb, or #rrggbbaa when see-through. */
export function withAlpha(hex: string, alpha: number): string {
  const rgb = hex.toLowerCase().slice(0, 7);
  return alpha >= 1 ? rgb : rgb + Math.round(Math.max(0, alpha) * 255).toString(16).padStart(2, "0");
}

/** The colour `top` at `alpha` looks over `under`. */
export function blend(top: string, alpha: number, under: string): string {
  const [a, b] = [channels(top), channels(under)];
  return "#" + a.map((value, i) => Math.round(value * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("");
}

function distance(x: string, y: string): number {
  const [a, b] = [channels(x), channels(y)];
  return a.reduce((sum, value, i) => sum + (value - b[i]) ** 2, 0);
}

// --- the project's tokens ------------------------------------------------------------

export type SizeGroup = "spacing" | "radii" | "fontSizes" | "iconSizes";
/** Each size family's Duet name and its own tokens' first letter: Space.s12, Radius.r12, FontSize.f18, Size.i28. */
export const SIZE_FAMILY: Record<SizeGroup, [string, string]> = {
  spacing: ["Space", "s"],
  radii: ["Radius", "r"],
  fontSizes: ["FontSize", "f"],
  iconSizes: ["Size", "i"],
};

/** What an import adds to the project's theme (config.json; duet.json's "theme"). */
export interface ThemeChanges {
  colors?: Record<string, string>;
  darkColors?: Record<string, string>;
  themeMode?: ThemeMode;
  spacing?: Record<string, number>;
  radii?: Record<string, number>;
  fontSizes?: Record<string, number>;
  iconSizes?: Record<string, number>;
  /** The typeface (Config's font), a Google Fonts family. */
  font?: string;
}

export interface Token {
  /** As Duet writes it: Space.s12, Color.red700. */
  token: string;
  /** Not the value asked for: the nearest there was room for. */
  near?: string;
}

/**
 * The project's theme as the import grows it: what it had (base), and the
 * tokens and roles the Flutter app's values add.
 */
// --- Material 3's colour scheme ---------------------------------------------------

/** The roles of Flutter's ColorScheme, each worked out from a seed as ColorScheme.fromSeed does. */
export const M3_ROLES = [
  "primary", "onPrimary", "primaryContainer", "onPrimaryContainer",
  "secondary", "onSecondary", "secondaryContainer", "onSecondaryContainer",
  "tertiary", "onTertiary", "tertiaryContainer", "onTertiaryContainer",
  "error", "onError", "errorContainer", "onErrorContainer",
  "surface", "onSurface", "onSurfaceVariant", "surfaceDim", "surfaceBright",
  "surfaceContainerLowest", "surfaceContainerLow", "surfaceContainer", "surfaceContainerHigh", "surfaceContainerHighest",
  "outline", "outlineVariant", "shadow", "scrim", "inverseSurface", "onInverseSurface", "inversePrimary", "surfaceTint",
] as const;
export type M3Role = (typeof M3_ROLES)[number];

/**
 * The M3 roles that are Duet's own: the role Duet's widgets and the
 * converter's defaults mean by each. background is the page (M3's surface),
 * surface what's raised on it (a Card's surfaceContainerLow), surfaceAlt a
 * filled field or chip (surfaceContainerHighest).
 */
export const DUET_OF_M3: Partial<Record<M3Role, string>> = {
  primary: "primary",
  onPrimary: "primaryInk",
  surface: "background",
  surfaceContainerLow: "surface",
  surfaceContainerHighest: "surfaceAlt",
  onSurface: "text",
  onSurfaceVariant: "textMuted",
  outlineVariant: "border",
  error: "danger",
};

const VARIANTS: Record<string, new (source: Hct, dark: boolean, contrast: number) => DynamicScheme> = {
  tonalSpot: SchemeTonalSpot,
  fidelity: SchemeFidelity,
  content: SchemeContent,
  monochrome: SchemeMonochrome,
  neutral: SchemeNeutral,
  vibrant: SchemeVibrant,
  expressive: SchemeExpressive,
  rainbow: SchemeRainbow,
  fruitSalad: SchemeFruitSalad,
};

export const SCHEME_VARIANTS = Object.keys(VARIANTS);

/** ColorScheme.fromSeed's palette, exactly as Flutter works it out (material_color_utilities, the same library). */
export function seedScheme(seed: string, dark: boolean, variant = "tonalSpot", contrast = 0): Record<M3Role, string> {
  const Scheme = VARIANTS[variant] ?? SchemeTonalSpot;
  const scheme = new Scheme(Hct.fromInt(parseInt(seed.replace(/^#/, ""), 16) | 0xff000000), dark, contrast);
  const out = {} as Record<M3Role, string>;
  const colors = MaterialDynamicColors as unknown as Record<string, { getArgb(scheme: DynamicScheme): number } | undefined>;
  for (const role of M3_ROLES) {
    const color = colors[role];
    if (color) out[role] = "#" + (color.getArgb(scheme) & 0xffffff).toString(16).padStart(6, "0");
  }
  return out;
}

export class ThemeTokens {
  readonly base: StudioConfig;
  readonly changes: Required<Omit<ThemeChanges, "themeMode" | "font">> & { themeMode?: ThemeMode; font?: string } = {
    colors: {},
    darkColors: {},
    spacing: {},
    radii: {},
    fontSizes: {},
    iconSizes: {},
  };

  /** The app's ColorScheme, light and dark: from its seed, or (no theme given) from the project's primary. */
  scheme?: { light: Partial<Record<M3Role, string>>; dark?: Partial<Record<M3Role, string>>; given: boolean };

  constructor(base?: StudioConfig) {
    this.base = base ?? defaultStudioConfig();
  }

  /** Whether the project shows a dark theme at all (themeMode dark or system, or dark colours of its own). */
  hasDark(): boolean {
    const mode = this.changes.themeMode ?? this.base.themeMode;
    return mode === "dark" || mode === "system" || Object.keys({ ...this.base.darkColors, ...this.changes.darkColors }).length > 0;
  }

  /** ColorScheme.fromSeed: every Duet role from Flutter's palette, light and (if asked) dark. */
  seed(seed: string, variant: string, contrast: number, dark: "light" | "dark" | "both") {
    const light = dark === "dark" ? undefined : seedScheme(seed, false, variant, contrast);
    const night = dark === "light" ? undefined : seedScheme(seed, true, variant, contrast);
    this.scheme = { light: light ?? this.scheme?.light ?? night!, dark: night ?? this.scheme?.dark, given: true };
    for (const [role, duet] of Object.entries(DUET_OF_M3) as [M3Role, string][]) {
      if (light) this.changes.colors[duet] = light[role];
      if (night) this.changes.darkColors[duet] = night[role];
    }
  }

  /** A role ColorScheme(…) or ThemeData sets itself, over the seed's. */
  schemeRole(role: M3Role, hex: string, dark: boolean) {
    this.scheme ??= { light: {}, given: true };
    if (dark) (this.scheme.dark ??= {})[role] = hex;
    else this.scheme.light[role] = hex;
  }

  /**
   * The token for one of Material 3's roles: Duet's own where it is one
   * (onSurface is Color.text), else a token named for it with the scheme's
   * value (Color.secondaryContainer), added when first used.
   */
  m3(role: M3Role): string | undefined {
    const duet = DUET_OF_M3[role];
    if (duet) return `Color.${duet}`;
    if (this.has(role)) return `Color.${role}`;
    // No theme of the app's: the roles Duet lacks, worked out from the project's primary.
    if (!this.scheme) {
      const primary = this.palette().primary;
      this.scheme = { light: seedScheme(primary, false), dark: this.hasDark() ? seedScheme((this.darkPalette().primary ?? primary), true) : undefined, given: false };
    }
    const light = this.scheme.light[role] ?? (this.scheme.dark?.[role] && seedScheme(this.palette().primary, false)[role]);
    if (!light || this.customCount("colors") >= MAX_CUSTOM_TOKENS) return undefined;
    this.changes.colors[role] = light;
    const night = this.scheme.dark?.[role] ?? (this.hasDark() ? seedScheme(this.palette().primary, true)[role] : undefined);
    if (night && this.hasDark()) this.changes.darkColors[role] = night;
    return `Color.${role}`;
  }

  /** The dark palette's own values: the project's and the import's. */
  darkPalette(): Record<string, string> {
    return { ...this.base.darkColors, ...this.changes.darkColors };
  }

  /** A size family's tokens, built-in first, with the values the project gives them. */
  sizes(group: SizeGroup): [string, number][] {
    const own = { ...this.base[group], ...this.changes[group] };
    const builtIn = Object.entries(sizeDefaults[group]).map(([name, value]): [string, number] => [name, own[name] ?? value]);
    return [...builtIn, ...Object.entries(own).filter(([name]) => !builtInToken(group, name))];
  }

  private customCount(group: SizeGroup | "colors"): number {
    const own = { ...this.base[group], ...this.changes[group] };
    return Object.keys(own).filter((name) => !builtInToken(group, name)).length;
  }

  /** The token for a size: one with this value, else a new one, else (24 already) the nearest. */
  size(group: SizeGroup, value: number): Token {
    const [family, prefix] = SIZE_FAMILY[group];
    const all = this.sizes(group).filter(([name]) => !(group === "radii" && name === "full"));
    const same = all.find(([, n]) => n === value);
    if (same) return { token: `${family}.${same[0]}` };
    const name = prefix + String(value).replace("-", "m").replace(".", "p");
    if (this.customCount(group) < MAX_CUSTOM_TOKENS && validCustomTokenName(name) && value >= 0) {
      this.changes[group][name] = value;
      return { token: `${family}.${name}` };
    }
    let best = all[0];
    for (const entry of all) if (Math.abs(entry[1] - value) < Math.abs(best[1] - value)) best = entry;
    return { token: `${family}.${best[0]}`, near: `${family}.${best[0]} (${best[1]})` };
  }

  /** The light palette as the app has it: Duet's defaults, the project's, the import's. */
  palette(): Record<string, string> {
    return { ...DEFAULT_COLORS, ...this.base.colors, ...this.changes.colors };
  }

  /**
   * The token for a Flutter colour. Never a role matched by its value (white
   * isn't surface once the app is dark): a colour token of its own, shared by
   * every use of the same colour, see-through as Flutter's is (#rrggbbaa).
   * dark: its value in the dark theme, for a role made see-through.
   */
  color(color: FlutterColor, dark?: string): Token & { blended?: string } {
    const palette = this.palette();
    const hex = withAlpha(color.hex, color.alpha);
    const blended = undefined;
    const own = Object.entries({ ...this.base.colors, ...this.changes.colors }).filter(([name]) => !builtInToken("colors", name));
    const same = own.find(([, value]) => value.toLowerCase() === hex);
    if (same) return { token: `Color.${same[0]}`, blended };
    if (this.customCount("colors") < MAX_CUSTOM_TOKENS) {
      let name = validCustomTokenName(color.name) && !builtInToken("colors", color.name) ? color.name : "c" + hex.slice(1);
      for (let n = 2; Object.hasOwn(palette, name); n++) name = `${color.name}${n}`;
      this.changes.colors[name] = hex;
      if (dark && this.hasDark()) this.changes.darkColors[name] = withAlpha(dark, color.alpha);
      return { token: `Color.${name}`, blended };
    }
    const all = Object.entries(palette);
    let best = all[0];
    for (const entry of all) if (distance(entry[1], hex) < distance(best[1], hex)) best = entry;
    return { token: `Color.${best[0]}`, near: `Color.${best[0]} (${best[1]})`, blended };
  }

  /** ThemeData's colour for a role: the theme's own, light or dark. */
  role(role: string, color: FlutterColor, dark = false) {
    const hex = color.alpha >= 1 ? color.hex.toLowerCase() : blend(color.hex, color.alpha, this.palette().background);
    if (dark) {
      // A dark value for a token of the project's own needs the token in light too.
      if (!builtInToken("colors", role) && !Object.hasOwn(this.palette(), role)) this.changes.colors[role] = hex;
      this.changes.darkColors[role] = hex;
    } else this.changes.colors[role] = hex;
  }

  /** Has the theme a colour of this name (a role, or one of the project's)? */
  has(name: string): boolean {
    return Object.hasOwn(this.palette(), name);
  }

  /** What the import changes, or undefined for nothing. */
  result(): ThemeChanges | undefined {
    const out: ThemeChanges = {};
    for (const [key, value] of Object.entries(this.changes))
      if (key === "themeMode" || key === "font" ? value : Object.keys(value as object).length) (out as Record<string, unknown>)[key] = value;
    return Object.keys(out).length ? out : undefined;
  }
}

/** A project's theme with an import's changes. */
export function withTheme(config: StudioConfig | undefined, changes: ThemeChanges | undefined): StudioConfig {
  const base = config ?? defaultStudioConfig();
  if (!changes) return base;
  const next: StudioConfig = { ...base };
  for (const group of ["colors", "spacing", "radii", "fontSizes", "iconSizes"] as const)
    if (changes[group]) (next as unknown as Record<string, unknown>)[group] = { ...base[group], ...changes[group] };
  if (changes.darkColors) next.darkColors = { ...base.darkColors, ...changes.darkColors };
  if (changes.themeMode) next.themeMode = changes.themeMode;
  if (changes.font) next.font = changes.font;
  return next;
}
