/** How an asset or ledger entry reads on screen. Emoji-first: free, offline, no licensing. */
import { guardContrast } from '../surveyTheme';
import type { LedgerEntry, RewardPolicyDocument } from './types';

export interface CurrencyLook { name: string; emoji: string; color: string }

export function currencyFor(document?: RewardPolicyDocument | null, background = '#FFFFFF'): CurrencyLook {
  const asset = document?.assets?.find((a) => a.type === 'points');
  const color = guardContrast(asset?.color ?? '#7A4FA8', background, 4.5);
  return { name: asset?.name || 'Points', emoji: asset?.emoji || '⭐', color };
}

/** A server-supplied colour made readable on the given background (WCAG AA for text). */
export function readableColor(color: string | undefined, background = '#FFFFFF'): string {
  return guardContrast(color || '#7A4FA8', background, 4.5);
}

export function formatPoints(points: number, currency: CurrencyLook): string {
  const sign = points > 0 ? '+' : points < 0 ? '−' : '';
  return `${sign}${Math.abs(points)} ${currency.emoji}`;
}

const REASONS: Record<string, string> = {
  'survey.completed': 'Survey completed',
  'legacy.backfill': 'Earlier survey',
  'organization.grant': 'Granted by the organisation',
  'organization.grant_offer': 'Reward granted',
  'redemption.requested': 'Redeemed',
  'redemption.rejected': 'Refund: redemption declined',
  'redemption.cancelled': 'Refund: redemption cancelled',
  'correction.reversal': 'Correction',
  'reconcile.correction': 'Correction',
  'survey.completion_voucher': 'Thank-you voucher',
};

const titleCase = (key: string) => key.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/** What kind of thing an entry moves: points, a badge, a voucher, or another item. */
export function entryKind(entry: Pick<LedgerEntry, 'asset' | 'sourceType'>): 'points' | 'badge' | 'voucher' | 'item' {
  if (entry.asset === 'points') return 'points';
  if (entry.asset.startsWith('badge:') || entry.sourceType === 'badge_award') return 'badge';
  if (entry.asset.startsWith('voucher:')) return 'voucher';
  return 'item';
}

/** The right-hand amount in a history row: points with the currency, or an icon for items. */
export function entryAmount(entry: LedgerEntry, currency: CurrencyLook): string {
  const kind = entryKind(entry);
  if (kind === 'points') return formatPoints(entry.points, currency);
  const icon = kind === 'badge' ? '🏅' : kind === 'voucher' ? '🎟️' : '🎁';
  return entry.points < 0 ? `− ${icon}` : icon;
}

/** One line for the history list. */
export function describeEntry(entry: LedgerEntry): { title: string; detail: string | null } {
  const kind = entryKind(entry);
  let title: string;
  if (kind === 'badge') {
    const label = titleCase(entry.asset.split(':')[1] ?? 'badge');
    title = entry.type === 'reversal' ? `🏅 Badge removed: ${label}` : `🏅 Badge earned: ${label}`;
  } else {
    const granted = entry.reasonCode === 'organization.grant' && entry.scopeId === 'platform' ? 'Granted by Feedora' : null;
    const base = granted ?? REASONS[entry.reasonCode] ?? (entry.type === 'redeem' ? 'Redeemed' : entry.type === 'reversal' ? 'Correction' : 'Points');
    title = kind === 'voucher' ? `🎟️ ${base}` : kind === 'item' ? `🎁 ${base}` : base;
  }
  const bits: string[] = [];
  if (entry.variableBonus > 0) bits.push(`includes a +${entry.variableBonus} surprise bonus`);
  if (entry.note) bits.push(entry.note);
  return { title, detail: bits.length ? bits.join(' · ') : null };
}
