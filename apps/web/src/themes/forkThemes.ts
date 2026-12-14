import {
  T3_CODE_DARK_THEME_COLORS,
  T3_CODE_LIGHT_THEME_COLORS,
  type ThemeDefinition,
} from "@t3tools/shared/themePalettes";
import oblivion from "./oblivion.json";

// Its CSS, live clock and desktop icon depend on browser APIs; mobile keeps its native palettes.
export const FORK_THEMES: ReadonlyArray<ThemeDefinition> = [
  {
    id: "oblivion",
    label: oblivion.name,
    appearance: "dark",
    colors: { ...T3_CODE_DARK_THEME_COLORS, ...oblivion.colors },
    variants: { light: { ...T3_CODE_LIGHT_THEME_COLORS, ...oblivion.variants.light } },
    css: oblivion.css,
  },
];
