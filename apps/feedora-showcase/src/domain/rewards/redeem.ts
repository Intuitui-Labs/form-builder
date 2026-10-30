/**
 * Pure rules the redeem screen uses before it asks the server (which decides).
 * Kept here so they are tested and the screen stays thin.
 */
import type { Redemption, RewardOffer, Wallet } from './types';

export type RedeemBlock =
  | 'sign_in'
  | 'offline'
  | 'disabled'
  | 'inactive'
  | 'sold_out'
  | 'limit_reached'
  | 'insufficient_points';

export function redeemBlock(input: {
  wallet: Wallet | undefined;
  offer: RewardOffer;
  signedIn: boolean;
  online: boolean;
  myRedemptions: Redemption[];
}): RedeemBlock | null {
  const { wallet, offer, signedIn, online, myRedemptions } = input;
  if (!signedIn) return 'sign_in';
  if (!online) return 'offline';
  if (!wallet || wallet.redemptionMode !== 'organization_catalog') return 'disabled';
  if (!offer.isActive) return 'inactive';
  if (offer.available === 0) return 'sold_out';
  if (offer.perPersonLimit != null) {
    const used = myRedemptions.filter(
      (r) => r.offerId === offer.id && r.status !== 'rejected' && r.status !== 'cancelled',
    ).length;
    if (used >= offer.perPersonLimit) return 'limit_reached';
  }
  if (wallet.balance < offer.pointsCost) return 'insufficient_points';
  return null;
}

export function describeRedeemBlock(block: RedeemBlock, offer: RewardOffer, wallet?: Wallet): string {
  switch (block) {
    case 'sign_in':
      return 'Sign in to redeem. Your guest points carry over when you create an account.';
    case 'offline':
      return 'You are offline. Redeeming needs a connection so the organisation can confirm it.';
    case 'disabled':
      return 'This organisation has not opened its reward catalogue yet.';
    case 'inactive':
      return 'This reward is paused.';
    case 'sold_out':
      return 'This reward is sold out.';
    case 'limit_reached':
      return 'You have already redeemed this reward.';
    case 'insufficient_points':
      return `You need ${offer.pointsCost - (wallet?.balance ?? 0)} more to redeem this.`;
  }
}

export const REDEMPTION_STATUS_LABEL: Record<Redemption['status'], string> = {
  requested: 'Waiting for the organisation',
  approved: 'Approved, on its way',
  fulfilled: 'Ready',
  rejected: 'Declined (points refunded)',
  cancelled: 'Cancelled (points refunded)',
};

export function newClientRequestId(): string {
  const rand = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  return `req-${Date.now().toString(36)}-${rand()}${rand()}`;
}
