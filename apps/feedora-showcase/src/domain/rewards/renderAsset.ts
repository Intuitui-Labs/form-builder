/** How an asset or ledger entry reads on screen. Emoji-first: free, offline, no licensing. */
import { guardContrast } from '../surveyTheme';
import type { LedgerEntry, RewardPolicyDocument } from './types';

export interface CurrencyLook { name: string; emoji: string; color: string }

export function currencyFor(document?: RewardPolicyDocument | null, background = '#FFFFFF'): CurrencyLook {
  const asset = document?.assets?.find((a) => a.type === 'points');
  const color = guardContrast(asset?.color ?? '#7A4FA8', background, 4.5);
  return { name: asset?.name || 'Points', emoji: asset?.emoji || '⭐', color };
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
};

/** One line for the history list. */
export function describeEntry(entry: LedgerEntry): { title: string; detail: string | null } {
  const base = REASONS[entry.reasonCode] ?? (entry.type === 'redeem' ? 'Redeemed' : entry.type === 'reversal' ? 'Correction' : 'Points');
  const isItem = entry.asset !== 'points';
  const title = isItem ? `🎁 ${base}` : base;
  const bits: string[] = [];
  if (entry.variableBonus > 0) bits.push(`includes a +${entry.variableBonus} surprise bonus`);
  if (entry.note) bits.push(entry.note);
  return { title, detail: bits.length ? bits.join(' · ') : null };
}
