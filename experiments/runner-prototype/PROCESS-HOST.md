# Breezy Runner process host

The host owns a separate Node.js Runner process for one selected workspace. It assigns request IDs, correlates concurrent responses, applies 1 MiB request/response bounds, times out stalled requests, captures bounded stderr diagnostics, and shuts down the child process.

This is a process transport primitive, not a production sandbox. The existing Runner prototype still has filesystem TOCTOU limitations and a deliberately narrow command allowlist. The permission gateway is a separate Core-side boundary; this host does not silently grant capabilities or expose the child process to renderer code. The Theia backend/RPC binding and OS-enforced isolation remain explicit integration work.
