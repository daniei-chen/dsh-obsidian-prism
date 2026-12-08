# Native Chat policies

English · [简体中文](chat-policies.zh.md)

Sidebar Studio has independent **Pure** and **Spark** policy editors. Save a
policy, then create a new Chat in the corresponding project. The plugin saves
instructions and tool flags before native session creation. Editing a mode or
removing a project does not change existing snapshots, including after a Host
restart. Code and older sessions without tool snapshots keep their native tools.

| Control | Native mapping |
| --- | --- |
| Web tools | `web_search`, `web_fetch`; on by default in both modes. |
| File tools | Spark only: `read`, `write`, `edit`, `apply_patch`, `str_replace_editor`, `read_image`; on by default. A name is offered only if the native registry supplies it. |
| Current-session schedules | Spark only: `schedule_create`, `schedule_list`, `schedule_view`, `schedule_edit`; on by default. Creation and updates require `target: this_session`; deletion needs no target. This prevents a scheduled new Session from losing the snapshot. |
| Keep workspace rules | Retain newly admitted native `agent-instructions` context, including AGENTS files; on by default. Turning it off leaves existing history, custom instructions, native runtime facts, approval and sandbox context intact. |
| Zero tools | Pure only; overrides the web and exact-name allowlists, including execution through the native PTC transport. |
| Additional / MCP tools | Explicit, case-sensitive native tool names; none selected by default. Each list allows up to 64 names. Wildcards and prefix grants are rejected. Offline selections remain visible and can be removed. |
| MCP instruction and resource servers | Exact native server names, one per line, up to 64 names of 1–32 letters, digits, underscores or hyphens. Empty by default. Only selected servers contribute attributed instructions and accept resource requests. Tool names remain individually selected; a server grant never grants a tool prefix. Names containing `__` remain independent. |

Chat always disables the standard native subagent, subagent-control, team-task,
skill, workflow and plugin-manager tools, even when an imported allowlist names
them. Pure also excludes native shell, job-control and working-directory tools;
Spark may select those by exact name. Native skill catalogs and explicit
`/skill-name` instruction injections are omitted before new-step admission.
The user's prompt and existing history are preserved. Standard delegation and
customization guidance is omitted; sandbox and approval facts remain.
These corrected invariants apply to all tool-snapshotted Chats: previously saved
standard delegation/customization names, and Pure command names, are discarded.
Older tool snapshots without a server list receive an empty server grant;
existing exact MCP tool grants remain. Sessions without any tool snapshot stay native.

The execution guard refuses explicit sandbox escalation arguments in Chat,
including `run_code` escalation. File operations continue under the native
project's read-only or workspace-write policy. Ordinary native tool approval
remains authoritative for allowed operations.

The authenticated, same-origin loopback catalog leases the native default
preset without creating a Session. It returns tool names and categories, never
MCP credentials or server configuration. A missing catalog blocks Chat creation
with an error. Refresh reads current registrations without rewriting snapshots.

The Host applies native `tools.restrict` masks to inherited declarations and a
native execution guard to every snapshotted Chat. The latter also rejects
hallucinated calls and tools registered directly in an agent scope. Harness
deliberately exempts those direct registrations from declaration masks, so they
can still appear in the model's tool list while their execution is denied.
Native approvals and permissions continue to apply to allowed calls.

The MCP presentation filter uses native `mcp:<server>` attribution; it never
guesses server ownership from a tool name. The resource directory contains only
selected server names, and each resource request is guarded against its exact
`server` argument before dispatch. Server transport configuration and credentials
stay with the native manager, and existing snapshots never acquire a new grant
when a mode is edited.

These switches control registered tool identities. Explicitly selected Spark
commands or third-party tools retain their native behavior. They do not disable
arbitrary plugin hooks or constitute an operating-system sandbox. Native PTC
transport stays host-owned; its actual nested calls cross the same guard.
Plugin-wide lifecycle/discovery isolation, custom delegation aliases, built-in
image generation and the separate Spark sandbox switch remain incomplete. The
[coverage ledger](upstream-coverage.json) therefore keeps `sidebarStudio`
partial and `completeParity: false`. The verified native registry supplies no
built-in image generator. There is no reviewed per-session API to unload global
plugins/hooks or independently toggle sandbox enforcement without changing the
native permission policy. Complete-prompt presets retain native precedence.

[Verification](verification.md) records real native declarations and tool
continuations, three local Streamable HTTP MCP servers, guarded resource requests,
file reads/writes, rules/skill admission, restart persistence, the native Node
PTC runtime, Code isolation and desktop/390px layout. These deterministic local
services exercise native integration without calling an external provider.
