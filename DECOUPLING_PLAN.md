# Feedora: decoupling status and the steps left (Organisation / Survey / Person / App)

_Read-only review, 29 Oct 2026, ~20:20 IST (UTC+5:30). Nothing was pushed, committed, or sent to anyone._
_Your existing model is the source of truth. This plan only extends it._

> **Superseded for planning by [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).** This file remains as the evidence log.

> **Rewards (Organisation · Survey · Person · Rewards):** see [docs/REWARDS_ARCHITECTURE.md](docs/REWARDS_ARCHITECTURE.md) (ledger, programs, ports, RW slices).

| Clone | Branch | HEAD | vs remote |
|---|---|---|---|
| `/workspace/feedora-review` (Intuitui-Labs/form-builder) | `wip/feedora-phase-2-foundation` | `acb4dab` (24 Oct 2026, 20:18 IST) | 0/0 with origin; 4 commits ahead of `main` |
| `/workspace/feedora-review/research` (NeevSK/research) | `master` | `403e8cc` | 0/0 with origin |
| research `origin/feat/phase-1-backend-hardening` | (read via a temp worktree at `/tmp/hw`) | `eeacded` (24 Oct 2026, 06:58 IST) | 14 ahead / 1 behind master (missing `403e8cc` .gitignore fix) |
| research `origin/feat/respond-meta-endpoint` | — | `dd84233` | 6 ahead of master, **not** based on hardening |

Check on the hardening branch (local only): `manage.py check` is clean, `makemigrations --check` reports no changes, and the scopes/sharing, ownership and guest-principal suites pass (32 tests).

Unless a path says otherwise, `api_views.py` means `feedora_project/api_views.py`, models mean the hardening branch, and app paths are under `apps/feedora-showcase/src/`.

---

## 1. What your app and API branch already decouple

### App side (Expo, `apps/feedora-showcase/src`)
- **Ports (hexagonal boundary):** `domain/ports/IAuthPort.ts` (identity, with export split out into `IUserDataExportPort`, l.39-42), `ITransportPort.ts` (server seam: attempt start, access grant, submit, leaderboard, sharing), `IEntityStore.ts` (storage-agnostic, with `claimGuestIdentity` at l.29), `ICreatorStudioPort.ts`, `IContributionPort.ts`, `IMeasurementPort.ts`.
- **Adapters behind the ports:** `adapters/DjangoAuthAdapter.ts`, `DjangoStudioAdapter.ts`, `FeedoraHttpTransportAdapter.ts`, `LocalAuthAdapter.ts`, `SupabaseAuthAdapter.ts`, `SqliteEntityStore.ts`/`InMemoryEntityStore.ts`, `FeedoraOutboxStorage.ts` (the offline queue, partitioned by principal, l.46-48 and l.78, l.115), `ScopedDraftStorage.ts`. `authComposition.ts` l.11-25 picks one provider at the app boundary.
- **Organisation as an entity:** `domain/entities.ts` (`canonicalEntityId` turns `4` and `org-4` into `org-4`, plus `uniqueEntities`). `domain/types.ts` `Entity.scopeKind` (l.17) and `ContributionProfile` is per `entityId` (l.169-179). UI: `components/OrganizationPicker.tsx`, `OrganizationStandingCard.tsx`, `OrganizationPlatformSharingControl.tsx`.
- **Identity and scope contracts:** `domain/identity.ts`: `PrincipalId`, `ScopeId`, and the `ScopeRef` union `platform | organization`, with `scopeRefFromWire` validating what comes off the wire.
- **Survey policy:** `domain/surveyRewardPolicy.ts` (repeat-reward strategies), `prepareSurveyForParticipation.ts` (attempt key `owner:scopeId:accessUuid` at l.23, server reservation at l.43, adopting server scope at l.65-66), `recordRemoteSubmissionReceipt.ts` (profile keyed by `scopeId`, l.42), `eligibilityPresentation.ts`, `policyReviewSummary.ts`, `recoverAdmissionDeniedResponse.ts`.
- **Guest principals and claim:** `feedora.tsx` l.71 (`POST /api/v1/guest/session/`), l.287/317/343 (local claim), l.337 (`POST /api/v1/guest/claim/`). The transport sends `X-Feedora-Guest-Token` and `X-Feedora-Access-Grant` (`FeedoraHttpTransportAdapter.ts` l.116-117, 213-214).

### API side (`feat/phase-1-backend-hardening`)
- **Organisation split from User:** `accounts/models.py` `Organization.created_by` is a FK and is provenance only (l.33-40). Before this it was a OneToOne owner (master l.31). `OrganizationMembership(user, organization, role owner/admin/member, status)` with a unique pair (l.54-99) is the authorisation source. Migrations: `accounts/0003` (seeds owner memberships), `0007` (renames `user` to `created_by`, now a non-unique FK), `0008`. Signal `accounts/signals.py` auto-creates the owner membership.
- **Survey split from author:** `surveys/models.py` `Survey.created_by` (l.26) is separate from `organization_scope` FK (l.28-31) plus `scope_kind` (l.32) plus `scope_review_required` (l.33), with the DB check `survey_scope_kind_matches_owner` (l.60-70). Migrations: `0012` (adds scope and backfills from the old owner-to-org map), `0014` (renames the misnamed `Survey.organization` (a FK to **User**) to `created_by`, quarantines unprovable rows), `0015`. Server-owned scope: `api_views.py` `_survey_scope` l.70-78 (`org-<id>` / `platform`). Web views are membership-scoped: `surveys/views.py` `_manageable_organizations/_manageable_surveys` l.90-102 and `create_survey` requires an org you manage (l.117-132).
- **Policy:** `surveys/policy.py` (`validate_policy` l.76, `normalize_legacy_features` l.140, `evaluate_eligibility` l.319). Immutable `SurveyPolicyRevision` (models l.222-242), `SurveyPolicyScopeLock` (l.245-253), `api_views.py` `_policy_revision_document/_version` l.150-180. `policyVersion` is stored on `Response.policy_version` (l.173) and `SurveyAdmissionGrant.policy_version`.
- **Person (participant) split from account:** `accounts/models.py` `GuestPrincipal` (UUID, token hash only, `claimed_by`) l.102-114. `SurveyAttempt` and `SurveyAdmissionGrant` hold `user` XOR `guest_principal` under DB check constraints (models l.256-325). `Response.scope_kind/scope_id` (l.171-172) and the principal-scoped `submission_key` (l.10-20, l.187-201) make submits idempotent per principal. Endpoints: `api_guest_session` l.517, `api_guest_claim` l.568. Claimed guests are unioned into reads (`_responses_for_principal` l.508-511).
- **Org-level sharing without identities:** `Organization.share_aggregate_stats_to_platform` and `PlatformSharedAggregate` (models l.204-219), endpoint `entities/<id>/platform-sharing/`.
- **Serializer contract:** `_serialize_user` l.646-750 returns `persona`, `role`, the full `organizations` list, a singular `organization` only when there is exactly one membership, plus `platformPoints`, `scopePoints`, and the legacy `totalPoints`. Receipts carry `scopeTotalPoints/accountTotalPoints/platformPoints` (l.618-640).

## 2. Progress per boundary

| Boundary | Status | Evidence |
|---|---|---|
| **Organisation** (vs User) | **Done (model); partial (web pages)** | Membership is the authority (models l.54-99, migrations 0003/0007/0008). Profile webviews still read one "owner org" (section 3). |
| **Survey** (vs author and org) | **Done** | `created_by` vs `organization_scope` + check constraint + quarantine (0012/0014/0015). Builder, dashboard, add-features, export and edit all use `_manageable_surveys`. |
| **Person** (participant vs auth user vs role) | **Partial** | Done: GuestPrincipal, XOR principals on Attempt/Grant, claim, scoped submission key. Still coupled: `User.role` is one global persona (accounts/models l.7-19) gating creator capability; `Response.guest_participant_id` is a **CharField**, not a FK (l.167); `Assignment.participant_id` is a free string (l.360); `RespondentProfile.total_points` is a second, drifting counter (l.165). |
| **App** (client/platform) | **App side done; server not started** | App: ports, adapters, AuthMode selection, outbox. Server: only free-text `Response.platform/app_version` (l.177-178), filled by UA sniffing `'mobile' in User-Agent` (`api_views.py` l.2216-2217) and defaulting to `'mobile'` in the transport (l.222). "platform" means both the Feedora-wide scope and the client device. |

Master (your friend's original site) has **none** of this. `Survey.organization` is a FK to `User` (master `surveys/models.py` l.9), `Organization` is a OneToOne to `User` (master `accounts/models.py` l.31), `Response.user` is the only participant link, and there is no scope, policy or guest.

## 3. What is still coupled (master-era code still on the hardening branch)

1. **Login by global role (web):** `accounts/views.py` `_login_view` l.38-47 rejects a valid user whose `role != role`. `api_login` (`api_views.py` l.835-877) instead lets creators and staff take the respondent persona. Same account, two rules.
2. **Creator capability from `User.role`:** `request.user.role == 'creator' or _has_survey_manager_membership(...) or staff` is copied into `api_views.py` l.2564, 2611, 2861, 3069, 3316, 3367, and l.1056 uses role/staff only. Web register still auto-creates an Organization (`accounts/views.py` l.103-109), while the API does not (docs/platform-and-organization-scope-sharing.md, "Identity, membership...").
3. **Profile webview (`/accounts/profile/`):** `my_profile` l.277-309 picks the *first owner* org and routes on `user.role`. `creator_profile` l.214 lists `Survey.objects.filter(created_by=request.user)` only, missing org-managed surveys. `respondent_profile` l.243-249 recomputes points from `Response.user` only (so claimed guest responses are missing) and l.255-262 groups points by `survey.created_by.creator_profile.company` instead of `organization_scope`. Templates `accounts/creator_profile.html` l.81-113 and `respondent_profile.html` l.106-130 render that single `organization`.
4. **Two points counters:** the web submit increments `RespondentProfile.total_points` (`surveys/views.py` l.590-600, including a level-up email), the API computes canonical points from `Response` (`api_views.py` l.700-707), and the profile page overwrites the cache (item 3).
5. **Guest link not enforced:** `Response.guest_participant_id` is a string written as `str(guest.pk)` (`surveys/views.py` l.514; `api_views.py` l.1418, l.2089-2102). Attempts and grants use a real FK.
6. **App/client:** see section 2. The app reads the singular `raw.organization` (`DjangoAuthAdapter.ts` l.65), which the server fills only when there is exactly one membership.
7. `logout_view` always redirects to `login_creator` (`accounts/views.py` l.311-312).

## 4. Remaining steps (small, reversible, each keeps the hybrid app working)

The app contract (`_serialize_user` fields, receipts, all 18 adapter calls) stays unchanged in every step. Run the existing suites plus `makemigrations --check` after each.

**Step 1: make the Response-to-guest link a real FK (Person).**
- Change: add `Response.guest_principal = FK('accounts.GuestPrincipal', null=True, SET_NULL)` next to the existing string. Dual-write in `surveys/views.py` l.512-521 and the API submit (`api_views.py` ~l.2334-2354). Reads stay on the string for now.
- Migration: additive `AddField`, then `RunPython` backfill (valid UUID that exists → FK) with a `noop` reverse.
- Touches: the `surveys/<uuid>/submit/` endpoint and the web respond page. No change to the JSON shape.
- Size: about 60-100 lines plus one test.
- Rollback: revert the code, then `migrate surveys <prev>`. The string column still holds everything.

**Step 2: one points source (Person/rewards).**
- Change: stop incrementing `RespondentProfile.total_points` in `surveys/views.py` l.590-600. Compute before/after with `_principal_total_points` (which already includes claimed guests) for the level-up email. In `respondent_profile` use `_responses_for_principal` and group by `survey.organization_scope` (fallback "Platform"). Keep the column as a cache.
- Migration: none.
- Touches: the `/accounts/profile/` webview and the web submit. `auth/me` is already canonical.
- Rollback: revert.

**Step 3: creator capability from membership, not role (Person/Organisation).**
- Change: one helper `can_manage_surveys(user)` that keeps today's expression (role OR active owner/admin membership OR staff), used at the 7 `api_views.py` sites and in the web. Then let `_login_view` accept any active user and route by capability, matching `api_login`. `User.role` stays as a *default persona* only.
- Migration: none.
- Touches: `/accounts/login/*`, dashboard redirect, studio endpoints (same results).
- Rollback: revert.

**Step 4: profile and register pages read memberships (Organisation).**
- Change: `my_profile`/`creator_profile` use `_manageable_surveys` and pass all active memberships (the same list the API returns as `organizations`). The templates loop over them. Web `register_creator` creates the org through the same transaction path as `api_entity_create` (l.1052), or stops auto-creating to match the API. That choice is yours.
- Migration: none.
- Touches: `/accounts/profile/` and `/accounts/register/creator/` webviews.
- Rollback: revert.

**Step 5: name the client explicitly (App).**
- Change: the transport sends `X-Feedora-Client: ios|android|web` plus app version (it already knows `Platform.OS`). The server prefers the header and falls back to the UA. Add `choices` to `Response.platform` and document it as a *client*, separate from `scope_kind='platform'`. A `ClientApp` table only if you later need per-client keys or rate limits.
- Migration: choices-only `AlterField` (no DB change).
- Touches: submit and the adapter (`FeedoraHttpTransportAdapter.ts` l.222).
- Rollback: revert. Unknown values still go to the fallback.

**Step 6 (after Step 1 has run for a while): retire the string links.**
- Change: switch reads to `guest_principal`. Store `Assignment.participant_id` as the same `user:<id>`/`guest:<uuid>` key the outbox already uses (`FeedoraOutboxStorage.ts` l.46-48). Later, drop `guest_participant_id`.
- Migration: the drop is the only non-additive one. Do it last and back up first.

## 5. Deploy blockers (hardening branch)
- `DEBUG` **defaults to True** (`settings.py` l.8). If the env is unset, the site runs in DEBUG with a committed dev fallback `SECRET_KEY` (l.15, different from master's) and `ALLOWED_HOSTS=['*']` (l.23). Flip the default to False so it fails closed.
- Master's committed `SECRET_KEY` (master `settings.py` l.5) is in git history (`3020c8d`), so rotate it. Master also has `DEBUG=True`, `ALLOWED_HOSTS=[]`.
- Committed `staticfiles/` on the hardening branch, and the branch lacks master's `.gitignore` fix (`403e8cc`).
- The email credentials in settings are commented-out placeholders, not live secrets.

---

## 6. Progress log (local only, branch `feat/response-guest-principal`, not pushed)
- `91e19f0`: Step 1. `Response.guest_principal` FK, migration `0022` (backfill; reverse clears only the FK), dual-write in the API and web submit, 5 tests. Full suite: 168 tests OK.
- `ec15b21`: Step 3. `accounts/permissions.py` (`can_manage_surveys`, `has_creator_persona`, `persona_allowed`, `authenticate_identity`). The 6 duplicated checks in api_views now call the helper. The web `_login_view` follows the API persona rule. 6 tests. Full suite: 174 tests OK.
- Later slices (M0-M5) are on stacked branch `feat/native-parity-api` (API) and `feat/native-parity` (app). The SHA and test count for each slice are in `docs/IMPLEMENTATION_PLAN.md` § Progress. Latest: 237 tests OK.

## 7. Webview vs native: feature gap (research master vs apps/feedora-showcase)
**The Expo app has no react-native-webview today.** The package isn't in `package.json` and no `WebView` is used anywhere in `src`. So nothing needs removing; the only question is whether to add a webview for the gaps below.

| Feature | Master (ref) | Native app | API on hardening | Effort to go native |
|---|---|---|---|---|
| Survey builder: create | `surveys/urls.py` `new/<type>/`, `create_survey`, `survey_builder.html` | `app/studio.tsx` (StudioScreen l.230; payload l.650-669) | yes, `surveys/create/` | done |
| Question types | likert/mcq/open/short/checkbox/dropdown/rating/date (master `surveys/views.py` l.277-326) | authors likert/mcq/open/short/rating. Renders checkbox/dropdown/date (`domain/surveySchemaConverter.ts` l.52-67) | yes (same create) | S: add 3 authoring types |
| Edit / delete survey | `<uuid>/edit/`, `<uuid>/delete/` | no (only create, publish, policy in `DjangoStudioAdapter.ts`) | **no** | M: two endpoints and a studio edit mode |
| Theme / branding (colours, fonts, header image, button) | `Survey` theme fields, builder | no | **no** (create ignores them) | S–M |
| Add-features (mascot, progress, points, badges, voucher, collection, leaderboard) | `<uuid>/features/`, `add_features.html` | no editor. Studio sends access policy only. Uses `FEEDORA_FEATURES` seed (l.725) | partial: `surveys/<uuid>/policy/` writes `features` | M: native editor on the existing endpoint |
| Survey dashboard and analytics (alpha, HMSAM, distributions, word cloud) | `<uuid>/dashboard/`, `surveys/analytics.py` | `app/dashboard.tsx` (InsightsScreen: alpha, arms) | yes, `surveys/<uuid>/analysis/` | S–M: distributions and word cloud |
| CSV export | `<uuid>/export/` (`csv_export`) | no (AccountDrawer "Export CSV" is a local stub, `DjangoAuthAdapter.ts` l.202) | yes, `surveys/<uuid>/export.csv` | S: fetch, then expo-file-system + share |
| My surveys list | `surveys/` `my_surveys` | yes, studio list (`surveys/mine/`) | yes | done |
| Take a survey / access code | `respond/<uuid>/`, `access/` | `app/index.tsx` (SurveyScreen), code meta | yes | done |
| Preview | `preview/` | studio `EnginePreviewRunner` (l.1968) | n/a | done |
| Register / login (email) | `accounts/urls.py` login/register per role | `WelcomeScreen.tsx` via `DjangoAuthAdapter` | yes, `auth/*` | done |
| Email verification code | `verify-email/`, `resend-code/` | no | **no** (`api_register` sets `is_active=True`) | S–M |
| Password reset | allauth only (`/auth/password/reset/`) | no | **no** | S (API) + S (screen) |
| Google login | broken (see below) | no | **no** | M (see below) |
| Creator profile (edit bio, company, avatar) | `profile/creator/` | read-only in AccountDrawer | **no** update endpoint (`auth/me` is read-only) | S |
| Respondent profile (gender, age, avatar), points by org | `profile/respondent/` | AccountDrawer (points, badges, history via `respondent/history/`) | read yes, update **no** | S |
| Rewards / levels / leaderboard | points in submit, `get_leaderboard` | yes (`community.tsx`, `domain/points.ts`, `levels.ts`) | yes | done |
| Organisations (create, join, sharing) | creator register auto-org only | yes (OrganizationPicker, sharing control) | yes | done (ahead of master) |
| QR | not on master (only branch `feat/respond-meta-endpoint` `dd84233`) | shows QR (`NativeQrView.tsx`, studio l.1789). Scanning uses the phone camera + `feedora://` scheme | n/a | S: in-app scanner optional |
| Experiments / assignments | not on master | uses variant/arms | models only on hardening | n/a |
| Admin | Django admin `/admin/` | no | n/a | keep on the web (staff only) |

**Verdict:** you can avoid adding a webview. The real gaps are survey edit/delete, add-features/theme editing, verification/reset/Google, and profile editing. Most need small API additions rather than a webview. Admin stays on the web.

## 8. Google login: current state and the smallest native path
State (hardening branch):
- Buttons link to `/accounts/google/login/` (`templates/accounts/login.html` l.64, `register_respondent.html` l.84), but allauth is mounted at `/auth/` (`feedora_project/urls.py`). That's a 404.
- `next=/set-role/respondent/` has no view or URL.
- `SOCIALACCOUNT_PROVIDERS['google']` (`settings.py` l.146-153) has no `APP` block, and no SocialApp fixture or migration exists, so even the right URL fails.
- `SOCIALACCOUNT_EMAIL_VERIFICATION` is placed inside the provider dict, where it has no effect.
- Google blocks OAuth inside embedded WebViews (`disallowed_useragent`), so a webview login can never work.

Smallest path:
1. The app uses `@react-native-google-signin/google-signin` (needs a dev build, not Expo Go) to get an `id_token`.
2. The app POSTs it to a new `POST /api/v1/auth/google/`.
3. Django verifies the token with PyJWT's `PyJWKClient` against Google's JWKS (PyJWT and cryptography are already in `requirements.txt`): `iss`, `aud` in {web, iOS, Android client IDs}, `exp`, `email_verified`.
4. It then gets or creates the user by email (default respondent persona), calls `login()`, and returns the same `{ok, user, csrfToken}` shape as `api_login`. The cookie session and webviews keep working unchanged.

Alternative: allauth 65 headless `provider/token`. More config, and it uses a different session model.

Estimate:
- Backend endpoint + tests: ~0.5–1 day.
- App button and adapter: ~0.5–1 day.
- Google Cloud: 3 OAuth clients plus the Android SHA-1, ~0.5 day.
- Total ~2–3 days.
- Separately: fix the web link to `/auth/google/login/`, add a SocialApp, and add or remove `set-role` (~1–2 h).
