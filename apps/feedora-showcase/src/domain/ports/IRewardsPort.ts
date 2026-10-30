/**
 * Rewards port (REWARDS_ARCHITECTURE.md §5.2). Always per scope, never summed.
 * Implemented by adapters/DjangoRewardsAdapter (server ledger) and wrapped by
 * adapters/CachedRewardsAdapter for offline reads.
 */
import type {
  LedgerEntry, Redemption, RedemptionMode, RewardOffer, RewardPolicyDocument, RewardPolicySnapshot, RewardProgram, Wallet,
} from '../rewards/types';

export class RewardsApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
    this.name = 'RewardsApiError';
  }
}

export interface WalletsResult { wallets: Wallet[]; canRedeem: boolean; stale?: boolean; cachedAt?: string }
export interface HistoryResult { entries: LedgerEntry[]; nextBefore: string | null; stale?: boolean }
export interface OffersResult { offers: RewardOffer[]; redemptionMode: RedemptionMode; stale?: boolean }
export interface RedeemResult { redemption: Redemption; replayed: boolean; balance: number }

export interface IRewardsPort {
  getMyWallets(): Promise<WalletsResult>;
  getHistory(scopeId?: string, before?: string | null): Promise<HistoryResult>;
  getPolicySnapshot(scopeId: string): Promise<RewardPolicySnapshot>;
  listOffers(scopeId: string): Promise<OffersResult>;
  requestRedemption(offerId: number, clientRequestId: string): Promise<RedeemResult>;
  listMyRedemptions(): Promise<Redemption[]>;
  cancelRedemption(redemptionId: string): Promise<Redemption>;
  exportStatement(): Promise<{ jws: string; kid: string }>;
  /** Programs a survey in this scope can earn into (default first). */
  listPrograms(scopeId: string): Promise<RewardProgram[]>;
  /** Open Badges 3.0 credential for one stored badge award (server may have it switched off). */
  exportBadgeCredential(awardId: string): Promise<BadgeCredential>;
  listConsents(): Promise<SharingConsent[]>;
  setConsent(purpose: SharingPurpose, scopeId: string, granted: boolean): Promise<SharingConsent[]>;
}

export interface BadgeCredential { credential: Record<string, unknown>; jwt: string | null; signed: boolean }
export type SharingPurpose = 'webhooks' | 'open_badges';
export interface SharingConsent { purpose: SharingPurpose; scopeId: string | null; granted: boolean; grantedAt: string; revokedAt: string | null }

export interface OfferDraft {
  title: string;
  description?: string;
  emoji?: string;
  rewardKind: 'voucher' | 'prize' | 'perk';
  fulfillmentMode: 'code' | 'manual';
  pointsCost: number;
  stock?: number | null;
  perPersonLimit?: number | null;
  termsText?: string;
  isActive?: boolean;
  codes?: string[];
  /** Program within the scope; the scope's default when omitted. */
  programKey?: string;
}

export interface ProgramPerson { userId: string; displayName: string; isMember: boolean; points: number }
export interface PolicyVersionRow { version: string; versionNumber: number; isActive: boolean; redemptionMode: RedemptionMode; effectiveFrom: string }

/**
 * Which program an admin is managing: an organisation id, or the platform-wide
 * program (Feedora staff only; the server refuses everyone else).
 */
export type AdminScope = number | 'platform';

/** Organisation owners and admins (and staff, for the platform): program, offers, grants, queue. */
export interface ManagedProgram { id: AdminScope; scopeId: string; name: string; role: string; personal: boolean }

export interface IRewardsAdminPort {
  /** Organisations where the signed-in person is an owner or admin; staff also get the platform first. */
  listManagedPrograms(): Promise<ManagedProgram[]>;
  getProgram(orgId: AdminScope, programKey?: string): Promise<{ rewardPolicy: RewardPolicySnapshot; versions: PolicyVersionRow[] }>;
  publishProgram(orgId: AdminScope, document: RewardPolicyDocument, redemptionMode: RedemptionMode, programKey?: string): Promise<{ rewardPolicy: RewardPolicySnapshot; versions: PolicyVersionRow[] }>;
  listOrgOffers(orgId: AdminScope): Promise<RewardOffer[]>;
  createOffer(orgId: AdminScope, draft: OfferDraft): Promise<RewardOffer>;
  updateOffer(orgId: AdminScope, offerId: number, changes: Partial<OfferDraft>): Promise<RewardOffer>;
  addCodes(orgId: AdminScope, offerId: number, codes: string[]): Promise<{ added: number; offer: RewardOffer }>;
  listPeople(orgId: AdminScope): Promise<ProgramPerson[]>;
  grantPoints(orgId: AdminScope, input: { userId: string; points: number; note: string; clientRequestId: string; programKey?: string }): Promise<LedgerEntry>;
  grantOffer(orgId: AdminScope, input: { userId: string; offerId: number; note: string; clientRequestId: string }): Promise<Redemption>;
  listRedemptions(orgId: AdminScope, status?: string): Promise<Redemption[]>;
  actOnRedemption(orgId: AdminScope, redemptionId: string, action: 'approve' | 'fulfill' | 'reject', note?: string): Promise<Redemption>;
  listEntries(orgId: AdminScope): Promise<LedgerEntry[]>;
  reverseEntry(orgId: AdminScope, entryId: string, note: string): Promise<LedgerEntry>;
  listScopePrograms(orgId: AdminScope): Promise<RewardProgram[]>;
}
