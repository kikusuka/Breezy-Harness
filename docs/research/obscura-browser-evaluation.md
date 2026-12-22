# Obscura browser engine evaluation

**Status:** Preliminary source-and-documentation review; adoption not approved  
**Reviewed:** 2026-12-22  
**Upstream:** [h4ckf0r0day/obscura](https://github.com/h4ckf0r0day/obscura)  
**License declared upstream:** Apache-2.0

## Executive finding

Obscura is not a conventional Chromium wrapper. It is an independently implemented Rust browser engine for automation and extraction. It embeds V8 through `deno_core`, owns a DOM implementation, networking, browser lifecycle, CDP server, MCP server, and an optional CPU rendering pipeline. It exposes CDP so existing Playwright/Puppeteer clients can connect with `connectOverCDP`.

**Recommendation: run a contained integration spike; do not replace Chromium/Theia browser capabilities yet.**

For Breezy Harness, Obscura is promising as an agent-owned automation and extraction engine. It is not yet proven as a full-fidelity interactive browser for arbitrary developer workflows. Keep the browser backend replaceable behind a Breezy BrowserAdapter.

## What the source architecture says

The current upstream architecture guide describes eleven crates:

- `obscura-cli`: `fetch`, `serve`, `scrape`, and `mcp` commands.
- `obscura-cdp`: WebSocket CDP server and domain handlers.
- `obscura-browser`: page lifecycle and navigation.
- `obscura-js`: V8 runtime via `deno_core`, bootstrap and Rust operations.
- `obscura-dom`: DOM tree.
- `obscura-net`: HTTP clients, cookies, robots cache and tracker blocklist.
- `obscura-ssrf`: shared URL/IP validation.
- `obscura-mcp`: MCP server.
- `obscura-render`: CSS cascade, layout, text shaping and CPU painting.
- `obscura-webgl`: opt-in Linux WebGL 1 helper.
- `obscura`: embeddable Rust API.

Navigation broadly flows from CDP through browser lifecycle, network fetch, DOM parsing and JavaScript execution. The renderer consumes the DOM/style state and paints separately.

**Concurrency correction:** current architecture documentation says each CDP connection has its own OS thread, current-thread Tokio runtime and V8 isolate. V8 work is serialized within that connection, not under one process-wide V8 lock. Different CDP connections can execute in parallel. This distinction matters when sizing one browser session per agent.

## Agent interfaces

### MCP

The MCP server maintains a live browser session. Its tools include navigation, snapshots, markdown extraction, links, form detection, click/fill/type/scroll, waits, JavaScript evaluation, console/network diagnostics, cookies/storage, tabs, screenshots and PDF output in render-enabled builds.

The `--slim` option advertises a smaller tool schema (navigate, snapshot, click, fill, evaluate, wait, markdown, close, and screenshot when rendering is enabled). It reduces advertised schema/context size; it does **not** restrict other tools from being called by name. That means Breezy must still enforce tool permissions itself.

MCP can run over stdio or HTTP. HTTP binds loopback by default. A non-loopback bind requires a bearer token of at least 32 bytes; browser origins are denied unless explicitly allowlisted; request sizes, batches, pending work and connections are bounded.

### CDP / Playwright

The documented Playwright path is:

1. Start `obscura serve --port 9222`.
2. Connect with `chromium.connectOverCDP('ws://127.0.0.1:9222')`.
3. Use a context/page and ordinary navigation, locators, evaluation, cookies, request interception and screenshots where supported.

Use `connectOverCDP`, not Playwright's own `connect` protocol. Multiple pages on one CDP connection serialize JavaScript work; separate CDP connections run in parallel.

### Persistent identities

Obscura supports named identities combining proxy, storage directory, timezone, geolocation, User-Agent/platform, stealth settings and a fingerprint seed. Cookies and localStorage can persist between runs. Separate profile directories/processes are the documented isolation boundary.

Important credential caveat: persisted cookies are plaintext session credentials. Upstream documents owner-only Unix permissions for newly created directories/files, but Windows inherits parent-directory permissions. Breezy must store profiles under a user-private data directory, never inside a project/repository, and must not sync or log them.

## Evidence and caveats

### Compatibility

The upstream benchmark repository reports (latest full WPT pass published there: 2026-09-11, Obscura commit `01e1caa3...`):

| Benchmark tier | Reported pass rate |
|---|---:|
| Core DOM/HTML/URL/fetch | 83.3% |
| Relevant broader JS-observable scope | 86.8% |
| Full testharness suite | 67.6% |

The Full tier includes areas outside Obscura's classic profile scope, including rendering, media and hardware. The WPT run is explicitly no-render; rendering regressions are handled separately by upstream fixtures. These figures are useful but are not a current-main conformance guarantee: the benchmark pins a September commit, while upstream main has continued to move.

### Performance

Upstream's own benchmark reports very low memory and strong cold-start throughput on curated fixtures. Its comparison is not a like-for-like production-browser comparison: it measures cold processes per page, while production Chromium commonly reuses a browser process across tabs. In the live 98-page corpus, upstream reports Obscura at 5.2 s median versus Chrome at 2.1 s; Obscura rendered more pages and used less memory, but was slower on heavy client-rendered SPAs. Treat all numbers as upstream-reported results, not independent measurements.

### Reliability

The upstream benchmark reports 1,432/1,500 rendered pages, 67 thin/blocked outcomes, one bounded timeout, and zero crashes/panics in its tested corpus. This is encouraging but does not establish reliability for Breezy's chosen websites, login flows or long-lived sessions.

### Security

Positive controls documented upstream:
- URL/IP validation is centralized in an SSRF-focused crate.
- Private/local network access is blocked by default for CLI/stdio MCP navigation and requires explicit opt-in for local development.
- HTTP MCP requires bearer auth for non-loopback binding and has origin/resource guards.
- CDP requires a token for non-loopback binding.
- JavaScript execution, navigation and network operations have timeouts/watchdogs; production guidance recommends worker recycling and process memory limits.

Remaining Breezy responsibilities:
- Keep Obscura bound to loopback or a private local IPC boundary.
- Do not expose CDP/MCP to LAN/public networks by default.
- Put every browser action through Breezy's permission engine and audit log.
- Apply per-agent/session CPU, memory, wall-clock, tab and request budgets outside the browser engine.
- Explicitly decide whether local project previews may be accessed; never globally enable private-network access.
- Treat browser profiles/cookies as secrets and protect them with OS user permissions/credential storage.
- Test navigation redirects, DNS rebinding, IPv4/IPv6 private ranges, proxy behavior and file/local URL handling.
- Ensure a compromised page cannot reach Runner capabilities or arbitrary host files.

## Breezy integration proposal

Introduce a backend-neutral interface owned by Breezy:

```ts
interface BrowserAdapter {
  startSession(options: BrowserSessionOptions): Promise<BrowserSession>;
  listSessions(): Promise<BrowserSessionSummary[]>;
  stopSession(sessionId: string): Promise<void>;
}

interface BrowserSession {
  id: string;
  connectCdp(): Promise<CdpConnection>;
  close(): Promise<void>;
}
```

The exact types are illustrative; the important boundary is that UI, agents and mission orchestration never depend directly on Obscura-specific APIs.

Candidate backends:
- **Obscura:** lightweight agent automation, extraction, screenshots and MCP workflows where its web compatibility is sufficient.
- **Chromium/Playwright:** compatibility fallback for sites requiring full browser behavior, advanced rendering, media/WebGL or browser APIs Obscura does not implement.
- **User's installed browser / handoff:** separate path for user-owned sessions; never silently reuse the user's personal profile.

Obscura's MCP server should not be exposed as an unrestricted second tool surface if Breezy already owns MCP permissions. Prefer CDP through a Breezy BrowserAdapter, then expose a curated set of Breezy browser actions through the same permission and trace pipeline. Alternatively, if using Obscura MCP directly, proxy every call through the permission broker and restrict advertised/allowed tools.

## Required spike before adoption

Build a disposable CI experiment, not a production dependency:

1. Pin a specific Obscura release and checksum; record upstream commit and feature flags.
2. Run the binary as a child process managed by Runner, with a unique profile directory per session.
3. Connect through Playwright CDP from a small Node/TypeScript adapter.
4. Test multiple isolated sessions, multiple tabs, cookies, login-state persistence, cancellation and process restart.
5. Test static docs, React/Vue SPAs, common auth pages, local Breezy preview, downloads, file uploads, screenshots and console/network inspection.
6. Compare with Chromium on the same machine and exact same pages: cold start, warm navigation, RSS, CPU, concurrency, success rate and action correctness.
7. Verify private-network/SSRF protections and prove a page cannot access Runner files or credentials.
8. Generate an SBOM and audit all transitive licenses. Apache-2.0 is compatible with our current permissive-dependency preference, but the complete dependency graph still needs review.

### Adoption gate

Adopt Obscura as the default agent browser only if it passes Breezy's compatibility and security corpus and offers a meaningful measured benefit. Otherwise keep it as an optional lightweight backend and retain Chromium for compatibility-critical work.

## Sources

- [Obscura source repository](https://github.com/h4ckf0r0day/obscura)
- [Obscura architecture overview](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Architecture-overview.md)
- [Obscura MCP guide](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Use-the-MCP-server.md)
- [Obscura Playwright guide](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Use-with-Playwright.md)
- [Persistent cookies and storage](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Persist-cookies-and-storage.md)
- [Manage identities](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Manage-identities.md)
- [Production operations](https://github.com/h4ckf0r0day/obscura/blob/main/docs/Run-in-production-at-scale.md)
- [Upstream benchmark repository and results](https://github.com/h4ckf0r0day/obscura-benchmark)


## Release and threat-model review

The latest GitHub release visible during this review is **v0.2.9 (2026-12-10)**. Its notes include named identities, opt-in persistent fingerprint seeds, stealth OS selection, improved Playwright iframe automation, compact MCP tool discovery, and screenshot/screencast optimizations. It also documents fail-closed behavior for invalid explicit proxy configurations and masked proxy credentials. For an initial spike, pin this release rather than tracking `main`; record its asset checksum and verify the release signature/provenance.

The upstream security policy explicitly treats SSRF/egress, availability/watchdog bypass, Rust memory safety, cross-origin/session data exposure, process/data integrity and TLS/identity correctness as security-report scope. This is useful evidence that the project recognizes browser-engine attack surfaces; it is not a substitute for Breezy's own threat model.

A particularly important deployment detail: Obscura executes untrusted page JavaScript inside V8 in the Obscura process. The upstream Docker image runs as a non-root UID so a V8 compromise inherits reduced process privileges, not root. Breezy should similarly run browser workers with the least OS privilege practical and keep them separate from the Runner's filesystem/process capabilities. Treat Obscura as an untrusted-content execution component, not as a sandbox boundary.

Upstream also documents that a non-writable profile directory can cause cookie persistence to fail quietly in some container setups. Breezy must verify profile persistence with a real write/read health check; a zero exit code is not proof that session state was saved.

The current upstream benchmark results remain pinned to an older commit than v0.2.9. Re-run the benchmark suite against the exact pinned release before using the headline performance or conformance figures for an adoption decision.


## Browser semantics and practical gaps

The documentation describes a persistent live browser session rather than stateless one-tool-per-URL calls. Pages continue running timers and network callbacks between MCP calls. Tabs retain their JavaScript globals, event listeners, frame state and pending promises while open. However, autonomous task progress belongs to the active tab; keeping a tab open does not guarantee its work continues while another tab is active. Breezy should test this carefully before mapping concurrent agents to tabs in one session.

Storage is not equivalent to a full desktop browser profile:
- Cookies and localStorage can persist to disk.
- sessionStorage is tab-scoped and in-memory.
- IndexedDB is in-memory and survives navigation within a context, but not process restart; the documented implementation is partial and does not provide full IndexedDB conformance.
- Persistent cookie/profile files contain credentials and require strict OS-level protection.

Visual/browser fidelity also has explicit limits:
- MCP provides screenshots and raster PDF output, but not a video-frame stream; CDP screencasting is a separate integration.
- PDF output is raster-backed, so text selection/searchability differs from Chromium's vector/text PDF output.
- WebGL is an opt-in Linux x86-64 preview, not a general cross-platform browser capability.
- Playwright/CDP compatibility does not imply full Chromium Web API or CSS compatibility.

These constraints strengthen the proposed split: use Obscura for agent-first navigation, DOM interaction and extraction when the site passes our compatibility tests; retain a full Chromium backend for visual QA, media, WebGL, complex web apps and workflows requiring browser-grade storage semantics.


## Connection cost and agent concurrency

The current CDP server source makes the concurrency cost explicit: each live CDP connection owns an OS thread, a current-thread Tokio runtime and its own V8 isolate. The documented default cap is 128 live connections per worker. Each connection reserves a 512 MiB native stack address range, committed on demand rather than fully resident. The server also bounds pending WebSocket handoffs and deferred messages to avoid unbounded queue growth.

Implication for Breezy: do not equate "one agent = one tab" with unlimited parallelism. A single CDP connection can own multiple tabs, but JavaScript work within that connection is serialized; separate CDP connections can run concurrently, but each adds a thread and isolate. Benchmark the trade-off with realistic concurrent agents and measure resident memory, virtual address reservations, CPU contention and tail latency. The initial spike should start with a small number of browser sessions and explicit per-project/session limits, not Obscura's maximum connection count.


### SSRF implementation detail from source inspection

The shared `obscura-ssrf` crate's current `is_forbidden_ip` implementation is more thorough than a simple RFC1918 check. It covers loopback, private, link-local, broadcast, documentation, unspecified, multicast, 0/8, CGNAT (100.64/10), benchmarking (198.18/15), 6to4 relay anycast (192.88.99/24), most of 192.0.0.0/24, reserved 240/4, IPv4-mapped/compatible IPv6, NAT64 translation, 6to4, Teredo, discard-only and local-use NAT64 ranges. The source describes the same deny-set as shared by literal-host validation and DNS-resolution checks across the regular and stealth network transports.

The CLI's `--allow-private-network` flag is a per-client opt-in, while `OBSCURA_ALLOW_PRIVATE_NETWORK` is process-wide and remains supported for compatibility. Breezy should never set the process-wide opt-in for its normal agent browser. If local preview access is needed, grant it only to a dedicated session with an explicit destination policy, then test redirects and DNS rebinding end to end.


## Packaging trade-off: render vs no-render

The v0.2.9 release publishes both full and no-render x86-64 archives for Windows and Linux. The no-render archives are roughly 44 MB versus roughly 73 MB for the full archives. The MCP documentation says screenshot and PDF tools are available only in render-enabled builds; the no-render build still exposes navigation, snapshots and interaction.

For Breezy, this suggests two deployment profiles worth measuring:
- **Automation profile:** no-render Obscura for lower download size and agent navigation/DOM interaction, paired with Chromium only when visual verification is requested.
- **Visual profile:** render-enabled Obscura when its CPU renderer's screenshot/PDF behavior passes our fidelity tests.

Do not assume the full renderer is always worth its additional footprint, but do not remove visual evidence from the product just to save ~29 MB without testing the workflow impact.


## Executed smoke test (2026-12-22)

Breezy's CI downloaded the official v0.2.9 x86-64 release archives, verified their SHA-256 digests against GitHub release metadata, and ran the MCP browser smoke harness on both `ubuntu-latest` and `windows-2022`.

Both platforms passed:
- MCP initialize and `tools/list`.
- `--slim` advertises nine tools, including navigate, snapshot, fill, click and screenshot.
- Navigate to a deterministic local `data:` page.
- Fill an input and click a button that changes page content.
- Read the changed content through `browser_snapshot`.
- Capture a screenshot and verify the returned bytes have a valid PNG signature.

The server identified itself as `obscura-mcp` version `0.2.9`. The client requested MCP protocol `2025-06-18`; Obscura selected `2024-11-05`. Breezy should respect the server-selected negotiated version and test compatibility with its own MCP client implementation.

CI evidence: [Obscura MCP smoke run #51024850692](https://github.com/kikusuka/Breezy-Harness/actions/runs/51024850692).

**Scope of this result:** this proves the pinned binaries run on both target operating systems and that core MCP browser interactions and screenshot capture work on a deterministic fixture. It does not establish arbitrary-site compatibility, login reliability, storage persistence, multi-agent concurrency, security isolation or production readiness.


### SSRF negative test result

The follow-up CI run also passed on both Windows and Linux: a local HTTP fixture listened on loopback, the agent browser attempted navigation to that address, Obscura returned an MCP tool error, and the fixture received **zero requests**. This validates the default loopback block for this tested path. It is not a complete SSRF audit; redirects, DNS rebinding, IPv6, mapped addresses, proxy behavior and alternate transports still need dedicated tests.

Evidence: [Obscura browser/security smoke run #51025132893](https://github.com/kikusuka/Breezy-Harness/actions/runs/51025132893).
