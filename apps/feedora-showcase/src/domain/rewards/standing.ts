/** Levels and badges from policy data (generalises domain/levels.ts; mirrors rewards/projections.py). */
import { DEFAULT_POLICY_DOCUMENT } from './defaults';
import type { EarnedBadge, LevelInfo, PolicyLevel, RewardPolicyDocument } from './types';

function curve(document?: RewardPolicyDocument | null): PolicyLevel[] {
  const levels = document?.levels?.length ? document.levels : DEFAULT_POLICY_DOCUMENT.levels!;
  return [...levels].sort((a, b) => a.minPoints - b.minPoints);
}

export function levelInfo(points: number, document?: RewardPolicyDocument | null): LevelInfo {
  const levels = curve(document);
  const p = Math.max(0, Math.trunc(points || 0));
  for (let i = 0; i < levels.length; i += 1) {
    const lvl = levels[i]!;
    const next = levels[i + 1];
    if (!next || p <= next.minPoints - 1) {
      if (!next) return { level: lvl.level ?? i + 1, title: lvl.title, points: p, progress: 100, next_title: null, points_needed: 0 };
      const progress = Math.trunc(((p - lvl.minPoints) / (next.minPoints - lvl.minPoints)) * 100);
      return {
        level: lvl.level ?? i + 1,
        title: lvl.title,
        points: p,
        progress: Math.max(0, Math.min(100, progress)),
        next_title: next.title,
        points_needed: next.minPoints - p,
      };
    }
  }
  const first = levels[0]!;
  return { level: first.level ?? 1, title: first.title, points: p, progress: 0, next_title: levels[1]?.title ?? null, points_needed: 0 };
}

export function levelColor(level: number, document?: RewardPolicyDocument | null): string {
  return curve(document).find((l) => l.level === level)?.color ?? '#64748B';
}

const CRITERIA: Record<string, (stats: { responses: number; points: number }, value: number) => boolean> = {
  responses_at_least: (s, v) => s.responses >= v,
  points_at_least: (s, v) => s.points >= v,
};

export function badgesFor(stats: { responses: number; points: number }, document?: RewardPolicyDocument | null): EarnedBadge[] {
  const badges = document?.badges ?? DEFAULT_POLICY_DOCUMENT.badges ?? [];
  return badges
    .filter((b) => CRITERIA[b.criterion?.kind]?.(stats, Number(b.criterion?.value ?? 0)))
    .map((b) => ({ id: b.key, label: b.label ?? b.key, icon: b.emoji ?? '🏅', rule: b.rule ?? '', earned: true }));
}
