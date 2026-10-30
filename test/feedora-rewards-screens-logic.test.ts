import { describe, expect, it } from 'vitest';
import { describeRedeemBlock, newClientRequestId, redeemBlock } from '../apps/feedora-showcase/src/domain/rewards/redeem';
import { applyProgramForm, readProgramForm } from '../apps/feedora-showcase/src/domain/rewards/programEditor';
import { DEFAULT_POLICY_DOCUMENT } from '../apps/feedora-showcase/src/domain/rewards/defaults';
import type { Redemption, RewardOffer, Wallet } from '../apps/feedora-showcase/src/domain/rewards/types';

const wallet = { scopeId: 'org-1', balance: 60, redemptionMode: 'organization_catalog' } as Wallet;
const offer = { id: 7, pointsCost: 50, isActive: true, available: 3, perPersonLimit: 1 } as RewardOffer;
const base = { wallet, offer, signedIn: true, online: true, myRedemptions: [] as Redemption[] };

describe('redeem rules on the device', () => {
  it('allows a redeem only when every check passes', () => {
    expect(redeemBlock(base)).toBeNull();
    expect(redeemBlock({ ...base, signedIn: false })).toBe('sign_in');
    expect(redeemBlock({ ...base, online: false })).toBe('offline');
    expect(redeemBlock({ ...base, wallet: { ...wallet, redemptionMode: 'disabled' } })).toBe('disabled');
    expect(redeemBlock({ ...base, offer: { ...offer, available: 0 } })).toBe('sold_out');
    expect(redeemBlock({ ...base, wallet: { ...wallet, balance: 49 } })).toBe('insufficient_points');
    expect(describeRedeemBlock('insufficient_points', offer, { ...wallet, balance: 49 })).toBe('You need 1 more to redeem this.');
  });

  it('counts only live redemptions against the per-person limit', () => {
    const r = (status: Redemption['status']) => ({ offerId: 7, status }) as Redemption;
    expect(redeemBlock({ ...base, myRedemptions: [r('cancelled'), r('rejected')] })).toBeNull();
    expect(redeemBlock({ ...base, myRedemptions: [r('fulfilled')] })).toBe('limit_reached');
  });

  it('makes distinct request ids', () => {
    expect(newClientRequestId()).not.toBe(newClientRequestId());
  });
});

describe('program editor', () => {
  it('round-trips the default document without changes', () => {
    const { document, errors } = applyProgramForm(DEFAULT_POLICY_DOCUMENT, readProgramForm(DEFAULT_POLICY_DOCUMENT));
    expect(errors).toEqual([]);
    expect(document).toEqual(DEFAULT_POLICY_DOCUMENT);
  });

  it('applies friendly edits and keeps everything else', () => {
    const form = readProgramForm(DEFAULT_POLICY_DOCUMENT);
    form.currencyName = 'Kudos';
    form.emoji = '💜';
    form.values.likert = '25';
    form.levels[0]!.title = 'Sprout';
    const { document, errors } = applyProgramForm(DEFAULT_POLICY_DOCUMENT, form);
    expect(errors).toEqual([]);
    expect(document.assets![0]).toMatchObject({ name: 'Kudos', emoji: '💜' });
    expect((document.rules![0]!.params!.values as Record<string, number>).likert).toBe(25);
    expect(document.levels![0]).toMatchObject({ title: 'Sprout', minPoints: 0, color: DEFAULT_POLICY_DOCUMENT.levels![0]!.color });
    expect(document.rules!.map((r) => r.kind)).toEqual(DEFAULT_POLICY_DOCUMENT.rules!.map((r) => r.kind));
    expect(DEFAULT_POLICY_DOCUMENT.assets![0]!.name).toBe('Voice points'); // not mutated
  });

  it('refuses unreadable colours and broken level curves', () => {
    const form = readProgramForm(DEFAULT_POLICY_DOCUMENT);
    form.color = '#FFFF00';
    form.levels[2]!.minPoints = '50';
    form.values.open = '5000';
    const { errors } = applyProgramForm(DEFAULT_POLICY_DOCUMENT, form);
    expect(errors.join(' ')).toMatch(/too light/);
    expect(errors.join(' ')).toMatch(/Level 3 must need more points/);
    expect(errors.join(' ')).toMatch(/open must be a whole number/);
  });
});
