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

## Progress

The actual status lives in the final report and in `DECOUPLING_PLAN.md` §6.
