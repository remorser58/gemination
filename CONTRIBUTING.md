# Contributing to Gemination

Thanks for your interest in contributing. Gemination is a local MCP server
(Bun + TypeScript) that connects Gemini Web and local MCP clients to an
authorized workspace, with a Studio GUI, OAuth 2.1, and an OpenAI-compatible
model gateway. This guide explains how to set up, test, and submit changes.

## Prerequisites

- **Bun 1.4+** — <https://bun.sh> (the only JavaScript runtime requirement)
- **Go** (only for the browser-gateway tests in
  `providers/gemini-web2api-go/browser/`; CI installs it automatically)
- **Rust / Cargo** to build the `crates/rotation-core/` sidecar, which the
  Bun suite needs. Run `bun run core:build` before the first `bun test tests`
  and again after changing `crates/rotation-core/`: the suite can build it on
  first use, but a cold build can outlast a test's 5 s limit, and the suite
  keeps using a binary it already built. CI builds it before the suite.
- A Chromium-family browser (Chrome, Edge, Brave, or Chromium) — needed only
  for the browser-driven tests; see "Running the tests" below.

## Setup

```sh
git clone https://github.com/remorser58/gemination.git
cd gemination
bun install --frozen-lockfile
```

## Running the tests

```sh
bun run typecheck   # tsc --noEmit
bun test tests      # the full Bun suite
```

Notes for local runs:

- Some tests launch a real browser. Without `GEMINATION_TEST_BROWSERS` they
  use every installed Chrome, Edge, Brave or Chromium. Set it to pick the
  products, e.g. `GEMINATION_TEST_BROWSERS=chrome` or
  `GEMINATION_TEST_BROWSERS=chrome,edge`; a product it names must be
  installed. CI sets it to `chrome` (macOS/Linux) or `chrome,edge` (Windows).
- On Windows, creating symlinks requires Developer Mode or an elevated
  shell. Without either, two symlink tests in `tests/security.test.ts` skip.
  To run them, turn on
  [Developer Mode](https://learn.microsoft.com/windows/advanced-settings/developer-mode)
  in Windows Settings, or run the tests from an elevated terminal. CI always
  runs them.
- `tests/provider-pool.test.ts` builds the Go gateway in one integration
  test. Without Go on `PATH` that test skips locally; CI installs Go and
  always runs it.
- The Rust sidecar is exercised via `bun run core:test`
  (`cargo test --manifest-path crates/rotation-core/Cargo.toml`).

## Project layout (where to make your change)

| Area | Location |
| --- | --- |
| CLI entry points | `src/cli.ts` |
| MCP tools, HTTP/OAuth server, Studio API | `src/tools.ts`, `src/http-server.ts`, `src/oauth.ts`, `src/dashboard.ts` |
| Path jail, command guardrails, Secret Shield | `src/security.ts`, `src/secrets-shield.ts`, `src/canonical-path.ts` |
| Browser drivers (Chromium / CDP / Aside) | `src/chromium-driver.ts`, `src/cdp-*.ts`, `src/page-driver.ts`, `src/aside-*.{ts,js}` |
| Account rotation + Rust sidecar | `src/accounts.ts`, `src/rotation-client.ts`, `crates/rotation-core/` |
| OpenAI-compatible gateway (Go) | `providers/gemini-web2api-go/browser/` |
| Studio UI | `src/ui/index.html`, `src/ui/app.js`, `src/ui/styles.css`, `src/ui/i18n.js` |
| Tests | `tests/*.test.ts` (+ `tests/helpers/`, `tests/fixtures/`) |

Architecture background: [docs/architecture.md](docs/architecture.md) and
[docs/design.md](docs/design.md).

## Making a change

1. Fork the repo and create a topic branch from `main`
   (`feat/…`, `fix/…`, `docs/…`, `test/…`).
2. Keep the change focused — one concern per PR. Small, well-tested PRs are
   the easiest to review.
3. Run `bun run typecheck` and the tests relevant to your change
   (`bun test tests/<file>.test.ts`).
4. If you touch the Studio UI strings, update **all four locales** in
   `src/ui/i18n.js` (`ko`, `en`, `zh-TW`, `zh-CN`) — `tests/i18n.test.ts`
   verifies key parity, placeholder parity, and that no locale leaks the
   other script.
5. If you change user-facing behavior, update the matching README
   (`README.md`, `README.en.md`, `README.zh-TW.md`, `README.zh-CN.md`).

## Commit style

Please use Conventional Commits with a scope where one fits, as most recent
commits do, e.g.:

- `fix(aside): read a displayed prompt line Gemini now marks aria-hidden`
- `test(provider): normalize Windows preflight fixture paths`
- `i18n(zh-TW): polish idle-state wording and document/page terms`

The shape is `<type>(<scope>): <imperative summary>`.

## Pull requests

- CI runs on Ubuntu, macOS, and Windows (`.github/workflows/ci.yml`):
  typecheck, Go gateway tests, Rust sidecar build, and the Bun suite.
- Fill in the PR template: what changed, why, and how you tested it.
- Mention related issues; keep the diff reviewable (tests included).

## Reporting bugs / requesting features

Use the issue templates under `.github/ISSUE_TEMPLATE/`. For security
issues, see [SECURITY.md](SECURITY.md) instead of filing a public issue.

## License

By contributing you agree that your contributions are licensed under the
[MIT License](LICENSE).
