// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism 264a4d1fbe5298734c4f0ed73a3944fe7a606d24; native adapters recorded in NOTICE.
// Obsidian Prism Ch23 Prompt Enhancer. Scope and transaction checks adapted for Harness.
'use strict';
const { getClientText } = require('./prompt-enhancer-i18n.cjs');
const { ENHANCER_CSS, createPanel, sanitizeEnhancedText, setHidden, markOwned, mkEl, createSvgIcon } = require('./prompt-enhancer-panel.cjs');
const { hookHistoryNav } = require('./history-navigation.cjs');
const MAX_REQUEST_CHARS = 10000, UNDO_TTL_MS = 15 * 60 * 1000, RPC_TIMEOUT_MS = 65000;
const TID = 'prism-prompt-enhancer-', VIEW = '[data-conversation-content]', CARD = '[data-composer-card]';
const EDITOR = '[data-composer-input]', FOOTER = '[data-ag-cs-composer-footer],[data-slot="conversation.input.left"]';
const EXCLUDED = 'aside,[data-sidebar-chat],[data-resource-pane],[data-side-panel-focus-scope="true"],[data-testid="side-question-panel"],[data-testid="subagent-tab-conversation"],[role="dialog"],[data-ag-prism-pe-owned]';
const HIDDEN = '[hidden],[inert],[aria-hidden="true"],.hidden,.invisible';
const BLOCKED = '[data-permission-request],[data-interaction-pending],[data-approval-panel],[data-composer-stop],[data-composer-seat] :is([data-approval-key],[data-question-key],[data-plan-review-key]),[data-testid="permission-takeover"],[data-testid="interaction-takeover-card"]';
const STRUCTURED = '[data-composer-quote],[data-composer-chip],[data-composer-command],[data-composer-attachment],[data-lexical-decorator]';
const STREAMING = '[aria-busy="true"],[data-is-streaming="true"],[data-streaming="true"],[data-message-status="in_progress"],[data-status="streaming"]';

function visible(el) {
  if (!el.isConnected || el.closest(HIDDEN)) return false;
  for (let n = el; n; n = n.parentElement) {
    if (n.style.display === 'none' || n.style.visibility === 'hidden' || n.style.opacity === '0') return false;
  }
  if (!el.checkVisibility || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return true;
  return el.ownerDocument.defaultView.getComputedStyle(el).display === 'contents' && el.parentElement && visible(el.parentElement);
}

function scopeFor(doc, state) {
  if (!state?.sessionId || !state.inputActions) return null;
  const views = [...doc.querySelectorAll(VIEW)].filter(view => view.dataset.conversationSession === state.sessionId
    && ['active', 'hero'].includes(view.dataset.contentPhase) && !view.closest(EXCLUDED) && visible(view));
  if (views.length !== 1) return null;
  const view = views[0];
  const editors = [...view.querySelectorAll(`${CARD} ${EDITOR}`)].filter(el => el.closest(VIEW) === view && !el.closest(EXCLUDED) && visible(el));
  if (editors.length !== 1) return null;
  const editor = editors[0], root = editor.closest(CARD);
  return { view, root, editor, owner: state.inputActions, sessionId: state.sessionId };
}

function sameScope(a, b) {
  return a && b && a.owner === b.owner && a.sessionId === b.sessionId && a.view === b.view && a.root === b.root && a.editor === b.editor;
}

function isPlain(doc, entry, state, panel) {
  const { editor, view, root } = entry, { input } = state;
  return !doc.hidden && !entry.composing && !state.running && !state.awaitingInput
    && input.phase === 'plain' && !input.attachmentIds.length && !input.occurrences.length
    && editor.matches('[contenteditable="true"],textarea') && !editor.matches(':disabled,[readonly],[data-phase]:not([data-phase="plain"])')
    && !editor.closest('[aria-disabled="true"],[aria-readonly="true"],[data-composer-overlay],[data-composer-composing]')
    && !root.querySelector(STRUCTURED)
    && ![...doc.querySelectorAll('[role="dialog"],[aria-modal="true"],dialog[open],' + BLOCKED)].some(el =>
      el !== panel && (!el.closest(VIEW) || el.closest(VIEW) === view) && visible(el));
}

const compactCtx = text => text.length <= 1200 ? text : `${text.slice(0, 480).trimEnd()}\n...\n${text.slice(-715).trimStart()}`;
function extractContext(view, limit) {
  if (view.dataset.contentPhase !== 'active' || !limit) return [];
  const skip = `${EXCLUDED},${HIDDEN},${CARD},[data-step-process-body],[data-turn-process],[data-reasoning-content],[data-message-type="reasoning"],[data-testid*="reasoning"],[data-testid*="tool"],[data-tool-call],[data-attachment],[data-attachment-id],[data-ag-owned="1"],.ag-prism-thought-overlay,button,[role="button"],svg,script,style`;
  const textOf = node => {
    if (node.nodeType === 3) return node.data;
    if (node.nodeType !== 1 || node.matches(`${skip},${VIEW}`) || !visible(node)) return '';
    return Array.from(node.childNodes, textOf).join('') + (node.matches('br,p,li,div,section') ? ' ' : '');
  };
  const turns = view.querySelectorAll('[data-chat-flow-kind="user"],[data-chat-flow-kind="assistant"]');
  const rounds = [];
  let users = [], answer = '';
  function flush() {
    if (users.length && answer) rounds.push([{ role: 'user', text: compactCtx(users.join('\n')) }, { role: 'assistant', text: answer }]);
    users = []; answer = '';
  }
  for (const turn of [...turns].slice(-24)) {
    if (turn.closest(VIEW) !== view || turn.closest(skip) || !visible(turn) || turn.closest(STREAMING) || turn.querySelector(STREAMING)) continue;
    const user = turn.dataset.chatFlowKind === 'user';
    const selector = user ? '[data-message-bubble],[data-user-bubble]' : '[data-assistant-markdown],[data-message-prose],[data-message-bubble]';
    const body = [...turn.querySelectorAll(selector)].find(node => !node.closest(skip) && node.closest(VIEW) === view
      && node.closest('[data-chat-flow-kind]') === turn && visible(node));
    if (!body) continue;
    const text = compactCtx(textOf(body).replace(/\s+/g, ' ').trim());
    if (!text) continue;
    if (user) { if (answer) flush(); users.push(text); }
    else if (users.length) answer = text;
  }
  flush();
  return rounds.slice(-limit).flat();
}

function createRuntime(env) {
  const { doc, win, read, rpc } = env;
  let enabled = false, destroyed = false, lang, entry, activeReq, panel, style, observer, life, unhook;
  let route = win.location.href;
  const labels = () => getClientText(lang, doc);
  const listen = (target, event, handler, lifetime = life) => target.addEventListener(event, handler, { signal: lifetime.signal });
  const sameDraft = (input, snap) => input.draft === snap.original && input.draftRev === snap.rev;

  function status(e, text = '', tone = '', duration = 4500) {
    win.clearTimeout(e.msgTimer);
    e.status.textContent = e.status.title = text;
    e.status.dataset.tone = tone;
    setHidden(e.status, !text);
    if (text) e.msgTimer = win.setTimeout(() => status(e), duration);
  }
  function controls(e) {
    const l = labels(), busy = Boolean(activeReq);
    const label = (btn, text, title) => {
      if (btn.lastChild.textContent !== text) btn.lastChild.textContent = text;
      btn.title = title;
      btn.setAttribute('aria-label', title);
    };
    label(e.enhance, busy ? l.loading : l.button, busy ? l.cancel : l.buttonTitle);
    label(e.preview, l.preview, l.preview);
    label(e.restore, l.restore, l.restoreTitle);
    e.enhance.dataset.loading = busy ? '1' : '0';
    e.enhance.setAttribute('aria-busy', String(busy));
    e.preview.disabled = e.restore.disabled = busy;
    setHidden(e.restore, !e.undo);
  }
  function stopRequest() {
    if (!activeReq) return;
    const req = activeReq;
    activeReq = null;
    win.clearTimeout(req.timer);
    // Closing the HTTP operation aborts the gateway's signal, including during get-config.
    req.abort.abort();
    controls(entry);
    panel?.setBusy(false);
  }
  function closePanel() {
    stopRequest();
    const old = panel;
    panel = null;
    old?.destroy();
  }
  function forgetUndo(e) {
    win.clearTimeout(e.undoTimer);
    e.undo = null;
    setHidden(e.restore, true);
  }
  function unmount() {
    if (!entry) return;
    closePanel();
    const e = entry;
    entry = null;
    e.life.abort();
    win.clearTimeout(e.msgTimer);
    forgetUndo(e);
    e.controls.remove();
  }
  function owned(e) {
    if (!enabled || e !== entry) return null;
    const state = read();
    if (route !== win.location.href || !e.root.contains(e.controls) || (panel && !panel.panel.isConnected)
      || !sameScope(e, scopeFor(doc, state))) {
      unmount();
      return null;
    }
    return state;
  }
  function ready(e, snap) {
    const state = owned(e);
    if (!state) return null;
    const l = labels();
    let message = '';
    if (!isPlain(doc, e, state, panel?.panel)) message = l.unavailable;
    else if (snap && !sameDraft(state.input, snap)) {
      panel?.setConflict();
      message = l.conflict;
    } else if (!state.input.draft.trim()) message = l.emptyInput;
    else if (state.input.draft.length > MAX_REQUEST_CHARS) message = l.tooLong;
    if (!message) return state.input;
    status(e, message, 'warn', 6500);
    panel?.setBusy(false, message === l.conflict ? '' : message);
    return null;
  }

  function write(e, snap, text, restore = false) {
    if (activeReq || !text.trim()) return;
    const state = owned(e);
    if (!state) return;
    const l = labels();
    const fail = message => {
      status(e, message, 'warn', 6500);
      panel?.setBusy(false, message);
    };
    if (!isPlain(doc, e, state, panel?.panel)) return fail(l.unavailable);
    if (!sameDraft(state.input, snap)) {
      if (restore) { forgetUndo(e); fail(l.restoreConflict); }
      else { panel?.setConflict(); status(e, l.conflict, 'warn'); }
      return;
    }
    try {
      env.allowReturnFocus?.(e.editor, 500);
      // The native span action rejects stale revisions and frozen editors. Never
      // retry its refusal via setDraft or mutate Lexical/the DOM ourselves.
      if (Number.isSafeInteger(snap.rev) && typeof e.owner.insertText === 'function') {
        if (!e.owner.insertText(text, { start: 0, end: snap.original.length, draftRev: snap.rev })) return fail(l.failed);
      } else if (e.owner.setDraft(text) === false) return fail(l.failed);
    } catch { return fail(l.failed); }
    if (entry !== e) return;
    closePanel();
    forgetUndo(e);
    if (!restore) {
      e.undo = { text: snap.original, original: text, rev: snap.rev === undefined ? undefined : snap.rev + 1, at: Date.now() };
      e.undoTimer = win.setTimeout(() => forgetUndo(e), UNDO_TTL_MS);
      controls(e);
    }
    status(e, restore ? l.restored : l.replaced, 'ok');
  }

  function showPanel(e, snap, enhanced, warnings) {
    if (panel) panel.showResult(enhanced, warnings);
    else {
      panel = createPanel({ doc, win, original: snap.original, enhanced, warnings, getLabels: labels,
        close: closePanel, request: () => void enhance(e, snap), replace: text => write(e, snap, text),
        canCopy: () => Boolean(owned(e)),
      });
      panel.snapshot = snap;
    }
  }

  async function enhance(e, snap) {
    if (activeReq || !ready(e, snap)) return;
    const req = { abort: new win.AbortController() };
    const { signal } = req.abort;
    activeReq = req;
    controls(e);
    status(e);
    panel?.setBusy(true);
    const fail = message => {
      if (req !== activeReq || !owned(e)) return;
      stopRequest();
      status(e, message, 'error');
      panel?.setBusy(false, message);
    };
    req.timer = win.setTimeout(() => fail(labels().failed), RPC_TIMEOUT_MS);
    try {
      const latest = await rpc('get-config', undefined, signal);
      if (activeReq !== req) return;
      if (!latest?.ok || !latest.config) return fail(labels().bridgeOffline);
      if (!ready(e, snap)) return;
      const { includeRecentContext, recentContextCount, profileId, model } = latest.config;
      const count = includeRecentContext === true && Number.isInteger(recentContextCount) ? Math.max(0, Math.min(10, recentContextCount)) : 0;
      const res = await rpc('enhance', {
        requestId: `pe_${win.crypto.getRandomValues(new Uint32Array(4)).join('_')}`, prompt: snap.original, lang, profileId, model,
        includeRecentContext: count > 0, recentContextCount: count, recentContext: count ? extractContext(e.view, count) : [],
      }, signal);
      if (activeReq !== req) return;
      const state = owned(e);
      if (!state) return;
      const l = labels();
      if (!res?.ok) return fail(res?.reason === 'cancelled' ? l.cancelled : res?.error || l.failed);
      const enhanced = sanitizeEnhancedText(res.enhanced);
      if (!enhanced) return fail(l.failed);
      if (!isPlain(doc, e, state, panel?.panel)) return fail(l.unavailable);
      const conflict = !sameDraft(state.input, snap);
      const warnings = [];
      if (res.warning === 'language-mismatch') warnings.push('langWarning');
      if (res.tokensPreserved === false || res.warning === 'missing-tokens') warnings.push('tokenWarning');
      stopRequest();
      if (panel || conflict || warnings.length) {
        showPanel(e, snap, enhanced, warnings);
        if (conflict) panel.setConflict();
      } else write(e, snap, enhanced);
    } catch { fail(labels().failed); }
    finally { if (activeReq === req) stopRequest(); }
  }

  function mount(scope) {
    const e = { ...scope, life: new win.AbortController() };
    const host = e.root.querySelector(FOOTER) || e.root;
    // A cloned composer can carry our markup without any of its listeners.
    for (const old of host.querySelectorAll(`[data-ag-prism-pe-owned="1"][data-testid="${TID}controls"]`)) {
      if (old.closest(CARD) === e.root) old.remove();
    }
    const el = (tag, cls, id, attrs) => markOwned(mkEl(doc, tag, cls, { 'data-testid': TID + id, ...attrs }));
    const button = (cls, id, kind) => {
      const btn = el('button', cls, id, { type: 'button' });
      btn.append(createSvgIcon(doc, kind), doc.createElement('span'));
      return btn;
    };
    e.enhance = button('ag-pe-b', 'btn', 'sparkle');
    e.preview = button('ag-pe-b', 'preview', 'preview');
    e.preview.setAttribute('aria-haspopup', 'dialog');
    e.restore = button('ag-pe-r', 'restore', 'restore');
    e.status = el('span', 'ag-pe-s', 'status', { role: 'status' });
    e.status.hidden = true;
    e.controls = el('div', 'ag-pe-c', 'controls');
    e.controls.append(e.enhance, e.preview, e.restore, e.status);
    controls(e);
    host.append(e.controls);
    listen(e.editor, 'compositionstart', () => { e.composing = true; }, e.life);
    listen(e.editor, 'compositionend', () => { e.composing = false; }, e.life);
    listen(e.controls, 'pointerdown', ev => ev.preventDefault(), e.life);
    listen(e.controls, 'click', ev => {
      ev.preventDefault();
      ev.stopPropagation();
      const btn = ev.target.closest('button');
      if (!btn || panel || !owned(e)) return;
      if (activeReq) {
        if (btn === e.enhance) { stopRequest(); status(e, labels().cancelled, 'warn'); }
        return;
      }
      if (btn === e.restore) {
        if (e.undo && Date.now() - e.undo.at <= UNDO_TTL_MS) write(e, e.undo, e.undo.text, true);
        else forgetUndo(e);
        return;
      }
      const input = ready(e);
      if (!input) return;
      const snap = { original: input.draft, rev: input.draftRev };
      if (btn === e.preview) showPanel(e, snap);
      else if (btn === e.enhance) void enhance(e, snap);
    }, e.life);
    return e;
  }

  function sync() {
    if (!enabled) return;
    const state = read(), scope = scopeFor(doc, state);
    if (entry && (route !== win.location.href || !sameScope(entry, scope) || !entry.root.contains(entry.controls)
      || (panel && !panel.panel.isConnected))) unmount();
    route = win.location.href;
    if (!scope) return;
    if (!entry) entry = mount(scope);
    if (panel && !sameDraft(state.input, panel.snapshot)) panel.setConflict();
    if (activeReq && !isPlain(doc, entry, state, panel?.panel)) {
      stopRequest();
      status(entry, labels().unavailable, 'warn');
      panel?.setBusy(false, labels().unavailable);
    }
  }
  function onKey(ev) {
    if (ev.key !== 'Escape' || ev.isComposing || ev.defaultPrevented) return;
    if (panel) {
      ev.preventDefault();
      ev.stopPropagation();
      closePanel();
    } else if (activeReq && (ev.target === doc || ev.target === doc.body || entry.root.contains(ev.target))) {
      ev.preventDefault();
      stopRequest();
      status(entry, labels().cancelled, 'warn');
    }
  }
  function activate() {
    life = new win.AbortController();
    style = markOwned(mkEl(doc, 'style', '', { id: 'ag-prism-prompt-enhancer-css' }, ENHANCER_CSS));
    doc.head.append(style);
    listen(doc, 'keydown', onKey);
    listen(win, 'popstate', sync);
    listen(win, 'hashchange', sync);
    listen(win, 'dsh:prism:enhancer-changed', stopRequest);
    unhook = hookHistoryNav(win, sync);
    // Only structural changes can replace a pane, editor or our mount point.
    const structural = `${VIEW},${CARD},${EDITOR},${FOOTER}`;
    observer = new win.MutationObserver(records => {
      if (records.some(r => {
        if (r.type === 'attributes') return r.target.matches(structural);
        if (r.target.closest?.(`${EDITOR},[data-ag-prism-pe-owned]`)) return false;
        return [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 &&
          (n === entry?.controls || n === panel?.panel.parentElement || n.matches(structural) || n.querySelector(structural)));
      })) sync();
    });
    observer.observe(doc.body, { childList: true, subtree: true, attributes: true,
      attributeFilter: ['data-content-phase', 'data-conversation-session', 'contenteditable', 'hidden', 'inert', 'aria-hidden'] });
  }
  function deactivate() {
    observer?.disconnect();
    life?.abort();
    unhook?.();
    unmount();
    style?.remove();
  }
  function applyConfig(next) {
    if (destroyed) return;
    lang = next.lang;
    if (enabled !== next.enabled) {
      enabled = next.enabled;
      if (enabled) activate();
      else deactivate();
    }
    sync();
    if (entry) controls(entry);
    panel?.render();
  }
  function destroy() {
    if (destroyed) return;
    if (enabled) deactivate();
    enabled = false;
    destroyed = true;
  }
  applyConfig(env.config);
  return { applyConfig, sync, destroy };
}
module.exports = { createRuntime, sanitizeEnhancedText, MAX_REQUEST_CHARS };
