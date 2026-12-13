// SPDX-License-Identifier: GPL-3.0-only
// RMvdesi/obsidian-prism 264a4d1fbe5298734c4f0ed73a3944fe7a606d24; native adapters recorded in NOTICE.
// Obsidian Prism — Ch23 Prompt Enhancer Preview Panel & Styles
(function (root) {
  'use strict';
  const G = root || (typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : null);
  if (!G) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const NO_TR_KEYS = ['translate:no', 'data-no-translate:true', 'data-ag-localization-skip:true', 'data-agy-no-translate:true', 'data-antigravity-zh-skip:1', 'data-ag-no-i18n:', 'data-ag-owned:1', 'data-ag-prism-pe-owned:1'];
  const ENHANCER_CSS = [
    '.ag-pe-ctl,.ag-pe-c,.ag-pe-bg{--b1:var(--ag-cs-border-1,rgba(128,128,128,.28));--b2:var(--ag-cs-border-2,rgba(128,128,128,.46));--pbg:var(--ag-cs-pill-bg,rgba(128,128,128,.08));--hv:var(--secondary,rgba(128,128,128,.16))}',
    '.ag-pe-c{display:inline-flex;align-items:center;gap:6px;margin-inline:4px;vertical-align:middle;flex-wrap:wrap;max-width:100%;min-width:0}',
    '.ag-pe-btn,.ag-pe-rst,.ag-pe-act,.ag-pe-b,.ag-pe-r{display:inline-flex;align-items:center;gap:5px;border-radius:7px;border:1px solid var(--b1);background:var(--pbg);color:var(--foreground,inherit);font:500 12px/1 inherit;cursor:pointer;transition:background-color 140ms ease,border-color 140ms ease,opacity 140ms ease}',
    '.ag-pe-btn,.ag-pe-rst,.ag-pe-b,.ag-pe-r{height:26px;padding:0 9px}.ag-pe-act{height:30px;padding:0 12px;border-radius:8px;font-size:12.5px}',
    '.ag-pe-btn:hover,.ag-pe-rst:hover,.ag-pe-act:hover,.ag-pe-b:hover,.ag-pe-r:hover{border-color:var(--b2);background:var(--hv)}.ag-pe-act.is-pri{border-color:rgba(99,102,241,.55);background:rgba(99,102,241,.24)}.ag-pe-btn[data-loading="1"],.ag-pe-b[data-loading="1"]{opacity:.86}',
    '.ag-pe-rst[hidden],.ag-pe-st[hidden],.ag-pe-ntc[hidden],.ag-pe-r[hidden],.ag-pe-s[hidden]{display:none!important}',
    '.ag-pe-st,.ag-pe-s{max-width:260px;font-size:11.5px;line-height:1.3;color:var(--muted-foreground,rgba(128,128,128,.9));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ag-pe-st[data-tone="warn"],.ag-pe-s[data-tone="warn"]{color:#e5a00d}.ag-pe-st[data-tone="error"],.ag-pe-s[data-tone="error"]{color:#ef4444}.ag-pe-st[data-tone="ok"],.ag-pe-s[data-tone="ok"]{color:#22c55e}',
    '.ag-pe-bg{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(8,10,16,.48);backdrop-filter:blur(10px)}',
    '.ag-pe-dlg[open]{width:min(680px,92vw);max-height:88dvh;margin:auto;padding:0;box-sizing:border-box;display:flex;flex-direction:column;border-radius:14px;border:1px solid var(--b2);background:var(--background,var(--dsw-alias-bg-layer-1,#14161c));color:var(--foreground,var(--dsw-alias-label-primary,#f2f4f8));box-shadow:0 18px 48px rgba(0,0,0,.42);overflow:auto}',
    '.ag-pe-dlg::backdrop{background:transparent}.ag-pe-dlg [hidden]{display:none!important}.ag-pe-dlg button:disabled{opacity:.5;cursor:default}',
    '.ag-pe-c button,.ag-pe-dlg button{font-family:inherit;white-space:nowrap}.ag-pe-c button:focus-visible,.ag-pe-dlg :focus-visible{outline:2px solid currentColor;outline-offset:1px}',
    '.ag-pe-c .ag-pe-s{white-space:normal;overflow-wrap:anywhere;max-width:min(300px,70vw)}.ag-pe-c button{font-size:12px}',
    '.ag-pe-hd,.ag-pe-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px}.ag-pe-hd{border-bottom:1px solid var(--b1)}.ag-pe-ft{flex-wrap:wrap;border-top:1px solid var(--b1)}.ag-pe-ttl{margin:0;font-size:14px;font-weight:600}',
    '.ag-pe-cls{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer}.ag-pe-cls:hover{background:var(--hv)}',
    '.ag-pe-ntc{margin:10px 16px 0;padding:8px 10px;border-radius:8px;border:1px solid rgba(229,160,13,.42);background:rgba(229,160,13,.12);font-size:12px;line-height:1.45;white-space:pre-line;overflow-wrap:anywhere;max-height:20dvh;overflow:auto;flex-shrink:0}',
    '.ag-pe-tabs{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px 0}.ag-pe-tgrp,.ag-pe-acts{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '.ag-pe-tab{padding:5px 10px;border-radius:7px;border:1px solid var(--b1);background:transparent;color:inherit;font-size:12px;font-weight:500;cursor:pointer}.ag-pe-tab[aria-selected="true"]{background:var(--hv);border-color:var(--b2)}',
    '.ag-pe-meta{font-size:11.5px;color:var(--muted-foreground,rgba(128,128,128,.88))}.ag-pe-bd{padding:12px 16px;overflow:auto;flex:1 1 auto}',
    '.ag-pe-pre,.ag-pe-ed{width:100%;min-height:160px;max-height:46vh;margin:0;padding:12px;box-sizing:border-box;border-radius:10px;border:1px solid var(--b1);background:var(--pbg);color:inherit;font-family:inherit;font-size:13px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto;resize:vertical;user-select:text}',
    '.ag-pe-bd{min-height:80px}.ag-pe-tabs{flex-wrap:wrap}.ag-pe-hd,.ag-pe-tabs,.ag-pe-ft{flex-shrink:0}',
    '@container (max-width:560px){.ag-pe-c{gap:3px}.ag-pe-c button{padding:0 6px}.ag-pe-c button span{display:none}}',
    '@media (max-width:560px){.ag-pe-c button span{display:none}.ag-pe-c button{padding:0 6px}.ag-pe-ft .ag-pe-act{padding:0 8px}}',
    '@media (prefers-reduced-motion:reduce){.ag-pe-bg{backdrop-filter:none}.ag-pe-c button,.ag-pe-dlg button{transition:none}}',
    'html[data-ag-cs-perf-mode="performance"] .ag-pe-bg,html[data-ag-cs-motion="off"] .ag-pe-bg{backdrop-filter:none!important}',
    'html[data-ag-cs-motion="off"] .ag-pe-btn,html[data-ag-cs-motion="off"] .ag-pe-rst,html[data-ag-cs-motion="off"] .ag-pe-act,html[data-ag-cs-motion="off"] .ag-pe-b,html[data-ag-cs-motion="off"] .ag-pe-r{transition:none!important}',
  ].join('\n');

  const T = (fn) => { try { return fn(); } catch {} };
  const isFn = (v) => typeof v === 'function';
  const isStr = (v) => typeof v === 'string';

  function sanitizeEnhancedText(raw) {
    if (!isStr(raw)) return '';
    let text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';
    const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```$/.exec(text);
    if (m && !m[1].includes('\n```')) text = m[1].trim();
    return text;
  }

  function setHidden(el, hide) {
    if (!el) return;
    el.hidden = Boolean(hide);
    hide ? el.setAttribute?.('hidden', '') : el.removeAttribute?.('hidden');
  }

  function markOwned(el) {
    if (isFn(el?.setAttribute)) {
      for (let i = 0; i < NO_TR_KEYS.length; i++) {
        const idx = NO_TR_KEYS[i].indexOf(':');
        el.setAttribute(NO_TR_KEYS[i].slice(0, idx), NO_TR_KEYS[i].slice(idx + 1));
      }
    }
    return el;
  }

  function mkEl(doc, tag, cls, attrs, text) {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'type' && tag === 'button') n.type = v;
        else n.setAttribute(k, v);
      }
    }
    if (isStr(text)) n.textContent = text;
    return n;
  }

  function createSvgIcon(doc, kind) {
    if (!isFn(doc?.createElementNS)) return null;
    return T(() => {
      const svg = doc.createElementNS(SVG_NS, 'svg');
      const a = { viewBox: '0 0 16 16', width: '13', height: '13', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' };
      for (const [k, v] of Object.entries(a)) svg.setAttribute(k, v);
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', kind === 'restore' ? 'M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6.5M3.5 6.5L6 4M3.5 6.5L6 9' : kind === 'close' ? 'M4 4l8 8M12 4l-8 8' : 'M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z');
      if (kind === 'preview') p.setAttribute('d', 'M1 8Q8 -2 15 8Q8 18 1 8ZM10 8a2 2 0 1 1-4 0a2 2 0 1 1 4 0');
      svg.appendChild(p);
      return svg;
    }) || null;
  }

  function createPanel({ doc, win, original, enhanced, warnings = [], getLabels, close, request, replace, canCopy }) {
    const prefix = 'prism-prompt-enhancer-';
    const element = (tag, cls, id, attrs) => mkEl(doc, tag, cls, { 'data-testid': prefix + id, ...attrs });
    const button = (id, cls, attrs) => element('button', cls, id, { type: 'button', ...attrs });
    const backdrop = markOwned(element('div', 'ag-pe-bg', 'panel-backdrop'));
    const panel = markOwned(element('dialog', 'ag-pe-dlg', 'panel', {
      role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': prefix + 'title',
    }));
    const head = mkEl(doc, 'div', 'ag-pe-hd');
    const title = mkEl(doc, 'h3', 'ag-pe-ttl', { id: prefix + 'title' });
    const closeBtn = button('close', 'ag-pe-cls');
    closeBtn.append(createSvgIcon(doc, 'close') || '×');
    head.append(title, closeBtn);
    const notice = element('div', 'ag-pe-ntc', 'notice', { role: 'status' });
    const tabs = mkEl(doc, 'div', 'ag-pe-tabs'), group = mkEl(doc, 'div', 'ag-pe-tgrp', { role: 'tablist' });
    const meta = element('span', 'ag-pe-meta', 'count');
    const makeTab = key => button(key, 'ag-pe-tab', { role: 'tab', id: prefix + key, 'aria-controls': prefix + 'body' });
    const tabEnh = makeTab('tab-enhanced'), tabOrig = makeTab('tab-original');
    group.append(tabOrig, tabEnh);
    tabs.append(group, meta);
    const body = mkEl(doc, 'div', 'ag-pe-bd', { id: prefix + 'body', role: 'tabpanel' });
    const pre = element('pre', 'ag-pe-pre', 'content', { tabindex: '0', dir: 'auto' });
    const edit = element('textarea', 'ag-pe-ed', 'edit-input', { dir: 'auto' });
    body.append(pre, edit);
    const foot = mkEl(doc, 'div', 'ag-pe-ft'), left = mkEl(doc, 'div', 'ag-pe-acts'), right = mkEl(doc, 'div', 'ag-pe-acts');
    const btns = {};
    for (const key of ['copy', 'edit', 'retry', 'cancel', 'replace']) {
      btns[key] = button(key, 'ag-pe-act');
      (key === 'cancel' || key === 'replace' ? right : left).append(btns[key]);
    }
    foot.append(left, right);
    panel.append(head, notice, tabs, body, foot);
    backdrop.append(panel);

    let isOrig = enhanced === undefined, editing = false, busy = false, conflict = false, error = '';
    let copySeq = 0, copyTimer, copyState = '';
    const life = new win.AbortController();
    const listen = (node, type, fn) => node.addEventListener(type, fn, { signal: life.signal });
    const current = () => isOrig ? original : enhanced;
    const resetCopy = () => {
      copySeq++;
      win.clearTimeout(copyTimer);
      copyState = '';
    };
    const render = () => {
      const tx = getLabels(), waiting = enhanced === undefined;
      const selected = isOrig ? tabOrig : tabEnh;
      title.textContent = tx.panelTitle;
      closeBtn.title = tx.close;
      closeBtn.setAttribute('aria-label', tx.close);
      group.setAttribute('aria-label', tx.preview);
      tabOrig.textContent = tx.tabOriginal;
      tabEnh.textContent = tx.tabEnhanced;
      tabEnh.disabled = waiting;
      for (const tab of [tabOrig, tabEnh]) {
        tab.setAttribute('aria-selected', String(tab === selected));
        tab.tabIndex = tab === selected ? 0 : -1;
      }
      body.setAttribute('aria-labelledby', selected.id);
      body.setAttribute('aria-busy', String(busy));
      meta.textContent = `${current().length} ${tx.charCount}`;
      setHidden(pre, editing);
      setHidden(edit, !editing);
      edit.readOnly = busy;
      edit.setAttribute('aria-label', tx.tabEnhanced);
      if (!editing && pre.textContent !== current()) pre.textContent = current();
      const messages = [conflict && tx.conflict, ...warnings.map(key => tx[key]), error, copyState === 'copyFailed' && tx.copyFailed];
      notice.textContent = messages.filter(Boolean).join('\n') || (waiting ? tx.previewHint : '');
      setHidden(notice, !notice.textContent);
      btns.edit.disabled = isOrig || busy;
      btns.edit.textContent = editing ? tx.doneEdit : tx.edit;
      btns.copy.textContent = copyState === 'copied' ? tx.copied : tx.copy;
      btns.cancel.textContent = tx.cancel;
      btns.retry.disabled = busy || conflict;
      btns.retry.textContent = busy ? tx.loading : waiting ? tx.button : tx.retry;
      btns.retry.classList.toggle('is-pri', waiting);
      btns.replace.textContent = tx.replace;
      btns.replace.classList.add('is-pri');
      setHidden(btns.replace, waiting);
      btns.replace.disabled = isOrig || busy || conflict || !sanitizeEnhancedText(enhanced);
    };
    const select = orig => {
      if (!orig && enhanced === undefined) return;
      resetCopy();
      if (orig !== isOrig) editing = false;
      isOrig = orig;
      render();
      (orig ? tabOrig : tabEnh).focus();
    };
    listen(tabOrig, 'click', () => select(true));
    listen(tabEnh, 'click', () => select(false));
    listen(group, 'keydown', ev => {
      if (enhanced === undefined || !['Home', 'End', 'ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
      ev.preventDefault();
      select(ev.key === 'Home' || (ev.key !== 'End' && !isOrig));
    });
    listen(btns.edit, 'click', () => {
      editing = !editing;
      if (editing) edit.value = enhanced;
      render();
      if (editing) edit.focus();
    });
    listen(edit, 'input', () => {
      if (!editing || busy) return;
      resetCopy();
      enhanced = edit.value;
      render();
    });
    listen(btns.copy, 'click', async () => {
      if (!canCopy()) return;
      resetCopy();
      const seq = copySeq;
      let result = 'copied';
      try { await win.navigator.clipboard.writeText(current()); }
      catch { result = 'copyFailed'; }
      if (copySeq !== seq) return;
      copyState = result;
      render();
      copyTimer = win.setTimeout(() => { copyState = ''; render(); }, 1600);
    });
    listen(btns.retry, 'click', request);
    listen(btns.replace, 'click', () => {
      const text = sanitizeEnhancedText(enhanced);
      if (!busy && !isOrig && !conflict && text) replace(text);
    });
    listen(closeBtn, 'click', close);
    listen(btns.cancel, 'click', close);
    listen(backdrop, 'click', ev => { if (ev.target === backdrop) close(); });
    // A click on a native ::backdrop targets the dialog itself.
    listen(panel, 'click', ev => {
      if (ev.target !== panel) return;
      const rect = panel.getBoundingClientRect();
      if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) close();
    });
    listen(panel, 'cancel', ev => { ev.preventDefault(); close(); });
    listen(panel, 'keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape' && !ev.isComposing) { ev.preventDefault(); close(); }
    });
    render();
    doc.body.append(backdrop);
    if (panel.showModal) panel.showModal();
    else panel.setAttribute('open', '');
    (isOrig ? tabOrig : tabEnh).focus();
    return {
      panel, render,
      setConflict() { conflict = true; render(); },
      setBusy(value, message = '') { busy = value; error = message; render(); },
      showResult(text, notices) {
        resetCopy();
        enhanced = text;
        warnings = notices;
        editing = busy = isOrig = false;
        render();
        tabEnh.focus();
      },
      destroy() {
        resetCopy();
        life.abort();
        panel.close?.();
        backdrop.remove();
      },
    };
  }

  module.exports = Object.freeze({ ENHANCER_CSS, createPanel, sanitizeEnhancedText, setHidden, markOwned, mkEl, createSvgIcon });
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
