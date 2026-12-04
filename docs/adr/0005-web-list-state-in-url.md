# 0005. List state in the URL, not NgRx

**Status:** Accepted · **Date:** 2026-12-04

## Context

`docs/architecture.md` section 3 puts list query state (page, sort, filters) into NgRx,
synced to URL query parameters, with entity caches. Building the first list pages (users,
employees) showed that this needs an action group, reducer, effects and router
synchronisation per list, while the URL alone already gives everything wanted: lists
survive reloads, links can be shared, and the back button works.

## Decision

- The URL query string is the single source of list state (`injectUrlListState`).
- Pages load data with Angular's `rxResource`, keyed by that state, and reload after edits.
- NgRx stays for shared state: the session and permissions now; company branding,
  notifications and the cost-estimate editor later, as planned.
- Entity caching across pages is not done; lists refetch when opened. Revisit if
  measurements show a need.

## Consequences

- A list page is one component plus an API service; no store boilerplate.
- State shared between pages (e.g. "the current project") still belongs in NgRx.
- The architecture document's NgRx section is superseded on this point.
