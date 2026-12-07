# Desktop performance verification

The current performance work targets renderer work introduced by the plugin,
especially during typing, streaming and conversation navigation. It does not
replace Harness input, session, upload or permission ownership.

## Changes

- Make the native send/stop marker idempotent. An unchanged stop attribute must
  not schedule another full choreography pass on the next animation frame.
- Treat the shipped native assistant body as conversation prose, while retaining
  route mounts, user sends, menus, approval cards, toolbars and composer changes.
- Localize only changed native control subtrees; skip drafts and response bodies.
- Resize the official seasonal canvas using delivered ResizeObserver geometry,
  preserve the canvas between conversations, and handle zero width and DPI changes.
- Update companion rendering only when its meaningful session state changes.
- Apply configured frame limits to the retained upstream optical controllers.
- Keep manual code folding and the outline current without full-page scans for
  ordinary streamed text or editor keystrokes.

The original seasonal particle implementation and retained upstream wave and
companion algorithms remain intact. These changes remove unnecessary work around
the renderers rather than disable the effects.

## Reproduce

Use the isolated Windows desktop runner documented in
[development](development.md). It requires an already prepared synthetic profile
inside this checkout’s `.artifacts/`, three seeded demonstration conversations and
the reserved local Messages service. No real model request is sent. The runner
does not install packages or modify the everyday desktop profile.

Compare the accepted v0.0.7 package and the new build with the same balanced
settings, 180 FPS ceiling, 1440 × 1000 content size and device pixel ratio 1.
CPU profiles and a concurrent requestAnimationFrame/long-task probe are collected
in six scenes. The dedicated test window has background throttling disabled to
prevent OS focus changes from corrupting foreground sampling.

## Measured result

The accepted v0.0.7 baseline and two complete runs of the final build used the
configuration above. Cumulative JavaScript time covers each scripted workload;
it is not per-keystroke latency or model response speed.

| Workload | v0.0.7 | Optimized build, two runs |
| --- | ---: | ---: |
| Type the same 107-character draft | 1,110 ms JS | 521–559 ms JS |
| Send and receive the local streamed reply | 1,981 ms JS | 636–650 ms JS |
| Nine existing-conversation switches | 1,027 ms JS | 807–903 ms JS |
| Blocking time over 50 ms during those switches | 639 ms | 87–141 ms |
| Stop-marker mutations during one streamed reply | 690 observed in a separate diagnostic | 2 in each final run |

The final runs recorded **zero page errors**, no long tasks while typing or
moving the pointer over the home effect, and foreground frame-interval p95 of
**7.3–7.5 ms** across the six scenes on this display. The pointer workload itself
did not show a material improvement; the strongest gains are typing, streaming
and navigation. A brief route/send long task can still occur. The Electron GPU
diagnostic reported software canvas/compositing, so hardware acceleration is not
assumed. Frame intervals are browser scheduling measurements, not proof of every
composited frame or a guarantee for other hardware or background windows.

The performance source passes **778 tests in 92 files**, core typecheck, build and
package/documentation verification. Installed-host regression passes 19 smoke
checks, 11 settings checks including 48 segmented groups, 8 trusted Chromium
file-drop cases and 4 content checks including the unchanged 1,800-line code
block. A 65-second lifecycle replay completed 24 settled route/menu cycles with
zero page errors and no measured accumulation of nodes or event listeners.
This short replay is not a long-term memory guarantee. The current pass does not
repeat the historical Windows Explorer OLE, macOS or Linux matrices.

Diagnostic outputs remain under `.artifacts/performance-v008/`, outside Git.
Web/headless rendering is recorded separately and is not used as a desktop FPS
claim. These fixes ship in [v0.0.8](releases/v0.0.8.md). The installed daily profile
and previously published v0.0.7 tag/assets are unchanged. The release also adds
the next-stable upgrade-card case, bringing its unit suite to 779 tests.
