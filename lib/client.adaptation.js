// SPDX-License-Identifier: GPL-3.0-only
window.__ModuleLoader__.load({id:"dsh-obsidian-prism",chunk:"client.adaptation.js",factory(__prismRequire){const __prismStyles=[];const require=__prismRequire;const module={exports:{}};const exports=module.exports;
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/theme/client/runtime/adaptation-upstream/strict-input-focus.cjs
var require_strict_input_focus = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/strict-input-focus.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      const api = factory(root);
      if (root) root.__agPrismStrictInputFocus = api;
      if (typeof window !== "undefined" && window && window !== root) window.__agPrismStrictInputFocus = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function(G) {
      "use strict";
      const COMPOSER_CONTAINER_SELECTOR = '[data-testid="composer-editor"],[data-testid="agent-input-box"],[data-testid="subagent-tab-composer"],.surface-composer-card,.agy-composer,.surface-composer,#antigravity\\.agentSidePanelInputBox';
      const COMPOSER_INPUT_TARGETS_SELECTOR = '[data-testid="composer-editor"] [contenteditable="true"],[data-testid="composer-editor"] textarea,[data-testid="composer-editor"] input,[data-testid="agent-input-box"] [contenteditable="true"],[data-testid="agent-input-box"] textarea,[data-testid="agent-input-box"] input,[data-testid="subagent-tab-composer"] [contenteditable="true"],[data-testid="subagent-tab-composer"] textarea,[data-testid="subagent-tab-composer"] input,.surface-composer-card [contenteditable="true"],.surface-composer-card textarea,.surface-composer-card input,.agy-composer [contenteditable="true"],.agy-composer textarea,.agy-composer input,.surface-composer [contenteditable="true"],.surface-composer textarea,.surface-composer input,.ProseMirror[contenteditable="true"],#antigravity\\.agentSidePanelInputBox';
      const COMPOSER_SEND_BUTTONS_SELECTOR = '[data-testid="input-send-button"],[data-testid="send-button"],[data-testid="agent-input-box"] button[type="submit"],[data-testid="composer-editor"] button[type="submit"],[data-testid="subagent-tab-composer"] button[type="submit"],.surface-composer-card button[type="submit"],.agy-composer button[type="submit"],.surface-composer button[type="submit"]';
      const CONTAINER_TIDS = /* @__PURE__ */ new Set(["agent-input-box", "composer-editor", "composer-editor-input", "subagent-tab-composer", "composer-input", "chat-input-box"]);
      const CONTAINER_CLASSES = ["surface-composer-card", "agy-composer", "surface-composer"];
      const PANE_BOUNDARY_TIDS = /* @__PURE__ */ new Set(["conversation-view", "subagent-tab-content", "side-question-panel", "aux-pane-split"]);
      const EXCLUDED_TIDS = /* @__PURE__ */ new Set(["ag-prism-dock-host", "conversation-list-sidebar", "prism-prompt-enhancer-panel"]);
      const EXCLUDED_IDS = /* @__PURE__ */ new Set(["ag-cs-settings-sec", "ag-prism-periodic-picker-root"]);
      const SEND_TIDS = /* @__PURE__ */ new Set(["input-send-button", "send-button"]), FOOTER_TIDS = /* @__PURE__ */ new Set(["composer-footer", "agent-input-footer", "input-box-bottom-toolbar"]);
      const NON_TEXT_INPUTS = /* @__PURE__ */ new Set(["button", "submit", "reset", "checkbox", "radio", "file", "hidden", "image", "range", "color"]);
      const INTERACTIVE_ROLES = /* @__PURE__ */ new Set(["button", "menuitem", "switch", "slider", "combobox", "listbox", "option"]);
      const FOCUS_SHORTCUT_KEYS = /* @__PURE__ */ new Set(["l", "k", "i", "/"]), FOCUS_SHORTCUT_CODES = /* @__PURE__ */ new Set(["KeyL", "KeyK", "KeyI", "Slash"]);
      const CAP_PASSIVE = Object.freeze({ capture: true, passive: true }), ACTIVE_BY_DOC = /* @__PURE__ */ new WeakMap(), PROTO_PATCHES = /* @__PURE__ */ new WeakMap();
      const isFn = (val) => typeof val === "function", getTag = (el) => String(el?.tagName || "").toUpperCase();
      const getAttr = (el, key) => el && isFn(el.getAttribute) ? el.getAttribute(key) : null;
      const getTid = (el) => String(getAttr(el, "data-testid") || ""), getId = (el) => String(el?.id || getAttr(el, "id") || "");
      const parentOf = (el) => el && (el.parentElement || el.parentNode) || null, normalizeEl = (node) => node && node.nodeType === 3 ? parentOf(node) : node || null;
      const isEl = (node) => Boolean(node && (node.nodeType === 1 || node.nodeType === void 0 && typeof node.tagName === "string"));
      const hasCls = (el, cls) => el?.classList && isFn(el.classList.contains) ? el.classList.contains(cls) : typeof el?.className === "string" && el.className.split(/\s+/).includes(cls);
      const containsNode = (root, target) => {
        if (!root || !target) return false;
        if (root === target) return true;
        if (isFn(root.contains)) {
          try {
            return Boolean(root.contains(target));
          } catch {
          }
        }
        for (let cur = target, step = 0; cur && step < 32; step++) {
          if (cur === root) return true;
          cur = parentOf(cur);
        }
        return false;
      };
      const walkAncestors = (target, maxDepth, visitor) => {
        for (let cur = normalizeEl(target), step = 0; cur && step < maxDepth; step++) {
          const result = visitor(cur);
          if (result !== void 0) return result;
          const tag = getTag(cur);
          if (tag === "BODY" || tag === "HTML") break;
          cur = parentOf(cur);
        }
        return void 0;
      };
      const isExcludedNode = (el) => {
        const tid = getTid(el);
        return EXCLUDED_TIDS.has(tid) || tid.startsWith("prism-prompt-enhancer-") || EXCLUDED_IDS.has(getId(el)) || getAttr(el, "data-ag-prism-pe-owned") === "1" || getAttr(el, "role") === "dialog" || hasCls(el, "ag-prism-omni-pane") || hasCls(el, "ag-prism-sidebar-popover");
      };
      const hasExcludedAncestor = (el) => Boolean(walkAncestors(el, 24, (cur) => isExcludedNode(cur) ? true : void 0));
      const isEditableControl = (node) => {
        if (!isEl(node)) return false;
        const tag = getTag(node);
        if (tag === "TEXTAREA") return !node.disabled && getAttr(node, "disabled") === null;
        if (tag === "INPUT") return !node.disabled && getAttr(node, "disabled") === null && !NON_TEXT_INPUTS.has(String(node.type || getAttr(node, "type") || "text").trim().toLowerCase());
        if (node.isContentEditable === true) return true;
        const ce = getAttr(node, "contenteditable");
        if (ce !== null) {
          const low = String(ce).trim().toLowerCase();
          if (low === "" || low === "true" || low === "plaintext-only") return true;
        }
        return getAttr(node, "role") === "textbox" && getAttr(node, "aria-disabled") !== "true";
      };
      const isContainerNode = (node) => isEl(node) && (getAttr(node, "data-composer-card") !== null || CONTAINER_TIDS.has(getTid(node)) || getId(node) === "antigravity.agentSidePanelInputBox" || CONTAINER_CLASSES.some((cls) => hasCls(node, cls)));
      function findComposerContainer(el) {
        let found = null;
        for (let cur = normalizeEl(el), step = 0; cur && step < 24; step++) {
          if (isExcludedNode(cur)) return null;
          if (isContainerNode(cur)) found = cur;
          const tid = getTid(cur), tag = getTag(cur);
          if (tag === "BODY" || tag === "HTML" || PANE_BOUNDARY_TIDS.has(tid) || getAttr(cur, "data-tiling-pane") !== null) break;
          cur = parentOf(cur);
        }
        return found;
      }
      function isComposerInputElement(el) {
        const node = normalizeEl(el);
        if (!isEl(node) || hasExcludedAncestor(node) || !isEditableControl(node)) return false;
        return Boolean(findComposerContainer(node)) || hasCls(node, "ProseMirror") || getAttr(node, "data-lexical-editor") === "true";
      }
      function isComposerSendButton(target, container) {
        return Boolean(walkAncestors(target, 16, (cur) => {
          if (getAttr(cur, "data-composer-submit") !== null || SEND_TIDS.has(getTid(cur))) return true;
          if (getTag(cur) === "BUTTON") {
            const type = String(cur.type || getAttr(cur, "type") || "").toLowerCase(), aria = String(getAttr(cur, "aria-label") || "");
            if (type === "submit" || /\bsend\b/i.test(aria) && !/\b(?:cancel|stop)\b/i.test(aria)) return true;
          }
          if (cur === container) return false;
        }));
      }
      function isExplicitFocusShortcut(ev) {
        if (!ev || typeof ev !== "object" || !(ev.ctrlKey || ev.metaKey) || ev.altKey) return false;
        const key = typeof ev.key === "string" ? ev.key.toLowerCase() : "";
        return FOCUS_SHORTCUT_KEYS.has(key) || FOCUS_SHORTCUT_CODES.has(String(ev.code || ""));
      }
      const isPromptEnhancerControl = (target) => Boolean(walkAncestors(target, 10, (cur) => {
        const tid = getTid(cur);
        if (tid === "prism-prompt-enhancer-btn" || tid === "prism-prompt-enhancer-restore" || tid === "prism-prompt-enhancer-replace") return true;
      }));
      const isSlashMenuTarget = (target) => Boolean(walkAncestors(target, 12, (cur) => {
        const tid = getTid(cur), id = getId(cur), role = getAttr(cur, "role");
        if (tid === "slash-command-menu" || tid.includes("slash") || tid.includes("typeahead") || role === "option" && (id.startsWith("typeahead-item-") || getAttr(parentOf(cur), "role") === "listbox")) return true;
      }));
      const hasSlashMenuOpen = (doc, activeEl) => {
        if (doc?.querySelector?.('[data-composer-suggestions], [role="listbox"], [role="menu"]')) return true;
        if (activeEl && (getAttr(activeEl, "aria-activedescendant") || getAttr(activeEl, "aria-expanded") === "true")) return true;
        try {
          const menuNode = doc?.querySelector?.('[data-testid="slash-command-menu"],[id^="typeahead-item-"][role="option"]');
          return Boolean(menuNode && menuNode.hidden !== true);
        } catch {
          return false;
        }
      };
      function mountStrictInputFocus(opts = {}) {
        const doc = opts.doc || opts.document || opts.win?.document || opts.window?.document || (typeof document !== "undefined" ? document : null);
        const win = opts.win || opts.window || doc?.defaultView || (typeof window !== "undefined" ? window : G || null);
        if (!doc) return null;
        const prevGuard = ACTIVE_BY_DOC.get(doc);
        if (prevGuard && !prevGuard.isDestroyed()) prevGuard.destroy();
        const getNow = isFn(opts.now) ? opts.now : () => isFn(win?.Date?.now) ? win.Date.now() : Date.now();
        const authWindowMs = Number.isFinite(opts.authWindowMs) && opts.authWindowMs > 0 ? opts.authWindowMs : 1e3;
        const shortcutWindowMs = Number.isFinite(opts.shortcutWindowMs) && opts.shortcutWindowMs > 0 ? opts.shortcutWindowMs : 500;
        const postSendWindowMs = Number.isFinite(opts.postSendWindowMs) && opts.postSendWindowMs > 0 ? opts.postSendWindowMs : 1200;
        let enabled = false, destroyed = false, listenersAttached = false, activeListeners = 0;
        let authUntil = 0, authContainer = null, postSendBlockUntil = 0, gestureRevoked = false, inComposition = false, blockedCount = 0;
        let tabNavPending = false, tabNavUntil = 0, returnFocusEl = null, returnFocusUntil = 0;
        const initActive = normalizeEl(doc.activeElement);
        let authorizedInputEl = isComposerInputElement(initActive) ? initActive : null;
        const seenKeyEvents = /* @__PURE__ */ new WeakSet(), patchedProtos = [];
        const resetState = (clearBlocked) => {
          authUntil = 0;
          authContainer = null;
          postSendBlockUntil = 0;
          gestureRevoked = false;
          inComposition = false;
          tabNavPending = false;
          tabNavUntil = 0;
          returnFocusEl = null;
          returnFocusUntil = 0;
          authorizedInputEl = null;
          if (clearBlocked) blockedCount = 0;
        };
        const grantAuth = (container, windowMs, now) => {
          authUntil = now + windowMs;
          authContainer = container || null;
          postSendBlockUntil = 0;
          gestureRevoked = false;
          tabNavPending = false;
          tabNavUntil = 0;
        };
        const revokeAuth = (withPostSend, now) => {
          authUntil = 0;
          authContainer = null;
          authorizedInputEl = null;
          tabNavPending = false;
          tabNavUntil = 0;
          returnFocusEl = null;
          returnFocusUntil = 0;
          gestureRevoked = true;
          if (withPostSend) {
            postSendBlockUntil = now + postSendWindowMs;
            inComposition = false;
          }
        };
        const allowReturnFocusOnce = (el, windowMs = 120) => {
          if (!enabled || destroyed) return false;
          const target = normalizeEl(el);
          if (!target || target.isConnected === false || !isComposerInputElement(target)) return false;
          returnFocusEl = target;
          returnFocusUntil = getNow() + (Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 120);
          postSendBlockUntil = 0;
          gestureRevoked = false;
          return true;
        };
        const isAuthorizedForFocus = (el, now, fromFocusIn) => {
          const target = normalizeEl(el);
          if (!target) return false;
          if (returnFocusEl && target === returnFocusEl && target.isConnected !== false && now <= returnFocusUntil) {
            returnFocusEl = null;
            returnFocusUntil = 0;
            return true;
          }
          if (now < postSendBlockUntil) return false;
          if (now <= authUntil) return !authContainer || containsNode(authContainer, target);
          if (gestureRevoked) return false;
          if (fromFocusIn) return Boolean(authorizedInputEl && authorizedInputEl.isConnected !== false && target === authorizedInputEl);
          const ae = normalizeEl(doc.activeElement);
          if (!ae || !isComposerInputElement(ae)) {
            authorizedInputEl = null;
            return false;
          }
          if (ae === target || authorizedInputEl && authorizedInputEl.isConnected !== false && target === authorizedInputEl) return true;
          const activeContainer = findComposerContainer(ae);
          return Boolean(activeContainer && containsNode(activeContainer, target));
        };
        const classifyPointer = (rawTarget) => {
          const target = normalizeEl(rawTarget);
          if (!target) return { kind: "outside", container: null };
          if (isPromptEnhancerControl(target)) return { kind: "enhancer-control", container: null };
          if (isSlashMenuTarget(target)) return { kind: "slash-menu", container: null };
          const container = findComposerContainer(target);
          if (!container) {
            const inlineEditor = !hasExcludedAncestor(target) && walkAncestors(target, 12, (cur) => isEditableControl(cur) && (hasCls(cur, "ProseMirror") || getAttr(cur, "data-lexical-editor") === "true") ? cur : void 0);
            return inlineEditor ? { kind: "input", container: inlineEditor } : { kind: "outside", container: null };
          }
          if (isComposerSendButton(target, container)) return { kind: "send", container };
          const insideRole = walkAncestors(target, 16, (cur) => {
            if (isEditableControl(cur)) return "input";
            const tag = getTag(cur), role = String(getAttr(cur, "role") || "").toLowerCase();
            if (tag === "BUTTON" || tag === "A" || tag === "SELECT" || tag === "LABEL" || tag === "INPUT" && !isEditableControl(cur) || INTERACTIVE_ROLES.has(role) || hasCls(cur, "agy-composer-footer") || FOOTER_TIDS.has(getTid(cur))) return "aux";
            if (cur === container) return "input";
          });
          return { kind: insideRole || "input", container };
        };
        const onPointerDown = (ev) => {
          if (!enabled || destroyed || !ev) return;
          const now = getNow(), cls = classifyPointer((isFn(ev.composedPath) ? ev.composedPath()[0] : null) || ev.target);
          if (cls.kind === "input") return grantAuth(cls.container, authWindowMs, now);
          if (cls.kind === "slash-menu" || cls.kind === "enhancer-control") {
            const ae = normalizeEl(doc.activeElement), refEl = cls.kind === "enhancer-control" ? authorizedInputEl || ae : ae;
            if (!gestureRevoked && now >= postSendBlockUntil && isComposerInputElement(refEl)) grantAuth(findComposerContainer(refEl) || refEl, authWindowMs, now);
            return;
          }
          inComposition = false;
          revokeAuth(cls.kind === "send", now);
        };
        const onKeyDown = (ev) => {
          if (!enabled || destroyed || !ev) return;
          if (typeof ev === "object") {
            if (seenKeyEvents.has(ev)) return;
            seenKeyEvents.add(ev);
          }
          const now = getNow(), ae = normalizeEl(doc.activeElement), inComp = isComposerInputElement(ae);
          if (ev.key === "Tab" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
            tabNavPending = true;
            tabNavUntil = now + 200;
            return;
          }
          if (inComp || ev.isComposing || inComposition) {
            if (inComp && ev.key === "Enter" && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.isComposing && !inComposition && ev.keyCode !== 229 && !hasSlashMenuOpen(doc, ae)) revokeAuth(true, now);
            return;
          }
          if (isExplicitFocusShortcut(ev)) return grantAuth(null, shortcutWindowMs, now);
          if (!ev.ctrlKey && !ev.metaKey && !ev.altKey) revokeAuth(false, now);
        };
        const onCompositionStart = (ev) => {
          if (enabled && !destroyed && (isComposerInputElement(ev?.target) || isComposerInputElement(doc.activeElement))) inComposition = true;
        };
        const onCompositionEnd = () => {
          inComposition = false;
        };
        const onFocusIn = (ev) => {
          if (!enabled || destroyed) return;
          const target = normalizeEl(ev?.target), now = getNow();
          if (!isComposerInputElement(target)) {
            inComposition = false;
            revokeAuth(false, now);
            return;
          }
          if (tabNavPending && now <= tabNavUntil) {
            tabNavPending = false;
            tabNavUntil = 0;
            postSendBlockUntil = 0;
            gestureRevoked = false;
            authorizedInputEl = target;
            return;
          }
          tabNavPending = false;
          tabNavUntil = 0;
          if (isAuthorizedForFocus(target, now, true)) {
            authorizedInputEl = target;
            gestureRevoked = false;
            return;
          }
          blockedCount += 1;
          try {
            if (isFn(target?.blur)) target.blur();
          } catch {
          }
          if (normalizeEl(doc.activeElement) === target && doc.body && isFn(doc.body.focus)) try {
            doc.body.focus();
          } catch {
          }
        };
        const onFocusOut = (ev) => {
          if (enabled && !destroyed) {
            const target = normalizeEl(ev?.target), nextTarget = normalizeEl(ev?.relatedTarget);
            if (target === authorizedInputEl && getNow() > authUntil && !isComposerInputElement(nextTarget) && !isSlashMenuTarget(nextTarget) && !isPromptEnhancerControl(nextTarget)) authorizedInputEl = null;
          }
        };
        const onNativeDrop = (ev) => {
          if (ev.isTrusted && ev.dataTransfer?.types?.includes("Files")) grantAuth(null, authWindowMs, getNow());
        };
        const DOC_LS = [["drop", onNativeDrop, CAP_PASSIVE], ["pointerdown", onPointerDown, CAP_PASSIVE], ["touchstart", onPointerDown, CAP_PASSIVE], ["focusin", onFocusIn, CAP_PASSIVE], ["focusout", onFocusOut, CAP_PASSIVE], ["compositionstart", onCompositionStart, CAP_PASSIVE], ["compositionend", onCompositionEnd, CAP_PASSIVE], ["compositioncancel", onCompositionEnd, CAP_PASSIVE], ["keydown", onKeyDown, CAP_PASSIVE]];
        const WIN_LS = [["mousedown", onPointerDown, CAP_PASSIVE], ["keydown", onKeyDown, CAP_PASSIVE]];
        const patchFocusProtos = () => {
          if (patchedProtos.length) return;
          const seen = /* @__PURE__ */ new Set();
          for (const proto of [win?.HTMLElement?.prototype, win?.HTMLTextAreaElement?.prototype, win?.HTMLInputElement?.prototype]) {
            if (!proto || seen.has(proto) || !isFn(proto.focus)) continue;
            seen.add(proto);
            PROTO_PATCHES.get(proto)?.restore?.();
            const hadOwn = Object.prototype.hasOwnProperty.call(proto, "focus");
            if (!hadOwn && proto !== win?.HTMLElement?.prototype) continue;
            const origDesc = hadOwn ? Object.getOwnPropertyDescriptor(proto, "focus") : null, origFocus = proto.focus;
            const wrappedFocus = function strictInputFocusGuard() {
              if (enabled && !destroyed && isComposerInputElement(this)) {
                if (!isAuthorizedForFocus(this, getNow(), false)) {
                  blockedCount += 1;
                  return void 0;
                }
                authorizedInputEl = normalizeEl(this);
              }
              return origFocus.apply(this, arguments);
            };
            const restore = () => {
              const cur = PROTO_PATCHES.get(proto);
              if (!cur || cur.wrappedFocus !== wrappedFocus) return;
              const curDesc = Object.prototype.hasOwnProperty.call(proto, "focus") ? Object.getOwnPropertyDescriptor(proto, "focus") : null;
              if (curDesc && curDesc.value === wrappedFocus) {
                if (hadOwn && origDesc) {
                  try {
                    Object.defineProperty(proto, "focus", origDesc);
                  } catch {
                    proto.focus = origFocus;
                  }
                } else {
                  try {
                    delete proto.focus;
                  } catch {
                    proto.focus = origFocus;
                  }
                }
              }
              PROTO_PATCHES.delete(proto);
            };
            PROTO_PATCHES.set(proto, { origFocus, wrappedFocus, restore });
            proto.focus = wrappedFocus;
            patchedProtos.push(restore);
          }
        };
        const unpatchFocusProtos = () => {
          while (patchedProtos.length) try {
            patchedProtos.pop()();
          } catch {
          }
        };
        const toggleListeners = (on) => {
          if (on === listenersAttached) return;
          const method = on ? "addEventListener" : "removeEventListener";
          if (isFn(doc[method])) for (const [ev, fn, opt] of DOC_LS) try {
            doc[method](ev, fn, opt);
            activeListeners += on ? 1 : -1;
          } catch {
          }
          if (win && win !== doc && isFn(win[method])) for (const [ev, fn, opt] of WIN_LS) try {
            win[method](ev, fn, opt);
            activeListeners += on ? 1 : -1;
          } catch {
          }
          activeListeners = Math.max(0, activeListeners);
          listenersAttached = on;
        };
        const setEnabled = (next) => {
          if (destroyed) return false;
          const nextOn = next !== false && next !== "off";
          if (nextOn === enabled) return enabled;
          enabled = nextOn;
          if (enabled) {
            resetState(false);
            const curAe = normalizeEl(doc.activeElement);
            if (isComposerInputElement(curAe)) authorizedInputEl = curAe;
            patchFocusProtos();
            toggleListeners(true);
          } else {
            toggleListeners(false);
            unpatchFocusProtos();
            resetState(true);
          }
          return enabled;
        };
        const guard2 = { isEnabled: () => enabled, isDestroyed: () => destroyed, setEnabled, allowReturnFocus: allowReturnFocusOnce, destroy: () => {
          if (!destroyed) {
            setEnabled(false);
            destroyed = true;
            if (ACTIVE_BY_DOC.get(doc) === guard2) ACTIVE_BY_DOC.delete(doc);
          }
        }, getStats: () => ({ enabled, destroyed, blockedCount, activeListeners, patchedPrototypes: patchedProtos.length, authActive: Boolean(enabled && (authUntil > getNow() || authorizedInputEl && !gestureRevoked)), postSendBlocking: Boolean(enabled && postSendBlockUntil > getNow()) }) };
        ACTIVE_BY_DOC.set(doc, guard2);
        if (opts.enabled !== false && opts.enabled !== "off") setEnabled(true);
        return guard2;
      }
      function allowReturnFocus(docOverride, el, windowMs) {
        const doc = docOverride || el?.ownerDocument || (typeof document !== "undefined" ? document : null);
        const guard2 = doc ? ACTIVE_BY_DOC.get(doc) : null;
        return Boolean(guard2 && isFn(guard2.allowReturnFocus) && guard2.allowReturnFocus(el, windowMs));
      }
      function dispose(docOverride, winOverride) {
        const doc = docOverride || winOverride?.document || (typeof document !== "undefined" ? document : null);
        const guard2 = doc ? ACTIVE_BY_DOC.get(doc) : null;
        if (guard2) guard2.destroy();
      }
      return { COMPOSER_CONTAINER_SELECTOR, COMPOSER_INPUT_TARGETS_SELECTOR, COMPOSER_SEND_BUTTONS_SELECTOR, findComposerContainer, isComposerInputElement, isComposerSendButton, isExplicitFocusShortcut, allowReturnFocus, mountStrictInputFocus, dispose };
    });
  }
});

// src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs
var require_host_perf_accelerator = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/host-perf-accelerator.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      const api = factory();
      if (root) root.__agPrismHostPerfFactory = api;
      if (typeof window !== "undefined" && window && window !== root) window.__agPrismHostPerfFactory = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      const STYLE_ID = "ag-prism-host-perf-css";
      const ATTR_HOST_PERF = "data-ag-cs-host-perf";
      const ATTR_OFFSCREEN = "data-ag-hp-offscreen";
      const ATTR_HIST = "data-ag-hp-hist";
      const ATTR_STREAMING = "data-ag-hp-streaming";
      const ATTR_STREAM_ACTIVE = "data-ag-cs-stream-active";
      const NATIVE = { "conversation-view": "[data-conversation-content]", "autoscroll-viewport": "[data-chat-flow]", "conversation-row-sidebar": '[data-row-key^="session:"]' };
      const dt = (id) => NATIVE[id] || `[data-testid="${id}"]`;
      const ANIM_CLASSES = [
        "shimmer-text-mask",
        "shimmer-text-track",
        "shimmer-text-content",
        "skeleton-shimmer",
        "animate-spin",
        "animate-pulse",
        "animate-bounce"
      ];
      const ANIM_SELECTOR = `${ANIM_CLASSES.map((cls) => "." + cls).join(",")},[data-agent-state-dot],[data-prism-session-ring],[data-icon-spin]`;
      const EXEMPT_ATTR_ONE = [
        "data-ag-cs-row-running",
        "data-ag-sub-running",
        "data-ag-overview-running",
        "data-ag-sp-running",
        "data-ag-cs-streaming-turn",
        "data-ag-hp-active-turn"
      ];
      const EXEMPT_RUN_TIDS = /* @__PURE__ */ new Set(["status-task-running", "status-loading-spinner", "input-cancel-button"]);
      const COMPOSER_TIDS = /* @__PURE__ */ new Set(["composer-input", "chat-input-box", "agent-input-box"]);
      const RUNNING_INDICATOR_SELECTORS = [
        ...EXEMPT_ATTR_ONE.slice(0, 4).map((attr) => `[${attr}="1"]`),
        ...[...EXEMPT_RUN_TIDS].map(dt)
      ];
      const RUNNING_INDICATOR_SEL = RUNNING_INDICATOR_SELECTORS.join(",");
      const NOT_RUNNING_OR_ACTIVE = [...RUNNING_INDICATOR_SELECTORS, '[data-ag-hp-active-turn="1"]', '[data-ag-cs-streaming-turn="1"]'].map((sel) => `:not(${sel})`).join("");
      const TURN_TID_SET = /* @__PURE__ */ new Set([
        "assistant-message",
        "user-message",
        "conversation-turn",
        "planner-response",
        "planner-response-text",
        "agent-response",
        "user-input-step",
        "ask-question-entry-readonly",
        "system-message-row"
      ]);
      const TURN_HINT_SEL = '[data-chat-flow-kind="user"],[data-chat-flow-kind="assistant"],' + [...TURN_TID_SET].map(dt).join(",");
      const COMPOSER_SEL = `[data-composer-card],${[...COMPOSER_TIDS].map(dt).join(",")},.surface-composer-card`;
      const BUS_ATTR_FILTER = [
        ...EXEMPT_ATTR_ONE,
        "data-ag-cs-glide-running",
        "contenteditable",
        "role",
        "data-testid"
      ];
      const STREAM_RESYNC_ATTRS = /* @__PURE__ */ new Set([...EXEMPT_ATTR_ONE, "data-testid"]);
      const HOST_PERF_CSS = [
        'html[data-ag-cs-host-perf="1"] :is([data-row-key^="session:"],[data-testid="conversation-row-history"]){contain:layout style}',
        'html[data-ag-cs-host-perf="1"] [data-ag-hp-offscreen="1"]{animation-play-state:paused!important}',
        'html[data-ag-cs-host-perf="1"][data-ag-hp-streaming="1"] [data-conversation-content] [data-ag-hp-hist="1"]{pointer-events:auto}',
        `html[data-ag-cs-host-perf="1"][data-ag-hp-streaming="1"] [data-conversation-content] [data-ag-hp-hist="1"]${NOT_RUNNING_OR_ACTIVE} :is(${ANIM_SELECTOR})${NOT_RUNNING_OR_ACTIVE}{animation-play-state:paused!important}`
      ].join("\n");
      const isFn = (v) => typeof v === "function";
      const isEnabledCfg = (cfg) => !cfg || cfg.hostPerf !== "off" && cfg.hostPerf !== false;
      const ga = (n, k) => n && isFn(n.getAttribute) ? n.getAttribute(k) : null;
      const sa = (n, k, v) => {
        if (n && isFn(n.setAttribute)) try {
          n.setAttribute(k, v);
        } catch {
        }
      };
      const ra = (n, k) => {
        if (n && isFn(n.removeAttribute)) try {
          n.removeAttribute(k);
        } catch {
        }
      };
      const qsa = (n, s) => {
        try {
          const l = n && isFn(n.querySelectorAll) ? n.querySelectorAll(s) : null;
          return l ? Array.from(l) : [];
        } catch {
          return [];
        }
      };
      const qs = (n, s) => {
        try {
          return n && isFn(n.querySelector) ? n.querySelector(s) : null;
        } catch {
          return null;
        }
      };
      const getClassStr = (el) => !el ? "" : typeof el.className === "string" ? el.className : String(ga(el, "class") || "");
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
        if (!el || el.nodeType && el.nodeType !== 1) return false;
        if (ga(el, "data-prism-session-ring") !== null || ga(el, "data-icon-spin") !== null || ga(el, "data-agent-state-dot") !== null) return true;
        for (let i = 0; i < ANIM_CLASSES.length; i++) if (hasClassToken(el, ANIM_CLASSES[i])) return true;
        return false;
      };
      const isComposerElement = (el) => {
        if (!el) return false;
        const tid = ga(el, "data-testid") || "";
        if (ga(el, "data-composer-card") !== null || COMPOSER_TIDS.has(tid) || hasClassToken(el, "surface-composer-card")) return true;
        if (TURN_TID_SET.has(tid) || tid === "autoscroll-viewport" || tid === "conversation-view") return false;
        return Boolean(qs(el, COMPOSER_SEL)) && !qs(el, TURN_HINT_SEL);
      };
      const hasAnyAttrOne = (el) => {
        for (let i = 0; i < EXEMPT_ATTR_ONE.length; i++) if (ga(el, EXEMPT_ATTR_ONE[i]) === "1") return true;
        return false;
      };
      const isScrollWrapperCandidate = (el) => {
        if (!el || isComposerElement(el)) return false;
        const tid = ga(el, "data-testid") || "";
        if (TURN_TID_SET.has(tid) || ga(el, "data-turn-idx") !== null) return false;
        if (tid === "autoscroll-viewport" || ga(el, "data-ag-autoscroll") === "true" || ga(el, "data-radix-scroll-area-viewport") !== null) return true;
        if (qsa(el, TURN_HINT_SEL).length >= 2) return true;
        const kids = elChildren(el).filter((c) => !isComposerElement(c));
        return kids.length >= 2 && kids.filter((c) => ga(c, "data-testid") || ga(c, "data-turn-idx") !== null || qs(c, TURN_HINT_SEL)).length >= 2;
      };
      function resolveTurnContainerAndTurns(doc) {
        const convView = qs(doc, dt("conversation-view"));
        if (!convView) return { convView: null, container: null, turns: [], activeSet: /* @__PURE__ */ new Set() };
        let container = qs(convView, dt("autoscroll-viewport"));
        if (!container || isComposerElement(container)) container = convView;
        for (let depth = 0; depth < 4; depth++) {
          const nonComp = elChildren(container).filter((c) => !isComposerElement(c));
          if (nonComp.length === 1 && isScrollWrapperCandidate(nonComp[0])) {
            container = nonComp[0];
            continue;
          }
          if (nonComp.length > 1) {
            const turnHolders = nonComp.filter((c) => !TURN_TID_SET.has(ga(c, "data-testid") || "") && qsa(c, TURN_HINT_SEL).length >= 2);
            const directTurns = nonComp.filter((c) => TURN_TID_SET.has(ga(c, "data-testid") || "") || qs(c, TURN_HINT_SEL));
            if (turnHolders.length === 1 && directTurns.length === 1) {
              container = turnHolders[0];
              continue;
            }
          }
          break;
        }
        const rawKids = elChildren(container);
        const hasSemantic = rawKids.some((c) => TURN_TID_SET.has(ga(c, "data-testid") || "") || Boolean(qs(c, TURN_HINT_SEL)));
        const turns = rawKids.filter((ch) => {
          if (isComposerElement(ch)) return false;
          const tid = ga(ch, "data-testid") || "";
          if (tid === "load-older-messages-button") return false;
          return !(hasSemantic && !tid && ga(ch, "data-turn-idx") === null && elChildren(ch).length === 0 && !String(ch.textContent || "").trim());
        });
        const keepFrom = Math.max(0, turns.length - 2), activeSet = /* @__PURE__ */ new Set();
        for (let i = 0; i < turns.length; i++) {
          if (i >= keepFrom || ga(turns[i], "data-ag-cs-streaming-turn") === "1" || ga(turns[i], "data-ag-hp-active-turn") === "1") activeSet.add(turns[i]);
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
        if (hasAnyAttrOne(turn) || EXEMPT_RUN_TIDS.has(ga(turn, "data-testid") || "")) return true;
        return Boolean(qs(turn, `${RUNNING_INDICATOR_SEL},[data-ag-hp-active-turn="1"],[data-ag-cs-streaming-turn="1"]`));
      }
      function isElementExempt(el, doc, cachedTurnCtx = null) {
        if (!el) return true;
        const streamActive = ga(doc?.documentElement, ATTR_STREAM_ACTIVE) === "1";
        const turnCtx = streamActive ? cachedTurnCtx || resolveTurnContainerAndTurns(doc) : null;
        for (let cur = el, steps = 0; cur && steps < 64; steps++, cur = cur.parentElement || null) {
          if (ga(cur, "data-prism-session-running") !== null || ga(cur, "data-composer-card") !== null || hasAnyAttrOne(cur)) return true;
          if (ga(cur, "data-ag-cs-glide-running") === "1" && hasClassToken(cur, "ag-cs-sidebar-glide-pill")) return true;
          const tid = ga(cur, "data-testid") || "";
          if (EXEMPT_RUN_TIDS.has(tid) || COMPOSER_TIDS.has(tid) || hasClassToken(cur, "surface-composer-card")) return true;
          const tag = String(cur.tagName || "").toUpperCase();
          if (tag === "TEXTAREA" || tag === "INPUT" || ga(cur, "contenteditable") === "true" || ga(cur, "role") === "textbox") return true;
          if (streamActive && turnCtx && cur.parentElement === turnCtx.container && isChildOfActiveTurns(cur, turnCtx)) return true;
        }
        return false;
      }
      function mountHostPerfAccelerator(opts) {
        const o = opts && typeof opts === "object" ? opts : {};
        const doc = o.doc || (typeof document !== "undefined" ? document : null);
        const win = o.root || (typeof window !== "undefined" ? window : globalThis);
        const state = {
          status: "active",
          motionLevel: String(o.config?.motionLevel || "ultra"),
          performanceMode: String(o.config?.performanceMode || "balanced"),
          observedCount: 0,
          offscreenCount: 0,
          histTurnsCount: 0,
          streamingActive: false
        };
        let io = null, rootMo = null, viewMo = null, observedView = null, domBusUnsub = null;
        let hasInitialScan = false, lastTurnContainer = null;
        let observedSet = /* @__PURE__ */ new WeakSet(), lastIntersectingMap = /* @__PURE__ */ new WeakMap();
        const trackedNodes = /* @__PURE__ */ new Set(), offscreenNodes = /* @__PURE__ */ new Set(), histNodes = /* @__PURE__ */ new Set();
        function ensureStyleTag() {
          if (!doc || !isFn(doc.getElementById)) return null;
          let el = doc.getElementById(STYLE_ID);
          if (!el && isFn(doc.createElement)) {
            el = doc.createElement("style");
            el.id = STYLE_ID;
            sa(el, "data-ag-prism-owned", "1");
            el.textContent = HOST_PERF_CSS;
            (doc.head || doc.documentElement)?.appendChild?.(el);
          } else if (el && el.textContent !== HOST_PERF_CSS) {
            el.textContent = HOST_PERF_CSS;
          }
          return el;
        }
        function untrackNode(node, obs) {
          if (!node) return;
          try {
            obs?.unobserve?.(node);
          } catch {
          }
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
            else {
              exempt = isElementExempt(el, doc, turnCtx);
              if (exemptMemo) exemptMemo.set(el, exempt);
            }
          }
          if (isOffscreen && !exempt) {
            if (ga(el, ATTR_OFFSCREEN) !== "1") sa(el, ATTR_OFFSCREEN, "1");
            offscreenNodes.add(el);
          } else {
            if (ga(el, ATTR_OFFSCREEN) !== null) ra(el, ATTR_OFFSCREEN);
            offscreenNodes.delete(el);
          }
          state.offscreenCount = offscreenNodes.size;
        }
        function reconcileAllTracked(turnCtx) {
          const exemptMemo = /* @__PURE__ */ new WeakMap();
          for (const node of trackedNodes) reconcileOffscreenNode(node, turnCtx, exemptMemo);
        }
        function onIntersect(entries) {
          if (state.status !== "active" || !Array.isArray(entries)) return;
          const turnCtx = resolveTurnContainerAndTurns(doc);
          const exemptMemo = /* @__PURE__ */ new WeakMap();
          for (let i = 0; i < entries.length; i++) {
            const entry = entries[i], target = entry && entry.target;
            if (!target || !trackedNodes.has(target)) continue;
            lastIntersectingMap.set(target, Boolean(entry.isIntersecting));
            reconcileOffscreenNode(target, turnCtx, exemptMemo);
          }
        }
        function ensureIo() {
          if (io || state.status !== "active") return io;
          const IO = win && win.IntersectionObserver || (typeof IntersectionObserver !== "undefined" ? IntersectionObserver : null);
          if (!isFn(IO)) return null;
          try {
            const currentIo = new IO((entries) => {
              if (io !== currentIo || state.status !== "active") return;
              onIntersect(entries);
            }, { rootMargin: "120px 0px", threshold: 0 });
            io = currentIo;
            observedSet = /* @__PURE__ */ new WeakSet();
          } catch {
            io = null;
          }
          return io;
        }
        function detachViewObserver() {
          if (viewMo) {
            try {
              viewMo.disconnect?.();
            } catch {
            }
            viewMo = null;
          }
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
          if (state.status !== "active" || !doc) return null;
          const rootEl = doc.documentElement;
          if (ga(rootEl, ATTR_STREAM_ACTIVE) !== "1") {
            clearHistMarks();
            return null;
          }
          state.streamingActive = true;
          if (rootEl && ga(rootEl, ATTR_STREAMING) !== "1") sa(rootEl, ATTR_STREAMING, "1");
          const turnCtx = turnCtxArg || resolveTurnContainerAndTurns(doc);
          const targetContainer = turnCtx.container || turnCtx.convView || null;
          attachViewObserver(targetContainer);
          if (!targetContainer) {
            for (const node of histNodes) ra(node, ATTR_HIST);
            histNodes.clear();
            state.histTurnsCount = 0;
            return turnCtx;
          }
          const turns = turnCtx.turns, keepFrom = Math.max(0, turns.length - 2), nextHist = /* @__PURE__ */ new Set();
          for (let i = 0; i < keepFrom; i++) {
            if (turns[i] && !hasExemptRunningIndicator(turns[i])) nextHist.add(turns[i]);
          }
          for (const prev of histNodes) if (!nextHist.has(prev)) ra(prev, ATTR_HIST);
          for (const node of nextHist) if (ga(node, ATTR_HIST) !== "1") sa(node, ATTR_HIST, "1");
          for (let i = keepFrom; i < turns.length; i++) if (ga(turns[i], ATTR_HIST) !== null) ra(turns[i], ATTR_HIST);
          histNodes.clear();
          for (const node of nextHist) histNodes.add(node);
          state.histTurnsCount = histNodes.size;
          return turnCtx;
        }
        function scanAnimations(turnCtxArg = null) {
          if (state.status !== "active" || !doc) return;
          const obs = ensureIo();
          const turnCtx = turnCtxArg || resolveTurnContainerAndTurns(doc);
          lastTurnContainer = turnCtx.container || turnCtx.convView || null;
          hasInitialScan = true;
          const matched = qsa(doc, ANIM_SELECTOR), liveSet = new Set(matched), exemptMemo = /* @__PURE__ */ new WeakMap();
          for (const prev of [...trackedNodes]) if (!liveSet.has(prev) || prev.isConnected === false) untrackNode(prev, obs);
          for (let i = 0; i < matched.length; i++) {
            const el = matched[i];
            if (!el) continue;
            trackedNodes.add(el);
            reconcileOffscreenNode(el, turnCtx, exemptMemo);
            if (obs && !observedSet.has(el)) {
              try {
                obs.observe(el);
                observedSet.add(el);
              } catch {
              }
            }
          }
          state.observedCount = trackedNodes.size;
          state.offscreenCount = offscreenNodes.size;
        }
        function scanNow() {
          if (state.status !== "active") return getStatus();
          ensureStyleTag();
          if (doc?.documentElement && ga(doc.documentElement, ATTR_HOST_PERF) !== "1") sa(doc.documentElement, ATTR_HOST_PERF, "1");
          const turnCtx = resolveTurnContainerAndTurns(doc);
          syncStreamingState(turnCtx);
          scanAnimations(turnCtx);
          return getStatus();
        }
        function attachViewObserver(targetContainer) {
          if (!targetContainer || state.status !== "active") {
            detachViewObserver();
            return;
          }
          if (observedView === targetContainer && viewMo) return;
          detachViewObserver();
          const MO = win && win.MutationObserver || (typeof MutationObserver !== "undefined" ? MutationObserver : null);
          if (!isFn(MO)) return;
          try {
            viewMo = new MO(() => {
              if (state.status !== "active") return;
              const turnCtx = resolveTurnContainerAndTurns(doc);
              syncStreamingState(turnCtx);
              reconcileAllTracked(turnCtx);
            });
            viewMo.observe(targetContainer, { childList: true });
            observedView = targetContainer;
          } catch {
            viewMo = null;
            observedView = null;
          }
        }
        function collectAnimInSubtree(node, outSet) {
          if (!node || node.nodeType && node.nodeType !== 1) return;
          if (matchesAnimSelector(node)) outSet.add(node);
          const desc = qsa(node, ANIM_SELECTOR);
          for (let i = 0; i < desc.length; i++) if (desc[i]) outSet.add(desc[i]);
        }
        function handleDomBusRecords(recs) {
          if (state.status !== "active" || !doc) return;
          if (!hasInitialScan) {
            scanNow();
            return;
          }
          const list = Array.isArray(recs) ? recs : [];
          const turnCtx = resolveTurnContainerAndTurns(doc);
          const nextContainer = turnCtx.container || turnCtx.convView || null;
          const containerChanged = nextContainer !== lastTurnContainer;
          if (state.streamingActive || ga(doc.documentElement, ATTR_STREAM_ACTIVE) === "1") syncStreamingState(turnCtx);
          if (containerChanged) {
            lastTurnContainer = nextContainer;
            scanAnimations(turnCtx);
            return;
          }
          const obs = ensureIo(), toAdd = /* @__PURE__ */ new Set(), toRemove = /* @__PURE__ */ new Set(), toReconcile = /* @__PURE__ */ new Set();
          let needsStreamResync = false;
          for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (!m) continue;
            if (m.type === "childList") {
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
            } else if (m.type === "attributes" && m.target) {
              const tgt = m.target;
              if (trackedNodes.has(tgt)) toReconcile.add(tgt);
              const desc = qsa(tgt, ANIM_SELECTOR);
              for (let j = 0; j < desc.length; j++) {
                if (trackedNodes.has(desc[j])) toReconcile.add(desc[j]);
                else if (desc[j] && desc[j].isConnected !== false) toAdd.add(desc[j]);
              }
              if (state.streamingActive && STREAM_RESYNC_ATTRS.has(m.attributeName)) needsStreamResync = true;
            }
          }
          if (needsStreamResync) syncStreamingState(turnCtx);
          for (const prev of [...trackedNodes]) if ((prev.isConnected === false || toRemove.has(prev)) && !toAdd.has(prev)) untrackNode(prev, obs);
          const exemptMemo = /* @__PURE__ */ new WeakMap();
          for (const el of toAdd) {
            if (el.isConnected === false) continue;
            trackedNodes.add(el);
            if (obs && !observedSet.has(el)) {
              try {
                obs.observe(el);
                observedSet.add(el);
              } catch {
              }
            }
            toReconcile.add(el);
          }
          if (needsStreamResync) for (const node of trackedNodes) toReconcile.add(node);
          for (const el of toReconcile) if (trackedNodes.has(el)) reconcileOffscreenNode(el, turnCtx, exemptMemo);
          state.observedCount = trackedNodes.size;
          state.offscreenCount = offscreenNodes.size;
        }
        function attachObservers() {
          if (state.status !== "active" || !doc?.documentElement) return;
          const MO = win && win.MutationObserver || (typeof MutationObserver !== "undefined" ? MutationObserver : null);
          if (!rootMo && isFn(MO)) {
            try {
              rootMo = new MO(() => {
                if (state.status !== "active") return;
                const turnCtx = resolveTurnContainerAndTurns(doc);
                syncStreamingState(turnCtx);
                const nextContainer = turnCtx.container || turnCtx.convView || null;
                if (nextContainer !== lastTurnContainer || !hasInitialScan) {
                  scanAnimations(turnCtx);
                  return;
                }
                reconcileAllTracked(turnCtx);
              });
              rootMo.observe(doc.documentElement, { attributes: true, attributeFilter: [ATTR_STREAM_ACTIVE] });
            } catch {
              rootMo = null;
            }
          }
          const bus = win && win.__agPrismDomBus;
          if (!domBusUnsub && bus && isFn(bus.subscribe)) {
            try {
              domBusUnsub = bus.subscribe("host-perf-accelerator", handleDomBusRecords, {
                doc,
                win,
                priority: "low",
                throttleMs: 60,
                observeOptions: { childList: true, subtree: true, attributes: true, attributeFilter: BUS_ATTR_FILTER }
              });
            } catch {
              domBusUnsub = null;
            }
          }
        }
        function detachObservers() {
          if (io) {
            try {
              io.disconnect?.();
            } catch {
            }
            io = null;
          }
          observedSet = /* @__PURE__ */ new WeakSet();
          if (rootMo) {
            try {
              rootMo.disconnect?.();
            } catch {
            }
            rootMo = null;
          }
          detachViewObserver();
          if (domBusUnsub) {
            try {
              domBusUnsub();
            } catch {
            }
            domBusUnsub = null;
          }
        }
        function destroy() {
          if (state.status === "destroyed") return getStatus();
          state.status = "destroyed";
          detachObservers();
          for (const node of offscreenNodes) ra(node, ATTR_OFFSCREEN);
          for (const node of trackedNodes) ra(node, ATTR_OFFSCREEN);
          offscreenNodes.clear();
          trackedNodes.clear();
          lastIntersectingMap = /* @__PURE__ */ new WeakMap();
          hasInitialScan = false;
          lastTurnContainer = null;
          clearHistMarks();
          for (const node of qsa(doc, `[${ATTR_OFFSCREEN}]`)) ra(node, ATTR_OFFSCREEN);
          try {
            doc?.getElementById?.(STYLE_ID)?.remove?.();
          } catch {
          }
          if (doc?.documentElement) {
            ra(doc.documentElement, ATTR_STREAMING);
            ra(doc.documentElement, ATTR_HOST_PERF);
          }
          state.observedCount = 0;
          state.offscreenCount = 0;
          state.histTurnsCount = 0;
          state.streamingActive = false;
          return getStatus();
        }
        function sync(nextCfg) {
          const cfg = nextCfg && typeof nextCfg === "object" ? nextCfg : {};
          if (!isEnabledCfg(cfg)) return destroy();
          state.status = "active";
          state.motionLevel = String(cfg.motionLevel || state.motionLevel || "ultra");
          state.performanceMode = String(cfg.performanceMode || state.performanceMode || "balanced");
          attachObservers();
          return scanNow();
        }
        function getStatus() {
          return {
            status: state.status,
            motionLevel: state.motionLevel,
            performanceMode: state.performanceMode,
            observedCount: state.observedCount,
            offscreenCount: state.offscreenCount,
            histTurnsCount: state.histTurnsCount,
            streamingActive: state.streamingActive
          };
        }
        function getDebugState() {
          return {
            destroyed: state.status === "destroyed",
            hasIo: Boolean(io),
            hasRootMo: Boolean(rootMo),
            hasViewMo: Boolean(viewMo),
            observedView,
            hasDomBus: Boolean(domBusUnsub),
            ...getStatus()
          };
        }
        if (!isEnabledCfg(o.config)) destroy();
        else sync(o.config || {});
        return { sync, destroy, scanNow, getStatus, getDebugState, _onIntersect: onIntersect };
      }
      return { STYLE_ID, ANIM_SELECTOR, HOST_PERF_CSS, resolveTurnContainerAndTurns, isElementExempt, mountHostPerfAccelerator };
    });
  }
});

// src/theme/client/runtime/adaptation-upstream/context-guard-shield.cjs
var require_context_guard_shield = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/context-guard-shield.cjs"(exports, module2) {
    "use strict";
    (function(root) {
      "use strict";
      const G = root || (typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null);
      if (!G) return;
      const THRESHOLDS = Object.freeze(["off", "75", "80", "85", "90"]);
      const SCROLL_NAV_KEYS = /* @__PURE__ */ new Set(["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "]);
      const FALLBACK_COPY = Object.freeze({
        title: "Auto-Compact Threshold",
        titleTip: "Trigger /compact automatically when context usage reaches threshold",
        clearBtn: "New & Brief",
        clearTip: "Start a fresh conversation carrying a redacted brief (alias: /clear)",
        off: "Off",
        briefHead: "[Session Brief (Redacted)]",
        briefGoal: "Goal",
        briefLatest: "Latest progress",
        briefNext: "Focus next",
        briefTail: "Continue cleanly from this state.",
        countdownPrefix: "Context reached",
        countdownSuffix: "s until /compact",
        cancelBtn: "Cancel",
        snoozeBtn: "Snooze 2m",
        compactNowBtn: "Compact now"
      });
      const CARD_CSS = '.ag-pcg-sec{grid-column:2;margin-top:8px;padding-top:8px;border-top:1px solid var(--d,rgba(148,163,184,.18));display:flex;flex-direction:column;gap:6px;font-family:var(--ui,system-ui,sans-serif);}\n.ag-pcg-hd{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;line-height:1.2;color:var(--mu,#94a3b8);}\n.ag-pcg-lbl{font-weight:600;color:var(--f,#eef1f7);}\n.ag-pcg-clr{border:1px solid var(--d,rgba(148,163,184,.24));background:var(--ct,rgba(148,163,184,.1));color:var(--f,#eef1f7);border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:500;cursor:pointer;}\n.ag-pcg-clr:hover,.ag-pcg-btn:hover{border-color:var(--ac,#3186ff);color:var(--f,#eef1f7);}\n.ag-pcg-seg{display:flex;align-items:center;gap:4px;flex-wrap:wrap;}\n.ag-pcg-btn{flex:1 1 auto;min-width:34px;border:1px solid var(--d,rgba(148,163,184,.22));background:var(--ct,rgba(148,163,184,.08));color:var(--mu,#94a3b8);border-radius:6px;padding:3px 6px;font-size:10.5px;font-weight:500;cursor:pointer;text-align:center;}\n.ag-pcg-btn[aria-pressed="true"]{background:var(--sl,rgba(49,134,255,.18));color:var(--f,#eef1f7);border-color:var(--ac,#3186ff);font-weight:600;}';
      const BANNER_CSS = '.ag-pcg-cd{position:fixed;right:18px;bottom:84px;z-index:2147482000;display:flex;align-items:center;gap:8px;flex-wrap:wrap;max-width:min(460px,calc(100vw - 24px));padding:8px 11px;border-radius:10px;border:1px solid var(--ag-cs-border-2,rgba(148,163,184,.34));background:var(--ag-cs-menu-bg,var(--background,rgba(18,20,28,.94)));color:var(--foreground,#eef1f7);box-shadow:0 10px 28px -8px rgba(0,0,0,.48);font-family:var(--ag-cs-ui-stack,system-ui,sans-serif);font-size:12px;line-height:1.3;pointer-events:auto;}\n.ag-pcg-cd-msg{font-weight:500;white-space:nowrap;}\n.ag-pcg-cd-acts{display:inline-flex;align-items:center;gap:5px;}\n.ag-pcg-cd-btn{border:1px solid var(--ag-cs-border-1,rgba(148,163,184,.28));background:var(--ag-cs-pill-bg,rgba(148,163,184,.12));color:inherit;border-radius:6px;padding:3px 8px;font:inherit;font-size:11px;font-weight:500;cursor:pointer;}\n.ag-pcg-cd-btn:hover{border-color:var(--ag-cs-accent,#3186ff);}\n.ag-pcg-cd-btn[data-primary="1"]{background:var(--primary,#3186ff);color:var(--primary-foreground,#fff);border-color:transparent;}';
      const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
      const safe = (fn) => {
        try {
          return fn();
        } catch {
        }
      };
      const ga = (el, k) => el?.getAttribute?.(k);
      const sa = (el, k, v) => el?.setAttribute?.(k, v);
      const q = (el, s) => el?.querySelector?.(s) || null;
      const qa = (el, s) => Array.from(el?.querySelectorAll?.(s) || []);
      const i18nApi = () => G.__agPrismContextGuardI18n || typeof window !== "undefined" && window.__agPrismContextGuardI18n || null;
      function resolveLocaleIdx(rawLang, doc, win) {
        const api2 = i18nApi();
        if (api2 && typeof api2.resolveLocaleIdx === "function") return api2.resolveLocaleIdx(rawLang, doc, win);
        const raw = String((rawLang && rawLang !== "auto" ? rawLang : "") || ga(doc?.documentElement, "data-ag-cs-lang") || win?.navigator?.language || "en").toLowerCase();
        return raw.startsWith("zh-tw") || raw.startsWith("zh-hk") ? 1 : raw.startsWith("zh") || raw.startsWith("yue") ? 0 : 2;
      }
      function tCopy(k, idx) {
        const api2 = i18nApi();
        if (api2 && typeof api2.getCopyText === "function") return api2.getCopyText(k, idx);
        return FALLBACK_COPY[k] || "";
      }
      function markNoTranslate(el) {
        if (!el || typeof el.setAttribute !== "function") return el;
        for (const [k, v] of [["data-ag-prism-cg-owned", "1"], ["data-ag-no-i18n", "1"], ["translate", "no"], ["data-no-translate", "true"], ["data-ag-localization-skip", "true"], ["data-antigravity-zh-skip", "1"]]) {
          el.setAttribute(k, v);
        }
        return el;
      }
      function redactText(input) {
        return String(input || "").replace(/```[\s\S]*?```/g, " [code] ").replace(/-----BEGIN [A-Z0-9 ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+PRIVATE KEY-----/g, "[REDACTED_KEY]").replace(/(https?:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[REDACTED]@").replace(/([?&](?:api_?key|key|token|access_token|refresh_token|secret|password)=)[^&\s]+/gi, "$1[REDACTED]").replace(/\b((?:api_?key|access_token|refresh_token|client_secret|secret_?key|password|token)\s*[:=]\s*["']?)[^\s"',;]+/gi, "$1[REDACTED]").replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [REDACTED]").replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]").replace(/\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{20,}|AIza[0-9A-Za-z_-]{25,}|AKIA[0-9A-Z]{16})\b/g, "[REDACTED_TOKEN]").replace(/\s+/g, " ").trim();
      }
      function parseClearCommand(raw) {
        const m = /^\/clear(?:\s+([\s\S]+))?$/i.exec(String(raw || "").replace(/\u200B/g, "").trim());
        if (!m) return null;
        const arg = String(m[1] || "").trim();
        if (!arg || arg.toLowerCase() === "keep") return { mode: "keep", focus: "" };
        if (/^(?:blank|empty|fresh)$/i.test(arg)) return { mode: "blank", focus: "" };
        return { mode: "keep", focus: redactText(arg).slice(0, 240) };
      }
      function findProtoDesc(obj, prop) {
        for (let c = obj ? Object.getPrototypeOf(obj) : null; c; c = Object.getPrototypeOf(c)) {
          const d = Object.getOwnPropertyDescriptor(c, prop);
          if (d) return d;
        }
        return null;
      }
      function isEditableTarget(t) {
        if (!t || typeof t !== "object") return false;
        const tag = String(t.tagName || "").toUpperCase();
        return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(t.isContentEditable || ga(t, "contenteditable") === "true" || t.closest?.('[contenteditable="true"], [data-lexical-editor="true"]'));
      }
      function engageScrollShield(ctx) {
        const {
          doc,
          nowFn,
          shieldMs,
          maxMs,
          getStartCid,
          detectCascadeId,
          isStreaming,
          isDestroyed,
          onUserScrollAt,
          getActiveShield,
          setActiveShield,
          findConvView
        } = ctx;
        const prev = getActiveShield();
        if (prev) {
          safe(() => prev.release());
          setActiveShield(null);
        }
        const vp = q(findConvView(), "[data-conversation-scroll]") || q(doc, "[data-conversation-scroll]");
        if (!vp || vp.isConnected === false) return { active: false, release() {
        } };
        const startCid = getStartCid();
        const hadTop = hasOwn(vp, "scrollTop"), ownTop = hadTop ? Object.getOwnPropertyDescriptor(vp, "scrollTop") : null;
        const protoTop = findProtoDesc(vp, "scrollTop");
        const desc = protoTop?.get && protoTop?.set ? protoTop : ownTop?.get && ownTop?.set ? ownTop : null;
        let rawTop = desc ? 0 : Number(vp.scrollTop) || 0;
        const getTop = desc ? () => Number(desc.get.call(vp)) || 0 : () => rawTop;
        const setTop = desc ? (v) => safe(() => desc.set.call(vp, v)) : (v) => {
          rawTop = Math.max(0, Number(v) || 0);
        };
        let pinned = getTop(), intentUntil = 0, dy = 0, drag = false, rel = false, sawSt = false, relT = null, topOv = false;
        const t0 = nowFn(), sL = [], ovs = [];
        const shieldTopGet = () => getTop();
        const isIntent = () => drag || nowFn() <= intentUntil;
        const mark = (ms = 400) => {
          intentUntil = Math.max(intentUntil, nowFn() + ms);
        };
        const handle = { active: true, release: () => {
        } };
        const release = () => {
          if (rel) return;
          rel = true;
          handle.active = false;
          if (relT) {
            clearTimeout(relT);
            relT = null;
          }
          while (sL.length) safe(() => sL.pop()());
          if (topOv) {
            safe(() => {
              const curDesc = Object.getOwnPropertyDescriptor(vp, "scrollTop");
              if (curDesc?.get === shieldTopGet) {
                if (!hadTop) delete vp.scrollTop;
                else if (ownTop) Object.defineProperty(vp, "scrollTop", "value" in ownTop ? { ...ownTop, value: getTop() } : ownTop);
              }
            });
            topOv = false;
          }
          while (ovs.length) {
            const it = ovs.pop();
            safe(() => {
              const curDesc = Object.getOwnPropertyDescriptor(vp, it.n);
              if (curDesc?.value === it.fn) {
                if (!it.had) delete vp[it.n];
                else if (it.d) Object.defineProperty(vp, it.n, it.d);
              }
            });
          }
          if (getActiveShield() === handle) setActiveShield(null);
        };
        handle.release = release;
        safe(() => {
          if (!hadTop || ownTop?.configurable !== false) {
            Object.defineProperty(vp, "scrollTop", { configurable: true, enumerable: Boolean(ownTop?.enumerable), get: shieldTopGet, set: () => {
            } });
            topOv = true;
          }
        });
        for (const n of ["scrollTo", "scroll", "scrollBy"]) {
          safe(() => {
            const had = hasOwn(vp, n), d = had ? Object.getOwnPropertyDescriptor(vp, n) : null;
            if (!had || d?.configurable !== false) {
              const fn = () => {
              };
              Object.defineProperty(vp, n, { configurable: true, writable: true, enumerable: Boolean(d?.enumerable), value: fn });
              ovs.push({ n, had, d, fn });
            }
          });
        }
        const addSL = (t, ev, fn, o) => {
          if (t?.addEventListener) {
            t.addEventListener(ev, fn, o);
            sL.push(() => t.removeEventListener?.(ev, fn, o));
          }
        };
        const onW = (ev) => {
          dy = Number(ev?.deltaY) || 0;
          onUserScrollAt(nowFn());
          mark(420);
        };
        const onT = () => {
          dy = 0;
          onUserScrollAt(nowFn());
          mark(480);
        };
        const onPD = (ev) => {
          if (ev?.target?.closest?.('[data-row-key^="session:"]')) {
            release();
            return;
          }
          const btn = ev?.target?.closest?.("button");
          if (btn && /scroll.?to.?bottom|\u6eda\u52a8\u5230\u5e95\u90e8|\u56de\u5230\u6700\u65b0/i.test(`${ga(btn, "aria-label") || ""} ${ga(btn, "data-testid") || ""} ${btn.textContent || ""}`)) {
            release();
            return;
          }
          if (ev?.target === vp || vp.contains?.(ev?.target)) {
            drag = true;
            mark(450);
          }
        };
        const onPM = (ev) => {
          if (drag && (ev?.buttons === void 0 || ev.buttons > 0)) mark(350);
        };
        const onPU = () => {
          if (drag) {
            drag = false;
            mark(220);
          }
        };
        const onPC = () => {
          drag = false;
        };
        const onKD = (ev) => {
          if (!ev || !SCROLL_NAV_KEYS.has(ev.key) || isEditableTarget(ev.target)) return;
          dy = ev.key === "ArrowUp" || ev.key === "PageUp" || ev.key === "Home" ? -1 : 1;
          onUserScrollAt(nowFn());
          mark(380);
        };
        const onSc = () => {
          if (rel || isDestroyed()) return;
          const cur = getTop();
          if ((!isIntent() || dy < 0 && cur - pinned > 260) && Math.abs(cur - pinned) > 1) {
            setTop(pinned);
            return;
          }
          pinned = cur;
          if (isIntent() && dy > 0 && (Number(vp.scrollHeight) || 0) - (Number(vp.clientHeight) || 0) - cur <= 24) release();
        };
        addSL(vp, "wheel", onW, { passive: true, capture: true });
        addSL(doc, "wheel", onW, { passive: true, capture: true });
        addSL(vp, "touchstart", onT, { passive: true });
        addSL(vp, "touchmove", onT, { passive: true });
        addSL(doc, "pointerdown", onPD, true);
        addSL(doc, "pointermove", onPM, true);
        addSL(doc, "pointerup", onPU, true);
        addSL(doc, "pointercancel", onPC, true);
        addSL(doc, "keydown", onKD, true);
        addSL(vp, "scroll", onSc, false);
        const sched = (ms) => {
          if (rel || isDestroyed()) return;
          relT = setTimeout(() => {
            relT = null;
            if (rel || isDestroyed() || vp.isConnected === false) {
              release();
              return;
            }
            const curCid = detectCascadeId();
            if (startCid !== "default-session" && curCid !== "default-session" && curCid !== startCid) {
              release();
              return;
            }
            const el = nowFn() - t0, st = isStreaming();
            if (st) sawSt = true;
            if (el < maxMs && st) {
              sched(Math.min(600, maxMs - el));
              return;
            }
            if (sawSt && el < maxMs) {
              sawSt = false;
              sched(Math.min(900, maxMs - el));
              return;
            }
            release();
          }, ms);
          relT?.unref?.();
        };
        sched(shieldMs);
        setActiveShield(handle);
        return handle;
      }
      function renderCountdownBanner(ctx) {
        const {
          doc,
          win,
          cfg,
          nowFn,
          cdState,
          state,
          removeBanner,
          cancelCountdown,
          snoozeCountdown,
          stopCountdown,
          getSafetyBlocker,
          triggerSilentCompact
        } = ctx;
        if (!cdState || !doc) {
          removeBanner();
          return;
        }
        const parent = doc.getElementById?.("ag-prism-overlay-portal") || doc.body || doc.documentElement;
        if (!parent) return;
        const idx = resolveLocaleIdx(cfg.lang, doc, win);
        if (!state.bannerStyleEl || state.bannerStyleEl.isConnected === false) {
          state.bannerStyleEl = markNoTranslate(doc.createElement("style"));
          state.bannerStyleEl.id = "ag-prism-context-guard-cd-css";
          state.bannerStyleEl.textContent = BANNER_CSS;
          (doc.head || parent).appendChild(state.bannerStyleEl);
        }
        if (!state.bannerEl || state.bannerEl.parentNode !== parent) {
          removeBanner();
          state.bannerStyleEl = markNoTranslate(doc.createElement("style"));
          state.bannerStyleEl.id = "ag-prism-context-guard-cd-css";
          state.bannerStyleEl.textContent = BANNER_CSS;
          (doc.head || parent).appendChild(state.bannerStyleEl);
          const box = markNoTranslate(doc.createElement("div"));
          box.className = "ag-pcg-cd";
          sa(box, "data-testid", "ag-prism-context-guard-countdown");
          sa(box, "role", "status");
          sa(box, "aria-live", "polite");
          const msg = doc.createElement("span");
          msg.className = "ag-pcg-cd-msg";
          const acts = doc.createElement("div");
          acts.className = "ag-pcg-cd-acts";
          const mkAct = (act, label, pri) => {
            const b = doc.createElement("button");
            b.type = "button";
            b.className = "ag-pcg-cd-btn";
            sa(b, "data-ag-pcg-act", act);
            if (pri) sa(b, "data-primary", "1");
            b.textContent = label;
            return b;
          };
          const bCancel = mkAct("cancel-countdown", tCopy("cancelBtn", idx), false);
          const bSnooze = mkAct("snooze-countdown", tCopy("snoozeBtn", idx), false);
          const bNow = mkAct("compact-now", tCopy("compactNowBtn", idx), true);
          bCancel.addEventListener("click", (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            cancelCountdown();
          });
          bSnooze.addEventListener("click", (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            snoozeCountdown();
          });
          bNow.addEventListener("click", (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            if (getSafetyBlocker()) {
              stopCountdown();
              return;
            }
            stopCountdown();
            triggerSilentCompact();
          });
          acts.append(bCancel, bSnooze, bNow);
          box.append(msg, acts);
          parent.appendChild(box);
          state.bannerEl = box;
          state.bannerMsgEl = msg;
        }
        const remSec = Math.max(0, Math.ceil((cdState.dueAtMs - nowFn()) / 1e3));
        if (state.bannerMsgEl) {
          state.bannerMsgEl.textContent = `${tCopy("countdownPrefix", idx)} ${cdState.usedPct}% \u2014 ${remSec}${tCopy("countdownSuffix", idx)}`;
        }
        for (const b of qa(state.bannerEl, "button[data-ag-pcg-act]")) {
          const a = ga(b, "data-ag-pcg-act");
          if (a === "cancel-countdown") b.textContent = tCopy("cancelBtn", idx);
          else if (a === "snooze-countdown") b.textContent = tCopy("snoozeBtn", idx);
          else if (a === "compact-now") b.textContent = tCopy("compactNowBtn", idx);
        }
      }
      function renderCardSection(ctx) {
        const {
          doc,
          win,
          cfg,
          state,
          isDestroyed,
          getPulseHost,
          detachCardSection,
          triggerCleanRestart,
          persistThreshold
        } = ctx;
        if (isDestroyed() || !cfg.enabled || !doc) {
          detachCardSection();
          return false;
        }
        const sr = getPulseHost()?.shadowRoot || null, card = sr?.getElementById?.("context-card") || q(sr, "#context-card");
        if (!sr || !card) return false;
        const idx = resolveLocaleIdx(cfg.lang, doc, win);
        if (state.activeCardRoot !== sr || !state.cardStyleEl || state.cardStyleEl.isConnected === false) {
          detachCardSection();
          state.activeCardRoot = sr;
          state.cardStyleEl = markNoTranslate(doc.createElement("style"));
          state.cardStyleEl.textContent = CARD_CSS;
          sr.appendChild(state.cardStyleEl);
        }
        if (!state.cardSectionEl || state.cardSectionEl.parentNode !== card) {
          const sec = markNoTranslate(doc.createElement("section")), hd = doc.createElement("div"), lbl = doc.createElement("span"), clrBtn = doc.createElement("button"), seg = doc.createElement("div");
          sec.className = "ag-pcg-sec";
          sa(sec, "data-testid", "ag-prism-context-guard-sec");
          hd.className = "ag-pcg-hd";
          lbl.className = "ag-pcg-lbl";
          clrBtn.type = "button";
          clrBtn.className = "ag-pcg-clr";
          sa(clrBtn, "data-ag-pcg-act", "clear");
          clrBtn.addEventListener("click", (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            triggerCleanRestart({ mode: "keep" });
          });
          hd.appendChild(lbl);
          hd.appendChild(clrBtn);
          seg.className = "ag-pcg-seg";
          for (const val of THRESHOLDS) {
            const b = doc.createElement("button");
            b.type = "button";
            b.className = "ag-pcg-btn";
            sa(b, "data-ag-pcg-th", val);
            b.addEventListener("click", (ev) => {
              ev?.preventDefault?.();
              ev?.stopPropagation?.();
              persistThreshold(val);
            });
            seg.appendChild(b);
          }
          sec.appendChild(hd);
          sec.appendChild(seg);
          const note = sr.getElementById?.("context-note") || q(sr, "#context-note");
          if (note && note.parentNode === card) card.insertBefore(sec, note);
          else card.appendChild(sec);
          state.cardSectionEl = sec;
        }
        const lblEl = q(state.cardSectionEl, ".ag-pcg-lbl"), clrEl = q(state.cardSectionEl, ".ag-pcg-clr");
        if (lblEl) {
          lblEl.textContent = tCopy("title", idx);
          lblEl.title = tCopy("titleTip", idx);
        }
        if (clrEl) {
          clrEl.textContent = tCopy("clearBtn", idx);
          clrEl.title = tCopy("clearTip", idx);
        }
        for (const b of qa(state.cardSectionEl, "button[data-ag-pcg-th]")) {
          const v = ga(b, "data-ag-pcg-th");
          b.textContent = v === "off" ? tCopy("off", idx) : `${v}%`;
          sa(b, "aria-pressed", String(cfg.threshold === v));
        }
        return true;
      }
      const api = Object.freeze({
        CARD_CSS,
        BANNER_CSS,
        THRESHOLDS,
        SCROLL_NAV_KEYS,
        FALLBACK_COPY,
        resolveLocaleIdx,
        tCopy,
        markNoTranslate,
        redactText,
        parseClearCommand,
        findProtoDesc,
        isEditableTarget,
        engageScrollShield,
        renderCountdownBanner,
        renderCardSection
      });
      G.__agPrismContextGuardShield = api;
      if (typeof window !== "undefined" && window && window !== G) window.__agPrismContextGuardShield = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports);
  }
});

// src/theme/client/runtime/adaptation-upstream/context-guard-client.cjs
var require_context_guard_client = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/context-guard-client.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      const api = factory(root);
      if (root) root.__agPrismContextGuardFactory = api;
      if (typeof window !== "undefined" && window && window !== root) window.__agPrismContextGuardFactory = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : window, function(G) {
      "use strict";
      const OWNER_KEY = "__agSessionGuardOwner", STANDALONE_KEY = "__agSessionGuard", OWNER_TAG = "obsidian-prism";
      const COMPACT_CMD = "/compact", AUTO_SEND_COOLDOWN_MS = 12e4, DEFAULT_COUNTDOWN_MS = 8e3, DEFAULT_SNOOZE_MS = 12e4;
      const THRESHOLDS = Object.freeze(["off", "75", "80", "85", "90"]);
      const shieldApi = () => G.__agPrismContextGuardShield || (typeof require === "function" ? (() => {
        try {
          return require_context_guard_shield();
        } catch {
          return null;
        }
      })() : null) || null;
      const resolveLocaleIdx = (l, d, w) => shieldApi()?.resolveLocaleIdx?.(l, d, w) ?? 2;
      const tCopy = (k, i) => shieldApi()?.tCopy?.(k, i) ?? "";
      const redactText = (s) => shieldApi()?.redactText?.(s) ?? String(s || "");
      const parseClearCommand = (s) => shieldApi()?.parseClearCommand?.(s) ?? null;
      const isNavScrollKey = (k) => Boolean(shieldApi()?.SCROLL_NAV_KEYS?.has?.(k));
      const isEditableTarget = (t) => Boolean(shieldApi()?.isEditableTarget?.(t));
      const safe = (fn) => {
        try {
          return fn();
        } catch {
        }
      };
      const ga = (el, k) => el?.getAttribute?.(k);
      const sa = (el, k, v) => el?.setAttribute?.(k, v);
      const q = (el, s) => el?.querySelector?.(s) || null;
      const qa = (el, s) => Array.from(el?.querySelectorAll?.(s) || []);
      const numOpt = (v, min, def) => Number.isFinite(Number(v)) ? Math.max(min, Number(v)) : def;
      const normTh = (raw) => {
        const s = String(raw ?? "80").trim().toLowerCase();
        return THRESHOLDS.includes(s) ? s : "80";
      };
      const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const SIDE_PANEL_SEL = '[data-side-panel-focus-scope="true"], [data-testid="side-question-panel"], [data-testid="subagent-tab-conversation"]';
      const DIFF_SKIP_SEL = '[data-testid="changed-files-card"], .monaco-diff-editor';
      const BUBBLE_SEL = '[data-conversation-turn],[data-testid="user-message-bubble"], [data-testid="planner-response-text"], [data-testid="agent-response"]';
      const APPROVAL_CONTAINER_SEL = [
        '[data-testid="ask-question-entry"]:not([data-testid="ask-question-entry-readonly"])',
        '[data-testid="ask-question-option"]:not([aria-disabled="true"])',
        '[data-testid="run-command-confirmation"]',
        '[data-testid="command-approval-card"]',
        '[data-testid="tool-approval-card"]',
        '[data-testid="takeover-banner"]',
        '[data-testid="takeover-dialog"]',
        '[data-testid="user-takeover-prompt"]',
        '[data-testid="permission-prompt"]',
        '[data-testid="confirm-action-card"]'
      ].join(", ");
      const APPROVAL_BTN_SEL = [
        '[data-testid="run-command-button"]',
        '[data-testid="run-command-confirm-button"]',
        '[data-testid="accept-command-button"]',
        '[data-testid="approve-command-button"]',
        '[data-testid="approve-tool-button"]',
        '[data-testid="takeover-continue-button"]'
      ].join(", ");
      const DIALOG_SKIP_SEL = '[role="dialog"], .agy-overlay, [data-testid="overview-panel"]';
      const STREAM_INDICATOR_SEL = '[data-testid="input-cancel-button"], [data-testid="stop-button"], [data-testid="cancel-button"], [data-is-streaming="true"], [data-streaming="true"], [aria-busy="true"]';
      const HIDDEN_CLASS_RE = /(?:^|\s)(?:hidden|invisible)(?:\s|$)/;
      const inSidePanel = (n) => Boolean(n?.closest?.(SIDE_PANEL_SEL));
      const isNodeVisible = (el) => {
        if (!el || el.hidden === true || el.isConnected === false) return false;
        if (ga(el, "aria-hidden") === "true" || ga(el, "hidden") !== null) return false;
        if (el.style && (el.style.display === "none" || el.style.visibility === "hidden")) return false;
        if (el.classList?.contains?.("hidden") || el.classList?.contains?.("invisible") || !el.classList && HIDDEN_CLASS_RE.test(String(el.className || ""))) return false;
        if (el.closest?.('[hidden], [inert], [aria-hidden="true"], .hidden, .invisible')) return false;
        if (typeof el.checkVisibility === "function") {
          try {
            if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
          } catch {
          }
        }
        if (typeof el.getBoundingClientRect === "function") {
          const rect = safe(() => el.getBoundingClientRect());
          if (rect && (rect.width <= 0 || rect.height <= 0)) return false;
        }
        return true;
      };
      const isClickable = (b) => Boolean(b && !inSidePanel(b) && !b.disabled && !b.hasAttribute?.("disabled") && ga(b, "aria-disabled") !== "true" && typeof b.click === "function");
      function createContextGuardController(options = {}) {
        const win = options.win || G;
        const doc = options.doc || win?.document || null;
        const nowFn = typeof options.now === "function" ? options.now : () => Date.now();
        const storage = options.storage !== void 0 ? options.storage : safe(() => win?.sessionStorage || null);
        const PENDING_CLEAR_KEY = "agPrism.pendingCleanRestart.v1";
        const countdownDurationMs = numOpt(options.countdownMs, 0, DEFAULT_COUNTDOWN_MS);
        const snoozeDurationMs = numOpt(options.snoozeMs, 1e3, DEFAULT_SNOOZE_MS);
        let cfg = { enabled: options.enabled !== void 0 ? Boolean(options.enabled) : true, threshold: normTh(options.compactThreshold ?? "80"), lang: String(options.lang || "auto") };
        let destroyed = false, blurred = false, pollTimer = null, clearFillTimer = null;
        let cdTimer = null, cdTickTimer = null, cdState = null, sampleSeq = 0, compactTxSeq = 0, activeCompactTx = null, clearTxSeq = 0;
        const slashTimers = /* @__PURE__ */ new Set(), listeners = [], sessionState = /* @__PURE__ */ new Map(), canceledSessions = /* @__PURE__ */ new Set(), snoozedSessions = /* @__PURE__ */ new Map();
        let activeShield = null, lastUserScrollAtMs = 0, lastSnapshot = null, blockedReason = "";
        let domBusUnsub = null;
        const uiState = { cardSectionEl: null, cardStyleEl: null, activeCardRoot: null, bannerEl: null, bannerMsgEl: null, bannerStyleEl: null };
        const getSess = (cid) => {
          const k = cid || "default-session";
          let s = sessionState.get(k);
          if (!s) {
            s = { autoSentAtPct: null, lastAutoSentAtMs: 0, lastCompactedCount: 0, lowDropStreak: 0 };
            sessionState.set(k, s);
          }
          return s;
        };
        safe(() => {
          if (win && cfg.enabled) {
            win[OWNER_KEY] = OWNER_TAG;
            if (typeof win[STANDALONE_KEY]?.destroy === "function") win[STANDALONE_KEY].destroy();
          }
        });
        const addL = (t, ev, fn, opts) => {
          if (!t || typeof t.addEventListener !== "function") return;
          t.addEventListener(ev, fn, opts);
          listeners.push(() => t.removeEventListener?.(ev, fn, opts));
        };
        const isHibernated = () => Boolean(blurred || doc?.hidden || ga(doc?.documentElement, "data-ag-cs-win-blur") === "1");
        const getPulseHost = () => doc?.getElementById?.("ag-prism-pulse-bar") || q(doc, '[data-ag-prism-pulse-bar="true"], #ag-pulse-status-bar, [data-ag-pulse-bar="true"]');
        const findConvView = () => q(doc, "[data-conversation-content]") || q(doc, '[data-testid="conversation-view"][data-active="true"], [data-testid="conversation-view"][data-focused="true"]') || q(doc, '[data-testid="conversation-view"]');
        const countConvBubbles = () => qa(findConvView() || doc, BUBBLE_SEL).length;
        const detectCascadeId = () => options.getSessionId?.() || safe(() => {
          const cv = findConvView();
          const cid = ga(cv, "data-cascade-id") || ga(cv?.closest?.("[data-cascade-id]"), "data-cascade-id") || "";
          if (cid && GUID_RE.test(cid.trim())) return cid.trim().toLowerCase();
          const m = String(win?.location?.pathname || "").match(/\/c\/([0-9a-f-]{36})/i);
          return m && m[1] ? m[1].toLowerCase() : "default-session";
        }) || "default-session";
        const isStreaming = () => {
          if (ga(doc?.documentElement, "data-ag-cs-stream-active") === "1") return true;
          const convScope = findConvView();
          const candidates = convScope ? convScope.matches?.(STREAM_INDICATOR_SEL) ? [convScope, ...qa(convScope, STREAM_INDICATOR_SEL)] : qa(convScope, STREAM_INDICATOR_SEL) : qa(doc, STREAM_INDICATOR_SEL);
          for (const el of candidates) {
            if (!el || el.disabled === true || el.hasAttribute?.("disabled") || ga(el, "aria-disabled") === "true") continue;
            if (inSidePanel(el) || el.closest?.(DIALOG_SKIP_SEL) || !isNodeVisible(el)) continue;
            return true;
          }
          return false;
        };
        const hasPendingApproval = (snap = null) => {
          if (snap?.pendingApproval === true) return true;
          if (typeof options.hasPendingApproval === "function" && options.hasPendingApproval()) return true;
          const scopes = [];
          const cv = findConvView();
          if (cv) scopes.push(cv);
          if (doc && doc !== cv) scopes.push(doc);
          for (const scope of scopes) {
            for (const el of qa(scope, APPROVAL_CONTAINER_SEL)) {
              if (!el || inSidePanel(el) || !isNodeVisible(el)) continue;
              if (el.closest?.('[data-testid="ask-question-entry-readonly"], ' + DIFF_SKIP_SEL)) continue;
              if (ga(el, "data-testid") === "ask-question-option" && ga(el, "aria-disabled") === "true") continue;
              return true;
            }
            for (const btn of qa(scope, APPROVAL_BTN_SEL)) {
              if (!btn || inSidePanel(btn) || !isNodeVisible(btn)) continue;
              if (btn.disabled || ga(btn, "aria-disabled") === "true") continue;
              if (btn.closest?.(DIFF_SKIP_SEL + ', [data-testid="agent-input-box"]')) continue;
              return true;
            }
          }
          return false;
        };
        const findComposer = () => {
          if (options.findComposer) return options.findComposer();
          const edSel = '[data-lexical-editor="true"], [contenteditable="true"], textarea';
          for (const box of qa(doc, '[data-testid="agent-input-box"], .surface-composer-card')) {
            if (!box || inSidePanel(box) || !isNodeVisible(box)) continue;
            const ed = qa(box, edSel).find((el) => el && !inSidePanel(el) && isNodeVisible(el));
            if (ed) return ed;
          }
          return qa(findConvView() || doc, edSel).find((el) => el && !inSidePanel(el) && isNodeVisible(el) && Boolean(el.closest?.('[data-testid="agent-input-box"], .surface-composer-card, [data-testid="composer-editor"]'))) || null;
        };
        const readDraft = () => {
          if (options.readDraft) return String(options.readDraft());
          const ed = findComposer();
          if (!ed) return "";
          const tag = String(ed.tagName || "").toUpperCase();
          return String((tag === "TEXTAREA" || tag === "INPUT" ? ed.value : ed.textContent) || "").replace(/\u200B/g, "").trim();
        };
        const getSafetyBlocker = (snap = null) => {
          if (options.getSafetyBlocker?.()) return options.getSafetyBlocker();
          const hasDraft = snap?.draft !== void 0 ? Boolean(String(snap.draft).trim()) : readDraft().length > 0;
          if (hasDraft) return "draft-present";
          if (hasPendingApproval(snap)) return "pending-approval";
          const streaming = snap?.streaming !== void 0 ? Boolean(snap.streaming) : isStreaming();
          if (streaming) return "streaming";
          return "";
        };
        const releaseShield = () => {
          if (activeShield) {
            safe(() => activeShield.release());
            activeShield = null;
          }
        };
        const engageScrollShield = () => {
          const api = shieldApi();
          if (!api?.engageScrollShield) {
            releaseShield();
            return { active: false, release() {
            } };
          }
          return api.engageScrollShield({
            doc,
            nowFn,
            shieldMs: numOpt(options.scrollShieldMs, 50, 2800),
            maxMs: numOpt(options.scrollShieldMaxMs, numOpt(options.scrollShieldMs, 50, 2800), 14e3),
            getStartCid: () => lastSnapshot?.cascadeId || detectCascadeId(),
            detectCascadeId,
            isStreaming,
            isDestroyed: () => destroyed,
            onUserScrollAt: (t) => {
              lastUserScrollAtMs = t;
            },
            getActiveShield: () => activeShield,
            setActiveShield: (h) => {
              activeShield = h;
            },
            findConvView
          });
        };
        const writeComposer = (text, { allowEmptyOnly = true } = {}) => {
          if (options.writeComposer) return options.writeComposer(text, { allowEmptyOnly });
          if (allowEmptyOnly && readDraft().length > 0) return { ok: false, reason: "draft-present" };
          const ed = findComposer();
          if (!ed) return { ok: false, reason: "no-editor" };
          try {
            try {
              ed.focus?.({ preventScroll: true });
            } catch {
              ed.focus?.();
            }
            const tag = String(ed.tagName || "").toUpperCase();
            if (tag === "TEXTAREA" || tag === "INPUT") {
              ed.value = text;
              ed.dispatchEvent?.(new (win.Event || Event)("input", { bubbles: true }));
            } else {
              safe(() => {
                const sel = win?.getSelection?.() || doc?.getSelection?.();
                if (sel?.removeAllRanges && doc?.createRange) {
                  const r = doc.createRange();
                  r.selectNodeContents(ed);
                  r.collapse(false);
                  sel.removeAllRanges();
                  sel.addRange(r);
                }
              });
              if (!(typeof doc.execCommand === "function" && doc.execCommand("insertText", false, text))) {
                ed.textContent = text;
                ed.dispatchEvent?.(new (win.Event || Event)("input", { bubbles: true }));
              }
            }
            return { ok: true, editor: ed };
          } catch {
            return { ok: false, reason: "insert-failed" };
          }
        };
        const findSlashCompactTarget = () => {
          for (const el of qa(doc, '[id^="typeahead-item-"][role="option"], [role="option"], [data-testid*="command-item"]')) {
            if (!el || ga(el, "aria-disabled") === "true" || q(el, '[data-testid="menu-category-row"], [aria-disabled="true"]')) continue;
            const id = String(ga(el, "id") || ""), tid = String(ga(el, "data-testid") || "").toLowerCase();
            if (!(id.startsWith("typeahead-item-") || tid.includes("command-item") || el.closest?.('[role="listbox"], [data-testid*="slash"], [data-testid*="typeahead"]'))) continue;
            const lbl = q(el, '[data-testid="menu-option-label"]');
            if (lbl) {
              const lv = String(lbl.textContent || "").trim().toLowerCase();
              if (lv === "compact" || lv === "/compact") return { opt: el, clickTarget: lbl };
              continue;
            }
            if (/(?:^|\s)\/compact(?:\s|$)|^compact(?:\s|$)/.test(String(el.textContent || ga(el, "data-value") || "").trim().toLowerCase())) {
              return { opt: el, clickTarget: el };
            }
          }
          return null;
        };
        const clickSendBtn = (ed) => {
          const box = ed?.closest?.('[data-testid="agent-input-box"], .surface-composer-card') || ed?.closest?.("form") || null;
          if (!box) return false;
          for (const sel of ['[data-testid="input-send-button"]', '[data-testid="send-button"]', 'button[aria-label*="Send" i]', 'button[type="submit"]']) {
            const btn = qa(box, sel).find(isClickable);
            if (btn) {
              btn.click();
              return true;
            }
          }
          return false;
        };
        const scheduleSlash = (fn, ms) => {
          const t = setTimeout(() => {
            slashTimers.delete(t);
            if (!destroyed) fn();
          }, ms);
          t?.unref?.();
          slashTimers.add(t);
        };
        const cancelActiveCompactTx = (rollback = false) => {
          const tx = activeCompactTx;
          if (!tx || tx.done) return;
          tx.cancelled = true;
          tx.done = true;
          if (rollback && tx.editor && tx.editor.isConnected !== false) {
            const tag = String(tx.editor.tagName || "").toUpperCase();
            const cur = String((tag === "TEXTAREA" || tag === "INPUT" ? tx.editor.value : tx.editor.textContent) || "").replace(/\u200B/g, "").trim();
            if (cur === COMPACT_CMD) {
              safe(() => {
                if (tag === "TEXTAREA" || tag === "INPUT") tx.editor.value = "";
                else tx.editor.textContent = "";
                tx.editor.dispatchEvent?.(new (win.Event || Event)("input", { bubbles: true }));
              });
            }
          }
          safe(() => tx.shield?.release?.());
          if (activeCompactTx === tx) activeCompactTx = null;
        };
        const triggerSilentCompact = (expectedCid = "") => {
          if (destroyed || !cfg.enabled) return { ok: false, reason: "disabled" };
          const startCid = detectCascadeId();
          if (options.canCompact && !options.canCompact()) return { ok: false, reason: "unavailable-context" };
          if (expectedCid && startCid !== expectedCid) return { ok: false, reason: "session-changed" };
          const blocker = getSafetyBlocker();
          if (blocker) {
            blockedReason = blocker;
            return { ok: false, reason: blocker };
          }
          cancelActiveCompactTx(true);
          const edPrev = findComposer(), prevAct = doc?.activeElement || null;
          const inEd = Boolean(prevAct && edPrev && (prevAct === edPrev || edPrev.contains?.(prevAct)));
          const restoreFocus = (ed) => {
            if (inEd) return;
            safe(() => ed?.blur?.());
            if (prevAct && prevAct !== doc?.body && prevAct !== doc?.documentElement && prevAct.isConnected !== false) safe(() => prevAct.focus?.({ preventScroll: true }));
          };
          const shield = engageScrollShield(), wr = writeComposer(COMPACT_CMD, { allowEmptyOnly: true });
          if (!wr.ok) {
            shield.release();
            return wr;
          }
          const tx = { id: ++compactTxSeq, cid: startCid, editor: wr.editor, shield, cancelled: false, done: false };
          activeCompactTx = tx;
          const commitSent = () => {
            tx.done = true;
            if (activeCompactTx === tx) activeCompactTx = null;
            const sess = getSess(tx.cid);
            sess.autoSentAtPct = lastSnapshot?.usedPct ?? (Number(cfg.threshold) || 80);
            sess.lastAutoSentAtMs = nowFn();
          };
          const abortTx = (reason) => {
            const curDraft = readDraft();
            const shouldRollback = curDraft === COMPACT_CMD;
            cancelActiveCompactTx(shouldRollback);
            restoreFocus(wr.editor);
            return { ok: false, reason };
          };
          if (typeof options.onSubmitCompact === "function") {
            commitSent();
            options.onSubmitCompact({ command: COMPACT_CMD, cascadeId: startCid });
            restoreFocus(wr.editor);
            return { ok: true, submitted: true };
          }
          const isLex = Boolean(ga(wr.editor, "data-lexical-editor") === "true" || ga(wr.editor, "contenteditable") === "true");
          if (!isLex) {
            const sent = clickSendBtn(wr.editor);
            if (!sent) return abortTx("no-send-btn");
            commitSent();
            restoreFocus(wr.editor);
            return { ok: true, submitted: true };
          }
          const pollMs = numOpt(options.slashPollMs, 5, 45), delayMs = numOpt(options.slashSubmitDelayMs, 0, 50);
          const isTxValid = () => {
            if (tx.cancelled || tx.done || destroyed || !cfg.enabled) return false;
            if (wr.editor?.isConnected === false) return false;
            const curCid = detectCascadeId();
            if (startCid !== "default-session" && curCid !== startCid) return false;
            if (hasPendingApproval() || isStreaming()) return false;
            const tag = String(wr.editor.tagName || "").toUpperCase();
            const cur = String((tag === "TEXTAREA" || tag === "INPUT" ? wr.editor.value : wr.editor.textContent) || "").replace(/\u200B/g, "").trim();
            return cur === COMPACT_CMD;
          };
          const pick = (t) => {
            if (!isTxValid()) {
              abortTx("aborted");
              return false;
            }
            safe(() => t.clickTarget.click());
            const fin = () => {
              if (!isTxValid()) {
                abortTx("aborted");
                return false;
              }
              const sent = clickSendBtn(wr.editor);
              if (!sent) {
                abortTx("no-send-btn");
                return false;
              }
              commitSent();
              restoreFocus(wr.editor);
              return true;
            };
            if (delayMs === 0) return fin();
            scheduleSlash(fin, delayMs);
            return true;
          };
          const imm = findSlashCompactTarget();
          if (imm) return pick(imm) ? { ok: true, submitted: true } : { ok: false, reason: "no-send-btn" };
          let tries = 0;
          const poll = () => {
            if (!isTxValid()) {
              abortTx("aborted");
              return;
            }
            const hit = findSlashCompactTarget();
            if (hit) {
              pick(hit);
              return;
            }
            if (++tries < 8) scheduleSlash(poll, pollMs);
            else abortTx("slash-timeout");
          };
          scheduleSlash(poll, pollMs);
          return { ok: true, pendingSlashOption: true };
        };
        const removeBanner = () => {
          safe(() => uiState.bannerEl?.remove?.());
          safe(() => uiState.bannerStyleEl?.remove?.());
          uiState.bannerEl = uiState.bannerStyleEl = uiState.bannerMsgEl = null;
        };
        const stopCountdown = () => {
          if (cdTimer) {
            clearTimeout(cdTimer);
            cdTimer = null;
          }
          if (cdTickTimer) {
            clearInterval(cdTickTimer);
            cdTickTimer = null;
          }
          cdState = null;
          removeBanner();
        };
        const cancelCountdown = (cidOverride = "") => {
          const cid = cidOverride || cdState?.cascadeId || lastSnapshot?.cascadeId || detectCascadeId();
          if (cid) canceledSessions.add(cid);
          stopCountdown();
          return { ok: true, canceled: true, cascadeId: cid };
        };
        const snoozeCountdown = (cidOverride = "") => {
          const cid = cidOverride || cdState?.cascadeId || lastSnapshot?.cascadeId || detectCascadeId();
          if (cid) snoozedSessions.set(cid, nowFn() + snoozeDurationMs);
          stopCountdown();
          return { ok: true, snoozed: true, cascadeId: cid, untilMs: nowFn() + snoozeDurationMs };
        };
        const fireCountdownCompact = (expectedCid) => {
          const targetCid = expectedCid || cdState?.cascadeId || "";
          stopCountdown();
          if (destroyed || !cfg.enabled || isHibernated()) return { ok: false, reason: "disabled" };
          const curCid = detectCascadeId();
          if (targetCid && curCid !== targetCid) return { ok: false, reason: "session-changed" };
          return triggerSilentCompact(targetCid);
        };
        const renderCountdownBanner = () => {
          const api = shieldApi();
          if (!api?.renderCountdownBanner) {
            removeBanner();
            return;
          }
          api.renderCountdownBanner({
            doc,
            win,
            cfg,
            nowFn,
            cdState,
            state: uiState,
            removeBanner,
            cancelCountdown,
            snoozeCountdown,
            stopCountdown,
            getSafetyBlocker,
            triggerSilentCompact: () => fireCountdownCompact(cdState?.cascadeId || "")
          });
        };
        const startCountdown = (snap) => {
          if (destroyed || !cfg.enabled || isHibernated()) return;
          const blocker = getSafetyBlocker(snap);
          if (blocker) {
            blockedReason = blocker;
            stopCountdown();
            return;
          }
          blockedReason = "";
          if (cdState && cdState.cascadeId === snap.cascadeId) {
            cdState.usedPct = snap.usedPct;
            renderCountdownBanner();
            return;
          }
          stopCountdown();
          const targetCid = snap.cascadeId;
          const settleMs = numOpt(options.scrollSettleMs, 0, countdownDurationMs === 0 ? 0 : 800);
          const fire = () => {
            cdTimer = null;
            if (cdTickTimer) {
              clearInterval(cdTickTimer);
              cdTickTimer = null;
            }
            const stSnap = cdState;
            cdState = null;
            removeBanner();
            if (destroyed || !cfg.enabled || isHibernated()) return;
            const b = getSafetyBlocker();
            if (b) {
              blockedReason = b;
              return;
            }
            const curCid = detectCascadeId();
            if (targetCid && curCid !== targetCid) return;
            if (settleMs > 0 && lastUserScrollAtMs > 0) {
              const since = nowFn() - lastUserScrollAtMs;
              if (since >= 0 && since < settleMs) {
                const wait = Math.max(25, settleMs - since + 40);
                cdState = stSnap ? { ...stSnap, dueAtMs: nowFn() + wait } : { cascadeId: targetCid, usedPct: snap.usedPct, dueAtMs: nowFn() + wait };
                renderCountdownBanner();
                cdTimer = setTimeout(fire, wait);
                cdTimer?.unref?.();
                return;
              }
            }
            fireCountdownCompact(targetCid);
          };
          if (countdownDurationMs === 0) {
            fire();
            return;
          }
          cdState = { cascadeId: targetCid, usedPct: snap.usedPct, dueAtMs: nowFn() + countdownDurationMs };
          renderCountdownBanner();
          cdTimer = setTimeout(fire, countdownDurationMs);
          cdTimer?.unref?.();
          cdTickTimer = setInterval(() => {
            if (destroyed || !cfg.enabled || !cdState) {
              stopCountdown();
              return;
            }
            const b = getSafetyBlocker();
            if (b) {
              blockedReason = b;
              stopCountdown();
              return;
            }
            renderCountdownBanner();
          }, 1e3);
          cdTickTimer?.unref?.();
        };
        const buildCleanBrief = (focusText = "") => {
          const idx = resolveLocaleIdx(cfg.lang, doc, win), cv = findConvView() || doc;
          const uNodes = qa(cv, "[data-user-message] [data-message-bubble]");
          const aNodes = qa(cv, '[data-chat-flow-kind="assistant"]');
          const g = redactText(uNodes[0]?.textContent || "").slice(0, 260);
          const lu = uNodes.length > 1 ? redactText(uNodes[uNodes.length - 1]?.textContent || "").slice(0, 220) : "";
          const la = redactText(aNodes[aNodes.length - 1]?.textContent || "").slice(0, 380);
          const lines = [tCopy("briefHead", idx)];
          if (g) lines.push(`- ${tCopy("briefGoal", idx)}: ${g}`);
          if (lu) lines.push(`- ${tCopy("briefLatest", idx)}: ${lu}`);
          if (la) lines.push(`- ${tCopy("briefLatest", idx)}: ${la}`);
          if (focusText) lines.push(`- ${tCopy("briefNext", idx)}: ${redactText(focusText).slice(0, 220)}`);
          lines.push("", tCopy("briefTail", idx));
          return lines.join("\n").slice(0, 1200);
        };
        const findNewConvTrigger = () => safe(() => {
          const pm = /[?&]project=([^&#]+)/.exec(String(win?.location?.search || "")), pid = pm ? decodeURIComponent(pm[1]) : "";
          const links = qa(doc, "a[href]").filter(isClickable);
          if (pid) {
            const ex = links.find((a) => {
              const h = String(ga(a, "href") || "");
              return h === `/?project=${pid}` || h.endsWith(`/?project=${pid}`);
            });
            if (ex) return ex;
          }
          for (const sel of ['[data-testid="new-conversation-button"]', '[data-testid="app-icon-new-conversation-button"]']) {
            const hit = qa(doc, sel).find(isClickable);
            if (hit) return hit;
          }
          const ariaHit = qa(doc, "button[aria-label]").find((b) => isClickable(b) && /new\s+(?:conversation|chat)/i.test(String(ga(b, "aria-label") || "")));
          if (ariaHit) return ariaHit;
          return links.find((a) => String(ga(a, "href") || "") === "/") || null;
        }) || null;
        const clearPendingBrief = () => {
          if (clearFillTimer) {
            clearTimeout(clearFillTimer);
            clearFillTimer = null;
          }
          if (storage) safe(() => storage.removeItem(PENDING_CLEAR_KEY));
        };
        const consumePendingBrief = (expectedTxId = 0) => {
          if (!storage || destroyed || !cfg.enabled) return false;
          return Boolean(safe(() => {
            const raw = storage.getItem(PENDING_CLEAR_KEY);
            if (!raw) return false;
            const p = JSON.parse(raw);
            if (expectedTxId && p?.txId !== expectedTxId) return false;
            if (!p?.prompt || nowFn() - Number(p.at || 0) > 3e4) {
              storage.removeItem(PENDING_CLEAR_KEY);
              return false;
            }
            const curCid = detectCascadeId();
            if (p.fromCid && p.fromCid !== "default-session" && curCid === p.fromCid) return false;
            if (p.hadBubbles && curCid === "default-session" && countConvBubbles() > 0) return false;
            if (!findComposer() || readDraft().length > 0) return false;
            if (writeComposer(p.prompt, { allowEmptyOnly: true }).ok) {
              storage.removeItem(PENDING_CLEAR_KEY);
              return true;
            }
            return false;
          }));
        };
        const triggerCleanRestart = ({ mode = "keep", focus = "" } = {}) => {
          if (destroyed || !cfg.enabled) return { ok: false };
          clearPendingBrief();
          const txId = ++clearTxSeq;
          const fromCid = detectCascadeId(), hadBubbles = countConvBubbles() > 0;
          const prompt = mode === "blank" ? "" : buildCleanBrief(focus);
          if (typeof options.onNavigateNewConversation === "function") options.onNavigateNewConversation({ fromCid, hadBubbles, mode, prompt });
          else {
            const trg = findNewConvTrigger();
            if (trg?.click) trg.click();
            else return { ok: false, reason: "no-new-conv-link", prompt };
          }
          if (prompt) {
            if (storage) safe(() => storage.setItem(PENDING_CLEAR_KEY, JSON.stringify({ txId, fromCid, hadBubbles, prompt, at: nowFn() })));
            let tries = 0;
            const retryMs = numOpt(options.clearRetryMs, 10, 350);
            const retry = () => {
              clearFillTimer = null;
              if (destroyed || !cfg.enabled || txId !== clearTxSeq) {
                clearPendingBrief();
                return;
              }
              if (consumePendingBrief(txId)) return;
              if (++tries < 12) {
                clearFillTimer = setTimeout(retry, retryMs);
                clearFillTimer?.unref?.();
              } else clearPendingBrief();
            };
            clearFillTimer = setTimeout(retry, numOpt(options.clearInitialDelayMs, 10, 400));
            clearFillTimer?.unref?.();
          }
          return { ok: true, mode, prompt };
        };
        const detachCardSection = () => {
          safe(() => uiState.cardSectionEl?.remove?.());
          safe(() => uiState.cardStyleEl?.remove?.());
          uiState.cardSectionEl = uiState.cardStyleEl = uiState.activeCardRoot = null;
        };
        const persistThreshold = (nextVal) => {
          const norm = normTh(nextVal);
          cfg.threshold = norm;
          const cid = lastSnapshot?.cascadeId || detectCascadeId();
          if (cid) {
            canceledSessions.delete(cid);
            snoozedSessions.delete(cid);
          }
          safe(() => win?.__agPrismSetting?.(JSON.stringify({ key: "compactThreshold", value: norm })));
          safe(() => {
            const st = (win?.__agPrism || G?.__agPrism)?.getState?.();
            if (st?.cfg) st.cfg.compactThreshold = norm;
          });
          renderCardSection();
          void evaluateNow();
        };
        const renderCardSection = () => {
          const api = shieldApi();
          if (!api?.renderCardSection) {
            detachCardSection();
            return false;
          }
          return api.renderCardSection({
            doc,
            win,
            cfg,
            state: uiState,
            isDestroyed: () => destroyed,
            getPulseHost,
            detachCardSection,
            triggerCleanRestart,
            persistThreshold
          });
        };
        const sampleSnapshot = async () => {
          const cid = detectCascadeId(), streaming = isStreaming(), draft = readDraft(), pendingApproval = hasPendingApproval();
          if (typeof options.getContextSnapshot === "function") {
            const c = await options.getContextSnapshot({ cascadeId: cid });
            if (c && Number.isFinite(c.usedFraction)) {
              return {
                cascadeId: c.cascadeId || cid,
                usedPct: Math.round(Math.max(0, c.usedFraction) * 100),
                compactedCount: Number(c.compactedCount) || 0,
                streaming: c.streaming !== void 0 ? Boolean(c.streaming) : streaming,
                draft: c.draft !== void 0 ? String(c.draft) : draft,
                pendingApproval: c.pendingApproval !== void 0 ? Boolean(c.pendingApproval) : pendingApproval
              };
            }
            if (options.authoritativeSnapshot) return null;
          }
          const bridge = win?.__agPrismMetricsBridge;
          if (bridge && typeof bridge.getMetrics === "function") {
            try {
              const payload = await Promise.race([Promise.resolve(bridge.getMetrics({ conversationId: cid, force: false })), new Promise((r) => setTimeout(() => r(null), 1500))]);
              const pCid = String(payload?.conversationId || payload?.cascadeId || payload?.speed?.conversationId || "").trim().toLowerCase();
              const frac = payload?.speed?.context?.usedFraction ?? payload?.context?.usedFraction;
              if ((!pCid || !GUID_RE.test(cid) || pCid === cid) && Number.isFinite(frac)) {
                const comp = payload?.compactedAtStepIndices || payload?.speed?.compactedAtStepIndices;
                return { cascadeId: cid, usedPct: Math.round(Math.max(0, frac) * 100), compactedCount: Array.isArray(comp) ? comp.length : 0, streaming, draft, pendingApproval };
              }
            } catch {
            }
          }
          const pm = /(\d+(?:\.\d+)?)\s*%/.exec(getPulseHost()?.shadowRoot?.getElementById?.("context-percent")?.textContent || "");
          return pm ? { cascadeId: cid, usedPct: Math.round(Number(pm[1])), compactedCount: 0, streaming, draft, pendingApproval } : null;
        };
        const evaluateNow = async () => {
          if (destroyed || !cfg.enabled || isHibernated()) return lastSnapshot;
          renderCardSection();
          consumePendingBrief();
          const mySeq = ++sampleSeq;
          const snap = await sampleSnapshot();
          if (mySeq !== sampleSeq || destroyed || !cfg.enabled || isHibernated()) return lastSnapshot;
          const prevCid = lastSnapshot?.cascadeId || "";
          lastSnapshot = snap;
          if (prevCid && snap?.cascadeId && snap.cascadeId !== prevCid) {
            releaseShield();
            stopCountdown();
          }
          if (!snap || cfg.threshold === "off") {
            blockedReason = "";
            stopCountdown();
            return snap;
          }
          const th = Number(cfg.threshold), sess = getSess(snap.cascadeId), isLow = snap.usedPct <= th - 10;
          sess.lowDropStreak = isLow ? sess.lowDropStreak + 1 : 0;
          if (snap.compactedCount > sess.lastCompactedCount || isLow && sess.lowDropStreak >= 2) {
            sess.lastCompactedCount = Math.max(sess.lastCompactedCount, snap.compactedCount);
            sess.autoSentAtPct = null;
            sess.lowDropStreak = 0;
            canceledSessions.delete(snap.cascadeId);
            snoozedSessions.delete(snap.cascadeId);
          }
          const blocker = getSafetyBlocker(snap);
          if (blocker) {
            blockedReason = blocker;
            stopCountdown();
            return snap;
          }
          blockedReason = "";
          const snoozeUntil = snoozedSessions.get(snap.cascadeId) || 0;
          if (snoozeUntil && nowFn() < snoozeUntil) {
            stopCountdown();
            return snap;
          }
          if (snoozeUntil && nowFn() >= snoozeUntil) snoozedSessions.delete(snap.cascadeId);
          const inCooldown = Boolean(sess.lastAutoSentAtMs && nowFn() - sess.lastAutoSentAtMs < AUTO_SEND_COOLDOWN_MS);
          if (snap.usedPct < th || sess.autoSentAtPct !== null || inCooldown || canceledSessions.has(snap.cascadeId)) {
            stopCountdown();
            return snap;
          }
          startCountdown(snap);
          return snap;
        };
        const onScrollAct = () => {
          if (!destroyed) lastUserScrollAtMs = nowFn();
        };
        const onDocKeyDown = (ev) => {
          if (destroyed || !cfg.enabled || !ev) return;
          if (isNavScrollKey(ev.key) && !isEditableTarget(ev.target)) {
            lastUserScrollAtMs = nowFn();
            return;
          }
          if (ev.key === "Enter" && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !ev.isComposing) {
            const ed = findComposer();
            if (ed && (ev.target === ed || ed.contains?.(ev.target))) {
              const parsed = parseClearCommand(readDraft());
              if (parsed) {
                ev.preventDefault?.();
                ev.stopPropagation?.();
                ev.stopImmediatePropagation?.();
                writeComposer("", { allowEmptyOnly: false });
                triggerCleanRestart(parsed);
              }
            }
          }
        };
        const onDocInput = (ev) => {
          if (!cdState && !cdTimer) return;
          const ed = findComposer();
          if (ed && (ev?.target === ed || ed.contains?.(ev?.target)) && readDraft().length > 0) {
            blockedReason = "draft-present";
            stopCountdown();
          }
        };
        const onWinBlur = () => {
          blurred = true;
          stopPoll();
          stopCountdown();
        };
        const onWinFocus = () => {
          blurred = false;
          void evaluateNow();
          startPoll();
        };
        const onVisChange = () => {
          if (doc?.hidden) {
            stopPoll();
            stopCountdown();
          } else {
            blurred = false;
            void evaluateNow();
            startPoll();
          }
        };
        addL(doc, "wheel", onScrollAct, { passive: true, capture: true });
        addL(doc, "touchmove", onScrollAct, { passive: true, capture: true });
        addL(doc, "keydown", onDocKeyDown, true);
        addL(doc, "input", onDocInput, true);
        addL(win, "blur", onWinBlur);
        addL(win, "focus", onWinFocus);
        addL(doc, "visibilitychange", onVisChange);
        const unsubDomBus = () => {
          if (domBusUnsub) {
            safe(domBusUnsub);
            domBusUnsub = null;
          }
        };
        const subDomBus = () => {
          if (destroyed || !cfg.enabled || options.autoObserve === false || domBusUnsub) return;
          const bus = win?.__agPrismDomBus || G?.__agPrismDomBus || win?.__agDomBus || G?.__agDomBus;
          if (!bus || typeof bus.subscribe !== "function") return;
          domBusUnsub = bus.subscribe("context-guard", () => {
            if (destroyed || !cfg.enabled || isHibernated()) return;
            renderCardSection();
            if (cdState && getSafetyBlocker()) {
              blockedReason = getSafetyBlocker();
              stopCountdown();
            }
          }, {
            doc,
            win,
            priority: "low",
            throttleMs: 120,
            ignoreEditor: true,
            observeOptions: { childList: true, subtree: true },
            filter: (m) => {
              if (destroyed || !cfg.enabled || isHibernated() || m?.type !== "childList") return false;
              if (!cdState && uiState.cardSectionEl && uiState.cardSectionEl.isConnected !== false) return false;
              const tg = m.target;
              if (tg && (tg.hasAttribute?.("data-ag-prism-cg-owned") || tg.closest?.('[data-ag-prism-cg-owned="1"]'))) return false;
              if (!cdState && tg && (typeof bus.isEditorChildListTarget === "function" ? bus.isEditorChildListTarget(tg) : isEditableTarget(tg))) return false;
              return true;
            }
          });
        };
        const stopPoll = () => {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        };
        const startPoll = () => {
          stopPoll();
          if (destroyed || !cfg.enabled || options.autoPoll === false || isHibernated()) return;
          pollTimer = setInterval(() => {
            if (destroyed || !cfg.enabled || isHibernated()) {
              stopPoll();
              stopCountdown();
              return;
            }
            void evaluateNow();
          }, numOpt(options.pollIntervalMs, 500, 3e3));
          pollTimer?.unref?.();
        };
        const sync = (next = {}) => {
          if (destroyed) return;
          if (next.enabled !== void 0) cfg.enabled = Boolean(next.enabled);
          if (next.compactThreshold !== void 0) cfg.threshold = normTh(next.compactThreshold);
          if (next.lang !== void 0) cfg.lang = String(next.lang || "auto");
          if (!cfg.enabled) {
            stopPoll();
            stopCountdown();
            cancelActiveCompactTx(true);
            clearPendingBrief();
            releaseShield();
            detachCardSection();
            unsubDomBus();
            return;
          }
          renderCardSection();
          subDomBus();
          startPoll();
          if (cdState) renderCountdownBanner();
          if (options.autoPoll !== false) void evaluateNow();
        };
        const destroy = () => {
          if (destroyed) return;
          destroyed = true;
          stopPoll();
          stopCountdown();
          cancelActiveCompactTx(true);
          clearPendingBrief();
          for (const t of slashTimers) safe(() => clearTimeout(t));
          slashTimers.clear();
          releaseShield();
          detachCardSection();
          unsubDomBus();
          while (listeners.length) safe(() => listeners.pop()());
          sessionState.clear();
          canceledSessions.clear();
          snoozedSessions.clear();
          safe(() => {
            if (win && win[OWNER_KEY] === OWNER_TAG) delete win[OWNER_KEY];
          });
        };
        const getDebugState = () => {
          const cid = lastSnapshot?.cascadeId || detectCascadeId();
          const snoozeUntil = cid && snoozedSessions.get(cid) || 0;
          return {
            destroyed,
            enabled: cfg.enabled,
            threshold: cfg.threshold,
            lang: cfg.lang,
            cardMounted: Boolean(uiState.cardSectionEl && uiState.cardSectionEl.isConnected !== false),
            domBusSubscribed: Boolean(domBusUnsub),
            countdownActive: Boolean(cdState),
            countdownRemainingSec: cdState ? Math.max(0, Math.ceil((cdState.dueAtMs - nowFn()) / 1e3)) : 0,
            snoozedUntilMs: snoozeUntil > nowFn() ? snoozeUntil : 0,
            scrollShieldActive: Boolean(activeShield?.active),
            blockedReason,
            lastSnapshot: lastSnapshot ? { ...lastSnapshot } : null
          };
        };
        if (cfg.enabled) {
          renderCardSection();
          subDomBus();
          startPoll();
          if (options.autoPoll !== false) void evaluateNow();
        }
        return { sync, evaluateNow, triggerSilentCompact, triggerCleanRestart, cancelCountdown, snoozeCountdown, hasPendingApproval, renderCardSection, getDebugState, destroy };
      }
      return { THRESHOLDS, COPY: G.__agPrismContextGuardI18n?.COPY || shieldApi()?.FALLBACK_COPY || {}, parseClearCommand, redactText, createContextGuardController };
    });
  }
});

// src/theme/client/runtime/adaptation-upstream/context-guard-i18n.cjs
var require_context_guard_i18n = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/context-guard-i18n.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      const api = factory();
      if (root) root.__agPrismContextGuardI18n = api;
      if (typeof window !== "undefined" && window && window !== root) window.__agPrismContextGuardI18n = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      const LOCALE_MAP = Object.freeze({
        "zh-cn": 0,
        "zh-sg": 0,
        zh: 0,
        "zh-tw": 1,
        "zh-hk": 1,
        "zh-mo": 1,
        "zh-hant": 1,
        en: 2,
        ja: 3,
        ko: 4,
        es: 5,
        fr: 6,
        de: 7,
        tr: 8
      });
      const COPY = Object.freeze({
        title: [
          "\u81EA\u52A8\u538B\u7F29",
          "\u81EA\u52D5\u58D3\u7E2E",
          "Auto-Compact",
          "\u81EA\u52D5\u5727\u7E2E",
          "\uC790\uB3D9 \uC555\uCD95",
          "Autocompactar",
          "Auto-compaction",
          "Auto-Kompakt",
          "Oto Sikistir"
        ],
        titleTip: [
          "\u8FBE\u5230\u9608\u503C\u540E\u5012\u8BA1\u65F6\u53EF\u6253\u65AD /compact\uFF0C\u5E76\u9501\u4F4F\u9605\u8BFB\u4F4D\u7F6E",
          "\u9054\u5230\u95BE\u503C\u5F8C\u5012\u6578\u8A08\u6642\u53EF\u4E2D\u65B7 /compact\uFF0C\u4E26\u9396\u4F4F\u95B1\u8B80\u4F4D\u7F6E",
          "Runs interruptible countdown before /compact while pinning scroll",
          "\u95BE\u5024\u5230\u9054\u5F8C\u306B\u4E2D\u65AD\u53EF\u80FD\u306A\u30AB\u30A6\u30F3\u30C8\u30C0\u30A6\u30F3\u3067\u95B2\u89A7\u4F4D\u7F6E\u3092\u4FDD\u3061 /compact",
          "\uC784\uACC4\uCE58 \uB3C4\uB2EC \uC2DC \uC911\uB2E8 \uAC00\uB2A5\uD55C \uCE74\uC6B4\uD2B8\uB2E4\uC6B4 \uD6C4 \uC77D\uAE30 \uC704\uCE58 \uACE0\uC815 /compact",
          "Cuenta regresiva interrumpible antes de /compact fijando lectura",
          "Compte a rebours interruptible avant /compact sans perdre la lecture",
          "Unterbrechbarer Countdown vor /compact mit Lesepositionsschutz",
          "Okuma konumunu koruyarak kesilebilir geri sayim ile /compact"
        ],
        off: ["\u5173\u95ED", "\u95DC\u9589", "Off", "\u30AA\u30D5", "\uB044\uAE30", "Apagado", "Desactive", "Aus", "Kapali"],
        clearBtn: [
          "\u8F7B\u91CF\u91CD\u5F00",
          "\u8F15\u91CF\u91CD\u958B",
          "Clean Restart",
          "\u8EFD\u91CF\u30EA\u30B9\u30BF\u30FC\u30C8",
          "\uAC00\uBCCD\uAC8C \uC7AC\uC2DC\uC791",
          "Reinicio limpio",
          "Reprise legere",
          "Neustart",
          "Temiz Baslat"
        ],
        clearTip: [
          "\u5E26\u8131\u654F\u8981\u70B9\u540C\u9879\u76EE\u5F00 0% \u65B0\u4F1A\u8BDD\uFF08\u6216\u6572 /clear\uFF09",
          "\u5E36\u812B\u654F\u8981\u9EDE\u540C\u5C08\u6848\u958B 0% \u65B0\u6703\u8A71\uFF08\u6216\u6572 /clear\uFF09",
          "Fresh 0% same-project session with redacted brief (/clear)",
          "\u540C\u30D7\u30ED\u30B8\u30A7\u30AF\u30C8\u3067\u8981\u7D04\u5F15\u7D99\u304E 0% \u65B0\u898F\u4F1A\u8A71 (/clear)",
          "\uAC19\uC740 \uD504\uB85C\uC81D\uD2B8 \uBBFC\uAC10\uC815\uBCF4 \uC81C\uAC70 \uC694\uC57D 0% \uC0C8 \uB300\uD654 (/clear)",
          "Nueva sesion 0% en el mismo proyecto con resumen (/clear)",
          "Nouvelle session 0% meme projet avec resume (/clear)",
          "Neue 0%-Sitzung im selben Projekt mit Kurzfassung (/clear)",
          "Ayni projede temiz ozetle %0 yeni oturum (/clear)"
        ],
        briefHead: [
          "\u3010\u8F7B\u91CF\u91CD\u5F00\u3011",
          "\u3010\u8F15\u91CF\u91CD\u958B\u3011",
          "[Clean Restart]",
          "\u3010\u8EFD\u91CF\u518D\u958B\u3011",
          "[\uC7AC\uC2DC\uC791 \uC694\uC57D]",
          "[Reinicio]",
          "[Reprise]",
          "[Neustart]",
          "[Temiz Ozet]"
        ],
        briefGoal: ["\u76EE\u6807", "\u76EE\u6A19", "Goal", "\u76EE\u6A19", "\uBAA9\uD45C", "Objetivo", "Objectif", "Ziel", "Hedef"],
        briefLatest: ["\u8FDB\u5C55", "\u9032\u5C55", "Latest", "\u6700\u65B0", "\uCD5C\uADFC", "Ultimo", "Dernier", "Stand", "Son"],
        briefNext: ["\u7126\u70B9", "\u7126\u9EDE", "Next", "\u7126\u70B9", "\uCD08\uC810", "Foco", "Focus", "Fokus", "Odak"],
        briefTail: [
          "\u8BF7\u76F4\u63A5\u7EE7\u7EED\u3002",
          "\u8ACB\u76F4\u63A5\u7E7C\u7E8C\u3002",
          "Continue directly.",
          "\u305D\u306E\u307E\u307E\u7D9A\u884C\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          "\uBC14\uB85C \uC774\uC5B4\uC11C \uC9C4\uD589\uD574 \uC8FC\uC138\uC694.",
          "Continua.",
          "Continuez.",
          "Bitte fortfahren.",
          "Devam edin."
        ],
        countdownPrefix: [
          "\u4E0A\u4E0B\u6587\u5DF2\u8FBE",
          "\u4E0A\u4E0B\u6587\u5DF2\u9054",
          "Context at",
          "\u30B3\u30F3\u30C6\u30AD\u30B9\u30C8\u5230\u9054",
          "\uCEE8\uD14D\uC2A4\uD2B8 \uB3C4\uB2EC",
          "Contexto al",
          "Contexte a",
          "Kontext bei",
          "Baglam"
        ],
        countdownSuffix: [
          "\u79D2\u540E\u81EA\u52A8 /compact",
          "\u79D2\u5F8C\u81EA\u52D5 /compact",
          "s until /compact",
          "\u79D2\u5F8C\u306B\u81EA\u52D5 /compact",
          "\uCD08 \uD6C4 \uC790\uB3D9 /compact",
          "s para /compact",
          "s avant /compact",
          "s bis /compact",
          "sn sonra /compact"
        ],
        cancelBtn: ["\u53D6\u6D88", "\u53D6\u6D88", "Cancel", "\u30AD\u30E3\u30F3\u30BB\u30EB", "\uCDE8\uC18C", "Cancelar", "Annuler", "Abbrechen", "Iptal"],
        snoozeBtn: [
          "\u5EF6\u8FDF 2 \u5206\u949F",
          "\u5EF6\u9072 2 \u5206\u9418",
          "Snooze 2m",
          "2\u5206\u5EF6\u671F",
          "2\uBD84 \uC5F0\uAE30",
          "Posponer 2m",
          "Reporter 2m",
          "2m schieben",
          "2dk ertele"
        ],
        compactNowBtn: [
          "\u7ACB\u5373\u538B\u7F29",
          "\u7ACB\u5373\u58D3\u7E2E",
          "Compact now",
          "\u4ECA\u3059\u3050\u5727\u7E2E",
          "\uC9C0\uAE08 \uC555\uCD95",
          "Compactar ya",
          "Compacter",
          "Jetzt kompakt",
          "Simdi sikistir"
        ]
      });
      function resolveLocaleIdx(rawLang, doc, win) {
        const raw = String(
          (rawLang && rawLang !== "auto" ? rawLang : "") || doc?.documentElement?.getAttribute?.("data-ag-cs-lang") || doc?.documentElement?.getAttribute?.("data-ag-prism-lang") || win?.navigator?.language || "en"
        ).trim().toLowerCase().replace(/_/g, "-");
        if (Object.prototype.hasOwnProperty.call(LOCALE_MAP, raw)) return LOCALE_MAP[raw];
        if (/^zh-(tw|hk|mo|hant)/.test(raw)) return 1;
        if (/^zh|^yue/.test(raw)) return 0;
        const base = raw.split("-")[0];
        return Object.prototype.hasOwnProperty.call(LOCALE_MAP, base) ? LOCALE_MAP[base] : 2;
      }
      function getCopyText(key, idx) {
        const row = COPY[key];
        if (!row) return "";
        return row[idx] !== void 0 ? row[idx] : row[2] || "";
      }
      return Object.freeze({ LOCALE_MAP, COPY, resolveLocaleIdx, getCopyText });
    });
  }
});

// src/theme/client/runtime/adaptation-upstream/prompt-enhancer-panel.cjs
var require_prompt_enhancer_panel = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/prompt-enhancer-panel.cjs"(exports, module2) {
    "use strict";
    (function(root) {
      "use strict";
      const G = root || (typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null);
      if (!G) return;
      const SVG_NS = "http://www.w3.org/2000/svg";
      const NO_TR_KEYS = ["translate:no", "data-no-translate:true", "data-ag-localization-skip:true", "data-agy-no-translate:true", "data-antigravity-zh-skip:1", "data-ag-no-i18n:", "data-ag-owned:1", "data-ag-prism-pe-owned:1"];
      const ENHANCER_CSS = [
        ".ag-pe-ctl,.ag-pe-c,.ag-pe-bg{--b1:var(--ag-cs-border-1,rgba(128,128,128,.28));--b2:var(--ag-cs-border-2,rgba(128,128,128,.46));--pbg:var(--ag-cs-pill-bg,rgba(128,128,128,.08));--hv:var(--secondary,rgba(128,128,128,.16))}",
        ".ag-pe-ctl,.ag-pe-c{display:inline-flex;align-items:center;gap:6px;margin-left:6px;vertical-align:middle;z-index:4}.ag-pe-ctl.is-float,.ag-pe-c.is-f{position:absolute;right:10px;bottom:8px;margin-left:0}",
        ".ag-pe-btn,.ag-pe-rst,.ag-pe-act,.ag-pe-b,.ag-pe-r{display:inline-flex;align-items:center;gap:5px;border-radius:7px;border:1px solid var(--b1);background:var(--pbg);color:var(--foreground,inherit);font:500 12px/1 inherit;cursor:pointer;transition:background-color 140ms ease,border-color 140ms ease,opacity 140ms ease}",
        ".ag-pe-btn,.ag-pe-rst,.ag-pe-b,.ag-pe-r{height:26px;padding:0 9px}.ag-pe-act{height:30px;padding:0 12px;border-radius:8px;font-size:12.5px}",
        '.ag-pe-btn:hover,.ag-pe-rst:hover,.ag-pe-act:hover,.ag-pe-b:hover,.ag-pe-r:hover{border-color:var(--b2);background:var(--hv)}.ag-pe-act.is-pri{border-color:rgba(99,102,241,.55);background:rgba(99,102,241,.24)}.ag-pe-btn[data-loading="1"],.ag-pe-b[data-loading="1"]{opacity:.86}',
        ".ag-pe-rst[hidden],.ag-pe-st[hidden],.ag-pe-ntc[hidden],.ag-pe-r[hidden],.ag-pe-s[hidden]{display:none!important}",
        ".ag-pe-st,.ag-pe-s{max-width:260px;font-size:11.5px;line-height:1.3;color:var(--muted-foreground,rgba(128,128,128,.9));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
        '.ag-pe-st[data-tone="warn"],.ag-pe-s[data-tone="warn"]{color:#e5a00d}.ag-pe-st[data-tone="error"],.ag-pe-s[data-tone="error"]{color:#ef4444}.ag-pe-st[data-tone="ok"],.ag-pe-s[data-tone="ok"]{color:#22c55e}',
        ".ag-pe-bg{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(8,10,16,.48);backdrop-filter:blur(10px)}",
        ".ag-pe-dlg{width:min(680px,92vw);max-height:82vh;display:flex;flex-direction:column;border-radius:14px;border:1px solid var(--b2);background:var(--background,#14161c);color:var(--foreground,#f2f4f8);box-shadow:0 18px 48px rgba(0,0,0,.42);overflow:hidden}",
        ".ag-pe-hd,.ag-pe-ft{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:12px 16px}.ag-pe-hd{border-bottom:1px solid var(--b1)}.ag-pe-ft{flex-wrap:wrap;border-top:1px solid var(--b1)}.ag-pe-ttl{margin:0;font-size:14px;font-weight:600}",
        ".ag-pe-cls{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer}.ag-pe-cls:hover{background:var(--hv)}",
        ".ag-pe-ntc{margin:10px 16px 0;padding:8px 10px;border-radius:8px;border:1px solid rgba(229,160,13,.42);background:rgba(229,160,13,.12);font-size:12px;line-height:1.45}",
        ".ag-pe-tabs{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 16px 0}.ag-pe-tgrp,.ag-pe-acts{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap}",
        '.ag-pe-tab{padding:5px 10px;border-radius:7px;border:1px solid var(--b1);background:transparent;color:inherit;font-size:12px;font-weight:500;cursor:pointer}.ag-pe-tab[aria-selected="true"]{background:var(--hv);border-color:var(--b2)}',
        ".ag-pe-meta{font-size:11.5px;color:var(--muted-foreground,rgba(128,128,128,.88))}.ag-pe-bd{padding:12px 16px;overflow:auto;flex:1 1 auto}",
        ".ag-pe-pre,.ag-pe-ed{width:100%;min-height:160px;max-height:46vh;margin:0;padding:12px;box-sizing:border-box;border-radius:10px;border:1px solid var(--b1);background:var(--pbg);color:inherit;font:400 13px/1.55 inherit;white-space:pre-wrap;word-break:break-word;overflow:auto;resize:vertical}",
        'html[data-ag-cs-perf-mode="performance"] .ag-pe-bg,html[data-ag-cs-motion="off"] .ag-pe-bg{backdrop-filter:none!important}',
        'html[data-ag-cs-motion="off"] .ag-pe-btn,html[data-ag-cs-motion="off"] .ag-pe-rst,html[data-ag-cs-motion="off"] .ag-pe-act,html[data-ag-cs-motion="off"] .ag-pe-b,html[data-ag-cs-motion="off"] .ag-pe-r{transition:none!important}'
      ].join("\n");
      const T = (fn) => {
        try {
          return fn();
        } catch {
        }
      };
      const isFn = (v) => typeof v === "function";
      const isStr = (v) => typeof v === "string";
      function sanitizeEnhancedText(raw) {
        if (!isStr(raw)) return "";
        let text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
        if (!text) return "";
        const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```$/.exec(text);
        if (m && !m[1].includes("\n```")) text = m[1].trim();
        return text;
      }
      function setHidden(el, hide) {
        if (!el) return;
        el.hidden = Boolean(hide);
        hide ? el.setAttribute?.("hidden", "") : el.removeAttribute?.("hidden");
      }
      function markOwned(el) {
        if (isFn(el?.setAttribute)) {
          for (let i = 0; i < NO_TR_KEYS.length; i++) {
            const idx = NO_TR_KEYS[i].indexOf(":");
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
            if (k === "type" && tag === "button") n.type = v;
            else n.setAttribute(k, v);
          }
        }
        if (isStr(text)) n.textContent = text;
        return n;
      }
      function createSvgIcon(doc, kind) {
        if (!isFn(doc?.createElementNS)) return null;
        return T(() => {
          const svg = doc.createElementNS(SVG_NS, "svg");
          const a = { viewBox: "0 0 16 16", width: "13", height: "13", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
          for (const [k, v] of Object.entries(a)) svg.setAttribute(k, v);
          const p = doc.createElementNS(SVG_NS, "path");
          p.setAttribute("d", kind === "restore" ? "M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6.5M3.5 6.5L6 4M3.5 6.5L6 9" : kind === "close" ? "M4 4l8 8M12 4l-8 8" : "M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z");
          svg.appendChild(p);
          return svg;
        }) || null;
      }
      function createPanel(ctx) {
        const {
          doc,
          win,
          entry,
          data,
          getLabels,
          getPanelState,
          setPanelState,
          isDestroyed,
          closePanel,
          trackListener,
          panelCleanups,
          applyEnhancedToEntry,
          triggerEnhancement
        } = ctx;
        closePanel();
        if (isDestroyed() || !ctx.isEnabled() || !doc.body && !doc.documentElement) return null;
        const l = getLabels();
        const st = { entry, original: String(data.original || ""), enhanced: String(data.enhanced || ""), tab: "enhanced", editing: false, notice: String(data.notice || ""), copyTimer: null, backdropEl: null };
        const backdrop = markOwned(mkEl(doc, "div", "ag-pe-bg", { "data-testid": "prism-prompt-enhancer-panel-backdrop" }));
        const panel = markOwned(mkEl(doc, "div", "ag-pe-dlg", { role: "dialog", "aria-modal": "true", "data-testid": "prism-prompt-enhancer-panel" }));
        const head = mkEl(doc, "div", "ag-pe-hd"), titleEl = mkEl(doc, "h3", "ag-pe-ttl", null, l.panelTitle);
        const closeBtn = mkEl(doc, "button", "ag-pe-cls", { type: "button", "data-testid": "prism-prompt-enhancer-close", "aria-label": l.close, title: l.close });
        const closeIcon = createSvgIcon(doc, "close");
        closeIcon ? closeBtn.appendChild(closeIcon) : closeBtn.textContent = "x";
        head.appendChild(titleEl);
        head.appendChild(closeBtn);
        const noticeEl = mkEl(doc, "div", "ag-pe-ntc", { "data-testid": "prism-prompt-enhancer-notice" }, st.notice);
        setHidden(noticeEl, !st.notice);
        const tabsRow = mkEl(doc, "div", "ag-pe-tabs"), tabGroup = mkEl(doc, "div", "ag-pe-tgrp", { role: "tablist" }), metaEl = mkEl(doc, "span", "ag-pe-meta");
        const tabEnh = mkEl(doc, "button", "ag-pe-tab", { type: "button", role: "tab", "data-testid": "prism-prompt-enhancer-tab-enhanced" }, l.tabEnhanced);
        const tabOrig = mkEl(doc, "button", "ag-pe-tab", { type: "button", role: "tab", "data-testid": "prism-prompt-enhancer-tab-original" }, l.tabOriginal);
        tabGroup.appendChild(tabEnh);
        tabGroup.appendChild(tabOrig);
        tabsRow.appendChild(tabGroup);
        tabsRow.appendChild(metaEl);
        const body = mkEl(doc, "div", "ag-pe-bd");
        const preEl = mkEl(doc, "pre", "ag-pe-pre", { "data-testid": "prism-prompt-enhancer-content" });
        const editEl = mkEl(doc, "textarea", "ag-pe-ed", { "data-testid": "prism-prompt-enhancer-edit-input" });
        setHidden(editEl, true);
        body.appendChild(preEl);
        body.appendChild(editEl);
        const foot = mkEl(doc, "div", "ag-pe-ft"), leftActs = mkEl(doc, "div", "ag-pe-acts"), rightActs = mkEl(doc, "div", "ag-pe-acts"), btns = {};
        for (const [k, pri, host] of [["copy", 0, leftActs], ["edit", 0, leftActs], ["retry", 0, leftActs], ["cancel", 0, rightActs], ["replace", 1, rightActs]]) {
          btns[k] = mkEl(doc, "button", pri ? "ag-pe-act is-pri" : "ag-pe-act", { type: "button", "data-testid": `prism-prompt-enhancer-${k}` }, l[k]);
          host.appendChild(btns[k]);
        }
        foot.appendChild(leftActs);
        foot.appendChild(rightActs);
        for (const part of [head, noticeEl, tabsRow, body, foot]) panel.appendChild(part);
        backdrop.appendChild(panel);
        const renderBody = () => {
          const tx = getLabels(), isOrig = st.tab === "original", txt = isOrig ? st.original : st.enhanced;
          tabEnh.setAttribute("aria-selected", isOrig ? "false" : "true");
          tabOrig.setAttribute("aria-selected", isOrig ? "true" : "false");
          metaEl.textContent = `${txt.length} ${tx.charCount}`;
          if (st.editing && !isOrig) {
            setHidden(preEl, true);
            setHidden(editEl, false);
            editEl.value = st.enhanced;
            btns.edit.textContent = tx.doneEdit;
          } else {
            st.editing = false;
            setHidden(editEl, true);
            setHidden(preEl, false);
            preEl.textContent = txt;
            btns.edit.textContent = tx.edit;
          }
          btns.edit.disabled = isOrig;
        };
        const onBackdropClick = (ev) => {
          if (ev.target === backdrop) closePanel();
        };
        const onCloseClick = () => {
          closePanel();
        };
        const onTabEnhClick = () => {
          st.tab = "enhanced";
          renderBody();
        };
        const onTabOrigClick = () => {
          if (st.editing) st.enhanced = editEl.value;
          st.tab = "original";
          st.editing = false;
          renderBody();
        };
        const onEditInput = () => {
          st.enhanced = editEl.value;
          metaEl.textContent = `${st.enhanced.length} ${getLabels().charCount}`;
        };
        const onEditClick = () => {
          if (st.tab === "enhanced") {
            if (st.editing) st.enhanced = editEl.value;
            st.editing = !st.editing;
            renderBody();
          }
        };
        const onCopyClick = () => {
          if (st.editing) st.enhanced = editEl.value;
          const nav = win?.navigator || (typeof navigator !== "undefined" ? navigator : null);
          if (isFn(nav?.clipboard?.writeText)) void Promise.resolve(nav.clipboard.writeText(st.tab === "original" ? st.original : st.enhanced)).catch(() => {
          });
          btns.copy.textContent = getLabels().copied;
          if (st.copyTimer) clearTimeout(st.copyTimer);
          st.copyTimer = setTimeout(() => {
            st.copyTimer = null;
            if (!isDestroyed() && getPanelState() === st) btns.copy.textContent = getLabels().copy;
          }, 1600);
          st.copyTimer?.unref?.();
        };
        const onRetryClick = () => {
          const te = st.entry;
          closePanel();
          void triggerEnhancement({ entry: te, preview: true });
        };
        const onReplaceClick = () => {
          if (st.editing) st.enhanced = editEl.value;
          const finalText = sanitizeEnhancedText(st.enhanced) || st.enhanced, te = st.entry, orig = st.original;
          closePanel();
          applyEnhancedToEntry(te, orig, finalText, { force: true });
        };
        for (const [el, ev, fn] of [
          [backdrop, "click", onBackdropClick],
          [closeBtn, "click", onCloseClick],
          [btns.cancel, "click", onCloseClick],
          [tabEnh, "click", onTabEnhClick],
          [tabOrig, "click", onTabOrigClick],
          [editEl, "input", onEditInput],
          [btns.edit, "click", onEditClick],
          [btns.copy, "click", onCopyClick],
          [btns.retry, "click", onRetryClick],
          [btns.replace, "click", onReplaceClick]
        ]) trackListener(panelCleanups, el, ev, fn);
        st.backdropEl = backdrop;
        st.renderLabels = () => {
          const tx = getLabels();
          titleEl.textContent = tx.panelTitle;
          closeBtn.setAttribute("aria-label", tx.close);
          closeBtn.setAttribute("title", tx.close);
          tabEnh.textContent = tx.tabEnhanced;
          tabOrig.textContent = tx.tabOriginal;
          for (const k of ["copy", "retry", "cancel", "replace"]) btns[k].textContent = tx[k];
          renderBody();
        };
        renderBody();
        (doc.body || doc.documentElement).appendChild(backdrop);
        setPanelState(st);
        return panel;
      }
      const api = Object.freeze({
        ENHANCER_CSS,
        createPanel,
        sanitizeEnhancedText,
        setHidden,
        markOwned,
        mkEl,
        createSvgIcon
      });
      G.__agPrismPromptEnhancerPanelFactory = api;
      if (typeof window !== "undefined" && window && window !== G) window.__agPrismPromptEnhancerPanelFactory = api;
      if (typeof module2 === "object" && module2.exports) module2.exports = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports);
  }
});

// src/theme/client/runtime/adaptation-upstream/prompt-enhancer-client.cjs
var require_prompt_enhancer_client = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/prompt-enhancer-client.cjs"(exports, module2) {
    "use strict";
    (function(root) {
      "use strict";
      const G = root || (typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null);
      if (!G) return;
      const MAX_REQUEST_CHARS = 1e4, UNDO_STORAGE_KEY = "agPrism.promptEnhancer.undo.v1";
      const UNDO_TTL_MS = 15 * 60 * 1e3, MAX_UNDO_ENTRIES = 24, DEFAULT_RPC_TIMEOUT_MS = 65e3, MSG_DURATION_MS = 4500;
      const STYLE_ID = "ag-prism-prompt-enhancer-css", HTML_ATTR = "data-ag-prism-prompt-enhancer";
      const BINDING_NAME = "__agPrismPromptEnhancerCall", SVG_NS = "http://www.w3.org/2000/svg", TID = "prism-prompt-enhancer-";
      const ROOT_SEL = '[data-composer-card],[data-testid="agent-input-box"],[data-testid="composer-editor"],.surface-composer';
      const ED_SEL = '[data-lexical-editor="true"],[contenteditable="true"],textarea,div[role="textbox"][contenteditable="true"]';
      const FOOT_SEL = '[data-slot="conversation.input.left"],[data-ag-cs-composer-footer],.agy-composer-footer,[data-testid="composer-footer"],[data-testid="agent-input-footer"],[data-testid="input-box-bottom-toolbar"]';
      const VIEW_SEL = '[data-conversation-content],[data-testid="conversation-view"],[data-cascade-id],.agy-conversation,[data-testid="chat-panel"]';
      const TURN_SEL = '[data-message-prose],[data-testid="user-message-content"],[data-testid="user-message-bubble"],[data-testid="planner-response-text"],[data-testid="agent-response"]';
      const EXCL_SEL = `[data-testid="${TID}panel"],[data-side-panel-focus-scope="true"],[data-testid="side-question-panel"],[data-testid="subagent-tab-conversation"]`;
      const NO_TR = { translate: "no", "data-no-translate": "true", "data-ag-localization-skip": "true", "data-agy-no-translate": "true", "data-antigravity-zh-skip": "1", "data-ag-no-i18n": "", "data-ag-owned": "1", "data-ag-prism-pe-owned": "1" };
      const FALLBACK_LABELS = Object.freeze({
        button: "Enhance",
        buttonTitle: "Enhance prompt",
        loading: "Enhancing...",
        cancel: "Cancel",
        panelTitle: "Prompt Preview",
        close: "Close",
        tabOriginal: "Original",
        tabEnhanced: "Enhanced",
        copy: "Copy",
        copied: "Copied",
        edit: "Edit",
        doneEdit: "Done",
        retry: "Retry",
        replace: "Replace",
        preview: "Preview",
        restore: "Restore",
        restoreTitle: "Restore original draft",
        restored: "Original draft restored",
        restoreConflict: "Draft edited manually; restore skipped.",
        replaced: "Replaced with enhanced prompt",
        emptyInput: "Enter a prompt first.",
        tooLong: "Input exceeds 10,000 characters; original draft preserved intact.",
        replaceConflict: "Draft changed while waiting; new draft preserved.",
        tokenWarning: "Protected tokens may have changed. Review in preview before replacing.",
        langWarning: "Output language differs from original prompt. Review in preview before replacing.",
        bridgeOffline: "Service offline.",
        failed: "Enhancement failed.",
        cancelled: "Cancelled.",
        charCount: "chars"
      });
      const loadPanelApi = () => G.__agPrismPromptEnhancerPanelFactory || (typeof require === "function" ? T(() => require_prompt_enhancer_panel()) : null) || null;
      const getEnhancerCss = () => loadPanelApi()?.ENHANCER_CSS || "";
      const T = (fn) => {
        try {
          return fn();
        } catch {
        }
      }, isFn = (v) => typeof v === "function", isStr = (v) => typeof v === "string";
      const normCmp = (v) => isStr(v) ? v.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n") : "", sameEditorText = (a, b) => normCmp(a) === normCmp(b);
      function sanitizeEnhancedText(raw) {
        if (!isStr(raw)) return "";
        const s = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trim();
        if (!s) return "";
        const m = /^```[a-zA-Z0-9_-]*[ \t]*\n([\s\S]*?)\n```$/.exec(s);
        return m && !m[1].includes("\n```") ? m[1].trim() : s;
      }
      function setAttrs(el, map) {
        if (!el || !map || !isFn(el.setAttribute)) return el;
        for (const [k, v] of Object.entries(map)) {
          if (k === "type" && el.tagName === "BUTTON") el.type = v;
          else el.setAttribute(k, v);
        }
        return el;
      }
      const setHidden = (el, hide) => {
        if (el) {
          el.hidden = Boolean(hide);
          hide ? el.setAttribute?.("hidden", "") : el.removeAttribute?.("hidden");
        }
      };
      const markOwned = (el) => setAttrs(el, NO_TR);
      const mkEl = (doc, tag, cls, attrs, text) => {
        const n = doc.createElement(tag);
        if (cls) n.className = cls;
        if (attrs) setAttrs(n, attrs);
        if (isStr(text)) n.textContent = text;
        return n;
      };
      const appendAll = (p, list) => {
        for (let i = 0; i < list.length; i++) if (list[i]) p.appendChild(list[i]);
        return p;
      };
      function isOwnNode(n) {
        if (!n || n.nodeType !== 1) return false;
        return n.id === STYLE_ID || Boolean(n.hasAttribute?.("data-ag-prism-pe-owned")) || String(n.getAttribute?.("data-testid") || "").startsWith(TID) || Boolean(n.closest?.('[data-ag-prism-pe-owned="1"]'));
      }
      function createSvgIcon(doc, kind) {
        if (!isFn(doc?.createElementNS)) return null;
        return T(() => {
          const svg = setAttrs(doc.createElementNS(SVG_NS, "svg"), { viewBox: "0 0 16 16", width: "13", height: "13", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" });
          const p = doc.createElementNS(SVG_NS, "path");
          p.setAttribute("d", kind === "restore" ? "M3.5 6.5H10a3.5 3.5 0 1 1 0 7H6.5M3.5 6.5L6 4M3.5 6.5L6 9" : kind === "close" ? "M4 4l8 8M12 4l-8 8" : "M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z");
          svg.appendChild(p);
          return svg;
        }) || null;
      }
      function createBridge(win) {
        let seq = 0, disposed = false;
        const pending = /* @__PURE__ */ new Map();
        const resolve = (id, res) => {
          const e = pending.get(Number(id));
          if (!e) return false;
          pending.delete(Number(id));
          clearTimeout(e.timer);
          e.resolve(res);
          return true;
        };
        const call = (action, payload, timeoutMs) => {
          if (disposed) return Promise.resolve({ ok: false, reason: "bridge-disposed" });
          const fn = win && isFn(win[BINDING_NAME]) ? win[BINDING_NAME] : G[BINDING_NAME];
          if (!isFn(fn)) return Promise.resolve({ ok: false, reason: "bridge-offline" });
          const id = ++seq, ms = typeof timeoutMs === "number" && timeoutMs > 0 ? timeoutMs : DEFAULT_RPC_TIMEOUT_MS;
          return new Promise((resFn) => {
            const timer = setTimeout(() => {
              pending.delete(id);
              resFn({ ok: false, reason: "rpc-timeout" });
            }, ms);
            timer?.unref?.();
            pending.set(id, { resolve: resFn, timer });
            try {
              fn(JSON.stringify({ id, action, payload: payload || {} }));
            } catch (err) {
              clearTimeout(timer);
              pending.delete(id);
              resFn({ ok: false, reason: "rpc-throw", error: String(err?.message || err) });
            }
          });
        };
        const clearPending = (reason = "cancelled") => {
          for (const [, e] of pending.entries()) {
            clearTimeout(e.timer);
            T(() => e.resolve({ ok: false, reason }));
          }
          pending.clear();
        };
        const dispose = () => {
          disposed = true;
          clearPending("bridge-disposed");
        };
        return { call, resolve, clearPending, dispose, isDisposed: () => disposed };
      }
      function isVisibleNode(el) {
        if (!el || el.hidden === true || el.isConnected === false) return false;
        const st = el.style;
        if (st && (st.display === "none" || st.visibility === "hidden" || st.opacity === "0")) return false;
        return !el.closest?.("[hidden],.hidden") && (!isFn(el.checkVisibility) || el.checkVisibility());
      }
      const isExcluded = (el) => Boolean(el?.closest?.(EXCL_SEL));
      const readEditor = (ed) => !ed ? "" : isStr(ed.value) ? ed.value : isStr(ed.__lexicalTextContent) ? ed.__lexicalTextContent : isStr(ed.innerText) ? ed.innerText.replace(/\u00a0/g, " ") : String(ed.textContent || "").replace(/\u00a0/g, "");
      function writeEditor(doc, win, ed, text) {
        if (!ed || !isStr(text)) return false;
        T(() => ed.focus?.());
        if (isStr(ed.value)) {
          ed.value = text;
          T(() => {
            ed.selectionStart = ed.selectionEnd = text.length;
          });
          T(() => {
            const Ev = win?.Event || (typeof Event !== "undefined" ? Event : null);
            isFn(Ev) && ed.dispatchEvent?.(new Ev("input", { bubbles: true }));
          });
          return true;
        }
        const selAll = () => T(() => {
          const sel = isFn(doc?.getSelection) ? doc.getSelection() : isFn(win?.getSelection) ? win.getSelection() : null;
          if (!isFn(doc?.createRange) || !isFn(sel?.removeAllRanges) || !isFn(sel?.addRange)) return false;
          const r = doc.createRange();
          r.selectNodeContents(ed);
          sel.removeAllRanges();
          sel.addRange(r);
          return true;
        });
        if (T(() => {
          const lex = ed.__lexicalEditor;
          if (!lex?._commands || !isFn(lex.dispatchCommand)) return false;
          let sCmd, rCmd, iCmd;
          for (const cmd of lex._commands.keys()) {
            if (cmd?.type === "SELECT_ALL_COMMAND") sCmd = cmd;
            else if (cmd?.type === "REMOVE_TEXT_COMMAND") rCmd = cmd;
            else if (cmd?.type === "CONTROLLED_TEXT_INSERTION_COMMAND") iCmd = cmd;
          }
          if (!iCmd) return false;
          T(() => lex.focus?.());
          selAll();
          let handled;
          const run = () => {
            if (sCmd) lex.dispatchCommand(sCmd, void 0);
            if (rCmd) lex.dispatchCommand(rCmd, void 0);
            handled = lex.dispatchCommand(iCmd, text);
          };
          if (isFn(lex.update)) lex.update(run, { discrete: true });
          else run();
          return handled !== false && sameEditorText(readEditor(ed), text);
        })) return true;
        if (T(() => {
          if (!isFn(doc?.execCommand) || !selAll()) return false;
          T(() => doc.execCommand("selectAll", false));
          return Boolean(doc.execCommand("insertText", false, text));
        })) return true;
        return Boolean(T(() => {
          ed.textContent = text;
          if ("__lexicalTextContent" in ed) T(() => {
            ed.__lexicalTextContent = text;
          });
          const Ev = win?.InputEvent || win?.Event || (typeof InputEvent !== "undefined" ? InputEvent : typeof Event !== "undefined" ? Event : null);
          isFn(Ev) && ed.dispatchEvent?.(new Ev("input", { bubbles: true, data: text, inputType: "insertReplacementText" }));
          return true;
        }));
      }
      function resolveCascadeId(doc, rootEl, edEl) {
        const pick = (el) => String(el?.getAttribute?.("data-cascade-id") || "").trim();
        const near = (el) => el ? pick(el) || pick(el.closest?.("[data-cascade-id]")) : "";
        return near(edEl) || near(rootEl) || pick(doc?.querySelector?.("[data-cascade-id]")) || "default-main";
      }
      const CTX_EXCL_SEL = '[data-message-type="reasoning"],[data-testid*="reasoning"],[data-testid*="tool"],[hidden],[inert]';
      const CTX_STREAM_SEL = '[aria-busy="true"],[data-is-streaming="true"],[data-streaming="true"],[data-message-status="in_progress"],[data-status="streaming"]';
      const compactCtx = (s, max = 1200) => s.length <= max ? s : `${s.slice(0, 480).trimEnd()}
...
${s.slice(-(max - 485)).trimStart()}`;
      function extractContext(doc, rootEl, limit) {
        if (!doc || !limit || limit <= 0) return [];
        const view = rootEl?.closest?.(VIEW_SEL) || doc.querySelector?.(VIEW_SEL);
        if (!isFn(view?.querySelectorAll)) return [];
        const nodes = Array.from(view.querySelectorAll(TURN_SEL)).filter(
          (n) => !isExcluded(n) && !n.closest?.(CTX_EXCL_SEL) && !n.matches?.(CTX_STREAM_SEL) && !n.querySelector?.(CTX_STREAM_SEL)
        );
        const items = [];
        for (const el of nodes.slice(-24)) {
          const txt = String(el.textContent || "").replace(/\s+/g, " ").trim();
          if (!txt) continue;
          const tid = String(el.getAttribute?.("data-testid") || "");
          const isUser = tid.startsWith("user-") || Boolean(el.closest?.('[data-testid="user-message"],[data-message-role="user"],[data-role="user"]'));
          items.push({ role: isUser ? "user" : "assistant", text: compactCtx(txt) });
        }
        const rounds = [];
        let uBuf = [], aLast = "";
        const flush = () => {
          if (uBuf.length && aLast) rounds.push({ u: uBuf.join("\n"), a: aLast });
          uBuf = [];
          aLast = "";
        };
        for (const it of items) {
          if (it.role === "user") {
            if (aLast) flush();
            uBuf.push(it.text);
          } else if (uBuf.length) aLast = it.text;
        }
        flush();
        return rounds.length ? rounds.slice(-limit).flatMap((r) => [{ role: "user", text: compactCtx(r.u) }, { role: "assistant", text: compactCtx(r.a) }]) : items.slice(-limit);
      }
      function normalizeConfig(next, prev) {
        const base = prev || { enabled: false, lang: "auto", includeRecentContext: false, recentContextCount: 1, profileId: "", model: "" };
        if (!next || typeof next !== "object") return { ...base };
        let enabled = base.enabled;
        if (typeof next.enabled === "boolean") enabled = next.enabled;
        else if (next.promptEnhancer !== void 0) enabled = next.promptEnhancer === "on" || next.promptEnhancer === true;
        const cnt = Number(next.recentContextCount);
        return {
          enabled,
          lang: isStr(next.lang) ? next.lang : isStr(next.language) ? next.language : base.lang,
          includeRecentContext: typeof next.includeRecentContext === "boolean" ? next.includeRecentContext : base.includeRecentContext,
          recentContextCount: Number.isFinite(cnt) ? Math.max(0, Math.min(12, Math.round(cnt))) : base.recentContextCount,
          profileId: isStr(next.profileId) ? next.profileId : base.profileId,
          model: isStr(next.model) ? next.model : isStr(next.modelOverride) ? next.modelOverride : base.model
        };
      }
      function createRuntime(env = {}) {
        const win = env.window || env.win || G, doc = env.document || env.doc || win?.document || null;
        if (!doc) return null;
        const resolveCascadeId2 = () => env.getSessionId?.() || "native-session";
        const readEditor2 = (ed) => env.readDraft ? env.readDraft(ed) : String(ed?.innerText || ed?.textContent || "");
        const writeEditor2 = (d, w, ed, text) => env.writeDraft ? env.writeDraft(ed, text) : false;
        const nowMs = isFn(env.now) ? env.now : () => isFn(win?.Date?.now) ? win.Date.now() : Date.now();
        const ownedBridge = !env.bridge && !isFn(env.call) ? createBridge(win) : null;
        if (ownedBridge) for (const tg of [win, G]) T(() => {
          tg.__agPrismPromptEnhancerBridge = ownedBridge;
          tg.__agPrismPromptEnhancerResolve = ownedBridge.resolve;
        });
        const callBridge = (a, p, ms) => isFn(env.bridge?.call) ? Promise.resolve(env.bridge.call(a, p, ms)) : isFn(env.call) ? Promise.resolve(env.call(a, p, ms)) : ownedBridge.call(a, p, ms);
        let destroyed = false, active = false, initialized = false, reqSeq = 0;
        let activeReq = null, domBusUnsub = null, activeListeners = 0, panelState = null;
        let cfg = normalizeConfig(env.config || null, null);
        const entries = /* @__PURE__ */ new Map(), undoMap = /* @__PURE__ */ new Map(), globalCleanups = [], panelCleanups = [];
        function trackListener(bucket, target, event, handler, options) {
          if (!Array.isArray(bucket) || !isFn(target?.addEventListener) || !isFn(handler)) return () => {
          };
          target.addEventListener(event, handler, options);
          activeListeners += 1;
          let removed = false;
          const off = () => {
            if (removed) return;
            removed = true;
            activeListeners = Math.max(0, activeListeners - 1);
            T(() => target.removeEventListener?.(event, handler, options));
          };
          bucket.push(off);
          return off;
        }
        const flushBucket = (b) => {
          while (b.length) T(b.pop());
        };
        const getLabels = () => {
          const i18n = env.i18n || win?.__agPrismPromptEnhancerI18n || G.__agPrismPromptEnhancerI18n || null;
          return isFn(i18n?.getClientText) && T(() => i18n.getClientText(cfg.lang, doc)) || FALLBACK_LABELS;
        };
        const getStorage = () => env.sessionStorage || T(() => win?.sessionStorage || null) || null;
        const isFresh = (at, now) => Number.isFinite(at) && now - at <= UNDO_TTL_MS && at - now <= 6e4;
        function readUndoStore() {
          const st = getStorage();
          if (!isFn(st?.getItem)) return {};
          return T(() => {
            const parsed = JSON.parse(st.getItem(UNDO_STORAGE_KEY) || "null");
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
            const now = nowMs(), out = {};
            for (const [cid, r] of Object.entries(parsed)) {
              const at = Number(r?.at);
              if (isStr(r?.original) && isStr(r?.enhanced) && isFresh(at, now)) out[cid] = { original: r.original, enhanced: r.enhanced, at };
            }
            return out;
          }) || {};
        }
        function writeUndoStore(store) {
          const st = getStorage();
          if (isFn(st?.setItem)) T(() => {
            const pairs = Object.entries(store || {}).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, MAX_UNDO_ENTRIES);
            pairs.length ? st.setItem(UNDO_STORAGE_KEY, JSON.stringify(Object.fromEntries(pairs))) : st.removeItem?.(UNDO_STORAGE_KEY);
          });
        }
        const clearUndoStorage = () => {
          T(() => getStorage()?.removeItem?.(UNDO_STORAGE_KEY));
        };
        function saveUndo(cid, original, enhanced) {
          if (!cid) return;
          const rec = { original, enhanced, at: nowMs() };
          undoMap.set(cid, rec);
          while (undoMap.size > MAX_UNDO_ENTRIES) undoMap.delete(undoMap.keys().next().value);
          const store = readUndoStore();
          store[cid] = rec;
          writeUndoStore(store);
        }
        function deleteUndo(cid) {
          if (!cid) return;
          undoMap.delete(cid);
          const store = readUndoStore();
          if (cid in store) {
            delete store[cid];
            writeUndoStore(store);
          }
        }
        function getUndo(cid) {
          if (!cid) return null;
          const now = nowMs(), mem = undoMap.get(cid);
          if (mem) {
            if (isFresh(mem.at, now)) return mem;
            undoMap.delete(cid);
          }
          const p = readUndoStore()[cid];
          if (p) {
            undoMap.set(cid, p);
            return p;
          }
          return null;
        }
        const clearTimer = (e) => {
          if (e?.msgTimer) {
            clearTimeout(e.msgTimer);
            e.msgTimer = null;
          }
        };
        function setStatus(e, text, tone, ms) {
          if (!e?.statusEl) return;
          clearTimer(e);
          if (!text) {
            e.statusEl.textContent = "";
            setHidden(e.statusEl, true);
            e.statusEl.removeAttribute?.("data-tone");
            return;
          }
          e.statusEl.textContent = text;
          setHidden(e.statusEl, false);
          tone ? e.statusEl.setAttribute("data-tone", tone) : e.statusEl.removeAttribute?.("data-tone");
          const dur = typeof ms === "number" ? ms : MSG_DURATION_MS;
          if (dur > 0) {
            e.msgTimer = setTimeout(() => {
              e.msgTimer = null;
              if (!destroyed && e.statusEl) {
                e.statusEl.textContent = "";
                setHidden(e.statusEl, true);
              }
            }, dur);
            e.msgTimer?.unref?.();
          }
        }
        const setRestoreVis = (e, vis) => {
          if (e?.restoreBtn) {
            setHidden(e.restoreBtn, !vis);
            if (vis) e.restoreBtn.disabled = false;
          }
        };
        function syncEntryBtn(e) {
          if (!e?.enhanceBtn) return;
          const l = getLabels(), ld = Boolean(activeReq && activeReq.root === e.root);
          setAttrs(e.enhanceBtn, { "data-loading": ld ? "1" : "0", "aria-busy": ld ? "true" : "false", title: ld ? l.cancel : l.buttonTitle, "aria-label": ld ? l.cancel : l.buttonTitle });
          if (e.enhanceLabelEl) e.enhanceLabelEl.textContent = ld ? l.loading : l.button;
          setAttrs(e.restoreBtn, { title: l.restoreTitle, "aria-label": l.restoreTitle });
          if (e.restoreLabelEl) e.restoreLabelEl.textContent = l.restore;
        }
        function hydrateUndo(e) {
          if (!e?.editor) return;
          const cid = resolveCascadeId2(doc, e.root, e.editor);
          e.cascadeId = cid;
          const hasMem = undoMap.has(cid), rec = getUndo(cid);
          if (!rec) {
            setRestoreVis(e, false);
            return;
          }
          if (sameEditorText(readEditor2(e.editor), rec.enhanced)) setRestoreVis(e, true);
          else if (!hasMem) {
            undoMap.delete(cid);
            setRestoreVis(e, false);
          }
        }
        function ensureStyle() {
          if (!destroyed && cfg.enabled && !doc.getElementById?.(STYLE_ID)) {
            (doc.head || doc.documentElement)?.appendChild(markOwned(mkEl(doc, "style", "", { id: STYLE_ID }, getEnhancerCss())));
          }
        }
        function closePanel() {
          flushBucket(panelCleanups);
          if (!panelState) return;
          if (panelState.copyTimer) {
            clearTimeout(panelState.copyTimer);
            panelState.copyTimer = null;
          }
          T(() => panelState.backdropEl?.remove());
          panelState = null;
        }
        function applyEnhanced(e, origSnap, enhanced, opts = {}) {
          if (!e?.editor) return { ok: false, reason: "no-editor" };
          if (env.canEnhance && !env.canEnhance()) {
            setStatus(e, env.unavailableMessage || "Finish editing reference chips before enhancing.", "warn");
            return { ok: false, reason: "structured-draft" };
          }
          const l = getLabels(), cur = readEditor2(e.editor);
          if (!opts.force && !sameEditorText(cur, origSnap)) {
            openPreviewPanel(e, { original: origSnap, enhanced, notice: l.replaceConflict, conflict: true });
            setStatus(e, l.replaceConflict, "warn", 6500);
            return { ok: false, conflict: true, reason: "draft-conflict" };
          }
          if (!writeEditor2(doc, win, e.editor, enhanced)) {
            setStatus(e, l.failed, "error");
            return { ok: false, reason: "write-failed" };
          }
          const cid = resolveCascadeId2(doc, e.root, e.editor);
          e.cascadeId = cid;
          saveUndo(cid, opts.force ? cur : origSnap, enhanced);
          setRestoreVis(e, true);
          setStatus(e, l.replaced, "ok");
          return { ok: true, cascadeId: cid, original: origSnap, enhanced };
        }
        function openPreviewPanel(entry, data) {
          const pApi = loadPanelApi();
          if (!pApi || !isFn(pApi.createPanel)) return null;
          return pApi.createPanel({
            doc,
            win,
            entry,
            data,
            getLabels,
            getPanelState: () => panelState,
            setPanelState: (s) => {
              panelState = s;
            },
            isDestroyed: () => destroyed,
            isEnabled: () => Boolean(cfg.enabled),
            closePanel,
            trackListener,
            panelCleanups,
            applyEnhancedToEntry: applyEnhanced,
            triggerEnhancement
          });
        }
        function cancelActiveRequest(reason) {
          if (!activeReq) return false;
          const req = activeReq;
          activeReq = null;
          req.cancelled = true;
          const e = entries.get(req.root);
          if (e) {
            syncEntryBtn(e);
            if (reason === "user-cancel") setStatus(e, getLabels().cancelled, "warn");
          }
          if (req.id) void callBridge("cancel", { requestId: req.id, reason: reason || "cancelled" }, 2500).catch(() => {
          });
          return true;
        }
        function removeMountedEntry(rootEl) {
          const e = entries.get(rootEl);
          if (!e) return false;
          if (activeReq?.root === rootEl) cancelActiveRequest("unmounted");
          if (panelState?.entry?.root === rootEl) closePanel();
          entries.delete(rootEl);
          clearTimer(e);
          flushBucket(e.cleanups);
          T(() => e.controlsEl?.remove());
          if (e.didSetPosition && e.root?.style) T(() => {
            e.root.style.position = e.prevInlinePosition;
          });
          return true;
        }
        function findEditorForRoot(r) {
          if (!r) return null;
          if (isFn(r.matches) && T(() => r.matches(ED_SEL))) return r;
          const list = r.querySelectorAll?.(ED_SEL) || [];
          for (let i = 0; i < list.length; i++) if (!isExcluded(list[i]) && isVisibleNode(list[i])) return list[i];
          return null;
        }
        function discoverPairs() {
          const pairs = [], seen = /* @__PURE__ */ new Set(), seenEditors = /* @__PURE__ */ new Set();
          if (!isFn(doc?.querySelectorAll)) return pairs;
          for (const r of doc.querySelectorAll(ROOT_SEL)) {
            if (!r || seen.has(r) || isExcluded(r) || !isVisibleNode(r)) continue;
            const ed = findEditorForRoot(r);
            if (ed && !seenEditors.has(ed)) {
              seen.add(r);
              seenEditors.add(ed);
              pairs.push({ root: r, editor: ed });
            }
          }
          if (!pairs.length) {
            for (const ed of doc.querySelectorAll(ED_SEL)) {
              if (!ed || seenEditors.has(ed) || isExcluded(ed) || isOwnNode(ed) || !isVisibleNode(ed)) continue;
              const r = ed.parentElement || ed;
              if (!seen.has(r)) {
                seen.add(r);
                seenEditors.add(ed);
                pairs.push({ root: r, editor: ed });
              }
            }
          }
          return pairs;
        }
        function mkIconBtn(cls, tid, kind) {
          const b = markOwned(mkEl(doc, "button", cls, { type: "button", "data-testid": `${TID}${tid}` })), lbl = doc.createElement("span");
          appendAll(b, [createSvgIcon(doc, kind), lbl]);
          return [b, lbl];
        }
        function mountEntry(rootEl, edEl) {
          const prev = entries.get(rootEl);
          if (prev) {
            prev.editor = edEl;
            if (prev.controlsEl && prev.controlsEl.isConnected !== false) {
              syncEntryBtn(prev);
              hydrateUndo(prev);
              return prev;
            }
            removeMountedEntry(rootEl);
          }
          const footer = rootEl.querySelector?.(FOOT_SEL) || null, host = footer || rootEl;
          let didSetPosition = false, prevInlinePosition = "";
          if (!footer && rootEl?.style) {
            prevInlinePosition = String(rootEl.style.position || "");
            const compPos = isFn(win.getComputedStyle) ? win.getComputedStyle(rootEl)?.position : "";
            if (!prevInlinePosition && (!compPos || compPos === "static")) {
              rootEl.style.position = "relative";
              didSetPosition = true;
            }
          }
          const [enhanceBtn, enhanceLabelEl] = mkIconBtn("ag-pe-b", "btn", "sparkle");
          const [restoreBtn, restoreLabelEl] = mkIconBtn("ag-pe-r", "restore", "restore");
          const statusEl = markOwned(mkEl(doc, "span", "ag-pe-s", { "data-testid": `${TID}status`, role: "status" }));
          setHidden(restoreBtn, true);
          setHidden(statusEl, true);
          const controls = appendAll(markOwned(mkEl(doc, "div", footer ? "ag-pe-c" : "ag-pe-c is-f", { "data-testid": `${TID}controls` })), [enhanceBtn, restoreBtn, statusEl]);
          host.appendChild(controls);
          const e = {
            root: rootEl,
            editor: edEl,
            controlsEl: controls,
            enhanceBtn,
            enhanceLabelEl,
            restoreBtn,
            restoreLabelEl,
            statusEl,
            didSetPosition,
            prevInlinePosition,
            cascadeId: resolveCascadeId2(doc, rootEl, edEl),
            msgTimer: null,
            cleanups: []
          };
          const onPreventFocusLoss = (ev) => {
            ev?.preventDefault?.();
          };
          const onEnhanceClick = (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            if (activeReq && activeReq.root === e.root) {
              cancelActiveRequest("user-cancel");
              return;
            }
            void triggerEnhancement({ entry: e });
          };
          const onRestoreClick = (ev) => {
            ev?.preventDefault?.();
            ev?.stopPropagation?.();
            restoreDraft({ entry: e });
          };
          trackListener(e.cleanups, enhanceBtn, "pointerdown", onPreventFocusLoss);
          trackListener(e.cleanups, enhanceBtn, "click", onEnhanceClick);
          trackListener(e.cleanups, restoreBtn, "pointerdown", onPreventFocusLoss);
          trackListener(e.cleanups, restoreBtn, "click", onRestoreClick);
          entries.set(rootEl, e);
          syncEntryBtn(e);
          hydrateUndo(e);
          return e;
        }
        function reconcile() {
          if (destroyed || !cfg.enabled) return;
          const pairs = discoverPairs(), live = new Set(pairs.map((p) => p.root));
          for (const r of [...entries.keys()]) if (!live.has(r) || r.isConnected === false) removeMountedEntry(r);
          for (let i = 0; i < pairs.length; i++) mountEntry(pairs[i].root, pairs[i].editor);
        }
        const refreshLabels = () => {
          for (const e of entries.values()) syncEntryBtn(e);
          panelState?.renderLabels?.();
        };
        const getDomBus = () => win?.__agPrismDomBus || win?.__agDomBus || G.__agPrismDomBus || null;
        const isEditorTarget = (t, bus) => {
          if (!t) return false;
          if (isFn(bus?.isEditorChildListTarget)) return bus.isEditorChildListTarget(t);
          const el = t.nodeType === 1 ? t : t.nodeType === 3 ? t.parentElement || t.parentNode : null;
          if (!el || el.nodeType !== 1) return false;
          const tg = el.tagName;
          return tg === "TEXTAREA" || tg === "INPUT" || el.isContentEditable === true || el.getAttribute?.("contenteditable") === "true" || el.getAttribute?.("data-lexical-editor") === "true" || Boolean(el.closest?.('[contenteditable="true"],[data-lexical-editor="true"]'));
        };
        const isRelevantMutation = (m, bus) => {
          if (destroyed || !cfg.enabled || !m || m.type && m.type !== "childList") return false;
          const tg = m.target;
          if (!tg || isOwnNode(tg) || isEditorTarget(tg, bus)) return false;
          const add = m.addedNodes || [], rem = m.removedNodes || [];
          if (!add.length && !rem.length) return true;
          for (let i = 0; i < add.length; i++) if (!isOwnNode(add[i])) return true;
          for (let i = 0; i < rem.length; i++) if (!isOwnNode(rem[i])) return true;
          return false;
        };
        function onDomMutations(muts) {
          if (destroyed || !cfg.enabled) return;
          const domBus = getDomBus();
          if (Array.isArray(muts) && muts.length && !muts.some((m) => isRelevantMutation(m, domBus))) return;
          reconcile();
        }
        function subscribeDom() {
          if (domBusUnsub || destroyed) return;
          const domBus = getDomBus(), obsOpts = { childList: true, subtree: true };
          if (isFn(domBus?.subscribe)) {
            domBusUnsub = domBus.subscribe("prompt-enhancer-dom", onDomMutations, {
              doc,
              win,
              priority: "low",
              throttleMs: 120,
              ignoreEditor: true,
              observeOptions: obsOpts,
              filter: (m) => isRelevantMutation(m, domBus)
            });
            return;
          }
          const MO = win?.MutationObserver || G.MutationObserver || null, target = doc.documentElement || doc.body;
          if (isFn(MO) && target) {
            const fb = new MO(onDomMutations);
            fb.observe(target, obsOpts);
            domBusUnsub = function disconnectFallbackObserver() {
              T(() => fb.disconnect());
            };
          }
        }
        const unsubscribeDom = () => {
          if (domBusUnsub) {
            const u = domBusUnsub;
            domBusUnsub = null;
            T(u);
          }
        };
        function onGlobalKeyDown(ev) {
          if (destroyed || !cfg.enabled || !ev || ev.key !== "Escape") return;
          if (panelState) {
            ev.preventDefault?.();
            closePanel();
          } else if (activeReq) cancelActiveRequest("user-cancel");
        }
        function activate() {
          if (destroyed || active) return;
          active = true;
          ensureStyle();
          doc.documentElement?.setAttribute?.(HTML_ATTR, "on");
          trackListener(globalCleanups, doc, "keydown", onGlobalKeyDown, true);
          subscribeDom();
          reconcile();
        }
        function deactivate(opts = {}) {
          active = false;
          cancelActiveRequest("deactivated");
          ownedBridge?.clearPending?.("deactivated");
          closePanel();
          unsubscribeDom();
          for (const r of [...entries.keys()]) removeMountedEntry(r);
          flushBucket(globalCleanups);
          undoMap.clear();
          if (!opts || opts.preserveUndo !== true) clearUndoStorage();
          T(() => doc.getElementById?.(STYLE_ID)?.remove());
          T(() => doc.querySelectorAll?.(`[data-testid^="${TID}"]`).forEach((n) => n.remove()));
          T(() => doc.documentElement?.removeAttribute(HTML_ATTR));
        }
        function resolveTarget(t) {
          if (t && entries.has(t)) return entries.get(t);
          if (t?.entry && entries.has(t.entry.root)) return t.entry;
          if (t?.root && entries.has(t.root)) return entries.get(t.root);
          if (t?.editor) {
            for (const e of entries.values()) if (e.editor === t.editor) return e;
          }
          if (isStr(t?.cascadeId)) {
            for (const e of entries.values()) if (e.cascadeId === t.cascadeId) return e;
          }
          reconcile();
          return entries.values().next().value || null;
        }
        async function triggerEnhancement(opts = {}) {
          if (destroyed || !cfg.enabled) return { ok: false, reason: "disabled" };
          const e = resolveTarget(opts);
          if (!e?.editor) return { ok: false, reason: "no-editor" };
          const l = getLabels(), rawText = readEditor2(e.editor);
          if (!rawText.trim()) {
            setStatus(e, l.emptyInput, "warn");
            return { ok: false, reason: "empty-input" };
          }
          if (rawText.length > MAX_REQUEST_CHARS) {
            setStatus(e, l.tooLong, "warn", 6500);
            return { ok: false, reason: "too-long", maxChars: MAX_REQUEST_CHARS, length: rawText.length };
          }
          if (activeReq) cancelActiveRequest("superseded");
          const cascadeId = resolveCascadeId2(doc, e.root, e.editor);
          e.cascadeId = cascadeId;
          const reqId = `pe_${++reqSeq}_${nowMs().toString(36)}`;
          const reqState = { id: reqId, root: e.root, editor: e.editor, cascadeId, original: rawText, editorSnapshot: rawText, cancelled: false };
          activeReq = reqState;
          syncEntryBtn(e);
          setStatus(e, "", "");
          const recentContext = cfg.includeRecentContext && cfg.recentContextCount > 0 ? extractContext(doc, e.root, cfg.recentContextCount) : [];
          const res = await callBridge("enhance", {
            requestId: reqId,
            cascadeId,
            prompt: rawText,
            lang: cfg.lang,
            profileId: cfg.profileId,
            model: cfg.model,
            includeRecentContext: Boolean(cfg.includeRecentContext),
            recentContextCount: cfg.recentContextCount,
            recentContext
          }, DEFAULT_RPC_TIMEOUT_MS);
          const liveEntry = entries.get(reqState.root);
          const sameIdentity = Boolean(liveEntry === e && e.editor === reqState.editor && reqState.root?.isConnected !== false && reqState.editor?.isConnected !== false && resolveCascadeId2(doc, e.root, e.editor) === reqState.cascadeId);
          if (destroyed || !cfg.enabled || reqState.cancelled || activeReq !== reqState || !sameIdentity) {
            if (activeReq === reqState) activeReq = null;
            if (liveEntry) syncEntryBtn(liveEntry);
            return { ok: false, cancelled: true, reason: sameIdentity ? "cancelled" : "session-changed" };
          }
          activeReq = null;
          syncEntryBtn(e);
          if (!res?.ok) {
            const msg = res?.reason === "bridge-offline" ? l.bridgeOffline : res?.error || l.failed;
            setStatus(e, msg, "error");
            return { ok: false, reason: res?.reason || "enhance-failed", error: msg };
          }
          const enhanced = sanitizeEnhancedText(res.enhanced || res.text || res.result || "");
          if (!enhanced) {
            setStatus(e, l.failed, "error");
            return { ok: false, reason: "empty-result" };
          }
          if (!sameEditorText(readEditor2(e.editor), reqState.editorSnapshot)) {
            openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: l.replaceConflict, conflict: true });
            setStatus(e, l.replaceConflict, "warn", 6500);
            return { ok: false, conflict: true, reason: "draft-conflict", original: reqState.editorSnapshot, enhanced };
          }
          const warnNotice = res.warning === "language-mismatch" ? l.langWarning : res.tokensPreserved === false || res.warning === "missing-tokens" ? l.tokenWarning : "";
          if (warnNotice) {
            openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: warnNotice });
            setStatus(e, warnNotice, "warn", 6500);
            return { ok: true, preview: true, warning: res.warning || "missing-tokens", original: reqState.editorSnapshot, enhanced };
          }
          if (opts?.preview === true) {
            openPreviewPanel(e, { original: reqState.editorSnapshot, enhanced, notice: "" });
            return { ok: true, preview: true, original: reqState.editorSnapshot, enhanced };
          }
          return applyEnhanced(e, reqState.editorSnapshot, enhanced, { force: false });
        }
        function restoreDraft(opts = {}) {
          if (destroyed || !cfg.enabled) return { ok: false, reason: "disabled" };
          const e = resolveTarget(opts);
          if (!e?.editor) return { ok: false, reason: "no-editor" };
          const l = getLabels(), cid = resolveCascadeId2(doc, e.root, e.editor);
          e.cascadeId = cid;
          const rec = getUndo(cid);
          if (!rec) {
            setRestoreVis(e, false);
            return { ok: false, reason: "no-undo-record" };
          }
          const cur = readEditor2(e.editor);
          if (!opts.force && !sameEditorText(cur, rec.enhanced)) {
            setStatus(e, l.restoreConflict, "warn", 6e3);
            return { ok: false, reason: "draft-modified", currentText: cur, expectedEnhanced: rec.enhanced };
          }
          if (!writeEditor2(doc, win, e.editor, rec.original)) {
            setStatus(e, l.failed, "error");
            return { ok: false, reason: "write-failed" };
          }
          deleteUndo(cid);
          setRestoreVis(e, false);
          setStatus(e, l.restored, "ok");
          return { ok: true, cascadeId: cid, restored: rec.original };
        }
        const reconcileActive = () => {
          if (!active) activate();
          else {
            ensureStyle();
            subscribeDom();
            reconcile();
          }
          refreshLabels();
        };
        function applyConfig(nextCfg) {
          if (destroyed) return getDebugState();
          const wasOn = cfg.enabled;
          cfg = normalizeConfig(nextCfg, cfg);
          initialized = true;
          if (cfg.enabled) reconcileActive();
          else if (wasOn || active) deactivate();
          return getDebugState();
        }
        function sync(nextCfg) {
          if (destroyed) return getDebugState();
          if (nextCfg && typeof nextCfg === "object") return applyConfig(nextCfg);
          if (cfg.enabled) reconcileActive();
          else if (active) deactivate();
          return getDebugState();
        }
        async function refresh() {
          if (destroyed) return { ok: false, reason: "destroyed" };
          const res = await callBridge("get-config", {}, 6e3);
          if (destroyed) return { ok: false, reason: "destroyed" };
          if (res?.ok) {
            const nextCfg = res.config && typeof res.config === "object" ? { ...res.config, ...typeof res.enabled === "boolean" ? { enabled: res.enabled } : null } : res;
            applyConfig(nextCfg);
          } else if (cfg.enabled) sync();
          return res;
        }
        const getDebugState = () => ({
          destroyed,
          active,
          loading: Boolean(activeReq),
          enabled: Boolean(cfg.enabled),
          initialized,
          domBusSubscribed: Boolean(domBusUnsub),
          entryCount: entries.size,
          activeListeners
        });
        function destroy(opts) {
          if (!destroyed) {
            destroyed = true;
            deactivate(opts);
            ownedBridge?.dispose();
          }
        }
        if (cfg.enabled) {
          initialized = true;
          activate();
        }
        return { applyConfig, sync, refresh, triggerEnhancement, restoreDraft, getDebugState, destroy };
      }
      G.__agPrismPromptEnhancerFactory = createRuntime;
      if (typeof window !== "undefined" && window && window !== G) window.__agPrismPromptEnhancerFactory = createRuntime;
      if (typeof module2 === "object" && module2.exports) module2.exports = { createRuntime, sanitizeEnhancedText, MAX_REQUEST_CHARS };
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports);
  }
});

// src/theme/client/runtime/adaptation-upstream/prompt-enhancer-i18n.cjs
var require_prompt_enhancer_i18n = __commonJS({
  "src/theme/client/runtime/adaptation-upstream/prompt-enhancer-i18n.cjs"(exports, module2) {
    "use strict";
    (function(root) {
      "use strict";
      const G = root || (typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : null);
      if (!G) return;
      const CLIENT_TEXT = Object.freeze({
        "zh-CN": Object.freeze({
          button: "\u4F18\u5316",
          buttonTitle: "\u4F18\u5316\u5F53\u524D\u63D0\u793A\u8BCD",
          loading: "\u4F18\u5316\u4E2D...",
          cancel: "\u53D6\u6D88",
          panelTitle: "\u63D0\u793A\u8BCD\u4F18\u5316\u9884\u89C8",
          close: "\u5173\u95ED",
          tabOriginal: "\u539F\u6587",
          tabEnhanced: "\u4F18\u5316\u7ED3\u679C",
          copy: "\u590D\u5236",
          copied: "\u5DF2\u590D\u5236",
          edit: "\u7F16\u8F91",
          doneEdit: "\u5B8C\u6210\u7F16\u8F91",
          retry: "\u91CD\u8BD5",
          replace: "\u66FF\u6362",
          preview: "\u9884\u89C8",
          restore: "\u8FD8\u539F",
          restoreTitle: "\u4E00\u952E\u8FD8\u539F\u4F18\u5316\u524D\u7684\u539F\u59CB\u8349\u7A3F",
          restored: "\u5DF2\u8FD8\u539F\u539F\u59CB\u8349\u7A3F",
          restoreConflict: "\u8349\u7A3F\u5DF2\u88AB\u624B\u52A8\u4FEE\u6539\uFF0C\u5DF2\u8DF3\u8FC7\u81EA\u52A8\u8FD8\u539F\u4EE5\u4FDD\u62A4\u5F53\u524D\u5185\u5BB9\u3002",
          replaced: "\u5DF2\u66FF\u6362\u4E3A\u4F18\u5316\u7ED3\u679C",
          emptyInput: "\u8BF7\u5148\u8F93\u5165\u63D0\u793A\u8BCD\u5185\u5BB9\u3002",
          tooLong: "\u8F93\u5165\u8D85\u8FC7 10,000 \u5B57\u7B26\u4E0A\u9650\uFF0C\u5DF2\u8DF3\u8FC7\u4F18\u5316\uFF0C\u539F\u8349\u7A3F\u5DF2\u5B8C\u6574\u4FDD\u7559\u3002",
          replaceConflict: "\u7B49\u5F85\u671F\u95F4\u8349\u7A3F\u5DF2\u53D8\u66F4\uFF0C\u5DF2\u4FDD\u7559\u4F60\u7684\u65B0\u8349\u7A3F\uFF0C\u8BF7\u5728\u9884\u89C8\u4E2D\u624B\u52A8\u66FF\u6362\u6216\u590D\u5236\u3002",
          bridgeOffline: "\u63D0\u793A\u8BCD\u4F18\u5316\u670D\u52A1\u672A\u8FDE\u63A5\uFF0C\u8BF7\u68C0\u67E5\u914D\u7F6E\u3002",
          failed: "\u4F18\u5316\u5931\u8D25\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002",
          cancelled: "\u5DF2\u53D6\u6D88\u4F18\u5316\u3002",
          tokenWarning: "\u68C0\u6D4B\u5230\u5173\u952E\u8DEF\u5F84\u3001\u94FE\u63A5\u6216\u4EE3\u7801\u6807\u8BC6\u53EF\u80FD\u88AB\u6539\u5199\uFF0C\u8BF7\u5728\u9884\u89C8\u4E2D\u786E\u8BA4\u540E\u518D\u66FF\u6362\u3002",
          langWarning: "\u68C0\u6D4B\u5230\u8F93\u51FA\u8BED\u8A00\u4E0E\u539F\u6587\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u5728\u9884\u89C8\u4E2D\u786E\u8BA4\u540E\u518D\u66FF\u6362\u3002",
          charCount: "\u5B57\u7B26"
        }),
        "zh-TW": Object.freeze({
          button: "\u512A\u5316",
          buttonTitle: "\u512A\u5316\u76EE\u524D\u63D0\u793A\u8A5E",
          loading: "\u512A\u5316\u4E2D...",
          cancel: "\u53D6\u6D88",
          panelTitle: "\u63D0\u793A\u8A5E\u512A\u5316\u9810\u89BD",
          close: "\u95DC\u9589",
          tabOriginal: "\u539F\u6587",
          tabEnhanced: "\u512A\u5316\u7D50\u679C",
          copy: "\u8907\u88FD",
          copied: "\u5DF2\u8907\u88FD",
          edit: "\u7DE8\u8F2F",
          doneEdit: "\u5B8C\u6210\u7DE8\u8F2F",
          retry: "\u91CD\u8A66",
          replace: "\u66FF\u63DB",
          preview: "\u9810\u89BD",
          restore: "\u9084\u539F",
          restoreTitle: "\u4E00\u9375\u9084\u539F\u512A\u5316\u524D\u7684\u539F\u59CB\u8349\u7A3F",
          restored: "\u5DF2\u9084\u539F\u539F\u59CB\u8349\u7A3F",
          restoreConflict: "\u8349\u7A3F\u5DF2\u88AB\u624B\u52D5\u4FEE\u6539\uFF0C\u5DF2\u7565\u904E\u81EA\u52D5\u9084\u539F\u4EE5\u4FDD\u8B77\u76EE\u524D\u5167\u5BB9\u3002",
          replaced: "\u5DF2\u66FF\u63DB\u70BA\u512A\u5316\u7D50\u679C",
          emptyInput: "\u8ACB\u5148\u8F38\u5165\u63D0\u793A\u8A5E\u5167\u5BB9\u3002",
          tooLong: "\u8F38\u5165\u8D85\u904E 10,000 \u5B57\u5143\u4E0A\u9650\uFF0C\u5DF2\u7565\u904E\u512A\u5316\uFF0C\u539F\u8349\u7A3F\u5DF2\u5B8C\u6574\u4FDD\u7559\u3002",
          replaceConflict: "\u7B49\u5F85\u671F\u9593\u8349\u7A3F\u5DF2\u8B8A\u66F4\uFF0C\u5DF2\u4FDD\u7559\u4F60\u7684\u65B0\u8349\u7A3F\uFF0C\u8ACB\u5728\u9810\u89BD\u4E2D\u624B\u52D5\u66FF\u63DB\u6216\u8907\u88FD\u3002",
          bridgeOffline: "\u63D0\u793A\u8A5E\u512A\u5316\u670D\u52D9\u672A\u9023\u7DDA\uFF0C\u8ACB\u6AA2\u67E5\u8A2D\u5B9A\u3002",
          failed: "\u512A\u5316\u5931\u6557\uFF0C\u8ACB\u7A0D\u5F8C\u91CD\u8A66\u3002",
          cancelled: "\u5DF2\u53D6\u6D88\u512A\u5316\u3002",
          tokenWarning: "\u5075\u6E2C\u5230\u95DC\u9375\u8DEF\u5F91\u3001\u9023\u7D50\u6216\u7A0B\u5F0F\u78BC\u8B58\u5225\u5B57\u53EF\u80FD\u88AB\u6539\u5BEB\uFF0C\u8ACB\u5728\u9810\u89BD\u4E2D\u78BA\u8A8D\u5F8C\u518D\u66FF\u63DB\u3002",
          langWarning: "\u5075\u6E2C\u5230\u8F38\u51FA\u8A9E\u8A00\u8207\u539F\u6587\u4E0D\u4E00\u81F4\uFF0C\u8ACB\u5728\u9810\u89BD\u4E2D\u78BA\u8A8D\u5F8C\u518D\u66FF\u63DB\u3002",
          charCount: "\u5B57\u5143"
        }),
        en: Object.freeze({
          button: "Enhance",
          buttonTitle: "Enhance current prompt",
          loading: "Enhancing...",
          cancel: "Cancel",
          panelTitle: "Prompt Enhancement Preview",
          close: "Close",
          tabOriginal: "Original",
          tabEnhanced: "Enhanced",
          copy: "Copy",
          copied: "Copied",
          edit: "Edit",
          doneEdit: "Done",
          retry: "Retry",
          replace: "Replace",
          preview: "Preview",
          restore: "Restore",
          restoreTitle: "Restore original draft with one click",
          restored: "Original draft restored",
          restoreConflict: "Draft was edited manually; auto-restore skipped to keep your changes.",
          replaced: "Replaced with enhanced prompt",
          emptyInput: "Enter a prompt first.",
          tooLong: "Input exceeds 10,000 characters. Enhancement skipped; your original draft is preserved intact.",
          replaceConflict: "Draft changed while waiting. Your new draft is preserved; replace or copy from preview.",
          bridgeOffline: "Prompt enhancer service is offline. Please check configuration.",
          failed: "Enhancement failed. Please try again.",
          cancelled: "Enhancement cancelled.",
          tokenWarning: "Protected paths, URLs, or identifiers may have changed. Review in preview before replacing.",
          langWarning: "Output language differs from original prompt. Review in preview before replacing.",
          charCount: "chars"
        }),
        ja: Object.freeze({
          button: "\u6700\u9069\u5316",
          buttonTitle: "\u73FE\u5728\u306E\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u6700\u9069\u5316",
          loading: "\u6700\u9069\u5316\u4E2D...",
          cancel: "\u30AD\u30E3\u30F3\u30BB\u30EB",
          panelTitle: "\u30D7\u30ED\u30F3\u30D7\u30C8\u6700\u9069\u5316\u30D7\u30EC\u30D3\u30E5\u30FC",
          close: "\u9589\u3058\u308B",
          tabOriginal: "\u539F\u6587",
          tabEnhanced: "\u6700\u9069\u5316\u7D50\u679C",
          copy: "\u30B3\u30D4\u30FC",
          copied: "\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F",
          edit: "\u7DE8\u96C6",
          doneEdit: "\u7DE8\u96C6\u5B8C\u4E86",
          retry: "\u518D\u8A66\u884C",
          replace: "\u7F6E\u63DB",
          preview: "\u30D7\u30EC\u30D3\u30E5\u30FC",
          restore: "\u5143\u306B\u623B\u3059",
          restoreTitle: "\u6700\u9069\u5316\u524D\u306E\u4E0B\u66F8\u304D\u3092\u30EF\u30F3\u30AF\u30EA\u30C3\u30AF\u3067\u5FA9\u5143",
          restored: "\u5143\u306E\u4E0B\u66F8\u304D\u3092\u5FA9\u5143\u3057\u307E\u3057\u305F",
          restoreConflict: "\u4E0B\u66F8\u304D\u304C\u624B\u52D5\u3067\u5909\u66F4\u3055\u308C\u305F\u305F\u3081\u3001\u4FDD\u8B77\u306E\u305F\u3081\u81EA\u52D5\u5FA9\u5143\u3092\u30B9\u30AD\u30C3\u30D7\u3057\u307E\u3057\u305F\u3002",
          replaced: "\u6700\u9069\u5316\u7D50\u679C\u306B\u7F6E\u63DB\u3057\u307E\u3057\u305F",
          emptyInput: "\u5148\u306B\u30D7\u30ED\u30F3\u30D7\u30C8\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          tooLong: "\u5165\u529B\u304C 10,000 \u6587\u5B57\u306E\u4E0A\u9650\u3092\u8D85\u3048\u3066\u3044\u307E\u3059\u3002\u6700\u9069\u5316\u3092\u4E2D\u6B62\u3057\u3001\u5143\u306E\u4E0B\u66F8\u304D\u3092\u305D\u306E\u307E\u307E\u4FDD\u6301\u3057\u307E\u3057\u305F\u3002",
          replaceConflict: "\u5F85\u6A5F\u4E2D\u306B\u4E0B\u66F8\u304D\u304C\u5909\u66F4\u3055\u308C\u307E\u3057\u305F\u3002\u65B0\u3057\u3044\u4E0B\u66F8\u304D\u3092\u4FDD\u6301\u3057\u305F\u305F\u3081\u3001\u30D7\u30EC\u30D3\u30E5\u30FC\u304B\u3089\u7F6E\u63DB\u307E\u305F\u306F\u30B3\u30D4\u30FC\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          bridgeOffline: "\u6700\u9069\u5316\u30B5\u30FC\u30D3\u30B9\u306B\u63A5\u7D9A\u3067\u304D\u307E\u305B\u3093\u3002\u8A2D\u5B9A\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          failed: "\u6700\u9069\u5316\u306B\u5931\u6557\u3057\u307E\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002",
          cancelled: "\u6700\u9069\u5316\u3092\u30AD\u30E3\u30F3\u30BB\u30EB\u3057\u307E\u3057\u305F\u3002",
          tokenWarning: "\u30D1\u30B9\u30FBURL\u30FB\u8B58\u5225\u5B50\u306A\u3069\u306E\u91CD\u8981\u30C8\u30FC\u30AF\u30F3\u304C\u5909\u66F4\u3055\u308C\u305F\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059\u3002\u30D7\u30EC\u30D3\u30E5\u30FC\u3067\u78BA\u8A8D\u3057\u3066\u304B\u3089\u7F6E\u63DB\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          langWarning: "\u51FA\u529B\u8A00\u8A9E\u304C\u539F\u6587\u3068\u7570\u306A\u308B\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059\u3002\u30D7\u30EC\u30D3\u30E5\u30FC\u3067\u78BA\u8A8D\u3057\u3066\u304B\u3089\u7F6E\u63DB\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
          charCount: "\u6587\u5B57"
        }),
        ko: Object.freeze({
          button: "\uAC1C\uC120",
          buttonTitle: "\uD604\uC7AC \uD504\uB86C\uD504\uD2B8 \uAC1C\uC120",
          loading: "\uAC1C\uC120 \uC911...",
          cancel: "\uCDE8\uC18C",
          panelTitle: "\uD504\uB86C\uD504\uD2B8 \uAC1C\uC120 \uBBF8\uB9AC\uBCF4\uAE30",
          close: "\uB2EB\uAE30",
          tabOriginal: "\uC6D0\uBCF8",
          tabEnhanced: "\uAC1C\uC120 \uACB0\uACFC",
          copy: "\uBCF5\uC0AC",
          copied: "\uBCF5\uC0AC\uB428",
          edit: "\uD3B8\uC9D1",
          doneEdit: "\uD3B8\uC9D1 \uC644\uB8CC",
          retry: "\uB2E4\uC2DC \uC2DC\uB3C4",
          replace: "\uAD50\uCCB4",
          preview: "\uBBF8\uB9AC\uBCF4\uAE30",
          restore: "\uBCF5\uC6D0",
          restoreTitle: "\uD55C \uBC88\uC758 \uD074\uB9AD\uC73C\uB85C \uC6D0\uB798 \uCD08\uC548 \uBCF5\uC6D0",
          restored: "\uC6D0\uB798 \uCD08\uC548\uC744 \uBCF5\uC6D0\uD588\uC2B5\uB2C8\uB2E4",
          restoreConflict: "\uCD08\uC548\uC774 \uC218\uB3D9\uC73C\uB85C \uC218\uC815\uB418\uC5B4 \uD604\uC7AC \uB0B4\uC6A9\uC744 \uBCF4\uD638\uD558\uAE30 \uC704\uD574 \uC790\uB3D9 \uBCF5\uC6D0\uC744 \uAC74\uB108\uB6F0\uC5C8\uC2B5\uB2C8\uB2E4.",
          replaced: "\uAC1C\uC120\uB41C \uD504\uB86C\uD504\uD2B8\uB85C \uAD50\uCCB4\uD588\uC2B5\uB2C8\uB2E4",
          emptyInput: "\uBA3C\uC800 \uD504\uB86C\uD504\uD2B8\uB97C \uC785\uB825\uD574 \uC8FC\uC138\uC694.",
          tooLong: "\uC785\uB825\uC774 10,000\uC790 \uC81C\uD55C\uC744 \uCD08\uACFC\uD588\uC2B5\uB2C8\uB2E4. \uAC1C\uC120\uC744 \uAC74\uB108\uB6F0\uACE0 \uC6D0\uB798 \uCD08\uC548\uC744 \uADF8\uB300\uB85C \uBCF4\uC874\uD588\uC2B5\uB2C8\uB2E4.",
          replaceConflict: "\uB300\uAE30 \uC911 \uCD08\uC548\uC774 \uBCC0\uACBD\uB418\uC5C8\uC2B5\uB2C8\uB2E4. \uC0C8 \uCD08\uC548\uC744 \uC720\uC9C0\uD588\uC73C\uB2C8 \uBBF8\uB9AC\uBCF4\uAE30\uC5D0\uC11C \uC9C1\uC811 \uAD50\uCCB4\uD558\uAC70\uB098 \uBCF5\uC0AC\uD558\uC138\uC694.",
          bridgeOffline: "\uD504\uB86C\uD504\uD2B8 \uAC1C\uC120 \uC11C\uBE44\uC2A4\uAC00 \uC624\uD504\uB77C\uC778\uC785\uB2C8\uB2E4. \uC124\uC815\uC744 \uD655\uC778\uD574 \uC8FC\uC138\uC694.",
          failed: "\uAC1C\uC120\uC5D0 \uC2E4\uD328\uD588\uC2B5\uB2C8\uB2E4. \uB2E4\uC2DC \uC2DC\uB3C4\uD574 \uC8FC\uC138\uC694.",
          cancelled: "\uAC1C\uC120\uC774 \uCDE8\uC18C\uB418\uC5C8\uC2B5\uB2C8\uB2E4.",
          tokenWarning: "\uACBD\uB85C, URL \uB610\uB294 \uC2DD\uBCC4\uC790\uAC00 \uBCC0\uACBD\uB418\uC5C8\uC744 \uC218 \uC788\uC2B5\uB2C8\uB2E4. \uBBF8\uB9AC\uBCF4\uAE30\uC5D0\uC11C \uD655\uC778\uD55C \uB4A4 \uAD50\uCCB4\uD558\uC138\uC694.",
          langWarning: "\uCD9C\uB825 \uC5B8\uC5B4\uAC00 \uC6D0\uBB38\uACFC \uB2E4\uB97C \uC218 \uC788\uC2B5\uB2C8\uB2E4. \uBBF8\uB9AC\uBCF4\uAE30\uC5D0\uC11C \uD655\uC778\uD55C \uB4A4 \uAD50\uCCB4\uD558\uC138\uC694.",
          charCount: "\uC790"
        }),
        es: Object.freeze({
          button: "Mejorar",
          buttonTitle: "Mejorar el prompt actual",
          loading: "Mejorando...",
          cancel: "Cancelar",
          panelTitle: "Vista previa de mejora del prompt",
          close: "Cerrar",
          tabOriginal: "Original",
          tabEnhanced: "Mejorado",
          copy: "Copiar",
          copied: "Copiado",
          edit: "Editar",
          doneEdit: "Listo",
          retry: "Reintentar",
          replace: "Reemplazar",
          preview: "Vista previa",
          restore: "Restaurar",
          restoreTitle: "Restaurar el borrador original en un clic",
          restored: "Borrador original restaurado",
          restoreConflict: "El borrador fue editado manualmente; se omitio la restauracion automatica para proteger tus cambios.",
          replaced: "Reemplazado con el resultado mejorado",
          emptyInput: "Escribe un prompt primero.",
          tooLong: "La entrada supera el limite de 10,000 caracteres. Se omitio la mejora y tu borrador original sigue intacto.",
          replaceConflict: "El borrador cambio durante la espera. Tu nuevo borrador se conserva; reemplaza o copia desde la vista previa.",
          bridgeOffline: "El servicio de mejora no esta disponible. Revisa la configuracion.",
          failed: "No se pudo mejorar el prompt. Intentalo de nuevo.",
          cancelled: "Mejora cancelada.",
          tokenWarning: "Pueden haber cambiado rutas, URLs o identificadores protegidos. Revisa la vista previa antes de reemplazar.",
          langWarning: "El idioma de salida difiere del original. Revisa la vista previa antes de reemplazar.",
          charCount: "caracteres"
        }),
        fr: Object.freeze({
          button: "Ameliorer",
          buttonTitle: "Ameliorer le prompt actuel",
          loading: "Amelioration...",
          cancel: "Annuler",
          panelTitle: "Apercu du prompt ameliore",
          close: "Fermer",
          tabOriginal: "Original",
          tabEnhanced: "Ameliore",
          copy: "Copier",
          copied: "Copie",
          edit: "Modifier",
          doneEdit: "Terminer",
          retry: "Reessayer",
          replace: "Remplacer",
          preview: "Apercu",
          restore: "Restaurer",
          restoreTitle: "Restaurer le brouillon original en un clic",
          restored: "Brouillon original restaure",
          restoreConflict: "Le brouillon a ete modifie manuellement ; la restauration automatique a ete ignoree pour proteger votre texte.",
          replaced: "Remplace par le prompt ameliore",
          emptyInput: "Veuillez saisir un prompt d abord.",
          tooLong: "La saisie depasse la limite de 10,000 caracteres. Amelioration ignoree ; votre brouillon original est integralement conserve.",
          replaceConflict: "Le brouillon a change pendant l attente. Votre nouveau brouillon est conserve ; remplacez ou copiez depuis l apercu.",
          bridgeOffline: "Le service d amelioration est hors ligne. Verifiez la configuration.",
          failed: "Echec de l amelioration. Veuillez reessayer.",
          cancelled: "Amelioration annulee.",
          tokenWarning: "Des chemins, URLs ou identifiants proteges ont peut-etre change. Verifiez dans l apercu avant de remplacer.",
          langWarning: "La langue de sortie differe de l original. Verifiez dans l apercu avant de remplacer.",
          charCount: "caracteres"
        }),
        de: Object.freeze({
          button: "Optimieren",
          buttonTitle: "Aktuellen Prompt optimieren",
          loading: "Optimiere...",
          cancel: "Abbrechen",
          panelTitle: "Vorschau der Prompt-Optimierung",
          close: "Schliessen",
          tabOriginal: "Original",
          tabEnhanced: "Optimiert",
          copy: "Kopieren",
          copied: "Kopiert",
          edit: "Bearbeiten",
          doneEdit: "Fertig",
          retry: "Erneut versuchen",
          replace: "Ersetzen",
          preview: "Vorschau",
          restore: "Wiederherstellen",
          restoreTitle: "Urspruenglichen Entwurf mit einem Klick wiederherstellen",
          restored: "Urspruenglicher Entwurf wiederhergestellt",
          restoreConflict: "Der Entwurf wurde manuell geaendert; automatische Wiederherstellung zum Schutz uebersprungen.",
          replaced: "Durch optimierten Prompt ersetzt",
          emptyInput: "Bitte zuerst einen Prompt eingeben.",
          tooLong: "Die Eingabe ueberschreitet das Limit von 10,000 Zeichen. Optimierung uebersprungen; dein urspruenglicher Entwurf bleibt vollstaendig erhalten.",
          replaceConflict: "Der Entwurf wurde waehrend des Wartens geaendert. Dein neuer Entwurf bleibt erhalten; bitte in der Vorschau ersetzen oder kopieren.",
          bridgeOffline: "Prompt-Optimierungsdienst ist offline. Bitte Konfiguration pruefen.",
          failed: "Optimierung fehlgeschlagen. Bitte erneut versuchen.",
          cancelled: "Optimierung abgebrochen.",
          tokenWarning: "Geschuetzte Pfade, URLs oder Bezeichner wurden moeglicherweise geaendert. Bitte vor dem Ersetzen in der Vorschau pruefen.",
          langWarning: "Die Ausgabesprache weicht vom Original ab. Bitte vor dem Ersetzen in der Vorschau pruefen.",
          charCount: "Zeichen"
        }),
        tr: Object.freeze({
          button: "Iyilestir",
          buttonTitle: "Mevcut istemi iyilestir",
          loading: "Iyilestiriliyor...",
          cancel: "Iptal",
          panelTitle: "Istem Iyilestirme Onizlemesi",
          close: "Kapat",
          tabOriginal: "Orijinal",
          tabEnhanced: "Iyilestirilmis",
          copy: "Kopyala",
          copied: "Kopyalandi",
          edit: "Duzenle",
          doneEdit: "Tamam",
          retry: "Tekrar Dene",
          replace: "Degistir",
          preview: "Onizle",
          restore: "Geri Al",
          restoreTitle: "Tek tikla orijinal taslagi geri yukle",
          restored: "Orijinal taslak geri yuklendi",
          restoreConflict: "Taslak manuel olarak degistirildi; mevcut icerigi korumak icin otomatik geri yukleme atlandi.",
          replaced: "Iyilestirilmis istemle degistirildi",
          emptyInput: "Lutfen once bir istem girin.",
          tooLong: "Girdi 10,000 karakter sinirini asiyor. Iyilestirme atlandi; orijinal taslaginiz eksiksiz olarak korundu.",
          replaceConflict: "Beklerken taslak degisti. Yeni taslaginiz korundu; onizlemeden manuel olarak degistirin veya kopyalayin.",
          bridgeOffline: "Istem iyilestirme hizmeti cevrimdisi. Lutfen yapilandirmayi kontrol edin.",
          failed: "Iyilestirme basarisiz oldu. Lutfen tekrar deneyin.",
          cancelled: "Iyilestirme iptal edildi.",
          tokenWarning: "Korunan yollar, URL ler veya tanimlayicilar degismis olabilir. Degistirmeden once onizlemeden kontrol edin.",
          langWarning: "Cikti dili orijinal metinden farkli gorunuyor. Degistirmeden once onizlemeden kontrol edin.",
          charCount: "karakter"
        })
      });
      function normalizeLocaleTag(raw) {
        const s = String(raw || "").trim().toLowerCase().replace(/_/g, "-");
        if (!s || s === "auto") return "";
        if (s === "yue" || s.startsWith("yue-") || s === "zh-yue" || s.startsWith("zh-yue-") || s.includes("cantonese")) {
          return "zh-CN";
        }
        if (/^zh-(?:tw|hk|mo|hant)(?:\b|-)/.test(s) || s === "tw" || s === "hant") return "zh-TW";
        if (/^zh(?:\b|-)/.test(s) || s === "chinese") return "zh-CN";
        if (/^(?:ja|jp)(?:\b|-)/.test(s) || s === "japanese") return "ja";
        if (/^(?:ko|kr)(?:\b|-)/.test(s) || s === "korean") return "ko";
        if (/^es(?:\b|-)/.test(s) || s === "spanish") return "es";
        if (/^fr(?:\b|-)/.test(s) || s === "french") return "fr";
        if (/^de(?:\b|-)/.test(s) || s === "german") return "de";
        if (/^tr(?:\b|-)/.test(s) || s === "turkish" || s === "turkce" || s === "t\xFCrk\xE7e") return "tr";
        if (/^en(?:\b|-)/.test(s) || s === "english") return "en";
        return "";
      }
      function resolveLocale(raw, fallbackDoc) {
        const direct = normalizeLocaleTag(raw);
        if (direct) return direct;
        try {
          const doc = fallbackDoc || (typeof document !== "undefined" ? document : null);
          const de = doc && doc.documentElement;
          if (de && typeof de.getAttribute === "function") {
            const l1 = normalizeLocaleTag(de.getAttribute("data-ag-cs-lang"));
            if (l1) return l1;
            const l2 = normalizeLocaleTag(de.getAttribute("data-ag-prism-lang"));
            if (l2) return l2;
            const l3 = normalizeLocaleTag(de.getAttribute("lang"));
            if (l3) return l3;
          }
          const nav = G && "navigator" in G ? G.navigator : typeof navigator !== "undefined" ? navigator : null;
          const navLang = normalizeLocaleTag(nav && nav.language);
          if (navLang) return navLang;
        } catch {
        }
        return "en";
      }
      function getClientText(locale, fallbackDoc) {
        const resolved = resolveLocale(locale, fallbackDoc);
        return CLIENT_TEXT[resolved] || CLIENT_TEXT.en;
      }
      const api = Object.freeze({ resolveLocale, getClientText, CLIENT_TEXT });
      G.__agPrismPromptEnhancerI18n = api;
      if (typeof window !== "undefined" && window && window !== G) {
        window.__agPrismPromptEnhancerI18n = api;
      }
      if (typeof module2 === "object" && module2.exports) {
        module2.exports = api;
      }
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports);
  }
});

// src/theme/client/deferred/adaptation.ts
var adaptation_exports = {};
__export(adaptation_exports, {
  create: () => create
});
module.exports = __toCommonJS(adaptation_exports);

// src/theme/client/runtime/native-adaptation.ts
var import_strict_input_focus = __toESM(require_strict_input_focus(), 1);
var import_host_perf_accelerator = __toESM(require_host_perf_accelerator(), 1);
var import_context_guard_client = __toESM(require_context_guard_client(), 1);
var import_context_guard_i18n = __toESM(require_context_guard_i18n(), 1);
var import_context_guard_shield = __toESM(require_context_guard_shield(), 1);
var import_prompt_enhancer_client = __toESM(require_prompt_enhancer_client(), 1);
var import_prompt_enhancer_panel = __toESM(require_prompt_enhancer_panel(), 1);
var import_prompt_enhancer_i18n = __toESM(require_prompt_enhancer_i18n(), 1);

// src/theme/client/runtime/prism-api.ts
var META_TOKEN_SELECTOR = 'meta[name="dsh-prism-api-token"]';
function getPrismApiToken(doc = document) {
  const meta = doc.querySelector(META_TOKEN_SELECTOR);
  return meta?.getAttribute("content")?.trim() ?? "";
}
function buildPrismApiUrl(route, includeToken = false, doc = document) {
  const normalized = route.startsWith("/") ? route : `/${route}`;
  if (!includeToken) return normalized;
  const token = getPrismApiToken(doc);
  if (!token) return normalized;
  const sep = normalized.includes("?") ? "&" : "?";
  return `${normalized}${sep}token=${encodeURIComponent(token)}`;
}
async function refreshRejectedToken(doc, rejected, signal) {
  if (getPrismApiToken(doc) !== rejected) return getPrismApiToken(doc);
  const response = await fetch("/", {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "text/html" },
    ...signal === void 0 ? {} : { signal }
  });
  if (!response.ok) return rejected;
  const boot = new DOMParser().parseFromString(await response.text(), "text/html");
  signal?.throwIfAborted();
  const refreshed = getPrismApiToken(boot);
  if (!/^[a-f0-9]{64}$/i.test(refreshed)) return rejected;
  if (getPrismApiToken(doc) === rejected) doc.querySelector(META_TOKEN_SELECTOR)?.setAttribute("content", refreshed);
  return getPrismApiToken(doc);
}
async function callPrismApi(route, options = {}) {
  const doc = options.doc ?? document;
  const url = buildPrismApiUrl(route, false, doc);
  const token = getPrismApiToken(doc);
  const headers = {};
  if (token) headers["X-Prism-Token"] = token;
  const method = options.method ?? (options.body !== void 0 ? "POST" : "GET");
  const init = {
    method,
    headers,
    credentials: "same-origin"
  };
  if (options.signal) {
    init.signal = options.signal;
  }
  if (options.body !== void 0) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }
  let response = await fetch(url, init);
  if (response.status === 401 && token !== "") {
    let refreshed = token;
    try {
      refreshed = await refreshRejectedToken(doc, token, options.signal);
    } catch (error) {
      if (options.signal?.aborted) throw error;
    }
    if (refreshed !== "" && refreshed !== token) {
      options.signal?.throwIfAborted();
      headers["X-Prism-Token"] = refreshed;
      response = await fetch(url, init);
    }
  }
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const errJson = await response.json();
      if (typeof errJson.error === "string" && errJson.error.length > 0) {
        message = errJson.error;
      }
    } catch {
    }
    throw new Error(message);
  }
  return await response.json();
}
function findComposerInput(doc = document) {
  const textarea = doc.querySelector("[data-composer-root] textarea") ?? doc.querySelector("[data-composer-card] textarea") ?? doc.querySelector('[data-testid="composer-input"]') ?? doc.querySelector("textarea[data-prism-composer]");
  if (textarea !== null) return textarea;
  return doc.querySelector('[data-composer-card] [contenteditable="true"]') ?? doc.querySelector('[data-composer-card] [role="textbox"]') ?? doc.querySelector('[role="textbox"][contenteditable="true"]') ?? doc.querySelector("textarea");
}

// src/theme/client/runtime/native-adaptation.ts
var NativeAdaptation = class {
  constructor(options) {
    this.options = options;
    this.settings = options.settings;
    this.locale = options.locale;
    options.win.addEventListener("dsh:prism:enhancer-changed", this.refreshPrompt);
    this.configure(options.settings, options.locale);
  }
  options;
  settings;
  locale;
  focus;
  performance;
  context;
  prompt;
  pending = /* @__PURE__ */ new Set();
  destroyed = false;
  refreshTimer;
  refreshStructure = false;
  refreshPrompt = () => {
    void this.prompt?.refresh();
  };
  blocker = () => {
    const state = this.options.read();
    if (!state) return "session-not-ready";
    if (state.running || state.input.phase !== "plain") return "streaming";
    if (state.input.draft.trim() || state.input.attachmentIds.length || state.input.occurrences.length) return "draft-present";
    if (state.awaitingInput) return "pending-approval";
    if (this.options.doc.querySelector('[role="dialog"], [data-permission-request], [data-interaction-pending], [data-testid="permission-takeover"]')) return "pending-approval";
    return "";
  };
  fraction = () => {
    const pressure = this.options.read()?.pressure;
    const used = pressure?.projectedTokens ?? pressure?.pressureTokens;
    const max = pressure?.sampledContext?.contextWindow;
    return typeof used === "number" && Number.isFinite(used) && used >= 0 && typeof max === "number" && Number.isFinite(max) && max > 0 ? used / max : void 0;
  };
  configure(settings, locale) {
    if (this.destroyed) return;
    this.settings = settings;
    this.locale = locale;
    const { doc, win } = this.options;
    if (settings.enabled && settings.strictInputFocus === "on") this.focus ??= import_strict_input_focus.default.mountStrictInputFocus({ doc, win });
    else {
      this.focus?.destroy();
      this.focus = void 0;
    }
    if (settings.enabled && settings.hostPerf === "on") {
      this.performance ??= import_host_perf_accelerator.default.mountHostPerfAccelerator({ doc, root: win, config: settings });
      this.performance.sync(settings);
    } else {
      this.performance?.destroy();
      this.performance = void 0;
    }
    if (settings.enabled && settings.contextGuard === "on") {
      this.context ??= import_context_guard_client.default.createContextGuardController({
        doc,
        win,
        lang: locale,
        compactThreshold: settings.compactThreshold,
        getSessionId: () => this.options.read()?.sessionId || "native-unavailable",
        authoritativeSnapshot: true,
        findComposer: () => findComposerInput(doc),
        readDraft: () => this.options.read()?.input.draft || "",
        getSafetyBlocker: this.blocker,
        canCompact: () => this.fraction() !== void 0 && !this.blocker(),
        getContextSnapshot: () => {
          const fraction = this.fraction(), state = this.options.read();
          return fraction === void 0 || !state ? null : {
            cascadeId: state.sessionId,
            usedFraction: fraction,
            streaming: state.running,
            draft: state.input.draft,
            pendingApproval: Boolean(this.blocker())
          };
        },
        // The original countdown uses the native submit plane; no synthetic keystrokes or DOM text writes.
        writeComposer: (text, { allowEmptyOnly }) => {
          const state = this.options.read(), editor = findComposerInput(doc);
          if (!state || !editor || allowEmptyOnly && this.blocker()) return { ok: false, reason: "draft-present" };
          if (text !== "/compact") state.inputActions.setDraft(text);
          return { ok: true, editor };
        },
        onSubmitCompact: () => {
          if (this.blocker() || this.fraction() === void 0) return;
          const state = this.options.read();
          state.inputActions.setDraft("/compact");
          state.inputActions.submit();
        },
        onNavigateNewConversation: ({ prompt }) => this.options.restart(prompt)
      });
      this.context.sync({ enabled: true, compactThreshold: settings.compactThreshold, lang: locale });
    } else {
      this.context?.destroy();
      this.context = void 0;
    }
    if (settings.enabled && settings.promptEnhancer === "on") {
      if (!this.prompt) {
        this.prompt = import_prompt_enhancer_client.default.createRuntime({
          doc,
          win,
          config: { enabled: true, lang: locale },
          getSessionId: () => this.options.read()?.sessionId || "native-unavailable",
          readDraft: () => this.options.read()?.input.draft || "",
          canEnhance: () => {
            const state = this.options.read();
            return Boolean(state && !state.running && state.input.phase === "plain" && !state.input.occurrences.length);
          },
          unavailableMessage: locale.startsWith("zh") ? "\u8BF7\u5148\u5B8C\u6210\u5F53\u524D\u64CD\u4F5C\uFF1B\u542B\u5F15\u7528\u7684\u8349\u7A3F\u4F1A\u539F\u6837\u4FDD\u7559\u3002" : "Finish the current operation first; referenced drafts are preserved.",
          writeDraft: (_editor, text) => {
            const state = this.options.read();
            if (!state || state.running || state.input.phase !== "plain" || state.input.occurrences.length) return false;
            this.focus?.allowReturnFocus(findComposerInput(doc), 500);
            state.inputActions.setDraft(text);
            return true;
          },
          call: (action, payload) => this.call(action, payload)
        });
        void this.prompt.refresh();
      }
      this.prompt.applyConfig({ enabled: true, lang: locale });
    } else {
      this.prompt?.destroy();
      this.prompt = void 0;
      for (const request of this.pending) request.abort();
    }
  }
  async call(action, payload) {
    const request = new AbortController();
    this.pending.add(request);
    try {
      const body = { ...payload };
      if (action === "enhance") {
        const latest = await callPrismApi("/prism-api/enhancer/rpc", { body: { action: "get-config" }, signal: request.signal });
        Object.assign(body, latest.config);
        if (latest.config.includeRecentContext) body.recentContext = [...this.options.doc.querySelectorAll('[data-chat-flow-kind="user"], [data-chat-flow-kind="assistant"]')].filter((turn) => !turn.closest("[data-step-process-body], [hidden]")).slice(-Number(latest.config.recentContextCount || 1) * 2).map((turn) => ({
          role: turn.getAttribute("data-chat-flow-kind") === "user" ? "user" : "assistant",
          text: (turn.querySelector("[data-message-bubble]") || turn).textContent
        }));
      }
      return await callPrismApi("/prism-api/enhancer/rpc", { body: { action, params: body }, signal: request.signal });
    } catch {
      return { ok: false, reason: "request-failed", error: this.locale.startsWith("zh") ? "\u64CD\u4F5C\u672A\u5B8C\u6210\uFF0C\u8349\u7A3F\u5DF2\u4FDD\u7559\u3002" : "The operation did not finish; your draft was preserved." };
    } finally {
      this.pending.delete(request);
    }
  }
  refresh(structural = true) {
    if (this.destroyed) return;
    this.refreshStructure ||= structural;
    if (this.refreshTimer) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = void 0;
      if (!this.destroyed) {
        if (this.refreshStructure) {
          this.prompt?.sync();
          this.performance?.scanNow();
        }
        this.refreshStructure = false;
        void this.context?.evaluateNow();
      }
    }, 80);
  }
  destroy() {
    this.destroyed = true;
    this.focus?.destroy();
    this.performance?.destroy();
    this.context?.destroy();
    this.prompt?.destroy();
    clearTimeout(this.refreshTimer);
    for (const request of this.pending) request.abort();
    this.pending.clear();
    this.options.win.removeEventListener("dsh:prism:enhancer-changed", this.refreshPrompt);
  }
};

// src/theme/client/deferred/adaptation.ts
function create(options) {
  return new NativeAdaptation(options);
}

function __prismEnsureStyles(){for(const [id,css] of __prismStyles){if(!document.querySelector('style[data-prism-package-style='+JSON.stringify(id)+']')){const tag=document.createElement('style');tag.dataset.prismPackageStyle=id;tag.textContent=css;document.head.appendChild(tag)}}}

const output={...module.exports};for(const name of ['create','component']){const original=output[name];if(typeof original==='function')output[name]=function(...args){__prismEnsureStyles();return original(...args)}}return output}});
