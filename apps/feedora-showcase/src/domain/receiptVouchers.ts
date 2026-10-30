/**
 * Accepted-submission receipts kept on the device, so a completion voucher (and
 * the confirmed points) can be shown again after the app restarts, including for
 * submits that were queued offline and synced later. Owner-scoped (user or guest).
 * Only the person's own accepted receipts are stored; nothing here is public.
 */
import type { VoucherCode } from './surveyFeatureDisplay';

export interface StoredReceipt {
  submissionId: string;
  surveyId: string;
  surveyTitle: string;
  scopeId: string;
  pointsEarned: number;
  variableBonus: number;
  voucher: VoucherCode | null;
  acceptedAt: string;
}

export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const MAX_RECEIPTS = 200;
export const receiptStorageKey = (ownerKey: string) => `feedora:receipts:v1:${ownerKey}`;

async function readAll(storage: KeyValueStorage, ownerKey: string): Promise<StoredReceipt[]> {
  try {
    const raw = await storage.getItem(receiptStorageKey(ownerKey));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Idempotent by submissionId; newest first; capped. */
export async function saveReceipt(storage: KeyValueStorage, ownerKey: string, receipt: StoredReceipt): Promise<void> {
  if (!receipt.submissionId) return;
  const all = (await readAll(storage, ownerKey)).filter((r) => r.submissionId !== receipt.submissionId);
  all.unshift(receipt);
  await storage.setItem(receiptStorageKey(ownerKey), JSON.stringify(all.slice(0, MAX_RECEIPTS)));
}

export async function getReceipt(storage: KeyValueStorage, ownerKey: string, submissionId: string): Promise<StoredReceipt | null> {
  return (await readAll(storage, ownerKey)).find((r) => r.submissionId === submissionId) ?? null;
}

export async function listReceipts(storage: KeyValueStorage, ownerKey: string): Promise<StoredReceipt[]> {
  return readAll(storage, ownerKey);
}

export async function listVoucherReceipts(storage: KeyValueStorage, ownerKey: string): Promise<StoredReceipt[]> {
  return (await readAll(storage, ownerKey)).filter((r) => r.voucher);
}

/** Build a stored receipt from the server's submit receipt (RemoteSubmitResult). */
export function storedReceiptFrom(
  submissionId: string,
  result: Record<string, any>,
  fallback: { surveyId: string; surveyTitle: string; scopeId: string },
  voucher: VoucherCode | null,
): StoredReceipt {
  return {
    submissionId,
    surveyId: String(result.surveyUuid ?? fallback.surveyId),
    surveyTitle: fallback.surveyTitle,
    scopeId: String(result.scopeId ?? fallback.scopeId),
    pointsEarned: Number(result.pointsEarned ?? 0) || 0,
    variableBonus: Number(result.variableBonus ?? 0) || 0,
    voucher,
    acceptedAt: String(result.acceptedAt ?? new Date().toISOString()),
  };
}

/** "10" -> "10% off"; free text ("A free coffee") is shown as written. */
export function voucherDiscountText(discount: string | null | undefined): string {
  const d = String(discount ?? '').trim();
  if (!d) return 'Thank-you voucher';
  return /^\d+(\.\d+)?$/.test(d) ? `${d}% off` : d;
}
