/** Optional three-level project navigation and independent Chat organization over native sessions. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { normalizePrismOrganization, removePrismGroup, snapshotChatInstructions, PRISM_CHAT_INSTRUCTION_LIMIT, type PrismChatMode, type PrismOrganization } from './theme/shared/organization.ts'
import { translatePrism, type PrismI18nKey } from './theme/shared/i18n.ts'
import type { NativePrismSettings } from './settings.ts'
import './native-organization.css'

/** Each queued mutation starts from the latest authoritative config form. */
export function createNativeOrganizationStore(settings: NativePrismSettings) {
  let state = normalizePrismOrganization(settings.getSettings().organizationJson)
  let serialized = settings.getSettings().organizationJson
  let lane = Promise.resolve()
  let disposed = false
  const listeners = new Set<() => void>()
  const off = settings.form.subscribe(() => {
    const next = settings.getSettings().organizationJson
    if (next === serialized) return
    serialized = next; state = normalizePrismOrganization(next)
    for (const listener of listeners) listener()
  })
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } },
    mutate(change: (state: PrismOrganization) => PrismOrganization | void) {
      const operation = lane.then(async () => {
        if (disposed) return
        const fresh = normalizePrismOrganization(settings.getSettings().organizationJson)
        const result = change(fresh) ?? fresh
        const json = JSON.stringify(normalizePrismOrganization(result))
        if (json.length > 262144) throw new Error('Chat organization storage is full. Export a backup before adding more sessions.')
        await settings.setField('organizationJson', json)
      })
      lane = operation.catch(() => {})
      return operation
    },
    dispose() { disposed = true; off(); listeners.clear() },
  }
}

export function NativeOrganization(props) {
  const { children, actions, organization } = props
  const enabled = props.useStore(state => state.settings.enabled)
  const partitions = props.useStore(state => state.settings.projectPartitions === 'on')
  const studio = props.useStore(state => state.settings.sidebarStudio === 'on')
  const locale = props.useStore(state => state.localeCode)
  const t = (key: PrismI18nKey) => translatePrism(locale, key)
  const state = useSyncExternalStore(organization.subscribe, organization.getSnapshot)
  const workspaces = useSyncExternalStore(actions.workspaces.subscribe, actions.workspaces.getSnapshot)
  const sessions = useSyncExternalStore(actions.sessions.subscribe, actions.sessions.getSnapshot)
  const current = useSyncExternalStore(actions.current.subscribe, actions.current.getSnapshot)?.key
  const [mount, setMount] = useState<HTMLElement | null>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [editor, setEditor] = useState<{ kind: 'partition' | 'folder' | 'chatProject'; id?: string } | null>(null)
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [permission, setPermission] = useState<'read-only' | 'workspace-write'>('read-only')
  const [kind, setKind] = useState<PrismChatMode>('pure')
  const [policyMode, setPolicyMode] = useState<PrismChatMode | null>(null)
  const [instructions, setInstructions] = useState('')
  const [instructionsEnabled, setInstructionsEnabled] = useState(false)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const chat = studio && state.mode === 'chat'
  const active = enabled && (partitions || chat)
  const perform = async (operation: () => Promise<unknown>) => {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setError('')
    try { await operation() } catch (error) { if (live.current) setError(error instanceof Error ? error.message : String(error)) }
    finally { busyRef.current = false; if (live.current) setBusy(false) }
  }
  const mutate = change => { void perform(() => organization.mutate(change)) }
  useEffect(() => {
    if (!active) return
    const doc = document
    const node = doc.createElement('div'); node.setAttribute('data-prism-organization-mount', '')
    let owner: HTMLElement | null = null
    const attach = () => {
      const next = doc.querySelector<HTMLElement>('[data-sidebar-list-area]')
      if (next === owner && node.isConnected) return
      owner?.removeAttribute('data-prism-organization-owner')
      owner = next
      if (owner) { owner.append(node); owner.setAttribute('data-prism-organization-owner', ''); setMount(node) }
    }
    const observer = new MutationObserver(attach)
    observer.observe(doc.body, { childList: true, subtree: true }); attach()
    return () => { observer.disconnect(); owner?.removeAttribute('data-prism-organization-owner'); node.remove(); setMount(null) }
  }, [active])
  const chooseEditor = (kind, item?) => {
    setEditor({ kind, id: item?.id }); setName(item?.name ?? ''); setDestination(item?.workspace ?? workspaces.items[0]?.workspaceId ?? '')
    setPermission(item?.permission ?? 'read-only')
    setKind(item?.kind ?? 'pure')
  }
  const save = () => { void perform(async () => {
    const clean = name.trim()
    if (!clean) return
    const draft = editor!
    await organization.mutate(next => {
      const key = draft.kind === 'partition' ? 'partitions' : draft.kind === 'folder' ? 'folders' : 'chatProjects'
      const existing = next[key].find(item => item.id === draft.id)
      if (draft.id && !existing) throw new Error(t('organizationStale'))
      if (!existing && next[key].length >= (key === 'partitions' ? 100 : 64)) throw new Error(t('organizationLimit'))
      if (draft.kind === 'chatProject' && !workspaces.items.some(item => item.workspaceId === destination)) throw new Error(t('organizationWorkspaceMissing'))
      if (existing) Object.assign(existing, { name: clean, ...(draft.kind === 'chatProject' ? { workspace: destination, permission, kind } : {}) })
      else if (draft.kind === 'chatProject') next.chatProjects.push({ id: crypto.randomUUID(), name: clean, folder: '', workspace: destination, permission, kind })
      else next[draft.kind === 'partition' ? 'partitions' : 'folders'].push({ id: crypto.randomUUID(), name: clean, collapsed: false })
    })
    if (live.current) setEditor(null)
  }) }
  const createChat = async projectId => {
    let project: PrismOrganization['chatProjects'][number] | undefined
    // Persist the frozen policy before native creation can admit the first model request.
    const id = `session-${crypto.randomUUID()}`
    await organization.mutate(next => {
      project = next.chatProjects.find(item => item.id === projectId)
      if (!project) throw new Error(t('organizationStale'))
      if (!workspaces.items.some(item => item.workspaceId === project!.workspace)) throw new Error(t('organizationWorkspaceMissing'))
      if (Object.keys(next.sessionInstructions).length >= 2000) throw new Error(t('organizationLimit'))
      next.sessionInstructions[id] = snapshotChatInstructions(next, project.kind)
      next.chatSessions[id] = project.id; next.selectedChatProject = project.id
    })
    // Always create a fresh Session. Never mutate the permissions of an existing Code conversation.
    if (!project) return
    await actions.create(project.workspace, project.permission, id)
    if (live.current) actions.open(id)
  }
  const allSessions = sessions.ids.map(id => ({ ...sessions.byId[id], id })).filter(row => !row.blank && !row.parentId && !workspaces.archivedSessionIds.includes(row.id))
  const renderSession = row => <button key={row.id} type="button" className="prism-org-session" data-prism-org-session={row.id}
    aria-current={current === row.id ? 'page' : undefined} title={row.title} onClick={() => actions.open(row.id)}
    onContextMenu={event => { event.preventDefault(); actions.menu({ kind: 'session', value: { sessionId: row.id, displayTitle: row.title ?? '' } }, event) }}>
    <span>{row.title || t('organizationUntitled')}</span>{row.running && <span className="prism-org-running" aria-label={t('organizationRunning')} />}
  </button>
  const renderProject = (project, isChat) => {
    const id = isChat ? project.id : project.workspaceId
    const rows = allSessions.filter(row => isChat ? state.chatSessions[row.id] === id : (!studio || !state.chatSessions[row.id]) && project.sessionIds.includes(row.id))
      .filter(row => !query || (row.title ?? '').toLowerCase().includes(query.toLowerCase()))
    return <section key={id} className="prism-org-project" data-prism-org-project={id}>
      <div className="prism-org-project-head">
        <button type="button" aria-expanded={state.expandedProjects[id] !== false} onClick={() => mutate(next => { next.expandedProjects[id] = !(next.expandedProjects[id] !== false) })}>
          <span>{isChat ? project.name : project.title || project.path.split(/[\\/]/).pop()}</span>
        </button>
        <button type="button" title={t('organizationNewChat')} aria-label={`${t('organizationNewChat')} · ${isChat ? project.name : project.title}`}
          onClick={() => { if (isChat) void perform(() => createChat(id)); else actions.start(id) }}>+</button>
      </div>
      <div className="prism-org-assignment">
        <select aria-label={`${t('organizationAssign')} · ${isChat ? project.name : project.title}`} disabled={busy} value={isChat ? project.folder : state.projectToPartition[id] ?? ''}
          onChange={event => { const value = event.target.value; mutate(next => { if (isChat) { const item = next.chatProjects.find(item => item.id === id); if (item) item.folder = value }
            else if (value) next.projectToPartition[id] = value; else delete next.projectToPartition[id] }) }}>
          <option value="">{t('organizationUngrouped')}</option>{(isChat ? state.folders : state.partitions).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
        </select>
        {isChat ? <button type="button" onClick={() => chooseEditor('chatProject', project)} aria-label={`${t('organizationEdit')} · ${project.name}`}>···</button>
          : <button type="button" aria-label={`${t('organizationEdit')} · ${project.title}`} onClick={event => actions.menu({ kind: 'workspace', value: { workspaceId: id, path: project.path, displayTitle: project.title } }, event)}>···</button>}
      </div>
      {state.expandedProjects[id] !== false && rows.map(renderSession)}
    </section>
  }
  const renderGroup = group => {
    const projects = chat ? state.chatProjects.filter(item => item.folder === (group?.id ?? ''))
      : workspaces.items.filter(item => (state.projectToPartition[item.workspaceId] ?? '') === (group?.id ?? ''))
    return <section key={group?.id ?? 'ungrouped'} className="prism-org-group">
      {group && <div className="prism-org-group-head"><button type="button" aria-expanded={!group.collapsed} onClick={() => mutate(next => {
        const item = next[chat ? 'folders' : 'partitions'].find(item => item.id === group.id); if (item) item.collapsed = !item.collapsed
      })}>{group.name}</button><button type="button" aria-label={`${t('organizationEdit')} · ${group.name}`} onClick={() => chooseEditor(chat ? 'folder' : 'partition', group)}>···</button></div>}
      {(!group || !group.collapsed) && projects.map(project => renderProject(project, chat))}
    </section>
  }
  return <>
    <div style={{ display: 'contents' }} onClickCapture={event => {
      if (!enabled || !chat || !(event.target as Element).closest('[data-sidebar-new-session]')) return
      event.preventDefault(); event.stopPropagation()
      if (state.selectedChatProject) void perform(() => createChat(state.selectedChatProject))
      else if (state.chatProjects[0]) void perform(() => createChat(state.chatProjects[0].id))
      else chooseEditor('chatProject')
    }}>{children}</div>
    {enabled && studio && <div className="prism-org-modes" role="group" aria-label={t('organizationMode')}>
      {(['code', 'chat'] as const).map(mode => <button key={mode} type="button" aria-pressed={(chat ? 'chat' : 'code') === mode}
        data-prism-org-mode={mode} onClick={() => mutate(next => { next.mode = mode })}>{mode === 'chat' ? 'Chat' : 'Code'}</button>)}
    </div>}
    {active && mount && createPortal(<div className="prism-organization" aria-busy={busy}>
      <label className="prism-org-search"><input aria-label={t('organizationSearch')} placeholder={t('organizationSearch')} value={query} onChange={event => setQuery(event.target.value)} /></label>
      <div className="prism-org-tools"><span>{chat ? t('organizationChatSpace') : t('organizationPartitions')}</span>
        <button type="button" onClick={() => chooseEditor(chat ? 'folder' : 'partition')}>{t('organizationAddGroup')}</button>
        {chat && <button type="button" onClick={() => chooseEditor('chatProject')}>{t('organizationAddProject')}</button>}
      </div>
      {chat && <div className="prism-org-policies" role="group" aria-label={t('organizationInstructions')}>
        {(['pure', 'spark'] as const).map(mode => <button key={mode} type="button" data-prism-chat-policy={mode} onClick={() => {
          setPolicyMode(mode); setInstructions(state.chatPolicy[mode].instructions); setInstructionsEnabled(state.chatPolicy[mode].instructionsEnabled)
        }}>{mode === 'pure' ? 'Pure' : 'Spark'} · {t('organizationInstructions')}</button>)}
      </div>}
      {policyMode && <form className="prism-org-editor" data-prism-instruction-editor={policyMode} onSubmit={event => {
        event.preventDefault(); void perform(async () => {
          await organization.mutate(next => { next.chatPolicy[policyMode] = { instructions, instructionsEnabled } })
          if (live.current) setPolicyMode(null)
        })
      }}>
        <strong>{policyMode === 'pure' ? 'Pure' : 'Spark'} · {t('organizationInstructions')}</strong>
        <label><input type="checkbox" checked={instructionsEnabled} onChange={event => setInstructionsEnabled(event.target.checked)} />{t('organizationInstructionsEnabled')}</label>
        <textarea aria-label={t('organizationInstructions')} maxLength={PRISM_CHAT_INSTRUCTION_LIMIT} rows={6} value={instructions} onChange={event => setInstructions(event.target.value)} />
        <span>{instructions.length} / {PRISM_CHAT_INSTRUCTION_LIMIT}</span><p>{t('organizationInstructionsHint')}</p>
        <div><button type="submit" disabled={busy}>{t('organizationSave')}</button><button type="button" onClick={() => setPolicyMode(null)}>{t('organizationCancel')}</button></div>
      </form>}
      {error && <p role="alert">{error}</p>}
      {(chat ? state.folders : state.partitions).map(renderGroup)}{renderGroup(null)}
      {!chat && allSessions.filter(row => (!studio || !state.chatSessions[row.id]) && !workspaces.items.some(project => project.sessionIds.includes(row.id))).map(renderSession)}
      {chat && state.chatProjects.length === 0 && <p>{t('organizationChatEmpty')}</p>}
      {editor && <form className="prism-org-editor" aria-label={t('organizationEdit')} onSubmit={event => { event.preventDefault(); save() }}>
        <input autoFocus maxLength={60} aria-label={t('organizationName')} value={name} onChange={event => setName(event.target.value)} />
        {editor.kind === 'chatProject' && <>
          <select aria-label={t('organizationChatKind')} value={kind} onChange={event => setKind(event.target.value as PrismChatMode)}>
            <option value="pure">Pure</option><option value="spark">Spark</option>
          </select>
          <select aria-label={t('organizationWorkspace')} value={destination} onChange={event => setDestination(event.target.value)}>
            <option value="">{t('organizationWorkspace')}</option>{workspaces.items.map(item => <option key={item.workspaceId} value={item.workspaceId}>{item.title || item.path}</option>)}
          </select>
          <select aria-label={t('organizationPermission')} value={permission} onChange={event => setPermission(event.target.value as typeof permission)}>
            <option value="read-only">{t('organizationReadOnly')}</option><option value="workspace-write">{t('organizationProjectWrite')}</option>
          </select><p>{t('organizationPermissionHint')}</p>
        </>}
        <div><button type="submit" disabled={busy || !name.trim()}>{t('organizationSave')}</button><button type="button" onClick={() => setEditor(null)}>{t('organizationCancel')}</button>
          {editor.id && <button type="button" disabled={busy} onClick={() => { void perform(async () => { await organization.mutate(next => removePrismGroup(next, editor.kind, editor.id!)); if (live.current) setEditor(null) }) }}>{t('organizationRemove')}</button>}
        </div>
      </form>}
    </div>, mount)}
  </>
}
