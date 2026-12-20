# Debugr

Debugr is a repository-aware code review and debugging workspace. It helps developers inspect potential defects, understand related code, and compare proposed edits before changing their source.

## Features

- Sign in with email and password or Google. Paste code, drop individual files, upload a ZIP, or import a public GitHub repository. Authorized GitHub imports and pull request review are optional.
- Search the file explorer by name, folder path or repository. Filtering keeps your active file and review context intact. Press **Escape** in the search field to show all files.
- Run **Analyze** for a broad review or **Debug** for functional issues. Select related files as context and review up to ten targets in a request. Pull request review prioritizes added lines when GitHub supplies a usable diff.
- Press **Ctrl+Enter** (macOS **⌘+Enter**) to analyze the active file. Add **Shift** to debug it. Shortcuts pause while typing in a field, using a dialog or running a review.
- Search findings by file path, message or suggestion in a live or saved review. Combine the search with severity and category filters. **Clear filters** keeps your file selection, and downloads include all findings.
- Use **Copy visible findings** to share only the current matches as plain text, including file locations, severity, source and suggestions.
- Download a review as JSON or Markdown. The Markdown version lists locations, messages and suggestions without source evidence or patch bodies.
- Inspect evidence for static rule matches and unverified Gemini suggestions, then preview and copy anchored edits.
- Enable server-side review history or remember a workspace in the current browser. Both settings are off by default. In **Review history**, search saved summaries, review modes or file paths from findings across all pages.

## Architecture

React, TypeScript, Vite and Tailwind CSS power the workspace. Express serves the API, PostgreSQL stores accounts and optional review history, and Gemini augments local TypeScript AST analysis. The same Express application runs locally and in a Vercel Node.js Function.

```mermaid
flowchart LR
  Browser["React workspace"] --> API["Express API"]
  API --> DB["PostgreSQL / Supabase"]
  API --> GitHub["GitHub REST API"]
  API --> OAuth["Google OAuth"]
  API --> Pipeline["Filter and redact → AST and rules → ranked excerpts"]
  Pipeline --> Gemini["Gemini structured output"]
  Pipeline --> Report["Validated and deduplicated report"]
  Gemini --> Report
  Report --> Browser
```

```text
client/src/          UI, browser services and workspace features
server/              API composition, configuration, modules and integrations
shared/              Public contracts and limits
database/migrations/ Versioned PostgreSQL schema
scripts/             Migration and retention commands
api/                 Vercel function entry point
tests/               Unit, integration, browser and evaluation suites
docs/                Architecture audit and evaluation methodology
```

## Local setup

Use Node.js 22.13 or newer in the Node 22 series, or Node 24 and later. Provision a PostgreSQL database and copy `.env.example` to `.env` before running these commands.

```bash
npm ci
npm run db:migrate
npm run dev
```

Open the origin configured in `APP_URL`, which defaults to `http://localhost:3000`.

| Setting | Use |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string for API traffic |
| `MIGRATION_DATABASE_URL` | Optional direct or session-pool connection for schema migrations |
| `JWT_SECRET` | Signing key. Use a randomly generated secret with at least 32 bytes in production |
| `APP_URL`, `PORT` | Canonical public origin and local listening port |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional pair for Google OAuth. Register `<APP_URL>/auth/callback` with Google |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional pair for AI review. Choose a model with structured-output support available to your account. Static review works with both unset |
| `GEMINI_TIMEOUT_MS`, `GEMINI_CONTEXT_BUDGET` | Per-attempt timeout and conservative budget in encoded context bytes |
| `GITHUB_PUBLIC_TOKEN` | Optional server-held read credential for higher public GitHub API quota and public PR selection |
| `ENABLE_GITHUB_AUTHORIZATION` | Set to `true` to accept a user-supplied GitHub token for that request |
| `DB_POOL_MAX`, `REVIEW_DAILY_LIMIT`, `REVIEW_RETENTION_DAYS` | Per-instance pool size, daily review count, and saved report retention |
| `TRUST_PROXY_HOPS` | Set only to match a controlled reverse-proxy topology. Defaults to one on Vercel and zero locally |

Keep server settings out of `VITE_*` variables. Consult the provider docs for available models and OAuth redirect configuration. [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output) · [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)

## Deployment and database upgrades

The migration runner uses a transaction and records applied versions. It retains existing account records. Apply the migrations before deploying V2 and then sign in again to create a revocable session. For a Supabase deployment, use a direct connection or session pooler for migrations. Use the transaction pooler for Vercel API traffic with unnamed queries and a small application pool. Configure the application database role to access the tables through PostgreSQL. The migrations enable RLS without public access policies. [Supabase serverless database connections](https://supabase.com/docs/guides/database/connecting-to-postgres/serverless-drivers)

Set the environment variables in Vercel with the production HTTPS origin as `APP_URL`. The build publishes `dist/` and packages `build/app.js` with the function. The rewrites forward `/api/*` and `/auth/callback` to Express. Check `GET /api/health` for process readiness and `GET /api/health/ready` for the migrated database. [Vercel Functions limits](https://vercel.com/docs/functions/limitations)

For a local production build, run `npm run build` and `npm start`. Schedule `npm run db:prune` daily against your deployment database, or use an equivalent scheduled PostgreSQL job. Expired records are excluded from history and authentication immediately. Physical removal occurs when cleanup runs.

For authorized GitHub access, use a fine-grained credential scoped to the selected repositories. Grant **Contents: read** and **Pull requests: read** when reviewing PRs. Debugr displays proposed comments and lets the user copy them. [GitHub REST fine-grained permissions](https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens)

## Testing and evaluation

| Command | Checks |
| --- | --- |
| `npm run format:check` | Prettier check for TypeScript, JavaScript and root configuration |
| `npm run lint` | ESLint, including browser import restrictions |
| `npm run typecheck` | Strict browser and server TypeScript checks |
| `npm test` | Unit and HTTP integration tests using isolated PostgreSQL and mocked external services. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database to test concurrency across two driver pools |
| `npm run build` | Browser assets and both server entry points |
| `npx playwright install chromium`, then `npm run test:e2e` | Chromium workspace tests against the built client and isolated API |
| `npm audit --audit-level=high` | Dependency vulnerability check |
| `npm run evaluate` | Repeatable Gemini fixture, static-only and hybrid comparison |

The evaluation uses eight original synthetic examples. To run an optional live comparison for two cases, use `npm run evaluate -- --live --cases=2`. [Evaluation results and methodology](docs/EVALUATION.md)

## Security, privacy and scope

- Sessions use HTTP-only SameSite cookies and server-side revocation. API mutations require the Debugr request header and enforce the configured origin. PostgreSQL shares limits across function instances.
- Importing validates GitHub addresses, caps pre- and post-decompression sizes, filters generated and sensitive paths, and ignores binary files. Repository hooks, scripts, dependencies and build commands are never executed.
- Gemini receives bounded excerpts through a fixed endpoint. Secret detection is heuristic. Review source for sensitive data before submission. Review history stores metadata and findings. Evidence, patches and source files stay out of stored reports. A remembered workspace explicitly stores source and PR diffs in the current browser.
- Each workspace supports up to 40 files, 64 KiB per file and 512 KiB total source. ZIP uploads have a 2 MiB request limit and a 12 MiB expanded ceiling. For larger projects, import GitHub directories or smaller ZIP archives in batches. PR listing shows up to 30 open PRs and reads at most the first 100 changed files.
- The dependency graph is syntactic and covers JavaScript and TypeScript. Other languages retain text review and can use Gemini. Static findings identify matching source patterns. Suggested edits are checked against original lines and require a developer to inspect and copy them.

Future work includes a GitHub App authorization flow, higher-coverage language analysis, and durable review resumption for large repositories. [V1 architecture audit](docs/ARCHITECTURE_AUDIT.md) · [HTTP API contracts](docs/API.md)

## License

MIT
