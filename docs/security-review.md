# Security review (Phase 7b)

A review of the finished application against the risks that matter for a small
construction company: one organisation, 5–50 users, field staff on phones, money data.
Each item says what was checked and where. "Fixed" marks a change made in this review.

## Authentication and sessions

- Passwords: hashed by `PasswordHasher` (`common/security/password-hasher.ts`), with a
  rehash on login when the parameters change. An unknown e-mail is checked against a
  dummy hash, so response time does not reveal which accounts exist.
- Access tokens: short-lived JWTs, HS256 pinned (`algorithms: ['HS256']`), and the
  secret must be at least 32 characters (`config/env.ts`, tested).
- Refresh tokens: an httpOnly, `SameSite=Strict`, `Secure` (production) cookie limited to
  the auth path. They rotate on every use, reuse revokes the whole family, and changing
  the password ends every other session.
- Rate limits: a global limit, plus 10 a minute on login, password reset and similar.

## Authorization

- Every route declares `@RequirePermissions`, `@AuthenticatedOnly` or `@Public`. The
  route audit test fails if a new route has none.
- Public routes: login, refresh, password reset, and the company name and logo for the
  sign-in page. Nothing else.
- Data scope (`own` / `assigned` / `all`) is applied in SQL through `ProjectAccessPolicy`.
  Lists filter, and single reads go through `assertCanAccess`, which answers 404 rather
  than 403 so it does not reveal that something exists.
- The newer modules were checked as well. Documents follow the access of what they are
  linked to; a link needs access to its target. Notifications are always filtered by
  recipient, including mark-as-read. Reports with company-wide figures need scope `all`.
  The dashboard leaves out the finance and quotation widgets without the permission.
- **Fixed:** offline retries are matched by `client_ref`. A retry now returns the stored
  note or work report only to its own author; anyone else gets 422 `used`. (Client ids
  are random UUIDs, so this was defence in depth, not an open hole.)

## Injection

- SQL: every value is a bind parameter (`SqlParams`). Identifiers in SQL text come only
  from code: sort columns go through the `parseSort` allow-list, which rejects unknown
  fields with a 400, and the table or column choice in payments is a code-side enum.
- HTML: Angular escapes all bindings. The only `bypassSecurityTrustHtml` is for the
  bundled icon SVGs, which are build-time constants.
- PDF: quotation and cost-estimate HTML is built from escaped templates. Chromium runs
  with JavaScript disabled and every request blocked except `data:` URLs, so a
  malicious text field cannot fetch internal URLs (no SSRF).
- CSV/XLSX exports: cells starting with `=`, `+`, `-`, `@`, tab or CR are defused, so
  they cannot run as formulas in Excel.

## Files

- Uploads are held in memory and sniffed by content, not by name or the stated type. The
  allow-list is PDF, images, DOCX and XLSX; SVG and HTML are refused, as is anything over
  the size limit. Files are stored under random names outside the web root.
- Downloads send `X-Content-Type-Options: nosniff`, `Content-Security-Policy:
default-src 'none'` and `Content-Disposition` with an RFC 5987 file name. They are
  served only after the visibility check.
- **Fixed:** nginx `client_max_body_size` went from 25 MB to 26 MB. A document of exactly
  the allowed 25 MB used to be rejected by nginx with a bare 413, because of the
  multipart envelope, instead of reaching the API's validation.

## Abuse and resource use

- **Fixed:** PDF rendering (quotations, cost estimates) and report exports (up to 50 000
  rows) are limited to 20 a minute per client (`common/http/throttle.ts`). Before this,
  only the global limit applied.
- Reports cap the period at 3 years and the on-screen rows at 2 000.
- The background jobs take an advisory lock, so two API instances do not run them twice.

## Transport and browser

- TLS is terminated by a reverse proxy in front of the `web` container. **Fixed:** the
  Caddy example in `deploy/README.md` now sets HSTS, which was missing.
- nginx sets a strict CSP (`script-src 'self'`, no inline
  scripts), `frame-ancestors 'none'`, nosniff, a referrer policy and a permissions
  policy (camera only for the app itself, for photo uploads). The API adds helmet.
- Errors are RFC 9457 problem details with a trace id. Stack traces and SQL are logged,
  never returned.

## Offline data on the device

- Offline drafts (work reports, notes) are kept in IndexedDB, tagged with their author's
  user id, and shown and sent only for that user. They stay on the device after logout,
  so they can be sent at the next sign-in.
- The service worker's read cache of API answers (3 days) is deleted on logout and on
  session expiry.
- Residual risk: on a **shared** phone, someone with access to the browser's developer
  tools could read another user's unsent drafts. Field phones are personal in the target
  setting. If they are not, add a "discard my drafts on logout" option.

## Dependencies

- `pnpm audit --prod` (2026-12-05): no known vulnerabilities.
- New dependencies stayed few, and each has a reason (see the ADRs). Chromium for PDFs
  comes from the distribution packages in the API image.

## Not covered and recommended

- No external penetration test and no automated DAST.
- No MFA. Recommended for admin accounts if the system is reachable from the internet.
- The audit trail (`activity_log`) is append-only by convention and by the service layer,
  not by database privileges. For stronger guarantees, run the API as a role without
  `UPDATE`/`DELETE` on that table.
