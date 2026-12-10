# Breezy Harness

An open-source development harness by Breezy.

Breezy Harness is an agent-native development workspace built around a simple principle: **the developer owns the workspace; agents become capable collaborators inside it.**

## Current milestone

The first milestone is a desktop-first workspace foundation:

- Unified IDE / Chat presentation.
- Project explorer and editor surface.
- Contextual agent and mission panel.
- Integrated terminal panel.
- Responsive layout shell.
- Windows and Linux build checks.

The current UI is an interaction prototype. The editor is not yet connected to a filesystem, the terminal does not execute commands, and chat is not connected to an agent runtime. Those boundaries are deliberately visible rather than simulated as working features.

## Run locally

Requirements: Node.js 20 or newer.

```bash
npm install
npm run dev
```

Create a production build:

```bash
npm run build
npm run preview
```

## Principles

- Human control remains explicit.
- Agent activity is observable and interruptible.
- UI state must reflect real state; no fabricated progress or success.
- Layout adaptation must never change permissions or execution settings.
- No silent provider substitution.
- Prefer a calm, useful default with meaningful customization.
- Windows and Linux are first-class targets.

## Architecture direction

The workspace UI is being developed separately from the future Harness Core, Agent Runtime, and controlled Runner. The UI must not become the security boundary. Filesystem access, terminal execution, approvals, budgets, and recovery will be enforced by the runtime and runner layers.

## Status

Early development. Architecture and runtime choices are still being validated; the current scaffold is not a commitment to a specific editor framework or agent SDK.
