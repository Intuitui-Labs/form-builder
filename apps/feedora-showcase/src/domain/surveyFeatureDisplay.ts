/**
 * What the native survey runner shows for a survey's features, mirroring the
 * web pages (research templates/surveys/respond.html and thank_you.html).
 *
 * Display only: the server (surveys/points.py, api submit) stays the source of
 * truth for points. The estimate here mirrors calculate_question_points so the
 * running tally matches, but the completion screen shows the server's
 * pointsEarned once the submit syncs.
 *
 * Pure: no React Native imports, so vitest can run it in node.
 */
import { DEFAULT_POINTS } from './types';
import { estimatePoints, type EstimateAnswer } from './rewards/estimate';
import type { RewardPolicyDocument } from './rewards/types';

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

export type MascotPosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';
export type ProgressStyle = 'solid' | 'gradient' | 'striped';
export type ProgressLabel = 'percent' | 'count' | 'none';
export type MascotMood = 'greeting' | 'encourage' | 'thanks';

export interface FeatureDisplay {
  mascot: { enabled: boolean; position: MascotPosition; name: string };
  progress: { enabled: boolean; style: ProgressStyle; color: string; label: ProgressLabel };
  /** Show per-question "+N pts" and the running tally (web: only when points.enabled is true). */
  points: { show: boolean; values: Record<string, number> };
  badges: { enabled: boolean };
  /** True when the survey offers a completion voucher (the code itself comes with the receipt). */
  voucherOffered: boolean;
  /** Legacy: a code from survey details. Current servers keep the code out of details. */
  voucher: VoucherCode | null;
}

export interface VoucherCode { code: string; discount: string }

const POSITIONS: MascotPosition[] = ['bottom-left', 'bottom-right', 'top-left', 'top-right'];
const STYLES: ProgressStyle[] = ['solid', 'gradient', 'striped'];
const LABELS: ProgressLabel[] = ['percent', 'count', 'none'];
const HEX = /^#[0-9a-f]{6}$|^#[0-9a-f]{3}$/i;

function pointValues(raw: unknown): Record<string, number> {
  const values: Record<string, number> = {};
  for (const [key, v] of Object.entries(asObject(raw))) {
    const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
    if (Number.isFinite(n) && n >= 0) values[key] = Math.round(n);
  }
  return values;
}

/**
 * Survey features (from the meta API or its offline cache) → what to show.
 * The control arm shows no gamification, matching the server, which zeroes
 * control points and disables those features in the meta it returns.
 */
export function resolveFeatureDisplay(features: unknown, variant?: string | null): FeatureDisplay {
  const f = asObject(features);
  const control = variant === 'control';
  const mascot = asObject(f.mascot);
  const progress = asObject(f.progress);
  const points = asObject(f.points);
  const badges = asObject(f.badges);
  const voucher = asObject(f.voucher);
  const code = typeof voucher.code === 'string' ? voucher.code.trim() : '';
  return {
    mascot: {
      enabled: !control && mascot.enabled === true,
      position: POSITIONS.includes(mascot.position as MascotPosition) ? (mascot.position as MascotPosition) : 'bottom-left',
      name: typeof mascot.name === 'string' && mascot.name ? mascot.name : 'mochi',
    },
    progress: {
      enabled: progress.enabled === true,
      style: STYLES.includes(progress.style as ProgressStyle) ? (progress.style as ProgressStyle) : 'solid',
      color: typeof progress.color === 'string' && HEX.test(progress.color) ? progress.color : '#7A4FA8',
      label: LABELS.includes(progress.label as ProgressLabel) ? (progress.label as ProgressLabel) : 'percent',
    },
    points: { show: !control && points.enabled === true, values: pointValues(points.values) },
    badges: { enabled: !control && badges.enabled === true },
    voucherOffered: !control && voucher.enabled === true && (code !== '' || voucher.codeOnCompletion === true),
    voucher: !control && voucher.enabled === true && code
      ? { code, discount: voucher.discount === undefined || voucher.discount === null ? '' : String(voucher.discount).trim() }
      : null,
  };
}

/** Engine field name → server question_type, keyed as surveySchemaConverter names fields. */
export function questionTypesByField(questions: ReadonlyArray<{ id: number; code?: string; type: string }> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const q of questions ?? []) map[q.code || `q_${q.id}`] = String(q.type || '').toLowerCase();
  return map;
}

function isAnswered(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.length > 0;
  return String(value).trim() !== '';
}

/** Mirrors surveys/points.py calculate_question_points (default_enabled=True). */
export function estimateQuestionPoints(questionType: string, features: unknown, value?: unknown): number {
  const points = asObject(asObject(features).points);
  if ((points.enabled ?? true) === false) return 0;
  const custom = pointValues(points.values);
  let base = custom[questionType] ?? DEFAULT_POINTS[questionType] ?? 10;
  const text = typeof value === 'string' ? value.trim() : '';
  if ((questionType === 'short' || questionType === 'open') && text.length > 20) {
    base = custom.open ?? DEFAULT_POINTS.open ?? 20;
  }
  return base;
}

/** "+N pts" badge for one question, as the web page shows it (null when hidden). */
export function questionPointsBadge(questionType: string | undefined, features: unknown, display: FeatureDisplay): string | null {
  if (!display.points.show || !questionType) return null;
  return `+${estimateQuestionPoints(questionType, features)} pts`;
}

/**
 * Running estimate of what the server will award for these answers (before
 * quality flags, attempt rules and any variable bonus, which only the server knows).
 * Delegates to domain/rewards/estimate (the TS mirror of the server engine),
 * driven by the scope's cached policy document when one is known.
 */
export function estimateSurveyPoints(
  values: Record<string, unknown>,
  typesByField: Record<string, string>,
  features: unknown,
  variant?: string | null,
  document?: RewardPolicyDocument | null,
): number {
  const answers: EstimateAnswer[] = [];
  for (const [field, type] of Object.entries(typesByField)) {
    const value = values[field];
    if (!isAnswered(value)) continue;
    answers.push({ type, text: type === 'short' || type === 'open' ? String(value).trim() : '' });
  }
  return estimatePoints(
    { answers, features: asObject(features), variant: variant ?? '' },
    document ?? undefined,
  ).points;
}

/** Progress label text, as the web page writes it. */
export function progressLabelText(answered: number, total: number, label: ProgressLabel): string | null {
  if (label === 'none' || total <= 0) return null;
  if (label === 'count') return `${Math.min(answered, total)} / ${total} answered`;
  return `${Math.round((Math.min(answered, total) / total) * 100)}% answered`;
}

export const MASCOT_MESSAGES: Record<MascotMood, string> = {
  greeting: "Let's get started!",
  encourage: "You're halfway there — Don't give up now!",
  thanks: 'Thank you for your co-operation! Have a nice day! 🌟',
};

/** Which mascot message to show: greeting at the start, encouragement from 50%, thanks on completion. */
export function mascotMood(percent: number, submitted: boolean): MascotMood {
  if (submitted) return 'thanks';
  return percent >= 50 ? 'encourage' : 'greeting';
}

export interface CompletionPointsInput {
  display: FeatureDisplay;
  /** True when the server confirmed the submit; false when it is queued offline. */
  synced: boolean;
  serverPoints?: number | null;
  variableBonus?: number | null;
  bonusLabel?: string | null;
  estimatedPoints?: number;
}

/** Completion copy for points: the server's figure when synced, a pending note when queued. */
export function completionPoints(input: CompletionPointsInput): { earned: string | null; bonus: string | null; pending: string | null } {
  if (!input.display.points.show) return { earned: null, bonus: null, pending: null };
  if (!input.synced) {
    const est = input.estimatedPoints ?? 0;
    return {
      earned: null,
      bonus: null,
      pending: est > 0
        ? `About ${est} points — the server confirms the final number when your answers sync.`
        : 'Points will appear after the server confirms your answers.',
    };
  }
  const points = Math.max(0, Math.round(input.serverPoints ?? 0));
  const bonus = Math.max(0, Math.round(input.variableBonus ?? 0));
  return {
    earned: points > 0 ? `⭐ You earned ${points} points!` : null,
    bonus: bonus > 0 ? `${input.bonusLabel || 'Surprise bonus'}: +${bonus}` : null,
    pending: null,
  };
}

/** The voucher a submission receipt carries (server: receipt.voucher), or null. */
export function voucherFromReceipt(receipt: unknown): VoucherCode | null {
  const voucher = asObject(asObject(receipt).voucher);
  const code = typeof voucher.code === 'string' ? voucher.code.trim() : '';
  if (!code) return null;
  const discount = voucher.discount === undefined || voucher.discount === null ? '' : String(voucher.discount).trim();
  return { code, discount };
}

/**
 * Completion voucher: revealed only once the server accepts the submit (from
 * its receipt). A queued submit shows a pending note until it syncs.
 */
export function completionVoucher(input: {
  display: FeatureDisplay;
  synced: boolean;
  receiptVoucher?: VoucherCode | null;
}): { voucher: VoucherCode | null; pending: string | null } {
  const offered = input.display.voucherOffered;
  if (!offered) return { voucher: null, pending: null };
  if (!input.synced) return { voucher: null, pending: 'Your voucher code appears here once your answers sync.' };
  return { voucher: input.receiptVoucher ?? input.display.voucher, pending: null };
}
