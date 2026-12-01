# Agent Note: Prism composer uses native effort selection and explicit dictation

Status: implemented

English | [中文](2026-12-01-prism-composer-native-effort-and-dictation.zh.md)

## Problem

A compact composer needs model selection, permissions and session telemetry in one toolbar. A separately styled range input duplicates Prism's reasoning controller and misses its starfield material, detents, motion preferences, coexistence and cleanup. DSH adapters also supply different reasoning ladders, including unnamed provider defaults and out-of-order known strengths. Dictation must edit the addressed draft without sending a message or leaking late results into another session.

## Decision

The composer places its existing model slot beside the leading tools. Known permission modes display their existing icon while closed and their label while open; accessible names and the Full access confirmation retain their native behavior. Inline throughput, cache and context values use the existing session telemetry. Missing provider quota information is not replaced with example values.

The model menu opens onto a provider chooser and then only that provider’s models; browsing does not select a route, while choosing a model submits the exact provider/model pair. Prism's existing `EffortSliderController` supplies the single reasoning slider through the native model-state and selection bridge. Its default mode is upstream `auto`, with `starfield` as the default material. Explicit `off` remains off, and an external slider causes `auto` to yield. A marked native effort control is hidden only while Prism owns the replacement; disabling, yielding and disposal restore it and its focus when applicable. Native model and effort choices remain usable without Prism.

Starfield uses a neutral unfilled track and reserves the violet row highlight for the highest unlocked tier. Its fill moves with the knob and derives its color and star density from the adapter’s normalized effort ladder. Off and the first active step on a ladder with multiple active tiers have no star animation. The assembled browser snapshot records the visual state for each native DeepSeek tier. The paint follows the DSH slider credited in [Obsidian Prism v1.0.9-beta.2](https://github.com/RMvdesi/obsidian-prism/blob/bf64fdc9ced2e485b60816e334601a565e1e144b/README.md).

Model logos identify the advertised model independently of the routing gateway. Provider rows use a unique most frequent recognized model family; ties and unknown gateways retain a neutral API symbol. Only bundled marks are selectable, so optional branding cannot produce a missing image. Catalog labels remain the accessible identity.

The slider orders known effort IDs by strength while retaining unknown IDs in their adapter positions, following the DSH ladder convention inspected in Nwflower/dsh-claude-style. It adds a provider-default step only when the adapter names no default, and submits that step without a fabricated effort ID. Pointer capture retains a drag outside the track. Active gestures and pending selections retain their displayed tier until the Host reconciles success or failure; stale snapshots do not overwrite pending effort memory. Keyboard arrows, Home and End use the same native selection operation and retain the open menu. The shared frame scheduler owns knob and crystal work; suspension and disposal release the controller's work independently.

`SpeechInputButton` feature-detects the browser's Web Speech API and starts only after an explicit click. Interim text is a status; final phrases replace the current selection in the draft through the input machine. Dictation does not submit. Disabling or switching sessions aborts recognition and retires callbacks; a delayed caret restoration is cancelled on session or lock changes. The browser owns microphone access and its speech service, which may use a network connection; audio does not enter the DSH transport. Unsupported browsers, denied access and recognition failures display localized explanations.

## Alternatives considered

**A second styled range input.** It duplicates the existing controller, permits two visible controls and omits upstream interaction and lifecycle behavior.

**A fixed seven-tier ladder or copied model names.** It invents choices for adapters that expose different capabilities. The Host catalog supplies selectable IDs and labels.

**Automatic recording or automatic sending.** Recording without an explicit gesture and submitting an unreviewed transcript conflict with the draft's existing editing and send boundaries.

## Consequences

The default model menu includes Prism's visual slider. Users can select `off` to retain native effort choices. Browser dictation availability and microphone permission remain browser-dependent. Component and controller tests cover native selection, fallback restoration, ordering, pending acknowledgements and speech cleanup. Browser checks cover the compact toolbar, real selection acknowledgements and menu bounds at desktop, 390px and 320px widths. Actual microphone transcription requires a separate user-granted browser session; mock recognition tests do not establish live speech-service availability.
