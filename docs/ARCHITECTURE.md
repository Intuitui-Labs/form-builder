---
title: "Feedora: target architecture (native-only hybrid → native)"
status: "proposed"
created: 2026-10-29
author: "Grok Bot for Naveen Kumara (NeevSK)"
tags: [architecture, feedora, django, expo, adr]
---

# Feedora architecture

Sources of truth: the Expo app `apps/feedora-showcase` (this repo, branch `wip/feedora-phase-2-foundation`) and the Django API in `NeevSK/research` on `feat/phase-1-backend-hardening`. That branch is extended locally on `feat/response-guest-principal` and `feat/native-parity-api`. `master` of `research` is the original coupled site. It counts only as legacy.
App paths below are relative to `apps/feedora-showcase/src/`. Django paths are relative to the `research` repo root.

> **Rewards context in depth:** [REWARDS_ARCHITECTURE.md](./REWARDS_ARCHITECTURE.md): append-only reward ledger, org-owned versioned programs, ports and adapters, RW slices.

## 1. Context and goals

Feedora is a research survey platform. **Organisations** (universities, companies) run **surveys** (HMSAM gamification studies and standard forms). **Participants** answer them, as guests or with accounts, and earn scoped **rewards**. Creators read **analytics** and export data.

Goals, in order:
1. **One trustworthy backend.** Django owns identity, scope, policy and data. Clients never decide scope or points (`api_views.py` `_survey_scope` l.70-78 already enforces this).
2. **Native-first client.** The Expo app reaches feature parity with the Django pages, so no WebView is needed (ADR-001).
3. **Clean boundaries.** Organisation, Survey, Person and App can evolve independently. This extends the ports and adapters already in the app (`domain/ports/*`) and the scope/membership model already on the API branch.
4. **Safe to deploy.** Settings fail closed, one HTTPS host, secrets only from the environment.
5. **Reversible change.** Additive migrations and additive API contracts only (ADR-004).

Non-goals for now: multi-region, public cross-organisation ranking (explicitly not implemented, see `docs/platform-and-organization-scope-sharing.md`), Apple sign-in.

## 2. Bounded contexts

| Context | Responsibility | Django (models / views) | App (ports / domain / adapters) |
|---|---|---|---|
| **Organisation** | Tenants, membership and roles, aggregate-sharing consent | `accounts/models.py` `Organization` l.25, `OrganizationMembership` l.54. `api_views.py` `api_entity_create` l.1052, `api_my_entities`, `api_entity_join`, platform-sharing | `domain/entities.ts`, `domain/types.ts` `Entity`, `components/OrganizationPicker.tsx`, `OrganizationPlatformSharingControl.tsx` |
| **Survey** | Instruments, questions, theme, features, participation policy, attempts | `surveys/models.py` `Survey` l.23, `Question`, `MCQOption`, `SurveyPolicyRevision` l.222, `SurveyAttempt` l.256, `SurveyAdmissionGrant` l.303. `surveys/policy.py` | `ITransportPort.ts`, `ICreatorStudioPort.ts`, `surveyRewardPolicy.ts`, `prepareSurveyForParticipation.ts`, `DjangoStudioAdapter.ts` |
| **Person** | Accounts, personas, guest principals, claim, profiles | `accounts/models.py` `User` l.7, `GuestPrincipal` l.102, `CreatorProfile`, `RespondentProfile`. `api_guest_session` l.517, `api_guest_claim` l.568. `accounts/permissions.py` (new) | `IAuthPort.ts`, `domain/identity.ts` (`PrincipalId`), `authTypes.ts`, `DjangoAuthAdapter.ts`, `guestCredentialStore*.ts` |
| **Participation** (part of Survey) | Responses, answers, idempotent submission | `Response` l.162 (with `submission_key`, `scope_*`, `guest_principal`), `Answer`. `api_survey_submit` l.2064 | `FeedoraOutboxStorage.ts`, `recordRemoteSubmissionReceipt.ts`, `ScopedDraftStorage.ts` |
| **Rewards** | Points, levels, standings per scope | `surveys/points.py`, `accounts/utils.py` `get_level_info`, `_scope_total_points` l.580, `api_leaderboard` l.1272 | `domain/points.ts`, `levels.ts`, `IContributionPort.ts`, `FeedoraRewardAdapter.ts` |
| **Analytics** | Reliability, HMSAM scores, distributions, export, opt-in aggregates | `surveys/analytics.py`, `surveys/hmsam.py`, `PlatformSharedAggregate` l.204, `api_survey_analysis`, `api_survey_export` | `IMeasurementPort.ts`, `HmsamMeasurementAdapter.ts`, `app/dashboard.tsx` |
| **App (client/platform)** | Which client is calling, its version and capabilities | today only `Response.platform/app_version` (free text, l.177-178) plus a UA sniff (`api_views.py` ~l.2216) | `authComposition.ts`, `config.ts`, all adapters |

Rewards and Analytics are their own contexts because they have different consistency needs. Rewards are per-principal and per-scope and must stay in sync with submits. Analytics is read-heavy, eventually consistent, and privacy-gated.

## 3. Context map and contracts

```mermaid
flowchart LR
  subgraph Client["App context (Expo, native)"]
    UI[Screens: index / studio / dashboard / community]
    Ports[[IAuthPort / ITransportPort / ICreatorStudioPort / IEntityStore]]
    UI --> Ports
  end
  subgraph Server["Django (one HTTPS host)"]
    Person[Person: User, GuestPrincipal, profiles]
    Org[Organisation: Organization, Membership]
    Survey[Survey: Survey, Question, Policy, Attempt, Grant]
    Part[Participation: Response, Answer]
    Rewards[Rewards: points, levels, leaderboard]
    Analytics[Analytics: analysis, export, aggregates]
  end
  Ports -- "REST /api/v1 + session cookie + X-CSRFToken" --> Person
  Ports -- "REST /api/v1" --> Survey
  Ports -- "submit (idempotent submissionId)" --> Part
  Org -- "owns scope (org-<id>)" --> Survey
  Person -- "principal (user:<id> or guest:<uuid>)" --> Part
  Survey -- "policyVersion, scope" --> Part
  Part -- "points_earned per scope" --> Rewards
  Part -- "completed responses" --> Analytics
  Org -- "consent: share_aggregate_stats_to_platform" --> Analytics
```

Contracts. Upstream contexts publish these; downstream contexts conform to them.
- **Scope contract** (Organisation → Survey/Participation/Rewards): `ScopeRef = {kind:'platform', id:'platform'} | {kind:'organization', id:'org-<n>'}`. Server: `_survey_scope`. App: `domain/identity.ts` `scopeRefFromWire`. Scope always comes from the server.
- **Principal contract** (Person → Participation/Rewards): `user:<id>` or `guest:<uuid>`. Server: `_response_submission_key` (`surveys/models.py` l.10-20) and `SurveyAttempt.active_key`. App: `FeedoraOutboxStorage.ts` l.46-48. A claimed guest unions into its account (`_responses_for_principal` l.508).
- **Policy contract** (Survey → Participation): an immutable `SurveyPolicyRevision.version` echoed as `policyVersion` in meta, attempt start and submit. Stale attempts are rejected.
- **Submission receipt** (Participation → client): `{ok, responseId, principalId, scopeId, scopeKind, policyVersion, scopeTotalPoints, accountTotalPoints, platformPoints, totalPoints}` (`_response_receipt` l.618). Only additive changes allowed.
- **User contract** (Person → client): `_serialize_user` l.646. Fields `persona`, `role`, `organizations[]`, a singular `organization` (only when unambiguous), and points. Only additive changes allowed.
- **Capability contract** (Person × Organisation → Survey): `can_manage_surveys(user)` (`accounts/permissions.py`, commit `ec15b21`) and `_can_manage_survey(user, survey)`.

## 4. Current state vs target state

```mermaid
flowchart TB
  subgraph Current["Current (hardening branch)"]
    U1[User.role = one global persona] --> Gate1[creator capability via role OR membership]
    R1[Response.guest_participant_id string] -.-> GP1[GuestPrincipal]
    RP1[RespondentProfile.total_points counter] -.drift.- RSP1[Response.points_earned]
    P1[Response.platform free text and UA sniff]
    W1[Django pages: builder, add-features, edit, profile, dashboard]
  end
  subgraph Target["Target"]
    U2[User + persona preference] --> Gate2[can_manage_surveys: membership-first]
    R2[Response.guest_principal FK] --> GP2[GuestPrincipal]
    RSP2[Response.points_earned = single source] --> Std[standings per scope]
    P2[X-Feedora-Client header → Response.platform choices]
    N2[Native screens for every creator/respondent flow; web pages legacy]
  end
```

| Concern | Current (evidence) | Target | Milestone |
|---|---|---|---|
| Survey → org ownership | Done: `organization_scope` and a check constraint (`surveys/models.py` l.28-70) | keep | n/a |
| Guest link | String plus FK, dual-written (`91e19f0`) | FK becomes the read path, string retired | M1 (follow-up) |
| Capability | Helper in place (`ec15b21`) | membership-first; `User.role` is only a default persona | done/M1 |
| Points | Two counters (`surveys/views.py` l.590-600 vs `api_views.py` l.700-707) | `Response.points_earned` only | M1 |
| Profiles | Single owner org (`accounts/views.py` `my_profile`) | all active memberships | M1 |
| Client identity | UA sniff | `X-Feedora-Client` | M1 |
| Creator flows | Edit, delete, theme and features only on the web | `/api/v1` endpoints plus native screens | M2/M3 |
| Account recovery | allauth web only. API registration skips verification | API reset and verification | M2 |
| Google | Broken web link, no SocialApp, WebView-blocked | native id_token → `/api/v1/auth/google/` | M4 |
| Deploy | `DEBUG` defaults True, committed dev key fallback | fail closed, env-only secrets | M0 |

## 5. Identity and auth

- **Session and CSRF (kept, ADR-002).** `POST /api/v1/auth/login/` creates a Django session (`sessionid`, `csrftoken`, SameSite=Lax). The app sends `credentials: 'include'` and `X-CSRFToken` for mutations (`DjangoStudioAdapter.ts` `mutationHeaders` l.19-33 reads `csrfToken` from `auth/me`). React Native's `fetch` uses the platform cookie store on iOS and Android, so no WebView cookie bridge is needed once the app is native-only.
- **Personas.** `persona_allowed(user, persona)`: anyone can be a respondent. The creator persona needs `role='creator'` or staff. Survey management needs `can_manage_surveys`, which also admits an active owner or admin membership. Web and API logins share the rule (`accounts/permissions.py`).
- **Guests and claim.** `POST /api/v1/guest/session/` issues an opaque token. Only its SHA-256 is stored (`GuestPrincipal.token_hash`), and the app keeps it in `expo-secure-store` (`adapters/guestCredentialStore.native.ts`). `POST /api/v1/guest/claim/` binds the guest to the signed-in account and consolidates attempts (`_claim_guest_principal` l.524). Responses keep their guest link and are unioned on read.
- **Google (ADR-003).** A native SDK returns an `id_token` for the Web client ID. The app POSTs it to `/api/v1/auth/google/`. Django verifies the signature against Google's JWKS, plus `iss`, `aud` (an allow-list from the environment), `exp` and `email_verified`. It links to an existing account only when Google is authoritative for the email (Gmail, or a Workspace `hd`). Otherwise it creates the account or returns 409. Then it calls `login()`, so the rest of auth is identical to password login. Behind a feature flag (`FEEDORA_GOOGLE_LOGIN_ENABLED`).
- **Password reset and email verification** reuse Django's `default_token_generator` and the existing `EmailVerificationCode` model, exposed under `/api/v1/auth/*`.

```mermaid
sequenceDiagram
  participant App
  participant G as Google SDK
  participant API as Django /api/v1
  App->>G: signIn() (dev build)
  G-->>App: idToken (aud = WEB client id)
  App->>API: POST /auth/google/ {idToken, persona}
  API->>API: verify JWKS sig, iss, aud∈allow-list, exp, email_verified
  API->>API: find/create user (link only if Google-authoritative)
  API-->>App: Set-Cookie sessionid, csrftoken; {ok, user, csrfToken}
  App->>API: subsequent calls with cookie + X-CSRFToken
```

## 6. Data ownership

| Data | Owner context | Write path | Readers |
|---|---|---|---|
| User, credentials, personas | Person | auth endpoints, admin | all (via `_serialize_user`) |
| GuestPrincipal | Person | `guest/session`, `guest/claim` | Participation, Rewards |
| Organization, Membership | Organisation | `entities/*`, web register | Survey (scope), Analytics (consent) |
| Survey, Question, MCQOption, theme, features | Survey | `surveys/create`, `surveys/<uuid>/edit|features|policy|publish|delete` | Participation, Analytics |
| SurveyPolicyRevision | Survey (immutable) | `_ensure_policy_revision` | Participation |
| Response, Answer | Participation | submit only | Rewards, Analytics |
| Points / levels | Rewards (derived from `Response.points_earned`) | none (computed) | client, leaderboard |
| PlatformSharedAggregate | Analytics | submit projection, only with org consent | staff only |

Rule: a context only writes its own tables. Cross-context reads go through query helpers (`_responses_for_principal`, `_manageable_surveys`), not ad-hoc filters in views.

## 7. Deployment topology

```mermaid
flowchart LR
  Phone[Expo app iOS/Android] -- HTTPS --> Edge[TLS proxy / PythonAnywhere front]
  Browser[Legacy web pages] -- HTTPS --> Edge
  Edge -- X-Forwarded-Proto --> WSGI[Django WSGI]
  WSGI --> DB[(MySQL / SQLite dev)]
  WSGI --> SMTP[SMTP: reset + verification mail]
  WSGI --> GJWKS[Google JWKS - cached]
```

- **One HTTPS host** (e.g. `feedora.<domain>`) serves `/api/v1/*`, the legacy pages and `/static/`. Session cookies are host-only, `Secure`, `HttpOnly` (session), SameSite=Lax. No `SESSION_COOKIE_DOMAIN` is needed while everything is on one host.
- **Settings come only from the environment** (`feedora_project/settings.py`): `DJANGO_DEBUG` (default **false**), `DJANGO_SECRET_KEY` (required, with `DJANGO_SECRET_KEY_FALLBACKS` for rotation), `DJANGO_ALLOWED_HOSTS`, `DJANGO_CSRF_TRUSTED_ORIGINS`, `FEEDORA_CORS_ALLOWED_ORIGINS`, `DJANGO_DB_*`, `DJANGO_EMAIL_*`, `DJANGO_SECURE_HSTS_*`, `FEEDORA_GOOGLE_*`.
- **Static files:** `collectstatic` runs on deploy, and `staticfiles/` is not tracked (master already did this in `403e8cc`).
- **Secrets:** master's committed `SECRET_KEY` (in history since `3020c8d`) is compromised and must not be reused. Generate a new key per environment.

## 8. Security (OWASP API Top 10 and MASVS basics)

| Risk | Control in Feedora |
|---|---|
| API1 broken object-level auth | `_can_manage_survey`, `_manageable_surveys`, principal-scoped queries. Every new endpoint goes through them (tests per endpoint) |
| API2 broken auth | Django sessions, password validators, `persona_allowed`. Google tokens verified server-side. Reset tokens are single-use with an expiry |
| API3 property-level auth | Explicit allow-lists of editable fields (pattern of `allowed_create_access_keys`). Server-only fields (scope, points) are never accepted |
| API4 resource consumption | `SurveyAccessCodeAttempt` throttle. Bounded list sizes (≤25 prerequisites). Add throttles for login, reset and Google |
| API5 function-level auth | `can_manage_surveys` for creator endpoints. `is_staff` for aggregate stats |
| API8 misconfiguration | Fail-closed settings, `check --deploy` clean, HSTS, secure cookies, exact-origin CORS (`cors_middleware.py`) |
| API9 inventory | `openapi.json` and `docs/` endpoint. Update it with each new endpoint |
| MASVS-STORAGE | Guest token and session in `expo-secure-store`/the cookie jar. No secrets in the app bundle (`EXPO_PUBLIC_*` holds only public config) |
| MASVS-NETWORK | HTTPS only in release builds. Remove the hard-coded LAN IP (`config.ts` l.14) |
| MASVS-AUTH | Server-side session, no client trust of persona or points |
| Privacy | Aggregate sharing carries counts only (`PlatformSharedAggregate`). CSV export only for survey managers |

## 9. Observability

- Structured `logging` config (JSON in production) with request id, principal kind (`user`/`guest`, never e-mail), endpoint, status and latency.
- Business events logged at INFO: `survey.submitted`, `guest.claimed`, `auth.google.linked`, `survey.deleted`, `policy.revision.created`.
- Error reporting through `ADMINS`/mail or a Sentry-compatible DSN from the environment (optional, off by default).
- Health: `GET /api/v1/openapi.json` already works as a liveness probe. A DB-touching `/healthz` can come later.
- Client: the `X-Feedora-Client` header (M1) lets the server split metrics by iOS, Android and web.

## 10. Testing strategy

| Layer | Tool | Gate |
|---|---|---|
| Django unit/integration | `manage.py test` (174+ tests, `feedora_project/test_*.py`, `accounts/test_*.py`) | full suite green on every slice |
| Schema safety | `makemigrations --check --dry-run` | no drift |
| Deploy config | `check --deploy` with prod-like env | no errors; warnings reviewed |
| Concurrency | `test_hostile_concurrency.py` | unchanged |
| App types | `tsc --noEmit` in `apps/feedora-showcase` | no new errors |
| App/engine unit | `vitest` at the repo root | green |
| Contract | additive-only: tests assert existing response keys are still present (e.g. `test_api_login_response_shape_unchanged`) | per endpoint |
| Manual device | dev build on iOS and Android for Google sign-in | before enabling the flag |

## 11. ADRs

### ADR-001 No WebView: native-only client
- **Status:** accepted (29 Oct 2026).
- **Context:** the app contains no `react-native-webview`. Every Django page it would embed (builder, add-features, profile, dashboard) is either already native (`app/studio.tsx`, `app/dashboard.tsx`, `components/AccountDrawer.tsx`) or missing only a small API. WebViews would bring cookie syncing, Google's embedded-browser block (`disallowed_useragent`), mobile CSS work and `window.open`/download handling.
- **Decision:** don't add WebViews. Close the gaps with `/api/v1` endpoints (M2) and native screens (M3). Keep the Django pages as a legacy web client and the staff admin.
- **Consequences:** more API surface to secure and test. One UX. No cookie bridge.

### ADR-002 Session cookies (not bearer tokens) for the native client
- **Status:** accepted.
- **Context:** the app already works with Django sessions plus CSRF (`DjangoAuthAdapter`, `DjangoStudioAdapter`). The guest flow already uses a header token for unauthenticated principals.
- **Decision:** keep session cookies for accounts, served from one HTTPS host. Native `fetch` keeps them in the OS cookie store. Keep `X-Feedora-Guest-Token` for guests. Revisit tokens (e.g. allauth headless `X-Session-Token`) only if a third-party client or a cross-domain API appears.
- **Consequences:** CSRF must stay enforced for mutations, and CORS stays exact-origin. No refresh-token machinery.

### ADR-003 Google sign-in via native id_token, verified by Django
- **Status:** accepted, behind a flag.
- **Context:** the web OAuth link is broken (`templates/accounts/login.html` l.64 points to `/accounts/google/login/` while allauth is mounted at `/auth/`), there is no `SocialApp`, and Google blocks WebViews.
- **Decision:** use `@react-native-google-signin/google-signin` (MIT) in a dev build. Its `idToken` goes to `POST /api/v1/auth/google/`, verified with PyJWT's `PyJWKClient` (MIT, already a dependency) following Google's server-side verification guidance. Link existing accounts only when Google is authoritative for the email.
- **Consequences:** needs Google Cloud OAuth clients (Web, iOS, Android plus SHA-1). Doesn't work in Expo Go. The web Google button is fixed or removed separately (M5).

### ADR-004 Additive-migration and additive-contract policy
- **Status:** accepted.
- **Decision:** every schema change is `AddField` (nullable or defaulted) plus a `RunPython` with a reverse that loses no data. Columns are only dropped in a later, separate slice after the read path has moved. API changes only add fields or endpoints. Existing keys, codes and status codes stay.
- **Consequences:** a temporary dual-write period (e.g. `guest_participant_id` and `guest_principal`). Every slice can be rolled back with `git revert` plus `migrate <app> <prev>`.

## 12. Credits (OSS patterns borrowed)
- Django deployment checklist and `check --deploy` (Django, BSD-3).
- Google id_token verification steps and the `PyJWKClient` usage pattern (PyJWT, MIT, mirroring `google-auth-library-python`, Apache-2.0, `google/oauth2/id_token.py`).
- `@react-native-google-signin/google-signin` Expo config-plugin setup (MIT).
- Principal-partitioned offline outbox: already in this app (`FeedoraOutboxStorage.ts`), in the spirit of WatermelonDB/RxDB sync queues (MIT). No code copied.
