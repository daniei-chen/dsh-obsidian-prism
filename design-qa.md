# Prism v0.0.1 visual acceptance

Date: 2026-12-04. Target: the external plugin installed in DeepSeek Harness `0.2.2-rc.5`, with an isolated Chinese-language profile and deterministic local replies.

## Findings

No unresolved P0, P1, or P2 visual issues remain in the inspected native flows. The accepted differences retain Harness branding, project controls, access modes, and native tools. This is an adaptation of the supplied references, not a replacement application shell.

| Area | Finding and accepted result |
| --- | --- |
| Main surfaces | The gray cast is removed. Main and header are white; sidebar is neutral `#fcfcfc`; separators are `#f5f5f5`. Selection retains a small native indicator without tinting the page blue. |
| Navigation | One new-chat icon, tighter navigation, native project actions, uppercase relative ages, and a running indicator tied to actual generation. |
| Effects | New conversations retain the upstream glyph field and horizon. Existing conversations keep the same canvas and resting image during switches and loading gaps, with no route entrance veil. |
| Companions | Four main actors and three miniature companions remain present. The same rig preserves stacks and interaction state. The white 380px add menu does not hide the actors. |
| Composer | The inspected 1278 × 940 conversation has a 712 × 99px composer and 24px bottom clearance. The new-chat composer has 20px clearance. |
| Models | Current-provider models and reasoning controls appear together. The reasoning caption and High/Max value both use 13px and `rgb(51, 65, 85)` in the inspected light theme. |
| Transcript | Duration is one consistent text treatment, with no completion divider or thought rail. Actions and token counts use compact spacing. Context injection is hidden in the reading view. |
| Statistics | Speed, cache, and context open separate opaque cards. Cache shows a headline percentage and recorded token counts. Missing context capacity is stated explicitly. |
| Upgrade entry | Native plugin details displays the transparent whale mark and places the v0.0.1 Stable update card above the introduction. It checks automatically and links release history. Theme settings shares installation state with this entry. The card fits at 390px. |

## Comparison evidence

The reference conversation is the supplied `codex-clipboard-471fe586-bb2b-472c-8807-14619a32b2d9.png` at 1278 × 940. The implementation is captured at a 1278 × 940 CSS viewport with device scale factor 1. The reference includes Windows title chrome; the browser capture contains app content only. Native Harness header and sidebar proportions are intentionally retained. Reply content is synthetic and differs from the reference.

Reference and implementation were opened together in `.artifacts/prism-desktop-plugin/stable-design-qa/conversation-comparison.jpg`. A focused model comparison uses the supplied `codex-clipboard-4f0c4cf2-142c-4303-be4c-86280c4cb1d5.png` beside the actual menu in `model-comparison.jpg`. These local comparison files retain the user's reference material outside the published source assets.

Published implementation captures: [home](docs/assets/readme/prism-home.jpg), [conversation](docs/assets/readme/prism-chat.jpg), [model menu](docs/assets/readme/prism-models.jpg), [cache card](docs/assets/readme/prism-cache.jpg), and [add menu](docs/assets/readme/prism-add.jpg). Detail images are crops of actual browser captures; none is a generated UI mockup.

## Required fidelity review

| Surface | Review |
| --- | --- |
| Fonts and typography | Native Harness UI font and Chinese fallback remain consistent. Body text, truncation, duration labels, compact metadata, and effort labels were inspected at full resolution. The reference's smaller auxiliary text informs hierarchy; the requested equal effort-label treatment takes precedence. |
| Spacing and layout | Full-page and focused comparisons cover the faint sidebar boundary, header line, composer clearance, narrow white menus, action-row density, and project navigation. Native split statistics scroll within their pane. |
| Colors and tokens | White reading surfaces, neutral sidebar, and faint separators match the latest request. Pinned upstream shaders supply the optical field; palettes intentionally vary with phase and selected settings. |
| Assets and image quality | The licensed upstream glyph effects, pixel sprites, and rig remain in use. Pixel edges are crisp at scale 1. Screenshots show real application assets without placeholder artwork or synthetic interface images. |
| Copy and content | Chinese menus omit duplicate English aliases. Durations use `m` and `s`; token counts use `k toks`/`m toks`; relative sidebar ages use uppercase units. Native accessible labels and action ownership remain available. |

## Behavior and limits

Installed-package acceptance covers native settings persistence, disabling and enabling, the model menu, all seven optional chunks, painted companions and stacking, six conversation switches with an identical horizon snapshot, metrics, and a 390px viewport. Separate browser replays cover native approval, recovery, keyboard navigation, settings conflicts, and canvas restoration. Test results are recorded in [Prism status](PRISM-STATUS.zh.md).

The final plugin tarball passes 16 installed-package checks with no console errors. The full Prism suite passes 1,169 tests in 114 files, and the built browser replay passes 34 scenarios in nine files. Update-card regression includes stable-to-stable discovery, explicit installation, and pending-restart feedback after opening another update entry. Native detail acceptance also checks the shipped whale icon, update-card position, and narrow layout.

The inspected native preview reported no console errors. Auto review was selected through the official review plugin and its confirmation in the isolated profile. No real provider requests were made. Windows browser acceptance does not substitute for macOS or Linux desktop testing; missing host context capacity remains an explicit data limitation.

## Acceptance checklist

- [x] Open reference and implementation together; inspect full views and focused controls.
- [x] Check typography, spacing, colors, artwork, and copy.
- [x] Confirm native model, menu, metrics, and update controls remain functional.
- [x] Confirm the home effect, conversation effect, and companion continuity.
- [x] Keep only synthetic demonstration content in published screenshots.

final result: passed
