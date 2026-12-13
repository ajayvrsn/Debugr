# Debugr HTTP API

The React application calls Express on the same origin. JSON mutation requests use `Content-Type: application/json` and `X-Debugr-Request: 1`. ZIP upload uses `Content-Type: application/zip` with the archive as the request body. Authenticated routes use the session cookie. HTTP failures return `error`, `code`, and `requestId`. Use the request ID when investigating a failure.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/health`, `GET /api/health/ready` | Process and database health. The old `/api/debug/health` path remains an alias for database health |
| `POST /api/auth/register` | Register with `name`, `email` and `password` |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Create, revoke or inspect the current session |
| `GET /api/auth/external/url`, `GET /auth/callback` | Begin and complete optional Google sign-in |
| `GET /api/repository/capabilities` | Enabled GitHub authorization options |
| `POST /api/repository/github` | Import by `url`, with optional `directory`, `pull`, and fine-grained `token` |
| `POST /api/repository/pulls` | List open PRs for a GitHub `url`, with optional fine-grained `token` |
| `POST /api/repository/zip` | Import a bounded ZIP upload |
| `POST /api/analyze`, `POST /api/debug` | Run broad or bug-focused review |
| `GET /api/reviews?before=&limit=` | Page through the current user's history using the returned ID cursor |
| `GET /api/reviews/:id`, `DELETE /api/reviews/:id` | Read or delete an owned report |

A review accepts the original single-file fields `code` and `fileName`, or a bounded file list. Here is a multi-file request with one target.

```json
{
  "files": [
    { "path": "src/main.ts", "content": "import { total } from './sum';" },
    { "path": "src/sum.ts", "content": "export const total = 3;" }
  ],
  "targets": ["src/main.ts"],
  "options": { "autoFix": false, "deepDebug": true, "saveHistory": false }
}
```

Optional `focusRanges` maps target paths to arrays of inclusive 1-based `startLine` and `endLine` pairs. The PR client uses it to scope findings to valid diff lines. The result includes a summary, score, findings, graph statistics, and AI status. Compare `source` and `verification` to identify whether a finding is a rule match or an unverified suggestion. A response may include an anchored patch and a proposed replacement file for preview.

History is opt-in per request. Saved reports omit evidence and patches. A `409` means a review is already in progress for this user. A `429` means an application or upstream quota has been reached. A successful report with `ai.status` set to `unavailable` contains static results.
