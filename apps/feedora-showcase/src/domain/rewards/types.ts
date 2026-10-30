/**
 * Rewards domain types: the app's view of the server ledger (research `rewards` app).
 * Every holding belongs to exactly one scope ('platform' or 'org-<id>'); they are never summed.
 */

export interface PolicyLevel { level: number; title: string; minPoints: number; color?: string }
export interface PolicyBadge {
  key: string;
  label: string;
  emoji?: string;
  rule?: string;
  criterion: { kind: string; value: number };
}
export interface PolicyAsset { code: string; type: string; name?: string; emoji?: string; color?: string }
export interface PolicyRule { kind: string; params?: Record<string, unknown> }

export interface RewardPolicyDocument {
  schemaVersion?: number;
  assets?: PolicyAsset[];
  rules?: PolicyRule[];
  levels?: PolicyLevel[];
  badges?: PolicyBadge[];
  grantCaps?: { maxPointsPerGrant?: number };
}

export type RedemptionMode = 'disabled' | 'organization_catalog' | 'external_fulfillment';

export interface RewardPolicySnapshot {
  scopeType: 'platform' | 'organization';
  organizationId: number | null;
  scopeId: string;
  programKey: string;
  version: string;
  versionNumber: number;
  incentiveMode: string;
  redemptionMode: RedemptionMode;
  document: RewardPolicyDocument;
}

export interface LevelInfo {
  level: number;
  title: string;
  points: number;
  progress: number;
  next_title: string | null;
  points_needed: number;
}

export interface EarnedBadge {
  id: string;
  label: string;
  icon: string;
  rule: string;
  earned: boolean;
  /** Stored awards (server ledger) carry when and where they were earned. */
  earnedAt?: string;
  awardId?: string;
  scopeId?: string;
}

export interface Wallet {
  scopeId: string;
  scopeType: 'platform' | 'organization';
  organizationId: number | null;
  name: string;
  programKey: string;
  /** Display name of the program (additive; absent on older servers). */
  programName?: string;
  policyVersion: string;
  redemptionMode: RedemptionMode;
  currency: { name: string; emoji: string; color: string };
  /** Standing: everything earned here. Spending never lowers it. */
  points: number;
  /** What can be spent here (standing minus redemptions). */
  balance: number;
  completedResponses: number;
  levelInfo: LevelInfo;
  levelColor: string;
  badges: EarnedBadge[];
}

export interface LedgerEntry {
  id: string;
  type: 'earn' | 'redeem' | 'expire' | 'reversal' | 'adjustment';
  asset: string;
  points: number;
  scopeType: 'platform' | 'organization';
  organizationId: number | null;
  scopeId: string;
  programKey: string;
  sourceType: string;
  reasonCode: string;
  note: string;
  variableBonus: number;
  policyVersion: string;
  reversesId: string | null;
  surveyId: string | null;
  responseId: number | null;
  occurredAt: string;
  recordedAt: string | null;
}

export interface RewardOffer {
  id: number;
  scopeId: string;
  scopeType: 'platform' | 'organization';
  organizationId: number | null;
  programKey: string;
  title: string;
  description: string;
  emoji: string;
  rewardKind: 'voucher' | 'prize' | 'perk';
  /** 'shared_code' is used by thank-you vouchers: the same code for everyone. */
  fulfillmentMode: 'code' | 'manual' | 'shared_code';
  pointsCost: number;
  perPersonLimit: number | null;
  termsVersion: string;
  termsText: string;
  isActive: boolean;
  available?: number | null;
  /** 'survey_completion' offers are the per-survey thank-you vouchers; never in the catalogue. */
  purpose?: 'catalog' | 'survey_completion';
  surveyId?: string | null;
  discount?: string;
}

/** A reward program in one scope (the default first). */
export interface RewardProgram { programKey: string; name: string; version: string; versionNumber: number; isDefault: boolean }

export type RedemptionStatus = 'requested' | 'approved' | 'fulfilled' | 'rejected' | 'cancelled';

export interface Redemption {
  id: string;
  offerId: number;
  offerTitle: string;
  emoji: string;
  scopeId: string;
  pointsCost: number;
  status: RedemptionStatus;
  granted: boolean;
  clientRequestId: string;
  note: string;
  code: string | null;
  createdAt: string;
  fulfilledAt: string | null;
  purpose?: 'catalog' | 'survey_completion';
  discount?: string;
  person?: { userId: string; displayName: string } | null;
}

export interface PendingEntry {
  submissionId: string;
  scopeId: string;
  surveyTitle: string;
  estimatedPoints: number;
  queuedAt: string;
  needsAction: boolean;
}
