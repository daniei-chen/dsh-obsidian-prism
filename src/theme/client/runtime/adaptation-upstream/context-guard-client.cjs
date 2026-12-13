// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism 264a4d1fbe5298734c4f0ed73a3944fe7a606d24; native adapters recorded in NOTICE.
// Obsidian Prism Channel 24 — Context Guard (Interruptible Countdown Auto-Compact, Safety Guards, Scroll Shield & /clear)
// Scope and transaction checks adapted from 6a8919dd41ee5db907692d79cbf7094f18787456 for Harness input ownership.
'use strict';

const shield = require('./context-guard-shield.cjs');
const { COPY } = require('./context-guard-i18n.cjs');
const { hookHistoryNav } = require('./history-navigation.cjs');
const { THRESHOLDS, redactText, parseClearCommand } = shield;
const COMPACT_CMD = '/compact', AUTO_SEND_COOLDOWN_MS = 120000, DEFAULT_COUNTDOWN_MS = 8000, DEFAULT_SNOOZE_MS = 120000;
const numOpt = (v, min, def) => Number.isFinite(Number(v)) ? Math.max(min, Number(v)) : def;
const normTh = raw => THRESHOLDS.includes(String(raw ?? '80')) ? String(raw ?? '80') : 'off';
const editorText = ed => String(ed.tagName === 'TEXTAREA' ? ed.value : ed.textContent || '').replace(/\u200B/g, '');

function createContextGuardController(options = {}) {
  const win = options.win || globalThis, doc = options.doc || win.document;
  const nowFn = options.now || Date.now;
  const countdownDurationMs = numOpt(options.countdownMs, 0, DEFAULT_COUNTDOWN_MS);
  const snoozeDurationMs = numOpt(options.snoozeMs, 1000, DEFAULT_SNOOZE_MS);
  const settleMs = numOpt(options.scrollSettleMs, 0, countdownDurationMs ? 800 : 0);
  const cfg = { enabled: options.enabled !== false, threshold: normTh(options.compactThreshold), lang: options.lang || 'auto' };
  const listeners = [], sessionState = new Map(), uiState = {};
  let destroyed = false, blurred = false, composing = null, pollTimer = null;
  let cdTimer = null, cdTickTimer = null, cdState = null, pendingTx = null;
  let sampleSeq = 0, navEpoch = 0, lastRouteUrl = win.location?.href, lastObservedCid = '';
  let activeShield = null, lastUserScrollAtMs = null, lastSnapshot = null, blockedReason = '';

  const getSess = cid => {
    if (!sessionState.has(cid)) sessionState.set(cid, { autoSent: false, canceled: false, snoozeUntil: 0,
      lastAutoSentAtMs: null, lastCompactedCount: 0, lowDropStreak: 0 });
    return sessionState.get(cid);
  };
  const active = () => !destroyed && cfg.enabled && !blurred && !doc?.hidden
    && doc?.documentElement?.getAttribute('data-ag-cs-win-blur') !== '1';
  const detectCascadeId = () => {
    const cid = options.getSessionId?.();
    return typeof cid === 'string' && cid.trim() ? cid : '';
  };
  const removeBanner = () => {
    uiState.bannerEl?.remove(); uiState.bannerStyleEl?.remove();
    uiState.bannerEl = uiState.bannerStyleEl = uiState.bannerMsgEl = null;
  };
  const stopCountdown = () => {
    clearTimeout(cdTimer); clearInterval(cdTickTimer);
    cdTimer = cdTickTimer = cdState = null;
    removeBanner();
  };
  const releaseShield = () => activeShield?.release();
  const abortTx = () => {
    if (!pendingTx) return;
    clearTimeout(pendingTx.timer);
    pendingTx = null;
    releaseShield();
    // Never roll back text by mutating Lexical or overwriting a newer draft.
  };
  const invalidate = () => {
    navEpoch++; sampleSeq++; lastSnapshot = null; blockedReason = ''; lastUserScrollAtMs = null;
    stopCountdown(); abortTx(); releaseShield();
  };
  const syncNavigation = () => {
    const route = win.location?.href, cid = detectCascadeId();
    if (route !== lastRouteUrl || cid !== lastObservedCid) invalidate();
    lastRouteUrl = route; lastObservedCid = cid;
    return cid;
  };
  const captureScope = () => {
    const cascadeId = syncNavigation(), pane = shield.resolvePane(doc, cascadeId);
    return pane && { cascadeId, navEpoch, owner: options.getInputOwner?.(), ...pane };
  };
  const verifyScope = scope => {
    if (!scope || !active()) return false;
    const live = captureScope();
    return live && live.navEpoch === scope.navEpoch && live.cascadeId === scope.cascadeId
      && live.view === scope.view && live.editor === scope.editor && live.owner === scope.owner;
  };
  const isStreaming = view => options.isStreaming?.() || shield.isStreaming(doc, view);
  const hasPendingApproval = view => options.hasPendingApproval?.() || shield.hasPendingApproval(doc, view);
  const getSafetyBlocker = (scope, expected = '') => {
    if (!verifyScope(scope)) return 'session-changed';
    if (composing === scope.editor || editorText(scope.editor) !== expected) return 'draft-present';
    const reason = options.getSafetyBlocker?.(scope.cascadeId, expected);
    if (reason) return reason;
    if (hasPendingApproval(scope.view)) return 'pending-approval';
    if (isStreaming(scope.view)) return 'streaming';
    return '';
  };
  const engageScrollShield = scope => {
    const shieldMs = numOpt(options.scrollShieldMs, 50, 2800);
    shield.engageScrollShield({ doc, nowFn, shieldMs, maxMs: numOpt(options.scrollShieldMaxMs, shieldMs, 14000),
      getStartCid: () => scope.cascadeId, detectCascadeId, isStreaming: () => isStreaming(scope.view),
      isDestroyed: () => destroyed, onUserScrollAt: t => { lastUserScrollAtMs = t; },
      getActiveShield: () => activeShield, setActiveShield: h => { activeShield = h; },
      findConvView: () => shield.resolvePane(doc, detectCascadeId())?.view,
    });
  };

  // Both the timeout and the button must own the exact same live countdown.
  const checkCountdown = cd => {
    if (!cd || cd !== cdState) return false;
    const snap = cd.snap;
    blockedReason = getSafetyBlocker(snap);
    if (blockedReason || snap !== lastSnapshot || !snap.verifiedCid || cfg.threshold === 'off'
      || !uiState.bannerEl?.isConnected || !options.canCompact?.(cd.cascadeId, Number(cfg.threshold))) {
      stopCountdown();
      return false;
    }
    return true;
  };
  const fireCountdownCompact = cd => {
    if (!checkCountdown(cd) || pendingTx) return;
    const scope = cd.snap, threshold = Number(cfg.threshold);
    stopCountdown(); sampleSeq++;
    const tx = { timer: null, editor: scope.editor };
    pendingTx = tx;
    try {
      engageScrollShield(scope);
      if (getSafetyBlocker(scope) || pendingTx !== tx) return abortTx();
      const submit = options.stageCompact?.(scope.cascadeId, threshold, scope.owner);
      if (pendingTx !== tx || typeof submit !== 'function') return abortTx();
      // Harness publishes the input projection in a layout effect. Give it one
      // turn, then require an exact echo in both the editor and native input.
      tx.timer = setTimeout(() => {
        if (pendingTx !== tx) return;
        try {
          if (getSafetyBlocker(scope, COMPACT_CMD) || pendingTx !== tx || !submit()) return abortTx();
          pendingTx = null;
          const sess = getSess(scope.cascadeId);
          sess.autoSent = true; sess.lastAutoSentAtMs = nowFn();
        } catch (error) { abortTx(); options.onError?.(error); }
      }, 0);
    } catch (error) { abortTx(); options.onError?.(error); }
  };
  const cancelCountdown = (cd = cdState) => {
    if (!cd || cd !== cdState) return;
    getSess(cd.cascadeId).canceled = true;
    stopCountdown();
  };
  const snoozeCountdown = (cd = cdState) => {
    if (!cd || cd !== cdState) return;
    getSess(cd.cascadeId).snoozeUntil = nowFn() + snoozeDurationMs;
    stopCountdown();
  };
  const renderCountdownBanner = () => shield.renderCountdownBanner({
    doc, win, cfg, nowFn, cdState, state: uiState, removeBanner, cancelCountdown, snoozeCountdown,
    triggerSilentCompact: fireCountdownCompact,
  });
  const startCountdown = snap => {
    if (cdState && verifyScope(cdState.snap) && uiState.bannerEl?.isConnected) {
      cdState.snap = snap; cdState.usedPct = snap.usedPct;
      renderCountdownBanner(); return;
    }
    stopCountdown();
    const cd = { cascadeId: snap.cascadeId, usedPct: snap.usedPct, dueAtMs: nowFn() + countdownDurationMs, snap };
    cdState = cd;
    renderCountdownBanner();
    const fire = () => {
      if (!checkCountdown(cd)) return;
      const since = lastUserScrollAtMs === null ? Infinity : nowFn() - lastUserScrollAtMs;
      if (since >= 0 && since < settleMs) {
        const wait = Math.max(25, settleMs - since + 40);
        cd.dueAtMs = nowFn() + wait;
        renderCountdownBanner();
        cdTimer = setTimeout(fire, wait);
        return;
      }
      fireCountdownCompact(cd);
    };
    cdTimer = setTimeout(fire, countdownDurationMs);
    cdTickTimer = setInterval(() => { if (checkCountdown(cd)) renderCountdownBanner(); }, 1000);
  };

  const evaluateNow = async () => {
    if (!active() || cfg.threshold === 'off') { invalidate(); return null; }
    const scope = captureScope();
    if (pendingTx) return null;
    const seq = ++sampleSeq;
    if (!scope) { invalidate(); return null; }
    if (cdState && (cdState.snap.view !== scope.view || cdState.snap.editor !== scope.editor || cdState.snap.owner !== scope.owner)) stopCountdown();
    let sample;
    try { sample = await options.getContextSnapshot?.({ cascadeId: scope.cascadeId }); }
    catch (error) { options.onError?.(error); }
    if (seq !== sampleSeq || destroyed) return null;
    // Session IDs are opaque. Never synthesize a missing identity, lowercase it,
    // or fall back to percentages from an unrelated card or metrics bridge.
    if (!verifyScope(scope) || sample?.cascadeId !== scope.cascadeId || sample.verifiedCid === false
      || sample.source === 'local-estimate' || sample.connection === 'local-estimate'
      || !Number.isFinite(sample.usedFraction) || sample.usedFraction < 0 || !Number.isFinite(sample.usedFraction * 100)) {
      lastSnapshot = null; stopCountdown(); return null;
    }
    const snap = { ...scope, verifiedCid: true, usedPct: Math.round(sample.usedFraction * 100), usedFraction: sample.usedFraction };
    lastSnapshot = snap;
    const th = Number(cfg.threshold), sess = getSess(snap.cascadeId);
    sess.lowDropStreak = snap.usedFraction <= (th - 10) / 100 ? sess.lowDropStreak + 1 : 0;
    if (sample.compactedCount > sess.lastCompactedCount || sess.lowDropStreak >= 2) {
      sess.lastCompactedCount = Math.max(sess.lastCompactedCount, Number(sample.compactedCount) || 0);
      sess.autoSent = sess.canceled = false;
      sess.lowDropStreak = sess.snoozeUntil = 0;
    }
    const inCooldown = sess.lastAutoSentAtMs !== null && nowFn() - sess.lastAutoSentAtMs < AUTO_SEND_COOLDOWN_MS;
    if (snap.usedFraction < th / 100 || sess.autoSent || sess.canceled || nowFn() < sess.snoozeUntil || inCooldown) {
      stopCountdown(); return snap;
    }
    blockedReason = sample.streaming ? 'streaming' : sample.pendingApproval ? 'pending-approval'
      : sample.draft ? 'draft-present' : getSafetyBlocker(snap);
    if (blockedReason || !options.canCompact?.(scope.cascadeId, th)) stopCountdown();
    else startCountdown(snap);
    return snap;
  };

  const onScrollAct = () => { if (cdState) lastUserScrollAtMs = nowFn(); };
  const onDocKeyDown = ev => {
    if (!active() || ev.defaultPrevented) return;
    if (shield.SCROLL_NAV_KEYS.has(ev.key) && !shield.isEditableTarget(ev.target)) return onScrollAct();
    if (ev.key !== 'Enter' || ev.repeat || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey || ev.isComposing || ev.keyCode === 229) return;
    const scope = captureScope();
    if (!scope?.editor.contains(ev.target) || composing === scope.editor) return;
    const draft = editorText(scope.editor), parsed = parseClearCommand(draft);
    if (!parsed) return;
    // Never let a blocked /clear fall through as a normal prompt. Only the
    // native workspace owns the new session and its single editable draft.
    ev.preventDefault(); ev.stopImmediatePropagation();
    if (pendingTx || getSafetyBlocker(scope, draft)) return;
    const prompt = parsed.mode === 'blank' ? '' : shield.buildCleanBrief({ lang: cfg.lang, doc, win, view: scope.view }, parsed.focus);
    if (getSafetyBlocker(scope, draft)) return;
    stopCountdown(); sampleSeq++;
    options.onNavigateNewConversation?.(scope.cascadeId, draft, prompt, scope.owner);
  };
  const onEdit = ev => {
    if (ev.type === 'beforeinput' && pendingTx?.editor.contains(ev.target)) abortTx();
    const editor = cdState?.snap.editor || composing;
    if (editor?.contains(ev.target)) { sampleSeq++; blockedReason = 'draft-present'; stopCountdown(); }
  };
  const onCompositionStart = ev => {
    if (!active()) return;
    const editor = captureScope()?.editor;
    if (editor?.contains(ev.target)) { composing = editor; onEdit(ev); abortTx(); }
  };
  const onCompositionEnd = ev => { if (composing?.contains(ev.target)) composing = null; };
  const stopPoll = () => { clearInterval(pollTimer); pollTimer = null; };
  const pause = () => { stopPoll(); invalidate(); };
  const resume = () => {
    if (!active() || cfg.threshold === 'off' || options.autoPoll === false) return;
    if (!pollTimer) pollTimer = setInterval(() => {
      if (!active()) pause();
      else void evaluateNow();
    }, numOpt(options.pollIntervalMs, 500, 3000));
    void evaluateNow();
  };
  const onRouteChange = () => {
    if (destroyed || !cfg.enabled) return;
    syncNavigation();
    if (active()) void evaluateNow();
  };
  const navigation = hookHistoryNav(win, onRouteChange);
  if (navigation) listeners.push(navigation);
  const addL = (target, ev, fn, opts) => {
    target?.addEventListener(ev, fn, opts);
    listeners.push(() => target?.removeEventListener(ev, fn, opts));
  };
  addL(doc, 'wheel', onScrollAct, { passive: true, capture: true });
  addL(doc, 'touchmove', onScrollAct, { passive: true, capture: true });
  addL(doc, 'keydown', onDocKeyDown, true);
  addL(doc, 'beforeinput', onEdit, true);
  addL(doc, 'input', onEdit, true);
  addL(doc, 'compositionstart', onCompositionStart, true);
  addL(doc, 'compositionend', onCompositionEnd, true);
  addL(win, 'blur', () => { blurred = true; pause(); });
  addL(win, 'focus', () => { blurred = false; resume(); });
  addL(win, 'popstate', onRouteChange);
  addL(win, 'hashchange', onRouteChange);
  addL(doc, 'visibilitychange', () => { if (doc.hidden) pause(); else resume(); });

  const sync = (next = {}) => {
    if (destroyed) return;
    const old = cfg.threshold;
    if (next.enabled !== undefined) cfg.enabled = Boolean(next.enabled);
    if (next.compactThreshold !== undefined) cfg.threshold = normTh(next.compactThreshold);
    if (next.lang !== undefined) cfg.lang = next.lang || 'auto';
    if (old !== cfg.threshold || !cfg.enabled || !active()) pause();
    if (cdState) renderCountdownBanner();
    resume();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    pause(); composing = null;
    while (listeners.length) listeners.pop()();
    sessionState.clear();
  };
  const getDebugState = () => ({
    destroyed, enabled: cfg.enabled, threshold: cfg.threshold, lang: cfg.lang,
    countdownActive: Boolean(cdState), countdownRemainingSec: cdState ? Math.max(0, Math.ceil((cdState.dueAtMs - nowFn()) / 1000)) : 0,
    snoozedUntilMs: sessionState.get(lastObservedCid)?.snoozeUntil || 0,
    scrollShieldActive: Boolean(activeShield?.active), blockedReason,
    lastSnapshot: lastSnapshot && { cascadeId: lastSnapshot.cascadeId, usedPct: lastSnapshot.usedPct, verifiedCid: true },
  });
  resume();
  return { sync, evaluateNow, cancelCountdown, snoozeCountdown, getDebugState, destroy };
}

module.exports = { THRESHOLDS, COPY, parseClearCommand, redactText, createContextGuardController };
