import { describe, expect, it } from 'vitest';
import { completionVoucher, resolveFeatureDisplay, voucherFromReceipt } from '../apps/feedora-showcase/src/domain/surveyFeatureDisplay';
import { getReceipt, listVoucherReceipts, saveReceipt, storedReceiptFrom } from '../apps/feedora-showcase/src/domain/receiptVouchers';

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

  it('keeps a background-synced receipt and voucher on the device across restarts', async () => {
    const backing = new Map<string, string>();
    const storage = {
      getItem: async (k: string) => backing.get(k) ?? null,
      setItem: async (k: string, v: string) => { backing.set(k, v); },
    };
    const stored = storedReceiptFrom('sub-1', receipt, { surveyId: 's', surveyTitle: 'Canteen survey', scopeId: 'org-1' }, voucherFromReceipt(receipt));
    await saveReceipt(storage, 'user:1', stored);
    await saveReceipt(storage, 'user:1', stored); // idempotent
    // A "restart": a fresh reader over the same storage.
    const again = { getItem: storage.getItem, setItem: storage.setItem };
    expect((await getReceipt(again, 'user:1', 'sub-1'))?.voucher).toEqual({ code: 'THANKS10', discount: '10' });
    expect(await listVoucherReceipts(again, 'user:1')).toHaveLength(1);
    // Other people on the same device never see it.
    expect(await getReceipt(again, 'guest:x', 'sub-1')).toBeNull();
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
