# Security Policy

## Supported versions

Gemination is released as source from `main`. Security fixes go to `main`
and ship in a later release; earlier releases are not patched separately.
Please reproduce issues against the latest release or `main` before reporting.

## Reporting a vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Instead, report it privately through GitHub's private vulnerability
reporting: [open a private report](https://github.com/remorser58/gemination/security/advisories/new)
(the repository's security tab, **Report a vulnerability**) and fill in the
advisory form. Until the advisory is published, only you, the repository's
maintainers and anyone they add to the advisory can see the report.

Please include:

- Affected component (e.g. OAuth flow, path jail, tunnel handling, browser
  profile isolation) and version/commit.
- Reproduction steps and expected vs. actual behavior.
- Impact assessment, if you have one.

Questions, the fix and the disclosure date are handled with you in that
private advisory. Please do not test against systems you do not own, and do
not access other users' data.

## Scope notes

Gemination runs locally and mediates between Gemini Web / MCP clients and an
authorized workspace. Reports are especially valuable for:

- Path-jail or symlink escapes outside approved workspace roots.
- OAuth 2.1 flow issues (state, PKCE, redirect handling, token storage).
- Secret Shield bypasses that leak credentials in tool output or audit logs.
- Dedicated browser-profile isolation problems (ownership, permissions, or
  location checks).
- Tunnel / proxy header handling that could weaken the loopback Studio
  boundary.

The command guardrails (`checkCommandSafety`) are an accidental-damage
guardrail, not an OS container sandbox; please use `--read-only` /
`--no-shell` on untrusted repositories, as documented in
[docs/architecture.md](docs/architecture.md).
