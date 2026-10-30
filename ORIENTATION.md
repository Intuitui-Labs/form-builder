# Feedora orientation (29 Oct 2026, IST)
The full plan is in DECOUPLING_PLAN.md: git state, what is already decoupled, status per boundary, remaining coupling, steps, and deploy blockers.
Hybrid-app findings come from the earlier verified pass: all 18 adapter calls exist in api_urls.py, and the session and CSRF cookies work with SameSite=Lax.
Known gaps: WebView cookie sync, single HTTPS host plus env vars, the creator/respondent login rule mismatch, Google login, mobile CSS, window.open/CSV handling, and the LAN IP fallback in src/config.ts. The QR placard commit dd84233 is still unmerged on feat/respond-meta-endpoint.
