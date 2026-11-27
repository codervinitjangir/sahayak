/**
 * Chart tokens for the admin console.
 *
 * ## These values were computed, not chosen
 *
 * Every colour below was run through the data-viz validator against the chart
 * surface (`#FFFFFF`). The palette is warm so the admin console matches the
 * site's warm-paper theme (home page, owner and partner screens). The old teal /
 * orange / indigo set was replaced on 2026-11-27 for that reason.
 *
 * The first warm attempt failed, and it is worth recording why:
 *
 *   #C0562F + #A57A16 + #8A3E78  →  FAIL, terracotta↔ochre ΔE 2.7 (deutan),
 *                                   10.3 normal-vision: same lightness, two hues
 *                                   that collapse for red-green colour blindness.
 *
 * Separating the two in lightness (darker terracotta, lighter ochre) and giving
 * the plum enough chroma fixes it:
 *
 *   #B04A24 (terracotta) + #BA8C1A (ochre) + #6E3F94 (plum)
 *     Lightness band      PASS   all inside L 0.43–0.77
 *     Chroma floor        PASS   all >= 0.1
 *     CVD separation      PASS   worst all-pairs ΔE 13.0 (deutan), 15.3 (tritan)
 *     Normal-vision floor PASS   worst all-pairs ΔE 16.6
 *     Contrast vs surface PASS   all >= 3:1
 *
 * Validated under `--pairs all`, not merely adjacent, because a three-segment
 * stacked bar puts every pair next to some other pair. Re-run before changing any
 * hex here:
 *
 *   node scripts/validate_palette.js "#B04A24,#BA8C1A,#6E3F94"  *        --mode light --surface "#FFFFFF" --pairs all
 *
 * ## Why only three categorical slots
 *
 * Nothing in this console needs a fourth. The widest chart is the strategy
 * comparison (two arms) and the widest stack is offer outcomes (three states).
 * A fourth slot would put yellow beside orange, which fails the all-pairs floors —
 * so if a chart here ever wants more series, the answer is small multiples or an
 * "other" bucket, never a generated hue.
 *
 * ## No dark mode
 *
 * The app has no dark theme — `tailwind.config.js` sets no `darkMode`, and no
 * surface in it is dark. Shipping dark steps nobody can select would be dead
 * tokens. If a dark theme lands, these get re-stepped for the dark surface and
 * re-validated; an automatic inversion is not a dark palette.
 */

/** Categorical identity — fixed order, never cycled, never assigned by rank. */
export const SERIES = {
  /** Slot 1. Terracotta. The weighted engine, the primary subject. */
  one: '#B04A24',
  /** Slot 2. Ochre. The thing slot 1 is compared against. */
  two: '#BA8C1A',
  /** Slot 3. Plum. Third state in a part-to-whole stack. */
  three: '#6E3F94',
  /**
   * Slot 4. A neutral "nothing happened" state (an offer that timed out,
   * ADR-032). Slate, so it reads as absence rather than as a fourth outcome
   * competing with the three hues above.
   */
  four: '#9A917F',
} as const;

/**
 * Diverging poles for signed values (component deltas), with a neutral gray
 * midpoint. Plum↔red: the plum is the palette's one cool-leaning hue, so the two
 * poles still read as opposite, and the midpoint reads as "nothing" rather than
 * as a third category. Validated all-pairs on #FFFFFF: CVD ΔE 18.8 (protan),
 * normal-vision 22.2, both >= 3:1.
 */
export const DIVERGING = {
  positive: '#6E3F94',
  negative: '#C0392B',
  /** Must be gray. A hue here would turn "no difference" into a category. */
  midpoint: '#E4DBC8',
} as const;

/**
 * An ordered ramp for ordinal bins (offer rank 1 / 2 / 3+). One hue, light→dark,
 * so position in the ramp carries position in the order.
 *
 * The light end must stay visible: an **ordinal** bin is a real category, unlike
 * the near-zero end of a sequential ramp, so it may not fade into the surface.
 * Terracotta, the same hue as series slot 1:
 *
 *   #D98A5E,#B04A24,#6E2A10 --ordinal
 *     Lightness monotone PASS · adjacent ΔL PASS · light end 2.71:1 PASS · single hue PASS (10°)
 */
export const ORDINAL = ['#D98A5E', '#B04A24', '#6E2A10'] as const;

/** Chart chrome. Recessive by construction: the data is the only loud thing. */
export const CHROME = {
  surface: '#FFFFFF',
  plane: '#FAF7F0',
  textPrimary: '#1B1712',
  textSecondary: '#5B5346',
  textMuted: '#6F6757',
  /** Hairline, solid — never dashed. Dashes read as "threshold". */
  grid: '#E4DBC8',
  axis: '#D3C8B2',
  /** The track behind a meter: a lighter step of the fill's own ramp. */
  track: '#F3EEE3',
} as const;

/**
 * Status colours, from Sahayak's own `status` tokens. Reserved for state —
 * never reused as "series 4" — and always shipped with an icon and a label, so
 * colour never carries the meaning alone.
 */
export const STATUS = {
  good: '#15803D',
  warning: '#B45309',
  critical: '#B91C1C',
  info: '#0284C7',
} as const;

/** The 2px gap, in the surface colour, that separates touching marks. */
export const MARK_GAP_PX = 2;

/** Bars never fill their band; the leftover is air. */
export const MAX_BAR_PX = 24;

/**
 * Compact a count for a stat tile: 1,284 / 12.9K / 3.4M.
 *
 * Proportional figures, not `tabular-nums` — equal-width digits make a number
 * like 121 look loose at display size. Tabular is for table columns only.
 */
export function compact(value: number | null): string {
  if (value === null) return '—';
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 10_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString('en-IN');
}

/** A rate in 0..1 as a percentage string, or an em dash when absent. */
export function pct(rate: number | null | undefined, digits = 1): string {
  if (rate === null || rate === undefined) return '—';
  return `${(rate * 100).toFixed(digits)}%`;
}

/** A duration, with its unit, or an em dash. Never 0 for "no data". */
export function dur(value: number | null, unit: string): string {
  if (value === null) return '—';
  return `${value.toLocaleString('en-IN', { maximumFractionDigits: 1 })} ${unit}`;
}

/** Ink that clears contrast against a filled mark, for in-segment labels. */
export function inkOn(fill: string): string {
  const hex = fill.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  // Rec. 709 relative luminance, enough to pick white-or-ink.
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.6 ? CHROME.textPrimary : '#FFFFFF';
}

/** Turn a snake_case component key into a readable label. */
export function humanise(key: string): string {
  return key
    .replace(/^mean_/, '')
    .replace(/_score$/, '')
    .replace(/_/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}
