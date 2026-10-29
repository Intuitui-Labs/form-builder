import { describe, expect, it } from 'vitest';
import { FEATURE_DEFAULTS, mergeEditableFeatures, readEditableFeatures } from '../apps/feedora-showcase/src/domain/surveyFeatures';

describe('survey features editor mapping', () => {
  it('fills defaults like the web editor', () => {
    const state = readEditableFeatures({ mascot: { enabled: true } });
    expect(state.mascot).toEqual({ ...FEATURE_DEFAULTS.mascot, enabled: true });
    expect(state.points.values.open).toBe(20);
  });

  it('keeps policy and unknown keys when saving', () => {
    const saved = {
      accessPolicy: { requiresAccount: true, maxAttempts: 2 },
      collection: { accept: false, allow_multiple_submissions: true },
      dashboard: { enabled: true },
      points: { enabled: false, values: { likert: 10 }, legacyExtra: 'x' },
    };
    const state = readEditableFeatures(saved);
    state.points.enabled = true;
    state.points.values.likert = 25;
    state.voucher = { enabled: true, code: ' SAVE10 ', discount: ' 10% ' };
    const merged = mergeEditableFeatures(saved, state);
    expect(merged.accessPolicy).toEqual(saved.accessPolicy);
    expect(merged.collection).toEqual(saved.collection);
    expect(merged.dashboard).toEqual(saved.dashboard);
    expect(merged.points).toMatchObject({ enabled: true, legacyExtra: 'x', values: { likert: 25, open: 20 } });
    expect(merged.voucher).toEqual({ enabled: true, code: 'SAVE10', discount: '10%' });
  });

  it('ignores bad point values', () => {
    expect(readEditableFeatures({ points: { values: { mcq: -3, date: 'abc' } } }).points.values).toMatchObject({ mcq: 10, date: 5 });
  });
});
