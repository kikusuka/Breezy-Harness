# Obscura browser spike

This experiment tests the official Obscura **v0.2.9** release without adding Obscura as a Breezy production dependency.

## What CI does

1. Downloads the official x86-64 release archive for Windows or Linux.
2. Verifies its SHA-256 against the digest published by GitHub Releases.
3. Starts `obscura mcp --slim` as a child process.
4. Negotiates MCP, discovers the tool list, and verifies navigation/snapshot/fill/click/screenshot tools.
5. Navigates to a deterministic local data page, fills a form field, clicks a button, and verifies the changed DOM through a fresh snapshot.
6. Verifies the render-enabled build returns a valid PNG screenshot.
7. Starts a local loopback HTTP fixture and verifies Obscura refuses navigation to it by default without sending a request to that service.

## Pinned release

- Release: [Obscura v0.2.9](https://github.com/h4ckf0r0day/obscura/releases/tag/v0.2.9)
- Linux x86-64 full build SHA-256: `c96b3997f6a9993b113d3f680d4c0799583dace51bc6329803b34d9ec9c71b25`
- Windows x86-64 full build SHA-256: `3f0b770e5eee4aa2f3de8c0fff871cab47f5ec3c315312f7659b420acc9554e9`

## Run locally

After extracting the release archive:

```sh
node experiments/obscura-browser-spike/mcp-smoke.mjs /path/to/obscura
```

On Windows, pass the path to `obscura.exe`.

## Limits

This is a narrow compatibility/security smoke test, not a browser conformance suite. It does not test arbitrary production websites, authentication, downloads/uploads, storage persistence, iframe behavior, concurrent agents, long-running stability, performance, or sandbox escape resistance. Passing does not authorize adoption as the default Breezy browser.
