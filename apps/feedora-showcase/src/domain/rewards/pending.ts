/** Pending entries: submits waiting in the offline outbox, shown as estimates, never as final. */
import type { PendingEntry } from './types';

interface QueuedLike {
  envelope: {
    id: string;
    tenantId?: string;
    submittedAt?: string;
    context?: Record<string, any> | null;
  };
}

export function pendingEntriesFrom(queue: QueuedLike[], deadLetters: QueuedLike[] = []): PendingEntry[] {
  const toEntry = (item: QueuedLike, needsAction: boolean): PendingEntry => {
    const ctx = item.envelope.context ?? {};
    return {
      submissionId: item.envelope.id,
      scopeId: String(ctx.scopeId ?? item.envelope.tenantId ?? ''),
      surveyTitle: String(ctx.surveyTitle ?? ctx.surveyId ?? 'Survey'),
      estimatedPoints: Math.max(0, Math.trunc(Number(ctx.estimatedPoints ?? 0)) || 0),
      queuedAt: item.envelope.submittedAt ?? new Date(0).toISOString(),
      needsAction,
    };
  };
  return [...queue.map((q) => toEntry(q, false)), ...deadLetters.map((q) => toEntry(q, true))];
}

/** "+N pending (estimate)" per scope; never added to a confirmed balance. */
export function pendingTotalsByScope(entries: PendingEntry[]): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const e of entries) if (!e.needsAction) totals[e.scopeId] = (totals[e.scopeId] ?? 0) + e.estimatedPoints;
  return totals;
}
