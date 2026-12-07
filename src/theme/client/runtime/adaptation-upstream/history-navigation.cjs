// SPDX-License-Identifier: GPL-3.0-only
// Retained from RMvdesi/obsidian-prism d6c4d93f2dfc1dbb1ece0c7f18869b495389a1d5
// vendor/context-guard/context-guard-shield.js; standalone CommonJS export only.
const safe = (fn) => { try { return fn(); } catch {} };
function hookHistoryNav(win, onRouteChange) {
  const hist = win?.history;
  if (!hist || (typeof hist.pushState !== 'function' && typeof hist.replaceState !== 'function')) return null;
  const sym = Symbol.for('agPrism.historyHook');
  let hook = win[sym];
  const pStale = typeof hist.pushState !== 'function' || hist.pushState !== hook?.wrapPush;
  const rStale = typeof hist.replaceState !== 'function' || hist.replaceState !== hook?.wrapReplace;
  if (!hook || (pStale && rStale)) {
    const origPush = typeof hist.pushState === 'function' ? hist.pushState : null;
    const origReplace = typeof hist.replaceState === 'function' ? hist.replaceState : null;
    hook = { origPush, origReplace, wrapPush: null, wrapReplace: null, listeners: new Set() };
    const emit = () => { for (const fn of Array.from(hook.listeners)) safe(fn); };
    try {
      if (origPush) {
        hook.wrapPush = function () { const r = origPush.apply(this, arguments); emit(); return r; };
        hist.pushState = hook.wrapPush;
      }
      if (origReplace) {
        hook.wrapReplace = function () { const r = origReplace.apply(this, arguments); emit(); return r; };
        hist.replaceState = hook.wrapReplace;
      }
    } catch {
      return null;
    }
    win[sym] = hook;
  }
  hook.listeners.add(onRouteChange);
  return () => {
    hook.listeners.delete(onRouteChange);
    if (!hook.listeners.size) {
      safe(() => {
        if (hook.origPush && hist.pushState === hook.wrapPush) hist.pushState = hook.origPush;
        if (hook.origReplace && hist.replaceState === hook.wrapReplace) hist.replaceState = hook.origReplace;
      });
      if (win[sym] === hook) delete win[sym];
    }
  };
}
module.exports = { hookHistoryNav };
