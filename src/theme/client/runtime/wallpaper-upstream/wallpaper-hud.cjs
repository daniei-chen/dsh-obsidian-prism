// SPDX-License-Identifier: GPL-3.0-only
// Retained from Obsidian Prism 6a8919dd41ee5db907692d79cbf7094f18787456 (beta.10), vendor/wallpaper/wallpaper-hud.js
// Adaptation: private CJS registry, native bridge/capability inputs and lifecycle/error fixes.
// Obsidian Prism — L2 单条极轻 Fresnel 光学悬浮胶囊 HUD（开关 + 4 档导演气质 + 透视 + 工坊 + 还原 + 按需暗房微控，纯 DOM）
(function (root) {
  'use strict';
  const G = Object.create(null); // Private registry; native adapters supply the owner.
  if (!G) return;

  // Static siblings let the native deferred factory retain CSS, icons and all nine locale packs.
  const i18nMod = require('./hud-i18n.cjs');
  const styleMod = require('./hud-styles.cjs');

  const HUD_ROOT_ID = styleMod?.HUD_ROOT_ID || 'ag-prism-wp-hud';
  const HUD_STYLE_ID = styleMod?.HUD_STYLE_ID || 'ag-prism-wp-hud-css';
  const HUD_CSS = styleMod?.HUD_CSS || '';
  const HUD_I18N = i18nMod?.HUD_I18N || { en: {} };
  const resolveLang = i18nMod?.resolveLang || (() => 'en');
  const markOwned = styleMod?.markNoTrOwned || ((el) => el);
  const svgIcon = styleMod?.makeSvgIcon || ((doc, k) => { const s = doc.createElement('span'); s.textContent = k; return s; });

  const MOODS = [
    ['auto', 'moodAuto'],
    ['editorial', 'moodEditorial'],
    ['focus', 'moodFocus'],
    ['immersive', 'moodImmersive'],
  ];
  const CURATOR_SW = [
    ['brandResonance', 'brand-resonance', 'advBrand', 'advBrandTip'],
    ['ambilight', 'ambilight', 'advAmbilight', 'advAmbilightTip'],
    ['homePlaque', 'home-plaque', 'advHomePlaque', 'advHomePlaqueTip'],
  ];
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const isSafeKey = (k) => typeof k === 'string' && k.length > 0 && k.length <= 512 && !BAD_KEYS.has(k);

  function mediaKeyOf(slot, slotKey) {
    const src = slot?.source && typeof slot.source === 'object' ? slot.source : {};
    if (src.kind === 'steam' && src.steamId) return `steam:${src.steamId}`;
    if (src.kind === 'local') { if (src.assetId) return `local:${src.assetId}`; if (src.path) return `path:${String(src.path).toLowerCase()}`; }
    return `builtin:${src.builtinId || (slotKey === 'light' ? 'daylight-blinds' : 'obsidian-caustics')}`;
  }

  function swatchColor(sw, fb) {
    if (sw && typeof sw === 'object' && !Array.isArray(sw)) {
      if (typeof sw.hex === 'string' && sw.hex) return sw.hex;
      if (Array.isArray(sw.rgb) && sw.rgb.length >= 3) {
        return `rgb(${Math.round(clamp(Number(sw.rgb[0]) || 0, 0, 255))},${Math.round(clamp(Number(sw.rgb[1]) || 0, 0, 255))},${Math.round(clamp(Number(sw.rgb[2]) || 0, 0, 255))})`;
      }
    }
    return typeof sw === 'string' && sw ? sw : (fb || '#5b89d6');
  }

  function createWallpaperHud(opts = {}) {
    const win = opts.window || (typeof window !== 'undefined' ? window : G);
    const doc = opts.document || win?.document || (typeof document !== 'undefined' ? document : null);
    if (!win || !doc) return null;

    const getC = () => opts.client || win.__agPrismWallpaper || G.__agPrismWallpaper || null;
    const getB = () => getC()?.bridge || win.__agPrismWallpaperBridge || G.__agPrismWallpaperBridge || null;

    let destroyed = false, opened = false, collapsed = false, advOpen = false, patchSeq = 0;
    let hudEl = null, unsub = null, langObs = null, commitTm = null, toastTm = null;
    let locale = opts.locale, lang = resolveLang(doc, win, locale), pack = HUD_I18N[lang], refs = null;
    let dragPos = null, sizeObs = null, opener = null, peekOwner = null, focusFrame = null;
    let ownedStyle = null;

    const clrTm = (id) => { if (id) { try { clearTimeout(id); } catch {} } return null; };
    function showToast(msg) {
      if (!refs?.toastEl || !msg) return;
      refs.toastEl.textContent = String(msg);
      refs.toastEl.setAttribute('data-show', '1');
      toastTm = clrTm(toastTm);
      toastTm = setTimeout(() => { toastTm = null; refs?.toastEl?.setAttribute('data-show', '0'); }, 2200);
    }

    function ensureStyle() {
      if (destroyed || !doc.head) return;
      if (doc.getElementById(HUD_STYLE_ID)) return;
      ownedStyle = markOwned(doc.createElement('style'));
      ownedStyle.id = HUD_STYLE_ID;
      ownedStyle.textContent = HUD_CSS;
      doc.head.appendChild(ownedStyle);
    }

    function buildPatch(sk, slUp, topUp, rec) {
      const st = getC()?.getState?.() || {}, cs = st.slots?.[sk] || st.activeSlot || {};
      const adv = slUp.advanced ? { ...(cs.advanced || {}), ...slUp.advanced } : cs.advanced;
      const ns = { ...cs, ...slUp, ...(adv ? { advanced: adv } : {}) }, top = { ...(topUp || {}) };
      if (rec) {
        const mk = st.curator?.mediaKey || mediaKeyOf(ns, sk);
        if (isSafeKey(mk)) {
          const am = ns.advanced || {}, fm = am.focalMode;
          const dm = ['auto', 'editorial', 'focus', 'immersive'].includes(ns.directorMood) ? ns.directorMood : 'auto';
          top.mediaRecipes = {
            ...(top.mediaRecipes && typeof top.mediaRecipes === 'object' ? top.mediaRecipes : {}),
            [mk]: {
              stage: ns.stage === 'island' || ns.stage === 'aperture' ? ns.stage : 'melt',
              directorMood: dm,
              depthSandwich: am.depthSandwich === 'off' || am.depthSandwich === false ? 'off' : 'auto',
              exposure: Number(clamp(Number(ns.exposure ?? st.opacity ?? 0.36), 0.05, 0.95).toFixed(2)),
              blurPx: Math.round(clamp(Number(ns.blurPx ?? st.blurPx ?? 0), 0, 24)),
              focalMode: fm === 'left' || fm === 'center' || fm === 'right' ? fm : 'auto',
              selectedSwatchIndex: Math.round(clamp(Number(am.selectedSwatchIndex ?? 0), 0, 3)),
              customized: true,
              updatedAt: Date.now(),
            },
          };
        }
      }
      return { ...top, slot: sk, slots: { [sk]: ns }, nativeSlotPatch: slUp };
    }

    function persistPatch(slUp, topUp, imm, optsArg) {
      const rec = Boolean(optsArg?.recordRecipe), c = getC();
      if (slUp && Object.keys(slUp).length) c?.previewVisualVars?.(slUp);
      const st = c?.getState?.() || {}, sk = st.activeSlotKey || 'dark';
      if (typeof topUp?.enabled === 'boolean') c?.previewEnabled?.(topUp.enabled);
      const seq = ++patchSeq;
      const send = () => {
        commitTm = null;
        if (seq !== patchSeq || destroyed) return;
        const b = getB();
        if (!b?.isOnline?.()) return;
        const fn = typeof b.setConfig === 'function' ? b.setConfig : b.saveConfig;
        void fn(buildPatch(sk, slUp || {}, topUp, rec)).then((r) => {
          if (seq === patchSeq && !destroyed && r?.ok && r.config) getC()?.applyConfig?.(r.config);
          else if (seq === patchSeq && !destroyed && r?.error) showToast(r.error);
        });
      };
      commitTm = clrTm(commitTm);
      if (imm) send(); else commitTm = setTimeout(send, 48);
    }

    function selectSwatch(idx) {
      const i = Math.round(clamp(Number(idx) || 0, 0, 3));
      getC()?.handleCommand?.({ command: 'select-swatch', index: i });
      persistPatch({ advanced: { selectedSwatchIndex: i } }, { enabled: true }, true, { recordRecipe: true });
      syncFromClient();
    }

    function resetCurator() {
      commitTm = clrTm(commitTm);
      const seq = ++patchSeq;
      const c = getC(), cmdRes = c?.handleCommand?.({ command: 'reset-curator' }) || {};
      const st = c?.getState?.() || {}, sk = st.activeSlotKey || cmdRes.slot || 'dark', sl = st.slots?.[sk] || st.activeSlot || {};
      const cur = (cmdRes.curator && typeof cmdRes.curator === 'object' ? cmdRes.curator : null) || st.curator || {};
      const mk = (typeof cmdRes.mediaKey === 'string' && cmdRes.mediaKey) || (typeof cur.mediaKey === 'string' && cur.mediaKey) || mediaKeyOf(sl, sk);
      const pkStg = (v) => (v === 'melt' || v === 'island' || v === 'aperture' ? v : '');
      const stage = pkStg(cmdRes.stage) || pkStg(sl.stage) || pkStg(cur.recommendedStage) || 'melt';
      const rawExp = cmdRes.exposure !== undefined ? cmdRes.exposure : sl.exposure !== undefined ? sl.exposure : cur.recommendedExposure;
      const exposure = Number(clamp(Number(rawExp ?? st.opacity ?? 0.36), 0.05, 0.95).toFixed(2));
      const rf = cmdRes.focalMode || sl.advanced?.focalMode || cur.recommendedFocal || 'auto';
      const focalMode = rf === 'left' || rf === 'center' || rf === 'right' ? rf : 'auto';

      const b = getB(), fn = b?.isOnline?.() && isSafeKey(mk) ? (typeof b.setConfig === 'function' ? b.setConfig : b.saveConfig) : null;
      if (typeof fn === 'function') {
        const slPatch = { stage, directorMood: 'auto', exposure, blurPx: 0, advanced: { depthSandwich: 'auto', focalMode, selectedSwatchIndex: 0 } };
        const topPatch = {
          resetRecipeKey: mk,
          resetSlotValues: { stage, directorMood: 'auto', depthSandwich: 'auto', exposure, blurPx: 0, focalMode, selectedSwatchIndex: 0 },
        };
        void fn(buildPatch(sk, slPatch, topPatch, false)).then((r) => {
          if (seq !== patchSeq || destroyed) return;
          if (r?.ok && r.config) { getC()?.applyConfig?.(r.config); showToast(pack.curatorResetDone); }
          else if (r?.error) showToast(r.error);
        });
      }
      syncFromClient();
    }

    const C = 'ag-wp-hud-', T = 'prism-wp-hud-';
    const el = (tag, cls, attrs, kids) => {
      const n = doc.createElement(tag);
      if (cls) n.className = cls;
      if (attrs) for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      if (kids) for (const k of kids) if (k) n.appendChild(k);
      return n;
    };
    const btn = (cls, tid, ico) => {
      const b = el('button', cls, { 'data-prism-ignore': '1', ...(tid ? { 'data-testid': tid } : {}) });
      b.type = 'button';
      if (ico) b.appendChild(svgIcon(doc, ico));
      return b;
    };
    // Keep an explicit drag inside the viewport even after changing modes or languages.
    // An untouched HUD docks above the native composer if the two would intersect.
    function place() {
      if (!opened || !hudEl) return;
      const { width, height } = hudEl.getBoundingClientRect();
      if (!width || !height) return;
      const vw = win.innerWidth, vh = win.innerHeight;
      const left = clamp(dragPos?.left ?? vw - width - (vw <= 600 ? 16 : 20), 8, Math.max(8, vw - width - 8));
      let top = dragPos?.top ?? vh - height - 22;
      if (!dragPos) {
        for (const card of doc.querySelectorAll('[data-composer-card]')) {
          if (card.closest('aside,[hidden],[inert],[aria-hidden="true"],[data-sidebar-chat],[role="dialog"]')) continue;
          const r = card.getBoundingClientRect();
          if (r.width && r.height && r.left < left + width && r.right > left && r.top < top + height && r.bottom > top) {
            top = r.top - height - 12;
          }
        }
      }
      top = clamp(top, 8, Math.max(8, vh - height - 8));
      if (dragPos) dragPos = { left, top };
      Object.assign(hudEl.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, right: 'auto', bottom: 'auto' });
    }

    let drag = null;
    function startDrag(ev) {
      if (drag || peekOwner || ev.button !== 0 || (ev.pointerType && !ev.isPrimary) || ev.target.closest('button')) return;
      const r = hudEl.getBoundingClientRect();
      drag = { id: ev.pointerId, x: ev.clientX - r.left, y: ev.clientY - r.top };
      win.addEventListener('pointermove', moveDrag);
    }
    function moveDrag(ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      dragPos = { left: ev.clientX - drag.x, top: ev.clientY - drag.y };
      place();
    }
    function releaseHold() {
      if (!peekOwner) return;
      peekOwner = null;
      getC()?.setPeek?.(false);
    }
    function releasePointer(ev) {
      if (drag && (!ev || ev.pointerId === drag.id)) {
        drag = null;
        win.removeEventListener('pointermove', moveDrag);
      }
      if (!ev || (peekOwner?.kind === 'pointer' && ev.pointerId === peekOwner.id)) releaseHold();
    }
    const cancelInteraction = () => releasePointer();
    const onVisibility = () => { if (doc.hidden) cancelInteraction(); };

    function refreshLabels() {
      lang = resolveLang(doc, win, locale);
      pack = HUD_I18N[lang];
      applyLocale();
      syncFromClient();
      place();
    }

    function applyLocale() {
      if (!refs) return;
      hudEl.setAttribute('data-ag-cs-lang', lang);
      hudEl.lang = lang;
      refs.pillBar.setAttribute('aria-label', pack.title);
      refs.miniBar.setAttribute('aria-label', pack.title);
      refs.moodWrap.setAttribute('aria-label', pack.moodLabel);
      refs.stageSeg.setAttribute('aria-label', pack.stageLabel);
      refs.swWrap.setAttribute('aria-label', pack.swatchLabel);
      refs.advBox.setAttribute('aria-label', pack.advToggle);
      for (const [n, k] of [
        [refs.powerBtn, 'powerTip'], [refs.peekBtn, 'peekTip'], [refs.miniPeekBtn, 'peekTip'],
        [refs.studioBtn, 'settings'], [refs.geneResetBtn, 'curatorResetTip'],
        [refs.advToggleBtn, 'advToggle'], [refs.foldBtn, 'foldTip'], [refs.expandBtn, 'expandTip'], [refs.closeBtn, 'closeTip'],
      ]) {
        n.title = pack[k];
        n.setAttribute('aria-label', pack[k]);
      }
      refs.miniLbl.textContent = pack.pillLabel;
      for (const [mk, lk] of MOODS) refs.moodBtns[mk].textContent = pack[lk];
      for (const [sk, lk] of [['melt', 'stageMelt'], ['island', 'stageIsland'], ['aperture', 'stageAperture']]) {
        refs.stageBtns[sk].textContent = pack[lk];
      }
      refs.depthBtn.textContent = pack.advDepth;
      refs.depthBtn.title = pack.advDepthTip;
      if (refs.compareBtn) refs.compareBtn.textContent = pack.compare;
      for (const [advKey, , lblKey, tipKey] of CURATOR_SW) {
        const b = refs.featureChips[advKey];
        if (!b) continue;
        b.textContent = pack[lblKey];
        b.title = pack[tipKey];
        b.setAttribute('aria-label', `${pack[lblKey]}: ${pack[tipKey]}`);
      }
    }

    function syncFromClient(stOv) {
      if (!refs || !opened || destroyed) return;
      const st = stOv || getC()?.getState?.() || {}, sl = st.activeSlot || {}, adv = sl.advanced || {};
      const en = Boolean(st.enabled);
      refs.powerBtn.setAttribute('data-active', en ? '1' : '0');
      refs.powerBtn.setAttribute('aria-pressed', en ? 'true' : 'false');
      for (const button of [refs.peekBtn, refs.miniPeekBtn]) {
        button.disabled = !en;
        button.setAttribute('data-active', st.peekActive ? '1' : '0');
        button.setAttribute('aria-pressed', String(Boolean(st.peekActive)));
      }
      if (!en) releaseHold();
      if (refs.compareBtn) {
        refs.compareBtn.disabled = !en || !st.compareReady;
        refs.compareBtn.setAttribute('aria-pressed', st.compareActive ? 'true' : 'false');
        refs.compareBtn.setAttribute('data-active', st.compareActive ? '1' : '0');
      }

      const curMood = ['auto', 'editorial', 'focus', 'immersive'].includes(sl.directorMood) ? sl.directorMood : 'auto';
      for (const [mk] of MOODS) {
        const act = curMood === mk;
        refs.moodBtns[mk].setAttribute('data-active', act ? '1' : '0');
        refs.moodBtns[mk].setAttribute('aria-pressed', act ? 'true' : 'false');
      }

      const curStg = sl.stage === 'island' || sl.stage === 'aperture' ? sl.stage : 'melt';
      for (const [sk, b] of Object.entries(refs.stageBtns)) {
        b.setAttribute('data-active', curStg === sk ? '1' : '0');
        b.setAttribute('aria-pressed', String(curStg === sk));
      }

      const depthOn = adv.depthSandwich !== 'off' && adv.depthSandwich !== false;
      refs.depthBtn.setAttribute('data-active', depthOn ? '1' : '0');
      refs.depthBtn.setAttribute('aria-pressed', depthOn ? 'true' : 'false');

      const sws = Array.isArray(st.swatches) && st.swatches.length ? st.swatches : [{ hex: '#5b89d6' }, { hex: '#8d73d1' }, { hex: '#d97757' }, { hex: '#50a37b' }];
      const si = clamp(Number(adv.selectedSwatchIndex) || 0, 0, 3);
      for (let i = 0; i < 4; i++) {
        const sc = swatchColor(sws[i] || sws[0], '#5b89d6');
        const swLbl = `${pack.swatchLabel || 'Artwork Accent'} ${i + 1} (${sc})`;
        refs.geneSwatchBtns[i].style.backgroundColor = sc;
        refs.geneSwatchBtns[i].title = swLbl;
        refs.geneSwatchBtns[i].setAttribute('aria-label', swLbl);
        refs.geneSwatchBtns[i].setAttribute('data-active', i === si ? '1' : '0');
        refs.geneSwatchBtns[i].setAttribute('aria-pressed', String(i === si));
      }

      for (const [advKey] of CURATOR_SW) {
        if (!refs.featureChips[advKey]) continue;
        const on = adv[advKey] !== false;
        refs.featureChips[advKey].setAttribute('data-active', on ? '1' : '0');
        refs.featureChips[advKey].setAttribute('aria-pressed', on ? 'true' : 'false');
      }
    }

    function setCollapsed(value) {
      collapsed = Boolean(value);
      if (!refs) return;
      const focused = hudEl.contains(doc.activeElement);
      cancelInteraction();
      hudEl.setAttribute('data-collapsed', collapsed ? '1' : '0');
      place();
      if (focused) (collapsed ? refs.expandBtn : refs.foldBtn).focus({ preventScroll: true });
    }

    function setAdvanced(value) {
      advOpen = value;
      refs.advBox.setAttribute('data-open', value ? '1' : '0');
      refs.advBox.hidden = !value;
      refs.advToggleBtn.setAttribute('data-active', value ? '1' : '0');
      refs.advToggleBtn.setAttribute('aria-expanded', String(value));
      hudEl.setAttribute('data-adv-open', value ? '1' : '0');
      place();
    }

    function onKey(ev) {
      if (ev.defaultPrevented || ev.isComposing || ev.ctrlKey || ev.altKey || ev.metaKey || ev.shiftKey) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        if (drag || peekOwner) cancelInteraction();
        else if (advOpen && !collapsed) {
          setAdvanced(false);
          refs.advToggleBtn.focus({ preventScroll: true });
        } else close();
        return;
      }
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
      const group = ev.target.closest('[role="toolbar"], [role="region"]');
      if (!group) return;
      const buttons = Array.from(group.querySelectorAll('button:not(:disabled)'));
      const index = buttons.indexOf(ev.target);
      if (index < 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const next = ev.key === 'Home' ? 0 : ev.key === 'End' ? buttons.length - 1
        : (index + (ev.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus();
    }

    function bindPeek(button) {
      const start = (event) => {
        const pointer = event.type === 'pointerdown';
        if (pointer ? event.button !== 0 || (event.pointerType && !event.isPrimary)
          : !['Space', 'Enter'].includes(event.code) || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
        event.preventDefault();
        if (event.repeat || peekOwner || drag || button.disabled) return;
        peekOwner = { button, kind: pointer ? 'pointer' : 'key', id: pointer ? event.pointerId : event.code };
        getC()?.setPeek?.(true);
      };
      button.addEventListener('pointerdown', start);
      button.addEventListener('pointerleave', ev => {
        if (peekOwner?.button === button) releasePointer(ev);
      });
      button.addEventListener('keydown', start);
      button.addEventListener('keyup', ev => {
        if (peekOwner?.kind === 'key' && ev.code === peekOwner.id) releaseHold();
      });
      button.addEventListener('blur', () => { if (peekOwner?.button === button) releaseHold(); });
    }

    function buildDom() {
      const miniLbl = el('span', `${C}mini-lbl`), miniPeekBtn = btn(`${C}ico`, `${T}pill-peek`, 'eye'), expandBtn = btn(`${C}ico`, `${T}expand`, 'expand');
      const miniBar = el('div', `${C}mini`, { role: 'toolbar' }, [svgIcon(doc, 'prism'), miniLbl, miniPeekBtn, expandBtn]);

      const powerBtn = btn(`${C}ico`, `${T}power`, 'power');
      powerBtn.addEventListener('click', () => {
        const curOn = Boolean(getC()?.getState?.()?.enabled);
        persistPatch({}, { enabled: !curOn }, true);
        syncFromClient();
      });

      const moodWrap = el('div', `${C}moods`, { role: 'group' }), moodBtns = {};
      for (const [mk] of MOODS) {
        const b = btn(`${C}chip`, `${T}mood-${mk}`);
        b.addEventListener('click', () => {
          persistPatch({ directorMood: mk }, { enabled: true }, true, { recordRecipe: true });
          syncFromClient();
        });
        moodBtns[mk] = b;
        moodWrap.appendChild(b);
      }

      const peekBtn = btn(`${C}ico`, `${T}peek`, 'eye');
      const studioBtn = btn(`${C}ico`, `${T}studio`, 'studio');
      studioBtn.addEventListener('click', async () => {
        if (studioBtn.disabled) return;
        studioBtn.disabled = true;
        try {
          await opts.openStudio();
          if (refs?.studioBtn === studioBtn) close();
        } catch {
          if (refs?.studioBtn === studioBtn) {
            studioBtn.disabled = false;
            showToast(opts.errorText?.() || pack.settings);
          }
        }
      });

      const geneResetBtn = btn(`${C}ico`, `${T}gene-reset`, 'reset');
      geneResetBtn.addEventListener('click', resetCurator);

      const advToggleBtn = btn(`${C}ico`, `${T}adv-toggle`, 'tune');
      const foldBtn = btn(`${C}ico`, `${T}fold`, 'fold');
      const closeBtn = btn(`${C}ico`, `${T}close`, 'close');

      const pillBar = el('div', 'hud-fresnel-pill', { role: 'toolbar', 'aria-label': pack.title }, [
        powerBtn, moodWrap, el('span', `${C}sep`, { 'aria-hidden': 'true' }),
        peekBtn, opts.openStudio ? studioBtn : null, geneResetBtn, advToggleBtn, foldBtn, closeBtn,
      ]);

      // On-demand single-surface micro-darkroom drawer (collapsed & hidden by default)
      const stageSeg = el('div', `${C}seg`, { role: 'group' }), stageBtns = {};
      for (const sk of ['melt', 'island', 'aperture']) {
        const b = btn(`${C}seg-btn`, `${T}stage-${sk}`);
        b.addEventListener('click', () => {
          const sl = getC()?.getState?.()?.activeSlot || {};
          persistPatch({ stage: sk, ...(sl.stage !== sk || Number(sl.blurPx) > 0 ? { blurPx: 0 } : {}) }, { enabled: true }, true, { recordRecipe: true });
          syncFromClient();
        });
        stageBtns[sk] = b;
        stageSeg.appendChild(b);
      }

      const swWrap = el('div', `${C}sw`, { role: 'group' }), geneSwatchBtns = [];
      for (let i = 0; i < 4; i++) {
        const d = btn(`${C}gdot`, `${T}gene-swatch-${i}`);
        d.setAttribute('aria-label', `${pack.swatchLabel || 'Artwork Accent'} ${i + 1}`);
        d.addEventListener('click', () => selectSwatch(i));
        geneSwatchBtns.push(d);
        swWrap.appendChild(d);
      }

      const featureGrid = el('div', `${C}tgrid`), featureChips = {};
      const depthBtn = btn(`${C}tchip`, `${T}depth-sandwich`);
      depthBtn.setAttribute('aria-pressed', 'true');
      depthBtn.addEventListener('click', () => {
        const cur = getC()?.getState?.()?.activeSlot?.advanced?.depthSandwich;
        const next = cur === 'off' || cur === false ? 'auto' : 'off';
        persistPatch({ advanced: { depthSandwich: next } }, null, true, { recordRecipe: true });
        syncFromClient();
      });
      if (!opts.supportedFeatures || opts.supportedFeatures.includes('depthSandwich')) featureGrid.appendChild(depthBtn);
      const compareBtn = typeof getC()?.toggleCompare === 'function' ? btn(`${C}tchip`, `${T}compare`) : null;
      if (compareBtn) {
        compareBtn.addEventListener('click', () => getC()?.toggleCompare?.(pack.compare));
        featureGrid.appendChild(compareBtn);
      }

      for (const [advKey, tid] of CURATOR_SW) {
        if (opts.supportedFeatures && !opts.supportedFeatures.includes(advKey)) continue;
        const b = btn(`${C}tchip`, `${T}${tid}`);
        b.setAttribute('aria-pressed', 'true');
        b.setAttribute('data-active', '1');
        b.addEventListener('click', () => {
          const on = getC()?.getState?.()?.activeSlot?.advanced?.[advKey] !== false;
          persistPatch({ advanced: { [advKey]: !on } }, null, true);
          syncFromClient();
        });
        featureChips[advKey] = b;
        featureGrid.appendChild(b);
      }

      const advBox = el('div', `${C}adv`, { 'data-open': '0', id: `${HUD_ROOT_ID}-drawer`, role: 'region' }, [
        el('div', `${C}adv-row`, null, [stageSeg, swWrap]),
        featureGrid,
      ]);
      advBox.hidden = true;
      advToggleBtn.setAttribute('aria-controls', advBox.id);
      advToggleBtn.setAttribute('aria-expanded', 'false');

      const toastEl = el('div', `${C}toast`, { 'data-testid': `${T}toast`, 'data-show': '0', role: 'status', 'aria-live': 'polite' });
      const rootDiv = markOwned(el('div', null, {
        id: HUD_ROOT_ID, 'data-testid': 'prism-wallpaper-hud', 'data-prism-ignore': '1',
        'data-collapsed': collapsed ? '1' : '0', 'data-adv-open': '0',
      }, [advBox, toastEl, pillBar, miniBar]));

      advToggleBtn.addEventListener('click', () => {
        setAdvanced(!advOpen);
        if (advOpen) stageSeg.querySelector('[aria-pressed="true"]')?.focus();
      });

      bindPeek(peekBtn);
      bindPeek(miniPeekBtn);
      foldBtn.addEventListener('click', () => setCollapsed(true));
      expandBtn.addEventListener('click', () => setCollapsed(false));
      closeBtn.addEventListener('click', () => close());
      pillBar.addEventListener('pointerdown', startDrag);
      miniBar.addEventListener('pointerdown', startDrag);
      rootDiv.addEventListener('keydown', onKey);

      refs = {
        miniLbl, miniPeekBtn, expandBtn, powerBtn, moodBtns, peekBtn, studioBtn,
        pillBar, miniBar, moodWrap, stageSeg, swWrap, advBox,
        geneResetBtn, advToggleBtn, foldBtn, closeBtn, stageBtns, geneSwatchBtns, depthBtn, compareBtn, featureChips, toastEl,
      };
      return rootDiv;
    }

    function open() {
      if (destroyed || !doc.body) return;
      const existing = doc.getElementById(HUD_ROOT_ID);
      if (existing && existing !== hudEl) return;
      ensureStyle();
      if (opened && hudEl?.parentElement === doc.body) { refreshLabels(); return; }
      if (opened) close();
      opener = doc.activeElement;
      hudEl = buildDom();
      doc.body.appendChild(hudEl);
      opened = true;
      refreshLabels();
      unsub = getC()?.subscribe?.(syncFromClient);
      win.addEventListener('resize', place);
      win.addEventListener('blur', cancelInteraction);
      win.addEventListener('pointerup', releasePointer, true);
      win.addEventListener('pointercancel', releasePointer, true);
      doc.addEventListener('visibilitychange', onVisibility);
      if (win.ResizeObserver) {
        sizeObs = new win.ResizeObserver(place);
        sizeObs.observe(hudEl);
        for (const card of doc.querySelectorAll('[data-composer-card]')) sizeObs.observe(card);
      }
      if (win.MutationObserver) {
        langObs = new win.MutationObserver(() => {
          if (!opened) return;
          if (doc.documentElement.hasAttribute('data-ag-prism-wallpaper-hole')
            || doc.body.matches('[data-has-browser-hole="true"], [data-has-drawer-browser-hole="true"]')) cancelInteraction();
          if (resolveLang(doc, win, locale) !== lang) refreshLabels();
          else place();
        });
        langObs.observe(doc.documentElement, { attributeFilter: ['lang', 'data-ag-cs-lang', 'data-ag-prism-lang', 'data-ag-prism-wallpaper-hole'] });
        langObs.observe(doc.body, { attributeFilter: ['data-has-browser-hole', 'data-has-drawer-browser-hole'] });
      }
      // The settings dialog closes after open() resolves. Do not redirect an active editor.
      if (opener?.matches?.('[data-prism-wallpaper-hud-open]')) {
        const root = hudEl;
        focusFrame = win.requestAnimationFrame(() => {
          focusFrame = null;
          if (hudEl === root && (doc.activeElement === opener || doc.activeElement === doc.body)) {
            (collapsed ? refs.expandBtn : refs.powerBtn).focus({ preventScroll: true });
          }
        });
      }
    }

    function close() {
      if (!opened) return;
      const restore = !destroyed && hudEl.contains(doc.activeElement) && opener?.isConnected;
      opened = false;
      patchSeq++;
      if (focusFrame !== null) win.cancelAnimationFrame(focusFrame);
      focusFrame = null;
      cancelInteraction();
      getC()?.closeCompare?.();
      win.removeEventListener('resize', place);
      win.removeEventListener('blur', cancelInteraction);
      win.removeEventListener('pointerup', releasePointer, true);
      win.removeEventListener('pointercancel', releasePointer, true);
      doc.removeEventListener('visibilitychange', onVisibility);
      sizeObs?.disconnect(); sizeObs = null;
      advOpen = false;
      commitTm = clrTm(commitTm);
      toastTm = clrTm(toastTm);
      try { unsub?.(); } catch {} unsub = null;
      try { langObs?.disconnect?.(); } catch {} langObs = null;
      if (hudEl) { try { hudEl.remove?.(); } catch {} hudEl = null; }
      refs = null;
      if (restore) opener.focus?.({ preventScroll: true });
      opener = null;
    }

    return {
      open, close,
      toggle() { if (opened) close(); else open(); return opened; },
      isOpen: () => opened,
      setCollapsed,
      setLocale(value) { locale = value; if (opened && resolveLang(doc, win, locale) !== lang) refreshLabels(); },
      destroy() { if (destroyed) return; destroyed = true; close(); ownedStyle?.remove(); ownedStyle = null; },
    };
  }

  const exported = { HUD_ROOT_ID, HUD_STYLE_ID, HUD_CSS, HUD_I18N, createWallpaperHud };
  if (typeof module === 'object' && module.exports) module.exports = exported;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
