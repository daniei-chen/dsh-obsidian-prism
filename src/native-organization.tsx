/** Optional three-level project navigation and independent Chat organization over native sessions. */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { activePartitionParents, comparePartitionRows, comparePrismChatRows, createPrismChatSelection, defaultPrismChatPolicy, editPrismChatSelection, editPrismPartition, groupPrismChatRows, PARTITION_SESSION_LIMIT, partitionMembership, partitionPage, partitionRelativeTime, type PartitionChange, planPrismChatMoves, prismChatMoveActivityLookup, normalizePrismOrganization, removePrismGroup, snapshotChatInstructions, PRISM_CHAT_INSTRUCTION_LIMIT, type PrismChatMode, type PrismChatPolicy, type PrismChatSelection, type PrismChatTimeGroup, type PrismOrganization } from './theme/shared/organization.ts'
import { MCP_SERVER_NAME, type PrismChatToolCatalog } from './theme/shared/chat-tools.ts'
import { callPrismApi } from './theme/client/runtime/prism-api.ts'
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
        const before = JSON.stringify(fresh)
        const result = change(fresh) ?? fresh
        const json = JSON.stringify(normalizePrismOrganization(result))
        if (json.length > 262144) throw new Error('Chat organization storage is full. Export a backup before adding more sessions.')
        if (json === before) return
        await settings.setField('organizationJson', json)
      })
      lane = operation.catch(() => {})
      return operation
    },
    dispose() { disposed = true; off(); listeners.clear() },
  }
}

// Stored partition IDs are sanitized to 80 characters. This sentinel cannot collide.
const CREATE_PARTITION_OPTION = 'new:'.padEnd(81, '-')
const emptyStatus = () => undefined
const noStatusSubscription = () => () => {}
type OrganizationRow = { id: string; title?: string; updatedAt: number; pinned: boolean; unread: boolean; running: boolean }

/** Upstream sidebar-studio time-group and archived labels for all nine Prism locales. */
const CHAT_SECTION_LABELS: Readonly<Record<string, Readonly<Record<PrismChatTimeGroup | 'archived', string>>>> = {
  'zh-CN': { pinned: '置顶', today: '今天', yesterday: '昨天', week: '7 天内', earlier: '更早', archived: '已归档' },
  'zh-TW': { pinned: '已釘選', today: '今天', yesterday: '昨天', week: '7 天內', earlier: '更早', archived: '已封存' },
  en: { pinned: 'Pinned', today: 'Today', yesterday: 'Yesterday', week: 'Past 7 days', earlier: 'Earlier', archived: 'Archived' },
  ja: { pinned: 'ピン留め', today: '今日', yesterday: '昨日', week: '過去 7 日間', earlier: 'それ以前', archived: 'アーカイブ済み' },
  ko: { pinned: '고정됨', today: '오늘', yesterday: '어제', week: '최근 7일', earlier: '이전', archived: '보관됨' },
  es: { pinned: 'Fijados', today: 'Hoy', yesterday: 'Ayer', week: 'Últimos 7 días', earlier: 'Anteriores', archived: 'Archivados' },
  fr: { pinned: 'Épinglés', today: 'Aujourd’hui', yesterday: 'Hier', week: '7 derniers jours', earlier: 'Plus ancien', archived: 'Archivés' },
  de: { pinned: 'Angeheftet', today: 'Heute', yesterday: 'Gestern', week: 'Letzte 7 Tage', earlier: 'Älter', archived: 'Archiviert' },
  tr: { pinned: 'Sabitlenenler', today: 'Bugün', yesterday: 'Dün', week: 'Son 7 gün', earlier: 'Daha eski', archived: 'Arşivlenenler' },
}

/** Upstream cross-project move barrier messages for all nine Prism locales. */
const CHAT_MOVE_ERRORS: Readonly<Record<string, Readonly<Record<'running' | 'unverified', string>>>> = {
  'zh-CN': {
    running: '运行中的对话不能跨项目移动，请等待完成或保留在当前项目。',
    unverified: '无法核验原生对话的运行状态，请稍后重试。',
  },
  'zh-TW': {
    running: '執行中的對話不能跨專案移動，請等待完成或保留在目前專案。',
    unverified: '無法核驗原生對話的執行狀態，請稍後重試。',
  },
  en: {
    running: 'Cannot move a running conversation across projects. Wait for it to finish or keep it in its current project.',
    unverified: 'Could not verify the native conversation activity. Try again after the session list refreshes.',
  },
  ja: {
    running: '実行中の会話はプロジェクトをまたいで移動できません。完了を待つか、現在のプロジェクトに保持してください。',
    unverified: 'ネイティブ会話の実行状態を確認できませんでした。セッション一覧の更新後にもう一度お試しください。',
  },
  ko: {
    running: '실행 중인 대화는 프로젝트 간에 이동할 수 없습니다. 완료될 때까지 기다리거나 현재 프로젝트에 유지하세요.',
    unverified: '네이티브 대화의 실행 상태를 확인할 수 없습니다. 세션 목록이 갱신된 후 다시 시도하세요.',
  },
  es: {
    running: 'No se puede mover una conversación en ejecución entre proyectos. Espera a que termine o mantenla en su proyecto actual.',
    unverified: 'No se pudo verificar la actividad de la conversación nativa. Inténtalo de nuevo cuando se actualice la lista de sesiones.',
  },
  fr: {
    running: 'Impossible de déplacer une conversation en cours entre projets. Attendez qu’elle se termine ou conservez-la dans son projet actuel.',
    unverified: 'Impossible de vérifier l’activité de la conversation native. Réessayez après l’actualisation de la liste des sessions.',
  },
  de: {
    running: 'Eine laufende Unterhaltung kann nicht zwischen Projekten verschoben werden. Warte, bis sie abgeschlossen ist, oder behalte das aktuelle Projekt.',
    unverified: 'Die Aktivität der nativen Unterhaltung konnte nicht überprüft werden. Versuche es nach dem Aktualisieren der Sitzungsliste erneut.',
  },
  tr: {
    running: 'Çalışan bir sohbet projeler arasında taşınamaz. Bitmesini bekleyin veya mevcut projesinde tutun.',
    unverified: 'Yerel sohbet etkinliği doğrulanamadı. Oturum listesi yenilendikten sonra tekrar deneyin.',
  },
}

export function NativeOrganization(props) {
  const { children, actions, organization } = props
  const enabled = props.useStore(state => state.settings.enabled)
  const partitions = props.useStore(state => state.settings.projectPartitions === 'on')
  const studio = props.useStore(state => state.settings.sidebarStudio === 'on')
  const locale = props.useStore(state => state.localeCode)
  const t = (key: PrismI18nKey) => translatePrism(locale, key)
  const chatCopy = CHAT_SECTION_LABELS[locale] ?? CHAT_SECTION_LABELS.en!
  const state = useSyncExternalStore(organization.subscribe, organization.getSnapshot)
  const workspaces = useSyncExternalStore(actions.workspaces.subscribe, actions.workspaces.getSnapshot)
  const sessions = useSyncExternalStore(actions.sessions.subscribe, actions.sessions.getSnapshot)
  const current = useSyncExternalStore(actions.current.subscribe, actions.current.getSnapshot)?.key
  const [mount, setMount] = useState<HTMLElement | null>(null)
  const [query, setQuery] = useState('')
  const [selection, setSelection] = useState<PrismChatSelection>(createPrismChatSelection)
  const [batchProjectId, setBatchProjectId] = useState('')
  const [archivedOpen, setArchivedOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [editor, setEditor] = useState<{ kind: 'partition' | 'folder' | 'chatProject'; id?: string; workspace?: string } | null>(null)
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(() => new Set())
  const [name, setName] = useState('')
  const [destination, setDestination] = useState('')
  const [kind, setKind] = useState<PrismChatMode>('pure')
  const [policyMode, setPolicyMode] = useState<PrismChatMode | null>(null)
  const [policyDraft, setPolicyDraft] = useState<PrismChatPolicy | null>(null)
  const [mcpServersDraft, setMcpServersDraft] = useState('')
  const [catalog, setCatalog] = useState<PrismChatToolCatalog | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [catalogRevision, setCatalogRevision] = useState(0)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const chat = studio && state.mode === 'chat'
  const active = enabled && (partitions || chat)
  const search = query.trim().toLowerCase()
  const statusSource = active ? actions.sessionStatus : undefined
  const statuses = useSyncExternalStore(statusSource?.subscribe ?? noStatusSubscription, statusSource?.getSnapshot ?? emptyStatus)
  const editorInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editor || !editorInput.current) return
    editorInput.current.focus()
    if (editor.id) editorInput.current.select()
  }, [editor])
  useEffect(() => { if (error) editorInput.current?.focus() }, [error])
  const [clock, setClock] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setInterval> | undefined
    const wake = () => {
      clearInterval(timer)
      if (document.hidden) return
      setClock(Date.now())
      timer = setInterval(() => setClock(Date.now()), 60000)
    }
    wake()
    document.addEventListener('visibilitychange', wake)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', wake) }
  }, [active, chat])
  // Searching reveals matching branches temporarily. Do not persist these folds.
  const [foldedMatches, setFoldedMatches] = useState<ReadonlySet<string>>(() => new Set())
  const toggleResult = (key: string) => setFoldedMatches(previous => {
    const next = new Set(previous)
    if (next.has(key)) next.delete(key); else next.add(key)
    return next
  })
  useEffect(() => {
    setEditor(null); setError(''); setQuery(''); setFoldedMatches(new Set()); setRevealed(new Set())
    setSelection(current => editPrismChatSelection(current, { kind: 'exit' }))
    setBatchProjectId('')
    setArchivedOpen(false)
  }, [active, chat])
  useEffect(() => {
    if (!policyMode || !enabled || !chat) { setPolicyMode(null); return }
    const request = new AbortController()
    setCatalog(null); setCatalogError('')
    void callPrismApi<PrismChatToolCatalog>('/prism-api/chat-tools', { signal: request.signal }).then(value => {
      if (!request.signal.aborted) setCatalog(value)
    }, error => { if (!request.signal.aborted) setCatalogError(error instanceof Error ? error.message : String(error)) })
    return () => { request.abort() }
  }, [policyMode, enabled, chat, catalogRevision])
  const perform = async (operation: () => Promise<unknown>) => {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true); setError('')
    try { await operation() } catch (error) { if (live.current) setError(error instanceof Error ? error.message : String(error)) }
    finally { busyRef.current = false; if (live.current) setBusy(false) }
  }
  const mutate = change => { void perform(() => organization.mutate(change)) }
  const moveActivity = () => prismChatMoveActivityLookup(
    actions.sessions.getSnapshot()?.byId ?? {},
    active ? actions.sessionStatus?.getSnapshot?.() : undefined,
  )
  const moveError = (fault: { reason: string }) => {
    if (fault.reason === 'running' || fault.reason === 'unverified') {
      return (CHAT_MOVE_ERRORS[locale] ?? CHAT_MOVE_ERRORS.en!)[fault.reason]
    }
    return t('organizationStale')
  }
  const moveChatSession = (sessionId: string, projectId: string) => {
    mutate(next => {
      const plan = planPrismChatMoves(next, [sessionId], projectId, moveActivity())
      if (!plan.ok) throw new Error(moveError(plan.fault!))
      return plan.state
    })
  }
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
  const applyPartition = (next: PrismOrganization, change: PartitionChange) => {
    const fault = editPrismPartition(next, change, actions.workspaces.getSnapshot().items)
    if (fault) throw new Error(t(fault))
  }
  const chooseEditor = (kind, item?, workspace?: string) => {
    setError('')
    setEditor({ kind, id: item?.id, workspace }); setName(item?.name ?? ''); setDestination(item?.workspace ?? workspaces.items[0]?.workspaceId ?? '')
    setKind(item?.kind ?? 'pure')
  }
  const save = () => { void perform(async () => {
    const clean = name.trim()
    if (!clean) return
    const draft = editor!
    await organization.mutate(next => {
      if (draft.kind === 'partition') {
        applyPartition(next, { kind: 'save', name: clean, ...(draft.id ? { id: draft.id } : {}), ...(draft.workspace ? { workspace: draft.workspace } : {}) })
        return
      }
      const key = draft.kind === 'folder' ? 'folders' : 'chatProjects'
      const existing = next[key].find(item => item.id === draft.id)
      if (draft.id && !existing) throw new Error(t('organizationStale'))
      if (!existing && next[key].length >= 64) throw new Error(t('organizationLimit'))
      if (draft.kind === 'chatProject' && !workspaces.items.some(item => item.workspaceId === destination)) throw new Error(t('organizationWorkspaceMissing'))
      const permission = kind === 'pure' ? 'read-only' as const : 'workspace-write' as const
      if (existing) Object.assign(existing, { name: clean, ...(draft.kind === 'chatProject' ? { workspace: destination, permission, kind } : {}) })
      else if (draft.kind === 'chatProject') next.chatProjects.push({ id: crypto.randomUUID(), name: clean, folder: '', workspace: destination, permission, kind })
      else next.folders.push({ id: crypto.randomUUID(), name: clean, collapsed: false })
    })
    if (live.current) setEditor(null)
  }) }
  const createChat = async projectId => {
    const capability = await callPrismApi<PrismChatToolCatalog>('/prism-api/chat-tools')
    if (!capability.available) throw new Error(t('organizationToolsUnavailable'))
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
    await actions.create(project.workspace, id)
    await admitChat(id)
  }
  const admitChat = async id => {
    await organization.mutate(next => {
      const permissions = next.sessionInstructions[id]?.permissions
      if (!permissions) throw new Error(t('organizationStale'))
      permissions.initialized = true
    })
    if (live.current) actions.open(id)
  }
  const pendingChats = Object.entries(state.sessionInstructions).filter(([, snapshot]) => snapshot.permissions && !snapshot.permissions.initialized)
  // An admitted Chat is useful before its first prompt; native blank Code drafts stay hidden.
  const membership = useMemo(() => partitionMembership(active && !chat ? workspaces.items : []), [active, chat, workspaces.items])
  const { buckets, loose, archivedRows } = useMemo(() => {
    const pins = new Set(workspaces.pinnedSessionIds ?? [])
    const archived = new Set(workspaces.archivedSessionIds)
    const childActivity = active ? activePartitionParents(sessions.byId, statuses) : new Set<string>()
    const buckets = new Map<string, OrganizationRow[]>()
    const loose: OrganizationRow[] = []
    const archivedRows: OrganizationRow[] = []
    const untitled = translatePrism(locale, 'organizationUntitled')
    for (const id of active ? sessions.ids : []) {
      const row = sessions.byId[id]
      const assigned = state.chatSessions[id]
      if (!row || row.parentId || row.blank && !assigned || state.sessionInstructions[id]?.permissions?.initialized === false) continue
      if (archived.has(id)) {
        // Archived rows stay visible in Chat only, remain read-only, and never join active eligibility.
        if (!chat || (!assigned && !state.sessionInstructions[id])) continue
        if (search && !(row.title || untitled).toLowerCase().includes(search)) continue
        const status = statuses?.get(id)
        archivedRows.push({ id, title: row.title, updatedAt: row.updatedAt, pinned: false, unread: status?.completionUnread === true,
          running: (status?.running ?? row.running) || childActivity.has(id) })
        continue
      }
      if (chat ? !assigned && !state.sessionInstructions[id] : studio && assigned) continue
      if (search && !(row.title || untitled).toLowerCase().includes(search)) continue
      const status = statuses?.get(id)
      const item = { id, title: row.title, updatedAt: row.updatedAt, pinned: pins.has(id), unread: status?.completionUnread === true,
        running: (status?.running ?? row.running) || childActivity.has(id) }
      const destinations = chat ? (assigned ? [assigned] : undefined) : membership.get(id)
      if (!destinations) loose.push(item)
      else for (const dest of destinations) {
        const bucket = buckets.get(dest)
        if (bucket) bucket.push(item)
        else buckets.set(dest, [item])
      }
    }
    if (chat) {
      for (const rows of buckets.values()) rows.sort(comparePrismChatRows)
      loose.sort(comparePrismChatRows)
      archivedRows.sort(comparePrismChatRows)
    } else for (const [id, rows] of buckets) if (state.projectToPartition[id]) rows.sort(comparePartitionRows)
    return { buckets, loose, archivedRows }
  }, [active, chat, studio, locale, sessions, workspaces, membership, statuses, state, search])
  // Only visible, permission-admitted Prism Chat rows with a frozen snapshot are movable.
  const visibleChatEligibility = useMemo(() => {
    const eligible = new Map<string, string>()
    if (!chat) return eligible
    const add = (row: OrganizationRow) => {
      if (!Object.hasOwn(state.sessionInstructions, row.id)) return
      eligible.set(row.id, state.chatSessions[row.id] ?? '')
    }
    for (const rows of buckets.values()) for (const row of rows) add(row)
    for (const row of loose) add(row)
    return eligible
  }, [chat, buckets, loose, state.chatSessions, state.sessionInstructions])
  useEffect(() => {
    setSelection(current => editPrismChatSelection(current, { kind: 'prune', eligible: visibleChatEligibility }))
  }, [visibleChatEligibility])
  useEffect(() => {
    if (!batchProjectId || state.chatProjects.some(item => item.id === batchProjectId)) return
    setBatchProjectId('')
  }, [batchProjectId, state.chatProjects])
  const exitBatch = () => {
    setSelection(current => editPrismChatSelection(current, { kind: 'exit' }))
    setBatchProjectId('')
  }
  const toggleBatch = () => {
    setSelection(current => editPrismChatSelection(current, current.active ? { kind: 'exit' } : { kind: 'enter' }))
    setBatchProjectId('')
  }
  const moveSelectedChats = () => {
    if (!selection.active || selection.selected.size === 0 || busyRef.current) return
    const selected = [...selection.selected.entries()]
    const projectId = batchProjectId
    void perform(async () => {
      await organization.mutate(next => {
        const movable = selected.filter(([id, placement]) => Object.hasOwn(next.sessionInstructions, id)
          && (next.chatSessions[id] ?? '') === placement).map(([id]) => id)
        const plan = planPrismChatMoves(next, movable, projectId, moveActivity())
        if (!plan.ok) throw new Error(moveError(plan.fault!))
        return plan.state
      })
      if (live.current) exitBatch()
    })
  }
  const renderSession = (row: OrganizationRow, movable = false, archived = false) => {
    const title = row.title || t('organizationUntitled')
    const selecting = chat && selection.active
    const selectable = selecting && !archived && visibleChatEligibility.has(row.id)
    const selected = selectable && selection.selected.has(row.id)
    const openMenu = event => {
      event.preventDefault()
      event.stopPropagation()
      if (selecting) return
      actions.menu({ kind: 'session', value: { sessionId: row.id, displayTitle: title } }, event)
    }
    const more = !selecting && <button type="button" className="prism-org-session-more" aria-haspopup="menu" title={t('organizationMore')}
      aria-label={t('organizationMore') + ' · ' + title} onClick={openMenu}>···</button>
    const session = <button type="button" className="prism-org-session" data-prism-org-session={row.id}
      data-prism-chat-archived={archived ? '1' : undefined}
      role={selectable ? 'checkbox' : undefined} aria-checked={selectable ? selected : undefined}
      aria-disabled={selecting && !selectable ? true : undefined}
      aria-current={!selecting && current === row.id ? 'page' : undefined}
      data-prism-chat-selected={selectable ? selected ? '1' : '0' : undefined}
      title={title} onClick={() => {
        if (!selecting) return actions.open(row.id)
        if (!selectable) return
        setSelection(previous => editPrismChatSelection(previous, { kind: 'toggle', id: row.id, placement: visibleChatEligibility.get(row.id) ?? '' }))
      }}
      onContextMenu={openMenu} onKeyDown={event => {
        if (!event.nativeEvent.isComposing && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) openMenu(event)
      }}>
      <span>{title}</span>
      {selectable && <span aria-hidden="true" style={{ flex: 'none' }}>{selected ? '✓' : '○'}</span>}
      {row.pinned && <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinejoin="round" aria-label={t('organizationPinned')} role="img" data-prism-org-pin=""><path d="M5 2h6l-1 5 2.5 2.5h-9L6 7zM8 9.5V15" /></svg>}
      {row.unread && <span role="img" className="prism-org-unread" aria-label={t('organizationUnread')} />}
      {!chat && !row.running && row.updatedAt > 0 && <small>{partitionRelativeTime(row.updatedAt, t('organizationNow'), clock)}</small>}{row.running && <span className="prism-org-running" aria-label={t('organizationRunning')} />}
    </button>
    if (!movable) return <div key={row.id} className="prism-org-session-row" data-prism-chat-archived-row={archived ? row.id : undefined}>{session}{more}</div>
    const assigned = state.chatSessions[row.id] ?? ''
    const admitted = Object.hasOwn(state.sessionInstructions, row.id)
    const currentProject = assigned ? state.chatProjects.find(item => item.id === assigned) : undefined
    const currentKind = currentProject?.kind ?? state.sessionInstructions[row.id]?.mode ?? 'pure'
    const blockingMove = row.running && currentKind !== 'pure'
    return <div key={row.id} className="prism-org-session-row" data-prism-chat-session-placement={row.id}>
      {session}{more}
      {!selecting && admitted && <select aria-label={`${t('organizationMoveSession')} · ${title}`} disabled={busy || blockingMove} value={assigned}
        onChange={event => moveChatSession(row.id, event.target.value)}>
        <option value="" disabled={row.running && assigned !== '' && currentKind !== 'pure'}>{t('organizationUngrouped')}</option>
        {state.chatProjects.map(item => <option key={item.id} value={item.id}
          disabled={row.running && item.id !== assigned && (currentKind !== 'pure' || item.kind !== 'pure')}>{item.name}</option>)}
      </select>}
    </div>
  }
  const renderChatRows = (rows: OrganizationRow[]) => groupPrismChatRows(rows, clock).flatMap(({ group, rows: items }) => [
    <div key={'time:' + group} className="prism-org-time-heading" data-prism-chat-time-group={group}>{chatCopy[group]}</div>,
    ...items.map(row => renderSession(row, true)),
  ])
  const renderProject = (project, isChat) => {
    const id = isChat ? project.id : project.workspaceId
    const rows = buckets.get(id) ?? []
    if (search && !rows.length) return null
    const expanded = search ? !foldedMatches.has('project:' + id) : state.expandedProjects[id] !== false
    const grouped = !isChat && Boolean(state.projectToPartition[id])
    const pageable = grouped && !search && rows.length > PARTITION_SESSION_LIMIT
    const showAll = revealed.has(id)
    const visible = pageable && !showAll ? partitionPage(rows, current) : rows
    const projectMenu = event => {
      event.preventDefault()
      actions.menu({ kind: 'workspace', value: { workspaceId: id, path: project.path, displayTitle: project.title } }, event)
    }
    return <section key={id} className="prism-org-project" data-prism-org-project={id}>
      <div className="prism-org-project-head">
        <button type="button" aria-expanded={expanded} onContextMenu={isChat ? undefined : projectMenu} onClick={() => search ? toggleResult('project:' + id) : mutate(next => { next.expandedProjects[id] = !(next.expandedProjects[id] !== false) })}>
          <span>{isChat ? project.name : project.title || project.path.split(/[\\/]/).pop()}</span>
        </button>
        <button type="button" title={t('organizationNewChat')} aria-label={`${t('organizationNewChat')} · ${isChat ? project.name : project.title}`}
          onClick={() => { if (isChat) void perform(() => createChat(id)); else actions.start(id) }}>+</button>
      </div>
      <div className="prism-org-assignment">
        <select aria-label={`${t('organizationAssign')} · ${isChat ? project.name : project.title}`} disabled={busy} value={isChat ? project.folder : state.projectToPartition[id] ?? ''}
          onChange={event => {
            const choice = event.currentTarget
            if (choice.selectedOptions[0]?.hasAttribute('data-prism-create-partition')) {
              chooseEditor('partition', undefined, id)
              return
            }
            const value = choice.value
            mutate(next => {
              if (!isChat) return applyPartition(next, { kind: 'assign', workspace: id, id: value })
              const item = next.chatProjects.find(item => item.id === id)
              if (item) item.folder = value
            })
          }}>
          <option value="">{t('organizationUngrouped')}</option>{(isChat ? state.folders : state.partitions).map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          {!isChat && <option data-prism-create-partition="" value={CREATE_PARTITION_OPTION}>＋ {t('organizationNewPartition')}…</option>}
        </select>
        {isChat ? <button type="button" onClick={() => chooseEditor('chatProject', project)} aria-label={`${t('organizationEdit')} · ${project.name}`}>···</button>
          : <button type="button" aria-label={`${t('organizationEdit')} · ${project.title}`} onClick={projectMenu}>···</button>}
      </div>
      {expanded && (isChat ? renderChatRows(visible) : visible.map(row => renderSession(row, isChat)))}
      {expanded && grouped && !search && !rows.length && <p className="prism-org-empty">{t('organizationEmptySessions')}</p>}
      {expanded && pageable && <button type="button" className="prism-org-more" aria-expanded={showAll} onClick={() => setRevealed(previous => {
        const changed = new Set(previous)
        if (changed.has(id)) changed.delete(id); else changed.add(id)
        return changed
      })}>{showAll ? t('organizationShowLess') : t('organizationShowMore') + ' (' + (rows.length - PARTITION_SESSION_LIMIT) + ')'}</button>}
    </section>
  }
  const renderGroup = (group, index = 0) => {
    const projects = chat ? state.chatProjects.filter(item => item.folder === (group?.id ?? ''))
      : workspaces.items.filter(item => (state.projectToPartition[item.workspaceId] ?? '') === (group?.id ?? ''))
    const open = !group || (search ? !foldedMatches.has('group:' + group.id) : !group.collapsed)
    const matches = search ? projects.map(project => renderProject(project, chat)).filter(Boolean) : null
    if (matches && !matches.length) return null
    return <section key={group ? 'group:' + group.id : 'ungrouped'} className="prism-org-group" data-prism-partition={!chat ? group?.id : undefined}>
      {group && <div className="prism-org-group-head"><button type="button" aria-expanded={open} onClick={() => search ? toggleResult('group:' + group.id) : mutate(next => {
        const item = next[chat ? 'folders' : 'partitions'].find(item => item.id === group.id); if (item) item.collapsed = !item.collapsed
      })}>{group.name}</button>
        {!chat && state.partitions.length > 1 && ([-1, 1] as const).map(delta => {
          const label = t(delta === -1 ? 'organizationMoveUp' : 'organizationMoveDown')
          return <button key={delta} type="button" className="prism-org-order" title={label} aria-label={label + ' · ' + group.name}
            disabled={busy || index + delta < 0 || index + delta >= state.partitions.length}
            onClick={() => mutate(next => applyPartition(next, { kind: 'move', id: group.id, delta }))}>{delta === -1 ? '↑' : '↓'}</button>
        })}
        <button type="button" aria-label={`${t('organizationEdit')} · ${group.name}`} onClick={() => chooseEditor(chat ? 'folder' : 'partition', group)}>···</button></div>}
      {!chat && group && !group.collapsed && !projects.length && <p className="prism-org-empty">{t('organizationEmptyProjects')}</p>}
      {open && (matches ?? projects.map(project => renderProject(project, chat)))}
    </section>
  }
  const onOrganizationKeyDown = event => {
    if (!selection.active || event.key !== 'Escape' || event.nativeEvent.isComposing || event.keyCode === 229
      || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || busy) return
    event.preventDefault()
    event.stopPropagation()
    exitBatch()
  }
  return <>
    <div style={{ display: 'contents' }} onClickCapture={event => {
      if (!enabled || !(event.target as Element).closest('[data-sidebar-new-session]')) return
      // Wait for the authoritative mode/save acknowledgement before admitting another session action.
      if (busyRef.current) { event.preventDefault(); event.stopPropagation(); return }
      if (!chat) return
      event.preventDefault(); event.stopPropagation()
      if (state.selectedChatProject) void perform(() => createChat(state.selectedChatProject))
      else if (state.chatProjects[0]) void perform(() => createChat(state.chatProjects[0].id))
      else chooseEditor('chatProject')
    }}>{children}</div>
    {enabled && studio && <div className="prism-org-modes" role="group" aria-busy={busy} aria-label={t('organizationMode')}>
      {(['code', 'chat'] as const).map(mode => <button key={mode} type="button" disabled={busy} aria-pressed={(chat ? 'chat' : 'code') === mode}
        data-prism-org-mode={mode} onClick={() => mutate(next => { next.mode = mode })}>{mode === 'chat' ? 'Chat' : 'Code'}</button>)}
    </div>}
    {active && mount && createPortal(<div className="prism-organization" aria-busy={busy} onKeyDown={onOrganizationKeyDown}>
      <label className="prism-org-search"><input aria-label={t('organizationSearch')} placeholder={t('organizationSearch')} value={query} onChange={event => { setQuery(event.target.value); setFoldedMatches(new Set()) }} /></label>
      <div className="prism-org-tools"><span>{chat ? t('organizationChatSpace') : t('organizationPartitions')}</span>
        <button type="button" onClick={() => chooseEditor(chat ? 'folder' : 'partition')}>{t('organizationAddGroup')}</button>
        {chat && <button type="button" onClick={() => chooseEditor('chatProject')}>{t('organizationAddProject')}</button>}
        {chat && <button type="button" data-prism-chat-batch-toggle="" aria-pressed={selection.active}
          aria-label={t('organizationMoveSession')} title={t('organizationMoveSession')}
          disabled={busy || !selection.active && visibleChatEligibility.size === 0} onClick={toggleBatch}>☑</button>}
      </div>
      {chat && selection.active && <form className="prism-org-tools" data-prism-chat-batch="" aria-label={t('organizationMoveSession')}
        onSubmit={event => { event.preventDefault(); moveSelectedChats() }}>
        <span data-prism-chat-batch-count="" aria-live="polite">{selection.selected.size}</span>
        <select aria-label={t('organizationMoveSession')} disabled={busy} value={batchProjectId}
          onChange={event => setBatchProjectId(event.target.value)}>
          <option value="">{t('organizationUngrouped')}</option>
          {state.chatProjects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <button type="submit" data-prism-chat-batch-apply="" disabled={busy || selection.selected.size === 0}>
          {t('organizationMoveSession') + ' (' + selection.selected.size + ')'}
        </button>
        <button type="button" data-prism-chat-batch-exit="" disabled={busy} onClick={exitBatch}>{t('organizationCancel')}</button>
      </form>}
      {chat && <div className="prism-org-policies" role="group" aria-label={t('organizationInstructions')}>
        {(['pure', 'spark'] as const).map(mode => <button key={mode} type="button" data-prism-chat-policy={mode} onClick={() => {
          setPolicyMode(mode); setPolicyDraft(state.chatPolicy[mode]); setMcpServersDraft(state.chatPolicy[mode].tools.allowedMcpServers.join('\n'))
        }}>{mode === 'pure' ? 'Pure' : 'Spark'} · {t('organizationPolicy')}</button>)}
      </div>}
      {policyMode && policyDraft && <form className="prism-org-editor" data-prism-instruction-editor={policyMode} onSubmit={event => {
        event.preventDefault(); void perform(async () => {
          const servers = [...new Set(mcpServersDraft.split(/[\s,]+/).filter(Boolean))]
          if (servers.length > 64 || servers.some(name => !MCP_SERVER_NAME.test(name) || ['__proto__', 'constructor', 'prototype'].includes(name))) throw new Error(t('organizationMcpServersInvalid'))
          await organization.mutate(next => { next.chatPolicy[policyMode] = { ...policyDraft, tools: { ...policyDraft.tools, allowedMcpServers: servers } } })
          if (live.current) setPolicyMode(null)
        })
      }}>
        <strong>{policyMode === 'pure' ? 'Pure' : 'Spark'} · {t('organizationPolicy')}</strong>
        <p>{t('organizationPolicyHint')}</p>
        {policyMode === 'spark' ? <>
          <label><input type="checkbox" data-prism-policy-switch="sandbox" checked={policyDraft.sandbox !== false}
            onChange={event => setPolicyDraft({ ...policyDraft, sandbox: event.target.checked })} />{t('organizationSandbox')}</label>
          <p>{t('organizationSandboxHint')}</p>
        </> : <p>{t('organizationPureSandboxHint')}</p>}
        <fieldset className="prism-org-policy-flags"><legend>{t('organizationToolSwitches')}</legend>
          {(policyMode === 'pure' ? ['zeroTools', 'webSearch', 'keepUserRules'] : ['webSearch', 'fileAccess', 'schedule', 'keepUserRules']).map(key =>
            <label key={key}><input type="checkbox" data-prism-policy-switch={key} checked={policyDraft.tools[key]}
              disabled={key !== 'zeroTools' && key !== 'keepUserRules' && policyDraft.tools.zeroTools}
              onChange={event => setPolicyDraft({ ...policyDraft, tools: { ...policyDraft.tools, [key]: event.target.checked } })} />
              {t(({ zeroTools: 'organizationZeroTools', webSearch: 'organizationWebTools', fileAccess: 'organizationFileTools',
                schedule: 'organizationScheduleTools', keepUserRules: 'organizationKeepUserRules' } as const)[key])}</label>)}
        </fieldset>
        <p role="status">{catalogError || (catalog ? catalog.available ? t('organizationToolsHint') : t('organizationToolsUnavailable') : t('organizationToolsLoading'))}</p>
        <button type="button" disabled={busy} onClick={() => setCatalogRevision(value => value + 1)}>{t('organizationToolsRefresh')}</button>
        {(['allowedTools', 'allowedMcpTools'] as const).map(key => {
          const available = (catalog?.tools ?? []).filter(tool => key === 'allowedMcpTools' ? tool.kind === 'mcp'
            : tool.kind === 'other' || policyMode === 'spark' && tool.kind === 'command').map(tool => tool.name)
          const names = [...new Set([...available, ...policyDraft.tools[key]])]
          return <fieldset key={key} className="prism-org-tool-list" disabled={policyDraft.tools.zeroTools}>
            <legend>{t(key === 'allowedTools' ? 'organizationAllowedTools' : 'organizationAllowedMcpTools')}</legend>
            {names.length === 0 && <p>{t('organizationNoTools')}</p>}
            {names.map(name => <label key={name}><input type="checkbox" data-prism-allowed-tool={name} checked={policyDraft.tools[key].includes(name)}
              disabled={!policyDraft.tools[key].includes(name) && policyDraft.tools[key].length >= 64}
              onChange={event => setPolicyDraft({ ...policyDraft, tools: { ...policyDraft.tools, [key]: event.target.checked
                ? [...policyDraft.tools[key], name] : policyDraft.tools[key].filter(item => item !== name) } })} />
              <span>{name}{!available.includes(name) && <small> · {t('organizationToolOffline')}</small>}</span></label>)}
          </fieldset>
        })}
        <label>{t('organizationMcpServers')}<textarea data-prism-mcp-servers aria-label={t('organizationMcpServers')} rows={3} maxLength={2111}
          disabled={policyDraft.tools.zeroTools} value={mcpServersDraft} onChange={event => setMcpServersDraft(event.target.value)} /></label>
        <p>{t('organizationMcpServersHint')}</p>
        <label><input type="checkbox" data-prism-policy-switch="instructionsEnabled" checked={policyDraft.instructionsEnabled} onChange={event => setPolicyDraft({ ...policyDraft, instructionsEnabled: event.target.checked })} />{t('organizationInstructionsEnabled')}</label>
        <textarea aria-label={t('organizationInstructions')} maxLength={PRISM_CHAT_INSTRUCTION_LIMIT} rows={6} value={policyDraft.instructions} onChange={event => setPolicyDraft({ ...policyDraft, instructions: event.target.value })} />
        <span>{policyDraft.instructions.length} / {PRISM_CHAT_INSTRUCTION_LIMIT}</span><p>{t('organizationInstructionsHint')}</p>
        <div>
          <button type="button" data-prism-chat-policy-reset="" disabled={busy} onClick={() => {
            if (!policyMode) return
            setPolicyDraft(defaultPrismChatPolicy(policyMode))
            setMcpServersDraft('')
          }}>{t('settingsResetField')}</button>
          <button type="submit" disabled={busy}>{t('organizationSave')}</button>
          <button type="button" onClick={() => setPolicyMode(null)}>{t('organizationCancel')}</button>
        </div>
      </form>}
      {error && !editor && <p role="alert">{error}</p>}
      {chat && pendingChats.length > 0 && <div data-prism-chat-initialization role="status">
        <p>{t('organizationPermissionPending')}</p>
        {pendingChats.map(([id]) => <button key={id} type="button" disabled={busy} data-prism-chat-permission-retry={id}
          onClick={() => { void perform(async () => { await actions.confirm(id); await admitChat(id) }) }}>{t('organizationPermissionRetry')}</button>)}
      </div>}
      {(chat ? state.folders : state.partitions).map(renderGroup)}{renderGroup(null)}
      {chat ? loose.length > 0 && <section key="prism-org-chat-loose" className="prism-org-chat-loose" data-prism-chat-loose="">{renderChatRows(loose)}</section>
        : loose.map(row => renderSession(row, false))}
      {chat && state.chatProjects.length === 0 && <p>{t('organizationChatEmpty')}</p>}
      {chat && (archivedRows.length > 0 || archivedOpen) && <section key="prism-org-archived" className="prism-org-archive-dock" data-prism-chat-archived-dock="">
        <div className="prism-org-archive-head">
          <button type="button" aria-expanded={archivedOpen} data-prism-chat-archived-toggle=""
            onClick={() => setArchivedOpen(open => !open)}>
            <span>{chatCopy.archived}</span>
            <span className="prism-org-count" data-prism-chat-archived-count="">{archivedRows.length}</span>
          </button>
        </div>
        {archivedOpen && <div className="prism-org-archive-list" data-prism-chat-archived-list="">
          {archivedRows.map(row => renderSession(row, false, true))}
        </div>}
      </section>}
      {editor && <form className="prism-org-editor" onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing || busy) return
        event.preventDefault(); event.stopPropagation(); setEditor(null); setError('')
      }} aria-label={t('organizationEdit')} onSubmit={event => { event.preventDefault(); save() }}>
        {editor.workspace && <span className="prism-org-assign-title">{t('organizationNewPartition')} · {workspaces.items.find(item => item.workspaceId === editor.workspace)?.title}</span>}
        <input ref={editorInput} maxLength={60} aria-label={t('organizationName')} value={name} onChange={event => { setName(event.target.value); setError('') }} />
        {editor.kind === 'chatProject' && <>
          <select aria-label={t('organizationChatKind')} value={kind} onChange={event => setKind(event.target.value as PrismChatMode)}>
            <option value="pure">Pure</option><option value="spark">Spark</option>
          </select>
          <select aria-label={t('organizationWorkspace')} value={destination} onChange={event => setDestination(event.target.value)}>
            <option value="">{t('organizationWorkspace')}</option>{workspaces.items.map(item => <option key={item.workspaceId} value={item.workspaceId}>{item.title || item.path}</option>)}
          </select>
          <p>{t(kind === 'pure' ? 'organizationPureSandboxHint' : 'organizationSandboxHint')}</p>
        </>}
        {error && <p role="alert">{error}</p>}
        <div><button type="submit" disabled={busy || !name.trim()}>{t('organizationSave')}</button><button type="button" disabled={busy} onClick={() => { setEditor(null); setError('') }}>{t('organizationCancel')}</button>
          {editor.id && <button type="button" disabled={busy} onClick={() => { void perform(async () => { await organization.mutate(next => removePrismGroup(next, editor.kind, editor.id!)); if (live.current) setEditor(null) }) }}>{t('organizationRemove')}</button>}
        </div>
      </form>}
    </div>, mount)}
  </>
}
