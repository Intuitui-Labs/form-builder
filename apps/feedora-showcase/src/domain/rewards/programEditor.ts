/**
 * The admin "program" form <-> policy document. Only the friendly knobs are
 * exposed (currency look, points per question type, level titles/thresholds);
 * everything else in the document is carried through untouched. The server
 * validates again and versions the result.
 */
import { contrastRatio } from '../surveyTheme';
import { DEFAULT_POLICY_DOCUMENT } from './defaults';
import type { RewardPolicyDocument } from './types';

export const EDITABLE_TYPES = ['likert', 'rating', 'mcq', 'checkbox', 'dropdown', 'short', 'open', 'date', 'file'] as const;

export interface ProgramForm {
  currencyName: string;
  emoji: string;
  color: string;
  values: Record<string, string>;
  levels: Array<{ title: string; minPoints: string }>;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export function readProgramForm(document?: RewardPolicyDocument | null): ProgramForm {
  const doc = document ?? DEFAULT_POLICY_DOCUMENT;
  const asset = doc.assets?.find((a) => a.type === 'points');
  const perQuestion = doc.rules?.find((r) => r.kind === 'per_question_points');
  const values = (perQuestion?.params?.values ?? {}) as Record<string, number>;
  return {
    currencyName: asset?.name ?? 'Points',
    emoji: asset?.emoji ?? '⭐',
    color: asset?.color ?? '#7A4FA8',
    values: Object.fromEntries(EDITABLE_TYPES.map((t) => [t, String(values[t] ?? '')])),
    levels: (doc.levels ?? []).map((l) => ({ title: l.title, minPoints: String(l.minPoints) })),
  };
}

export function applyProgramForm(
  document: RewardPolicyDocument | null | undefined,
  form: ProgramForm,
): { document: RewardPolicyDocument; errors: string[] } {
  const doc = clone(document ?? DEFAULT_POLICY_DOCUMENT);
  const errors: string[] = [];

  const name = form.currencyName.trim();
  if (!name || name.length > 40) errors.push('Give the points a name (up to 40 characters).');
  if (!/^#[0-9a-fA-F]{6}$/.test(form.color)) errors.push('Pick a colour.');
  else if (contrastRatio(form.color, '#FFFFFF') < 3) errors.push('That colour is too light to read on white. Pick a darker one.');
  const emoji = form.emoji.trim() || '⭐';
  if ([...emoji].length > 4) errors.push('Use a single emoji for the points.');

  doc.assets = doc.assets?.length ? doc.assets : [{ code: 'points', type: 'points' }];
  const asset = doc.assets.find((a) => a.type === 'points') ?? doc.assets[0]!;
  Object.assign(asset, { name, emoji, color: form.color });

  const rule = doc.rules?.find((r) => r.kind === 'per_question_points');
  if (rule) {
    const values = { ...((rule.params?.values ?? {}) as Record<string, number>) };
    for (const t of EDITABLE_TYPES) {
      const raw = (form.values[t] ?? '').trim();
      if (raw === '') continue;
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 1000) errors.push(`Points for ${t} must be a whole number from 0 to 1000.`);
      else values[t] = n;
    }
    rule.params = { ...(rule.params ?? {}), values };
  }

  const levels = form.levels.map((l, i) => ({ level: i + 1, title: l.title.trim(), minPoints: Number(l.minPoints) }));
  if (!levels.length) errors.push('Keep at least one level.');
  levels.forEach((l, i) => {
    if (!l.title) errors.push(`Level ${i + 1} needs a title.`);
    if (!Number.isInteger(l.minPoints) || l.minPoints < 0) errors.push(`Level ${i + 1} needs a whole number of points.`);
    if (i === 0 && l.minPoints !== 0) errors.push('The first level must start at 0 points.');
    if (i > 0 && l.minPoints <= levels[i - 1]!.minPoints) errors.push(`Level ${i + 1} must need more points than level ${i}.`);
  });
  const oldLevels = doc.levels ?? [];
  doc.levels = levels.map((l, i) => ({ ...(oldLevels[i] ?? {}), ...l }));

  return { document: doc, errors };
}
