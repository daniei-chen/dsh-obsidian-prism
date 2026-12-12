// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism 264a4d1fbe5298734c4f0ed73a3944fe7a606d24; native observation/streaming amendments recorded in NOTICE.
// Modified 2026-12-12: retire obsolete view callbacks and refresh native containment boundaries.
// Ch26 Antigravity Host Performance Accelerator (runtime-only, off = 0 B)
(function (root, factory) {
  const api = factory();
  if (root) root.__agPrismHostPerfFactory = api;
  if (typeof window !== 'undefined' && window && window !== root) window.__agPrismHostPerfFactory = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  const STYLE_ID = 'ag-prism-host-perf-css';
  const ATTR_HOST_PERF = 'data-ag-cs-host-perf';
  const ATTR_OFFSCREEN = 'data-ag-hp-offscreen';
  const ATTR_HIST = 'data-ag-hp-hist';
  const ATTR_STREAMING = 'data-ag-hp-streaming';
  const ATTR_STREAM_ACTIVE = 'data-ag-cs-stream-active';
  // Preserve native coverage/hidden policy: blur and idle do not pause motion.
  // Native optical owners retain their own pause/resume lifecycle.
  const ATTR_BLUR = 'data-ag-hp-blur', ATTR_WIN_BLUR = 'data-prism-motion-occluded', ATTR_PERF_MODE = 'data-ag-cs-perf-mode';
  const NATIVE = {'conversation-view':'[data-conversation-content]', 'autoscroll-viewport':'[data-chat-flow]', 'conversation-row-sidebar':'[data-row-key^="session:"]'};
  const dt = (id) => NATIVE[id] || `[data-testid="${id}"]`;

  const ANIM_CLASSES = [
    'shimmer-text-mask', 'shimmer-text-track', 'shimmer-text-content',
    'skeleton-shimmer', 'animate-spin', 'animate-pulse', 'animate-bounce',
  ];
  const ANIM_SELECTOR = `${ANIM_CLASSES.map((cls) => '.' + cls).join(',')},[data-agent-state-dot],[data-prism-session-ring],[data-icon-spin]`;
  const TRACK_SELECTOR = `${ANIM_SELECTOR},[aria-expanded="false"]`;
  const EXEMPT_ATTR_ONE = [
    'data-ag-cs-row-running', 'data-ag-sub-running', 'data-ag-overview-running',
    'data-ag-sp-running', 'data-ag-cs-streaming-turn', 'data-ag-hp-active-turn',
  ];
  const EXEMPT_RUN_TIDS = new Set(['status-task-running', 'status-loading-spinner', 'input-cancel-button']);
  const COMPOSER_TIDS = new Set(['composer-input', 'chat-input-box', 'agent-input-box']);
  const RUNNING_INDICATOR_SELECTORS = [
    '[data-prism-session-running]',
    ...EXEMPT_ATTR_ONE.slice(0, 4).map((attr) => `[${attr}="1"]`),
    ...[...EXEMPT_RUN_TIDS].map(dt),
  ];
  const RUNNING_INDICATOR_SEL = RUNNING_INDICATOR_SELECTORS.join(',');
  const NOT_RUNNING_OR_ACTIVE = [...RUNNING_INDICATOR_SELECTORS, '[data-ag-hp-active-turn="1"]', '[data-ag-cs-streaming-turn="1"]']
    .map((sel) => `:not(${sel})`).join('');
  const BLUR_EXEMPT_SEL = `${RUNNING_INDICATOR_SEL},[data-ag-hp-active-turn="1"],[data-ag-cs-streaming-turn="1"],[data-composer-card],textarea,input,[contenteditable="true"],[role="textbox"]`;

  const TURN_TID_SET = new Set([
    'assistant-message', 'user-message', 'conversation-turn', 'planner-response',
    'planner-response-text', 'agent-response', 'user-input-step', 'ask-question-entry-readonly', 'system-message-row',
  ]);
  const TURN_HINT_SEL = '[data-chat-flow-kind="user"],[data-chat-flow-kind="assistant"],'+[...TURN_TID_SET].map(dt).join(',');
  const COMPOSER_SEL = `[data-composer-card],${[...COMPOSER_TIDS].map(dt).join(',')},.surface-composer-card`;
  const BUS_ATTR_FILTER = [
    ...EXEMPT_ATTR_ONE, 'data-ag-cs-glide-running', 'contenteditable', 'role', 'data-testid', 'aria-expanded',
    'class', 'data-prism-session-ring', 'data-prism-session-running', 'data-icon-spin', 'data-agent-state-dot',
    'data-chat-flow-kind', 'data-chat-flow', 'data-conversation-turn', 'data-conversation-content', 'data-composer-card',
  ];
  const STREAM_RESYNC_ATTRS = new Set([...EXEMPT_ATTR_ONE, 'data-testid', 'data-prism-session-running']);

  // Safe containment & animation pause CSS (0 contain:paint, 0 contain:strict, 0 content-visibility:auto)
  const HOST_PERF_CSS = [
    'html[data-ag-cs-host-perf="1"] :is([data-row-key^="session:"],[data-testid="conversation-row-history"]){contain:layout style}',
    'html[data-ag-cs-host-perf="1"] [data-ag-hp-offscreen="1"]{animation-play-state:paused!important}',
    'html[data-ag-cs-host-perf="1"] [data-ag-hp-offscreen="1"][aria-expanded="false"]{contain:layout style}',
    `html[data-ag-cs-host-perf="1"][data-ag-hp-blur="1"] :is(${ANIM_SELECTOR}):not(:is(${BLUR_EXEMPT_SEL})):not(:is(${BLUR_EXEMPT_SEL}) *){animation-play-state:paused!important}`,
    'html[data-ag-cs-host-perf="1"][data-ag-hp-streaming="1"] [data-conversation-content] [data-ag-hp-hist="1"]{pointer-events:auto}',
    `html[data-ag-cs-host-perf="1"][data-ag-hp-streaming="1"] [data-conversation-content] [data-ag-hp-hist="1"]${NOT_RUNNING_OR_ACTIVE} :is(${ANIM_SELECTOR})${NOT_RUNNING_OR_ACTIVE}{animation-play-state:paused!important}`,
  ].join('\n');

  const isFn = (v) => typeof v === 'function';
  const isEnabledCfg = (cfg) => !cfg || (cfg.hostPerf !== 'off' && cfg.hostPerf !== false);
  const ga = (n, k) => (n && isFn(n.getAttribute) ? n.getAttribute(k) : null);
  const getTid = (el) => ga(el, 'data-testid') || '';
  const sa = (n, k, v) => { if (n && isFn(n.setAttribute)) try { n.setAttribute(k, v); } catch {} };
  const ra = (n, k) => { if (n && isFn(n.removeAttribute)) try { n.removeAttribute(k); } catch {} };
  const qsa = (n, s) => { try { const l = n && isFn(n.querySelectorAll) ? n.querySelectorAll(s) : null; return l ? Array.from(l) : []; } catch { return []; } };
  const qs = (n, s) => { try { return n && isFn(n.querySelector) ? n.querySelector(s) : null; } catch { return null; } };
  const getClassStr = (el) => (!el ? '' : typeof el.className === 'string' ? el.className : String(ga(el, 'class') || ''));
  const hasClassToken = (el, cls) => {
    if (el?.classList && isFn(el.classList.contains)) return el.classList.contains(cls);
    const s = getClassStr(el);
    return Boolean(s) && s.split(/\s+/).includes(cls);
  };
  const elChildren = (node) => {
    const raw = node && node.children ? node.children : [];
    const out = [];
    for (let i = 0; i < raw.length; i++) if (raw[i] && (!raw[i].nodeType || raw[i].nodeType === 1)) out.push(raw[i]);
    return out;
  };
  const matchesAnimSelector = (el) => {
    if (!el || (el.nodeType && el.nodeType !== 1)) return false;
    if (ga(el, 'data-prism-session-ring') !== null || ga(el, 'data-icon-spin') !== null || ga(el, 'data-agent-state-dot') !== null) return true;
    for (let i = 0; i < ANIM_CLASSES.length; i++) if (hasClassToken(el, ANIM_CLASSES[i])) return true;
    return false;
  };
  const matchesTrackSelector = (el) => matchesAnimSelector(el) || Boolean(el && ga(el, 'aria-expanded') === 'false'
    && !el.matches?.('pre,code,[data-composer-card],[data-conversation-content],[data-chat-flow],[data-chat-flow-kind],[data-conversation-turn]')
    && !getTid(el).includes('turn') && !getTid(el).includes('message')
    && !qs(el, `pre,code,${TURN_HINT_SEL}`));
  const isComposerElement = (el) => {
    if (!el) return false;
    const tid = ga(el, 'data-testid') || '';
    if (ga(el, 'data-composer-card') !== null || COMPOSER_TIDS.has(tid) || hasClassToken(el, 'surface-composer-card')) return true;
    if (TURN_TID_SET.has(tid) || tid === 'autoscroll-viewport' || tid === 'conversation-view') return false;
    return Boolean(qs(el, COMPOSER_SEL)) && !qs(el, TURN_HINT_SEL);
  };
  const hasAnyAttrOne = (el) => { for (let i = 0; i < EXEMPT_ATTR_ONE.length; i++) if (ga(el, EXEMPT_ATTR_ONE[i]) === '1') return true; return false; };
  const isScrollWrapperCandidate = (el) => {
    if (!el || isComposerElement(el)) return false;
    const tid = ga(el, 'data-testid') || '';
    if (TURN_TID_SET.has(tid) || ga(el, 'data-turn-idx') !== null) return false;
    if (tid === 'autoscroll-viewport' || ga(el, 'data-ag-autoscroll') === 'true' || ga(el, 'data-radix-scroll-area-viewport') !== null) return true;
    if (qsa(el, TURN_HINT_SEL).length >= 2) return true;
    const kids = elChildren(el).filter((c) => !isComposerElement(c));
    return kids.length >= 2 && kids.filter((c) => ga(c, 'data-testid') || ga(c, 'data-turn-idx') !== null || qs(c, TURN_HINT_SEL)).length >= 2;
  };

  /** Resolve real conversation turn scroll container & turn nodes (supports nested autoscroll-viewport and flat layouts). */
  function resolveTurnContainerAndTurns(doc) {
    const convView = qs(doc, dt('conversation-view'));
    if (!convView) return { convView: null, container: null, turns: [], activeSet: new Set() };
    let container = qs(convView, dt('autoscroll-viewport'));
    if (!container || isComposerElement(container)) container = convView;
    for (let depth = 0; depth < 4; depth++) {
      const nonComp = elChildren(container).filter((c) => !isComposerElement(c));
      if (nonComp.length === 1 && isScrollWrapperCandidate(nonComp[0])) { container = nonComp[0]; continue; }
      if (nonComp.length > 1) {
        const turnHolders = nonComp.filter((c) => !TURN_TID_SET.has(ga(c, 'data-testid') || '') && qsa(c, TURN_HINT_SEL).length >= 2);
        const directTurns = nonComp.filter((c) => TURN_TID_SET.has(ga(c, 'data-testid') || '') || qs(c, TURN_HINT_SEL));
        if (turnHolders.length === 1 && directTurns.length === 1) { container = turnHolders[0]; continue; }
      }
      break;
    }
    const rawKids = elChildren(container);
    const hasSemantic = rawKids.some((c) => TURN_TID_SET.has(ga(c, 'data-testid') || '') || Boolean(qs(c, TURN_HINT_SEL)));
    const turns = rawKids.filter((ch) => {
      if (isComposerElement(ch)) return false;
      const tid = ga(ch, 'data-testid') || '';
      if (tid === 'load-older-messages-button') return false;
      return !(hasSemantic && !tid && ga(ch, 'data-turn-idx') === null && elChildren(ch).length === 0 && !String(ch.textContent || '').trim());
    });
    const keepFrom = Math.max(0, turns.length - 2), activeSet = new Set();
    for (let i = 0; i < turns.length; i++) {
      if (i >= keepFrom || ga(turns[i], 'data-ag-cs-streaming-turn') === '1' || ga(turns[i], 'data-ag-hp-active-turn') === '1') activeSet.add(turns[i]);
    }
    return { convView, container, turns, activeSet };
  }

  const isChildOfActiveTurns = (turnNode, turnCtx) => {
    if (!turnNode || !turnCtx) return false;
    if (turnCtx.activeSet) return turnCtx.activeSet.has(turnNode);
    const ch = elChildren(turnCtx), idx = ch.indexOf(turnNode);
    return idx >= 0 && idx >= Math.max(0, ch.length - 2);
  };

  function hasExemptRunningIndicator(turn) {
    if (!turn) return false;
    if (hasAnyAttrOne(turn) || EXEMPT_RUN_TIDS.has(ga(turn, 'data-testid') || '')) return true;
    return Boolean(qs(turn, `${RUNNING_INDICATOR_SEL},[data-ag-hp-active-turn="1"],[data-ag-cs-streaming-turn="1"]`));
  }

  function isElementExempt(el, doc, cachedTurnCtx = null, streaming = null) {
    if (!el) return true;
    const streamActive = streaming === null ? ga(doc?.documentElement, ATTR_STREAMING) === '1' || ga(doc?.documentElement, ATTR_STREAM_ACTIVE) === '1' : streaming;
    const turnCtx = streamActive ? (cachedTurnCtx || resolveTurnContainerAndTurns(doc)) : null;
    for (let cur = el, steps = 0; cur && steps < 64; steps++, cur = cur.parentElement || null) {
      if (ga(cur, 'data-prism-session-running') !== null || ga(cur, 'data-composer-card') !== null || hasAnyAttrOne(cur)) return true;
      if (ga(cur, 'data-ag-cs-glide-running') === '1' && hasClassToken(cur, 'ag-cs-sidebar-glide-pill')) return true;
      const tid = ga(cur, 'data-testid') || '';
      if (EXEMPT_RUN_TIDS.has(tid) || COMPOSER_TIDS.has(tid) || hasClassToken(cur, 'surface-composer-card')) return true;
      const tag = String(cur.tagName || '').toUpperCase();
      if (tag === 'TEXTAREA' || tag === 'INPUT' || ga(cur, 'contenteditable') === 'true' || ga(cur, 'role') === 'textbox') return true;
      if (streamActive && turnCtx && cur.parentElement === turnCtx.container && isChildOfActiveTurns(cur, turnCtx)) return true;
    }
    return false;
  }

  function mountHostPerfAccelerator(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const doc = o.doc || (typeof document !== 'undefined' ? document : null);
    const win = o.root || (typeof window !== 'undefined' ? window : globalThis);
    const state = {
      status: 'active',
      motionLevel: String(o.config?.motionLevel || 'ultra'),
      performanceMode: String(o.config?.performanceMode || 'balanced'),
      observedCount: 0, offscreenCount: 0, histTurnsCount: 0, streamingActive: false, winBlurred: false,
    };

    let io = null, rootMo = null, viewMo = null, observedView = null, domBusUnsub = null, viewRaf = 0, viewTimer = 0;
    let hasInitialScan = false, lastTurnContainer = null;
    let isWinBlurred = false, blurBound = false;
    let observedSet = new WeakSet(), lastIntersectingMap = new WeakMap();
    const trackedNodes = new Set(), offscreenNodes = new Set(), histNodes = new Set();
    const readStreaming = () => isFn(o.isStreaming) ? o.isStreaming() : ga(doc?.documentElement, ATTR_STREAM_ACTIVE) === '1';

    function syncBlurState() {
      const rootEl = doc?.documentElement;
      if (!rootEl || state.status !== 'active') return;
      state.winBlurred = Boolean(doc.hidden || ga(rootEl, ATTR_WIN_BLUR) === '1');
      const paused = state.winBlurred && (state.performanceMode === 'performance' || ga(rootEl, ATTR_PERF_MODE) === 'performance');
      if (paused) { if (ga(rootEl, ATTR_BLUR) !== '1') sa(rootEl, ATTR_BLUR, '1'); }
      else if (ga(rootEl, ATTR_BLUR) !== null) ra(rootEl, ATTR_BLUR);
    }
    const onWinBlur = () => { isWinBlurred = false; syncBlurState(); };
    const onWinFocus = () => { isWinBlurred = false; syncBlurState(); };
    const onDocVis = () => { syncBlurState(); };
    function toggleBlurListeners(on) {
      const method = on ? 'addEventListener' : 'removeEventListener';
      win?.[method]?.('blur', onWinBlur); win?.[method]?.('focus', onWinFocus);
      doc?.[method]?.('visibilitychange', onDocVis);
      win?.[method]?.('dsh:prism:motion-visibility', onDocVis);
    }

    function ensureStyleTag() {
      if (!doc || !isFn(doc.getElementById)) return null;
      let el = doc.getElementById(STYLE_ID);
      if (!el && isFn(doc.createElement)) {
        el = doc.createElement('style');
        el.id = STYLE_ID;
        sa(el, 'data-ag-prism-owned', '1');
        el.textContent = HOST_PERF_CSS;
        (doc.head || doc.documentElement)?.appendChild?.(el);
      } else if (el && el.textContent !== HOST_PERF_CSS) {
        el.textContent = HOST_PERF_CSS;
      }
      return el;
    }

    function untrackNode(node, obs) {
      if (!node) return;
      try { obs?.unobserve?.(node); } catch {}
      observedSet.delete(node);
      lastIntersectingMap.delete(node);
      ra(node, ATTR_OFFSCREEN);
      offscreenNodes.delete(node);
      trackedNodes.delete(node);
    }

    function reconcileOffscreenNode(el, turnCtx, exemptMemo) {
      if (!el) return;
      const isOffscreen = lastIntersectingMap.get(el) === false;
      let exempt = false;
      if (isOffscreen) {
        if (exemptMemo && exemptMemo.has(el)) exempt = exemptMemo.get(el);
        else { exempt = isElementExempt(el, doc, turnCtx, state.streamingActive); if (exemptMemo) exemptMemo.set(el, exempt); }
      }
      if (isOffscreen && !exempt) {
        if (ga(el, ATTR_OFFSCREEN) !== '1') sa(el, ATTR_OFFSCREEN, '1');
        offscreenNodes.add(el);
      } else {
        if (ga(el, ATTR_OFFSCREEN) !== null) ra(el, ATTR_OFFSCREEN);
        offscreenNodes.delete(el);
      }
      state.offscreenCount = offscreenNodes.size;
    }

    function reconcileAllTracked(turnCtx) {
      const exemptMemo = new WeakMap();
      for (const node of trackedNodes) reconcileOffscreenNode(node, turnCtx, exemptMemo);
    }

    function onIntersect(entries) {
      if (state.status !== 'active' || !Array.isArray(entries)) return;
      const turnCtx = resolveTurnContainerAndTurns(doc);
      const exemptMemo = new WeakMap();
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i], target = entry && entry.target;
        if (!target || !trackedNodes.has(target)) continue;
        lastIntersectingMap.set(target, Boolean(entry.isIntersecting));
        reconcileOffscreenNode(target, turnCtx, exemptMemo);
      }
    }

    function ensureIo() {
      if (io || state.status !== 'active') return io;
      const IO = (win && win.IntersectionObserver) || (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : null);
      if (!isFn(IO)) return null;
      try {
        const currentIo = new IO((entries) => {
          if (io !== currentIo || state.status !== 'active') return;
          onIntersect(entries);
        }, { rootMargin: '120px 0px', threshold: 0 });
        io = currentIo;
        observedSet = new WeakSet();
      } catch { io = null; }
      return io;
    }

    function detachViewObserver() {
      if (viewRaf) { win?.cancelAnimationFrame?.(viewRaf); viewRaf = 0; }
      if (viewTimer) { (win?.clearTimeout || clearTimeout)(viewTimer); viewTimer = 0; }
      if (viewMo) { try { viewMo.disconnect?.(); } catch {} viewMo = null; }
      observedView = null;
    }

    function clearHistMarks() {
      detachViewObserver();
      for (const node of histNodes) ra(node, ATTR_HIST);
      histNodes.clear();
      for (const node of qsa(doc, `[${ATTR_HIST}]`)) ra(node, ATTR_HIST);
      if (doc?.documentElement) ra(doc.documentElement, ATTR_STREAMING);
      state.histTurnsCount = 0;
      state.streamingActive = false;
    }

    function syncStreamingState(turnCtxArg = null) {
      if (state.status !== 'active' || !doc) return null;
      const rootEl = doc.documentElement;
      if (!readStreaming()) { clearHistMarks(); return null; }
      state.streamingActive = true;
      if (rootEl && ga(rootEl, ATTR_STREAMING) !== '1') sa(rootEl, ATTR_STREAMING, '1');
      const turnCtx = turnCtxArg || resolveTurnContainerAndTurns(doc);
      const targetContainer = turnCtx.container || turnCtx.convView || null;
      attachViewObserver(targetContainer);
      if (!targetContainer) {
        for (const node of histNodes) ra(node, ATTR_HIST);
        histNodes.clear();
        state.histTurnsCount = 0;
        return turnCtx;
      }
      const turns = turnCtx.turns, keepFrom = Math.max(0, turns.length - 2), nextHist = new Set();
      for (let i = 0; i < keepFrom; i++) {
        if (turns[i] && !hasExemptRunningIndicator(turns[i])) nextHist.add(turns[i]);
      }
      for (const prev of histNodes) if (!nextHist.has(prev)) ra(prev, ATTR_HIST);
      for (const node of nextHist) if (ga(node, ATTR_HIST) !== '1') sa(node, ATTR_HIST, '1');
      for (let i = keepFrom; i < turns.length; i++) if (ga(turns[i], ATTR_HIST) !== null) ra(turns[i], ATTR_HIST);
      histNodes.clear();
      for (const node of nextHist) histNodes.add(node);
      state.histTurnsCount = histNodes.size;
      return turnCtx;
    }

    function scanAnimations(turnCtxArg = null) {
      if (state.status !== 'active' || !doc) return;
      const obs = ensureIo();
      const turnCtx = turnCtxArg || resolveTurnContainerAndTurns(doc);
      lastTurnContainer = turnCtx.container || turnCtx.convView || null;
      hasInitialScan = true;
      const matched = qsa(doc, TRACK_SELECTOR).filter(matchesTrackSelector), liveSet = new Set(matched), exemptMemo = new WeakMap();
      for (const prev of [...trackedNodes]) if (!liveSet.has(prev) || prev.isConnected === false) untrackNode(prev, obs);
      for (let i = 0; i < matched.length; i++) {
        const el = matched[i];
        if (!el) continue;
        trackedNodes.add(el);
        reconcileOffscreenNode(el, turnCtx, exemptMemo);
        if (obs && !observedSet.has(el)) { try { obs.observe(el); observedSet.add(el); } catch {} }
      }
      state.observedCount = trackedNodes.size;
      state.offscreenCount = offscreenNodes.size;
    }

    function scanNow() {
      if (state.status !== 'active') return getStatus();
      ensureStyleTag();
      syncBlurState();
      if (doc?.documentElement && ga(doc.documentElement, ATTR_HOST_PERF) !== '1') sa(doc.documentElement, ATTR_HOST_PERF, '1');
      const turnCtx = resolveTurnContainerAndTurns(doc);
      syncStreamingState(turnCtx);
      scanAnimations(turnCtx);
      return getStatus();
    }

    function attachViewObserver(targetContainer) {
      if (!targetContainer || state.status !== 'active') { detachViewObserver(); return; }
      if (observedView === targetContainer && viewMo) return;
      detachViewObserver();
      const MO = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!isFn(MO)) return;
      try {
        const currentMo = new MO(() => {
          if (viewMo !== currentMo || state.status !== 'active' || viewRaf || viewTimer) return;
          const flush = () => {
            if (viewMo !== currentMo) return;
            viewRaf = viewTimer = 0;
            if (state.status !== 'active') return;
            const turnCtx = resolveTurnContainerAndTurns(doc);
            syncStreamingState(turnCtx); reconcileAllTracked(turnCtx);
          };
          if (isFn(win?.requestAnimationFrame)) viewRaf = win.requestAnimationFrame(flush);
          else viewTimer = (win?.setTimeout || setTimeout)(flush, 16);
        });
        viewMo = currentMo;
        viewMo.observe(targetContainer, { childList: true });
        observedView = targetContainer;
      } catch { viewMo = null; observedView = null; }
    }

    function collectAnimInSubtree(node, outSet) {
      if (!node || (node.nodeType && node.nodeType !== 1)) return;
      if (matchesTrackSelector(node)) outSet.add(node);
      const desc = qsa(node, TRACK_SELECTOR);
      for (let i = 0; i < desc.length; i++) if (matchesTrackSelector(desc[i])) outSet.add(desc[i]);
    }

    function handleDomBusRecords(recs) {
      if (state.status !== 'active' || !doc) return;
      if (!hasInitialScan) { scanNow(); return; }
      const list = Array.isArray(recs) ? recs : [];
      const turnCtx = resolveTurnContainerAndTurns(doc);
      const nextContainer = turnCtx.container || turnCtx.convView || null;
      const containerChanged = nextContainer !== lastTurnContainer;
      if (state.streamingActive || readStreaming()) syncStreamingState(turnCtx);
      if (containerChanged) { lastTurnContainer = nextContainer; scanAnimations(turnCtx); return; }
      const obs = ensureIo(), toAdd = new Set(), toRemove = new Set(), toReconcile = new Set();
      let needsStreamResync = false;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        if (!m) continue;
        if (m.type === 'childList') {
          // A collapsed control can gain message/code content after its initial render.
          for (const node of trackedNodes) if (ga(node, 'aria-expanded') === 'false' && node.contains?.(m.target) && !matchesTrackSelector(node)) toRemove.add(node);
          const rem = m.removedNodes, add = m.addedNodes;
          for (let j = 0; rem && j < rem.length; j++) {
            collectAnimInSubtree(rem[j], toRemove);
            if (state.streamingActive && !needsStreamResync && hasExemptRunningIndicator(rem[j])) needsStreamResync = true;
          }
          for (let j = 0; add && j < add.length; j++) {
            if (add[j] && add[j].isConnected !== false) {
              collectAnimInSubtree(add[j], toAdd);
              if (state.streamingActive && !needsStreamResync && hasExemptRunningIndicator(add[j])) needsStreamResync = true;
            }
          }
          if (state.streamingActive && m.target && (m.target === nextContainer || m.target === turnCtx.convView)) needsStreamResync = true;
        } else if (m.type === 'attributes' && m.target) {
          const tgt = m.target;
          if (matchesTrackSelector(tgt)) toAdd.add(tgt);
          else if (trackedNodes.has(tgt)) toRemove.add(tgt);
          if (trackedNodes.has(tgt)) toReconcile.add(tgt);
          // Class/role changes often affect large message containers. Reconcile
          // the small tracked set rather than querying their entire subtree.
          for (const node of trackedNodes) if (tgt.contains?.(node)) toReconcile.add(node);
          // Native seats can acquire message/composer identity without adding
          // children. Retire containment on a now-unsafe collapsed ancestor.
          for (const node of trackedNodes) if (ga(node, 'aria-expanded') === 'false' && node.contains?.(tgt) && !matchesTrackSelector(node)) toRemove.add(node);
          if (state.streamingActive && STREAM_RESYNC_ATTRS.has(m.attributeName)) needsStreamResync = true;
        }
      }
      if (needsStreamResync) syncStreamingState(turnCtx);
      for (const prev of [...trackedNodes]) if ((prev.isConnected === false || toRemove.has(prev)) && !toAdd.has(prev)) untrackNode(prev, obs);
      const exemptMemo = new WeakMap();
      for (const el of toAdd) {
        if (el.isConnected === false) continue;
        trackedNodes.add(el);
        if (obs && !observedSet.has(el)) { try { obs.observe(el); observedSet.add(el); } catch {} }
        toReconcile.add(el);
      }
      if (needsStreamResync) for (const node of trackedNodes) toReconcile.add(node);
      for (const el of toReconcile) if (trackedNodes.has(el)) reconcileOffscreenNode(el, turnCtx, exemptMemo);
      state.observedCount = trackedNodes.size;
      state.offscreenCount = offscreenNodes.size;
    }

    function attachObservers() {
      if (state.status !== 'active' || !doc?.documentElement) return;
      const MO = (win && win.MutationObserver) || (typeof MutationObserver !== 'undefined' ? MutationObserver : null);
      if (!rootMo && isFn(MO)) {
        try {
          rootMo = new MO(() => {
            if (state.status !== 'active') return;
            syncBlurState();
            const turnCtx = resolveTurnContainerAndTurns(doc);
            syncStreamingState(turnCtx);
            const nextContainer = turnCtx.container || turnCtx.convView || null;
            if (nextContainer !== lastTurnContainer || !hasInitialScan) { scanAnimations(turnCtx); return; }
            reconcileAllTracked(turnCtx);
          });
          rootMo.observe(doc.documentElement, { attributes: true, attributeFilter: [ATTR_STREAM_ACTIVE, ATTR_WIN_BLUR, ATTR_PERF_MODE] });
        } catch { rootMo = null; }
      }
      if (!blurBound) { blurBound = true; toggleBlurListeners(true); }
      const bus = o.domBus || (win && win.__agPrismDomBus);
      if (!domBusUnsub && bus && isFn(bus.subscribe)) {
        try {
          domBusUnsub = bus.subscribe('host-perf-accelerator', handleDomBusRecords, {
            doc, win, priority: 'low', throttleMs: 60,
            observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: BUS_ATTR_FILTER },
          });
        } catch { domBusUnsub = null; }
      }
    }

    function detachObservers() {
      if (io) { try { io.disconnect?.(); } catch {} io = null; }
      observedSet = new WeakSet();
      if (rootMo) { try { rootMo.disconnect?.(); } catch {} rootMo = null; }
      detachViewObserver();
      if (domBusUnsub) { try { domBusUnsub(); } catch {} domBusUnsub = null; }
      if (blurBound) { blurBound = false; toggleBlurListeners(false); }
    }

    function destroy() {
      if (state.status === 'destroyed') return getStatus();
      state.status = 'destroyed';
      isWinBlurred = false; state.winBlurred = false;
      detachObservers();
      for (const node of offscreenNodes) ra(node, ATTR_OFFSCREEN);
      for (const node of trackedNodes) ra(node, ATTR_OFFSCREEN);
      offscreenNodes.clear();
      trackedNodes.clear();
      lastIntersectingMap = new WeakMap();
      hasInitialScan = false;
      lastTurnContainer = null;
      clearHistMarks();
      for (const node of qsa(doc, `[${ATTR_OFFSCREEN}]`)) ra(node, ATTR_OFFSCREEN);
      try { doc?.getElementById?.(STYLE_ID)?.remove?.(); } catch {}
      if (doc?.documentElement) { ra(doc.documentElement, ATTR_STREAMING); ra(doc.documentElement, ATTR_HOST_PERF); ra(doc.documentElement, ATTR_BLUR); }
      state.observedCount = 0; state.offscreenCount = 0; state.histTurnsCount = 0; state.streamingActive = false;
      return getStatus();
    }

    function sync(nextCfg) {
      const cfg = nextCfg && typeof nextCfg === 'object' ? nextCfg : {};
      if (!isEnabledCfg(cfg)) return destroy();
      state.status = 'active';
      state.motionLevel = String(cfg.motionLevel || state.motionLevel || 'ultra');
      state.performanceMode = String(cfg.performanceMode || state.performanceMode || 'balanced');
      attachObservers();
      return scanNow();
    }

    function getStatus() {
      return {
        status: state.status, motionLevel: state.motionLevel, performanceMode: state.performanceMode,
        observedCount: state.observedCount, offscreenCount: state.offscreenCount,
        histTurnsCount: state.histTurnsCount, streamingActive: state.streamingActive,
        winBlurred: state.winBlurred,
      };
    }

    function getDebugState() {
      return {
        destroyed: state.status === 'destroyed',
        hasIo: Boolean(io), hasRootMo: Boolean(rootMo), hasViewMo: Boolean(viewMo),
        observedView, hasDomBus: Boolean(domBusUnsub), ...getStatus(),
      };
    }

    if (!isEnabledCfg(o.config)) destroy(); else sync(o.config || {});
    return { sync, destroy, scanNow, getStatus, getDebugState, _onIntersect: onIntersect };
  }

  return { STYLE_ID, ANIM_SELECTOR, HOST_PERF_CSS, resolveTurnContainerAndTurns, isElementExempt, mountHostPerfAccelerator };
});
