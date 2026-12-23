# Breezy Agent runtime integration boundary

**Status:** First conversation-only integration slice  
**Theia version:** 1.78.0

## Decision

Use Theia AI as Breezy's initial model/chat integration layer. Keep Breezy responsible for mission lifecycle, orchestration, permissions, Runner execution, durable records, recovery, and human intervention.

The desktop application includes Theia AI Core, Chat, Chat UI, the AI configuration UI, and the OpenAI and Ollama providers. The custom `@Breezy` chat agent is registered through Theia's public Agent and ChatAgent contribution points.

## Security boundary

The first slice intentionally exposes no tool functions to the Breezy agent:

- `functions` is an empty list.
- The custom agent cannot read or write workspace files.
- It cannot invoke terminal/process, browser, MCP, Git, or mission operations.
- Built-in Theia IDE chat agents are filtered out. This prevents a second agent path from bypassing Breezy's permission-controlled execution architecture.
- The agent prompt explicitly prohibits claims of file inspection, code changes, test runs, or completed execution.

The Theia AI provider layer is not a security boundary. Any future tool function must call Breezy Core through a trusted backend service. It must not call Theia FileService, TerminalService, shell APIs, or arbitrary host APIs directly.

## Provider and cost behavior

Ollama is included for local model use without per-request hosted inference charges (hardware and electricity costs still apply). OpenAI is an optional provider and may incur charges under the user's own account. No API key is bundled, no model is silently selected, and no fallback provider is configured by Breezy.

Provider credentials must use Theia's supported configuration/credential mechanisms and must never be written to workspace files, mission records, event journals, or source control.

## Next integration gates

1. Define a Breezy-owned AgentAdapter contract for message streaming, cancellation, model metadata, and tool-call proposals.
2. Bridge proposed tool calls to Core using the existing permission-enforced Runner gateway.
3. Wire the Theia desktop backend to that gateway and a durable, fail-closed permission audit journal. The current Theia Runner backend still uses its own bounded read-only process host and is not yet connected to Core.
4. Add explicit user approval UX and durable task/run records before exposing write or process tools.
5. Add restart recovery and only then enable pause/resume/redirect controls in the Agents workspace.

## Acceptance criteria for this slice

- The desktop bundle resolves all Theia AI packages at the same pinned version as the rest of Theia (1.78.0).
- The application exposes the custom Breezy chat agent and hides built-in chat agents.
- Breezy's tool list remains empty.
- A configured local Ollama provider can be used without an external API key.
- An optional OpenAI provider can be configured by the user.
- No provider fallback, tool execution, or agent task progress is fabricated.
- Windows and Linux desktop packaging remains green.
