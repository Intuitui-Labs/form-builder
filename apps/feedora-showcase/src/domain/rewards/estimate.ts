/**
 * Pure mirror of the server's award engine (research rewards/evaluators.py),
 * WITHOUT the variable bonus: the client never rolls randomness, the receipt
 * reveals the real bonus. Checked against the shared golden vectors.
 */
import type { RewardPolicyDocument } from './types';
import { DEFAULT_POLICY_DOCUMENT } from './defaults';

export interface EstimateAnswer { type: string; text?: string }
export interface EstimateInput {
  answers: EstimateAnswer[];
  /** Survey-level overrides (features.points / features.rewards), as on the server. */
  features?: Record<string, unknown> | null;
  variant?: string | null;
  qualityFlags?: string[];
  attemptsUsed?: number;
  previousBest?: number;
  repeatStrategy?: string;
}

export interface Estimate {
  points: number;
  /** True when the survey or policy can add a server-side surprise bonus. */
  bonusMayApply: boolean;
  trace: string[];
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const int = (v: unknown, fallback: number) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

export function estimatePoints(input: EstimateInput, document: RewardPolicyDocument = DEFAULT_POLICY_DOCUMENT): Estimate {
  const features = obj(input.features);
  const pointsCfg = obj(features.points);
  const trace: string[] = [];
  let points = 0;
  let disabled = false;
  let perQuestion: number[] = [];
  let values: Record<string, number> = {};
  let bonusMayApply = false;

  for (const rule of document.rules ?? []) {
    const params = obj(rule.params);
    switch (rule.kind) {
      case 'per_question_points': {
        if (pointsCfg.enabled === false) {
          disabled = true;
          perQuestion = input.answers.map(() => 0);
          trace.push('points_disabled');
          break;
        }
        values = { ...(obj(params.values) as Record<string, number>), ...(obj(pointsCfg.values) as Record<string, number>) };
        const fallback = int(params.fallback, 10);
        perQuestion = input.answers.map((a) => int(values[a.type], fallback));
        points = perQuestion.reduce((s, p) => s + p, 0);
        trace.push(`per_question_points:${points}`);
        break;
      }
      case 'long_answer_upgrade': {
        if (disabled) break;
        const minLength = int(params.minLength, 21);
        const types = new Set((params.types as string[] | undefined) ?? ['short', 'open']);
        const target = String(params.upgradeTo ?? 'open');
        let delta = 0;
        input.answers.forEach((a, i) => {
          if (types.has(a.type) && (a.text ?? '').length >= minLength) {
            const upgraded = int(values[target], 20);
            delta += upgraded - (perQuestion[i] ?? 0);
            perQuestion[i] = upgraded;
          }
        });
        if (delta) {
          points += delta;
          trace.push(`long_answer_upgrade:${delta}`);
        }
        break;
      }
      case 'quality_gate': {
        const variants = new Set((params.zeroForVariants as string[] | undefined) ?? ['control']);
        const flags = (params.zeroWhenAllFlags as string[] | undefined) ?? ['STRAIGHT_LINING', 'SPEEDER'];
        const have = new Set(input.qualityFlags ?? []);
        const gated = variants.has(input.variant ?? '') || (flags.length > 0 && flags.every((f) => have.has(f)));
        if (gated && points > 0) {
          points = 0;
          trace.push('quality_gate:0');
        }
        break;
      }
      case 'variable_bonus': {
        const survey = features.rewards === undefined ? null : obj(features.rewards);
        const enabled = survey ? survey.enabled === true && survey.mode === 'variable' : params.enabled === true;
        bonusMayApply = enabled && points > 0 && input.variant !== 'control';
        break;
      }
      case 'repeat_strategy': {
        if ((input.attemptsUsed ?? 0) <= 0) break;
        const strategy = input.repeatStrategy ?? 'every_attempt';
        if (strategy === 'first_attempt_only' || strategy === 'blocked') points = 0;
        else if (strategy === 'score_delta') points = Math.max(0, points - int(input.previousBest, 0));
        if (points === 0) bonusMayApply = false;
        trace.push(`repeat_strategy:${strategy}`);
        break;
      }
      default:
        // Unknown rule kinds are validated on the server when the policy is saved.
        break;
    }
  }
  return { points: Math.max(0, points), bonusMayApply, trace };
}
