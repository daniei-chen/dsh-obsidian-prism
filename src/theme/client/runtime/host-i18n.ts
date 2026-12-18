/**
 * Non-invasive Host UI zh-CN localization runtime for `@deepseek-ai/dsh-client-ui-prism`.
 *
 * Features:
 * - Pure text/attribute DOM updates (zero raw HTML string assignment)
 * - Lossless `WeakMap` snapshots for 100% clean `destroy()` restoration
 * - Harness boundaries for responses, step bodies, reasoning, user content, code/URIs, editors, and Prism UI
 * - Strict host-locale alias matching with fail-closed Traditional Chinese in auto mode
 * - Safe placeholder / aria-description / anchored chrome pattern translation
 * - Bounded Harness chrome sampler with delayed auto-yield checks
 * - 4-layer auto-yield + 3000ms ping-pong conflict circuit breaker
 */

import type { PrismHostLocalization } from '../../shared/schema.ts'
import { createPrismDomObserver, type PrismDomSubscribe, type PrismDomSubscription } from './dom-observation.ts'
import { isTranscriptTextChurn, NATIVE_ASSISTANT_PROSE } from './mutation-scope.ts'
import reversePatternsModule from './upstream-host-i18n-reverse.cjs'

/** Ping-pong conflict observation window in milliseconds. */
export const CONFLICT_WINDOW_MS = 3000
/** Per-node conflict count inside the window before exempting that node. */
export const NODE_CONFLICT_THRESHOLD = 3
/** Distinct conflicting nodes inside the window before yielding globally. */
export const GLOBAL_CONFLICT_NODE_THRESHOLD = 5

const IGNORED_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'SVG', 'PATH', 'CANVAS',
  'INPUT', 'TEXTAREA', 'SELECT', 'OPTION', 'KBD', 'IFRAME', 'VIDEO', 'AUDIO', 'TITLE',
])

const TRANSLATABLE_ATTRS = [
  'title', 'placeholder', 'aria-label', 'data-tooltip', 'alt', 'aria-description',
] as const
const ELEMENT_TRANSLATABLE_ATTRS = [
  'title', 'aria-label', 'data-tooltip', 'alt', 'aria-description',
] as const
const DETECTION_ATTRS = ['aria-label', 'title', 'aria-description'] as const

const ZH_CHAR_RE = /[\u3400-\u9fff]/
const EN_ALPHA_RE = /[a-zA-Z]/
const MAX_TRANSLATION_UNIT_LENGTH = 512
const MAX_DETECTION_VISITS = 2200
const MAX_DETECTION_SAMPLES = 48
const MAX_DETECTION_SAMPLE_LENGTH = 60
const MODEL_PANEL_MAX_LENGTH = 260

const CHROME_ZH_ANCHORS = new Set([
  '设置', '偏好设置', '新建会话', '新会话', '新建对话',
  '全局面板', '模型', '通用', '插件', '外观', '工作区',
  '搜索会话', '搜索会话名称', '搜索文件',
  '打开侧边栏', '收起侧边栏', '折叠侧边栏',
  '添加模型', '删除模型', '调整模型顺序',
])

/**
 * Harness-owned or externally-owned content that must remain under native,
 * external, or Prism control.
 * Streaming responses are covered by NATIVE_ASSISTANT_PROSE; settled ones are
 * covered by the group-part selector.
 */
const HOST_MODEL_SELECTOR_PROTECTED_SELECTOR = [
  '[data-testid="model-selector-trigger"]',
  '[data-testid="model-selector-effort-option"]',
  '[data-testid="model-selector-effort-group"]',
  '[data-testid="orchestrator-effort-bar"]',
  '[data-testid="orchestrator-picker-effort"]',
  '[data-effort]',
  '[data-effort-id]',
  '[data-model-id]',
  '[data-model-label]',
  '[data-provider-id]',
].join(', ')

const HOST_MODEL_PANEL_SCOPE_SELECTOR = [
  '[data-testid="model-selector-panel"]',
  '[data-testid="model-selector-list"]',
  '[data-testid="model-selector-item"]',
  '[data-testid="model-selector-orchestrator"]',
  '[data-testid="model-selector-effort-header"]',
  '[data-testid="orchestrator-picker-row"]',
].join(', ')

/** Resource and tab identity never belongs to chrome, including nested labels. */
const HOST_USER_CONTENT_VALUE_SELECTOR = [
  '[data-resource-name]',
  '[data-file-path]',
  '[data-file-href]',
  '[data-file-uri]',
  '[data-filename]',
  '[data-file-name]',
  '[data-uri]',
  '[data-omni-path]',
  '[data-testid="file-tab"]',
  '[data-testid="editor-tab"]',
  '.tabs-container',
  '.tab-label',
  '.monaco-icon-label',
  '.editor-tabs',
  '.file-tabs',
].join(', ')

/** Rows contain user names, while their nested action controls remain chrome. */
const HOST_USER_CONTENT_REGION_SELECTOR = [
  '[data-row-key^="session:"]',
  '[data-row-key^="workspace:"]',
  '[data-session-row]',
  '[data-workspace-row]',
  '[data-prism-org-session]',
  '[data-testid="conversation-list-sidebar"]',
  '[data-testid="conversation-row-sidebar"]',
  '[data-testid="project-header"]',
  '[data-testid="workspace-switcher"]',
  '[data-testid="home-greeting"]',
  '[data-testid="conversation-navigator"]',
  '[data-testid="editor-tabs"]',
  '[data-testid="file-tabs"]',
].join(', ')

const HOST_USER_CONTENT_SELECTOR = `${HOST_USER_CONTENT_VALUE_SELECTOR}, ${HOST_USER_CONTENT_REGION_SELECTOR}`

/** Code, editor, diff, and tool-argument subtrees never enter the chrome walk. */
const HOST_STEP_ARGUMENT_SELECTOR = [
  '[data-path]',
  '[data-filename]',
  '[data-command]',
  '[data-symbol]',
  '[data-arg]',
  '[data-tool-args]',
  '[data-tool-arguments]',
  '[data-tool-input]',
  '[data-tool-output]',
  '.font-mono',
  '.monospace',
  '.file-path',
  '.file-name',
  '.cmd-arg',
  '.command-text',
].join(', ')

const HOST_TOOL_CONTENT_SELECTOR = [
  '[data-tool-call]',
  '[data-tool-result]',
  '[data-tool-output]',
  '[data-testid*="tool-call"]',
  '[data-testid*="tool-output"]',
].join(', ')

const HOST_PROSE_SELECTOR = [
  '[data-markdown-root]',
  '[data-message-content]',
  '[data-message-id]',
  '.prose',
  '.markdown-body',
  '.chat-markdown-message',
  '.rendered-markdown',
  '[data-testid="user-message"]',
  '[data-testid="assistant-message"]',
  '[data-testid="user-message-bubble"]',
  '[data-testid="user-message-content"]',
  '[data-testid="user-input-step"]',
  '[data-testid="planner-response-text"]',
  '[data-testid="artifact-view"]',
  '[data-testid="side-question-panel"]',
  '[data-testid="side-question-conversation"]',
  '[data-testid="subagent-tab-conversation"]',
  '[data-testid="terminal-output"]',
  '[data-testid="background-task-command"]',
  '[data-testid="entity-pill"]',
  '[data-testid="attached-context-pill"]',
  '[data-testid="user-message-document-chip"]',
  '[data-testid="artifact-card"]',
  '[data-testid="bubble-artifact-card"]',
].join(', ')

const HOST_EDITOR_PRUNED_SELECTOR = [
  '[data-ag-cs-inline-diff]',
  '[data-testid*="diff"]:not([data-testid^="overview-panel-row-"])',
  '[data-testid*="code-viewer"]:not([data-testid^="overview-panel-row-"])',
  '[data-testid*="file-viewer"]:not([data-testid^="overview-panel-row-"])',
  '[data-testid*="terminal"]:not([data-testid^="overview-panel-row-"])',
  '[data-testid*="command-output"]:not([data-testid^="overview-panel-row-"])',
  '.monaco-editor',
  '.monaco-diff-editor',
  '.diffOverview',
  '.view-lines',
  '.view-line',
  '.cdr',
  '.line-insert',
  '.line-delete',
  '.monaco-mouse-cursor-text',
  '.xterm',
  '.terminal',
  '.token',
  '.hljs',
  '.shiki',
  '.cm-editor',
  '.code-block',
  '.editor-instance',
  '.ag-cs-inline-diff-box',
  '.ag-cs-inline-diff-card',
  '.diff-editor',
  '.diff-view',
  '.diff-line',
  '.diff-hunk',
  '[class*="diff-editor"]',
  '[class*="diff-view"]',
  '[class*="diff-line"]',
  '[class*="diff-hunk"]',
  '[class*="cm-editor"]',
  '[class*="shiki"]',
  '[class*="hljs"]',
].join(', ')

/** Step bodies are content except for their own controls. */
const HOST_STEP_BODY_SELECTOR = [
  '[data-step-process-body]',
  '[data-step-process-content]',
  '[data-step-rows]',
  '[data-step-index]',
].join(', ')

const HOST_PRUNED_SELECTOR = [
  '[data-assistant-markdown]',
  '[data-user-bubble]',
  '[data-message-bubble]',
  '[data-chat-group-part="response"]',
  '[data-chat-group-part="reasoning"]',
  '[data-testid="commentable-content"]',
  '[data-ag-prism-root]',
  '[contenteditable]',
  '[data-reasoning-content]',
  '[data-variant="think"]',
  '[data-testid="reasoning-row"]',
  '.ag-prism-thought-translated',
  '.md-code-block',
  HOST_PROSE_SELECTOR,
  HOST_EDITOR_PRUNED_SELECTOR,
  HOST_STEP_ARGUMENT_SELECTOR,
  HOST_TOOL_CONTENT_SELECTOR,
  '[data-host-i18n-external]',
  HOST_MODEL_SELECTOR_PROTECTED_SELECTOR,
  'pre',
  'code',
  'svg',
  NATIVE_ASSISTANT_PROSE,
].join(', ')

/** Composer surfaces never accept placeholder mutation or chrome sampling. */
const HOST_COMPOSER_SELECTOR = [
  '[data-composer-card]',
  '[data-composer-seat]',
  '[data-composer-stack]',
  '[data-composer-root]',
  '[data-composer-input]',
  '[data-composer-placeholder]',
  '[data-lexical-editor]',
].join(', ')

/** Chrome surfaces sampled only to detect an already-active Harness localizer. */
const HOST_DETECTION_CHROME_SELECTOR = [
  'nav',
  'aside',
  'header',
  'dialog',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-sidebar-root]',
  '[data-sidebar-scrollport]',
  '[data-sidebar-workspaces]',
  '[data-search-seat]',
  '[data-settings-panel]',
  '[data-sidebar-right-guide]',
  '[role="navigation"]',
  '[role="tablist"]',
  '[role="toolbar"]',
  '[role="menubar"]',
  '[role="menu"]',
  '[data-turn-process]',
  '[data-turn-tail]',
  '[data-chat-running]',
].join(', ')

const HOST_DETECTION_LEAF_SELECTOR = [
  'button',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[data-sidebar-new-session]',
  '[data-settings-trigger]',
  '[data-sidebar-toggle]',
  '[data-turn-process]',
  '[data-turn-tail] [aria-haspopup]',
].join(', ')

const HOST_DETECTION_SKIP_SELECTOR = [
  HOST_PRUNED_SELECTOR,
  HOST_COMPOSER_SELECTOR,
  HOST_STEP_BODY_SELECTOR,
  HOST_USER_CONTENT_SELECTOR,
  'script',
  'style',
  'noscript',
  'template',
  'textarea',
  'select',
  'option',
  '[hidden]',
  '[inert]',
  '[data-host-i18n-external]',
].join(', ')

/** User-turn wrappers also contain real action chrome such as copy buttons. */
const HOST_CONVERSATION_WRAPPER_SELECTOR = '[data-user-message], [data-chat-flow-kind="user"]'
const HOST_INTERACTIVE_CHROME_SELECTOR = [
  'button',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[data-turn-process]',
  '[data-turn-tail] [aria-haspopup]',
].join(', ')

const HOST_STEP_CONTROL_SELECTOR = [
  HOST_INTERACTIVE_CHROME_SELECTOR,
  '[data-step-count]',
  '[data-step-status]',
  '[data-testid="cascade-system-message-toolbar"]',
  '[data-testid="user-message-actions"]',
  '[data-testid="worked-for-collapsible"]',
  '[data-testid="tool-group-collapsible"]',
  '[data-testid="thinking-collapsible-trigger"]',
  '[role="status"]',
].join(', ')

const PATH_OR_URI_RE = /^(?:[a-z][a-z0-9+.-]*:|[a-z]:[\\/]|\\\\|~[\\/]|\.{1,2}[\\/]|[\\/])/i
const FILE_LIKE_PATH_RE = /(?:^|[\s("'`])(?:[a-z0-9._~-]+[\\/]){1,}[a-z0-9._~-]+\.[a-z0-9]{1,10}(?:$|[\s)"'`?#])/i

function looksLikePathOrUri(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && (PATH_OR_URI_RE.test(trimmed) || FILE_LIKE_PATH_RE.test(trimmed))
}

const HOST_ZH_DICT: Readonly<Record<string, string>> = {
  'New Session': '新建会话',
  'New Chat': '新建对话',
  New: '新建',
  Settings: '设置',
  General: '通用',
  Appearance: '外观',
  Language: '语言',
  Models: '模型',
  Plugins: '插件',
  Workspaces: '工作区',
  Close: '关闭',
  Cancel: '取消',
  Save: '保存',
  Copy: '复制',
  Copied: '已复制',
  Retry: '重试',
  Search: '搜索',
  Send: '发送',
  Stop: '停止',
  Think: '思考',
  'Agent Presets': '智能体预设',
  'Select Project': '选择项目',
  'Select Model': '选择模型',
  'Open Settings': '打开设置',
  'Toggle Sidebar': '切换侧边栏',
  'Collapse Sidebar': '收起侧边栏',
  'Expand Sidebar': '展开侧边栏',
  'Scroll to bottom': '回到底部',
  'Ask anything...': '输入任何问题…',
  'Just now': '刚刚',
  Today: '今天',
  Yesterday: '昨天',
  'Resets soon': '即将重置',
  'Refreshes soon': '即将重置刷新',
  'Resets in less than a minute': '不到 1 分钟后重置',
  'Resets in a few seconds': '几秒后重置',
  'Resets in <1m': '不到 1 分钟后重置',
  'Resets in < 1m': '不到 1 分钟后重置',
  'Resets in <1m.': '不到 1 分钟后重置。',
  'Resets in < 1m.': '不到 1 分钟后重置。',
  'Timer has expired': '定时器已到期',
  'Timer expired': '定时器已到期',
  'Thought for less than a second': '已思考不足 1 秒',
}

/** Narrow exact chrome strings adapted from beta.10 host-i18n/tr.json. */
const HOST_TR_DICT: Readonly<Record<string, string>> = {
  'New Chat': 'Yeni Sohbet',
  New: 'Yeni',
  Settings: 'Ayarlar',
  General: 'Genel',
  Appearance: 'Görünüm',
  Language: 'Dil',
  Models: 'Modeller',
  Plugins: 'Eklentiler',
  Workspaces: 'Çalışma alanları',
  Close: 'Kapat',
  Cancel: 'İptal',
  Save: 'Kaydet',
  Copy: 'Kopyala',
  Copied: 'Kopyalandı',
  Retry: 'Yeniden Dene',
  Search: 'Ara',
  Stop: 'Durdur',
  'Select Project': 'Proje Seç',
  'Select Model': 'Model Seç',
  'Open Settings': 'Ayarları Aç',
  'Toggle Sidebar': 'Kenar çubuğunu aç/kapat',
  'Scroll to bottom': 'Alta kaydır',
  Files: 'Dosyalar',
  Extensions: 'Uzantılar',
  Continue: 'Devam',
  Back: 'Geri',
  Next: 'Sonraki',
  Done: 'Bitti',
  Create: 'Oluştur',
  Delete: 'Sil',
  More: 'Daha fazla',
  Today: 'Bugün',
  Yesterday: 'Dün',
  Running: 'Çalışıyor',
  Paused: 'Duraklatıldı',
  'Just now': 'Az önce',
  'Resets soon': 'Yakında sıfırlanır',
  'Refreshes soon': 'Yakında yenilenir',
  'Resets in less than a minute': 'Bir dakikadan kısa sürede sıfırlanır',
  'Resets in a few seconds': 'Birkaç saniye içinde sıfırlanır',
  'Resets in <1m': '<1 dk içinde sıfırlanır',
  'Resets in < 1m': '< 1 dk içinde sıfırlanır',
  'Resets in <1m.': '<1 dk içinde sıfırlanır.',
  'Resets in < 1m.': '< 1 dk içinde sıfırlanır.',
  'Resets in 2h 35m': '2 sa 35 dk içinde sıfırlanır',
  'Timer has expired': 'Zamanlayıcının süresi doldu',
  'Timer expired': 'Süre doldu',
  'Thought for less than a second': '1 saniyeden az düşündü',
}

/** Narrow model-panel chrome map adapted from beta.10 MODEL_PANEL_RULES. */
const HOST_MODEL_PANEL_ZH_DICT: Readonly<Record<string, string>> = {
  Model: '模型',
  New: '新',
  'Thinking effort': '推理强度',
  'Thinking Effort': '推理强度',
  'Leaving Soon': '即将下线',
  Notice: '提示',
  'View Usage': '查看用量明细',
  'View usage': '查看用量明细',
  'View Model Usage': '查看模型用量',
  'View Usage Details': '查看用量详情',
  Usage: '用量',
  'Usage & Quota': '用量与配额',
  'Gemini Models': 'Gemini 模型',
  'Gemini models': 'Gemini 模型',
  'Claude and GPT models': 'Claude 与 GPT 模型',
  'Claude and GPT Models': 'Claude 与 GPT 模型',
  'Weekly limit': '周限额',
  'Weekly Limit': '周限额',
  '5h limit': '5 小时限额',
  '5-hour limit': '5 小时限额',
  'Loading token usage...': '正在加载 Token 用量...',
  'Resets soon': '即将重置',
  'Resets in < 1m': '不到 1 分钟后重置',
  'Resets in < 1m.': '不到 1 分钟后重置。',
  'Resets in <1m': '不到 1 分钟后重置',
  'Resets in <1m.': '不到 1 分钟后重置。',
  'Resets in less than a minute': '不到 1 分钟后重置',
  'Resets in a few seconds': '几秒后重置',
}

const HOST_MODEL_PANEL_TR_DICT: Readonly<Record<string, string>> = {
  New: 'Yeni',
  'Thinking effort': 'Düşünme çabası',
  'Thinking Effort': 'Düşünme Çabası',
  'Leaving Soon': 'Yakında Kaldırılacak',
  Notice: 'Bildirim',
  'View Usage': 'Kullanımı görüntüle',
  'View usage': 'Kullanımı görüntüle',
  'View Model Usage': 'Model kullanımını görüntüle',
  'View Usage Details': 'Kullanım ayrıntılarını görüntüle',
  Usage: 'Kullanım',
  'Usage & Quota': 'Kullanım ve kota',
  'Gemini Models': 'Gemini modelleri',
  'Gemini models': 'Gemini modelleri',
  'Claude and GPT models': 'Claude ve GPT modelleri',
  'Claude and GPT Models': 'Claude ve GPT modelleri',
  'Weekly limit': 'Haftalık sınır',
  'Weekly Limit': 'Haftalık sınır',
  '5h limit': '5 saat sınırı',
  '5-hour limit': '5 saatlik sınır',
  'Loading token usage...': 'Token kullanımı yükleniyor...',
  'Resets soon': 'Yakında sıfırlanır',
  'Resets in 2h 35m': '2 sa 35 dk içinde sıfırlanır',
  'Resets in < 1m': '< 1 dk içinde sıfırlanır',
  'Resets in < 1m.': '< 1 dk içinde sıfırlanır.',
  'Resets in <1m': '<1 dk içinde sıfırlanır',
  'Resets in <1m.': '<1 dk içinde sıfırlanır.',
  'Resets in less than a minute': 'Bir dakikadan kısa sürede sıfırlanır',
  'Resets in a few seconds': 'Birkaç saniye içinde sıfırlanır',
}

/** Exact Turkish chrome bases whose shortcut-suffixed form stays lowercase. */
const HOST_TR_HOTKEY_BASES: Readonly<Record<string, string>> = {
  'Select Project': 'Proje seç',
  'Select Model': 'Model seç',
}

interface HostPattern {
  readonly regex: RegExp
  readonly replacement: string | ((match: RegExpExecArray) => string | undefined)
  readonly modelPanelSafe?: boolean
}

interface UpstreamReversePattern {
  readonly regex: string
  readonly replacement: string
}

interface UpstreamReverseCrossNodeRule {
  readonly id: string
  readonly kind: 'testid-span-prefix' | 'element-sandwich' | 'trailing-period-after-ascii'
  readonly testid?: string
  readonly matchTrimmed?: readonly string[] | string
  readonly replacement?: string
  readonly leadTrimmed?: readonly string[]
  readonly tailTrimmed?: readonly string[]
  readonly leadReplacement?: string
  readonly tailReplacement?: string
}

const upstreamReverse = reversePatternsModule as unknown as {
  readonly REVERSE_EXACT_OVERRIDES: Readonly<Record<string, string>>
  readonly REVERSE_PATTERNS: readonly UpstreamReversePattern[]
  readonly REVERSE_CROSS_NODE_RULES: readonly UpstreamReverseCrossNodeRule[]
  readonly MODEL_PANEL_RULES: { readonly isSafeText: (text: string) => boolean }
}

/**
 * Channel 4 reverse restoration data is copied verbatim from the pinned
 * beta.10 `vendor/host-i18n/reverse-patterns.js`. Keeping the exported table
 * in a CJS data module makes future upstream hash refreshes auditable while
 * the Harness adapter owns DOM boundaries and rollback below.
 */
const HOST_EN_REVERSE_DICT = upstreamReverse.REVERSE_EXACT_OVERRIDES
const HOST_EN_REVERSE_PATTERNS: readonly HostPattern[] = upstreamReverse.REVERSE_PATTERNS.map(pattern => ({
  regex: new RegExp(pattern.regex),
  replacement: pattern.replacement,
}))
const HOST_REVERSE_CROSS_NODE_RULES = upstreamReverse.REVERSE_CROSS_NODE_RULES
const upstreamModelPanelSafeText = upstreamReverse.MODEL_PANEL_RULES.isSafeText

type HostLocaleCode = 'zh' | 'tr' | 'en'
type HostTranslationScope = 'general' | 'model-panel'

const HOST_MONTH_ZH: Readonly<Record<string, string>> = {
  Jan: '1月', Feb: '2月', Mar: '3月', Apr: '4月', May: '5月', Jun: '6月',
  Jul: '7月', Aug: '8月', Sep: '9月', Oct: '10月', Nov: '11月', Dec: '12月',
}
const HOST_MONTH_TR: Readonly<Record<string, string>> = {
  Jan: 'Jan', Feb: 'Feb', Mar: 'Mar', Apr: 'Apr', May: 'May', Jun: 'Jun',
  Jul: 'Jul', Aug: 'Aug', Sep: 'Sep', Oct: 'Oct', Nov: 'Nov', Dec: 'Dec',
}
const HOST_AMPM_ZH: Readonly<Record<string, string>> = { AM: '上午', PM: '下午' }
const HOST_AMPM_TR: Readonly<Record<string, string>> = { AM: 'ÖÖ', PM: 'ÖS' }

function lookupHostToken(
  table: Readonly<Record<string, string>>,
  token: string | undefined,
): string | undefined {
  return token !== undefined && Object.hasOwn(table, token) ? table[token] : undefined
}

function formatMonthDayRange(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const start = lookupHostToken(months, match[1])
  const end = lookupHostToken(months, match[3])
  if (start === undefined || end === undefined) return undefined
  return locale === 'zh'
    ? `${start} ${match[2]}日 - ${end} ${match[4]}日`
    : `${match[2]} ${start} - ${match[4]} ${end}`
}

function formatSameMonthRange(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const month = lookupHostToken(months, match[1])
  if (month === undefined) return undefined
  return locale === 'zh'
    ? `${month} ${match[2]}日 - ${match[3]}日`
    : `${match[2]} ${month} - ${match[3]}`
}

function formatFullDateTime(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  ampm: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const month = lookupHostToken(months, match[1])
  const day = match[2]
  const year = match[3]
  const time = match[4]
  const markerToken = match[5]
  if (month === undefined || !day || !year || !time) return undefined
  const marker = markerToken === undefined ? undefined : lookupHostToken(ampm, markerToken)
  if (markerToken !== undefined && marker === undefined) return undefined
  return locale === 'zh'
    ? `${year}年 ${month} ${day}日${marker === undefined ? '' : ` ${marker}`} ${time}`
    : `${day} ${month} ${year}, ${time}${marker === undefined ? '' : ` ${marker}`}`
}

function formatMonthDateTime(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  ampm: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const month = lookupHostToken(months, match[1])
  const day = match[2]
  const time = match[3]
  const markerToken = match[4]
  if (month === undefined || !day || !time) return undefined
  const marker = markerToken === undefined ? undefined : lookupHostToken(ampm, markerToken)
  if (markerToken !== undefined && marker === undefined) return undefined
  return locale === 'zh'
    ? `${month} ${day}日${marker === undefined ? '' : ` ${marker}`} ${time}`
    : `${day} ${month}, ${time}${marker === undefined ? '' : ` ${marker}`}`
}

function formatMonthYearDate(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const month = lookupHostToken(months, match[1])
  if (month === undefined) return undefined
  return locale === 'zh'
    ? `${match[3]}年 ${month} ${match[2]}日`
    : `${match[2]} ${month} ${match[3]}`
}

function formatMonthDay(
  match: RegExpExecArray,
  months: Readonly<Record<string, string>>,
  locale: HostLocaleCode,
): string | undefined {
  const month = lookupHostToken(months, match[1])
  if (month === undefined) return undefined
  return locale === 'zh' ? `${month} ${match[2]}日` : `${match[2]} ${month}`
}

function formatTimeWithAmPm(
  match: RegExpExecArray,
  ampm: Readonly<Record<string, string>>,
  markerFirst: boolean,
): string | undefined {
  const marker = lookupHostToken(ampm, markerFirst ? match[1] : match[2])
  const time = markerFirst ? match[2] : match[1]
  if (marker === undefined || !time) return undefined
  return markerFirst ? `${marker} ${time}` : `${time} ${marker}`
}

function applyHostPattern(trimmed: string, pattern: HostPattern): string | undefined {
  if (typeof pattern.replacement === 'string') {
    const next = trimmed.replace(pattern.regex, pattern.replacement)
    return next === trimmed ? undefined : next
  }
  const match = pattern.regex.exec(trimmed)
  if (match === null) return undefined
  const next = pattern.replacement(match)
  return next === undefined || next === trimmed ? undefined : next
}

function applyHostPatterns(
  trimmed: string,
  patterns: readonly HostPattern[],
  accepts: (pattern: HostPattern) => boolean = () => true,
): string | undefined {
  let current: string | undefined
  let firstMatchIndex = -1
  for (let index = 0; index < patterns.length; index += 1) {
    const pattern = patterns[index]
    if (pattern === undefined || !accepts(pattern)) continue
    const next = applyHostPattern(trimmed, pattern)
    if (next === undefined) continue
    current = next
    firstMatchIndex = index
    break
  }
  if (current === undefined) return undefined

  // Upstream applies the first matching rule, then scans once more so later
  // date/month and status rules can consume that result. If a replacement
  // changes the first character, upstream rebuckets candidates and resumes
  // after the matched rule, so earlier rules never see the new value.
  let index = current.charAt(0) === trimmed.charAt(0) ? 0 : firstMatchIndex + 1
  while (index < patterns.length) {
    const pattern = patterns[index]
    if (pattern === undefined || !accepts(pattern)) {
      index += 1
      continue
    }
    const previous = current
    const next = applyHostPattern(current, pattern)
    if (next !== undefined) {
      current = next
      if (current === '') break
      if (current.charAt(0) !== previous.charAt(0)) {
        index += 1
        continue
      }
    }
    index += 1
  }
  return current === trimmed ? undefined : current
}

/**
 * Narrow anchored chrome pattern set selected from beta.10 host-i18n:
 * - vendor/host-i18n/zh-CN.json / tr.json duration, relative-time, countdown,
 *   file/command, running-status, and turn/count pattern families
 * - vendor/host-i18n/reverse-patterns.js:57–410 for the same semantic families
 * Patterns match whole trimmed chrome units only; no prose or cross-node rules.
 */
const HOST_ZH_PATTERNS: readonly HostPattern[] = [
  { regex: /^Thinking(?:\.\.\.|…)$/, replacement: '正在思考…' },
  // Thought / Worked / Thinking durations
  { regex: /^Thought\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已思考 $1 小时 $2 分 $3 秒' },
  { regex: /^Thought\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '已思考 $1 小时 $2 分钟' },
  { regex: /^Thought\s+for\s+(\d+)\s*h$/, replacement: '已思考 $1 小时' },
  { regex: /^Thought\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已思考 $1 分 $2 秒' },
  { regex: /^Thought\s+for\s+(\d+)\s*m$/, replacement: '已思考 $1 分钟' },
  { regex: /^Thought\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已思考 $1 秒' },
  { regex: /^Thought\s+for\s+<\s*(\d+)\s*s$/, replacement: '已思考 <$1 秒' },
  { regex: /^Worked\s+for\s+<\s*(\d+)\s*s$/, replacement: '已运行 <$1 秒' },
  { regex: /^Worked\s+for\s+(\d+)\s*d\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '已工作 $1 天 $2 小时 $3 分钟' },
  { regex: /^Worked\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已运行 $1 小时 $2 分 $3 秒' },
  { regex: /^Worked\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '已运行 $1 小时 $2 分钟' },
  { regex: /^Worked\s+for\s+(\d+)\s*h$/, replacement: '已运行 $1 小时' },
  { regex: /^Worked\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已运行 $1 分 $2 秒' },
  { regex: /^Worked\s+for\s+(\d+)\s*m$/, replacement: '已运行 $1 分钟' },
  { regex: /^Worked\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '已运行 $1 秒' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '正在思考 $1 小时 $2 分 $3 秒' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '正在思考 $1 小时 $2 分钟' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h$/, replacement: '正在思考 $1 小时' },
  { regex: /^Thinking\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '正在思考 $1 分 $2 秒' },
  { regex: /^Thinking\s+for\s+(\d+)\s*m$/, replacement: '正在思考 $1 分钟' },
  { regex: /^Thinking\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '正在思考 $1 秒' },
  // Stopped / Timed status
  { regex: /^Stopped\s+after\s+(\d+)\s*d\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '在 $1 天 $2 小时 $3 分钟后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '在 $1 小时 $2 分 $3 秒后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '在 $1 小时 $2 分钟后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h$/, replacement: '在 $1 小时后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '在 $1 分 $2 秒后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s*m$/, replacement: '在 $1 分钟后停止' },
  { regex: /^Stopped\s+after\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '在 $1 秒后停止' },
  { regex: /^Stopped\s+after\s+(\d+)\s+steps?$/, replacement: '已在 $1 步后停止' },
  { regex: /^Timed\s+(\d+)\s+seconds?$/, replacement: '已计时 $1 秒' },
  { regex: /^Timed\s+(\d+)\s+minutes?$/, replacement: '已计时 $1 分钟' },
  // Relative timestamps
  { regex: /^(\d+)\s+seconds?\s+ago$/, replacement: '$1 秒前' },
  { regex: /^(\d+)\s+minutes?\s+ago$/, replacement: '$1 分钟前' },
  { regex: /^(\d+)\s+hours?\s+ago$/, replacement: '$1 小时前' },
  { regex: /^(\d+)\s+days?\s+ago$/, replacement: '$1 天前' },
  { regex: /^(\d+)\s+weeks?\s+ago$/, replacement: '$1 周前' },
  { regex: /^(\d+)\s+months?\s+ago$/, replacement: '$1 个月前' },
  { regex: /^(\d+)\s+years?\s+ago$/, replacement: '$1 年前' },
  { regex: /^(\d+)[sS]\s+ago$/, replacement: '$1 秒前' },
  { regex: /^(\d+)[mM]\s+ago$/, replacement: '$1 分钟前' },
  { regex: /^(\d+)[hH]\s+ago$/, replacement: '$1 小时前' },
  { regex: /^(\d+)[dD]\s+ago$/, replacement: '$1 天前' },
  // Dates, timestamps, AM/PM, and relative duration units
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})\s*[-–—]\s*([A-Z][a-z]{2})\s+(\d{1,2})$/,
    replacement: match => formatMonthDayRange(match, HOST_MONTH_ZH, 'zh'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})\s*[-–—]\s*(\d{1,2})$/,
    replacement: match => formatSameMonthRange(match, HOST_MONTH_ZH, 'zh'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4}),\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(AM|PM)?$/,
    replacement: match => formatFullDateTime(match, HOST_MONTH_ZH, HOST_AMPM_ZH, 'zh'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(AM|PM)?$/,
    replacement: match => formatMonthDateTime(match, HOST_MONTH_ZH, HOST_AMPM_ZH, 'zh'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})$/,
    replacement: match => formatMonthYearDate(match, HOST_MONTH_ZH, 'zh'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})$/,
    replacement: match => formatMonthDay(match, HOST_MONTH_ZH, 'zh'),
  },
  { regex: /^Saved at (\d{1,2}:\d{2}(?::\d{2})?)$/, replacement: '已于 $1 保存' },
  { regex: /^(\d+)\s+days?,\s*(\d+)\s+hours?$/, replacement: '$1 天 $2 小时' },
  { regex: /^(\d+)\s+hours?,\s*(\d+)\s+minutes?$/, replacement: '$1 小时 $2 分钟' },
  { regex: /^(\d+)\s+days?$/, replacement: '$1 天' },
  { regex: /^(\d+)\s+hours?$/, replacement: '$1 小时' },
  { regex: /^(\d+)\s+minutes?$/, replacement: '$1 分钟' },
  {
    regex: /^(AM|PM)\s+(\d{1,2}:\d{2}(?::\d{2})?)$/,
    replacement: match => formatTimeWithAmPm(match, HOST_AMPM_ZH, true),
  },
  {
    regex: /^(\d{1,2}:\d{2}(?::\d{2})?)\s+(AM|PM)$/,
    replacement: match => formatTimeWithAmPm(match, HOST_AMPM_ZH, false),
  },
  // Resets / Refreshes countdowns (preserve optional trailing punctuation)
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 天 $2 小时 $3 分钟后重置$4', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 天 $2 小时后重置$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 小时 $2 分钟后重置$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)[,\s]+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 分 $2 秒后重置$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)([。.]?)$/, replacement: '$1 天后重置$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 小时后重置$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 分钟后重置$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 秒后重置$2', modelPanelSafe: true },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 天 $2 小时 $3 分钟后重置刷新$4' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 天 $2 小时后重置刷新$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 小时 $2 分钟后重置刷新$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)[,\s]+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 分 $2 秒后重置刷新$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)([。.]?)$/, replacement: '$1 天后重置刷新$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 小时后重置刷新$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 分钟后重置刷新$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 秒后重置刷新$2' },
  // File / diff / command counts
  { regex: /^(\d+)\s+files?\s+changed$/, replacement: '$1 个文件已修改' },
  { regex: /^(\d+)\s+insertions?\(\+\)$/, replacement: '$1 行新增(+)' },
  { regex: /^(\d+)\s+deletions?\(-\)$/, replacement: '$1 行删除(-)' },
  { regex: /^Created\s+(\d+)\s+files?$/, replacement: '已创建 $1 个文件' },
  { regex: /^Modified\s+(\d+)\s+files?$/, replacement: '已修改 $1 个文件' },
  { regex: /^Explored\s+(\d+)\s+files?$/, replacement: '已探索 $1 个文件' },
  { regex: /^Ran\s+(\d+)\s+commands?$/, replacement: '已运行 $1 个命令' },
  // Running status and subagent / conversation counts
  { regex: /^Task\s+(\d+)\s+running$/, replacement: '正在运行任务 $1' },
  { regex: /^(\d+)\s+tasks?\s+running$/, replacement: '$1 个运行中的任务' },
  { regex: /^(\d+)\s+agents?\s+running$/, replacement: '$1 个运行中的智能体' },
  { regex: /^(\d+)\s+subagents?\s+running$/, replacement: '$1 个运行中的子智能体' },
  { regex: /^(\d+)\s+active\s+subagents?$/, replacement: '$1 个运行中的子智能体' },
  { regex: /^(\d+)\s+active\s+conversations?$/, replacement: '$1 个活跃会话' },
  { regex: /^\((\d+)\s+subagents?\)$/, replacement: '($1 个子智能体)' },
  { regex: /^(\d+)\s+subagents?$/, replacement: '$1 个子智能体' },
  // Steps, turns, selection, and collection chrome
  { regex: /^Step\s+(\d+)\s+of\s+(\d+)$/, replacement: '第 $1 步（共 $2 步）' },
  { regex: /^Turn\s+(\d+)\s+of\s+(\d+)$/, replacement: '第 $1 轮（共 $2 轮）' },
  { regex: /^(?:Turn|turn)\s+(\d+)$/, replacement: '第 $1 轮' },
  { regex: /^(\d+)\s+turns?$/, replacement: '$1 个轮次' },
  { regex: /^(\d+)\s+models?\s+selected$/, replacement: '已选择 $1 个模型' },
  { regex: /^(\d+)\s+selected$/, replacement: '已选 $1 项' },
  { regex: /^(\d+)\s+commits?\s+to\s+push$/, replacement: '$1 个待推送的提交' },
  { regex: /^(\d+)\s+commits?\s+to\s+pull$/, replacement: '$1 个待拉取的提交' },
  { regex: /^(\d+)\s+tools?\s+enabled$/, replacement: '已启用 $1 个工具' },
  { regex: /^(\d+)\s+tools?\s+disabled$/, replacement: '已禁用 $1 个工具' },
  // Breakdown / archive / read-state / quota chrome counts
  { regex: /^Show\s+(\d+)\s+breakdowns?$/, replacement: '显示 $1 项明细' },
  { regex: /^Hide\s+(\d+)\s+breakdowns?$/, replacement: '隐藏 $1 项明细' },
  { regex: /^(\d+)\s+archived\s+conversations?$/, replacement: '$1 个已归档会话' },
  { regex: /^Mark\s+all\s+(\d+)\s+conversations\s+as\s+read$/, replacement: '将全部 $1 个会话标记为已读' },
  { regex: /^Mark\s+(\d+)\s+conversations?\s+as\s+read$/, replacement: '将 $1 个会话标记为已读' },
  { regex: /^(\d+)\s+demoted$/, replacement: '$1 项已降级' },
  { regex: /^(\d+)\s+excluded$/, replacement: '$1 项已排除' },
  { regex: /^(\d+)\s+tools?\s+excluded$/, replacement: '已排除 $1 个工具' },
  { regex: /^(\d+)\s+tools?$/, replacement: '$1 个工具' },
  { regex: /^Show\s+(\d+)\s+More$/, replacement: '再显示 $1 项' },
  { regex: /^See\s+(\d+)\s+more\s+plugins$/, replacement: '再查看 $1 个插件' },
  { regex: /^See\s+(\d+)\s+more$/, replacement: '再查看 $1 项' },
  { regex: /^(\d+(?:\.\d+)?)%\s+left$/, replacement: '剩余 $1%', modelPanelSafe: true },
  { regex: /^(\d+)\s*h\s+rate\s+limit$/, replacement: '$1 小时速率限制', modelPanelSafe: true },
  { regex: /^(\d+)\s*d\s+rate\s+limit$/, replacement: '$1 天速率限制', modelPanelSafe: true },
  { regex: /^(\d+)\s*h\s+limit$/, replacement: '$1 小时限额', modelPanelSafe: true },
  { regex: /^(\d+)\s*d\s+limit$/, replacement: '$1 天限额', modelPanelSafe: true },
  { regex: /^(\d+)\s*m\s+limit$/, replacement: '$1 分钟限额', modelPanelSafe: true },
  { regex: /^(\d+)\s*s\s+limit$/, replacement: '$1 秒限额', modelPanelSafe: true },
  { regex: /^See all\s*\((\d+)\)$/, replacement: '查看全部 ($1)' },
  { regex: /^See all\s+(\d+)$/, replacement: '查看全部 $1 项' },
]

const HOST_TR_PATTERNS: readonly HostPattern[] = [
  { regex: /^Thinking(?:\.\.\.|…)$/, replacement: 'Düşünüyor…' },
  // Thought / Worked / Thinking durations
  { regex: /^Thought\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sa $2 dk $3 sn düşündü' },
  { regex: /^Thought\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 sa $2 dk düşündü' },
  { regex: /^Thought\s+for\s+(\d+)\s*h$/, replacement: '$1 sa düşündü' },
  { regex: /^Thought\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 dk $2 sn düşündü' },
  { regex: /^Thought\s+for\s+(\d+)\s*m$/, replacement: '$1 dk düşündü' },
  { regex: /^Thought\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sn düşündü' },
  { regex: /^Thought\s+for\s+<\s*(\d+)\s*s$/, replacement: '<$1 sn düşündü' },
  { regex: /^Worked\s+for\s+<\s*(\d+)\s*s$/, replacement: '<$1 sn çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*d\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 gün $2 sa $3 dk çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sa $2 dk $3 sn çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 sa $2 dk çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*h$/, replacement: '$1 sa çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 dk $2 sn çalıştı' },
  { regex: /^Worked\s+for\s+(\d+)\s*m$/, replacement: '$1 dk çalıştı' },
  { regex: /^Worked\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sn çalıştı' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sa $2 dk $3 sn düşünüyor' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 sa $2 dk düşünüyor' },
  { regex: /^Thinking\s+for\s+(\d+)\s*h$/, replacement: '$1 sa düşünüyor' },
  { regex: /^Thinking\s+for\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 dk $2 sn düşünüyor' },
  { regex: /^Thinking\s+for\s+(\d+)\s*m$/, replacement: '$1 dk düşünüyor' },
  { regex: /^Thinking\s+for\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sn düşünüyor' },
  // Stopped / Timed status
  { regex: /^Stopped\s+after\s+(\d+)\s*d\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 gün $2 sa $3 dk sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sa $2 dk $3 sn sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h\s+(\d+)\s*m$/, replacement: '$1 sa $2 dk sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s*h$/, replacement: '$1 sa sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s*m\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 dk $2 sn sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s*m$/, replacement: '$1 dk sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+(?:\.\d+)?)\s*s$/, replacement: '$1 sn sonra durdu' },
  { regex: /^Stopped\s+after\s+(\d+)\s+steps?$/, replacement: '$1 adımdan sonra durdu' },
  { regex: /^Timed\s+(\d+)\s+seconds?$/, replacement: '$1 sn sürdü' },
  { regex: /^Timed\s+(\d+)\s+minutes?$/, replacement: '$1 dk sürdü' },
  // Relative timestamps
  { regex: /^(\d+)\s+seconds?\s+ago$/, replacement: '$1 sn önce' },
  { regex: /^(\d+)\s+minutes?\s+ago$/, replacement: '$1 dk önce' },
  { regex: /^(\d+)\s+hours?\s+ago$/, replacement: '$1 sa önce' },
  { regex: /^(\d+)\s+days?\s+ago$/, replacement: '$1 gün önce' },
  { regex: /^(\d+)\s+weeks?\s+ago$/, replacement: '$1 hafta önce' },
  { regex: /^(\d+)\s+months?\s+ago$/, replacement: '$1 ay önce' },
  { regex: /^(\d+)\s+years?\s+ago$/, replacement: '$1 yıl önce' },
  { regex: /^(\d+)[sS]\s+ago$/, replacement: '$1 sn önce' },
  { regex: /^(\d+)[mM]\s+ago$/, replacement: '$1 dk önce' },
  { regex: /^(\d+)[hH]\s+ago$/, replacement: '$1 sa önce' },
  { regex: /^(\d+)[dD]\s+ago$/, replacement: '$1 gün önce' },
  // Dates, timestamps, AM/PM, and relative duration units
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})\s*[-–—]\s*([A-Z][a-z]{2})\s+(\d{1,2})$/,
    replacement: match => formatMonthDayRange(match, HOST_MONTH_TR, 'tr'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})\s*[-–—]\s*(\d{1,2})$/,
    replacement: match => formatSameMonthRange(match, HOST_MONTH_TR, 'tr'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4}),\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(AM|PM)?$/,
    replacement: match => formatFullDateTime(match, HOST_MONTH_TR, HOST_AMPM_TR, 'tr'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*(AM|PM)?$/,
    replacement: match => formatMonthDateTime(match, HOST_MONTH_TR, HOST_AMPM_TR, 'tr'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})$/,
    replacement: match => formatMonthYearDate(match, HOST_MONTH_TR, 'tr'),
  },
  {
    regex: /^([A-Z][a-z]{2})\s+(\d{1,2})$/,
    replacement: match => formatMonthDay(match, HOST_MONTH_TR, 'tr'),
  },
  { regex: /^Saved at (\d{1,2}:\d{2}(?::\d{2})?)$/, replacement: '$1 kaydedildi' },
  { regex: /^(\d+)\s+days?,\s*(\d+)\s+hours?$/, replacement: '$1 gün $2 sa' },
  { regex: /^(\d+)\s+hours?,\s*(\d+)\s+minutes?$/, replacement: '$1 sa $2 dk' },
  { regex: /^(\d+)\s+days?$/, replacement: '$1 gün' },
  { regex: /^(\d+)\s+hours?$/, replacement: '$1 sa' },
  { regex: /^(\d+)\s+minutes?$/, replacement: '$1 dk' },
  {
    regex: /^(AM|PM)\s+(\d{1,2}:\d{2}(?::\d{2})?)$/,
    replacement: match => formatTimeWithAmPm(match, HOST_AMPM_TR, true),
  },
  {
    regex: /^(\d{1,2}:\d{2}(?::\d{2})?)\s+(AM|PM)$/,
    replacement: match => formatTimeWithAmPm(match, HOST_AMPM_TR, false),
  },
  // Resets / Refreshes countdowns (preserve optional trailing punctuation)
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 gün $2 sa $3 dk sonra sıfırlanır$4', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 gün $2 sa sonra sıfırlanır$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 sa $2 dk sonra sıfırlanır$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)[,\s]+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 dk $2 sn sonra sıfırlanır$3', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:d|days?)([。.]?)$/, replacement: '$1 gün sonra sıfırlanır$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 sa sonra sıfırlanır$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 dk sonra sıfırlanır$2', modelPanelSafe: true },
  { regex: /^[Rr]esets?\s+in\s+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 sn sonra sıfırlanır$2', modelPanelSafe: true },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 gün $2 sa $3 dk sonra yenilenir$4' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)[,\s]+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 gün $2 sa sonra yenilenir$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:h|hours?)[,\s]+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 sa $2 dk sonra yenilenir$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)[,\s]+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 dk $2 sn sonra yenilenir$3' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:d|days?)([。.]?)$/, replacement: '$1 gün sonra yenilenir$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:h|hours?)([。.]?)$/, replacement: '$1 sa sonra yenilenir$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:m|mins?|minutes?)([。.]?)$/, replacement: '$1 dk sonra yenilenir$2' },
  { regex: /^[Rr]efresh(?:es)?\s+in\s+(\d+)\s*(?:s|secs?|seconds?)([。.]?)$/, replacement: '$1 sn sonra yenilenir$2' },
  // File / diff / command counts
  { regex: /^(\d+)\s+files?\s+changed$/, replacement: '$1 dosya değişti' },
  { regex: /^(\d+)\s+insertions?\(\+\)$/, replacement: '$1 ekleme (+)' },
  { regex: /^(\d+)\s+deletions?\(-\)$/, replacement: '$1 silme (-)' },
  { regex: /^Created\s+(\d+)\s+files?$/, replacement: '$1 dosya oluşturuldu' },
  { regex: /^Modified\s+(\d+)\s+files?$/, replacement: '$1 dosya değiştirildi' },
  { regex: /^Explored\s+(\d+)\s+files?$/, replacement: '$1 dosya incelendi' },
  { regex: /^Ran\s+(\d+)\s+commands?$/, replacement: '$1 komut çalıştırıldı' },
  // Running status and subagent / conversation counts
  { regex: /^Task\s+(\d+)\s+running$/, replacement: 'Görev $1 çalışıyor' },
  { regex: /^(\d+)\s+tasks?\s+running$/, replacement: '$1 görev çalışıyor' },
  { regex: /^(\d+)\s+agents?\s+running$/, replacement: '$1 ajan çalışıyor' },
  { regex: /^(\d+)\s+subagents?\s+running$/, replacement: '$1 alt ajan çalışıyor' },
  { regex: /^(\d+)\s+active\s+subagents?$/, replacement: '$1 etkin alt ajan' },
  { regex: /^(\d+)\s+active\s+conversations?$/, replacement: '$1 etkin sohbet' },
  { regex: /^\((\d+)\s+subagents?\)$/, replacement: '($1 alt ajan)' },
  { regex: /^(\d+)\s+subagents?$/, replacement: '$1 alt ajan' },
  // Steps, turns, selection, and collection chrome
  { regex: /^Step\s+(\d+)\s+of\s+(\d+)$/, replacement: 'Adım $1 / $2' },
  { regex: /^Turn\s+(\d+)\s+of\s+(\d+)$/, replacement: 'Tur $1 / $2' },
  { regex: /^(?:Turn|turn)\s+(\d+)$/, replacement: 'Tur $1' },
  { regex: /^(\d+)\s+turns?$/, replacement: '$1 tur' },
  { regex: /^(\d+)\s+models?\s+selected$/, replacement: '$1 model seçildi' },
  { regex: /^(\d+)\s+selected$/, replacement: '$1 seçili' },
  { regex: /^(\d+)\s+commits?\s+to\s+push$/, replacement: '$1 commit gönderilecek' },
  { regex: /^(\d+)\s+commits?\s+to\s+pull$/, replacement: '$1 commit çekilecek' },
  { regex: /^(\d+)\s+tools?\s+enabled$/, replacement: '$1 araç etkin' },
  { regex: /^(\d+)\s+tools?\s+disabled$/, replacement: '$1 araç devre dışı' },
  // Breakdown / archive / read-state / quota chrome counts
  { regex: /^Show\s+(\d+)\s+breakdowns?$/, replacement: '$1 ayrıntısını göster' },
  { regex: /^Hide\s+(\d+)\s+breakdowns?$/, replacement: '$1 ayrıntısını gizle' },
  { regex: /^(\d+)\s+archived\s+conversations?$/, replacement: '$1 arşivlenmiş sohbet' },
  { regex: /^Mark\s+all\s+(\d+)\s+conversations\s+as\s+read$/, replacement: 'Tüm $1 sohbeti okundu olarak işaretle' },
  { regex: /^Mark\s+(\d+)\s+conversations?\s+as\s+read$/, replacement: '$1 sohbeti okundu olarak işaretle' },
  { regex: /^(\d+)\s+demoted$/, replacement: '$1 öğe düşürüldü' },
  { regex: /^(\d+)\s+excluded$/, replacement: '$1 öğe hariç tutuldu' },
  { regex: /^(\d+)\s+tools?\s+excluded$/, replacement: '$1 araç hariç tutuldu' },
  { regex: /^(\d+)\s+tools?$/, replacement: '$1 araç' },
  { regex: /^Show\s+(\d+)\s+More$/, replacement: '$1 tane daha göster' },
  { regex: /^See\s+(\d+)\s+more\s+plugins$/, replacement: '$1 eklenti daha gör' },
  { regex: /^See\s+(\d+)\s+more$/, replacement: '$1 tane daha gör' },
  { regex: /^(\d+(?:\.\d+)?)%\s+left$/, replacement: '%$1 kaldı', modelPanelSafe: true },
  { regex: /^(\d+)\s*h\s+rate\s+limit$/, replacement: '$1 sa hız sınırı', modelPanelSafe: true },
  { regex: /^(\d+)\s*d\s+rate\s+limit$/, replacement: '$1 gün hız sınırı', modelPanelSafe: true },
  { regex: /^(\d+)\s*h\s+limit$/, replacement: '$1 sa limit', modelPanelSafe: true },
  { regex: /^(\d+)\s*d\s+limit$/, replacement: '$1 gün limit', modelPanelSafe: true },
  { regex: /^(\d+)\s*m\s+limit$/, replacement: '$1 dk limit', modelPanelSafe: true },
  { regex: /^(\d+)\s*s\s+limit$/, replacement: '$1 sn limit', modelPanelSafe: true },
  { regex: /^See all\s*\((\d+)\)$/, replacement: 'Tümünü gör ($1)' },
  { regex: /^See all\s+(\d+)$/, replacement: 'Tüm $1 öğeyi gör' },
]

function normalizeHostLocaleHint(candidate?: string): string {
  return candidate?.trim().toLowerCase().replace(/_/g, '-').split(/[.@]/)[0] ?? ''
}

function hostLocaleDictionary(locale: string): Readonly<Record<string, string>> | undefined {
  if (
    locale === 'tr' ||
    locale.startsWith('tr-') ||
    locale === 'turkish' ||
    locale === 'türkçe' ||
    locale === 'turkce'
  ) {
    return HOST_TR_DICT
  }
  if (
    locale === 'zh' ||
    locale === 'yue' ||
    locale.startsWith('yue-') ||
    locale === 'zh-yue' ||
    locale.startsWith('zh-yue-') ||
    locale.includes('cantonese') ||
    /^zh-(?:cn|hans|sg)(?:-|$)/.test(locale)
  ) {
    return HOST_ZH_DICT
  }
  return undefined
}

interface ConflictRecord {
  timestamps: number[]
}

interface HostChromeDetection {
  readonly hit: boolean
  readonly sampled: number
  readonly zhCount: number
  readonly anchorHits: number
  readonly ratio: number
}

/** Non-invasive Host UI zh-CN localizer with WeakMap rollback & circuit breaker. */
export class HostI18nRuntime {
  private readonly textSnapshots = new WeakMap<Text, string>()
  private readonly attrSnapshots = new WeakMap<Element, Map<string, string>>()
  private readonly appliedTextValues = new WeakMap<Text, string>()
  private readonly appliedAttrValues = new WeakMap<Element, Map<string, string>>()
  private readonly conflictMap = new WeakMap<Node, ConflictRecord>()
  private readonly exemptNodes = new WeakSet<Node>()
  private readonly trackedTextNodes = new Set<Text>()
  private readonly trackedElements = new Set<Element>()
  private readonly textScopes = new WeakMap<Text, HostTranslationScope>()
  private readonly elementScopes = new WeakMap<Element, HostTranslationScope>()
  private globalConflictNodes = new Map<Node, number>()

  private domSubscription: PrismDomSubscription | null = null
  private activeDictionary: Readonly<Record<string, string>> = HOST_ZH_DICT
  private activePatterns: readonly HostPattern[] = HOST_ZH_PATTERNS
  private activeLocale: HostLocaleCode = 'zh'
  private configuredMode: PrismHostLocalization = 'off'
  private selfMutating = false
  private active = false
  private yieldedReason: string | null = null
  private delayTimer1: ReturnType<typeof setTimeout> | null = null
  private delayTimer2: ReturnType<typeof setTimeout> | null = null
  private destroyed = false
  private readonly pendingAdded = new Set<Element>()
  private addedWork: AbortController | undefined

  /**
   * @param doc - Target Document instance.
   * @param observeDom - Shared owner subscription; standalone instances observe locally.
   */
  /* v8 ignore next -- SSR default document guard */
  constructor(
    private readonly doc: Document | undefined = typeof document === 'undefined' ? undefined : document,
    private readonly observeDom?: PrismDomSubscribe,
    private readonly tasks?: Pick<import('./dom-tasks.ts').PrismDomTasks, 'runChunked'>,
  ) {}

  /**
   * Read the reason why the runtime yielded, or `null` if active/idle.
   * @returns Yield reason string or `null`.
   */
  getYieldReason(): string | null {
    return this.yieldedReason
  }

  /**
   * Check whether host localization is currently applied.
   * @returns True when active.
   */
  isActive(): boolean {
    return this.active
  }

  /**
   * Re-evaluate mode (`'auto' | 'on' | 'off'`) against host locale and external plugins.
   * @param mode - Configured `hostLocalization` mode.
   * @param hostLocale - Host locale hint (e.g. `'zh'` or `'en'`).
   */
  configure(mode: PrismHostLocalization, hostLocale?: string): void {
    if (this.destroyed || this.doc === undefined) return
    this.configuredMode = mode
    const localeDictionary = this.resolveHostDictionary(hostLocale)
    const reverseMode = mode === 'off'
    const shouldActivate = reverseMode || mode === 'on' || (mode === 'auto' && localeDictionary !== undefined)

    if (!shouldActivate) {
      this.deactivate()
      return
    }
    const nextDictionary = reverseMode ? HOST_EN_REVERSE_DICT : localeDictionary ?? HOST_ZH_DICT
    const nextPatterns = reverseMode
      ? HOST_EN_REVERSE_PATTERNS
      : localeDictionary === HOST_TR_DICT ? HOST_TR_PATTERNS : HOST_ZH_PATTERNS
    const nextLocale: HostLocaleCode = reverseMode ? 'en' : localeDictionary === HOST_TR_DICT ? 'tr' : 'zh'
    if (this.active && (this.activeDictionary !== nextDictionary || this.activePatterns !== nextPatterns)) {
      this.deactivate()
    }
    this.activeDictionary = nextDictionary
    this.activePatterns = nextPatterns
    this.activeLocale = nextLocale
    // Reverse mode intentionally restores Chinese chrome regardless of which
    // external localizer produced it. Forward modes yield to another owner.
    if (!reverseMode && this.hasExternalMarker()) {
      this.yieldAndRollback('external-plugin-marker')
      return
    }
    if (mode === 'auto' && nextDictionary === HOST_ZH_DICT && this.detectExistingZhChrome(this.doc).hit) {
      this.yieldAndRollback('host-already-localized')
      return
    }
    /* v8 ignore next -- idempotent re-configure while already active */
    if (!this.active) {
      this.activate(this.doc)
    }
  }

  /**
   * Apply translation pass over an explicit root element (or `document.body`).
   * @param root - Root element to localize.
   * @returns Number of text/attribute entries translated.
   */
  translateSubtree(root?: Element): number {
    if (!this.active || this.destroyed || this.doc === undefined) return 0
    const container = root ?? this.doc.body
    if (this.isPrunedContainer(container) && !this.isSafePlaceholderControl(container)) return 0

    let count = 0
    this.selfMutating = true
    try {
      if (this.activeLocale === 'en') count += this.translateReverseCrossNodeRules(container)
      const walker = this.doc.createTreeWalker(container, 5 /* SHOW_ELEMENT | SHOW_TEXT */, {
        acceptNode: node => {
          if (node.nodeType !== 1) return 1
          const el = node as Element
          if (this.isSafePlaceholderControl(el)) return 1
          return this.isPrunedContainer(el) ? 2 : 1
        },
      })
      let node: Node | null = walker.currentNode
      while (node !== null) {
        if (node.nodeType === 1) {
          const el = node as Element
          if (this.isSafePlaceholderControl(el) && !this.exemptNodes.has(el)) {
            count += this.translatePlaceholder(el)
          } else if (this.isTranslatableTarget(el) && !this.exemptNodes.has(el)) {
            count += this.translateElementAttrs(el)
          }
        } else {
          const textNode = node as Text
          const parent = textNode.parentElement
          if (parent !== null && this.isTranslatableTarget(parent) && !this.exemptNodes.has(textNode)) {
            if (this.translateTextNode(textNode)) count += 1
          }
        }
        node = walker.nextNode()
      }
    } finally {
      this.selfMutating = false
    }
    return count
  }

  /**
   * Restore the three declarative cross-TextNode templates exported by beta.10
   * `REVERSE_CROSS_NODE_RULES`. Each mutation still uses the same per-node
   * snapshot and conflict bookkeeping as ordinary reverse translation, so
   * `destroy()` restores the exact Chinese source nodes.
   */
  private translateReverseCrossNodeRules(container: Element): number {
    let changed = 0
    const directText = (node: Node): Text | undefined => (
      node.nodeType === 3 ? node as Text : undefined
    )

    for (const rule of HOST_REVERSE_CROSS_NODE_RULES) {
      if (rule.kind === 'testid-span-prefix' && rule.testid && rule.matchTrimmed && rule.replacement) {
        const matches = rule.matchTrimmed
        const scopes = container.matches(`[data-testid="${rule.testid}"]`)
          ? [container]
          : [...container.querySelectorAll(`[data-testid="${rule.testid}"]`)]
        for (const scope of scopes) {
          if (!this.isTranslatableTarget(scope)) continue
          for (const child of scope.childNodes) {
            const nested = child.nodeType === 1 ? (child as Element).firstChild : null
            const text = directText(child) ?? (nested ? directText(nested) : undefined)
            const trimmed = text?.data.trim()
            if (text && trimmed && matches.includes(trimmed) && this.writeTextValue(text, rule.replacement)) changed += 1
          }
        }
        continue
      }

      if (rule.kind === 'element-sandwich' && rule.leadTrimmed && rule.tailTrimmed &&
        rule.leadReplacement && rule.tailReplacement) {
        const leads = rule.leadTrimmed
        const tails = rule.tailTrimmed
        const walker = this.doc?.createTreeWalker(container, 4 /* SHOW_TEXT */)
        let node = walker?.nextNode() ?? null
        while (node !== null) {
          const text = node as Text
          const parent = text.parentElement
          if (parent && this.isTranslatableTarget(parent) && leads.includes(text.data.trim())) {
            let sawElement = false
            let tail: Text | undefined
            for (const sibling of parent.childNodes) {
              if (sibling === text) continue
              if (sibling.nodeType === 1) {
                if (sawElement || parent.firstChild === text || sibling.previousSibling === text) sawElement = true
              } else {
                const candidate = directText(sibling)
                if (candidate && tails.includes(candidate.data.trim())) {
                  tail = candidate
                  break
                }
              }
            }
            if (sawElement && tail) {
              if (this.writeTextValue(text, rule.leadReplacement.trimEnd())) changed += 1
              if (this.writeTextValue(tail, rule.tailReplacement)) changed += 1
            }
          }
          node = walker?.nextNode() ?? null
        }
        continue
      }

      if (rule.kind === 'trailing-period-after-ascii' && rule.replacement) {
        const walker = this.doc?.createTreeWalker(container, 4 /* SHOW_TEXT */)
        let node = walker?.nextNode() ?? null
        while (node !== null) {
          const text = node as Text
          const previous = text.previousSibling
          const before = previous?.textContent?.trimEnd() ?? ''
          if (
            text.data.trim() === '。'
            && /[A-Za-z0-9]$/.test(before)
            && text.parentElement
            && this.isTranslatableTarget(text.parentElement)
            && this.writeTextValue(text, rule.replacement)
          ) {
            changed += 1
          }
          node = walker?.nextNode() ?? null
        }
      }
    }
    return changed
  }

  /** Restore every translated text node & attribute from `WeakMap` snapshots and stop observing. */
  deactivate(): void {
    this.active = false
    this.stopObserver()
    this.clearDelayTimers()
    this.restoreAll()
  }

  /** Permanently destroy the runtime and restore all original host strings. */
  destroy(): void {
    this.destroyed = true
    this.deactivate()
  }

  private activate(doc: Document): void {
    this.active = true
    this.yieldedReason = null
    this.translateSubtree(doc.body)
    this.startObserver(doc)

    // Layer 2b delayed external-plugin and bounded Harness chrome rechecks.
    this.clearDelayTimers()
    this.delayTimer1 = setTimeout(() => {
      this.delayTimer1 = null
      if (!this.active) return
      if (this.activeLocale !== 'en' && this.hasExternalMarker()) {
        this.yieldAndRollback('delayed-external-450ms')
        return
      }
      if (
        this.configuredMode === 'auto'
        && this.activeDictionary === HOST_ZH_DICT
        && this.detectExistingZhChrome(doc).hit
      ) {
        this.yieldAndRollback('delayed-host-localized-450ms')
      }
    }, 450)
    this.delayTimer2 = setTimeout(() => {
      this.delayTimer2 = null
      /* v8 ignore next -- second delayed check runs when 450ms did not yield */
      if (!this.active) return
      if (this.activeLocale !== 'en' && this.hasExternalMarker()) {
        this.yieldAndRollback('delayed-external-1150ms')
        return
      }
      if (
        this.configuredMode === 'auto'
        && this.activeDictionary === HOST_ZH_DICT
        && this.detectExistingZhChrome(doc).hit
      ) {
        this.yieldAndRollback('delayed-host-localized-1150ms')
      }
    }, 1150)
  }

  private yieldAndRollback(reason: string): void {
    this.yieldedReason = reason
    this.deactivate()
  }

  private startObserver(doc: Document): void {
    if (this.observeDom === undefined && typeof MutationObserver === 'undefined') return
    this.stopObserver()
    const subscribe = this.observeDom ?? createPrismDomObserver(doc).subscribe
    this.domSubscription = subscribe([{ target: doc.body, options: {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [...TRANSLATABLE_ATTRS],
    } }], (records) => {
      /* v8 ignore next -- observer disconnects synchronously on deactivate() */
      if (!this.active || this.destroyed || this.selfMutating) return
      if (records.some(record => record.type === 'childList' && record.removedNodes.length > 0)) this.releaseDetached()
      // Keep single native edits synchronous. Yield only for bulk additions,
      // where one browser delivery may contain many independently mounted roots.
      const collect = this.tasks && (this.addedWork || records.reduce(
        (count, record) => count + (record.type === 'childList' ? record.addedNodes.length : 0), 0,
      ) > 24) ? new Set<Element>() : undefined
      const now = Date.now()
      for (const rec of records) {
        if (isTranscriptTextChurn(rec)) continue
        if (!rec.target.isConnected) continue
        if (rec.type === 'characterData') {
          const tn = rec.target as Text
          const applied = this.appliedTextValues.get(tn)
          if (applied !== undefined && tn.data !== applied && !this.exemptNodes.has(tn)) {
            if (this.isConflictingNativeValue(tn.data, this.textSnapshots.get(tn))) {
              if (this.recordConflict(tn, now)) return
            } else {
              this.clearConflict(tn)
            }
          }
          const parent = tn.parentElement
          /* v8 ignore next -- text nodes inside ignored/exempt containers are skipped */
          if (parent !== null && this.isTranslatableTarget(parent) && !this.exemptNodes.has(tn)) {
            this.selfMutating = true
            try {
              if (this.activeLocale === 'en') this.translateReverseCrossNodeRules(parent)
              this.translateTextNode(tn)
            } finally {
              this.selfMutating = false
            }
          }
        } else if (rec.type === 'attributes' && rec.attributeName !== null) {
          const el = rec.target as Element
          const attr = rec.attributeName
          const placeholderControl = this.isSafePlaceholderControl(el)
          if (placeholderControl && attr !== 'placeholder') continue
          const appliedAttr = this.appliedAttrValues.get(el)?.get(attr)
          const currentAttr = el.getAttribute(attr)
          if (appliedAttr !== undefined && currentAttr !== appliedAttr && !this.exemptNodes.has(el)) {
            if (this.isConflictingNativeValue(currentAttr, this.attrSnapshots.get(el)?.get(attr))) {
              /* v8 ignore next -- single-attr exempt check vs multi-node breaker */
              if (this.recordConflict(el, now)) return
            } else {
              this.clearConflict(el)
            }
          }
          if (placeholderControl && !this.exemptNodes.has(el)) {
            this.selfMutating = true
            try { this.translatePlaceholder(el) }
            finally { this.selfMutating = false }
          } else if (this.isTranslatableTarget(el) && !this.exemptNodes.has(el)) {
            this.selfMutating = true
            try { this.translateElementAttrs(el) }
            finally { this.selfMutating = false }
          }
        } else {
          for (const added of rec.addedNodes) {
            if (!added.isConnected) continue
            if (added.nodeType === 1) {
              if (collect) collect.add(added as Element)
              else this.translateSubtree(added as Element)
            } else {
              const tn = added as Text
              const parent = tn.parentElement
              if (added.nodeType === 3 && parent !== null && this.isTranslatableTarget(parent) && !this.exemptNodes.has(tn)) {
                this.selfMutating = true
                try {
                  if (this.activeLocale === 'en') this.translateReverseCrossNodeRules(parent)
                  this.translateTextNode(tn)
                } finally {
                  this.selfMutating = false
                }
              }
            }
          }
        }
      }
      if (collect?.size) this.queueAdded(collect)
    })
  }

  private queueAdded(elements: ReadonlySet<Element>): void {
    const tasks = this.tasks
    if (!tasks || !this.active) return
    for (const element of elements) this.pendingAdded.add(element)
    if (this.addedWork) return
    const controller = new AbortController()
    this.addedWork = controller
    const drain = async () => {
      try {
        while (this.pendingAdded.size && !controller.signal.aborted) {
          const batch = [...this.pendingAdded]
          this.pendingAdded.clear()
          await tasks.runChunked(batch, element => {
            if (element.isConnected) this.translateSubtree(element)
          }, { signal: controller.signal })
        }
      } finally {
        if (this.addedWork === controller) this.addedWork = undefined
      }
    }
    void drain().catch(error => console.error('[Prism] Host localization batch failed.', error))
  }

  private stopObserver(): void {
    this.addedWork?.abort()
    this.addedWork = undefined
    this.pendingAdded.clear()
    this.domSubscription?.unsubscribe()
    this.domSubscription = null
  }

  private clearDelayTimers(): void {
    if (this.delayTimer1 !== null) {
      clearTimeout(this.delayTimer1)
      this.delayTimer1 = null
    }
    if (this.delayTimer2 !== null) {
      clearTimeout(this.delayTimer2)
      this.delayTimer2 = null
    }
  }

  private recordConflict(node: Node, now: number): boolean {
    const rec = this.conflictMap.get(node) ?? { timestamps: [] }
    rec.timestamps = rec.timestamps.filter(ts => now - ts <= CONFLICT_WINDOW_MS)
    rec.timestamps.push(now)
    this.conflictMap.set(node, rec)

    if (rec.timestamps.length >= NODE_CONFLICT_THRESHOLD) {
      this.exemptNodes.add(node)
    }

    if (rec.timestamps.length >= 2) {
      this.globalConflictNodes.set(node, now)
      for (const [k, ts] of this.globalConflictNodes) {
        if (now - ts > CONFLICT_WINDOW_MS) {
          this.globalConflictNodes.delete(k)
        }
      }
      if (this.globalConflictNodes.size >= GLOBAL_CONFLICT_NODE_THRESHOLD) {
        this.yieldAndRollback('conflict-breaker')
        return true
      }
    }
    return false
  }

  private isConflictingNativeValue(current: string | null, original: string | undefined): boolean {
    if (current === null || original === undefined) return false
    if (current === original) return true
    return !ZH_CHAR_RE.test(original) && ZH_CHAR_RE.test(current)
  }

  private clearConflict(node: Node): void {
    this.conflictMap.delete(node)
    this.globalConflictNodes.delete(node)
  }

  private translationScopeFor(el: Element): HostTranslationScope {
    return el.closest(HOST_MODEL_PANEL_SCOPE_SELECTOR) !== null ? 'model-panel' : 'general'
  }

  private lookupTranslation(
    raw: string,
    scope: HostTranslationScope = 'general',
  ): string | undefined {
    if (raw.length > MAX_TRANSLATION_UNIT_LENGTH) return undefined
    const trimmed = raw.replace(/\s+/g, ' ').trim()
    if (!trimmed) return undefined
    if (scope === 'model-panel') return this.lookupModelPanelTranslation(trimmed)
    if (Object.hasOwn(this.activeDictionary, trimmed)) {
      const exact = this.activeDictionary[trimmed]
      return exact === trimmed ? undefined : exact
    }
    const punctuated = this.lookupPunctuatedExact(trimmed)
    if (punctuated !== undefined) return punctuated
    const hotkey = this.lookupHotkeySuffix(trimmed)
    if (hotkey !== undefined) return hotkey
    const patternHaystack = this.activeLocale === 'en' ? ZH_CHAR_RE.test(trimmed) : EN_ALPHA_RE.test(trimmed)
    if (!patternHaystack) return undefined
    return applyHostPatterns(trimmed, this.activePatterns)
  }

  /**
   * Narrow model-panel allowlist adapted from beta.10 MODEL_PANEL_RULES
   * (reverse-patterns.js:556–630). No fallback to the global dictionary keeps
   * model names, effort values, and generic actions untouched.
   */
  private lookupModelPanelTranslation(trimmed: string): string | undefined {
    if (trimmed.length > MODEL_PANEL_MAX_LENGTH) return undefined
    if (this.activeLocale === 'en') {
      if (!upstreamModelPanelSafeText(trimmed)) return undefined
      if (Object.hasOwn(HOST_EN_REVERSE_DICT, trimmed)) {
        const exact = HOST_EN_REVERSE_DICT[trimmed]
        return exact === trimmed ? undefined : exact
      }
      if (!ZH_CHAR_RE.test(trimmed)) return undefined
      return applyHostPatterns(trimmed, HOST_EN_REVERSE_PATTERNS)
    }
    const dictionary = this.activeLocale === 'tr'
      ? HOST_MODEL_PANEL_TR_DICT
      : HOST_MODEL_PANEL_ZH_DICT
    if (Object.hasOwn(dictionary, trimmed)) {
      const exact = dictionary[trimmed]
      return exact === trimmed ? undefined : exact
    }
    if (!EN_ALPHA_RE.test(trimmed)) return undefined
    return applyHostPatterns(trimmed, this.activePatterns, pattern => pattern.modelPanelSafe === true)
  }

  /**
   * Bounded punctuation-suffix handling for exact chrome labels adapted from
   * beta.10 host-i18n-runtime.js:1305–1308. Keeps Turkish ASCII colons.
   */
  private lookupPunctuatedExact(trimmed: string): string | undefined {
    const match = /^([\w\s\-/]+)([:：…。.？?!！]+)$/.exec(trimmed)
    if (match === null) return undefined
    const base = match[1]?.trim()
    const punctuation = match[2]
    if (!base || punctuation === undefined || !Object.hasOwn(this.activeDictionary, base)) {
      return undefined
    }
    const exact = this.activeDictionary[base]
    if (exact === base) return undefined
    const mapped = punctuation === ':' && this.activeDictionary === HOST_ZH_DICT ? '：' : punctuation
    return `${exact}${mapped}`
  }

  /**
   * Bounded hotkey-suffix handling adapted from
   * beta.10 host-i18n-runtime.js:1309–1314. Only an exact chrome base is
   * localized; the shortcut suffix is preserved verbatim.
   */
  private lookupHotkeySuffix(trimmed: string): string | undefined {
    if (!trimmed.includes('+')) return undefined
    const match = /(\((?:Ctrl|Cmd|Alt|Shift)\+[^\s)]+\)|\b(?:Ctrl|Cmd|Alt|Shift)\+[\w;:,\/+\-]+)$/i.exec(trimmed)
    if (match === null || match.index <= 0) return undefined
    const suffix = match[1]
    const base = trimmed.slice(0, match.index).trim()
    if (
      !suffix
      || !base
      || !/^[\w\s\-/]+$/.test(base)
      || !Object.hasOwn(this.activeDictionary, base)
    ) {
      return undefined
    }
    // Upstream's Turkish `Select Project/Model` patterns only lowercase the
    // base for bare shortcut suffixes; parenthesized suffixes use the exact
    // dictionary casing (`Proje Seç (Ctrl+K)`).
    const useBareTurkishBase = !suffix.startsWith('(')
      && this.activeDictionary === HOST_TR_DICT
      && Object.hasOwn(HOST_TR_HOTKEY_BASES, base)
    const exact = useBareTurkishBase ? HOST_TR_HOTKEY_BASES[base] : this.activeDictionary[base]
    if (exact === undefined || exact === base) return undefined
    return `${exact} ${suffix.trim()}`
  }

  private translateTextNode(node: Text): boolean {
    const parent = node.parentElement
    const scope: HostTranslationScope = parent === null ? 'general' : this.translationScopeFor(parent)
    if (this.textScopes.has(node) && this.textScopes.get(node) !== scope) {
      this.releaseText(node)
    }
    const raw = node.data
    // Observer delivery is asynchronous: a synchronous self-mutation flag alone
    // cannot suppress the records produced by the previous translation pass.
    const applied = this.appliedTextValues.get(node)
    if (raw === applied) return false
    const trimmed = raw.trim()
    if (trimmed.length === 0) return false
    const translated = this.lookupTranslation(raw, scope)
    if (translated === undefined) {
      // Native chrome replaced our localized value with text we do not own.
      if (applied !== undefined) this.releaseText(node)
      return false
    }

    return this.writeTextValue(node, translated)
  }

  private writeTextValue(node: Text, translated: string): boolean {
    const raw = node.data
    const trimmed = raw.trim()
    if (trimmed.length === 0 || translated === trimmed) return false
    const parent = node.parentElement
    const scope: HostTranslationScope = parent === null ? 'general' : this.translationScopeFor(parent)
    const applied = this.appliedTextValues.get(node)
    if (!this.textSnapshots.has(node) || raw !== applied) {
      this.textSnapshots.set(node, raw)
      this.trackedTextNodes.add(node)
    }
    const lead = raw.slice(0, raw.indexOf(trimmed))
    const trail = raw.slice(raw.indexOf(trimmed) + trimmed.length)
    const nextVal = `${lead}${translated}${trail}`
    /* v8 ignore next -- translated string differs from raw unless identical */
    if (node.data !== nextVal) {
      node.data = nextVal
    }
    this.appliedTextValues.set(node, nextVal)
    this.textScopes.set(node, scope)
    return true
  }

  private translateElementAttrs(el: Element): number {
    let changed = 0
    for (const attr of ELEMENT_TRANSLATABLE_ATTRS) {
      if (this.translateAttr(el, attr)) changed += 1
    }
    return changed
  }

  private translatePlaceholder(el: Element): number {
    return this.translateAttr(el, 'placeholder') ? 1 : 0
  }

  private translateAttr(el: Element, attr: string): boolean {
    const scope = this.translationScopeFor(el)
    if (this.elementScopes.has(el) && this.elementScopes.get(el) !== scope) {
      this.releaseElement(el)
    }
    const val = el.getAttribute(attr)
    const applied = this.appliedAttrValues.get(el)?.get(attr)
    if (val === null) {
      if (applied !== undefined) this.forgetElementAttr(el, attr)
      return false
    }
    if (val === applied) return false
    if (looksLikePathOrUri(val)) {
      if (applied !== undefined) this.forgetElementAttr(el, attr)
      return false
    }
    const translated = this.lookupTranslation(val, scope)
    if (translated === undefined) {
      if (applied !== undefined) this.forgetElementAttr(el, attr)
      return false
    }

    let snapMap = this.attrSnapshots.get(el)
    /* v8 ignore next -- attrSnapshots initialized once per element */
    if (snapMap === undefined) {
      snapMap = new Map()
      this.attrSnapshots.set(el, snapMap)
      this.trackedElements.add(el)
    }
    /* v8 ignore next -- preserves first snapshot across subsequent passes */
    if (!snapMap.has(attr) || val !== applied) {
      snapMap.set(attr, val)
    }

    let appliedMap = this.appliedAttrValues.get(el)
    /* v8 ignore next -- appliedAttrValues initialized once per element */
    if (appliedMap === undefined) {
      appliedMap = new Map()
      this.appliedAttrValues.set(el, appliedMap)
    }
    el.setAttribute(attr, translated)
    appliedMap.set(attr, translated)
    this.elementScopes.set(el, scope)
    return true
  }

  private forgetElementAttr(el: Element, attr: string): void {
    const snapMap = this.attrSnapshots.get(el)
    snapMap?.delete(attr)
    const appliedMap = this.appliedAttrValues.get(el)
    appliedMap?.delete(attr)
    if ((snapMap === undefined || snapMap.size === 0) && (appliedMap === undefined || appliedMap.size === 0)) {
      this.attrSnapshots.delete(el)
      this.appliedAttrValues.delete(el)
      this.trackedElements.delete(el)
      this.elementScopes.delete(el)
      this.clearConflict(el)
      this.exemptNodes.delete(el)
    }
  }

  private restoreAll(): void {
    this.selfMutating = true
    try {
      for (const tn of this.trackedTextNodes) {
        this.releaseText(tn)
      }
      this.trackedTextNodes.clear()

      for (const el of this.trackedElements) {
        this.releaseElement(el)
      }
      this.trackedElements.clear()
    } finally {
      this.selfMutating = false
    }
  }

  /** Retire chrome that left the document or moved into a protected region. */
  private releaseDetached(): void {
    for (const node of this.trackedTextNodes) {
      const parent = node.parentElement
      if (
        !node.isConnected
        || parent === null
        || !this.isTranslatableTarget(parent)
        || this.textScopes.get(node) !== this.translationScopeFor(parent)
      ) {
        this.releaseText(node)
      }
    }
    for (const node of this.trackedElements) {
      if (
        !node.isConnected
        || (!this.isTranslatableTarget(node) && !this.isSafePlaceholderControl(node))
        || this.elementScopes.get(node) !== this.translationScopeFor(node)
      ) {
        this.releaseElement(node)
      }
    }
  }

  private releaseText(node: Text): void {
    const original = this.textSnapshots.get(node)
    if (original !== undefined && node.data === this.appliedTextValues.get(node)) node.data = original
    this.trackedTextNodes.delete(node)
    this.textScopes.delete(node)
    this.textSnapshots.delete(node); this.appliedTextValues.delete(node)
    this.globalConflictNodes.delete(node); this.conflictMap.delete(node); this.exemptNodes.delete(node)
  }

  private releaseElement(node: Element): void {
    for (const [attr, original] of this.attrSnapshots.get(node) ?? []) {
      if (node.getAttribute(attr) === this.appliedAttrValues.get(node)?.get(attr)) node.setAttribute(attr, original)
    }
    this.trackedElements.delete(node)
    this.elementScopes.delete(node)
    this.attrSnapshots.delete(node); this.appliedAttrValues.delete(node)
    this.globalConflictNodes.delete(node); this.conflictMap.delete(node); this.exemptNodes.delete(node)
  }

  private isPrunedContainer(el: Element): boolean {
    return IGNORED_TAGS.has(el.tagName) || el.closest(HOST_PRUNED_SELECTOR) !== null
  }

  private isTranslatableTarget(el: Element): boolean {
    if (this.isPrunedContainer(el)) return false
    if (el.closest(HOST_USER_CONTENT_VALUE_SELECTOR) !== null) return false
    const userRegion = el.closest(HOST_USER_CONTENT_REGION_SELECTOR)
    if (userRegion !== null) {
      // Session/project/workspace labels are user data. Only controls nested
      // inside their row remain ordinary Harness chrome.
      if (el === userRegion) return false
      return el.closest(HOST_INTERACTIVE_CHROME_SELECTOR) !== null
    }
    if (el.closest(HOST_STEP_BODY_SELECTOR) !== null) {
      if (el.closest(HOST_STEP_ARGUMENT_SELECTOR) !== null) return false
      return el.closest(HOST_STEP_CONTROL_SELECTOR) !== null
    }
    if (el.closest(HOST_CONVERSATION_WRAPPER_SELECTOR) === null) return true
    return el.closest(HOST_INTERACTIVE_CHROME_SELECTOR) !== null
  }

  /**
   * Inputs/textareas are ignored for text and chrome attrs, with a narrow
   * placeholder-only exception outside composer, user content, and Prism roots.
   */
  private isSafePlaceholderControl(el: Element): boolean {
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return false
    if (el.closest(HOST_PRUNED_SELECTOR) !== null) return false
    if (el.closest(HOST_COMPOSER_SELECTOR) !== null) return false
    if (el.closest(HOST_STEP_BODY_SELECTOR) !== null) return false
    if (el.closest(HOST_CONVERSATION_WRAPPER_SELECTOR) !== null) return false
    if (el.closest(HOST_USER_CONTENT_SELECTOR) !== null) return false
    return true
  }

  private resolveHostDictionary(hostLocale?: string): Readonly<Record<string, string>> | undefined {
    const navLanguage = typeof navigator !== 'undefined' ? navigator.language : ''
    const navPreferredLanguage = typeof navigator !== 'undefined' ? navigator.languages?.[0] ?? '' : ''
    const htmlLocale = this.doc?.documentElement?.lang ?? ''
    for (const candidate of [hostLocale, navLanguage, navPreferredLanguage, htmlLocale]) {
      const normalized = normalizeHostLocaleHint(candidate)
      if (!normalized || normalized === 'auto') continue
      return hostLocaleDictionary(normalized)
    }
    return undefined
  }

  private hasExternalMarker(): boolean {
    return this.doc?.querySelector('[data-host-i18n-external]') != null
  }

  /**
   * Bounded Harness chrome sampler adapted from beta.10 detectLayer2ChromeZh.
   * Only chrome surfaces/controls are sampled, and the runtime's own applied
   * values plus protected/user content are excluded.
   */
  private detectExistingZhChrome(doc: Document): HostChromeDetection {
    const root = doc.body || doc.documentElement
    if (root === null || root === undefined) {
      return { hit: false, sampled: 0, zhCount: 0, anchorHits: 0, ratio: 0 }
    }

    const samples = new Set<string>()
    let visited = 0
    let zhCount = 0
    let anchorHits = 0

    const recordSample = (raw: string | null): void => {
      if (raw === null || samples.size >= MAX_DETECTION_SAMPLES) return
      const normalized = raw.replace(/\s+/g, ' ').trim()
      if (
        normalized.length === 0
        || normalized.length > MAX_DETECTION_SAMPLE_LENGTH
        || (!ZH_CHAR_RE.test(normalized) && !EN_ALPHA_RE.test(normalized))
        || samples.has(normalized)
      ) {
        return
      }
      samples.add(normalized)
      if (!ZH_CHAR_RE.test(normalized)) return
      zhCount += 1
      if (CHROME_ZH_ANCHORS.has(normalized)) anchorHits += 1
    }

    const recordNativeAttrs = (el: Element): void => {
      for (const attr of DETECTION_ATTRS) {
        if (samples.size >= MAX_DETECTION_SAMPLES) return
        const value = el.getAttribute(attr)
        if (value === null || this.appliedAttrValues.get(el)?.get(attr) === value) continue
        recordSample(value)
      }
    }

    const stack: Array<{ node: Node; inChrome: boolean; blockedConversation: boolean }> = [
      { node: root, inChrome: false, blockedConversation: false },
    ]
    while (stack.length > 0 && visited < MAX_DETECTION_VISITS && samples.size < MAX_DETECTION_SAMPLES) {
      const entry = stack.pop()
      if (entry === undefined) break
      visited += 1
      const { node, inChrome, blockedConversation } = entry

      if (node.nodeType === 3) {
        const text = node as Text
        if (!inChrome || blockedConversation) continue
        if (this.appliedTextValues.get(text) === text.data) continue
        recordSample(text.data)
        continue
      }
      if (node.nodeType !== 1) continue

      const el = node as Element
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
        if (this.isSafePlaceholderControl(el)) {
          const placeholder = el.getAttribute('placeholder')
          if (placeholder !== null && this.appliedAttrValues.get(el)?.get('placeholder') !== placeholder) {
            recordSample(placeholder)
          }
        }
        continue
      }
      if (el.matches(HOST_DETECTION_SKIP_SELECTOR)) continue

      const isLeafChrome = el.matches(HOST_DETECTION_LEAF_SELECTOR)
      const nextBlocked = isLeafChrome
        ? false
        : blockedConversation || el.matches(HOST_CONVERSATION_WRAPPER_SELECTOR)
      const nextInChrome = inChrome || isLeafChrome || el.matches(HOST_DETECTION_CHROME_SELECTOR)
      if (nextInChrome && !nextBlocked) recordNativeAttrs(el)
      if (samples.size >= MAX_DETECTION_SAMPLES) break

      for (let i = el.childNodes.length - 1; i >= 0; i -= 1) {
        const child = el.childNodes[i]
        if (child !== undefined && (child.nodeType === 1 || child.nodeType === 3)) {
          stack.push({ node: child, inChrome: nextInChrome, blockedConversation: nextBlocked })
        }
      }
    }

    const sampled = samples.size
    const ratio = sampled > 0 ? zhCount / sampled : 0
    return {
      hit: (zhCount >= 3 && ratio >= 0.25) || anchorHits >= 2,
      sampled,
      zhCount,
      anchorHits,
      ratio,
    }
  }
}
