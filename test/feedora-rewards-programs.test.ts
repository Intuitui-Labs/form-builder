import { describe, expect, it, vi } from 'vitest';
import { DjangoRewardsAdapter } from '../apps/feedora-showcase/src/adapters/DjangoRewardsAdapter';
import {
  adminScopeOptions, defaultAdminScope, describeAdminOffer, newProgramKey, parseAdminScope, scopeIdsOf,
  walletForOffer, walletsInScope, withRewardProgram,
} from '../apps/feedora-showcase/src/domain/rewards/programs';
import { describeEntry, entryAmount, entryKind, readableColor } from '../apps/feedora-showcase/src/domain/rewards/renderAsset';
import { voucherDiscountText } from '../apps/feedora-showcase/src/domain/receiptVouchers';
import { contrastRatio } from '../apps/feedora-showcase/src/domain/surveyTheme';
import type { LedgerEntry, RewardOffer, Wallet } from '../apps/feedora-showcase/src/domain/rewards/types';
import type { ManagedProgram } from '../apps/feedora-showcase/src/domain/ports/IRewardsPort';

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const w = (scopeId: string, programKey: string, balance: number) => ({ scopeId, programKey, balance, programName: programKey } as unknown as Wallet);
const offer = (o: Partial<RewardOffer>) => ({ id: 1, scopeId: 'org-1', programKey: 'recognition', pointsCost: 50, fulfillmentMode: 'code', ...o } as RewardOffer);
const entry = (e: Partial<LedgerEntry>) => ({
  id: 'e', type: 'earn', asset: 'points', points: 10, scopeId: 'org-1', sourceType: 'survey_response', reasonCode: 'survey.completed',
  note: '', variableBonus: 0, ...e,
} as LedgerEntry);
const currency = { name: 'Points', emoji: '⭐', color: '#7A4FA8' };

describe('programs and scopes', () => {
  const managed: ManagedProgram[] = [
    { id: 'platform', scopeId: 'platform', name: 'Feedora platform', role: 'staff', personal: false },
    { id: 4, scopeId: 'org-4', name: 'Me', role: 'owner', personal: true },
    { id: 7, scopeId: 'org-7', name: 'Lab', role: 'admin', personal: false },
  ];

  it('prefers a real organisation, labels the platform for staff, and round-trips chip values', () => {
    expect(defaultAdminScope(managed)).toBe(7);
    expect(defaultAdminScope(managed.slice(0, 1))).toBe('platform');
    expect(defaultAdminScope([])).toBeNull();
    expect(adminScopeOptions(managed).map((o) => o.label)).toEqual(['Feedora platform (staff)', 'Me (personal)', 'Lab']);
    expect(parseAdminScope('platform')).toBe('platform');
    expect(parseAdminScope('7')).toBe(7);
  });

  it('makes unique program keys from names', () => {
    expect(newProgramKey('Canteen Stars!', [])).toBe('canteen-stars');
    expect(newProgramKey('Canteen stars', ['canteen-stars', 'canteen-stars-2'])).toBe('canteen-stars-3');
    expect(newProgramKey('🌟', [])).toBe('program');
  });

  it('matches offers to the wallet of their own program and scope', () => {
    const wallets = [w('platform', 'recognition', 5), w('org-1', 'recognition', 10), w('org-1', 'canteen', 300)];
    expect(walletsInScope(wallets, 'org-1').map((x) => x.programKey)).toEqual(['recognition', 'canteen']);
    expect(scopeIdsOf(wallets, ['org-9', 'platform'])).toEqual(['platform', 'org-1', 'org-9']);
    expect(walletForOffer(wallets, offer({ programKey: 'canteen' }))!.balance).toBe(300);
    expect(walletForOffer(wallets, offer({ scopeId: 'platform' }))!.balance).toBe(5);
    expect(walletForOffer(wallets, offer({ programKey: 'gone' }))).toBeUndefined();
  });

  it('labels thank-you vouchers and the program in the admin list', () => {
    const programs = [
      { programKey: 'recognition', name: 'Recognition', version: 'a', versionNumber: 1, isDefault: true },
      { programKey: 'canteen', name: 'Canteen', version: 'b', versionNumber: 1, isDefault: false },
    ];
    expect(describeAdminOffer(offer({ purpose: 'survey_completion', fulfillmentMode: 'shared_code' }), [])).toBe('Thank-you voucher for one survey · same code for everyone');
    expect(describeAdminOffer(offer({ programKey: 'canteen', available: 3 }), programs)).toBe('50 points · code · 3 left · Canteen');
  });

  it('always sends a known program choice with the survey features', () => {
    expect(withRewardProgram({ points: {} }, 'recognition')).toEqual({ points: {}, rewardProgram: 'recognition' });
    expect(withRewardProgram({ points: {} }, null)).toEqual({ points: {} });
  });
});

describe('history rows for badges and vouchers', () => {
  it('names badges and vouchers instead of showing them as points', () => {
    const badge = entry({ asset: 'badge:gold', points: 1, sourceType: 'badge_award', reasonCode: 'badge.earned' });
    expect(entryKind(badge)).toBe('badge');
    expect(describeEntry(badge).title).toBe('🏅 Badge earned: Gold');
    expect(entryAmount(badge, currency)).toBe('🏅');
    expect(describeEntry({ ...badge, type: 'reversal', points: -1 }).title).toBe('🏅 Badge removed: Gold');
    const voucher = entry({ asset: 'voucher:9', points: 1, sourceType: 'organization_grant', reasonCode: 'survey.completion_voucher' });
    expect(describeEntry(voucher).title).toBe('🎟️ Thank-you voucher');
    expect(entryAmount(entry({ points: -20 }), currency)).toBe('−20 ⭐');
    expect(describeEntry(entry({ scopeId: 'platform', reasonCode: 'organization.grant', sourceType: 'organization_grant' })).title).toBe('Granted by Feedora');
  });

  it('keeps server colours readable and voucher discounts natural', () => {
    expect(contrastRatio(readableColor('#FFE680'), '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(readableColor('#1F4D8F')).toBe('#1F4D8F');
    expect(voucherDiscountText('10')).toBe('10% off');
    expect(voucherDiscountText('A free coffee')).toBe('A free coffee');
    expect(voucherDiscountText('')).toBe('Thank-you voucher');
  });
});

describe('DjangoRewardsAdapter: platform scope, programs, badges, consent', () => {
  function adapter(reply: (url: string, init?: RequestInit) => unknown) {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, init]);
      if (url.endsWith('/api/v1/auth/me/')) return jsonResponse({ ok: true, csrfToken: 'tok' });
      return jsonResponse(reply(url, init));
    });
    return { calls, port: new DjangoRewardsAdapter('http://srv', () => null, fetchImpl as unknown as typeof fetch) };
  }

  it('puts the staff platform program first and uses platform routes for it', async () => {
    const { calls, port } = adapter((url) => (url.includes('/managed/')
      ? { ok: true, organizations: [{ id: 3, scopeId: 'org-3', name: 'Lab', role: 'owner', personal: false }], platform: { scopeId: 'platform', name: 'Feedora platform', role: 'staff' } }
      : { ok: true, offers: [], programs: [{ programKey: 'recognition' }], entry: { id: 'x' } }));
    const managed = await port.listManagedPrograms();
    expect(managed.map((m) => m.id)).toEqual(['platform', 3]);
    await port.listOrgOffers('platform');
    await port.listScopePrograms(3);
    await port.grantPoints('platform', { userId: 'user-1', points: 5, note: 'n', clientRequestId: 'c', programKey: 'recognition' });
    await port.getProgram(3, 'canteen');
    const urls = calls.map(([u]) => u.replace('http://srv', ''));
    expect(urls).toContain('/api/v1/platform/rewards/offers/');
    expect(urls).toContain('/api/v1/entities/3/rewards/programs/');
    expect(urls).toContain('/api/v1/platform/rewards/grants/');
    expect(urls).toContain('/api/v1/entities/3/rewards/policies/canteen/');
    const grant = calls.find(([u]) => u.endsWith('/platform/rewards/grants/'))!;
    expect(JSON.parse(String(grant[1]!.body)).programKey).toBe('recognition');
  });

  it('has no platform entry for non-staff (older servers too)', async () => {
    const { port } = adapter(() => ({ ok: true, organizations: [] }));
    expect(await port.listManagedPrograms()).toEqual([]);
  });

  it('exports a badge credential and sets consent with CSRF', async () => {
    const { calls, port } = adapter((url) => (url.includes('/credential/')
      ? { ok: true, credential: { id: 'urn:uuid:a' }, jwt: null, signed: false }
      : { ok: true, consents: [{ purpose: 'webhooks', scopeId: 'org-1', granted: true }] }));
    const cred = await port.exportBadgeCredential('a-1');
    expect(cred).toEqual({ credential: { id: 'urn:uuid:a' }, jwt: null, signed: false });
    const consents = await port.setConsent('webhooks', 'org-1', true);
    expect(consents[0]!.granted).toBe(true);
    const consentCall = calls.find(([u]) => u.endsWith('/rewards/me/consents/'))!;
    expect(consentCall[1]!.method).toBe('POST');
    expect((consentCall[1]!.headers as Record<string, string>)['X-CSRFToken']).toBe('tok');
    expect(JSON.parse(String(consentCall[1]!.body))).toEqual({ purpose: 'webhooks', scopeId: 'org-1', granted: true });
    expect(calls.some(([u, i]) => u.endsWith('/rewards/me/badges/a-1/credential/') && i?.method === 'POST')).toBe(true);
  });
});
