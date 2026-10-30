---
title: "Feedora: Rewards architecture (Organisation · Survey · Person · Rewards)"
status: "proposed"
created: 2026-10-30
author: "Grok Bot for Naveen Kumara (NeevSK)"
tags: [architecture, rewards, ledger, hexagonal, adr, feedora]
---

# Feedora rewards architecture

_Written 30 Oct 2026, ~08:00 IST (UTC+5:30); updated ~09:00 IST to adopt the earlier reward docs (§1A). This is a design and plan only. No code was changed, and nothing was pushed or sent._

This doc extends [ARCHITECTURE.md](./ARCHITECTURE.md) and [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md). It builds on the model that already exists:
- `OrganizationMembership` is the authority.
- `Survey.organization_scope` / `scope_kind` decide ownership.
- `ScopeRef` is `platform | organization`.
- Principals are `user:<id>` / `guest:<uuid>`.
- `SurveyPolicyRevision` is immutable.
- `Response.submission_key` makes submits idempotent.
- The app's ports and adapters stay as they are.

It doesn't replace any of that.

Paths:
- Django paths are in `research` on `feat/native-parity-api`, and `api_views.py` means `feedora_project/api_views.py`.
- App paths are under `apps/feedora-showcase/src/`.
- Engine paths are under `src/` of this repo.

---

## 0. The vision in one paragraph

Feedora is a mobile-first research and survey platform for places like Sri Lanka, where web-only tools work badly. Any researcher or organisation runs surveys and quizzes there and tracks everything, instead of using Google Forms.

There are four core entities, and each can change without breaking the others:
- **Person**: the root identity, which exists first.
- **Organisation**: the platform itself is just one of these, and an individual gets a *personal* one.
- **Survey** (including quizzes).
- **Rewards**.

Every organisation designs its own reward system: currencies and points, badges, emojis and visuals, vouchers and prizes. **History, calculations and visuals all matter.** The core stays small: a ledger, programs and rules. Everything else plugs in through ports.

---

## 1. Rewards today: evidence from the code

| # | What | Where | Coupling / problem |
|---|---|---|---|
| 1 | **Per-question points.** `DEFAULT_POINTS` per question type (likert 10, open 20, date 5, file 15…), overridden by `survey.features['points']['values']`. Open or short answers over 20 characters earn the `open` value | `surveys/points.py` `calculate_question_points` | Rules live inside the **Survey `features` JSON**, so there's no org-level program, no reuse and no versioned rule object |
| 2 | **Variable bonus.** `features['rewards']` `{enabled, mode:'variable', probability, min/maxMultiplier}`, a "🎲 Lucky Voice Boost" | `surveys/points.py` `calculate_variable_reward` | Uses `random` **without a seed** (`api_views.py` ~l.2520 passes none). The result can't be reproduced or audited, and it can't be recalculated |
| 3 | **Negative reinforcement perks** (friction removed, a "streak shield") | `surveys/points.py` `evaluate_negative_reinforcement`, `api_views.py` ~l.2542 | Computed and returned, but **never stored**. There's no streak model at all |
| 4 | **Repeat-reward strategy** `first_attempt_only / score_delta / unrestricted / blocked` | `surveys/policy.py` l.107-133, l.188-193. App: `domain/surveyRewardPolicy.ts` | Good: it's part of the versioned policy (`SurveyPolicyRevision`) |
| 5 | **The result is one mutable integer per response:** `Response.points_earned` | `surveys/models.py` l.191. Written at `api_views.py` l.2548-2549 and `surveys/views.py` l.589 | No breakdown, no rule version and no reason. It's an `update` after create, so there's **no ledger** |
| 6 | **A second counter:** `RespondentProfile.total_points` | `accounts/models.py` l.165. The API still does `F('total_points') + total_points` at `api_views.py` l.2556-2562. The web recomputes it (`surveys/views.py` l.593-604, after M1.1 `ad9b7a9`) | A drifting cache. The API path still increments it |
| 7 | **Totals are derived by `Sum(points_earned)`** | `api_views.py` `_scope_total_points` l.603, `_principal_total_points` l.612, `_platform_total_points` l.616, `_serialize_user` l.679-787, `api_respondent_history` l.933-1016, `api_leaderboard` l.1295-1420 | Good: there's already one source of truth. But it's a sum of a mutable column, not of an immutable history |
| 8 | **Levels** are a hard-coded 5-step curve (New Voice → Community Champion) | `accounts/utils.py` `LEVELS`/`get_level_info`. Copied in the app: `domain/types.ts` `FEEDORA_LEVELS` l.39, `domain/levels.ts` | Platform-wide constants, so no org can define its own |
| 9 | **Badges** Bronze/Silver/Gold (≥1, ≥5, >5 responses) | **Three copies** in `api_views.py`: l.761-767, l.997-1003, l.1361-1367. App: `ContributionProfile.badges: string[]` (`domain/types.ts` l.176) | Hard-coded, computed on every read and never awarded or dated. They ignore `features.badges.enabled`, which only toggles display |
| 10 | **Voucher:** `features.voucher {enabled, code, discount}`, one static code per survey | Shown in `templates/surveys/thank_you.html` l.134-142. App: `domain/surveyFeatureDisplay.ts` l.56-74 | **The code is sent in the public survey meta** (`api_views.py` copies `survey.features` into `resolved_features` at ~l.1876 and returns it at l.1974), so anyone can read it **before completing**. No inventory, no single use, no redemption record |
| 11 | **Mascot, progress bar, points badges** (visuals) | `features.mascot/progress`, `templates/surveys/add_features.html` l.335-340 state. App: `surveyFeatureDisplay.ts`, R3 `7edf5d3` | Per survey and stored in `features`. Not tied to an organisation's identity |
| 12 | **The policy fingerprint misses reward keys.** `_policy_revision_document` captures `rewardInputs` from `'points','variableReward','negativeReinforcement'` | `api_views.py` l.179-183 | But the engine reads `'rewards'` and `'negative_reinforcement'` (`points.py`). So **changing the variable bonus doesn't create a new revision**, and history can't tell which rules applied |
| 13 | **Web and API compute differently** | Web `_submit_response_once` (`surveys/views.py` l.412-623) has no variable bonus, no control-arm zeroing and no quality-flag zeroing. The API has all three (`api_views.py` l.2511-2533) | The same survey can award different points depending on the client |
| 14 | **App estimates.** `FeedoraRewardAdapter` (implements the engine's `IRewardEnginePort`) and `domain/surveyFeatureDisplay.ts` `estimateSurveyPoints` | `adapters/FeedoraRewardAdapter.ts` l.53-62 rolls its **own** `Math.random()` bonus with a fixed `minMultiplier` | The client shows a bonus the server may not award. Display defaults also differ (`IMPLEMENTATION_PLAN.md` "Not done yet") |
| 15 | **App local economy.** `IContributionPort` (`join`, `recordContribution`, `recordReceipt` keyed by `submissionId`) and `FeedoraContributionAdapter` (`totalPoints +=`) | `domain/ports/IContributionPort.ts`, `adapters/FeedoraContributionAdapter.ts` l.81, l.111 | Good seam, and receipts are idempotent. But it's a local counter too |
| 16 | **The engine is already open.** `IRewardEnginePort`, `RewardType = 'peer_benchmark' \| 'instant_diagnostic' \| 'asset_unlock' \| 'voucher' \| string` | `src/ports/IRewardEnginePort.ts` | The engine's reward types are **already an open union**, which is the extension style this design copies |
| 17 | **Ownership and Person** | `Organization.created_by` is provenance only (`accounts/models.py` l.25-50). `OrganizationMembership` is the authority. `User.role` is only a default persona after `ec15b21`. Web creator register auto-creates an org (`accounts/views.py` ~l.111) | No "personal organisation" yet. Individuals own surveys only through an org they created, or `scope_review_required` quarantine |

**Summary:** points are computed correctly enough and summed from one column. But there is no ledger, no organisation-owned reward program, no versioned reward rules, no awarded badges, no redemption, an exposed voucher code, and non-reproducible randomness. All the reward configuration lives inside each survey's `features` JSON.

---

## 1A. Earlier docs: what's already settled, and the names this doc adopts

Three earlier docs already decided the rewards basics. This design **adopts** them and only extends:
- [`apps/feedora-showcase/docs/architecture/2026-10-19-feedora-rewards-and-cross-app-schema.md`](../apps/feedora-showcase/docs/architecture/2026-10-19-feedora-rewards-and-cross-app-schema.md) ("10-19 schema");
- [`apps/feedora-showcase/docs/architecture/2026-10-22-scope-rewards-and-regression-audit.md`](../apps/feedora-showcase/docs/architecture/2026-10-22-scope-rewards-and-regression-audit.md) ("10-22 audit");
- [`research/docs/platform-and-organization-scope-sharing.md`](../research/docs/platform-and-organization-scope-sharing.md) ("scope doc").

The Phase 4 ledger in [`2026-10-22-enterprise-foundation-and-first-slice.md`](../apps/feedora-showcase/docs/architecture/2026-10-22-enterprise-foundation-and-first-slice.md) is the same thing as RW1 below.

**Settled rule (decided, not open):**
- **Each response and each reward belongs to exactly one scope**, an organisation or the platform (10-22 audit "Scope and reward contract"; scope doc §"Scope identity and points").
- **Organisation points are never added to platform points**, and organisation-to-platform sharing carries only anonymous monthly completion counts (scope doc §"Organization-approved aggregate projection").
- **A platform-wide reward is a separate policy/program, not an aggregate of organisation points** (10-19 schema §"Reward policy and offers", plus its acceptance criterion "A global program is identified explicitly and cannot be inferred by summing organization scores").
- **The platform is a first-class `platform` scope, not a synthetic organisation** (10-22 audit).
- The legacy account-wide `totalPoints` stays for compatibility only. It is **not a balance** (scope doc).

**Names adopted from the 10-19 schema** (this doc used other names in its first draft):

| 10-19 name and fields (adopted) | First-draft name here | Note |
|---|---|---|
| `RewardPolicy` (`id`, `scope_type` `organization\|platform`, nullable `organization_id`, `program_key`, `version`, `incentive_mode`, `redemption_mode`, `expiry_policy`, `is_active`, `effective_from`, `effective_until`). Check: org scope ⇔ `organization_id` not null | `RewardProgram` + `RewardProgramRevision` | A "program" is `(scope_type, organization_id, program_key)`. Each `version` row is immutable once published. **Extension:** a `document` JSON (assets, rules, levels, badges, visuals) plus `content_hash`, `created_by`, `created_at` |
| `RewardTransaction` (`id` UUID, user or canonical participant ref, `scope_type`, `organization_id`, `program_key`, `transaction_type` `earn\|redeem\|expire\|reversal\|adjustment`, `points_delta` signed, `source_type` `survey_response\|external_activity\|manual_adjustment\|redemption`, `source_id`, `idempotency_key`, `policy_version`, `created_at`, `metadata` with a strict allowlist) | `RewardLedgerEntry` (`amount`, `kind`, `rule_trace`) | **Extensions** (additive): `user_id` XOR `guest_principal_id` plus `holder_key` as the participant ref; `asset_code` (default `points`; `points_delta` counts units of that asset); `survey_policy_version`; `occurred_at`; `reverses_id`; `actor_id`; `note`. `rule_trace` lives at `metadata.rule_trace`. Org grants are `transaction_type='earn'` with the new `source_type='organization_grant'` (no new transaction type) |
| Balance cache keyed by `(user_id, scope_type, organization_id, program_key)` | "projection per (program, asset, holder)" | Same key, **plus `asset_code`** once there's more than one asset. Guests are keyed by `holder_key` until claimed |
| `RewardOffer` (`policy_id`, `reward_kind` `voucher\|event_access\|certificate\|draw_entry\|physical_item\|other`, `cost_points`, `inventory_limit`, `starts_at`/`ends_at`, `terms_version`, `fulfillment_mode` `manual\|code\|integration`, `is_active`) | "voucher offers" | Adopted. **Extension:** `RewardOfferCode` (the code inventory for `fulfillment_mode='code'`) |
| `Redemption` (`status` `requested\|approved\|fulfilled\|rejected\|cancelled`, `points_cost_snapshot`, `external_reference`, terms snapshot) | "redeem entry" | Adopted. A spend is one `Redemption` plus a negative `redeem` transaction, in one DB transaction. Rejection or cancellation gets a compensating positive transaction |
| `redemption_mode` `disabled\|organization_catalog\|external_fulfillment` (default `disabled`); `incentive_mode` `none\|recognition_points\|quiz_score\|draw_entry\|fixed_benefit`; `expiry_policy` `never\|after_duration\|at_date` | per-asset "redeemable" flag | Adopted. "Redeemable" vs "recognition" points follow 10-19 §"What redeemable means" |
| `audience_scope` `organization\|platform` on the survey reward policy | `ScopeRef` owner | Same meaning. In code today it's `Survey.scope_kind`. Reward tables use 10-19's `scope_type` + `organization_id`, and responses keep `scope_kind`/`scope_id` (`org-<id>`); one helper maps between them |
| `SurveyRewardPolicy` (versioned, per survey) | per-survey overrides in `features` | Realised as part of the existing immutable `SurveyPolicyRevision` document rather than a new table, so there is one survey-version pin |
| `ExternalIntegration`, `DataSharingConsent` (`requires_consent`, default true), `ExternalActivityEvent`, `ExternalIdentity`, `sharing_mode` `none\|completion_only\|completion_and_score` | `ExportPort` / webhooks | Adopted as the **gate** for every export and inbound adapter in §5 and §7 |

**Real differences and gaps (earlier docs vs this design vs code today):**
1. **Ledger owner.** 10-19 recommended that a separate "main app" owns the cross-app ledger and Feedora sends it events (its open decision 2). `ARCHITECTURE.md` goal 1 and the 10-22 enterprise doc's Phase 4 put the ledger in Django. This doc keeps the ledger in Django and treats any other app as an `ExternalIntegration`. **Decided by Naveen on 2026-10-30: the ledger lives in the Feedora Django server for now.** Other apps connect later as `ExternalIntegration` adapters.
2. **Personal organisation vs "a global account is not an organisation"** (10-22 audit). There's no conflict if the personal organisation is created **only by an explicit action** ("create surveys as myself"), never at sign-up, and the Person stays a separate entity. RW6 is written that way.
3. **Code still contradicts the settled docs in one place:** web `register_creator` still auto-creates an `Organization` (`accounts/views.py` ~l.111). The scope doc says registration doesn't. The API path is already correct.
4. **Stale "current state" in 10-19.** It lists `Organization.user` one-to-one, `Survey.organization` → User, and no DB idempotency constraint. All three are fixed in code (`accounts/0007`, `surveys/0014`, `Response` `unique_response_submission_key`).
5. **Not in the code yet:** `incentive_mode`, `guest_policy`, `redemption_mode`, `expiry_policy`, `terms_version`, offers, redemptions, consent and integrations. The membership `researcher` role and the `invited/left/suspended` statuses from 10-19 aren't in `OrganizationMembership` either (the code has owner/admin/member).
6. **Extensions beyond 10-19:** badges, visuals, multiple assets, org grants (`organization_grant`), seeded deterministic bonuses, and the plug-in ports. All are additive.
7. **Negative reinforcement.** The lifecycle doc says it stays off unless an explicit, consented study policy enables it. Code already defaults it off (`points.py`). Keep that rule in the `RewardPolicy` validation.

---

## 2. Principles (non-negotiable)

1. **Ledger = single source of truth.** Every point, badge, voucher, prize or (later) money movement is an **append-only `RewardTransaction`**. Balances, levels, leaderboards, badges shown and receipts are all *projections* that can be rebuilt.
2. **Never mutate the past.** Corrections are new *compensating* entries (reversal or difference adjustment) that point to the entry they correct.
3. **Pin the rules.** Each entry records the exact **`RewardPolicy` `version`** (`policy_version`) and **survey policy version** (`survey_policy_version`) in force when it was made, plus `metadata.rule_trace` (inputs, breakdown, random seed). Recalculating is always an explicit, previewed action, never automatic.
4. **Idempotent by construction.** Every entry has a unique `idempotency_key`. For submits it derives from `Response.submission_key` (or the response id), so replays, retries and the offline outbox never double-award.
5. **Small core, open edges (hexagonal).** The core is ledger + programs + rules. Reward types, triggers, sources (earn/grant), redemption, visuals and export are **ports with adapters**, registered by key, in the same style as `IAuthPort` / `ITransportPort` / `IEntityStore` / `IRewardEnginePort`.
6. **The server decides value, the client renders.** The app shows *estimates* and *pending* amounts. Only receipts from the server (`ok`, ledger entries) are real. That's already the rule for points and scope (`ARCHITECTURE.md` §1).
7. **Additive and reversible** (ADR-004): new tables, nullable FKs, additive JSON fields, dual-write then switch reads, drop last.
8. **One scope per reward (settled, §1A).** Every transaction and balance is in exactly one scope, an organisation or the platform. Nothing is ever summed across scopes into a balance.

---

## 3. Identity and ownership, extended (Person first)

### 3.1 Person is the root; roles are relationships
- **Person** = a principal. A **User** is a Person with an account. A **GuestPrincipal** (`accounts/models.py` l.102) is a Person *before* they have an account. When a guest is claimed (`claimed_by`), both become the same Person, and reads are unioned (`_responses_for_principal` l.531). The principal key is `user:<id>` or `guest:<uuid>`, the same one used by `_response_submission_key` and the app outbox.
- **Roles are relationships, not identity.** One Person can at the same time be:
  - a **participant** (Response, SurveyAttempt);
  - an **owner, admin or member** of several orgs (`OrganizationMembership`);
  - a **reward holder** in several programs (ledger rows).

  `User.role` stays a *default persona* only (`accounts/permissions.py`, `ec15b21`).
- Rewards are keyed by **principal**, never by role. A creator who answers someone else's survey earns like anyone else.

We **don't** rename `User` to `Person`. "Person" is the domain name for *principal*, and code keeps `User` and `GuestPrincipal`.

### 3.2 One ownership path: the personal organisation
- Every survey, quiz and reward program is owned by an **Organisation scope**: `ScopeRef = platform | organization`.
- An individual researcher gets a **personal organisation**: `Organization(org_type='personal')`, created **only by an explicit action** ("create surveys as myself"), never at sign-up. A global account is not an organisation (10-22 audit). The Person is its `owner` membership. There's at most one per Person, enforced by a partial unique constraint on `created_by` where `org_type='personal'`.
- That means there's exactly **one ownership path**: `Survey.organization_scope` → Organisation → Memberships. There's no `Survey.owner_user`.
- A personal org can later be "upgraded" (renamed, given admins) without moving any data.
- The **platform** (Feedora itself) is a **first-class `platform` scope, not a synthetic organisation** (10-22 audit). Naveen's "the platform is just one organisation" is honoured in behaviour: platform and organisation policies use the same code paths. In data, `scope_type='platform'` has a null `organization_id`, matching `survey_scope_kind_matches_owner` (`surveys/models.py` l.60-70) and 10-19's `RewardPolicy` check (ADR-R5).

---

## 4. Bounded context: Rewards

### 4.1 Responsibilities and boundaries

| Context | Gives Rewards | Gets from Rewards | Never |
|---|---|---|---|
| **Organisation** | Owner scope (`ScopeRef`), who may manage programs and grant (`owner/admin` membership via `can_manage_*`), org timezone (later) | Program list, grant/redemption audit | Rewards never decides membership |
| **Survey** (incl. quiz) | Domain events: `submission.accepted` (response, answers summary, quality flags, variant, `policy_version`), `quiz.scored` (later). Which program a survey uses (`program_key` in its `SurveyPolicyRevision` document, default = its own scope's default program; **only programs of the survey's own scope are allowed**) | Program snapshot for display (via meta) | Survey stops computing points itself (after RW2) |
| **Person** | Principal (`user:` / `guest:`), claim events | Balances, badges, history per Person per program | Rewards never stores email or other PII in entries |
| **App (client)** | Client kind/version (`X-Feedora-Client`) for analytics | Program snapshot (visuals, rules for estimates), receipts with entries | The client never decides value |
| **Analytics** | n/a | Aggregates only (no identities), still gated by `share_aggregate_stats_to_platform` | Rewards never leaks cross-org standings |

### 4.2 Core concepts (the small core)

| Concept | What it is | Mirrors existing pattern |
|---|---|---|
| **RewardPolicy** (10-19) | One version of a scope's program: `scope_type`, `organization_id`, `program_key`, `version`, `incentive_mode`, `redemption_mode`, `expiry_policy`, `is_active`, `effective_from/until`, plus an extension `document` JSON (assets, rules, level curve, badge definitions, visuals) and `content_hash`. A published version is **immutable**, and every change creates a new version row. Each scope has one default `program_key` (suggested `recognition`) and may add others, e.g. per study | `SurveyPolicyRevision` (immutable, hash-versioned, `save()` refuses edits) |
| **RewardAsset** (inside `document`) | What can be held: `points`-like currencies (several per program, e.g. "Voice points", "Quiz stars"), `badge`, `voucher`, `item` (prize). `money` is **reserved, refused in v1** | Open registry (`RewardType` union in the engine) |
| **Rule** (inside `document`) | `trigger` (event type) + `kind` (registered rule evaluator) + params + target asset. Declarative data, **no user code** | `surveys/policy.py` `validate_policy` style |
| **RewardTransaction** (10-19) | One immutable fact: *holder* got or lost `points_delta` of `asset_code` in one scope's `program_key`. `transaction_type` is `earn`, `redeem`, `expire`, `reversal` or `adjustment`; `source_type` is `survey_response`, `external_activity`, `manual_adjustment`, `redemption` or `organization_grant`. Pinned to `policy_version` + `survey_policy_version`, with `metadata.rule_trace` and a unique `idempotency_key` | `Response.submission_key` uniqueness, XOR principal like `SurveyAttempt` |
| **Projections** | Balance keyed by `(user_id, scope_type, organization_id, program_key)` (10-19) plus `asset_code`; level, badges held, leaderboard rows, history list. Rebuildable from the ledger. v1: `Sum()` queries; later a `RewardBalance` cache table | Today's `_scope_total_points` |
| **RewardOffer / Redemption** (10-19) | Catalog item (`reward_kind`, `cost_points`, `inventory_limit`, `fulfillment_mode`) and the request lifecycle `requested → approved → fulfilled \| rejected \| cancelled`. Extension: `RewardOfferCode` inventory for `fulfillment_mode='code'`. Only allowed when `redemption_mode` isn't `disabled` | n/a |

Visuals (currency name and emoji, level names and colours, badge emoji or image, mascot) are **data in the `RewardPolicy` `document`**, like the survey theme (`domain/surveyTheme.ts`). They get validated with the same contrast guard.

### 4.3 Context map

```mermaid
flowchart LR
  subgraph Person
    U[User]:::e
    G[GuestPrincipal]:::e
    G -- claimed_by --> U
  end
  subgraph Organisation
    O[Organization<br/>incl. personal]:::e
    M[OrganizationMembership<br/>owner/admin/member]:::e
    U -- relationship --> M --> O
  end
  PS([platform scope<br/>first-class, not an org]):::e
  subgraph Survey
    S[Survey / Quiz]:::e
    PR[SurveyPolicyRevision<br/>incl. survey reward policy]:::e
    R[Response submission_key<br/>exactly one scope]:::e
    O -- organization_scope --> S --> PR
    PS -- scope_kind=platform --> S
    S --> R
  end
  subgraph Rewards["Rewards (core: ledger + policies + rules)"]
    P[RewardPolicy<br/>scope_type, organization_id, program_key, version<br/>document: assets, rules, levels, badges, visuals]:::c
    L[(RewardTransaction<br/>append-only)]:::c
    OF[RewardOffer / Redemption]:::c
    PJ[Projections<br/>balance per user, scope, org, program]:::c
    L --> PJ
    OF --> L
  end
  O -- "owns (scope_type=organization)" --> P
  PS -- "owns (scope_type=platform)" --> P
  S -- "program_key (same scope only)" --> P
  R -- "event submission.accepted" --> L
  O -- "grant (admin)" --> L
  U -. holder .-> L
  G -. holder .-> L
  PJ -- "receipt / me / leaderboard" --> App[[Expo app]]
  P -- "snapshot via survey meta" --> App
  classDef e fill:#eef,stroke:#88a;
  classDef c fill:#efe,stroke:#4a4;
```

### 4.4 Data model (target, 10-19 names plus marked extensions)

```mermaid
erDiagram
  ORGANIZATION ||--o{ ORGANIZATION_MEMBERSHIP : has
  USER ||--o{ ORGANIZATION_MEMBERSHIP : "plays role"
  GUEST_PRINCIPAL }o--o| USER : "claimed_by"
  ORGANIZATION ||--o{ SURVEY : "organization_scope"
  ORGANIZATION |o--o{ REWARD_POLICY : "organization_id (null = platform)"
  SURVEY ||--o{ RESPONSE : has
  REWARD_POLICY ||--o{ REWARD_TRANSACTION : "pinned policy_version"
  REWARD_POLICY ||--o{ REWARD_OFFER : backs
  RESPONSE |o--o{ REWARD_TRANSACTION : "source survey_response"
  USER |o--o{ REWARD_TRANSACTION : "holder XOR"
  GUEST_PRINCIPAL |o--o{ REWARD_TRANSACTION : "holder XOR"
  REWARD_TRANSACTION |o--o| REWARD_TRANSACTION : "reverses (ext)"
  REWARD_OFFER ||--o{ REDEMPTION : fulfills
  USER ||--o{ REDEMPTION : requests
  REWARD_TRANSACTION ||--o{ REDEMPTION : funds
  REWARD_OFFER ||--o{ REWARD_OFFER_CODE : "inventory (ext)"

  REWARD_POLICY {
    bigint id
    string scope_type "organization|platform"
    bigint organization_id "null iff platform"
    string program_key "e.g. recognition"
    string version "content hash, immutable once published"
    string incentive_mode
    string redemption_mode "disabled|organization_catalog|external_fulfillment"
    string expiry_policy "never|after_duration|at_date"
    bool is_active
    datetime effective_from
    datetime effective_until
    json document "ext: assets, rules, levels, badges, visuals"
  }
  REWARD_TRANSACTION {
    uuid id
    bigint user_id "XOR guest_principal_id (ext)"
    uuid guest_principal_id "ext"
    string holder_key "ext: user:<id> or guest:<uuid>"
    string scope_type
    bigint organization_id
    string program_key
    string asset_code "ext: points default, badge:<key>, voucher:<key>"
    string transaction_type "earn|redeem|expire|reversal|adjustment"
    bigint points_delta "signed, non-zero"
    string source_type "survey_response|external_activity|manual_adjustment|redemption|organization_grant(ext)"
    string source_id
    string idempotency_key "UNIQUE"
    string policy_version "RewardPolicy version"
    string survey_policy_version "ext: SurveyPolicyRevision version"
    json metadata "allowlisted: rule_trace, reason_code, note"
    uuid reverses_id "ext"
    bigint actor_id "ext: who granted/adjusted"
    datetime occurred_at "ext: business time"
    datetime created_at "insert time"
  }
  REDEMPTION {
    uuid id
    bigint user_id
    bigint offer_id
    int points_cost_snapshot
    string status "requested|approved|fulfilled|rejected|cancelled"
    string external_reference
    string terms_version
  }
```

DB rules:
- `RewardPolicy`: `scope_type='organization'` ⇔ `organization_id IS NOT NULL` (10-19 check).
- `RewardTransaction`: `points_delta <> 0`; `user_id` XOR `guest_principal_id` (legacy guest rows without an FK keep `holder_key` only).
- A transaction's scope must equal its source response's scope (`scope_kind`/`scope_id` mapped to `scope_type`/`organization_id`). This enforces the settled one-scope rule.
- `reversal` rows require `reverses_id`, and `unique(reverses_id) where transaction_type='reversal'`.
- `save()` refuses updates and `delete()` refuses deletes (the `SurveyPolicyRevision.save` pattern); the admin is read-only.
- `survey`/`response` links are `SET_NULL`/`source_id` strings, so history survives a deleted survey.

**Single-entry with an implied counter-account, not full double-entry (ADR-R2).** Each transaction implies a counterpart ("policy issuance" or "redemption sink") from `transaction_type` + scope + `program_key`, so postings can be derived later. Money or partner settlement would use a real double-entry engine behind a port (TigerBeetle, Apache-2.0, or Formance Ledger, MIT).

### 4.5 Award flow (earn via rules)

```mermaid
sequenceDiagram
  participant App
  participant API as Django submit (api / web)
  participant Core as Rewards core
  participant Reg as Registries (triggers, rule kinds, asset types)
  participant L as RewardTransaction ledger
  App->>API: POST submit {submissionId, answers, policyVersion}
  API->>API: lock survey, create Response (submission_key unique, one scope)
  API->>Core: publish submission.accepted(response, survey_policy_version, flags, variant)
  Core->>Core: resolve RewardPolicy for the response's scope + program_key (pin version)
  Core->>Reg: rules where trigger == submission.accepted
  Reg-->>Core: evaluators (per_question_points, variable_bonus(seed=hash(key)), repeat_strategy, quality_gate, badge_threshold)
  Core->>L: append earn rows (idempotency_key = f(scope, program_key, asset, submission_key))
  Note over L: IntegrityError on replay -> read existing rows, no double award
  Core-->>API: transactions + scoped balance
  API->>API: Response.points_earned = sum of points rows (compat value)
  API-->>App: receipt {..existing keys.., rewardTransactions[], scopedBalance} (additive)
```

Everything happens in the **same DB transaction** as the Response. No broker is needed for v1. An outbox row for webhooks or a connected app is written in the same transaction (10-19 "transactional outbox"; later, §7).

### 4.6 Grant and redeem flows (org-granted, redemption)

- **Grant** (an extension to 10-19): `POST /api/v1/entities/<id>/rewards/grants/`, for org owners and admins only.
  - Payload: `{holder, programKey, asset, points, reasonCode, note, clientRequestId}`.
  - It writes an `earn` transaction with `source_type='organization_grant'`, `actor_id`, and a mandatory note in `metadata`.
  - The idempotency key is `grant:<org>:<program_key>:<actor>:<clientRequestId>`.
  - Guards: caps in the policy `document`, and the admin must belong to the owning org (API1). The platform scope is granted only by staff.
- **Redeem** (10-19 lifecycle): `POST /api/v1/rewards/redemptions/` `{offerId, clientRequestId}`. Only when the policy's `redemption_mode` isn't `disabled`, and only for an account (a guest must claim first, 10-19).
  - In one DB transaction: lock and check the **scoped** balance, validate the offer, create the `Redemption(status='requested')`, and append a negative `redeem` transaction.
  - Fulfilment moves `approved → fulfilled` through the Redeemer port: a `RewardOfferCode` for `fulfillment_mode='code'`, an admin action for `manual`, or a provider for `integration`.
  - `rejected`/`cancelled` append a compensating positive transaction.
  - A code is revealed **only in the redemption receipt**, never in survey meta (10-19: "Keep fulfillment credentials/codes out of public survey JSON").

### 4.7 History and recalculation
- **History is the ledger.** "Why do I have 340 points here?" is answered by listing the scope's transactions with `metadata.rule_trace`, and "what did I have on 1 Nov?" by `Sum(... created_at <= t)`. Bi-temporal: `occurred_at` is when it happened; `created_at` is when it was recorded.
- **Rule changes affect the future only.** A new `RewardPolicy` version applies to new attempts (10-19 "Freeze the selected policy version"). Old transactions keep their pinned `policy_version`.
- **Research integrity.** When a survey already has responses, changing its policy version shows a warning that new responses will be rewarded differently. The per-response pin keeps that analysable.
- **Explicit recalculation:**
  1. `rewards recalc --scope X --program-key K --to-version V --dry-run` replays the source events through the new rules and prints the per-holder diff.
  2. An org admin confirms.
  3. The diff is posted as `adjustment` transactions (Fowler's *difference adjustment*) linked to the originals.
  - Outright mistakes use `reversal` transactions.
  - Nothing is ever updated in place.
- **Determinism.** The variable bonus uses `seed = sha256(idempotency_key)`, stored in `metadata.rule_trace`, so a replay gives the same result. Each evaluator's version string is recorded too.
- **Levels** are *derived* from a scoped balance using the policy's level curve, so they aren't stored. **Badges** are *awarded facts* (transactions with `asset_code='badge:<key>'`), so changing a threshold never silently removes an earned badge.

### 4.8 Offline and visuals in the app
- The survey meta adds an additive `rewardPolicy: {scopeType, organizationId, programKey, version, incentiveMode, redemptionMode, document}`, which is the snapshot the app needs: assets, visuals, levels, and the rules needed for *estimates*.
  - The app caches it by `version` through `IEntityStore` / SQLite, so the runner and the profile render org visuals offline.
  - The cache only ever grows by version, so old screens still render.
  - A participant sees the scope and issuer of points before earning them (10-19 acceptance criterion).
- Visuals are **emoji-first**: free, offline, no licensing issues (we already chose emoji over the unlicensed mascot PNGs). Optional images are URL + `sha256` in the `document`, cached on the device and checked against the hash, with an emoji fallback.
- **Pending points** (10-19 "must not describe unconfirmed points as final"):
  - While a submit sits in `FeedoraOutboxStorage`, the app shows "+N pending (estimate)".
  - It computes N with a pure function that mirrors the server's evaluators, driven by the same **golden test vectors** in both repos.
  - When the receipt arrives, the server's `rewardTransactions` replace the estimate. `IContributionPort.recordReceipt` is already idempotent by `submissionId`.
- **The client never rolls randomness.** `FeedoraRewardAdapter`'s `Math.random()` bonus is removed. It shows "a bonus may apply", and the receipt reveals the actual bonus.

---

## 5. Hexagonal design: ports, adapters, registries

### 5.1 Server (Django) ports
Plain Python `Protocol`s in `rewards/ports.py`. Adapters register in `rewards/registry.py` (a dict of key → adapter, filled in `RewardsConfig.ready()`), the same way the app's `authComposition.ts` chooses adapters.

| Port | Responsibility | v1 adapters | Later adapters |
|---|---|---|---|
| `RewardTypePort` (asset type registry) | Validate an asset definition. Fungible or not. Display contract. Can it be redeemed or exported? | `points`, `badge`, `voucher` | `item` (game prize), `ticket`/`raffle`, `money` (**refused** until §8 is met) |
| `TriggerPort` (event types) | Name and schema of the domain events rules can listen to; builds the evaluation context | `submission.accepted` | `quiz.scored`, `streak.reached` (org timezone, default Asia/Colombo), `profile.completed`, `referral.accepted`, `survey.sequence.completed` |
| `RuleEvaluatorPort` (rule kinds) | `evaluate(ctx, params) -> [EntryDraft]`, pure and deterministic, versioned | `per_question_points` (today's `DEFAULT_POINTS`), `long_answer_upgrade`, `variable_bonus` (seeded), `repeat_strategy` (applies policy `repeatReward`), `quality_gate` (control arm / flags → 0), `badge_threshold` (n responses, n points) | `score_band` (quiz), `streak`, `first_in_org`, `time_window`, a JSON-Logic condition adapter (MIT) if ever needed |
| `RewardSourcePort` | Who may create transactions, mapped to 10-19 `source_type`: `survey_response` (rule engine), `organization_grant` (org actor), `manual_adjustment` | `RuleEarnSource`, `OrgGrantSource` | `ExternalActivitySource` (10-19 `ExternalIntegration` + `ExternalActivityEvent`, consent-checked), `ImportSource` (CSV backfill) |
| `IssuerPort` | Turn approved drafts into `RewardTransaction` rows (idempotency, caps, locking) | `LedgerIssuer` (Django ORM) | `DoubleEntryIssuer` (TigerBeetle/Formance) for money |
| `RedeemerPort` | Move a `Redemption` through `approved → fulfilled`, keyed by the offer's `fulfillment_mode` | `code` → `OfferCodeRedeemer` (`RewardOfferCode`), `manual` → `ManualRedeemer` (admin queue) | `integration` → `PartnerApiRedeemer` (10-19 `external_fulfillment`), `MoneyPayoutRedeemer` (licensed provider, §8) |
| `VisualAssetPort` | Resolve and validate visuals (emoji, colours, image URL + hash) | `EmojiAssets`, `HostedImageAssets` | org CDN, Lottie animations |
| `ExportPort` | Take transactions or holdings outside Feedora. **Every adapter except the Person's own statement requires an active 10-19 `DataSharingConsent`** (`requires_consent=true`) and respects `sharing_mode` | `SignedStatementExporter` (JSON + JWS, Person's own data) | `OpenBadges3Exporter` (VC per badge), `WebhookExporter` (Standard Webhooks), `CsvExporter` for org admins, `LmsExporter` |
| `ProjectionPort` | Read models | `SumProjection` (SQL `Sum`) | `CachedBalanceProjection` (`RewardBalance` table), leaderboard cache |

The core (`rewards/core.py`: `RewardPolicy` resolution for the response's own scope, version pinning, calling evaluators, idempotent append, projections API) depends **only on ports**. Adapters are added by registering a key, so no core change is needed. An unknown key in a policy `document` fails validation when the policy is saved, not at award time.

### 5.2 App (Expo) ports
- **Keep** `IRewardEnginePort` (engine, per-step estimate) and `IContributionPort` (local standing).
- **Add** `domain/ports/IRewardsPort.ts`: `getPolicySnapshot(scopeRef, programKey)`, `getMyBalances(scopeRef?)` (always per scope, never summed), `getHistory(cursor)`, `requestRedemption(offerId, clientRequestId)`, `exportStatement()`.
  - Implemented by `adapters/DjangoRewardsAdapter.ts` over the same session + CSRF transport.
  - Plus `LocalRewardsAdapter` for demo and offline.
- **Add** `domain/rewards/` with pure functions: `estimate(ctx, policy)` (mirrors the evaluators, tested against the golden vectors), `standing(balance, levels)` (generalises `levels.ts`), and `renderAsset(asset, visuals)`.
- `FeedoraRewardAdapter` becomes a thin bridge: it calls `domain/rewards/estimate` with the cached `RewardPolicy` snapshot instead of the hard-coded `features.points`.

### 5.3 Ports diagram

```mermaid
flowchart TB
  subgraph Inbound["Inbound adapters (driving)"]
    SubmitAPI[api_survey_submit / web submit]
    GrantAPI[entities/&lt;id&gt;/rewards/grants]
    RedeemAPI[rewards/redemptions]
    ExtAPI[external activity events - consented]
    AdminCmd[manage.py rewards recalc / rebuild]
    MeAPI[auth/me, history, leaderboard, rewards/me]
  end
  subgraph Core["Rewards core (small)"]
    Prog[RewardPolicy versions - immutable]
    Eval[Rule pipeline]
    Led[(Append-only ledger)]
    Proj[Projections API]
  end
  subgraph Ports["Ports (registries)"]
    T{{TriggerPort}}
    RE{{RuleEvaluatorPort}}
    RT{{RewardTypePort}}
    SRC{{RewardSourcePort}}
    ISS{{IssuerPort}}
    RED{{RedeemerPort}}
    VIS{{VisualAssetPort}}
    EXP{{ExportPort}}
    PRJ{{ProjectionPort}}
  end
  subgraph Outbound["Outbound adapters (v1 solid, later dashed)"]
    A1[per_question_points / variable_bonus / repeat_strategy / quality_gate / badge_threshold]
    A2[points / badge / voucher]
    A3[LedgerIssuer ORM]
    A4[OfferCode / Manual]
    A5[Emoji / hosted image]
    A6[SignedStatement JWS]
    A7[OpenBadges 3.0 VC]
    A8[Standard Webhooks - consented]
    A9[Money provider - licensed]
    A10[Double-entry engine]
  end
  SubmitAPI --> SRC
  ExtAPI -.-> SRC
  GrantAPI --> SRC
  RedeemAPI --> RED
  AdminCmd --> Eval
  MeAPI --> Proj
  SRC --> Eval --> RE
  Eval --> T
  Eval --> ISS --> Led
  Prog --> RT
  Prog --> VIS
  Led --> PRJ --> Proj
  Led --> EXP
  RE --- A1
  RT --- A2
  ISS --- A3
  ISS -.- A10
  RED --- A4
  RED -.- A9
  VIS --- A5
  EXP --- A6
  EXP -.- A7
  EXP -.- A8
  subgraph App["Expo app"]
    IRP{{IRewardsPort}} --> DRA[DjangoRewardsAdapter]
    IRE{{IRewardEnginePort}} --> FRA[FeedoraRewardAdapter → domain/rewards/estimate]
    ICP{{IContributionPort}}
  end
  DRA -- "REST /api/v1 (snapshot, holdings, receipts)" --> MeAPI
```

### 5.4 Extension points: what's in v1 and what comes later

| Extension point | How to add one | v1 | Later |
|---|---|---|---|
| Reward/asset type | Implement `RewardTypePort`, register a key, add the schema to `RewardPolicy.document` validation | points (multi-currency), badge, voucher | item/prize, raffle ticket, money (behind §8), NFT-style collectibles are **not** planned |
| Trigger | Implement `TriggerPort` (event schema + context builder) and emit it from the owning context | `submission.accepted` | `quiz.scored`, `streak.reached`, `profile.completed`, `referral.accepted`, scheduled triggers |
| Rule kind | Implement `RuleEvaluatorPort` (pure, versioned) plus a golden vector and a TS mirror if the app estimates it | 6 kinds above | `score_band`, `streak`, conditions (JSON-Logic) |
| Reward source | Implement `RewardSourcePort` with its own authorisation and a `source_type` value | `survey_response`, `organization_grant`, `manual_adjustment` | `external_activity` (10-19 integrations + consent), CSV import |
| Redemption | Implement `RedeemerPort` | voucher pool, shared code | partner API, physical prize queue, money payout |
| Visuals | `VisualAssetPort` + `document.visuals` schema | emoji, colours, hosted image + hash | Lottie, org theme packs, localisation (Sinhala/Tamil labels) |
| Export / interop | `ExportPort` | signed personal statement (JSON + JWS) | Open Badges 3.0 credentials, Standard Webhooks, CSV/BI, LMS |
| Projection | `ProjectionPort` | `Sum()` | balance cache, leaderboard cache, materialised history |
| Ledger engine | `IssuerPort` | Django ORM table | double-entry engine for money/partners |

---

## 6. Reward policies: the platform default and per-org design
- **Seeding (RW5):**
  - one **platform `RewardPolicy`** (`scope_type='platform'`, `program_key='recognition'`, `incentive_mode='recognition_points'`, `redemption_mode='disabled'`) that reproduces today exactly: `DEFAULT_POINTS`, the level curve from `accounts/utils.py`, Bronze/Silver/Gold thresholds, the "Voice points" currency;
  - one **default `RewardPolicy` per existing organisation** (same `program_key`, own `organization_id`), cloned from the platform template, so nothing changes for anyone on day one.
- **Survey binding:** the survey's `SurveyPolicyRevision` document gains an optional `programKey` (10-19 `SurveyRewardPolicy`, realised inside the existing revision); absent means the default. It always resolves **inside the survey's own scope**. Today's per-survey `features.points/rewards/badges/voucher` become **survey-level overrides** that the rule pipeline reads, so old surveys keep working. The fixed policy fingerprint (RW2) pins them.
- **What an org can design (via the editor, RW8):**
  - currencies (name, emoji, colour);
  - point values per question type;
  - completion bonus;
  - variable bonus;
  - level curve (names, thresholds, colours);
  - badges (name, emoji or image, criterion from registered kinds);
  - voucher offers and code pools;
  - grant caps.

  Each save creates a new immutable `RewardPolicy` version.
- **Cross-organisation (decided, §1A):** each response and reward belongs to exactly one scope, and organisation points are never added to platform points (`research/docs/platform-and-organization-scope-sharing.md`; 10-22 audit). A platform-wide reward is its own platform `RewardPolicy`, earned from platform-scope activity, never an aggregate (10-19 schema). There's no conversion between programs and no public cross-org ranking.

---

## 7. Export, interoperability and connections
- **The person's own data (v1):** `GET /api/v1/rewards/me/statement/` returns all their transactions, grouped by scope and `program_key`, signed as a **JWS** (Ed25519, key from the env, published at `/.well-known/feedora-rewards-jwks.json`). It's portable and verifiable, and it makes data-protection requests easy (Sri Lanka PDPA, Act No. 9 of 2022).
- **Badges → Open Badges 3.0 (built 2026-10-30, off by default).** A `BadgeDefinition` maps to an OB3 `Achievement`, the organisation to the `issuer` profile, and the badge transaction to an `OpenBadgeCredential` (a W3C Verifiable Credential 2.0, signed). It's issued **only when the Person asks** (a `DataSharingConsent` for that purpose), with a recipient identifier the Person chooses (a hashed email or DID). Revocation is a `reversal` transaction plus a status-list update.
- **Connected apps and webhooks (built 2026-10-30 for `reward.entry.created`, off by default).** These follow 10-19's `ExternalIntegration` / `DataSharingConsent` (`requires_consent`, `sharing_mode`, revocation blocks future events). An org registers an integration for `reward.transaction.created`, `reward.redemption.updated` and `reward.reversed`.
  - **Inbound:** connected apps send 10-19 `ExternalActivityEvent`s (unique `(integration_id, external_event_id)`, no answers, server-calculated award).
  - Delivery follows **Standard Webhooks** (Apache-2.0): `webhook-id` = entry id (an idempotency key for receivers), HMAC-SHA256 signature, secret rotation.
  - A transactional outbox table is written in the same transaction as the entry and delivered by a scheduled command.
  - The payload carries a **pseudonymous holder id per org**, never an email.
- **Partner API (later):** org-scoped integration credentials with scopes (`rewards:read`, `activity:submit`) through `RewardSourcePort` / `ExportPort`. Never a direct ledger write (10-19).

---

## 8. Money: kept behind a hard boundary (not in v1)
- **Storing redeemable money** for people is regulated in Sri Lanka:
  - Under the Payment Cards and Mobile Payment Systems Regulations No. 1 of 2013 (Payment and Settlement Systems Act No. 28 of 2005), operating a mobile e-money or payment system needs a **CBSL licence**.
  - e-money wallets have KYC-tiered limits (CBSL PSD Circular No. 4 of 2023).
  - There are also AML/KYC, tax and refund duties.
  - Research-ethics boards usually also review cash incentives (undue inducement).
- **Rule:** Feedora **never holds or moves money in v1**. The `money` asset type is registered as *reserved* and `RewardPolicy` validation rejects it. That matches 10-19: "Do not describe them as cash or promise a cash value by default", and the pilot default is `redemption_mode='disabled'`.
- **If money is ever wanted:**
  - The org pays through **its own licensed provider** (bank transfer, eZ Cash/mCash-style wallet, or a gift-card partner) via a `MoneyPayoutRedeemer` adapter.
  - Feedora records only `payout.requested`/`payout.confirmed` facts with the provider's reference.
  - A double-entry `IssuerPort` adapter would be needed.
  - Before enabling it: legal review, KYC flows, per-org contracts.

---

## 9. ADRs

| ADR | Decision | Why | Consequence |
|---|---|---|---|
| **R1 Ledger is the single source of truth** | All reward state (points, badges, vouchers, prizes, later money) is append-only `RewardTransaction` (10-19), and everything else is a projection | History and audit matter. Today a mutable column loses the why | Dual-write period. `points_earned` becomes a compatibility projection |
| **R2 Single-entry journal with an implied counter-account** | v1 stores signed `points_delta` with `transaction_type`, scope and `program_key`. Double-entry only through an `IssuerPort` adapter when money or partners need it | Points don't need balanced books, and it keeps the core tiny on SQLite/MySQL | Postings can be derived later. No migration of history is needed |
| **R3 Rules are versioned declarative data with registered kinds** | `RewardPolicy` versions (immutable, hash-versioned, with a `document`) hold rules naming registered evaluators. No user-supplied code or DSL | Safe multi-tenant design. Reproducible. Mirrors `SurveyPolicyRevision` | New rule kinds need a code release (deliberate) |
| **R4 Personal organisation for individuals** | Individuals own through `Organization(org_type='personal')`, created only by an explicit action, never at sign-up | One ownership and authorisation path (membership), while a global account stays not-an-organisation (10-22 audit) | One extra row per individual creator |
| **R5 Platform is a first-class scope; one scope per reward (settled)** | Platform policies have `scope_type='platform'` and a null `organization_id`. Every transaction is in exactly one scope; org points never feed platform points | Already settled in 10-19, the 10-22 audit and the scope doc; reuses the existing check constraints | Platform-wide rewards need their own platform policy |
| **R6 Pin, never auto-recalculate** | Transactions pin `policy_version` + `survey_policy_version` + seed. Recalc = dry run + confirmed difference adjustments | Research integrity and trust | Admin tooling needed for corrections |
| **R7 Hexagonal extension** | Types, triggers, rule kinds, sources, issuers, redeemers, visuals, exporters and projections are registry-backed ports | Open for extension, closed for modification. Matches the app's port style and the engine's open `RewardType` | A bit more structure up front |
| **R8 Money out of v1** | `money` is reserved and rejected. Any future payout goes through a licensed provider adapter | CBSL licensing, KYC, AML | Vouchers and prizes cover v1 incentives |
| **R9 Export by open standards, consent-first** | JWS statement (v1), OB 3.0 and Standard Webhooks later, all behind 10-19 `DataSharingConsent`, pseudonymous ids | Connectable to other apps without lock-in or PII leaks | Key management (one env key, rotation via JWKS) |

---

## 10. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Double awards (retries, offline replays, concurrent submits) | Unique `idempotency_key` from `submission_key`. Insert in the submit transaction. Replay reads the existing transactions (same pattern as `IntegrityError` handling at `api_views.py` ~l.2563) |
| Drift during dual-write | `manage.py rewards parity` asserts `Σ ledger points == Σ Response.points_earned` per holder and scope. Run in tests and before switching reads (RW4) |
| Policy-version churn when RW2 fixes the reward keys in the fingerprint | Only surveys that actually use `rewards`/`negative_reinforcement` get a new revision. Attempts started before it get `policy_changed` 409 once, which the app already handles (`domain/prepareSurveyForParticipation.ts`, `components/OfflineSyncBanner.tsx`) |
| Web behaviour change when web and API share one calculator (RW2) | Call it out in the commit and tests. Web gains the variable bonus and control/quality zeroing, matching the app |
| Voucher code leak (today) | RW3: reveal only in the receipt or redemption. Meta masks the code for non-managers |
| Abuse (many guests, straight-lining, grant misuse) | Quality gate, grant caps and mandatory notes, actor audit, rate limits on guest sessions, the leaderboard counting only accounts if the org chooses |
| Rule changes confound a study | Policy version pinned per transaction and per response. Warn when changing a policy used by a survey with responses |
| Privacy across organisations | Scope-keyed projections (never summed across scopes). No cross-org boards. Pseudonymous export ids. Aggregates still gated by `share_aggregate_stats_to_platform` |
| Python/TS estimate mismatch | Golden vectors JSON copied into both repos with a checksum test. The server receipt always wins |
| SQLite/MySQL locking | Same transaction and retry wrapper as submit (`_retry_sqlite_locked_read`). Entries are small inserts |
| Money and regulatory exposure | §8 boundary, enforced in validation |

---

## 11. What stays deliberately simple in v1
- No rule DSL and no user code: six registered rule kinds and one trigger (`submission.accepted`).
- No double-entry, no money, no partner API.
- No balance cache table: `Sum()` over indexed columns is enough at research scale.
- Levels are derived, not stored. Streaks come later.
- One default `RewardPolicy` per scope (`program_key='recognition'`, `redemption_mode='disabled'`), plus optional per-survey overrides (today's `features`).
- Exports: the signed personal statement; Open Badges 3.0 and signed webhooks exist but are off by default.
- Emoji-first visuals. Images optional, by URL + hash.
- Synchronous, in-transaction awarding. No message broker; a transactional outbox only when webhooks arrive.

---

## 12. Plan: RW slices (small, reversible, additive)

Branches: Django `feat/native-parity-api` (or a new local `feat/rewards-ledger` stacked on it); app `feat/native-parity`. The per-slice gate is the same as `IMPLEMENTATION_PLAN.md`:
- full `manage.py test`, `check`, `makemigrations --check`, `check --deploy`;
- in the app, `tsc --noEmit` and vitest;
- one commit per slice;
- local only.

| Slice | Scope | Files | Migration | Contract | Tests | Rollback |
|---|---|---|---|---|---|---|
| **RW1 Ledger in shadow mode (recommended first)** | New Django app `rewards` with `RewardTransaction` (10-19 fields + extensions, §4.4; `program_key='recognition'`, `asset_code='points'`, `policy_version` blank until RW5; scope copied from the response). Immutable `save()`/`delete()`, read-only admin. Helper `record_submission_points(response, total, trace)` called from the API submit right after `response_obj.save(update_fields=['points_earned'])` (`api_views.py` l.2548) and the web submit (`surveys/views.py` l.589), same transaction. Idempotency key `earn:points:<submission_key or response:<pk>>`. Backfill: one `earn` transaction (`source_type='survey_response'`) per existing Response with `points_earned > 0`, `metadata.reason_code='legacy.backfill'`, `occurred_at=completed_at`, holder from `user`/`guest_principal`/`guest_participant_id`. Command `rewards parity` | `rewards/{apps,models,admin,services}.py`, `rewards/management/commands/rewards_parity.py`, `settings.py` INSTALLED_APPS, `api_views.py`, `surveys/views.py` | `rewards/0001` CreateModel, `0002` RunPython backfill (reverse deletes only backfilled rows) | **none** (reads unchanged) | replay → one row; concurrent submit → one row; scope equals the response's scope; backfill sum == `Sum(points_earned)`; guest and claimed guest; entry update/delete raises; zero-point submit writes nothing | `git revert` + `migrate rewards zero` (the table is the only thing touched) |
| RW2 One calculator, deterministic | `rewards/engine.py` with the six v1 evaluators behind `RuleEvaluatorPort` and a registry. Both submits call it. Seeded variable bonus. `metadata.rule_trace` stored on the transaction. Fix the `_policy_revision_document` reward keys (add `rewards`, `negative_reinforcement`). Golden vectors `rewards/fixtures/reward_vectors.json` | `rewards/{ports,registry,engine}.py`, `surveys/points.py` (delegates), `api_views.py`, `surveys/views.py` | none | none (values identical except the documented web parity fix) | vectors; web == API for the same input; same seed → same bonus | revert |
| RW3 Voucher reveal only on completion | Receipt adds `voucher` (additive). Then meta drops `voucher.code` for non-managers. App: `surveyFeatureDisplay.ts` reads the voucher from the receipt first. Modelled as a zero-cost `RewardOffer` (`reward_kind='voucher'`, `fulfillment_mode='code'`) auto-redeemed on completion: a `Redemption` straight to `fulfilled`, no points spent | `api_views.py`, app `domain/surveyFeatureDisplay.ts`, `app/index.tsx` | none | additive receipt field; meta field masked (app updated first) | code absent from meta for respondents; present in receipt; replay doesn't duplicate | revert |
| RW4 Reads from the ledger | `_scope_total_points`, `_principal_total_points`, `_platform_total_points`, history, leaderboard and `_serialize_user` sum ledger points **per scope** (the account-wide `totalPoints` stays a compatibility sum, not a balance). One `badges_for(holder, scope)` helper replaces the 3 copies. API stops `F()`-incrementing `RespondentProfile.total_points` (it becomes a recomputed cache, as on the web) | `api_views.py`, `rewards/projections.py` | none | **identical** JSON | parity before/after; contract-shape tests | revert (column still written) |
| RW5 Reward policies | `RewardPolicy` (10-19 fields + `document`, immutable versions, scope check constraint). Optional `programKey` in the survey policy document. Seed the platform policy + one per org reproducing today's constants. Transactions pin `policy_version`. Meta adds a `rewardPolicy` snapshot. `RewardTypePort` registry (points, badge, voucher; money rejected) | `rewards/models.py`, `api_views.py` (meta, `_policy_revision_document`) | `rewards/0003` create, `0004` seed (reverse deletes seeded) | additive meta field | published version immutable; scope check enforced; seeding reproduces current totals; `money` rejected | revert + migrate back |
| RW6 Personal organisation | `org_type='personal'` (choices-only), partial unique constraint, `ensure_personal_org(user)`. The studio create path offers "create as myself", which creates it on that explicit action. Registration creates **no** org (aligning web `register_creator` with the scope doc) | `accounts/models.py`, `accounts/services.py`, `api_views.py`, `accounts/views.py` | `accounts/0009` AlterField + AddConstraint | additive (`organizations[]` may show `personal`) | one per person; survey created → personal scope; membership owner | revert + migrate back |
| RW7 App reads holdings and visuals | `IRewardsPort` + `DjangoRewardsAdapter`, snapshot cache by version, `domain/rewards/{estimate,standing,renderAsset}.ts`, golden-vector vitest, remove client `Math.random` bonus, pending entries from the outbox | app `domain/ports/IRewardsPort.ts`, `adapters/DjangoRewardsAdapter.ts`, `domain/rewards/*`, `adapters/FeedoraRewardAdapter.ts`, `components/AccountDrawer.tsx` | n/a | consumes additive fields | vectors pass in TS; offline render | revert |
| RW8 Org policy editor | `GET/POST /api/v1/entities/<id>/rewards/policies/<program_key>/` (owner/admin) → new `RewardPolicy` version, validated against registries. Native editor (currencies, values, levels, badges, emoji, colours with contrast guard) | `api_views.py`, `api_urls.py`, app `app/rewards-editor.tsx` | none | additive endpoint | non-admin 403; invalid kind 400; version created | revert |
| RW9 Badges as awarded facts | `badge_threshold` evaluator writes badge transactions (`asset_code='badge:<key>'`, per scope). Backfill Bronze/Silver/Gold with `occurred_at` = the date of the nth response. Projections read badge transactions | `rewards/engine.py`, migration | `rewards/0005` backfill | identical `badges` shape (+ `earnedAt` additive) | thresholds; no loss on rule change | revert + migrate back |
| RW10 Grants, offers and redemption | `OrgGrantSource` (`source_type='organization_grant'`); grants endpoint; 10-19 `RewardOffer` + `Redemption` lifecycle + `RewardOfferCode`; `RedeemerPort` (code/manual); redemptions endpoint; caps; only when `redemption_mode` allows | `rewards/*`, `api_views.py`, `api_urls.py` | `rewards/0006` RewardOffer, Redemption, RewardOfferCode | additive endpoints | caps; idempotent `clientRequestId`; insufficient scoped balance 409; rejection refunds; code single-use; guest can't redeem | revert + migrate back |
| RW11 Corrections and recalc | `reversal`/`adjustment` admin endpoint + `manage.py rewards recalc --dry-run/--apply` | `rewards/*` | none | additive | reversal once; diff equals replay | revert |
| RW12 Export and integrations | `ExportPort`: signed JWS statement first; then 10-19 `ExternalIntegration` + `DataSharingConsent` + `ExternalActivityEvent`; then OB3 and Standard Webhooks with a transactional outbox | `rewards/exporters/*`, `rewards/integrations/*` | `rewards/0007` integrations, consent, outbox | additive endpoints | signature verifies; pseudonymous ids; retries idempotent | revert |
| RW13 Cleanup | `Response.points_earned` documented as a projection; stop writing `RespondentProfile.total_points`; later, retire the `features.points/rewards` overrides into `RewardPolicy` versions (a data migration with a reverse) | various | last and separate | none | parity | backup first |

**Slice status (2026-10-30, local only, nothing pushed):** All RW1-RW12 slices are in, server on research `feat/native-parity-api`, app on form-builder `feat/native-parity`.

- Server commits:
  - RW1 `221fc44`, voucher fix `62cbbe5`, RW2 `817e7d2`, RW5 `bf4aa31`, RW4 `fc04aed`, RW6 `2a202ae`.
  - RW8 + RW10-RW12 `97e7309`, managed programs `7ea34ec`.
  - RW9 stored badges `f5f920f`; per-survey program `98cbbbd` + `b036ff7`.
  - RW3 completion offers `541d771`; platform offers `c7b7c17`.
  - RW11 rebuild command `23a0eac`; RW12 OB3 + webhooks `bcc1c1a` + `35dd401`.
- App commits: RW7 `a930b16`, Rewards tab + admin `b9419af`, ports `49cfaeb`, screens `3606dbc`.
- Differences from the rows above:
  - The RW1 helper is `rewards.services.record_response_points`, and the parity command is `reconcile_rewards`.
  - The recalc command is `rebuild_reward_projections`.
  - Badges are ledger rows (`asset_code='badge:<key>'`, `source_type='badge_award'`, +1), not a separate model. The account-wide `badges` list is the union of the per-scope awards.
  - The survey's program lives in `features.rewardProgram`, which the survey revision pins. No new column was needed.
  - The completion voucher is a `RewardOffer` with `purpose='survey_completion'`. By default it uses one shared code; an admin can switch it to a code pool.
  - Webhooks are an outbox adapter (`rewards/webhooks.py`), not an `ExportPort`.
- Defaults:
  - Org redemption is off until an admin turns it on.
  - Spending lowers the balance, never standing or levels.
  - Grants are capped at 500 per grant and need a note.
  - A survey whose chosen program is not live falls back to the scope default.
  - Thank-you vouchers go to guests too. An empty code pool means no voucher, but the points still count.
  - A reversed badge is never re-issued automatically.
  - Platform offers and grants are staff-only.
  - Open Badges and webhooks are both **off** (`FEEDORA_OPEN_BADGES_ENABLED`, `FEEDORA_WEBHOOKS_ENABLED`). Credentials are unsigned until `FEEDORA_OPEN_BADGES_SIGNING_KEY` is set.
  - New integrations need each person's consent (`requires_consent=True`). People are identified to an integration by a per-integration pseudonym.

**Operating the exports (no secrets in the repo):**

- Keys and flags come from the environment only; `.env.example` lists them, with a one-line key generator.
- Each webhook integration gets its own `whsec_…` secret, generated by the server. It is shown once, at creation.
- Run `python manage.py deliver_reward_webhooks` every minute (cron). It retries at 1 min, 5 min, 30 min, 2 h and 8 h, then marks the delivery `failed`.
- Receivers verify the `webhook-id`, `webhook-timestamp` and `webhook-signature` (`v1,<base64 HMAC-SHA256 of id.timestamp.body>`) headers, as in the Standard Webhooks libraries.
- Open Badge credentials follow OB 3.0 (`OpenBadgeCredential`, VC 2.0 context). The recipient is a salted hash, never an email. A signed credential is a VC-JWT (EdDSA), and its key is published in `/.well-known/feedora-rewards-jwks.json`.
- Fixing drift: run `rebuild_reward_projections --dry-run` first. Then `--award-missing-badges`, and, only if needed, `--apply-corrections --actor <staff> --note "<why>"`. Corrections are appended as compensating `adjustment` rows; nothing is rewritten.

**Recommended first slice: RW1 (ledger in shadow mode).** It needs no decision, changes no API or UI, is fully reversible (one new table), and starts recording trustworthy history immediately. Every later slice reads from it. It's about 250 lines plus tests.

**Scope of points: decided, not open.**
- An organisation survey earns only that organisation's points. Platform points come only from platform-scope activity, and a platform-wide reward is a separate platform `RewardPolicy`, never a sum of organisation points.
- Sources: [10-19 schema](../apps/feedora-showcase/docs/architecture/2026-10-19-feedora-rewards-and-cross-app-schema.md) §"Reward policy and offers" and its acceptance criteria; [10-22 audit](../apps/feedora-showcase/docs/architecture/2026-10-22-scope-rewards-and-regression-audit.md) §"Scope and reward contract"; [`research/docs/platform-and-organization-scope-sharing.md`](../research/docs/platform-and-organization-scope-sharing.md).

**Nothing blocks RW1–RW9.** Ledger owner decided 2026-10-30 (Naveen): Feedora Django server for now; 10-19 open decision 2 is closed.

---

## 13. Sources (prior art, permissive or open specs, patterns only, no code copied)
- Martin Fowler, *Event Sourcing*: https://martinfowler.com/eaaDev/EventSourcing.html
- *Accounting Entry*: https://martinfowler.com/eaaDev/AccountingEntry.html
- *Retroactive Event*: https://martinfowler.com/eaaDev/RetroactiveEvent.html
- *Reversal Adjustment* and *Difference Adjustment*: https://martinfowler.com/eaaDev/ReversalAdjustment.html, https://martinfowler.com/eaaDev/AccountingNarrative.html
- TigerBeetle (Apache-2.0): immutable transfers, reversals as new transfers, a ledger per asset. https://github.com/tigerbeetle/tigerbeetle, https://docs.tigerbeetle.com/single-page/
- Formance Ledger (MIT core): append-only, multi-asset including loyalty points, bi-temporal history. https://www.formance.com/platform/ledger
- 1EdTech Open Badges 3.0 (VC Data Model 2.0): https://www.imsglobal.org/spec/ob/v3p0, https://www.w3.org/TR/vc-data-model-2.0/
- Standard Webhooks (Apache-2.0): https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
- OWASP Webhook Security Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Webhook_Security_Cheat_Sheet.html
- Gamification engines, for event-condition-action rules and per-game point types and badges:
  - smartcommunitylab gamification engine (Apache-2.0): https://github.com/smartcommunitylab/smartcampus.gamification
  - Oasis (Apache-2.0): https://github.com/isuru89/oasis
- CBSL, Payment Cards and Mobile Payment Systems Regulations No. 1 of 2013: https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/laws/cdg/Reg_2013_1_e_0.pdf
- CBSL, PSD Circular No. 4 of 2023 (e-money limits and KYC): https://www.cbsl.gov.lk/sites/default/files/cbslweb_documents/laws/cdg/psd_circular_no_04_of_2023_e.pdf
