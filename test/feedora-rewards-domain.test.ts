import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { estimatePoints } from '../apps/feedora-showcase/src/domain/rewards/estimate';
import { badgesFor, levelInfo } from '../apps/feedora-showcase/src/domain/rewards/standing';
import { currencyFor, describeEntry, formatPoints } from '../apps/feedora-showcase/src/domain/rewards/renderAsset';
import { pendingEntriesFrom, pendingTotalsByScope } from '../apps/feedora-showcase/src/domain/rewards/pending';
import { DEFAULT_POLICY_DOCUMENT } from '../apps/feedora-showcase/src/domain/rewards/defaults';
import { estimateSurveyPoints } from '../apps/feedora-showcase/src/domain/surveyFeatureDisplay';
import { standingFor } from '../apps/feedora-showcase/src/domain/levels';
import vectors from '../apps/feedora-showcase/src/domain/rewards/reward_vectors.json';
import type { LedgerEntry } from '../apps/feedora-showcase/src/domain/rewards/types';

describe('estimate mirrors the server engine (shared golden vectors)', () => {
  for (const v of vectors.vectors) {
    it(v.name, () => {
      const result = estimatePoints({
        answers: v.answers.map((a) => ({ type: a.type, text: a.text })),
        features: v.features as Record<string, unknown>,
        variant: v.variant,
        qualityFlags: v.qualityFlags,
        attemptsUsed: v.attemptsUsed,
        previousBest: v.previousBest,
        repeatStrategy: v.repeatStrategy,
      });
      expect(result.points).toBe(v.expected.estimate);
      // A server-side bonus is announced, never rolled on the client.
      if (v.expected.variableBonus > 0) expect(result.bonusMayApply).toBe(true);
    });
  }

  it('uses the same vectors file as the server when the research repo is checked out next to the app', () => {
    const serverCopy = resolve(__dirname, '../research/rewards/fixtures/reward_vectors.json');
    if (!existsSync(serverCopy)) return;
    expect(JSON.parse(readFileSync(serverCopy, 'utf8'))).toEqual(vectors);
  });

  it('follows a scope policy with different values', () => {
    const doc = JSON.parse(JSON.stringify(DEFAULT_POLICY_DOCUMENT));
    doc.rules[0].params.values.likert = 50;
    expect(estimatePoints({ answers: [{ type: 'likert' }] }, doc).points).toBe(50);
    expect(estimateSurveyPoints({ q1: 3 }, { q1: 'likert' }, {}, 'gamified', doc)).toBe(50);
  });
});

describe('standing and badges as policy data', () => {
  it('matches the legacy level port for the default curve', () => {
    for (const p of [0, 1, 99, 100, 399, 400, 699, 700, 999, 1000, 5000]) {
      const legacy = standingFor(p);
      const info = levelInfo(p);
      expect([info.level, info.title, info.progress, info.points_needed, info.next_title]).toEqual(
        [legacy.level, legacy.title, legacy.progress, legacy.points_needed, legacy.next_title],
      );
    }
  });

  it('awards bronze, silver and gold from data', () => {
    expect(badgesFor({ responses: 0, points: 0 }).map((b) => b.id)).toEqual([]);
    expect(badgesFor({ responses: 5, points: 0 }).map((b) => b.id)).toEqual(['bronze', 'silver']);
    expect(badgesFor({ responses: 6, points: 0 }).map((b) => b.id)).toEqual(['bronze', 'silver', 'gold']);
  });
});

describe('rendering', () => {
  it('keeps currency colours readable and formats signed amounts', () => {
    const c = currencyFor({ assets: [{ code: 'points', type: 'points', name: 'Kudos', emoji: '💜', color: '#FFFF00' }] });
    expect(c.name).toBe('Kudos');
    expect(c.color).not.toBe('#FFFF00'); // too light on white, guarded
    expect(formatPoints(-50, c)).toBe('−50 💜');
  });

  it('describes grants, refunds and bonuses in plain words', () => {
    const base = { id: '1', type: 'earn', asset: 'points', points: 20, scopeType: 'organization', organizationId: 1, scopeId: 'org-1',
      programKey: 'recognition', sourceType: 'organization_grant', reasonCode: 'organization.grant', note: 'Open day', variableBonus: 0,
      policyVersion: 'v', reversesId: null, surveyId: null, responseId: null, occurredAt: '', recordedAt: '' } as LedgerEntry;
    expect(describeEntry(base)).toEqual({ title: 'Granted by the organisation', detail: 'Open day' });
    expect(describeEntry({ ...base, reasonCode: 'survey.completed', note: '', variableBonus: 6 }).detail).toMatch(/\+6 surprise bonus/);
    expect(describeEntry({ ...base, reasonCode: 'redemption.rejected', note: '' }).title).toBe('Refund: redemption declined');
  });
});

describe('pending entries from the outbox', () => {
  it('shows queued submits per scope as estimates and keeps dead letters separate', () => {
    const queued = [
      { envelope: { id: 'a', tenantId: 'org-1', context: { scopeId: 'org-1', surveyTitle: 'One', estimatedPoints: 30 } } },
      { envelope: { id: 'b', tenantId: 'platform', context: { scopeId: 'platform', estimatedPoints: 10 } } },
    ];
    const dead = [{ envelope: { id: 'c', context: { scopeId: 'org-1', estimatedPoints: 99 } } }];
    const entries = pendingEntriesFrom(queued, dead);
    expect(entries.map((e) => [e.submissionId, e.needsAction])).toEqual([['a', false], ['b', false], ['c', true]]);
    expect(pendingTotalsByScope(entries)).toEqual({ 'org-1': 30, platform: 10 });
  });
});
