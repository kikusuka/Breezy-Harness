# Breezy Harness workspace experience

**Status:** Proposed product design foundation  
**Branch:** `design/creamy-dreamy-workspace-foundation`  
**Date:** 2026-12-14  
**Decision scope:** Workspace information architecture, visual direction, interaction principles, and UI-to-core boundary.

## Product experience principle

Breezy Harness is a developer-owned workspace where agents are capable collaborators. The interface should feel calm, tactile, focused, and quietly capable. It must make substantial agent work understandable without turning the workspace into a wall of telemetry.

The visual direction is **creamy and dreamy**: warm paper-like surfaces, soft contrast, subtle depth, restrained Breezy blue accents, and precise typography. This is not a pastel toy aesthetic, a generic AI dashboard, or a monochrome navy IDE.

## Visual direction

### Palette

Use warm neutrals as the foundation and blue as a deliberate interaction/accent colour.

| Token | Proposed value | Use |
|---|---|---|
| `canvas` | `#F6F3EC` | Main application background; warm oat |
| `surface` | `#FFFEFA` | Editor, cards, menus and primary panels |
| `surface-muted` | `#EEEAE1` | Secondary panels and subtle grouping |
| `surface-raised` | `#FFFFFF` | Popovers and floating surfaces |
| `ink` | `#252A30` | Primary text; warm charcoal |
| `ink-muted` | `#74766F` | Secondary text |
| `line` | `#E4DED2` | Borders and separators |
| `breezy` | `#3978B9` | Primary brand/action blue |
| `breezy-soft` | `#E5EFF8` | Selected states and quiet blue surfaces |
| `success` | `#477A61` | Verified/success states |
| `warning` | `#A87535` | Attention required |
| `danger` | `#B65E58` | Errors and destructive actions |

These are starting tokens, not a claim that contrast and accessibility have already been validated. Before implementation, calculate contrast for text, icons, borders and focus indicators. Adjust values where needed.

### Shape, depth and typography

- Use a restrained radius scale: 6px for compact controls, 9px for panels, 12px for larger surfaces.
- Prefer thin warm-grey borders and very subtle shadows. Avoid glassmorphism, excessive blur, glowing gradients and stacked floating cards.
- Use a highly legible UI sans-serif for controls and prose, and a clear monospace for code and execution output.
- Establish hierarchy through spacing, weight and alignment rather than oversized headings.
- Keep motion short and purposeful. Respect reduced-motion preferences.
- Icons are consistent line icons; do not use emoji as interface icons.
- The default experience is warm light. A dark theme can be designed later using the same semantic tokens, not by inverting colours mechanically.

## Workspace information architecture

The workspace is the primary product surface. Navigation should stay compact and stable:

- **Home** — recent projects, resumable work and a clear route into a workspace.
- **Projects** — project discovery, creation and project-level settings.
- **Workspace** — the unified IDE/chat environment for the selected project.
- **Missions** — task-centred work, plans, state, evidence and outcomes.
- **Activity** — searchable project journal and run history.
- **Extensions** — MCP servers and other integrations, with explicit capabilities and health.
- **Settings** — application, project, model, permission and appearance configuration.

The exact navigation labels and grouping remain subject to usability review. Do not create separate top-level destinations for Chat and IDE.

### Unified workspace composition

1. **Global navigation rail:** narrow, icon-led, with labels available on hover/focus and accessible names.
2. **Workspace header:** project identity, current context, branch/worktree information when available, and a small number of global actions.
3. **Workspace toolbar:** compact Chat/IDE presentation switch, panel controls, and current task/mission affordance.
4. **Project explorer:** contextual and collapsible; file operations must be backed by the real workspace service.
5. **Central work surface:** tabs or split views for editor, chat, browser, diff/review, preview and tool-specific content.
6. **Agent collaborator panel:** resizable and collapsible; shows current mission, plan, meaningful current action, approvals and evidence.
7. **Integrated terminal:** bottom panel with sessions, output and process state supplied by the Runner.
8. **Status area:** only verified workspace, branch, runner and diagnostic state.

Chat and IDE are presentation modes over the same project, mission and agent state. Switching modes must not interrupt a run, discard context, or create separate application sessions.

### Adaptive layout

- The application may suggest or automatically apply layout changes based on the task, but users can override them.
- Manual resize, move, collapse and pin actions take priority over automatic layout changes.
- Remember panel preferences per project; allow a global default.
- Layout changes must never change permissions, execution settings, model routing or project state.
- The agent panel may become more prominent during active collaboration, but it must not steal focus or unexpectedly cover user work.
- Provide predictable minimum panel sizes and a one-action way to restore a known layout.

## Agent collaboration model

The agent panel is a work surface, not a chat transcript with decorative status labels.

At a glance it should answer:
- What mission is active?
- What is the agent doing now?
- What has it completed?
- Is it waiting for the user, a tool, or a dependency?
- What changed?
- What evidence supports the result?
- How can the user pause, redirect, take over or cancel?

Use two levels of detail:

- **Overview:** current phase, next meaningful action, concise progress, blockers and user controls.
- **Inspection:** tool calls, commands, files touched, outputs, decisions, approvals, retries and evidence.

Never fabricate progress, tool activity, model identity, runner health or verification. Empty, unavailable and failed states must be explicit and visually distinct.

Human control must be reachable without hunting: pause, stop, redirect, inspect changes and take over. Destructive or externally visible actions require the permission system's approval flow.

## UI and Harness Core boundary

The UI must not own mission lifecycle, permission decisions, process execution, durable history or evidence validity.

The UI communicates through a stable application interface:
- **Queries** read project, mission, agent, event and evidence state.
- **Commands** request actions such as create mission, pause, resume, redirect or approve.
- **Events** communicate state changes and activity.
- **Capabilities** describe what the current user/session is allowed to do.

Harness Core and the Runner remain authoritative. The UI renders server/core-confirmed state and reports command outcomes. A disabled button is useful feedback, not a security boundary.

The design should be implementable as custom Theia workbench contributions if the Theia proof of concept passes. Do not build a second standalone React IDE that duplicates Theia's editor, filesystem, terminal or workbench infrastructure.

## Prototype disposition

The existing React/Vite prototype is a reference for interaction ideas and visual exploration only. It contains illustrative file contents, a preview-only terminal and a disconnected chat panel. Preserve useful concepts; do not migrate its mock data or pretend controls into the desktop product.

The desktop foundation remains provisional until the Theia proof of concept passes the documented Windows/Linux, Runner, workspace, packaging, resource and licensing gates.

## Implementation sequence

1. Validate this information architecture against the agreed product requirements.
2. Define reusable semantic tokens, typography, spacing, focus, motion and component states.
3. Build a small visual shell in the Theia proof of concept: navigation, workspace header, central surface and collaborator panel.
4. Connect the shell to real read-only project/run state before adding mutating controls.
5. Add command flows with explicit pending, success, failure and permission states.
6. Validate keyboard navigation, screen-reader labels, contrast, resizing, reduced motion and narrow-window behaviour.
7. Only then expand to missions, browser, extensions, settings and advanced layouts.

## Non-goals for this milestone

- No complete visual redesign implementation in the old React/Vite prototype.
- No fake agent, mission, terminal or browser data.
- No model routing, swarm orchestration or extension execution implementation in the UI.
- No commitment to a final Theia architecture before the proof of concept.
- No broad component-library dependency without checking maintenance, accessibility, licence and bundle cost.

## Open validation questions

- Does the warm palette maintain sufficient contrast in dense code/diagnostic views?
- Which panels deserve persistent visibility versus contextual opening?
- How should Chat/IDE switching behave at narrow window widths?
- Which adaptive layout changes are genuinely helpful rather than surprising?
- Can the intended custom workbench be implemented cleanly through Theia extension points?
