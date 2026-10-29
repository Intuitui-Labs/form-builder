/**
 * Survey theme resolution for the native runner.
 *
 * Mirrors the web respond page (research templates/surveys/respond.html):
 *   --accent = theme_accent (#14140f), body bg = theme_bg (#fafaf7),
 *   submit button = btn_color (#14140f), btn_radius px (6),
 *   btn_padding ('13px 32px'), btn_font_size ('15px'), header image full
 *   width, 180 high, cover. Anything missing or invalid falls back to these
 *   defaults. A WCAG contrast guard keeps text readable whatever the creator
 *   picked (@intuitui-labs/a11y-gate is not a dependency of this workspace).
 *
 * Pure: no React Native imports, so vitest can run it in node.
 */

export type ThemePlatform = 'web' | 'ios' | 'android' | 'native';

export interface SurveyThemeInput {
  themeAccent?: unknown;
  themeBg?: unknown;
  btnColor?: unknown;
  btnRadius?: unknown;
  btnPadding?: unknown;
  btnFontSize?: unknown;
  qFont?: unknown;
  headerFont?: unknown;
  headerImageUrl?: unknown;
  submitLabel?: unknown;
}

export interface ResolvedSurveyTheme {
  accent: string;
  /** Accent safe to use as text/progress on the background (>= 3:1). */
  accentOnBackground: string;
  background: string;
  /** Body text colour with >= 4.5:1 on the background. */
  text: string;
  mutedText: string;
  button: {
    background: string;
    text: string;
    radius: number;
    paddingVertical: number;
    paddingHorizontal: number;
    fontSize: number;
  };
  questionFontFamily?: string;
  headerFontFamily?: string;
  headerImageUri: string | null;
  submitLabel: string;
}

export const SURVEY_THEME_DEFAULTS = {
  accent: '#14140F',
  background: '#FAFAF7',
  button: '#14140F',
  radius: 6,
  paddingVertical: 13,
  paddingHorizontal: 32,
  fontSize: 15,
  submitLabel: 'Submit response',
} as const;

const INK = '#14140F';
const WHITE = '#FFFFFF';

/** '#abc' / '#aabbcc' → '#AABBCC'; anything else → null. */
export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  const short = /^#([0-9a-f]{3})$/i.exec(v);
  if (short) return `#${short[1].split('').map((c) => c + c).join('')}`.toUpperCase();
  return /^#[0-9a-f]{6}$/i.test(v) ? v.toUpperCase() : null;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const n = normalizeHex(hex) ?? INK;
  const r = parseInt(n.slice(1, 3), 16);
  const g = parseInt(n.slice(3, 5), 16);
  const b = parseInt(n.slice(5, 7), 16);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.x contrast ratio (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Ink or white, whichever reads better on `background`. */
export function readableOn(background: string): string {
  return contrastRatio(INK, background) >= contrastRatio(WHITE, background) ? INK : WHITE;
}

/** Keep `preferred` if it meets `min` contrast on `background`, else the readable fallback. */
export function guardContrast(preferred: string, background: string, min: number): string {
  return contrastRatio(preferred, background) >= min ? preferred : readableOn(background);
}

/** '15px' / '15' / 15 → 15; clamps to a sane range. */
export function parsePx(value: unknown, fallback: number, min = 0, max = 64): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? parseFloat(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** CSS padding shorthand ('13px 32px', '12px', '8px 16px 10px 16px') → vertical/horizontal. */
export function parsePadding(value: unknown): { vertical: number; horizontal: number } {
  const fallback = { vertical: SURVEY_THEME_DEFAULTS.paddingVertical, horizontal: SURVEY_THEME_DEFAULTS.paddingHorizontal };
  if (typeof value !== 'string' || !value.trim()) return fallback;
  const parts = value.trim().split(/\s+/).map((p) => parseFloat(p));
  if (!parts.length || parts.some((p) => !Number.isFinite(p))) return fallback;
  const clamp = (n: number) => Math.min(48, Math.max(4, Math.round(n)));
  const vertical = clamp(parts[0]);
  const horizontal = clamp(parts.length > 1 ? parts[1] : parts[0]);
  return { vertical, horizontal };
}

/**
 * Map a CSS font stack to something React Native can render. Web keeps the
 * stack (the browser resolves it); native maps the generic family to a system
 * font because arbitrary web fonts are not bundled.
 */
export function resolveFontFamily(value: unknown, platform: ThemePlatform): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const css = value.trim();
  if (!/^[\w\s'",.-]+$/.test(css)) return undefined;
  if (platform === 'web') return css;
  const lower = css.toLowerCase();
  const generic = /monospace|mono\b|courier/.test(lower)
    ? 'mono'
    : /(^|[,\s'"])serif\b|georgia|times|playfair|instrument serif|dm serif|merriweather|lora/.test(lower) && !/sans-serif/.test(lower)
      ? 'serif'
      : 'sans';
  if (generic === 'mono') return platform === 'ios' ? 'Menlo' : 'monospace';
  if (generic === 'serif') return platform === 'ios' ? 'Georgia' : 'serif';
  return platform === 'ios' ? 'System' : 'sans-serif';
}

/** Only http(s) or a server-relative path; relative paths are joined to the API base URL. */
export function resolveHeaderImageUri(value: unknown, baseUrl?: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const v = value.trim();
  if (/^https?:\/\//i.test(v)) return v;
  if (v.startsWith('/') && !v.startsWith('//') && baseUrl) return `${baseUrl.replace(/\/+$/, '')}${v}`;
  return null;
}

export function resolveSurveyTheme(
  survey: SurveyThemeInput | null | undefined,
  options: { platform?: ThemePlatform; baseUrl?: string } = {},
): ResolvedSurveyTheme {
  const s = survey ?? {};
  const platform = options.platform ?? 'native';
  const background = normalizeHex(s.themeBg) ?? SURVEY_THEME_DEFAULTS.background;
  const accent = normalizeHex(s.themeAccent) ?? SURVEY_THEME_DEFAULTS.accent;
  const buttonBg = normalizeHex(s.btnColor) ?? SURVEY_THEME_DEFAULTS.button;
  const text = guardContrast(INK, background, 4.5);
  const padding = parsePadding(s.btnPadding);
  const label = typeof s.submitLabel === 'string' && s.submitLabel.trim() ? s.submitLabel.trim().slice(0, 60) : SURVEY_THEME_DEFAULTS.submitLabel;
  return {
    accent,
    accentOnBackground: guardContrast(accent, background, 3),
    background,
    text,
    mutedText: guardContrast('#6B6B62', background, 4.5),
    button: {
      background: buttonBg,
      text: readableOn(buttonBg),
      radius: parsePx(s.btnRadius, SURVEY_THEME_DEFAULTS.radius, 0, 40),
      paddingVertical: padding.vertical,
      paddingHorizontal: padding.horizontal,
      fontSize: parsePx(s.btnFontSize, SURVEY_THEME_DEFAULTS.fontSize, 11, 24),
    },
    questionFontFamily: resolveFontFamily(s.qFont, platform),
    headerFontFamily: resolveFontFamily(s.headerFont, platform),
    headerImageUri: resolveHeaderImageUri(s.headerImageUrl, options.baseUrl),
    submitLabel: label,
  };
}
