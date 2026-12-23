# Permission-enforced Runner gateway

This Core-side gateway is the mandatory authorization seam for Runner operations. It maps each supported protocol method to a capability and resource, evaluates current policies immediately before forwarding, and defaults to deny.

- list and read require workspace.read for the requested workspace-relative resource.
- write requires workspace.write for the requested workspace-relative resource.
- run requires process.execute for the exact command and arguments.
- status is a non-mutating health check and does not access workspace data.
- Deny and approval-required precedence come from the central permission evaluator.
- Explicit approval applies only to the current request; it does not create a persistent grant.
- Approval requests and permission decisions are appended to the supplied journal before Runner receives an operation. If audit persistence fails, the operation is not forwarded.
- Responses are checked for request-ID correlation and valid success/error shape.

The desktop host must own the child-process lifecycle and connect its private stdio channel to RunnerTransport. UI code must not construct or access the transport directly. The policy provider must return the effective policy set for the selected project and task.

This is a Core authorization boundary, not an OS sandbox. Production still requires OS-enforced isolation, robust symlink-race protection, process-tree cleanup, secure host lifecycle management, and recovery/reconciliation. Never expose the raw Runner transport to agents or UI components.
