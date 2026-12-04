# 0004. Authentication implementation

**Status:** Accepted · **Date:** 2026-12-04

## Context

`docs/architecture.md` section 7 sets the auth design: short-lived access tokens, rotating
refresh tokens in an HttpOnly cookie, role-based permissions with scopes, and
admin-generated password links instead of e-mail. This records how it is built.

## Decision

- **No Passport.** A single global `AuthGuard` verifies the Bearer token with `@nestjs/jwt`
  (HS256, issuer and audience checked, `JWT_SECRET` at least 32 characters) and reads the
  route's access rule. Passport would add strategies and indirection for one scheme.
- **Deny by default.** Each route declares `@Public()`, `@AuthenticatedOnly()` or
  `@RequirePermissions(...)`. A route without one is refused at request time, and
  `RouteAccessAudit` stops the app from starting.
- **Fresh principal per request.** The guard loads the user, the session family's state and
  the merged permissions (widest scope per key) from the database on every request, so
  logout, deactivation and role changes take effect immediately. This costs two small
  indexed queries per request; caching can come later if measurements call for it.
- **Refresh tokens** are opaque `<id>.<secret>` values; only SHA-256 of the secret is stored.
  Each refresh rotates to a new row in the same family. A rotated token is still accepted
  for 10 seconds (two tabs refreshing at once); after that, presenting it revokes the whole
  family. Sessions expire after 14 idle days and 90 days in total (configurable).
- **Cookie:** `bf_refresh`, HttpOnly, Secure, SameSite=Strict, path `/api/v1/auth`. Refresh
  and logout also require `X-Requested-With: BuildFlow`.
- **Passwords:** Argon2id from Node's built-in `crypto.argon2` (no native add-on), OWASP
  parameters (19 MiB, t=2, p=1), PHC strings, rehash on login when parameters change.
  Policy: 12 to 128 characters, not common, not containing the user's name or e-mail.
  Five failed sign-ins lock the account for 15 minutes; unknown users get the same answer
  and timing as wrong passwords.
- **Permissions** are defined in `@buildflow/contracts` and synced to the database at every
  start, together with the six system roles' grants. System roles are not editable.
- **Owner protection:** only owners grant or remove the owner role or change an owner
  account; nobody deactivates themselves; the last active owner cannot be removed.
- **First account:** `create-owner` CLI, which refuses if an active owner exists.

## Consequences

- Every new controller route must carry an access decorator; a unit test and the startup
  audit catch omissions.
- Password links are shown to the admin, who passes them on, until e-mail delivery exists.
- `JWT_SECRET` is a required deployment secret; rotating it signs everyone out within the
  access-token lifetime.
