---
title: "Feedora: implementation plan (M0–M5)"
status: "in progress"
created: 2026-10-29
author: "Grok Bot for Naveen Kumara (NeevSK)"
---

# Implementation plan

Companion to [ARCHITECTURE.md](./ARCHITECTURE.md). Everything is local only: no pushes, PRs or upstreams.

**Branches**
- Django: `feat/native-parity-api` in `research`, stacked on `feat/response-guest-principal`. That branch already has `91e19f0` (guest FK) and `ec15b21` (capability helper and login parity).
- App: `feat/native-parity` in this repo, stacked on `wip/feedora-phase-2-foundation`.

**Per-slice gate**
- Django: full `manage.py test`, `check`, `makemigrations --check --dry-run`, and `check --deploy` with a prod-like env.
- App: `tsc --noEmit` reports no new errors.
- One commit per slice.

**Rules:** additive API only (ADR-004). No field renames. Existing error codes and status codes stay.

---

## M0: Deploy safety

| Slice | Scope | Files | Contract | Migration | Tests | Rollback | Done when |
|---|---|---|---|---|---|---|---|
| M0.1 fail-closed settings | `DJANGO_DEBUG` defaults false. `DJANGO_SECRET_KEY` required unless DEBUG; in DEBUG an ephemeral random key, never a committed one. `DJANGO_SECRET_KEY_FALLBACKS` for rotation. `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` from env. In production: `SECURE_SSL_REDIRECT`, HSTS (env, default 3600), `SESSION_COOKIE_SECURE`/`CSRF_COOKIE_SECURE`, `SESSION_COOKIE_HTTPONLY`, `SECURE_REFERRER_POLICY`. SMTP email from env. CORS middleware's debug check defaults to false | `feedora_project/settings.py`, `feedora_project/env.py` (new), `cors_middleware.py`, `.env.example` | none | none | `test_settings_env.py`: prod without a key or hosts raises; DEBUG gives an ephemeral key; `check --deploy` has no errors | revert the commit | suite green; `check --deploy` shows 0 errors |
| M0.2 untrack build output | `git rm -r --cached staticfiles` (already ignored; master did the same in `403e8cc`) | `staticfiles/**` | none | none | suite | revert | `collectstatic` documented in deploy notes |

**Note:** master's committed `SECRET_KEY` is compromised (history since `3020c8d`). Never reuse it. Generate a new key with `python -c "from django.core.management.utils import get_random_secret_key as g; print(g())"`.

## M1: Remaining Person steps

| Slice | Scope | Files | Contract | Migration | Tests | Rollback | Done when |
|---|---|---|---|---|---|---|---|
| M1.1 one points source | The web submit stops incrementing `RespondentProfile.total_points` as a separate counter. It recomputes the cache from `_principal_total_points` (claimed guests included). The level-up mail compares before and after canonical totals. `respondent_profile` uses the same source and groups by `organization_scope` | `surveys/views.py`, `accounts/views.py` | none (`auth/me` already canonical) | none | profile total equals the API total, including claimed guest responses; grouping by organisation | revert | profile and API agree |
| M1.2 profiles list memberships | `my_profile`/`creator_profile` pass all active memberships and `_manageable_surveys`. Templates loop over them | `accounts/views.py`, `templates/accounts/*_profile.html` | none | none | creator with 2 orgs sees both; org-managed surveys listed | revert | |
| M1.3 client header | The server reads `X-Feedora-Client` (`ios`, `android`, `web`) and `X-Feedora-App-Version`, falling back to the payload and then the UA. Adds `Response.platform` choices (documented). CORS preflight allows `X-Feedora-Client`, `X-Feedora-App-Version` and the missing `X-Feedora-Access-Grant` | `api_views.py`, `cors_middleware.py`, `surveys/models.py` | additive request headers | choices-only `AlterField` | header wins over UA; unknown value becomes `web`/`mobile` fallback | revert plus migrate back | |

Follow-up after M1 has soaked: read guests through `Response.guest_principal`, then drop `guest_participant_id` in its own slice.

## M2: API gaps for native parity

All endpoints use session plus CSRF and the `{ok, ...}` / `{ok:false, code, error}` envelope, and are added to `openapi.json`.

| Slice | Endpoint(s) | Rules | Files | Migration | Tests | Rollback |
|---|---|---|---|---|---|---|
| M2.1 survey edit and theme | `GET /api/v1/surveys/<uuid>/edit/` returns the editable survey (questions with ids, options, theme). `POST` same path updates title, description, theme fields and questions. Only for `_can_manage_survey` | Updates existing questions in place (answers keep their FKs). **Refuses (409 `question_has_answers`) to delete a question, change its type, or remove an option that already has answers.** Validates question types and theme value lengths. Records a policy revision | `api_views.py`, `api_urls.py` | none | owner can edit; others get 403/404; answered question is protected; theme saved; shape | revert |
| M2.2 survey delete | `POST /api/v1/surveys/<uuid>/delete/` | Hard delete **only if the survey has no responses**. Otherwise 409 `survey_has_responses` (use unpublish via `publish/`) | same | none | empty survey deleted; with responses 409; non-manager 403 | revert |
| M2.3 add-features | `GET/POST /api/v1/surveys/<uuid>/features/` | Same semantics as the web `add_features` (`surveys/views.py` l.635): policy keys preserved, `policy_editor_required` 409 if they change | `surveys/views.py` (extract `apply_feature_update`), `api_views.py` | none | gamification saved; policy change refused; web route unchanged | revert |
| M2.4 profile update | `GET/POST /api/v1/auth/profile/` | Allow-listed fields: `displayName`, `avatar`, `company`, `bio`, `website` (creator); `gender`, `ageGroup` (respondent). Returns `_serialize_user` | `api_views.py` | none | allow-list enforced; invalid choice gives 400 | revert |
| M2.5 password reset | `POST /api/v1/auth/password/reset/` `{email}` (always 200), `POST /api/v1/auth/password/reset/confirm/` `{uid, token, newPassword}` | Django `default_token_generator` and password validators. Email body contains a code-style link | `api_views.py` | none | token works once; bad token 400; unknown email still 200 | revert |
| M2.6 email verification | `POST /api/v1/auth/email/verify/request/`, `POST /api/v1/auth/email/verify/confirm/` `{code}`. `_serialize_user` gains `emailVerified` (additive) | Reuses `EmailVerificationCode` (10-minute expiry). Marks allauth `EmailAddress` verified. **Does not block login** (product decision pending) | `api_views.py` | none | code confirms; expired code fails; field present | revert |

## M3: Native screens (`apps/feedora-showcase`)

| Slice | Scope | Files | Tests | Done when |
|---|---|---|---|---|
| M3.1 studio port and adapter | `ICreatorStudioPort`: `getSurveyForEdit`, `updateSurvey`, `deleteSurvey`, `exportResponsesCsv` | `domain/ports/ICreatorStudioPort.ts`, `adapters/DjangoStudioAdapter.ts` | typecheck | |
| M3.2 edit and delete | Studio list gets Edit and Delete actions. Edit loads into the builder and saves via `updateSurvey`. Delete confirms and handles `survey_has_responses` | `app/studio.tsx` | typecheck | |
| M3.3 CSV export button | Fetch `export.csv`, then share. Web: download blob. Native: `Share.share` with the CSV text (no new native dependency) | `app/studio.tsx` or `app/dashboard.tsx` | typecheck | |
| M3.4 authoring types | Add checkbox, dropdown and date to the question-type picker (the converter already renders them) | `app/studio.tsx` | typecheck | |
| M3.5 profile and recovery | Profile edit form, forgot-password, verify-email screens | `components/AccountDrawer.tsx`, `WelcomeScreen.tsx`, `DjangoAuthAdapter.ts` | typecheck | |
| M3.6 features editor | Native editor for mascot, points, badges, progress and voucher on `features/` | new component | typecheck | |

## M4: Native Google login (flagged)

| Slice | Scope | Files | Tests |
|---|---|---|---|
| M4.1 server | `POST /api/v1/auth/google/` `{idToken, persona?}`. Disabled unless `FEEDORA_GOOGLE_LOGIN_ENABLED=true`. Audience allow-list `FEEDORA_GOOGLE_CLIENT_IDS`. JWKS via `PyJWKClient` (cached). Checks iss, aud, exp, `email_verified`. Links an existing account only when Google is authoritative (`@gmail.com` or `hd`), else 409 `account_exists`. Creates respondents by default | `accounts/google_auth.py`, `api_views.py`, `api_urls.py`, `settings.py` | mocked JWKS with locally signed RS256 tokens: valid, wrong aud, wrong iss, expired, unverified email, link rules, flag off |
| M4.2 app | `@react-native-google-signin/google-signin` with config plugin, `GoogleSignInButton` behind `EXPO_PUBLIC_FEEDORA_GOOGLE_ENABLED`, `DjangoAuthAdapter.signInWithGoogle(idToken)` | `app.json`, `package.json`, `adapters/DjangoAuthAdapter.ts`, `WelcomeScreen.tsx` | typecheck. Device test needs a dev build plus Naveen's client IDs |

Naveen supplies: Google Cloud OAuth client IDs (Web, iOS with URL scheme, Android with the SHA-1 of the debug and release keystores).

## M5: Cleanups

| Slice | Scope | Files |
|---|---|---|
| M5.1 web Google link | Point the buttons at `/auth/google/login/` **only if** a SocialApp is configured. Otherwise hide them. Remove the dead `next=/set-role/...` (and the Apple link) | `templates/accounts/login.html`, `register_respondent.html` |
| M5.2 LAN IP | Remove the hard-coded `DEV_MACHINE_LAN_IP` (`src/config.ts` l.14). Require `EXPO_PUBLIC_API_BASE_URL` or the Expo `hostUri`, and fail with a clear message otherwise | `src/config.ts` and callers of `getDevMachineLanIp` |

## Progress (2026-10-29, local only, nothing pushed)

The API is on research branch `feat/native-parity-api`, stacked on `feat/response-guest-principal` (91e19f0 Step 1, ec15b21 Step 3). The app is on form-builder branch `feat/native-parity`. Each API slice passed the gate: full suite, `check`, `makemigrations --check`, and `check --deploy` with prod-like env (0 errors; W005/W021 left on purpose, since they are host decisions). Each app slice passed `tsc --noEmit` with no new errors (the 7 errors in `src/feedora.tsx` were already there).

| Slice | Repo | SHA | Tests |
|---|---|---|---|
| M0.1 fail-closed settings, secrets from env | API | ac35a9c | 182 |
| M0.2 stop tracking `staticfiles/` | API | 52428a6 | 182 |
| M1.1 one points source | API | ad9b7a9 | 184 |
| M1.2 profiles list memberships | API | 4cbf243 | 187 |
| M1.3 X-Feedora-Client header, `Response.platform` choices | API | 11b6d22 | 192 |
| M2.1 `surveys/<uuid>/edit/` (+theme) | API | 4e0fc07 | 201 |
| M2.2 `surveys/<uuid>/delete/` | API | f238eaf | 204 |
| M2.3 `surveys/<uuid>/features/` | API | bf7e6b2 | 209 |
| M2.4 `auth/profile/` | API | 5e212ba | 212 |
| M2.5 `auth/password/reset/` + `confirm/` | API | 44c5f93 | 217 |
| M2.6 `auth/email/verify/request|confirm/`, `emailVerified` | API | cc1818a | 221 |
| M4 `auth/google/` (flagged, mocked JWKS tests) | API | fff5225 | 235 |
| M5.1 web Google button fixed and hidden until configured; Apple and `/set-role/` links removed | API | 1933642 | 237 |
| docs (ARCHITECTURE, IMPLEMENTATION_PLAN) | app | 80717f8 | n/a |
| M3.1 studio port: edit/delete/export | app | a3d01c1 | tsc |
| M3.2 studio edit + delete UI | app | b1bd7ba | tsc |
| M3.3 per-survey Export CSV | app | 82ff779 | tsc |
| M3.4 checkbox/dropdown/date authoring | app | 04cacf6 | tsc |
| M3.5 auth port: reset/verify/profile | app | 8f80bc8 | tsc |
| M4 app: `signInWithGoogleIdToken` seam | app | c286423 | tsc |
| M5.2 remove hard-coded LAN IP | app | bc4eb9e | tsc |
| S0 account self-service foundation (emailVerified, getProfile, accountPort, form kit) | app | 5cebe9c | tsc + vitest 567 |
| S1 forgot password / reset screen (`/reset-password`, deep link) | app | ee48b9a | tsc + vitest 567 |
| S2 verify e-mail screen + non-blocking banner (`/verify-email`) | app | cd4448f | tsc + vitest 567 |
| S3 edit profile, creator + respondent (`/profile`) | app | 864f452 | tsc + vitest 567 |
| S4 survey theme editor (`/survey-theme`) | app | 4647cea | tsc + vitest 567 |
| S5 add-features editor (`/survey-features`) | app | 7b6f567 | tsc + vitest 570 |
| S6 native Google sign-in button, flagged (package 16.1.5, `app.config.js`) | app | aceef4f | tsc + vitest 570 + expo export web/android |
| R0 survey meta adds `btnPadding`, `btnFontSize`, `headerImageUrl`; new `GET surveys/<uuid>/header-image/` | server (feat/native-parity-api) | 861aa39 | full suite 241 OK + check + makemigrations --check + check --deploy |
| R1 survey theme resolution + contrast guard (`domain/surveyTheme.ts`) | app | 32b47ad | tsc + vitest 577 |
| R2 survey feature display logic (`domain/surveyFeatureDisplay.ts`) | app | ac14221 | tsc + vitest 587 |
| R3 survey runner renders theme and features | app | 7edf5d3 | tsc + vitest 587 + expo export web/android |
| R4 Studio survey cards: secondary actions in a "More" menu | app | 45c26f4 | tsc + vitest 587 + expo export web/android |
| RW1 rewards ledger in shadow mode: append-only `RewardTransaction`, dual-write from web + API submit, backfill, `reconcile_rewards` (see `docs/REWARDS_ARCHITECTURE.md` §12) | server (feat/native-parity-api) | 221fc44 | full suite 261 OK + makemigrations --check + check --deploy (W005/W021 only) |
| V1 voucher codes out of public survey details; code only in the submit receipt (`voucher`) and web completion page | server (feat/native-parity-api) | 62cbbe5 | full suite 268 OK + makemigrations --check + check --deploy (W005/W021 only) |
| V2 completion screen reads the voucher from the receipt; queued submits show it once synced | app | 4f7259b | vitest 593 (2 known import-resolution failures) + tsc (no new errors) |
| RW2 one deterministic award engine for web and API: rules from the policy document, seeded variable bonus, rule trace on each ledger row, golden vectors; survey revision now bumps on reward-setting changes | server (feat/native-parity-api) | 817e7d2 | full suite + makemigrations --check |
| RW5 versioned `RewardPolicy` per scope (platform + one per org), immutable versions pinned on ledger rows; meta adds `rewardPolicy`, receipt adds `rewardTransactions` | server (feat/native-parity-api) | bf4aa31 | full suite + makemigrations --check |
| RW4 balances, levels, badges (as policy data), history and leaderboards read the ledger per scope; `scopePoints` rows gain `balance` | server (feat/native-parity-api) | fc04aed | full suite (identical JSON + additive fields) |
| RW6 web creator sign-up creates no organisation; explicit "Just me (personal)" org | server (feat/native-parity-api) | 2a202ae | full suite + makemigrations --check |
| RW8, RW10-RW12 policy editor API, offers + codes, redemption lifecycle (idempotent, refunds by reversal), org grants via an issuer port, reversals, signed JWS statement (OB3/webhooks: ports only) | server (feat/native-parity-api) | 97e7309, 7ea34ec | full suite 310 OK + makemigrations --check + check --deploy (W005/W021 only) + `reconcile_rewards` 0 mismatches on a scratch DB |
| RW7 app rewards port, offline cache, persisted receipts/vouchers, pending entries, no client-side random bonus | app | a930b16 | vitest + tsc (no new errors) |
| RW7/RW8 app Rewards tab (wallet per scope, history, redeem) and org reward-program admin | app | b9419af | vitest 625 (2 known import-resolution failures) + tsc (only the 7 known errors) + expo export web/android |
| RW9 badges stored as ledger awards (`badge:<key>`, idempotent, backfill `0007`); profile, history, leaderboard and wallets read stored awards; `reconcile_rewards` reports owed badges | server (feat/native-parity-api) | f5f920f | full suite + makemigrations --check + migration round-trip |
| Per-survey reward program (`features.rewardProgram`, default = scope default, own scope only), pinned in the survey revision; `rewards/programs/`; features API adds `rewardProgram`/`rewardPrograms` | server (feat/native-parity-api) | 98cbbbd, b036ff7 | full suite |
| RW3 completion voucher as a `survey_completion` `RewardOffer` (shared code or code pool) granted as a zero-cost redemption; receipt `voucher` unchanged; data migration `0009` | server (feat/native-parity-api) | 541d771 | full suite + migration round-trip |
| Platform-wide offers: admin routes under `platform/rewards/` (staff only), paid from the platform balance only | server (feat/native-parity-api) | c7b7c17 | full suite |
| RW11 `rebuild_reward_projections` (`--dry-run`, `--scope/--holder/--program`, `--award-missing-badges`, audited `--apply-corrections --actor --note`); ledger never rewritten | server (feat/native-parity-api) | 23a0eac | full suite + dry run on the backfilled scratch DB |
| RW12 Open Badges 3.0 credential per badge award (VC-JWT when a key is set) and signed webhooks (Standard Webhooks HMAC, outbox `0010`, consent-gated, retries); both off by default | server (feat/native-parity-api) | bcc1c1a, 35dd401 | full suite 348 OK + makemigrations --check + check --deploy (W005/W021 only) + `reconcile_rewards` OK |
| App: admin port takes org or platform scope; wallets per program; platform offers; badges with dates and Open Badge export; sharing toggle; program pickers (admin, survey features); badge/voucher history rows; contrast and empty states | app | 49cfaeb, 3606dbc | vitest 642 pass (0 failing files) + tsc (only the 7 known errors) + expo export web/android |

App gate for S0-S6: `tsc --noEmit` shows only the 7 errors already in `src/feedora.tsx`. Root vitest: 570 pass. The two failing files (`showcase-domains`, `showcase-hotspots-and-diversity`) failed the same way before these changes: `apps/showcase-latest` imports `@intuitui-labs/form-builder-engine/ai`, which cannot be resolved. No server changes were needed for S0-S6.

R0-R4 (survey theme and features in the native runner): remote surveys use their background, fonts (mapped to system serif/sans/mono on native), header image, themed Next/Submit button, progress bar, mascot, per-question points badges, badges and voucher, following `respond.html` and `thank_you.html`. Points shown during the survey are an estimate that mirrors `surveys/points.py`. The completion screen shows the server's `pointsEarned` (and any variable bonus), or a pending estimate while the submit is queued. All of it reads from the cached survey meta, so it works offline; the outbox path is unchanged. The bundled HMSAM fixture and AirDrop manifests keep the showcase look.

Not done yet:
- Uploading a header image in the native theme editor (needs expo-image-picker and a native rebuild). It can be removed in the app; uploads stay on the web builder.
- Native runner: the mascot uses emoji rather than the web PNGs, question fonts only reach page titles (FieldControl has no font prop), there is no "leave survey?" modal, and gradient/striped progress bars are approximated without a gradient module.
- Web and server disagree on points when `features.points` is absent: the server awards default points, but the web page (and now the native runner) hides the per-question badges unless points are explicitly enabled.
- Sending `X-Feedora-Client` from the transport.
- `Access-Control-Expose-Headers: Content-Disposition`, so Expo web can read the server's CSV filename (the app falls back to a filename of its own).
