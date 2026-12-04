# Architecture decision records

Short records of decisions that shape the codebase. Add a new numbered file for each
significant decision; never rewrite an accepted record. To change course, add a new
record that supersedes the old one and update the old record's status line.

| ADR                                             | Title                               | Status   |
| ----------------------------------------------- | ----------------------------------- | -------- |
| [0001](0001-foundational-decisions.md)          | Foundational architecture decisions | Accepted |
| [0002](0002-toolchain-and-local-environment.md) | Toolchain and local environment     | Accepted |
| [0003](0003-containerized-deployment.md)        | Containerized deployment            | Accepted |
| [0004](0004-authentication-implementation.md)   | Authentication implementation       | Accepted |
| [0005](0005-web-list-state-in-url.md)           | List state in the URL, not NgRx     | Accepted |

Template:

```markdown
# NNNN. Title

**Status:** Proposed | Accepted | Superseded by NNNN · **Date:** YYYY-MM-DD

## Context

## Decision

## Consequences
```
