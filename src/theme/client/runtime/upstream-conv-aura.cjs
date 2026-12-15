// SPDX-License-Identifier: GPL-3.0-only
// Obsidian Prism — Conversation Horizon Aura Controller (.ag-cs-conv-aura-host)
// DeepSeek Harness host, lifecycle and beta.10 phase optics adaptation, modified 2026-12-15.
(function (root) {
  'use strict';
  const M = Math, G = root || (typeof globalThis !== 'undefined' ? globalThis : window);
  if (!G) return;
  const getD = () => (typeof document !== 'undefined' ? document : null), isF = (v) => typeof v === 'function';

  const CONV_AURA_HEIGHT_RATIO = 0.32, START_MS = 1150, COMP_MS = 1400, IDLE_MS = 1200, DEC_MS = 1600, DEC_CLR_MS = 400;
  const ERR_MS = 900, LONG_TH_MS = 15000, LONG_C_MS = 1200, FOC_MS = 600, LIFT_MS = 720;
  const scaleConvReach = (r) => M.max(0.08, M.min(0.98, +(r / CONV_AURA_HEIGHT_RATIO).toFixed(4)));
  const clamp01 = (v, fb = 1) => { const n = Number(v); return Number.isFinite(n) ? M.max(0, M.min(1, n)) : fb; };
  const CONV_PERF_GLOW_SCALE = 0.5;
  function isVisibleAuraNode(el, syncVis = false) {
    if (!el || el.hidden === true || el.isConnected === false || el.getAttribute?.('aria-hidden') === 'true') return false;
    const off = el.getAttribute?.('data-ag-offscreen'), st = el.style;
    if ((off != null && off !== '0' && off !== 'false') || (st && (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0'))) return false;
    if (el.closest?.('[hidden], .hidden, [aria-hidden="true"], [data-ag-offscreen="1"]') || (G.__agDomBus || G.__agPrismDomBus)?.isSkipped?.(el)) return false;
    return !syncVis || !el.checkVisibility || Boolean(el.checkVisibility());
  }

  const mkSc = () => (isF(G.WeakMap) ? new WeakMap() : new Map()), runCache = mkSc(), decCache = mkSc();
  let cacheEpoch = 1, cachedErrorAt = -1;
  const seenErrorNodes = isF(G.WeakSet) ? new WeakSet() : null;
  const wantSyncVis = (a) => a === 'sync' || Boolean(a && typeof a === 'object' && a.syncVis === true);
  const readNowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  const RUNNING_SEL =
    '[data-composer-submit][data-composer-stop], [data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-testid="agent-loading"], [data-testid="thinking-collapsible-trigger"][data-op-thought-state="streaming"]';
  const DECISION_SEL = '[data-testid="interaction-takeover-card"], [data-testid="side-question-panel"]';
  const SUBAGENT_SEL = '[data-testid="subagent-tab-conversation"], [data-testid="side-question-tab-content"], [data-testid="side-question-tab-conversation"], [data-side-panel-body], [data-sidebar-root]';
  const CV_SEL = '[data-testid="conversation-view"]';
  const selectorOf = (selector) => typeof selector === 'string' && selector.trim() ? selector : CV_SEL;

  function isWithinScope(el, scope, cvSel = CV_SEL) {
    if (!el) return false;
    const d = getD();
    if (!scope || scope === d || el === scope) return true;
    if (isF(scope.contains) && scope.contains(el)) return true;
    const ownerView = el.closest?.(cvSel) || null;
    if (ownerView) return ownerView === scope;
    const allViews = isF(d?.querySelectorAll) ? d.querySelectorAll(cvSel) : null;
    return !allViews || allViews.length <= 1;
  }

  function isLiveMatchedIndicator(el, sel, syncVis = false, scope = null, cvSel = CV_SEL) {
    return !!(
      el && el.isConnected === true && typeof el.nodeType === 'number' && isF(el.matches) &&
      el.matches(sel) && !el.closest?.(SUBAGENT_SEL) && isWithinScope(el, scope, cvSel) && isVisibleAuraNode(el, syncVis)
    );
  }

  function queryScopedIndicator(scope, sel, syncVis, cvSel = CV_SEL) {
    for (const n of scope.querySelectorAll(sel)) {
      if (n.closest?.(SUBAGENT_SEL)) continue;
      if (isVisibleAuraNode(n, syncVis)) return n;
    }
    const d = getD();
    if (scope !== d && isF(d?.querySelectorAll)) {
      const allViews = d.querySelectorAll(cvSel);
      const singlePane = !allViews || allViews.length <= 1;
      for (const n of d.querySelectorAll(sel)) {
        if (n.closest?.(SUBAGENT_SEL)) continue;
        const ownerView = n.closest?.(cvSel) || null;
        if (ownerView && ownerView !== scope) continue;
        if (!ownerView && !singlePane) continue;
        if (isVisibleAuraNode(n, syncVis)) return n;
      }
    }
    return null;
  }

  function queryCachedScope(cache, sel, syncOpt, scopeEl, cvSel = CV_SEL) {
    const d = getD();
    if (!d) return false;
    const scope = isF(scopeEl?.querySelectorAll) ? scopeEl : d;
    const syncVis = wantSyncVis(syncOpt), now = readNowMs();
    const cur = cache.get(scope);
    if (cur && cur.ep === cacheEpoch && cur.at >= 0 && M.abs(now - cur.at) < 200 && (!syncVis || cur.sync)) return cur.val;
    if (cur && isLiveMatchedIndicator(cur.el, sel, syncVis, scope, cvSel)) {
      cur.ep = cacheEpoch; cur.val = true; cur.at = now; cur.sync = syncVis;
      return true;
    }
    const el = queryScopedIndicator(scope, sel, syncVis, cvSel);
    const val = !!el;
    cache.set(scope, { ep: cacheEpoch, val, at: now, el, sync: syncVis });
    return val;
  }

  function isConvRunning(syncOpt = false, scopeEl = null, cvSel = CV_SEL) {
    return queryCachedScope(runCache, RUNNING_SEL, syncOpt, scopeEl, cvSel);
  }

  function isAwaitingDecision(syncOpt = false, scopeEl = null, cvSel = CV_SEL) {
    return queryCachedScope(decCache, DECISION_SEL, syncOpt, scopeEl, cvSel);
  }

  function consumeFreshDomError(convView) {
    const d = getD();
    if (!seenErrorNodes || !d) return false;
    const now = readNowMs();
    if (cachedErrorAt >= 0 && M.abs(now - cachedErrorAt) < 240) return false;
    cachedErrorAt = now;
    const scope = convView || d;
    if (!isF(scope.querySelectorAll)) return false;
    const errs = scope.querySelectorAll('.ag-cs-thinking-spark[data-state="error"], [data-testid="agent-error"], [role="alert"][data-error="true"]');
    let hitFresh = false;
    for (const n of errs) {
      if (n.closest?.(SUBAGENT_SEL)) continue;
      if (!seenErrorNodes.has(n) && isVisibleAuraNode(n)) { seenErrorNodes.add(n); hitFresh = true; }
    }
    return hitFresh;
  }

  const DRAW_EXTRA_BUF = { reach: 0.5, prism: 0, surge: 0, speed: 0, semantic: 'none', ambientIntensity: 1, still: false, spectrum: undefined };

  function fillOptics(out, strength, reach, prism, surge, speed, semantic, frameMs) {
    out.strength = strength; out.reach = reach; out.prism = prism; out.surge = surge;
    out.speed = speed; out.semantic = semantic; out.frameMs = frameMs;
    return out;
  }

  // beta.10 conv-aura.js:101-132. Pane-relative reach is scaled once at draw time.
  const DA_V = [.70, .82, .94, .92, .98, .265, .298];
  const DA_B = [.52, .63, .76, .86, .93, .230, .260];
  const DA_S = [.34, .44, .58, .76, .84, .195, .222];
  const DA_L = [.52, .64, .78, .26, .70, .160, .220];
  const gDa = (dark, tier) => !dark ? DA_L : tier === 'vivid' ? DA_V : tier === 'balanced' ? DA_B : DA_S;
  const smoothStep = (a, b, x) => {
    const t = clamp01((x - a) / (b - a), 0);
    return t * t * (3 - 2 * t);
  };

  function computeConvAuraOptics(phase, phaseAt, now, dark, wasRunning, out = {}, da = 'subtle') {
    const [idleStr, runBase, peakStr, idlePrism, runPrism, idleReach, runReach] = gDa(dark, da);
    const prog = (ms) => { const v = (now - phaseAt) / ms; return v < 0 ? 0 : v > 1 ? 1 : v; };
    const ep = (ms, pw) => 1 - M.pow(1 - prog(ms), pw);
    const fx = (n) => Number(n.toFixed(4));
    const f = (s, r, p, u, v, m, ms) => fillOptics(out, s, scaleConvReach(r), p, u, v, m, ms);
    if (phase === 'start') {
      const p = prog(START_MS), s = M.sin(p * M.PI);
      const endStr = wasRunning ? runBase : idleStr, endFullReach = wasRunning ? runReach : idleReach;
      const rawReach = p <= 0.5 ? idleReach + (0.26 - idleReach) * s : endFullReach + (0.26 - endFullReach) * s;
      const endPrism = wasRunning ? runPrism : idlePrism, settleEase = M.pow(p, 2.4), endSpeed = wasRunning ? 1.45 : 0.72;
      return f(
        p <= 0.5 ? idleStr + (peakStr - idleStr) * s : endStr + (peakStr - endStr) * s,
        rawReach,
        p <= 0.5 ? idlePrism + (0.74 - idlePrism) * s : endPrism + (0.74 - endPrism) * s,
        fx(0.50 * (1 - 0.32 * settleEase)), fx(1.95 - (1.95 - endSpeed) * settleEase), 'none', 22
      );
    }
    if (phase === 'running') {
      return f(runBase + (dark ? 0.035 : 0.045) * M.sin(now * 0.0021), runReach, runPrism, 0.025 * (1 + M.sin(now * 0.0016)), 1.45, 'none', 32);
    }
    if (phase === 'awaiting-decision') {
      const p = prog(DEC_MS), wave = p < 1 ? M.sin(p * M.PI * 2) * (1 - 0.35 * p) : 0, baseHold = dark ? 0.22 : 0.42;
      return f(M.max(0.08, baseHold + (dark ? 0.045 : 0.065) * wave), 0.18 + 0.025 * M.max(0, wave), 0.32, p < 1 ? fx(0.12 * wave) : 0, p < 1 ? 0.85 : 0, 'awaiting-decision', 36);
    }
    if (phase === 'decision-clear') {
      const ease = ep(DEC_CLR_MS, 2), startHold = dark ? 0.22 : 0.42;
      return f(startHold * (1 - ease), 0.18 - 0.04 * ease, 0.24 * (1 - ease), -0.14 * (1 - ease), 0.65 * (1 - ease), 'awaiting-decision', 28);
    }
    if (phase === 'error-halted') {
      const ease = ep(ERR_MS, 2.2), peakErr = dark ? 0.26 : 0.46;
      return f(peakErr * (1 - ease), 0.21 - 0.09 * ease, 0.36 * (1 - ease), fx(-0.44 * (1 - ease)), 0.9 * (1 - 0.6 * ease), 'error-halted', 28);
    }
    if (phase === 'long-task-complete') {
      const ease = ep(LONG_C_MS, 2.05), startStr = dark ? 0.36 : 0.62, holdStr = dark ? 0.16 : 0.30;
      return f(startStr + (holdStr - startStr) * ease, 0.24 + (0.17 - 0.24) * ease, 0.52 + (0.24 - 0.52) * ease, fx(-0.48 * (1 - ease * 0.92)), 1.25 + (0.55 - 1.25) * ease, 'long-task-complete', 28);
    }
    if (phase === 'focus-fade') {
      const ease = ep(FOC_MS, 2), holdStr = dark ? 0.16 : 0.30;
      return f(holdStr + (idleStr - holdStr) * ease, 0.17 + (0.16 - 0.17) * ease, 0.24 + (idlePrism - 0.24) * ease, 0, 0.55 + (0.72 - 0.55) * ease, 'none', 32);
    }
    if (phase === 'complete') {
      const ease = ep(COMP_MS, 2.1), startStr = dark ? 0.38 : 0.70;
      return f(startStr + (idleStr - startStr) * ease, 0.24 + (0.16 - 0.24) * ease, 0.76 + (idlePrism - 0.76) * ease, -0.36 * (1 - ease * 0.85), 1.45 + (0.72 - 1.45) * ease, 'none', 28);
    }
    const wave = 0.65 * M.sin(now * 0.00084) + 0.35 * M.sin(now * 0.00051 + 1.3);
    return f(idleStr * (1 + (dark ? 0.048 : 0.056) * wave), idleReach + 0.008 * wave, idlePrism, 0, 0.72, 'none', 110);
  }

  // beta.10 conv-aura.js:619-635. Keep preview, fallback and native paints on
  // the same curve. Never dim the decision, error or completion signals.
  function computeConvAuraFrame(phase, phaseAt, now, dark, wasRunning, tier, warm, liftElapsed = -1, out = {}) {
    const optics = computeConvAuraOptics(phase, phaseAt, now, dark, wasRunning, out, tier);
    const strengthScale = dark && warm ? .9 : 1, reachScale = dark && warm ? .93 : 1;
    if (liftElapsed < 0 || liftElapsed >= LIFT_MS) {
      if (dark && warm && optics.semantic === 'none') {
        optics.strength *= strengthScale;
        optics.reach = M.max(.08, M.min(.98, +(optics.reach * reachScale).toFixed(4)));
      }
      return optics;
    }
    const p = clamp01(liftElapsed / LIFT_MS, 0);
    const [, running, , , prism, , reach] = gDa(dark, tier);
    if (!dark) {
      const ease = 1 - M.pow(1 - p, 2.25);
      return fillOptics(out, .78 + (running - .78) * ease, scaleConvReach(.28 + (reach - .28) * ease),
        .45 + (prism - .45) * ease, .28 * (1 - ease), 1.55 - .1 * ease, 'none', 16);
    }
    const curve = p * p * (3 - 2 * p), ease = 1 - M.pow(1 - p, 2.35);
    const blend = M.pow(smoothStep(.08, .96, p), 1.48);
    const wave = M.sin(p * M.PI) * (1 - .25 * p) * smoothStep(.02, .28, p);
    const target = running * strengthScale, from = M.min(.11, target * .16);
    const targetReach = reach * reachScale, fromReach = .086 * reachScale;
    return fillOptics(out, from + (target - from) * (.42 * curve + .58 * ease) + .045 * wave,
      scaleConvReach(fromReach + (targetReach - fromReach) * (.35 * curve + .65 * ease) + .018 * wave),
      .02 + (prism - .02) * blend, +(.12 * wave).toFixed(4), .78 + .52 * ease, 'none', 16);
  }

  function invokeConvGlowDraw(glow, now, dark, still, opt, ambientIntensity = 1, spectrum = undefined, wallpaper = null) {
    if (!glow) return false;
    try {
      const extra = DRAW_EXTRA_BUF;
      extra.reach = opt.reach; extra.prism = opt.prism; extra.surge = opt.surge; extra.speed = opt.speed;
      extra.wpPalette = wallpaper?.palette ?? null;
      extra.wpPaletteKey = wallpaper?.key ?? '';
      extra.conv = true;
      extra.semantic = opt.semantic || 'none'; extra.ambientIntensity = ambientIntensity;
      extra.still = !!(still); extra.spectrum = spectrum !== undefined && spectrum !== null ? spectrum : undefined;
      if (still && isF(glow.drawStaticSnapshot)) {
        return glow.drawStaticSnapshot(now, dark, opt.strength, extra) !== false;
      }
      if (isF(glow.draw)) return glow.draw(now, dark, opt.strength, extra) !== false;
    } catch {}
    return false;
  }

  function createConvAuraController({
    isDestroyed,
    isHomeRippleEnabled,
    isMotionStandardOrUltra,
    isDarkTheme,
    getMinFrameGapMs,
    getAmbientIntensity,
    getSpectrumMode,
    isWindowFocused,
    rippleCore,
    rippleWorker,
    setAttrIfChanged,
    runGuardedMut,
    conversationViewSelector,
    getActiveSessionId,
    getSeatParent,
    onRestingFrame,
  }) {
    const cvSel = selectorOf(conversationViewSelector);
    let convAura = null, preferredView = null, overrideAmbient = null, overrideSpectrum = null;
    let externalAwaiting = null, externalErrorPending = false;
    const WB = 'data-prism-motion-occluded', PM_A = 'data-ag-cs-perf-mode';
    const PP_OPEN = 'data-ag-pp-open';
    const getHtml = () => getD()?.documentElement || null;
    const ga = (k) => getHtml()?.getAttribute?.(k);
    const rw = () => rippleWorker;
    const getPerfMode = () => String(getHtml()?.dataset?.agCsPerfMode || ga(PM_A) || '').trim().toLowerCase();
    const isPerf = (m = getPerfMode()) => m === 'performance' || m === 'eco';
    const isAB = () => ga(WB) === '1';
    const isPpOpen = () => ga(PP_OPEN) === '1' && isPerf();
    const isH = () => !!(getD()?.hidden);
    const isP = () => !!(isH() || isAB() || isPpOpen());

    function normAmbientVal(v) {
      const n = v == null || v === '' ? 1 : Number(v);
      return !Number.isFinite(n) ? 1 : n <= 0 ? 0 : n > 1 ? M.min(1, n / 100) : n;
    }

    function resolveAmbient() {
      if (overrideAmbient !== null) return normAmbientVal(overrideAmbient);
      if (isF(getAmbientIntensity)) return normAmbientVal(getAmbientIntensity());
      try {
        const raw = ga('data-ag-cs-ambient');
        if (raw !== null && raw !== '') return normAmbientVal(raw);
      } catch {}
      return 1;
    }

    // beta.10 conv-aura.js:151–176. The surface owner publishes after writing
    // its four glow stops. Never read computed styles from the animation loop.
    function readWallpaper() {
      const html = getHtml(), live = ga('data-ag-wp-live');
      if (!live || !html) return null;
      const persona = (ga('data-ag-wp-persona') || '').trim().toLowerCase();
      const silver = persona === 'achromatic-silver' || ga('data-ag-wp-mono') === '1';
      const readStops = (style) => {
        const read = k => (style?.getPropertyValue('--ag-wp-' + k) || style?.getPropertyValue('--ag-wp-' + k + '-rgb') || '').trim();
        return [0, 1, 2, 3].map(i => read('glow-' + i) || read('prism-' + i)).filter(Boolean);
      };
      let colors = [];
      if (persona !== 'mono' && ga('data-ag-wp-tint') !== '0') {
        colors = readStops(html.style);
        if (!colors.length) colors = readStops(html.ownerDocument?.defaultView?.getComputedStyle?.(html));
      }
      const mono = persona === 'mono' || (silver && !colors.length);
      return { palette: mono ? { mono: 1 } : colors.length ? { colors } : null,
        key: JSON.stringify([live, persona, silver, colors]), scale: silver || mono ? .72 : .85, mono };
    }

    function resolveSpectrum() {
      const sp = overrideSpectrum ?? getSpectrumMode?.();
      return (!sp || sp === 'follow' || sp === 'default') && isDarkTheme() && ga('data-ag-cs-dark-aura-style') === 'neon' ? 'neon' : sp;
    }

    function checkWindowFocused() {
      if (isF(isWindowFocused)) return !!(isWindowFocused());
      const d = getD();
      try { return isF(d?.hasFocus) ? !!(d.hasFocus()) : true; } catch { return true; }
    }

    function isValidConvView(cv) {
      return !!(cv && cv.isConnected !== false && cv.matches?.(cvSel) && !cv.closest?.('.agy-home, [hidden], [aria-hidden="true"]') && !cv.closest?.(SUBAGENT_SEL) && !cv.querySelector?.('.agy-home'));
    }

    function resolveConvViewTarget(target) {
      if (!target) return null;
      const cv = target.matches?.(cvSel) ? target : target.closest?.(cvSel);
      return isValidConvView(cv) ? cv : null;
    }

    function findConvAuraView() {
      const d = getD();
      if (!d || !isHomeRippleEnabled() || d.querySelector('.agy-home')) return null;
      const session = getActiveSessionId?.();
      if (session !== undefined) {
        for (const view of d.querySelectorAll(cvSel)) {
          if (view.getAttribute('data-conversation-session') === session && isValidConvView(view)) return view;
        }
      }
      if (isValidConvView(preferredView)) return preferredView;
      preferredView = null;
      const actCv = resolveConvViewTarget(d.activeElement);
      if (actCv) return actCv;
      if (convAura && isValidConvView(convAura.convView)) return convAura.convView;
      for (const cv of d.querySelectorAll(cvSel)) {
        if (isValidConvView(cv)) return cv;
      }
      return null;
    }

    const bindFW = (m, fn, o) => {
      try {
        if (typeof window !== 'undefined') { window[m]?.('focus', fn, o); window[m]?.('pointermove', fn, o); }
        getD()?.[m]?.('pointerenter', fn, o);
      } catch {}
    };

    function detFW(st) {
      const fn = st?.onUserReturn;
      if (!fn) return;
      st.onUserReturn = null;
      bindFW('removeEventListener', fn);
    }

    const setPh = (st, ph, t) => { st.phase = ph; st.phaseAt = t; setAttrIfChanged(st.host, 'data-aura-phase', ph); };
    function attFW(st) {
      if (!st || st.onUserReturn) return;
      const onR = () => {
        detFW(st);
        if (!convAura || convAura !== st || !st.unfocusedHold) return;
        st.unfocusedHold = false; st.sleepReason = '';
        setPh(st, 'focus-fade', readNowMs());
        st.wake(true);
      };
      st.onUserReturn = onR;
      bindFW('addEventListener', onR, { once: true, passive: true });
    }

    function advancePhase(now = readNowMs()) {
      const a = convAura;
      if (!a || !a.host || !a.host.isConnected) return 'off';
      if (a.routeHeld) return a.phase;
      const scope = a.convView || null, rNow = isConvRunning(false, scope, cvSel);
      const aNow = externalAwaiting !== null ? !!(externalAwaiting) : isAwaitingDecision(false, scope, cvSel);
      const fErr = externalErrorPending || (!rNow && consumeFreshDomError(scope));
      if (externalErrorPending) externalErrorPending = false;

      if (fErr) {
        detFW(a);
        a.wasRunning = a.decisionHolding = a.unfocusedHold = false; a.sleepReason = ''; a.phase = 'error-halted'; a.phaseAt = now;
      } else if (aNow) {
        detFW(a);
        a.wasRunning = rNow; a.unfocusedHold = false;
        if (a.phase !== 'awaiting-decision') { a.decisionHolding = false; a.sleepReason = ''; a.phase = 'awaiting-decision'; a.phaseAt = now; }
      } else if (a.phase === 'awaiting-decision') {
        a.decisionHolding = false; a.sleepReason = '';
        if (rNow) { a.wasRunning = true; a.runStartedAt = now; a.phase = 'start'; a.phaseAt = now; }
        else { a.phase = 'decision-clear'; a.phaseAt = now; }
      } else if (rNow && !a.wasRunning) {
        detFW(a);
        a.unfocusedHold = a.decisionHolding = false; a.sleepReason = ''; a.wasRunning = true; a.runStartedAt = now;
        if (a.phase !== 'start') { a.phase = 'start'; a.phaseAt = now; }
      } else if (!rNow && a.wasRunning) {
        a.wasRunning = false; a.sleepReason = '';
        const dur = a.runStartedAt > 0 ? now - a.runStartedAt : 0; a.runStartedAt = 0;
        a.phase = dur >= LONG_TH_MS ? 'long-task-complete' : 'complete'; a.phaseAt = now;
      }

      if (a.phase === 'start' && now - a.phaseAt >= START_MS) { a.phase = a.wasRunning ? 'running' : 'idle'; a.phaseAt = now; }
      else if ((a.phase === 'complete' && now - a.phaseAt >= COMP_MS) || (a.phase === 'decision-clear' && now - a.phaseAt >= DEC_CLR_MS)) {
        a.phase = 'idle'; a.phaseAt = now - IDLE_MS;
      }
      else if (a.phase === 'error-halted' && now - a.phaseAt >= ERR_MS) { a.pendingErrorClear = true; a.phase = 'idle'; a.phaseAt = now - IDLE_MS; }
      else if (a.phase === 'focus-fade' && now - a.phaseAt >= FOC_MS) { a.phase = 'idle'; a.phaseAt = now - IDLE_MS; }
      else if (a.phase === 'long-task-complete' && !a.unfocusedHold && now - a.phaseAt >= LONG_C_MS && (checkWindowFocused() || isP())) { a.phase = 'idle'; a.phaseAt = now - IDLE_MS; }

      if (a.host.getAttribute('data-aura-phase') !== a.phase) runGuardedMut(() => { a.host.setAttribute('data-aura-phase', a.phase); });
      return a.phase;
    }

    const stopTimers = (a) => {
      detFW(a);
      for (const k of ['timer', 'resizeTimer', 'recTimer']) if (a[k]) { clearTimeout(a[k]); a[k] = 0; }
      if (a.rafId && isF(G.cancelAnimationFrame)) { cancelAnimationFrame(a.rafId); a.rafId = 0; }
    };

    function unmount() {
      preferredView = null;
      if (!convAura) return;
      const a = convAura;
      a.abortStage?.();
      onRestingFrame?.(null, a.seatParent);
      stopTimers(a);
      a.ro?.disconnect();
      a.uW?.();
      try { a.glow?.dispose?.(); } catch {}
      // A DOM repair can lose the race with suppression or route teardown.
      // The renderer canvas remains ours even if another owner moved it.
      a.canvas?.remove?.();
      a.host?.remove();
      convAura = null;
    }

    function park() {
      const a = convAura;
      if (!a) return;
      if (getD()?.querySelector('[data-phase="hero"], .agy-home')) { unmount(); return; }
      a.abortStage?.();
      stopTimers(a);
      try { a.ro?.disconnect(); } catch {}
      // Route gaps retain the painted horizon in the persistent native seat.
      if (!a.seatParent?.isConnected) a.host?.remove();
      a.convView = null; a.parked = true;
    }

    function prime() {
      cacheEpoch += 1; cachedErrorAt = -1;
      if (isDestroyed() || !isHomeRippleEnabled()) return;
      const cv = findConvAuraView();
      if (!cv) return;
      isConvRunning(false, cv, cvSel);
      if (externalAwaiting === null) isAwaitingDecision(false, cv, cvSel);
    }

    function sync(preserveCache = false) {
      if (!preserveCache) { cacheEpoch += 1; cachedErrorAt = -1; }
      if (isDestroyed() || !isHomeRippleEnabled()) { unmount(); return; }
      const convView = findConvAuraView(), docRef = getD();
      const seatParent = convView ? getSeatParent?.(convView) || convView.parentElement || convView : null;
      if (!convView || !seatParent || !docRef) {
        if (convAura && isH()) convAura.releaseBacking();
        if (convAura) park();
        return;
      }

      const readSize = () => [seatParent.clientWidth || convView.clientWidth || 0, seatParent.clientHeight || convView.clientHeight || 0];
      const readPhase = () => {
        const r = isConvRunning(false, convView, cvSel);
        const a = externalAwaiting !== null ? !!(externalAwaiting) : isAwaitingDecision(false, convView, cvSel);
        return [r, a ? 'awaiting-decision' : r ? 'running' : 'idle'];
      };
      if (convAura) {
        const a = convAura;
        // Repair our own nodes independently of route changes. A moved or
        // detached canvas can still own the only live OffscreenCanvas worker.
        // Reattaching it must not freeze an otherwise active conversation.
        if (a.canvas.parentNode !== a.host) a.host.appendChild(a.canvas);
        if (a.host.parentNode !== seatParent && a.seatParent === seatParent) seatParent.insertBefore(a.host, seatParent.firstChild);
        if (a.seatParent !== seatParent || a.convView !== convView) {
          a.abortStage?.();
          const nowRe = readNowMs(), [runRe, phaseRe] = readPhase();
          const [reW, reH] = readSize();
          try { a.ro?.disconnect(); } catch {}
          const previousSeat = a.seatParent, previousPhase = a.phase;
          a.seatParent = seatParent; a.convView = convView; a.parked = false;
          if (a.host.parentElement !== seatParent) seatParent.insertBefore(a.host, seatParent.firstChild);
          try { a.ro?.observe(seatParent); } catch {}
          const previousW = a.width, previousH = a.height, backingReleased = a.backingReleased;
          if (reW > 0 && reH > 0 && a.applySize) a.applySize(reW, reH); else a.relayout?.();
          const resized = backingReleased || previousW !== a.width || previousH !== a.height;
          // Session selection is not a new run: preserve pixels and phase clock.
          if (getSeatParent) {
            a.routeHeld = true; a.holdFrame?.();
          } else if (previousPhase !== phaseRe) {
            a.wasRunning = runRe; a.runStartedAt = runRe ? nowRe : 0;
            a.decisionHolding = a.unfocusedHold = false; a.sleepReason = '';
            a.phase = phaseRe; a.phaseAt = phaseRe === 'idle' ? nowRe - IDLE_MS : nowRe;
          }
          if (!a.routeHeld && (resized || previousPhase !== phaseRe || !a.sleeping)) a.wake(true);
          if (previousSeat !== seatParent) {
            if (!a.backingReleased) onRestingFrame?.(a.canvas, seatParent, a.width, a.height);
            onRestingFrame?.(null, previousSeat);
          }
          setAttrIfChanged(a.host, 'data-aura-phase', a.phase);
          return;
        }
        const prevPhase = a.phase, nextPhase = advancePhase(readNowMs());
        if (isH()) { a.releaseBacking?.(); return; }
        if (isP()) {
          if (a.sleepReason !== 'hidden') a.wake(true);
          return;
        }
        if (a.routeHeld || !isMotionStandardOrUltra()) {
          if (!a.hasRestingFrame()) a.wake(true);
          return;
        }
        const nowSync = readNowMs();
        const idleDrop = !a.sleeping && !a.routeHeld && ((isPerf() && nextPhase === 'idle' && nowSync - a.phaseAt >= IDLE_MS)
          || (nextPhase === 'long-task-complete' && !a.unfocusedHold && nowSync - a.phaseAt >= LONG_C_MS));
        const shouldResume = a.sleeping && !a.routeHeld
          && a.sleepReason !== 'ambient-zero' && a.sleepReason !== 'error-cleared'
          && (a.sleepReason !== 'settled' || !isPerf() && nextPhase === 'idle');
        if (nextPhase !== prevPhase || shouldResume || idleDrop || a.backingReleased) {
          if (shouldResume && nextPhase === 'idle' && a.sleepReason === 'motion-still') a.phaseAt = nowSync;
          a.sleepReason = ''; a.wake(true);
        }
        return;
      }

      const initNow = readNowMs();
      const [initW, initH] = readSize();
      const [initRunning, initPhase] = readPhase();
      consumeFreshDomError(convView);

      const host = docRef.createElement('div');
      host.className = 'ag-cs-conv-aura-host';
      host.setAttribute('data-ag-no-i18n', '');
      host.setAttribute('aria-hidden', 'true');
      host.setAttribute('data-aura-phase', initPhase);
      for (const [k, v] of [['top', 'auto'], ['bottom', '0'], ['left', '0'], ['right', '0'], ['height', '32%']]) host.style.setProperty(k, v, 'important');

      let glowCanvas = docRef.createElement('canvas');
      glowCanvas.className = 'ag-cs-conv-glow';
      host.appendChild(glowCanvas);
      seatParent.insertBefore(host, seatParent.firstChild);

      const N = () => {}, NOOP_GLOW = { mode: 'none', resize: N, clear: N, draw: N, drawStaticSnapshot: N, dispose: N };
      const state = {
        seatParent, convView, host, canvas: glowCanvas,
        width: -1, height: -1, dpr: 0, phase: initPhase, phaseAt: initNow,
        runStartedAt: initRunning ? initNow : 0, liftoffAt: 0,
        sleeping: false, sleepReason: '', backingReleased: false,
        routeHeld: false, heldAt: null,
        decisionHolding: false, unfocusedHold: false, pendingErrorClear: false,
        onUserReturn: null, drawCount: 0, lastOptics: null, wasRunning: initRunning,
        glow: NOOP_GLOW, timer: 0, resizeTimer: 0, recTimer: 0, rafId: 0,
        ro: null, uW: null, wake: null, refreshTheme: null,
      };

      let frameWanted = false, drawnOnce = false, lastGpuDrawAt = 0, forceImmediateDraw = false;
      let lastStill = false, paintedKey = '';
      let bkRel = false, pendingW = 0, pendingH = 0, hasPendingResize = false, lastRoAt = -1;
      let gLost = false, recTries = 0, workerFailed = false, lastPerfKey = getPerfMode();

      const RESIZE_DEBOUNCE_MS = 120;
      const RESIZE_BURST_WINDOW_MS = 180;
      // Retain the last frame per seat, including while another controller draws.
      const OPTICS_BUF = { strength: 0, reach: 0.5, prism: 0, surge: 0, speed: 0, semantic: 'none', frameMs: 110 };
      let wallpaper = readWallpaper();
      const isResizing = () => getHtml()?.getAttribute?.('data-ag-cs-resizing') === '1';
      const isWorkerGlow = () => state.glow?.mode === 'worker-webgl2';
      const hasCvBuf = () => {
        if (isWorkerGlow()) { const s = state.glow.getBufferSize?.(); return !!(s && s.width > 0 && s.height > 0); }
        return !!(glowCanvas && glowCanvas.width > 0 && glowCanvas.height > 0);
      };

      function swapCv() {
        const next = (getD() || docRef).createElement('canvas');
        next.className = 'ag-cs-conv-glow';
        // replaceWith on a detached canvas silently does nothing. Context
        // loss can arrive before the DOM observer sees that removal.
        if (glowCanvas?.parentNode === host) host.replaceChild(next, glowCanvas);
        else { glowCanvas?.remove?.(); host.appendChild(next); }
        glowCanvas = state.canvas = next;
        return next;
      }

      function onLost(e) {
        e?.preventDefault?.();
        // The worker fallback owns canvas replacement; do not mark its successor lost.
        if (e?.fromWorker) return;
        if (isDestroyed() || convAura !== state) return;
        abortStage();
        gLost = true;
        if (glowCanvas?.style) glowCanvas.style.display = 'none';
        if (recTries >= 3 || state.recTimer) return;
        const run = () => { state.recTimer = 0; recoverLost(); };
        const tid = isF(G.setTimeout) ? setTimeout(run, 32) : 0;
        if (tid) state.recTimer = tid; else run();
      }

      // beta.10 conv-aura.js:406–412. Resolve the target before the renderer
      // applies its own backing-store budget; keep CSS geometry independent.
      const convDpr = (pm = getPerfMode()) => {
        if (!isF(rippleCore?.resolveHorizonDpr)) return isPerf(pm) ? CONV_PERF_GLOW_SCALE : pm === 'quality' ? 1 : 0.75;
        const raw = docRef.defaultView?.devicePixelRatio || 1;
        if (isPerf(pm)) return M.max(0.5, +(rippleCore.resolveHorizonDpr(raw, 0.72, docRef) * CONV_PERF_GLOW_SCALE).toFixed(3));
        if (pm === 'quality') return rippleCore.resolveHorizonDpr(raw, 0.9, docRef);
        return M.max(0.75, rippleCore.resolveHorizonDpr(raw, 0.75, docRef));
      };
      const resyncGlow = () => { if (state.width > 0 && state.height > 0) { resizeGlow(state.width, state.height, state.dpr || convDpr()); wake(true); } };

      // beta.10 conv-aura.js:415-484. Keep the painted renderer in charge until
      // the replacement confirms a real draw. A probe or 'ready' alone is not a frame.
      let stage = null;
      function abortStage() {
        const pending = stage;
        if (!pending) return;
        stage = null;
        clearTimeout(pending.timeout);
        try { pending.glow?.dispose?.(true); } catch {}
        pending.canvas.remove();
      }
      state.abortStage = abortStage;

      function fallbackToMain() {
        if (isDestroyed() || convAura !== state) return;
        workerFailed = true;
        mountGlow(0, 1);
        resyncGlow();
      }

      function opticsKey(dark = isDarkTheme(), tier = ga('data-ag-cs-dark-aura') || 'subtle', spectrum = resolveSpectrum(),
        ambient = resolveAmbient() * (wallpaper?.scale ?? 1), perf = getPerfMode()) {
        return [dark, dark && tier, ga('data-ag-cs-palette'), spectrum, ambient, perf, wallpaper?.key, state.phase, state.phaseAt].join('|');
      }
      state.hasRestingFrame = () => !gLost && drawnOnce && (state.routeHeld || (state.sleeping && lastStill)) && hasCvBuf() && paintedKey === opticsKey();

      function upgradeToWorker() {
        const wm = rw();
        const eligible = () => !isDestroyed() && convAura === state && !workerFailed && !gLost && !bkRel
          && !state.parked && !state.routeHeld && !isP() && isHomeRippleEnabled() && resolveAmbient() > 0
          && state.width > 0 && state.height > 0 && state.glow?.mode === 'webgl2';
        if (stage || !wm?.mountManagedGlow || !eligible()) return;
        const canvas = docRef.createElement('canvas');
        canvas.className = 'ag-cs-conv-glow';
        canvas.style.opacity = '0';
        host.appendChild(canvas);
        const pending = stage = { canvas, glow: null, timeout: 0, opticsKey: opticsKey() };
        const commit = () => {
          if (stage !== pending || !pending.glow) return;
          if (!eligible() || !canvas.isConnected || pending.opticsKey !== opticsKey()) return abortStage();
          const previous = state.glow, previousCanvas = glowCanvas;
          stage = null;
          clearTimeout(pending.timeout);
          glowCanvas = state.canvas = canvas;
          state.glow = pending.glow;
          canvas.style.opacity = '';
          drawnOnce = lastStill = true;
          recTries = 0;
          paintedKey = pending.opticsKey;
          try { previous.dispose?.(true); } catch {}
          previousCanvas.remove();
          if (state.sleeping) state.glow.setPaused?.(true);
          onRestingFrame?.(canvas, state.seatParent, state.width, state.height);
        };
        const failed = () => {
          if (stage === pending) { workerFailed = true; abortStage(); }
          else if (pending.glow && state.glow === pending.glow && state.canvas === canvas) fallbackToMain();
        };
        try {
          const glow = wm.mountManagedGlow({
            getCanvas: () => canvas, swapCanvas: () => canvas, rippleCore, doc: docRef,
            prefer2D: false, allowWorker: true, initTimeoutMs: 2000, antialias: false,
            onFallbackDone: failed, onFirstFrame: commit, onContextLost: failed,
          });
          // A transfer rejection can call onFallbackDone inside mountManagedGlow.
          if (stage !== pending) { glow?.dispose?.(true); return; }
          pending.glow = glow;
          if (glow?.mode !== 'worker-webgl2') return abortStage();
          pending.timeout = setTimeout(() => { if (stage === pending) abortStage(); }, 1500);
          sizeGlow(glow, state.width, state.height, state.dpr || convDpr());
          if (stage !== pending) return;
          const now = readNowMs(), dark = isDarkTheme();
          const frame = state.lastOptics || computeConvAuraOptics(state.phase, state.phaseAt, now, dark,
            state.wasRunning, {}, ga('data-ag-cs-dark-aura') || 'subtle');
          invokeConvGlowDraw(glow, now, dark, true, frame, resolveAmbient() * (wallpaper?.scale ?? 1),
            wallpaper?.mono ? 'mono' : resolveSpectrum(), wallpaper);
        } catch { if (stage === pending) abortStage(); }
      }

      function mountGlow(p2d, sw) {
        abortStage();
        if (sw) { drawnOnce = false; try { state.glow?.dispose?.(true); } catch {} swapCv(); }
        const wm = rw();
        let g = null;
        if (wm?.mountManagedGlow) {
          g = wm.mountManagedGlow({
            getCanvas: () => glowCanvas, swapCanvas: swapCv, rippleCore, doc: getD() || docRef,
            // Chat navigation can initialize other native renderers in the same turn.
            prefer2D: !!p2d, allowWorker: !workerFailed, initTimeoutMs: 2000, antialias: false, onContextLost: onLost,
            onFallbackDone: fallbackToMain, onUpgradeReady: upgradeToWorker,
          });
        } else {
          const mk = (u) => {
            if (!rippleCore?.mountBrandHorizonGlow) return NOOP_GLOW;
            if (!u) { glowCanvas.addEventListener?.('webglcontextlost', onLost); return rippleCore.mountBrandHorizonGlow(glowCanvas, { width: 0, height: 0 }); }
            return rippleCore.mountBrandHorizonGlow(glowCanvas, { prefer2D: true, antialias: false, width: 0, height: 0, onContextLost: onLost });
          };
          g = mk(p2d);
          if (rippleCore?.mountBrandHorizonGlow && g?.mode === 'none' && !p2d && !isPerf()) { try { g.dispose?.(true); } catch {} swapCv(); g = mk(1); }
        }
        state.glow = g; gLost = false;
        if (glowCanvas?.style) glowCanvas.style.display = (!rippleCore?.mountBrandHorizonGlow || g?.mode !== 'none') ? '' : 'none';
      }

      // Timer, route wake and resize share a budget. A successful frame starts
      // a new loss episode; performance modes cannot mount a 2D renderer.
      function replaceLostGlow() {
        if (state.recTimer) { clearTimeout(state.recTimer); state.recTimer = 0; }
        if (recTries >= 3) return false;
        recTries++;
        mountGlow(recTries >= 2 && !isPerf(), 1);
        return true;
      }

      function recoverLost() {
        if (isDestroyed() || convAura !== state || !gLost) return;
        if (isH()) return releaseBacking();
        if (isP() || state.parked) return enterAuraSleep('hidden');
        if (!replaceLostGlow()) return enterAuraSleep('context-lost');
        if (state.width > 0 && state.height > 0 && state.glow?.mode !== 'none') {
          resizeGlow(state.width, state.height, state.dpr || convDpr());
        }
        drawnOnce = false;
        state.glow?.invalidate?.();
        wake(true);
      }

      // Synchronous transfer/Worker rejection must see the new native owner too.
      convAura = state;
      mountGlow(0, 0);

      const clearResizeTimer = () => { if (state.resizeTimer) { clearTimeout(state.resizeTimer); state.resizeTimer = 0; } };
      const clrPend = () => { hasPendingResize = false; pendingW = pendingH = 0; };

      function flushPendingResize() {
        state.resizeTimer = 0;
        if (isDestroyed() || convAura !== state) return;
        if (isH()) { clrPend(); return releaseBacking(); }
        if (isResizing()) { state.resizeTimer = setTimeout(flushPendingResize, RESIZE_DEBOUNCE_MS); return; }
        if (!hasPendingResize) return;
        const tw = pendingW, th = pendingH;
        clrPend();
        const prevW = state.width, prevH = state.height;
        if (tw > 0 && th > 0) applySize(tw, th);
        else layout(true);
        if (state.width !== prevW || state.height !== prevH || !drawnOnce) wake(true);
      }

      function releaseBacking(reason = 'hidden') {
        abortStage();
        clearResizeTimer();
        clrPend();
        enterAuraSleep(reason);
        if (bkRel && !hasCvBuf()) return;
        try { state.glow?.releaseBackingStore?.(); } catch {}
        if (!isWorkerGlow()) glowCanvas.width = glowCanvas.height = 0;
        bkRel = state.backingReleased = true;
        drawnOnce = false;
      }

      function sizeGlow(glow, w, h, dpr) {
        glow?.resize?.(w, h, dpr);
      }

      function resizeGlow(w, h, dpr) {
        if (w <= 0 || h <= 0) return;
        if ((gLost || state.glow?.isContextLost?.()) && !replaceLostGlow()) return;
        try { sizeGlow(state.glow, w, h, dpr); } catch {}
        if (!isWorkerGlow() && (!glowCanvas.width || !glowCanvas.height)) {
          glowCanvas.width = M.max(1, M.round(w * dpr));
          glowCanvas.height = M.max(1, M.round(h * dpr));
        }
      }

      function applySize(w, parentH) {
        if (isH()) return releaseBacking();
        const h = parentH > 0 ? M.max(1, M.round(parentH * CONV_AURA_HEIGHT_RATIO)) : 0;
        const pm = getPerfMode(), pmChg = pm !== lastPerfKey, dpr = convDpr(pm);
        lastPerfKey = pm;
        if (pmChg && rippleCore?.mountBrandHorizonGlow && (isPerf(pm) ? state.glow?.mode === '2d' : state.glow?.mode === 'none')) { mountGlow(0, 1); drawnOnce = false; }
        const need = bkRel || (w > 0 && h > 0 && !hasCvBuf());
        if (!need && w === state.width && h === state.height && dpr === state.dpr) return;
        abortStage();
        state.width = w; state.height = h; state.dpr = dpr;
        bkRel = state.backingReleased = drawnOnce = false;
        resizeGlow(w, h, dpr);
      }

      function layout(forceRead = false) {
        if (isH()) return releaseBacking();
        const pmChanged = getPerfMode() !== lastPerfKey;
        if (!forceRead && !pmChanged && !bkRel && state.ro && state.width > 0 && state.height > 0 && hasCvBuf()) return;
        const sp = state.seatParent || seatParent, cv = state.convView || convView;
        const w = sp?.clientWidth || cv?.clientWidth || 0, parentH = sp?.clientHeight || cv?.clientHeight || 0;
        if (w > 0 && parentH > 0) applySize(w, parentH);
        else if (bkRel && state.width > 0 && state.height > 0) {
          bkRel = state.backingReleased = drawnOnce = false;
          resizeGlow(state.width, state.height, state.dpr || convDpr());
        } else if (!bkRel) applySize(w, parentH);
      }

      function enterAuraSleep(reason = 'settled') {
        if (reason === 'hidden' || reason === 'route-held') abortStage();
        // Pausing drops queued animation. Even a queued still is discarded if
        // the Worker becomes ready while its host is occluded.
        if (reason === 'hidden' && isWorkerGlow() && state.glow.getStats?.()?.firstFrame === false) drawnOnce = false;
        if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
        if (state.rafId && isF(G.cancelAnimationFrame)) { cancelAnimationFrame(state.rafId); state.rafId = 0; }
        frameWanted = false;
        state.sleeping = true;
        state.sleepReason = reason;
        state.glow?.setPaused?.(true);
        setAttrIfChanged(host, 'data-aura-sleep', '1');
      }

      function drawNow(now) {
        state.rafId = 0;
        frameWanted = false;
        if (isDestroyed() || convAura !== state) return;
        if (isH()) return releaseBacking();
        if (isP()) return enterAuraSleep('hidden');
        // A route change may have cancelled the delayed context recovery.
        // Never park an invisible renderer as the next session's resting frame.
        if (gLost) return recoverLost();
        const flow = isMotionStandardOrUltra();
        if ((state.routeHeld || !flow) && state.hasRestingFrame()) {
          return enterAuraSleep(state.routeHeld ? 'route-held' : 'motion-still');
        }
        if (state.routeHeld && state.heldAt !== null) now = state.heldAt;
        if (rippleCore?.mountBrandHorizonGlow && state.glow?.mode === 'none') { enterAuraSleep('settled'); return; }

        const ambient = resolveAmbient() * (wallpaper?.scale ?? 1);
        if (ambient <= 0) {
          if (hasCvBuf()) { try { state.glow?.clear?.(); } catch {} }
          state.lastOptics = fillOptics(OPTICS_BUF, 0, 0.08, 0, 0, 0, 'none', 0);
          releaseBacking('ambient-zero');
          return;
        }

        const lEl = state.liftoffAt > 0 ? now - state.liftoffAt : -1, inLift = flow && lEl >= 0 && lEl < LIFT_MS;
        if (state.liftoffAt > 0 && !inLift) state.liftoffAt = 0;
        const pBefore = state.phase, phase = advancePhase(now, true), pChg = phase !== pBefore;
        const dark = isDarkTheme(), spectrum = resolveSpectrum();
        const da = ga('data-ag-cs-dark-aura') || 'subtle';
        const follows = !spectrum || spectrum === 'follow' || spectrum === 'default';
        const tone = follows ? String(ga('data-ag-cs-palette') || '').toLowerCase() : spectrum;
        const warm = tone === 'warm' || tone === 'claude';
        const opt = computeConvAuraFrame(phase, state.phaseAt, now, dark, state.wasRunning, da, warm, inLift ? lEl : -1, OPTICS_BUF);
        const perfMode = getPerfMode(), performance = isPerf(perfMode);
        const isGpu = !!(state.glow && (state.glow.mode === 'webgl2' || state.glow.mode === 'worker-webgl2'));
        const sGpu = isGpu && isF(getMinFrameGapMs), rawPG = rw()?.getPerfMinGapMs?.(getD() || docRef) || 0;
        const pGap = M.max(perfMode === 'quality' ? 8.3 : 0, rawPG > 0 ? rawPG * 0.88 : (performance ? 14.5 : 0));
        const minG = sGpu ? M.max(pGap, Number(getMinFrameGapMs()) || 0) : pGap;
        const idleFlow = flow && !performance && phase === 'idle' && !inLift;
        const idleGap = isGpu ? M.max(perfMode === 'quality' ? 40 : 56, minG) : M.max(110, minG);
        const preSl = !inLift && (phase === 'idle' || phase === 'awaiting-decision' || phase === 'long-task-complete');
        const sAct = sGpu && !preSl, sPre = sGpu && preSl, burst = inLift || phase === 'start';
        const sMs = idleFlow ? idleGap : sPre ? M.max(33, minG) : sAct ? M.max(16, minG) : (phase === 'idle' ? M.max(160, opt.frameMs || 160) : opt.frameMs || 32);
        const bGap = M.max(minG, inLift ? 16 : 20);
        const effG = idleFlow ? M.max(16, idleGap - 2) : sPre ? M.max(31, sMs - 2) : sAct ? M.max(14.5, minG) : burst ? bGap : M.max(minG, M.max(0, sMs - 2));

        const pEl = now - state.phaseAt;
        const stDec = flow && phase === 'awaiting-decision' && pEl >= DEC_MS;
        const stErr = !!(state.pendingErrorClear) || (phase === 'error-halted' && pEl >= ERR_MS);
        const stLng = flow && phase === 'long-task-complete' && pEl >= LONG_C_MS;
        const stIdl = flow && phase === 'idle' && !inLift && pEl >= IDLE_MS && !idleFlow;
        const byp = forceImmediateDraw || pChg || !drawnOnce || stDec || stErr || stLng || stIdl;
        forceImmediateDraw = false;
        if (!byp && flow && effG > 0 && lastGpuDrawAt > 0 && now - lastGpuDrawAt < effG) {
          if (sAct) { wake(false); return; }
          clearTimeout(state.timer); state.timer = setTimeout(() => wake(false), M.max(4, M.ceil(effG - (now - lastGpuDrawAt))));
          return;
        }
        lastGpuDrawAt = now; layout();
        const hasBuf = state.width > 0 && state.height > 0 && hasCvBuf();
        const paint = (o, st) => {
          if (!hasBuf) return;
          if (st) state.glow?.invalidate?.();
          const still = st || state.routeHeld;
          if (gLost || !invokeConvGlowDraw(state.glow, now, dark, still, o, ambient, wallpaper?.mono ? 'mono' : spectrum, wallpaper) || gLost) return;
          recTries = 0;
          state.heldAt = now;
          lastStill = still;
          paintedKey = opticsKey(dark, da, spectrum, ambient, perfMode);
          if (st || !drawnOnce) onRestingFrame?.(glowCanvas, state.seatParent, state.width, state.height);
          state.drawCount += 1; drawnOnce = true;
        };
        if (stErr) {
          abortStage();
          state.pendingErrorClear = false; if (hasCvBuf()) try { state.glow?.clear?.(); } catch {}
          setPh(state, 'idle', now - IDLE_MS);
          opt.strength = opt.surge = opt.speed = 0; state.lastOptics = opt;
          return enterAuraSleep('error-cleared');
        }
        if (stDec) {
          const hOpt = fillOptics(OPTICS_BUF, dark ? 0.22 : 0.42, scaleConvReach(0.18), 0.30, 0, 0, 'awaiting-decision', 0);
          state.lastOptics = hOpt; state.decisionHolding = true; paint(hOpt, true);
          return enterAuraSleep();
        }
        if (stLng) {
          if (!checkWindowFocused()) {
            const jOpt = fillOptics(OPTICS_BUF, dark ? 0.16 : 0.30, scaleConvReach(0.17), 0.24, 0, 0, 'long-task-complete', 0);
            state.lastOptics = jOpt; state.unfocusedHold = true; paint(jOpt, true); attFW(state);
            return enterAuraSleep('settled');
          }
          setPh(state, 'idle', now - IDLE_MS);
          const iOpt = computeConvAuraFrame('idle', state.phaseAt, now, dark, false, da, warm, -1, OPTICS_BUF);
          state.lastOptics = iOpt;
          if (performance || !flow) { paint(iOpt, true); return enterAuraSleep('settled'); }
          paint(iOpt, false);
          state.sleeping = false; state.sleepReason = '';
          host.removeAttribute('data-aura-sleep');
          clearTimeout(state.timer); state.timer = setTimeout(() => wake(false), idleGap);
          return;
        }
        const still = !flow || stIdl || state.routeHeld;
        state.lastOptics = opt; paint(opt, still);
        if (state.routeHeld) return enterAuraSleep('route-held');
        if (isDestroyed() || !flow || stIdl) {
          const reason = !flow ? 'motion-still' : 'settled';
          if (ambient * (opt?.strength || 0) <= 0) releaseBacking(reason);
          else enterAuraSleep(reason);
          return;
        }
        state.sleeping = false; state.sleepReason = '';
        if (host.hasAttribute('data-aura-sleep')) host.removeAttribute('data-aura-sleep');
        const PD = { start: START_MS, complete: COMP_MS, 'awaiting-decision': DEC_MS, 'error-halted': ERR_MS, 'long-task-complete': LONG_C_MS, idle: IDLE_MS };
        let nextD = burst ? bGap : sMs;
        if (inLift) nextD = M.min(nextD, M.max(8, LIFT_MS - lEl + 4));
        else if (PD[phase] && !idleFlow) nextD = M.min(nextD, M.max(phase === 'idle' ? 20 : 16, PD[phase] - pEl + 4));
        clearTimeout(state.timer);
        if (sAct) { wake(false); return; }
        state.timer = setTimeout(() => wake(false), nextD);
      }

      const drawImm = () => { forceImmediateDraw = true; drawNow(readNowMs()); };
      function wake(immediate = false) {
        if (state.timer) { clearTimeout(state.timer); state.timer = 0; }
        if (isDestroyed() || convAura !== state) return;
        if (isH()) return releaseBacking();
        if (isP()) return enterAuraSleep('hidden');
        if (bkRel) layout(true);
        if (immediate) {
          if (state.rafId && isF(G.cancelAnimationFrame)) { cancelAnimationFrame(state.rafId); state.rafId = 0; }
          frameWanted = false;
          return drawImm();
        }
        if (frameWanted) return;
        frameWanted = true;
        if (isF(G.requestAnimationFrame)) state.rafId = requestAnimationFrame(drawNow);
        else drawNow(readNowMs());
      }

      state.wake = wake;
      state.holdFrame = () => {
        stopTimers(state);
        // A queued animated draw is discarded on sleep. Keep one still draw
        // when a session change arrives before the Worker has its first frame.
        if (!lastStill && isWorkerGlow() && state.glow.getStats?.()?.firstFrame === false) drawnOnce = false;
        if (isP() || !state.hasRestingFrame()) return wake(true);
        enterAuraSleep('route-held');
      };
      state.releaseBacking = releaseBacking;
      state.relayout = () => { if (!bkRel) state.width = state.height = -1; drawnOnce = false; layout(true); };
      state.refreshTheme = () => {
        if (isH() || !isHomeRippleEnabled()) return releaseBacking();
        if (stage && stage.opticsKey !== opticsKey()) abortStage();
        if (!isP() && (state.routeHeld || !isMotionStandardOrUltra() || state.sleepReason === 'settled') && state.hasRestingFrame()) return;
        wake(true);
      };
      const onVis = () => {
        if (isH() || !isHomeRippleEnabled()) return releaseBacking();
        if (isP()) return enterAuraSleep('hidden');
        const r = bkRel, pChg = getPerfMode() !== lastPerfKey;
        if (r || pChg) { layout(true); state.glow?.invalidate?.(); }
        if (state.routeHeld || !isMotionStandardOrUltra()) {
          if (!state.hasRestingFrame()) wake(true);
          return;
        }
        if (r || pChg || state.sleepReason === 'hidden' || state.sleepReason === 'motion-still'
          || !isPerf() && state.phase === 'idle' && state.sleepReason === 'settled') { state.sleepReason = ''; wake(true); }
      };
      const onDensityChange = () => {
        if (state.parked || bkRel || state.width <= 0 || state.height <= 0 || state.dpr === convDpr()) return;
        layout(true);
        if (!drawnOnce) wake(true);
      };
      const onPaneAct = (ev) => {
        if (isDestroyed()) return;
        const cv = resolveConvViewTarget(ev?.target);
        if (cv && cv !== preferredView) { preferredView = cv; if (convAura && convAura.convView !== cv) sync(false); }
      };
      const capOpt = { capture: true, passive: true };
      docRef.addEventListener('visibilitychange', onVis);
      docRef.addEventListener('focusin', onPaneAct, capOpt);
      docRef.addEventListener('pointerdown', onPaneAct, capOpt);
      const wRef = typeof window !== 'undefined' ? window : null;
      wRef?.addEventListener?.('blur', onVis);
      wRef?.addEventListener?.('focus', onVis);
      wRef?.addEventListener?.('resize', onDensityChange);
      let bMo = null, unBus = null;
      const paletteAttrs = ['data-ag-wp-live', 'data-ag-wp-persona', 'data-ag-wp-mono', 'data-ag-wp-tint'];
      const updatePalette = () => {
        const next = readWallpaper();
        if (next?.key === wallpaper?.key || convAura !== state) return;
        abortStage();
        wallpaper = next;
        if (!isP()) wake(true);
      };
      wRef?.addEventListener?.('ag-prism-wp-vars-updated', updatePalette);
      const dBus = wRef && (wRef.__agDomBus || wRef.__agPrismDomBus), aF = [WB, PP_OPEN, PM_A, ...paletteAttrs];
      const onAttr = (records) => {
        const changes = Array.isArray(records) ? records : [records];
        if (changes.some(m => paletteAttrs.includes(m?.attributeName))) updatePalette();
        if (changes.every(m => paletteAttrs.includes(m?.attributeName))) return;
        onVis();
      };
      if (dBus?.subscribe) {
        try { unBus = dBus.subscribe('conv-aura-root', onAttr, { priority: 'high', attributes: true, attributeFilter: aF, filter: (m) => m?.type === 'attributes' && m.target === getHtml() && aF.includes(m.attributeName), observeOptions: { childList: false, subtree: false, attributes: true, attributeFilter: aF } }); } catch { unBus = null; }
      }
      if (!unBus && isF(G.MutationObserver) && getHtml()) {
        try { bMo = new MutationObserver(onAttr); bMo.observe(getHtml(), { attributes: true, attributeFilter: aF }); } catch {}
      }
      state.uW = () => {
        const d = getD();
        if (d) { for (const [e, fn, o] of [['visibilitychange', onVis], ['focusin', onPaneAct, capOpt], ['pointerdown', onPaneAct, capOpt]]) d.removeEventListener(e, fn, o); }
        wRef?.removeEventListener?.('ag-prism-wp-vars-updated', updatePalette);
        wRef?.removeEventListener?.('blur', onVis); wRef?.removeEventListener?.('focus', onVis);
        wRef?.removeEventListener?.('resize', onDensityChange);
        unBus?.(); bMo?.disconnect();
      };
      if (isF(G.ResizeObserver)) {
        state.ro = new ResizeObserver((entries) => {
          if (isH()) return releaseBacking();
          const e0 = entries?.[0], bs = e0?.borderBoxSize, bb = Array.isArray(bs) ? bs[0] : bs, cr = e0?.contentRect;
          const rw = bb?.inlineSize > 0 ? bb.inlineSize : (cr?.width || 0), rh = bb?.blockSize > 0 ? bb.blockSize : (cr?.height || 0);
          const hasCr = rw > 0 && rh > 0, nextW = hasCr ? M.round(rw) : 0, nextH = hasCr ? M.round(rh) : 0, now = readNowMs();
          const defer = !bkRel && state.width > 0 && state.height > 0 && hasCvBuf() && (isResizing() || hasPendingResize || (lastRoAt >= 0 && now - lastRoAt <= RESIZE_BURST_WINDOW_MS));
          lastRoAt = now;
          if (defer) {
            hasPendingResize = true; pendingW = hasCr ? nextW : 0; pendingH = hasCr ? nextH : 0;
            clearResizeTimer(); state.resizeTimer = setTimeout(flushPendingResize, RESIZE_DEBOUNCE_MS);
            return;
          }
          clearResizeTimer(); clrPend();
          const prevW = state.width, prevH = state.height;
          if (hasCr) applySize(nextW, nextH); else layout(true);
          if (state.width !== prevW || state.height !== prevH || !drawnOnce) wake(true);
        });
        state.ro.observe(seatParent);
      }

      state.applySize = applySize;
      if (initW > 0 && initH > 0) applySize(initW, initH);
      else layout(true);
      wake(true);
    }

    function setActiveView(target = null) {
      const next = target ? resolveConvViewTarget(target) : null;
      preferredView = next;
      if (convAura && next && convAura.convView !== next) sync(false);
      return convAura?.convView || preferredView || null;
    }

    function getActiveView() {
      return convAura?.convView || (isValidConvView(preferredView) ? preferredView : null);
    }

    function triggerStart(target = null) {
      if (isDestroyed() || !isHomeRippleEnabled()) return;
      if (target) { const cv = resolveConvViewTarget(target); if (cv) preferredView = cv; }
      if (!convAura || (preferredView && convAura.convView !== preferredView)) sync();
      if (!convAura) return;
      convAura.routeHeld = false;
      const now = readNowMs();
      detFW(convAura);
      convAura.decisionHolding = convAura.unfocusedHold = false; convAura.sleepReason = '';
      if (!convAura.runStartedAt) convAura.runStartedAt = now;
      if (convAura.phase !== 'start' || now - convAura.phaseAt > 240) setPh(convAura, 'start', now);
      convAura.wake(true);
    }

    function triggerLiftoffEbb(now = readNowMs(), target = null) {
      if (target) { const cv = resolveConvViewTarget(target); if (cv) preferredView = cv; }
      if (!convAura || (preferredView && convAura.convView !== preferredView)) sync();
      if (convAura) { convAura.liftoffAt = now; convAura.sleepReason = ''; convAura.wake(true); }
    }

    function setAmbientIntensity(val) {
      overrideAmbient = val === null || val === undefined ? null : clamp01(val, 1);
      if (convAura) { convAura.sleepReason = ''; convAura.wake(true); }
    }

    function setSpectrumMode(mode) {
      overrideSpectrum = mode === null || mode === undefined ? null : String(mode);
      convAura?.refreshTheme?.();
    }

    function setSemanticState(patch = {}) {
      if (!patch || typeof patch !== 'object') return;
      if ('awaitingDecision' in patch) externalAwaiting = patch.awaitingDecision === null ? null : !!(patch.awaitingDecision);
      if (patch.hasError === true) externalErrorPending = true;
      if (convAura) {
        const prev = convAura.phase, next = advancePhase(readNowMs());
        if (next !== prev || externalErrorPending) { convAura.sleepReason = ''; convAura.wake(true); }
      }
    }

    function triggerErrorHalted(now = readNowMs()) {
      externalErrorPending = true;
      if (!convAura) sync();
      if (convAura) { advancePhase(now); convAura.wake(true); }
    }

    function triggerLongTaskComplete(now = readNowMs()) {
      if (!convAura) sync();
      if (convAura) {
        detFW(convAura);
        convAura.wasRunning = convAura.decisionHolding = convAura.unfocusedHold = false;
        convAura.runStartedAt = 0; convAura.sleepReason = '';
        setPh(convAura, 'long-task-complete', now);
        convAura.wake(true);
      }
    }

    function refreshTheme() { convAura?.refreshTheme?.(); }
    function wake(immediate = false) { convAura?.wake?.(immediate); }
    function getInstance() { return convAura; }

    return {
      prime, sync, unmount, wake, setActiveView, getActiveView, triggerStart, triggerLiftoffEbb,
      advancePhase, refreshTheme, setAmbientIntensity, setSpectrumMode, setSemanticState,
      triggerErrorHalted, triggerLongTaskComplete, getInstance,
    };
  }

  G.__agPrismConvAura = {
    CONV_AURA_HEIGHT_RATIO, CONV_AURA_IDLE_SLEEP_MS: IDLE_MS, CONV_AURA_DECISION_BREATH_MS: DEC_MS,
    CONV_AURA_ERROR_MS: ERR_MS, CONV_AURA_LONG_TASK_THRESHOLD_MS: LONG_TH_MS, CONV_AURA_LONG_COMPLETE_MS: LONG_C_MS,
    CONV_AURA_LIFT_MS: LIFT_MS, isConvRunning, isAwaitingDecision, computeConvAuraOptics, computeConvAuraFrame, createConvAuraController,
  };
  if (typeof module === 'object' && module.exports) module.exports = G.__agPrismConvAura;
})(typeof globalThis !== 'undefined' ? globalThis : window);
