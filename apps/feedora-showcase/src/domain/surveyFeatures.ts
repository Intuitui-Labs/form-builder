/**
 * Survey display/gamification features, mirroring the web editor's defaults
 * (research templates/surveys/add_features.html). Pure functions so they can be
 * unit-tested and shared by any client.
 */
export const POINT_TYPES = ['likert', 'mcq', 'checkbox', 'short', 'open', 'date', 'file'] as const;
export type PointType = (typeof POINT_TYPES)[number];

export interface EditableFeatures {
  mascot: { enabled: boolean; name: string; position: 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right' };
  progress: { enabled: boolean; style: 'solid' | 'gradient' | 'striped'; color: string; label: 'percent' | 'count' | 'none' };
  points: { enabled: boolean; values: Record<PointType, number> };
  badges: { enabled: boolean };
  voucher: { enabled: boolean; code: string; discount: string };
}

export const FEATURE_DEFAULTS: EditableFeatures = {
  mascot: { enabled: false, name: 'mochi', position: 'bottom-left' },
  progress: { enabled: false, style: 'solid', color: '#7A4FA8', label: 'percent' },
  points: { enabled: false, values: { likert: 10, mcq: 10, checkbox: 10, short: 10, open: 20, date: 5, file: 15 } },
  badges: { enabled: false },
  voucher: { enabled: false, code: '', discount: '' },
};

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

/** Saved features → editor state, filling gaps with the web editor's defaults. */
export function readEditableFeatures(saved: Record<string, unknown>): EditableFeatures {
  const points = asObject(saved.points);
  const values = asObject(points.values);
  return {
    mascot: { ...FEATURE_DEFAULTS.mascot, ...asObject(saved.mascot) } as EditableFeatures['mascot'],
    progress: { ...FEATURE_DEFAULTS.progress, ...asObject(saved.progress) } as EditableFeatures['progress'],
    points: {
      enabled: Boolean(points.enabled),
      values: Object.fromEntries(
        POINT_TYPES.map((type) => {
          const n = Number(values[type]);
          return [type, Number.isFinite(n) && n >= 0 ? Math.round(n) : FEATURE_DEFAULTS.points.values[type]];
        }),
      ) as Record<PointType, number>,
    },
    badges: { ...FEATURE_DEFAULTS.badges, ...asObject(saved.badges) } as EditableFeatures['badges'],
    voucher: { ...FEATURE_DEFAULTS.voucher, ...asObject(saved.voucher) } as EditableFeatures['voucher'],
  };
}

/**
 * Editor state → full features object to POST. Every key the editor does not
 * own (collection, dashboard, accessPolicy, prerequisites, sequence, …) is
 * passed through untouched, because the endpoint replaces the whole object.
 */
export function mergeEditableFeatures(saved: Record<string, unknown>, edited: EditableFeatures): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...saved };
  for (const key of ['mascot', 'progress', 'points', 'badges', 'voucher'] as const) {
    merged[key] = { ...asObject(saved[key]), ...edited[key] };
  }
  merged.voucher = { ...(merged.voucher as object), code: edited.voucher.code.trim(), discount: edited.voucher.discount.trim() };
  return merged;
}
