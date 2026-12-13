# Debugr V1 architecture audit

The baseline is commit `0443692`, with a clean working tree before changes. The audit covered tracked project files, configuration, package metadata and lockfile, entry points, documentation and workflows. Environment settings were audited through their schema and use in source. Local credential values were excluded.

## Current architecture and strengths

- Express serves same-origin API routes and either Vite middleware or the compiled SPA. Vercel rewrites API routes and the Google callback to `api/index.js`, which initializes the bundled Express application on demand.
- `src/App.tsx` manages authentication, workspace files, settings, file selection and review lifecycle. Code stays in browser memory until a review. Review results and diff selection already belong to individual files, and the editor is lazy-loaded.
- `server.ts` uses bcrypt, algorithm-constrained JWT verification, HTTP-only SameSite cookies, signed Google OAuth state, and verified Google email. The Google identity maps to `google_id`, with no silent linking to existing password accounts. Queries in `server.ts` and `db.ts` use parameters.
- Gemini calls run on the server and return structured JSON. `src/services/geminiService.ts` checks score and line bounds. The UI previews suggested changes without applying them.

## Verified issues and priorities

| Priority | Finding at baseline | Implementation direction |
| --- | --- | --- |
| P0 | `server.ts` mixes route handling, SQL, session policy, Google integration and review orchestration. `db.ts` performs user-table DDL on the request path. JWTs remain valid after logout. | Separate startup and HTTP composition, migrate the schema explicitly, and add revocable session records. |
| P0 | `server.ts` lacks durable brute-force and review limits, explicit origin validation and centralized safe errors. Upstream error text and database errors can reach logs. The default PostgreSQL pool can multiply across Vercel instances. | Enforce same-origin mutations, cap request sizes, add atomic PostgreSQL limits and bounded pooling, and log structured operational fields. |
| P0 | `src/services/geminiService.ts` sits under browser code. The root Vite alias and TypeScript configuration allow cross-layer imports. The integration has no redaction, token budgeting, timeout, cancellation or retry policy. | Define shared contracts, enforce the browser boundary, and isolate validated, bounded Gemini requests. |
| P1 | `src/App.tsx` sends only the selected file even with related files open. File imports have no size limits. Review cancellation and synchronous duplicate protection are absent. The displayed diff accepts an entire model-authored replacement. | Split workspace hooks, bound ingestion, select context from a syntactic graph and validate proposed edits against their original source. |
| P1 | The checkout has no repository ingestion, dependency graph, static analysis, history, or evaluation suite. There are no test files or test script. | Build these as bounded modules and keep persistence opt-in. |
| P2 | `.github/workflows/ci.yml` labels TypeScript as lint and ignores vulnerability audit failures. Vite appears in both dependency sections. Motion, `src/lib/utils.ts` and its helper dependencies have no source consumers. No circular source import was found by inspecting the baseline import graph. | Run distinct quality gates and remove unused dependencies after verifying their consumers. |

## Baseline checks

- `npm run lint` passed on Node 22.18.0. It runs `tsc --noEmit`, and there was no separate type-check command.
- `npm run build` passed. Vite warned that the lazy editor chunk was 640.10 kB minified, 228.73 kB gzip.
- No test command or tests existed. `npm audit --json` reported 13 affected dependency entries including 2 critical and 9 high. Counts include transitive effects. Affected chains included the Gemini SDK, Express request parsing, the syntax highlighter and Vite tooling.

## Upgrade considerations

Apply additive migrations before starting V2. Existing user IDs, passwords and Google identities are retained. Existing JWTs must be renewed by signing in again because V2 requires a revocable session record. Browser API mutations require a same-origin request and the Debugr request header. Repository and source size limits can reject files the old in-browser importer accepted. Existing Analyze and Debug endpoints retain the core response fields. Production requires an explicit HTTPS application origin.
