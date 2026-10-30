/**
 * Vouchers from receipts that synced in the background (offline outbox flush),
 * keyed by submission id, so the completion screen can show the code once the
 * queued submit is accepted. In memory only: the code is shown once, as on the web.
 */
import type { VoucherCode } from './surveyFeatureDisplay';

const vouchers = new Map<string, VoucherCode>();

export function rememberReceiptVoucher(submissionId: string, voucher: VoucherCode | null): void {
  if (submissionId && voucher) vouchers.set(submissionId, voucher);
}

/** Returns the voucher once and forgets it. */
export function takeReceiptVoucher(submissionId: string): VoucherCode | null {
  const voucher = vouchers.get(submissionId) ?? null;
  vouchers.delete(submissionId);
  return voucher;
}
