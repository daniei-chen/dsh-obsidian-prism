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

These switches control tool identities. Explicitly allowing a command,
delegation or third-party tool grants its native behavior; a file-tool checkbox
is not an operating-system sandbox. Native PTC transport stays host-owned and
its nested calls cross the same guard. Upstream plugin-wide discovery, MCP
server configuration/instruction isolation, delegation policy, image generation
and the separate Spark sandbox switch remain incomplete. The
[coverage ledger](upstream-coverage.json) therefore keeps `sidebarStudio`
partial and `completeParity: false`.

[Verification](verification.md) records real native declarations, denied and
executed tool bodies, rules admission, restart persistence, Code isolation and
desktop/390px layout. The deterministic MCP-named tool fixture verifies native
namespace dispatch; it is not an external MCP server connection.
