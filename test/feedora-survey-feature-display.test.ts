import { describe, expect, it } from 'vitest';
import {
  completionPoints,
  estimateQuestionPoints,
  estimateSurveyPoints,
  mascotMood,
  MASCOT_MESSAGES,
  progressLabelText,
  questionPointsBadge,
  questionTypesByField,
  resolveFeatureDisplay,
} from '../apps/feedora-showcase/src/domain/surveyFeatureDisplay';

const features = {
  points: { enabled: true, values: { likert: 25, open: 40 } },
  mascot: { enabled: true, position: 'top-right' },
  progress: { enabled: true, style: 'striped', color: '#1F4D8F', label: 'count' },
  badges: { enabled: true },
  voucher: { enabled: true, code: 'THANKS10', discount: 10 },
};

describe('feature display resolution', () => {
  it('reads every feature with web defaults', () => {
    const d = resolveFeatureDisplay(features, 'gamified');
    expect(d.mascot).toMatchObject({ enabled: true, position: 'top-right' });
    expect(d.progress).toEqual({ enabled: true, style: 'striped', color: '#1F4D8F', label: 'count' });
    expect(d.points.show).toBe(true);
    expect(d.badges.enabled).toBe(true);
    expect(d.voucher).toEqual({ code: 'THANKS10', discount: '10' });
  });

  it('defaults to everything off for missing or junk features', () => {
    const d = resolveFeatureDisplay({ mascot: { enabled: 'yes', position: 'middle' }, progress: { color: 'red' }, voucher: { enabled: true, code: '  ' } });
    expect(d.mascot).toMatchObject({ enabled: false, position: 'bottom-left' });
    expect(d.progress).toEqual({ enabled: false, style: 'solid', color: '#7A4FA8', label: 'percent' });
    expect(d.points.show).toBe(false);
    expect(d.voucher).toBeNull();
    expect(resolveFeatureDisplay(null).badges.enabled).toBe(false);
  });

  it('shows no gamification on the control arm', () => {
    const d = resolveFeatureDisplay(features, 'control');
    expect(d.mascot.enabled || d.points.show || d.badges.enabled || d.voucher).toBeFalsy();
    expect(d.progress.enabled).toBe(true);
  });
});

describe('points mirror surveys/points.py', () => {
  it('uses custom values, defaults, and the >20 character open rule', () => {
    expect(estimateQuestionPoints('likert', features)).toBe(25);
    expect(estimateQuestionPoints('date', features)).toBe(5);
    expect(estimateQuestionPoints('unknown', features)).toBe(10);
    expect(estimateQuestionPoints('short', features, 'short')).toBe(10);
    expect(estimateQuestionPoints('short', features, 'a much longer considered answer')).toBe(40);
    expect(estimateQuestionPoints('short', {}, '   padded but short           ')).toBe(10);
  });

  it('awards default points when points config is absent, none when disabled', () => {
    expect(estimateQuestionPoints('open', {})).toBe(20);
    expect(estimateQuestionPoints('open', { points: { enabled: false } })).toBe(0);
  });

  it('sums answered questions by server type, checkbox once', () => {
    const types = questionTypesByField([
      { id: 1, code: 'Q1', type: 'likert' },
      { id: 2, code: '', type: 'checkbox' },
      { id: 3, code: '', type: 'open' },
      { id: 4, code: '', type: 'dropdown' },
    ]);
    expect(types).toEqual({ Q1: 'likert', q_2: 'checkbox', q_3: 'open', q_4: 'dropdown' });
    const values = { Q1: 4, q_2: ['a', 'b'], q_3: 'this is a detailed reply indeed', q_4: '' };
    expect(estimateSurveyPoints(values, types, features)).toBe(25 + 10 + 40);
    expect(estimateSurveyPoints(values, types, features, 'control')).toBe(0);
    expect(estimateSurveyPoints({ q_2: [] }, types, features)).toBe(0);
  });

  it('shows per-question badges only when points are enabled (web parity)', () => {
    const on = resolveFeatureDisplay(features);
    expect(questionPointsBadge('likert', features, on)).toBe('+25 pts');
    const off = resolveFeatureDisplay({});
    expect(questionPointsBadge('likert', {}, off)).toBeNull();
  });
});

describe('progress, mascot and completion copy', () => {
  it('formats progress labels', () => {
    expect(progressLabelText(3, 8, 'percent')).toBe('38% answered');
    expect(progressLabelText(3, 8, 'count')).toBe('3 / 8 answered');
    expect(progressLabelText(3, 8, 'none')).toBeNull();
    expect(progressLabelText(0, 0, 'percent')).toBeNull();
  });

  it('picks mascot messages like the web page', () => {
    expect(MASCOT_MESSAGES[mascotMood(0, false)]).toBe("Let's get started!");
    expect(MASCOT_MESSAGES[mascotMood(50, false)]).toMatch(/halfway/);
    expect(MASCOT_MESSAGES[mascotMood(100, true)]).toMatch(/Thank you/);
  });

  it('shows the server figure when synced and a pending note when queued', () => {
    const display = resolveFeatureDisplay(features);
    expect(completionPoints({ display, synced: true, serverPoints: 75, variableBonus: 15, bonusLabel: 'Insight boost' }))
      .toEqual({ earned: '⭐ You earned 75 points!', bonus: 'Insight boost: +15', pending: null });
    expect(completionPoints({ display, synced: true, serverPoints: 0 }).earned).toBeNull();
    expect(completionPoints({ display, synced: false, estimatedPoints: 60 }).pending).toMatch(/About 60 points/);
    expect(completionPoints({ display: resolveFeatureDisplay({}), synced: true, serverPoints: 30 }).earned).toBeNull();
  });
});
