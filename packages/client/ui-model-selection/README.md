# @deepseek-ai/dsh-client-ui-model-selection

English | [中文](README.zh.md)

Model selection plugin, browser half: TWO entries over ONE per-session directory owned by `ModelDirectoryResolver` (`ctx.modelDirectories`). For ordinary sessions, the `/model` popupSelect contribution (registered through `ctx.commandUi`) and the composer's named `conversation.input.model` seat both load the session's advisory directory through `session.models` and submit through `session.selectModel` via the same `ModelDirectory` instance. The compact composer trigger opens onto a provider chooser and then only that provider’s models. Browsing does not change the route; selecting an exact model submits its provider/model pair. The native effort list remains the fallback when no decoration owns its marked control. `/model` applies the selected model's default effort, and the composer can then choose any advertised effort.

Catalog refreshes triggered by settings changes retain an in-flight selection's ownership and busy state. A refresh begun during selection updates only advisory groups and provider failures; it cannot replace the pending selection or overwrite its committed result. Only a newer selection, connection reset or disposal retires selection results. Menu handlers preserve already handled keys and composing input, including arrows owned by the optional effort slider.

Host and transport failures release the current operation's busy state and preserve the last confirmed selection and catalog. Failed catalog loads expose the menu's Retry action; failed selections expose the composer toast and permit a new choice. A confirmed successful selection clears the previous selection toast. Retired requests cannot publish errors over a newer operation or after disposal. Failed selections are never automatically replayed; a lost acknowledgement can leave the Host ahead of the display until the next catalog reload. The [request-recovery decision](../../../.agents/notes/implemented/bug-fix/2026-12-01-model-selection-transport-recovery.md) explains this ownership.

The Host-reported provider/model/reasoning `ModelSelection` is the single selection fact, but it is echoed only when the exact provider/model pair remains in the advertised groups; an absent catalog row leaves the routable selection intact while the trigger prompts `Select model`, no stale row is synthesized, and no Effort row is shown until the user picks an advertised model. Directory loads and selections retain independent request generations so catalog refreshes cannot retire pending selections; a connection reset drops every resident projection and repulls the Host-restored selection before display. Provider-local metadata failures list inline while usable groups stay selectable, and selection failures retain the prior selection and directory.

The Prism selection bridge suppresses an unchanged selection only when no selection is pending. Returning to the displayed provider/model/effort while an earlier selection is pending submits a new operation; the latest operation owns the resulting display.

When the Host reports that no adapter serves the session's route (`session.models.routable`), this plugin raises a composer block through `ctx.conversation.blocks` and the input goes inert with this plugin's own copy; recovering clears it without a reload. It follows `routable` and nothing else: a `null` — before the first load, or after one failed — never blocks, or a slow Host would lock a working composer, and catalog membership never blocks either, because a route serving a model it stopped advertising is missing from the groups yet perfectly usable. The trigger's own `Select model` fallback still covers that case, which is display, not a gate.

Directories are per-session, resolved lazily through `ctx.modelDirectories.directoryFor(sessionId)`, and disposed with the session scope. Addressed subagent sessions expose neither entry, and their directory rejects loads, selections, and reconnect refreshes, because ordinary Agent-bound model RPCs would activate persisted child history outside the direct-parent continuation path.

Every resident directory refetches directly on forwarded `llm/adapters-updated` and `settings/document-updated` owner events. Provider topology, provider catalogs, and the default selection therefore converge without the Host or client runtime deriving a separate model-change alias.

The `/client` exports are the plugin body (`apply`/`inject`), `ModelDirectoryResolver`, `ModelDirectory` with its state fields, and the seat's injected face type.

Each model row exposes its existing trailing selection indicator through `data-model-indicator`. Theme decoration can use this seat without inserting another item into the row's flex layout; the native check remains the selected-model indicator.

Model logos use the model's ID before its display name, independently of the routing gateway. Provider rows use the most frequent recognized family in their live catalog; ties remain neutral. A provider-only fallback can use a known bundled model-provider mark. Unknown gateway identities use the native API symbol and retain their catalog label.

The model menu opens above its trigger when there is room, uses the roomier side otherwise, and shifts horizontally to keep 12px clearance. In short windows, the entire menu scrolls so model choices and reasoning controls remain reachable. An open menu refits on scrolling, resizing, and size changes. Closing removes its observers and listeners.

At toolbar widths of 260px or less, the trigger uses a centered model mark in a 28px button. Its accessible name and tooltip retain the complete model and effort labels.

## Model Experience

Indirectly, through the `session.selectModel` RPC available to ordinary sessions, both entries submit the complete `ModelSelection` that the Host snapshots at the next prompt-assembly boundary, so the following request uses the selected provider, model, and effort while a running step keeps its assembled selection; the selection becomes durable only when the existing request header records a request that consumes it, and menu interaction adds no prompt content.

#### KV Cache effect

Switching the route can reduce or invalidate provider-side cache reuse for subsequent requests; the prompt prefix itself is untouched.

## Known Limitations and Deferred Work

- **No create-time or addressed-subagent selection** — both entries require an existing ordinary session's Agent; there is no draft-phase model choice to fold into session creation, and subagent continuation deliberately exposes no independent model-selection contract.
- **Directory names are presentation-only** — selection and persistence use provider/model/effort ids; a provider whose catalog or exact-model metadata lookup fails lists as an unselectable failure row until reload.
- **No arbitrary effort input** — the composer offers only the exact model's adapter-advertised levels; an adapter without reasoning metadata leaves the Effort row absent.
