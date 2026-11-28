/**
 * Host-side Sidebar Studio Beta Persistence Service (`sidebar-studio-service.ts`).
 *
 * Atomically (`0o600`) persists workspace mode (`'code' | 'chat'`), active Chat
 * workspace kind (`'knowledge' | 'spark'`), folders (`MAX_FOLDERS = 64`),
 * session-folder assignments (`MAX_ASSIGNMENTS = 2000`), pinned/archived/renamed
 * session metadata, and Pure/Spark chat policy flags.
 */

import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atomicWriteFileExclusiveSync } from './path-guard.ts'

/** Maximum number of Chat Studio folders persisted per profile. */
export const STUDIO_MAX_FOLDERS = 64
/** Maximum number of session-to-folder assignments persisted per profile. */
export const STUDIO_MAX_ASSIGNMENTS = 2000
/** Maximum character length allowed for folder names and custom session titles. */
export const STUDIO_MAX_NAME_LEN = 80

/** Persisted workspace mode (`code` IDE mode or `chat` studio mode). */
export type StudioWorkspaceMode = 'code' | 'chat'
/** Sub-kind used inside Chat Studio mode (`knowledge` / Pure vs `spark`). */
export type StudioChatKind = 'knowledge' | 'spark'

/** Persisted Chat Studio folder metadata. */
export interface StudioFolder {
  id: string
  name: string
  kind: StudioChatKind
  collapsed: boolean
  createdAt: number
}

/** Per-session overrides persisted by Sidebar Chat Studio. */
export interface StudioSessionMeta {
  pinned?: boolean
  archived?: boolean
  customTitle?: string
}

/** Capability policy flags for Pure Knowledge vs Spark chat modes. */
export interface StudioChatPolicy {
  pure: {
    webSearch: boolean
    imageAndFiles: boolean
    keepUserRules: boolean
    zeroTools: boolean
  }
  spark: {
    fileAccess: boolean
    schedule: boolean
    webSearch: boolean
    imageAndFiles: boolean
    keepUserRules: boolean
    sandbox: boolean
  }
}

/** Complete persisted Sidebar Studio v2 state shape. */
export interface SidebarStudioState {
  version: 2
  mode: StudioWorkspaceMode
  activeChatKind: StudioChatKind
  folders: StudioFolder[]
  assignments: Record<string, string>
  sessionMeta: Record<string, StudioSessionMeta>
  chatPolicy: StudioChatPolicy
}

/** Default Pure / Spark tool and rule capability policy. */
export const DEFAULT_CHAT_POLICY: StudioChatPolicy = {
  pure: {
    webSearch: true,
    imageAndFiles: true,
    keepUserRules: true,
    zeroTools: false,
  },
  spark: {
    fileAccess: true,
    schedule: true,
    webSearch: true,
    imageAndFiles: true,
    keepUserRules: true,
    sandbox: true,
  },
}

function makeDefaultStudioState(): SidebarStudioState {
  return {
    version: 2,
    mode: 'code',
    activeChatKind: 'knowledge',
    folders: [],
    assignments: {},
    sessionMeta: {},
    chatPolicy: {
      pure: { ...DEFAULT_CHAT_POLICY.pure },
      spark: { ...DEFAULT_CHAT_POLICY.spark },
    },
  }
}

function defaultStudioConfigPath(): string {
  const dshHome = process.env.DSH_HOME?.trim()
  const baseDir = dshHome !== undefined && dshHome !== '' ? dshHome : path.join(os.homedir(), '.dsh')
  return path.join(baseDir, 'ui-prism-studio.json')
}

/**
 * Atomic `0o600` persistence service for Sidebar Studio Beta state.
 */
export class SidebarStudioService {
  /** Absolute filesystem path where Sidebar Studio state is persisted (`0o600`). */
  readonly configPath: string
  private state: SidebarStudioState

  constructor(options: { configPath?: string } = {}) {
    this.configPath = options.configPath ?? defaultStudioConfigPath()
    this.state = this.loadState()
  }

  private loadState(): SidebarStudioState {
    try {
      if (!fs.existsSync(this.configPath)) return makeDefaultStudioState()
      const raw = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as Partial<SidebarStudioState>
      const def = makeDefaultStudioState()
      const folders: StudioFolder[] = Array.isArray(raw.folders)
        ? raw.folders.slice(0, STUDIO_MAX_FOLDERS).map(f => ({
          id: typeof f.id === 'string' && f.id !== '' ? f.id.slice(0, 128) : crypto.randomUUID(),
          name: typeof f.name === 'string' ? f.name.trim().slice(0, STUDIO_MAX_NAME_LEN) || 'Folder' : 'Folder',
          kind: f.kind === 'spark' ? 'spark' : 'knowledge',
          collapsed:  f.collapsed,
          createdAt: typeof f.createdAt === 'number' && Number.isFinite(f.createdAt) ? f.createdAt : Date.now(),
        }))
        : []
      const folderIds = new Set(folders.map(f => f.id))
      const assignments: Record<string, string> = {}
      if (raw.assignments !== undefined) {
        for (const [sid, fid] of Object.entries(raw.assignments)) {
          if (Object.keys(assignments).length >= STUDIO_MAX_ASSIGNMENTS) break
          if (typeof fid === 'string' && folderIds.has(fid) && sid !== '') {
            assignments[sid] = fid
          }
        }
      }
      const sessionMeta: Record<string, StudioSessionMeta> = {}
      if (raw.sessionMeta !== undefined) {
        for (const [sid, meta] of Object.entries(raw.sessionMeta)) {
          if (Object.keys(sessionMeta).length >= STUDIO_MAX_ASSIGNMENTS) break
          if (sid !== '') {
            const m = meta
            sessionMeta[sid] = {
              ...(m.pinned === true ? { pinned: true } : {}),
              ...(m.archived === true ? { archived: true } : {}),
              ...(typeof m.customTitle === 'string' && m.customTitle.trim() !== ''
                ? { customTitle: m.customTitle.trim().slice(0, STUDIO_MAX_NAME_LEN) }
                : {}),
            }
          }
        }
      }
      return {
        version: 2,
        mode: raw.mode === 'chat' ? 'chat' : 'code',
        activeChatKind: raw.activeChatKind === 'spark' ? 'spark' : 'knowledge',
        folders,
        assignments,
        sessionMeta,
        chatPolicy: {
          pure: { ...def.chatPolicy.pure, ...(raw.chatPolicy?.pure ?? {}) },
          spark: { ...def.chatPolicy.spark, ...(raw.chatPolicy?.spark ?? {}) },
        },
      }
    } catch {
      return makeDefaultStudioState()
    }
  }

  private saveState(): void {
    atomicWriteFileExclusiveSync(this.configPath, JSON.stringify(this.state, null, 2), 0o600)
  }

  /**
   * Return a cloned snapshot of the current Sidebar Studio state.
   * @returns Response payload containing `ok: true` and current state fields.
   */
  getState(): Record<string, unknown> & SidebarStudioState & { ok: true } {
    return {
      ok: true,
      ...this.state,
      folders: [...this.state.folders],
      assignments: { ...this.state.assignments },
      sessionMeta: { ...this.state.sessionMeta },
    }
  }

  /**
   * Dispatch a Sidebar Studio RPC mutation or query action.
   * @param action - Action name (`get-state`, `set-mode`, `create-folder`, etc.).
   * @param payload - Action arguments payload.
   * @returns Updated state or error response object.
   */
  handleAction(action: string, payload: Record<string, unknown> = {}): Record<string, unknown> {
    switch (action) {
      case 'get-state':
        return this.getState()
      case 'set-mode': {
        this.state.mode = payload.mode === 'chat' ? 'chat' : 'code'
        if (payload.chatKind === 'spark' || payload.chatKind === 'knowledge') {
          this.state.activeChatKind = payload.chatKind
        }
        this.saveState()
        return this.getState()
      }
      case 'set-chat-kind': {
        this.state.activeChatKind = payload.chatKind === 'spark' ? 'spark' : 'knowledge'
        this.saveState()
        return this.getState()
      }
      case 'create-folder': {
        if (this.state.folders.length >= STUDIO_MAX_FOLDERS) {
          return { ok: false, code: 'LIMIT_EXCEEDED', error: 'Maximum folder limit reached' }
        }
        const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, STUDIO_MAX_NAME_LEN) : ''
        if (name === '') return { ok: false, code: 'INVALID_ARGUMENT', error: 'Folder name is required' }
        const kind: StudioChatKind = payload.kind === 'spark' ? 'spark' : this.state.activeChatKind
        this.state.folders.push({
          id: crypto.randomUUID(),
          name,
          kind,
          collapsed: false,
          createdAt: Date.now(),
        })
        this.saveState()
        return this.getState()
      }
      case 'rename-folder': {
        const folderId = typeof payload.folderId === 'string' ? payload.folderId : ''
        const name = typeof payload.name === 'string' ? payload.name.trim().slice(0, STUDIO_MAX_NAME_LEN) : ''
        const folder = this.state.folders.find(f => f.id === folderId)
        if (folder === undefined) return { ok: false, code: 'NOT_FOUND', error: 'Folder not found' }
        if (name === '') return { ok: false, code: 'INVALID_ARGUMENT', error: 'Folder name is required' }
        folder.name = name
        this.saveState()
        return this.getState()
      }
      case 'toggle-folder': {
        const folderId = typeof payload.folderId === 'string' ? payload.folderId : ''
        const folder = this.state.folders.find(f => f.id === folderId)
        if (folder === undefined) return { ok: false, code: 'NOT_FOUND', error: 'Folder not found' }
        folder.collapsed = !folder.collapsed
        this.saveState()
        return this.getState()
      }
      case 'delete-folder': {
        const folderId = typeof payload.folderId === 'string' ? payload.folderId : ''
        const prevLen = this.state.folders.length
        this.state.folders = this.state.folders.filter(f => f.id !== folderId)
        if (this.state.folders.length === prevLen) {
          return { ok: false, code: 'NOT_FOUND', error: 'Folder not found' }
        }
        for (const [sid, fid] of Object.entries(this.state.assignments)) {
          if (fid === folderId) Reflect.deleteProperty(this.state.assignments, sid)
        }
        this.saveState()
        return this.getState()
      }
      case 'assign-session': {
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
        const folderId = typeof payload.folderId === 'string' ? payload.folderId.trim() : ''
        if (sessionId === '') return { ok: false, code: 'INVALID_ARGUMENT', error: 'Missing sessionId' }
        if (folderId === '') {
          Reflect.deleteProperty(this.state.assignments, sessionId)
        } else {
          if (!this.state.folders.some(f => f.id === folderId)) {
            return { ok: false, code: 'NOT_FOUND', error: 'Target folder not found' }
          }
          if (!Object.hasOwn(this.state.assignments, sessionId)
            && Object.keys(this.state.assignments).length >= STUDIO_MAX_ASSIGNMENTS) {
            return { ok: false, code: 'LIMIT_EXCEEDED', error: 'Maximum session assignment limit reached' }
          }
          this.state.assignments[sessionId] = folderId
        }
        this.saveState()
        return this.getState()
      }
      case 'update-session-meta': {
        const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
        if (sessionId === '') return { ok: false, code: 'INVALID_ARGUMENT', error: 'Missing sessionId' }
        const cur = this.state.sessionMeta[sessionId] ?? {}
        if (typeof payload.pinned === 'boolean') cur.pinned = payload.pinned
        if (typeof payload.archived === 'boolean') cur.archived = payload.archived
        if (typeof payload.customTitle === 'string') {
          const t = payload.customTitle.trim().slice(0, STUDIO_MAX_NAME_LEN)
          if (t === '') delete cur.customTitle
          else cur.customTitle = t
        }
        this.state.sessionMeta[sessionId] = cur
        this.saveState()
        return this.getState()
      }
      case 'update-policy': {
        if (typeof payload.pure === 'object' && payload.pure !== null) {
          const p = payload.pure as Partial<StudioChatPolicy['pure']>
          if (typeof p.webSearch === 'boolean') this.state.chatPolicy.pure.webSearch = p.webSearch
          if (typeof p.imageAndFiles === 'boolean') this.state.chatPolicy.pure.imageAndFiles = p.imageAndFiles
          if (typeof p.keepUserRules === 'boolean') this.state.chatPolicy.pure.keepUserRules = p.keepUserRules
          if (typeof p.zeroTools === 'boolean') this.state.chatPolicy.pure.zeroTools = p.zeroTools
        }
        if (typeof payload.spark === 'object' && payload.spark !== null) {
          const s = payload.spark as Partial<StudioChatPolicy['spark']>
          if (typeof s.fileAccess === 'boolean') this.state.chatPolicy.spark.fileAccess = s.fileAccess
          if (typeof s.schedule === 'boolean') this.state.chatPolicy.spark.schedule = s.schedule
          if (typeof s.webSearch === 'boolean') this.state.chatPolicy.spark.webSearch = s.webSearch
          if (typeof s.imageAndFiles === 'boolean') this.state.chatPolicy.spark.imageAndFiles = s.imageAndFiles
          if (typeof s.keepUserRules === 'boolean') this.state.chatPolicy.spark.keepUserRules = s.keepUserRules
          if (typeof s.sandbox === 'boolean') this.state.chatPolicy.spark.sandbox = s.sandbox
        }
        this.saveState()
        return this.getState()
      }
      default:
        return { ok: false, error: `Unknown studio action: ${action}` }
    }
  }
}
