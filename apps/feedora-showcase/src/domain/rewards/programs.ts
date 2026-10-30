/**
 * Programs, admin scopes and wallets: small pure helpers shared by the Rewards
 * tab, the admin screen and the survey feature editor.
 */
import type { AdminScope, ManagedProgram } from '../ports/IRewardsPort';
import type { RewardOffer, RewardProgram, Wallet } from './types';

export const DEFAULT_PROGRAM_KEY = 'recognition';

/** Chip value <-> admin scope ('platform' or an organisation id). */
export const adminScopeValue = (scope: AdminScope): string => String(scope);
export const parseAdminScope = (value: string): AdminScope => (value === 'platform' ? 'platform' : Number(value));

export function adminScopeOptions(programs: ManagedProgram[]): Array<{ value: string; label: string }> {
  return programs.map((p) => ({
    value: adminScopeValue(p.id),
    label: p.id === 'platform' ? `${p.name} (staff)` : p.personal ? `${p.name} (personal)` : p.name,
  }));
}

/** Organisations first (the usual case); the platform program only when nothing else is managed. */
export function defaultAdminScope(programs: ManagedProgram[]): AdminScope | null {
  return programs.find((p) => p.id !== 'platform' && !p.personal)?.id
    ?? programs.find((p) => p.id !== 'platform')?.id
    ?? programs[0]?.id
    ?? null;
}

/** A URL-safe key for a new program name, unique within the scope. */
export function newProgramKey(name: string, existing: Iterable<string>): string {
  const base = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'program';
  const taken = new Set(existing);
  let key = base;
  for (let n = 2; taken.has(key); n += 1) key = `${base}-${n}`;
  return key;
}

export function programOptions(programs: RewardProgram[]): Array<{ value: string; label: string }> {
  return programs.map((p) => ({ value: p.programKey, label: p.isDefault ? `${p.name} (default)` : p.name }));
}

/** The wallets of one scope, default program first (the server already orders them so). */
export function walletsInScope(wallets: Wallet[], scopeId: string | null): Wallet[] {
  return wallets.filter((w) => w.scopeId === scopeId);
}

/** Unique scope ids in display order. */
export function scopeIdsOf(wallets: Wallet[], extra: string[] = []): string[] {
  const ids: string[] = [];
  for (const id of [...wallets.map((w) => w.scopeId), ...extra]) if (id && !ids.includes(id)) ids.push(id);
  return ids;
}

/** The wallet an offer spends from: same scope and program. */
export function walletForOffer(wallets: Wallet[], offer: RewardOffer): Wallet | undefined {
  const program = offer.programKey || DEFAULT_PROGRAM_KEY;
  return wallets.find((w) => w.scopeId === offer.scopeId && (w.programKey || DEFAULT_PROGRAM_KEY) === program);
}

export const isCompletionOffer = (offer: RewardOffer) => offer.purpose === 'survey_completion';

/** One line under an offer in the admin list. */
export function describeAdminOffer(offer: RewardOffer, programs: RewardProgram[]): string {
  const bits: string[] = [];
  if (isCompletionOffer(offer)) {
    bits.push('Thank-you voucher for one survey');
    bits.push(offer.fulfillmentMode === 'shared_code' ? 'same code for everyone' : 'one code per person');
  } else {
    bits.push(`${offer.pointsCost} points`);
    bits.push(offer.fulfillmentMode === 'code' ? 'code' : 'handed over by you');
  }
  if (offer.available != null) bits.push(`${offer.available} left`);
  if (programs.length > 1) {
    const name = programs.find((p) => p.programKey === (offer.programKey || DEFAULT_PROGRAM_KEY))?.name;
    if (name) bits.push(name);
  }
  return bits.join(' · ');
}

/**
 * The features object to save with the chosen program. The server keeps the old
 * choice when the key is missing, so the choice is always sent once one is known.
 */
export function withRewardProgram(features: Record<string, unknown>, program: string | null | undefined): Record<string, unknown> {
  return program ? { ...features, rewardProgram: program } : features;
}
