/** The platform template policy (copy of research rewards/defaults.py). Used offline before a snapshot is cached. */
import type { RewardPolicyDocument } from './types';

export const DEFAULT_POLICY_DOCUMENT: RewardPolicyDocument = {
  "schemaVersion": 1,
  "assets": [
    {
      "code": "points",
      "type": "points",
      "name": "Voice points",
      "emoji": "⭐",
      "color": "#7A4FA8"
    }
  ],
  "rules": [
    {
      "kind": "per_question_points",
      "params": {
        "values": {
          "likert": 10,
          "rating": 10,
          "mcq": 10,
          "checkbox": 10,
          "dropdown": 10,
          "short": 10,
          "open": 20,
          "date": 5,
          "file": 15
        },
        "fallback": 10
      }
    },
    {
      "kind": "long_answer_upgrade",
      "params": {
        "minLength": 21,
        "types": [
          "short",
          "open"
        ],
        "upgradeTo": "open"
      }
    },
    {
      "kind": "quality_gate",
      "params": {
        "zeroForVariants": [
          "control"
        ],
        "zeroWhenAllFlags": [
          "STRAIGHT_LINING",
          "SPEEDER"
        ]
      }
    },
    {
      "kind": "variable_bonus",
      "params": {
        "enabled": false,
        "probability": 0.4,
        "minMultiplier": 1.2,
        "maxMultiplier": 2.0
      }
    },
    {
      "kind": "repeat_strategy",
      "params": {}
    }
  ],
  "levels": [
    {
      "level": 1,
      "title": "New Voice",
      "minPoints": 0,
      "color": "#64748B"
    },
    {
      "level": 2,
      "title": "Contributor",
      "minPoints": 100,
      "color": "#0D9488"
    },
    {
      "level": 3,
      "title": "Active Member",
      "minPoints": 400,
      "color": "#2563EB"
    },
    {
      "level": 4,
      "title": "Trusted Respondent",
      "minPoints": 700,
      "color": "#7C3AED"
    },
    {
      "level": 5,
      "title": "Community Champion",
      "minPoints": 1000,
      "color": "#D97706"
    }
  ],
  "badges": [
    {
      "key": "bronze",
      "label": "Bronze",
      "emoji": "🥉",
      "rule": "First-time respondent",
      "criterion": {
        "kind": "responses_at_least",
        "value": 1
      }
    },
    {
      "key": "silver",
      "label": "Silver",
      "emoji": "🥈",
      "rule": "5 responses total",
      "criterion": {
        "kind": "responses_at_least",
        "value": 5
      }
    },
    {
      "key": "gold",
      "label": "Gold",
      "emoji": "🥇",
      "rule": "More than 5 responses",
      "criterion": {
        "kind": "responses_at_least",
        "value": 6
      }
    }
  ],
  "grantCaps": {
    "maxPointsPerGrant": 500
  }
}
;
