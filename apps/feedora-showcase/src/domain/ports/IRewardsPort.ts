/**
 * Rewards port (REWARDS_ARCHITECTURE.md §5.2). Always per scope, never summed.
 * Implemented by adapters/DjangoRewardsAdapter (server ledger) and wrapped by
 * adapters/CachedRewardsAdapter for offline reads.
 */
import type {
  LedgerEntry, Redemption, RedemptionMode, RewardOffer, RewardPolicyDocument, RewardPolicySnapshot, Wallet,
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
}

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
}

export interface ProgramPerson { userId: string; displayName: string; isMember: boolean; points: number }
export interface PolicyVersionRow { version: string; versionNumber: number; isActive: boolean; redemptionMode: RedemptionMode; effectiveFrom: string }

/** Organisation owners and admins: program, offers, grants, redemption queue. */
export interface ManagedProgram { id: number; scopeId: string; name: string; role: string; personal: boolean }

export interface IRewardsAdminPort {
  /** Organisations where the signed-in person is an active owner or admin. */
  listManagedPrograms(): Promise<ManagedProgram[]>;
  getProgram(orgId: number): Promise<{ rewardPolicy: RewardPolicySnapshot; versions: PolicyVersionRow[] }>;
  publishProgram(orgId: number, document: RewardPolicyDocument, redemptionMode: RedemptionMode): Promise<{ rewardPolicy: RewardPolicySnapshot; versions: PolicyVersionRow[] }>;
  listOrgOffers(orgId: number): Promise<RewardOffer[]>;
  createOffer(orgId: number, draft: OfferDraft): Promise<RewardOffer>;
  updateOffer(orgId: number, offerId: number, changes: Partial<OfferDraft>): Promise<RewardOffer>;
  addCodes(orgId: number, offerId: number, codes: string[]): Promise<{ added: number; offer: RewardOffer }>;
  listPeople(orgId: number): Promise<ProgramPerson[]>;
  grantPoints(orgId: number, input: { userId: string; points: number; note: string; clientRequestId: string }): Promise<LedgerEntry>;
  grantOffer(orgId: number, input: { userId: string; offerId: number; note: string; clientRequestId: string }): Promise<Redemption>;
  listRedemptions(orgId: number, status?: string): Promise<Redemption[]>;
  actOnRedemption(orgId: number, redemptionId: string, action: 'approve' | 'fulfill' | 'reject', note?: string): Promise<Redemption>;
  listEntries(orgId: number): Promise<LedgerEntry[]>;
  reverseEntry(orgId: number, entryId: string, note: string): Promise<LedgerEntry>;
}
