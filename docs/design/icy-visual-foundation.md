# Breezy desktop visual foundation

**Status:** Implemented in the Theia workspace view; further screens must adopt these tokens and acceptance checks.

## Direction

Breezy's interface should feel cool, clear, and grounded: a crisp icy-blue identity carried by quiet, light surfaces, precise typography, and restrained depth. Blue is an interaction and identity colour, not a full-screen wash. Avoid generic dark-navy dashboards, neon/glow effects, glassmorphism, toy-like pastels, and decorative status indicators.

This direction refines the earlier creamy-and-dreamy brief rather than discarding its calm, tactile restraint. The overall surface stays light and readable; the brand and active states become cooler and more recognisably Breezy.

## Semantic tokens

Initial reference values require contrast testing against actual Theia themes:

| Token | Reference | Purpose |
|---|---|---|
| canvas | #F3F7FA | Main workspace background |
| surface | #FFFFFF | Editor, cards, primary panels |
| surface-muted | #EAF1F6 | Quiet grouping and secondary panels |
| ink | #1D2A36 | Primary text |
| muted | #526575 | Secondary text |
| line | #D6E1E9 | Borders and separators |
| blue | #397FB8 | Brand and primary action |
| blue-hover | #2E6FA6 | Hover/active action |
| blue-soft | #E5F1FA | Selected and informational surfaces |
| focus | #1769AA | Visible keyboard focus |

The Theia extension currently uses host semantic theme variables as fallbacks. This is deliberate: do not force a light palette over a user's selected high-contrast or dark theme. A future token provider should map semantic tokens to the active theme and verify WCAG contrast for text, controls, focus indicators, and meaningful boundaries.

## Component rules

- Use 8–12px radii for grouped surfaces and 6–8px for compact controls.
- Use thin, cool-neutral borders; shadows should be barely perceptible and never substitute for boundaries.
- Primary actions need clear labels, hover, active, disabled, and keyboard-focus states.
- Use blue sparingly for actions, selection, focus, and verified product identity.
- Keep body copy readable and concise; use letter spacing only for small section labels.
- Respect reduced-motion preferences.
- Never imply a runner, model, agent, mission, or connection is active unless the runtime confirms it.

## First implementation

The Theia Breezy workspace view now applies the visual treatment to its project-root cards, primary folder action, settings surface, form controls, status boundary, and keyboard focus. The styling retains Theia theme fallbacks and reduced-motion behavior. It does not introduce a fake chat or agent panel: those surfaces must be connected to real Core state before they can claim to work.

## Acceptance checks

1. Inspect on Windows and Linux at common window sizes and high-DPI scaling.
2. Verify default, dark, and high-contrast Theia themes; no forced low-contrast text.
3. Keyboard-tab through every control and verify visible focus.
4. Confirm disabled workspace-scoped settings remain legible and cannot be changed without an open workspace.
5. Confirm no layout overflow at narrow widths and 125–200% display scaling.
6. Compare editor, terminal, dialogs, and custom Breezy views for consistent semantic colours.
7. Run automated accessibility/contrast checks and manual screen-reader review before calling the visual system complete.
