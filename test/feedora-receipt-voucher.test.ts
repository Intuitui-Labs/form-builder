import { describe, expect, it } from 'vitest';
import { completionVoucher, resolveFeatureDisplay, voucherFromReceipt } from '../apps/feedora-showcase/src/domain/surveyFeatureDisplay';
import { rememberReceiptVoucher, takeReceiptVoucher } from '../apps/feedora-showcase/src/domain/receiptVouchers';

// What current servers send in survey details: no code, just the hint.
const publicFeatures = { voucher: { enabled: true, discount: '10', codeOnCompletion: true } };
const receipt = { ok: true, responseId: 7, pointsEarned: 30, voucher: { code: 'THANKS10', discount: '10' } };

describe('completion voucher comes from the submit receipt', () => {
  it('knows a voucher is offered without having the code', () => {
    const d = resolveFeatureDisplay(publicFeatures);
    expect(d.voucherOffered).toBe(true);
    expect(d.voucher).toBeNull();
  });

  it('shows the receipt code once the submit is accepted', () => {
    const display = resolveFeatureDisplay(publicFeatures);
    expect(completionVoucher({ display, synced: true, receiptVoucher: voucherFromReceipt(receipt) }))
      .toEqual({ voucher: { code: 'THANKS10', discount: '10' }, pending: null });
  });

  it('shows a pending note, not a code, while the submit is queued offline', () => {
    const display = resolveFeatureDisplay(publicFeatures);
    const state = completionVoucher({ display, synced: false, receiptVoucher: null });
    expect(state.voucher).toBeNull();
    expect(state.pending).toMatch(/once your answers sync/);
  });

  it('hands a background-synced voucher to the completion screen once', () => {
    rememberReceiptVoucher('sub-1', voucherFromReceipt(receipt));
    expect(takeReceiptVoucher('sub-1')).toEqual({ code: 'THANKS10', discount: '10' });
    expect(takeReceiptVoucher('sub-1')).toBeNull();
  });

  it('ignores receipts without a voucher and hides it for the control arm', () => {
    expect(voucherFromReceipt({ ok: true, voucher: null })).toBeNull();
    expect(voucherFromReceipt({ voucher: { code: '  ' } })).toBeNull();
    const control = resolveFeatureDisplay(publicFeatures, 'control');
    expect(completionVoucher({ display: control, synced: true, receiptVoucher: voucherFromReceipt(receipt) }).voucher).toBeNull();
  });

  it('still shows a code from an older server once synced', () => {
    const display = resolveFeatureDisplay({ voucher: { enabled: true, code: 'OLD5', discount: 5 } });
    expect(completionVoucher({ display, synced: true }).voucher).toEqual({ code: 'OLD5', discount: '5' });
  });
});
