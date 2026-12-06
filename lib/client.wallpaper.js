// SPDX-License-Identifier: GPL-3.0-only
window.__ModuleLoader__.load({id:"dsh-obsidian-prism",chunk:"client.wallpaper.js",factory(__prismRequire){const __prismStyles=[];const require=__prismRequire;const module={exports:{}};const exports=module.exports;
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/theme/client/deferred/wallpaper.ts
var wallpaper_exports = {};
__export(wallpaper_exports, {
  create: () => create
});
module.exports = __toCommonJS(wallpaper_exports);

// src/theme/client/runtime/prism-api.ts
var META_TOKEN_SELECTOR = 'meta[name="dsh-prism-api-token"]';
var META_BOOT_FLAGS_SELECTOR = 'meta[name="dsh-prism-boot-flags"]';
function getPrismApiToken(doc = document) {
  const meta = doc.querySelector(META_TOKEN_SELECTOR);
  return meta?.getAttribute("content")?.trim() ?? "";
}
function getPrismBootFlags(doc = document) {
  const meta = doc.querySelector(META_BOOT_FLAGS_SELECTOR);
  const raw = meta?.getAttribute("content")?.trim();
  if (!raw) return { suggesterEnabled: false, wallpaperEnabled: false };
  try {
    const parsed = JSON.parse(raw);
    return {
      suggesterEnabled: Boolean(parsed.suggesterEnabled),
      wallpaperEnabled: Boolean(parsed.wallpaperEnabled)
    };
  } catch {
    return { suggesterEnabled: false, wallpaperEnabled: false };
  }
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

// src/theme/client/runtime/dom-observation.ts
function normalize(doc, interests) {
  return interests.map(({ target, options }) => {
    if (target !== doc && target.ownerDocument !== doc) throw new TypeError("Prism DOM targets must belong to the owning Document.");
    const attributes = options.attributes ?? options.attributeFilter !== void 0;
    const childList = options.childList === true;
    const characterData = options.characterData === true;
    if (!attributes && options.attributeFilter !== void 0 || !attributes && !childList && !characterData) {
      throw new TypeError("Prism DOM interests require a mutation type and a consistent attribute filter.");
    }
    return {
      target,
      attributes,
      childList,
      characterData,
      subtree: options.subtree === true,
      attributeFilter: options.attributeFilter === void 0 ? void 0 : [...new Set(options.attributeFilter)].sort()
    };
  });
}
function union(consumers) {
  const plans = /* @__PURE__ */ new Map();
  for (const consumer of consumers) {
    for (const interest of consumer.interests) {
      const plan = plans.get(interest.target) ?? { childList: false, attributes: false, characterData: false, subtree: false };
      plan.childList ||= interest.childList;
      plan.characterData ||= interest.characterData;
      plan.subtree ||= interest.subtree;
      if (interest.attributes) {
        if (!plan.attributes) {
          if (interest.attributeFilter !== void 0) plan.attributeFilter = [...interest.attributeFilter];
        } else if (plan.attributeFilter !== void 0 && interest.attributeFilter !== void 0) {
          plan.attributeFilter = [.../* @__PURE__ */ new Set([...plan.attributeFilter, ...interest.attributeFilter])].sort();
        }
        if (interest.attributeFilter === void 0) delete plan.attributeFilter;
        plan.attributes = true;
      }
      plans.set(interest.target, plan);
    }
  }
  return plans;
}
function ancestry(records) {
  const parents = /* @__PURE__ */ new Map();
  const result = /* @__PURE__ */ new Map();
  const reversed = [];
  for (const record of records.toReversed()) {
    if (record.type === "childList") {
      for (const node2 of record.addedNodes) parents.set(node2, null);
      for (const node2 of record.removedNodes) parents.set(node2, record.target);
    }
    const ancestors = /* @__PURE__ */ new Set();
    let node = record.target;
    while (node !== null && !ancestors.has(node)) {
      ancestors.add(node);
      node = parents.has(node) ? parents.get(node) ?? null : node.parentNode;
    }
    result.set(record, ancestors);
    reversed.push({ record, ancestors });
  }
  const removed = /* @__PURE__ */ new Map();
  for (const { record, ancestors } of reversed.toReversed()) {
    for (const [root, previous] of removed) {
      if (ancestors.has(root)) for (const parent of previous) ancestors.add(parent);
    }
    if (record.type !== "childList") continue;
    for (const node of record.removedNodes) {
      const previous = removed.get(node) ?? /* @__PURE__ */ new Set();
      for (const parent of ancestors) previous.add(parent);
      removed.set(node, previous);
    }
  }
  return result;
}
function matches(interest, record, ancestors) {
  if (interest.target !== record.target && !(interest.subtree && ancestors?.has(interest.target))) return false;
  if (record.type === "childList") return interest.childList;
  if (record.type === "characterData") return interest.characterData;
  return interest.attributes && (interest.attributeFilter === void 0 || record.attributeNamespace === null && record.attributeName !== null && interest.attributeFilter.includes(record.attributeName));
}
function createPrismDomObserver(doc, createObserver = (receive) => new MutationObserver(receive)) {
  const consumers = /* @__PURE__ */ new Set();
  const deliveries = [];
  let observer;
  let plans = /* @__PURE__ */ new Map();
  let dispatching = false;
  let disposed = false;
  const reportError = (error) => {
    console.error("[Prism] DOM observation callback failed.", error);
  };
  const capture = (records) => {
    if (records.length === 0) return;
    const ancestors = ancestry(records);
    for (const consumer of consumers) {
      const selected = records.filter((record) => consumer.interests.some((interest) => matches(interest, record, ancestors.get(record))));
      if (selected.length > 0) deliveries.push({ consumer, records: selected });
    }
  };
  const dispatch = () => {
    if (dispatching) return;
    dispatching = true;
    try {
      for (let delivery = deliveries.shift(); delivery !== void 0; delivery = deliveries.shift()) {
        if (!consumers.has(delivery.consumer)) continue;
        try {
          const result = delivery.consumer.receive(delivery.records);
          if (result !== void 0) void result.catch(reportError);
        } catch (error) {
          reportError(error);
        }
      }
    } finally {
      dispatching = false;
    }
  };
  const drain = () => {
    if (observer !== void 0) capture(observer.takeRecords());
  };
  const configure = () => {
    const next = union(consumers);
    const unchanged = next.size === plans.size && [...next].every(([target, options]) => JSON.stringify(options) === JSON.stringify(plans.get(target)));
    if (unchanged) return;
    observer?.disconnect();
    plans = next;
    if (next.size === 0) {
      observer = void 0;
      return;
    }
    if (observer === void 0) {
      const current = createObserver((records) => {
        if (observer !== current) return;
        capture(records);
        dispatch();
      });
      observer = current;
    }
    for (const [target, options] of next) observer.observe(target, options);
  };
  return {
    subscribe(interests, receive) {
      const consumer = { interests: disposed ? [] : normalize(doc, interests), receive };
      if (!disposed) {
        drain();
        consumers.add(consumer);
        configure();
        dispatch();
      }
      return {
        get active() {
          return consumers.has(consumer);
        },
        update(next) {
          if (!consumers.has(consumer)) return;
          const normalized = normalize(doc, next);
          drain();
          consumer.interests = normalized;
          configure();
          dispatch();
        },
        unsubscribe() {
          if (!consumers.has(consumer)) return;
          drain();
          consumers.delete(consumer);
          configure();
          dispatch();
        }
      };
    },
    dispose() {
      disposed = true;
      consumers.clear();
      deliveries.length = 0;
      observer?.disconnect();
      observer = void 0;
      plans.clear();
    }
  };
}

// src/theme/client/runtime/wallpaper-controller.ts
var VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v)$/i;
var MAX_BLOB_FALLBACK_BYTES = 8 * 1024 * 1024;
var WallpaperController = class {
  enabled = false;
  mediaPath = "";
  mediaKind = "image";
  opacity = 0.42;
  blurPx = 0;
  dimOpacity = 0.28;
  convOverlay = null;
  fit = "cover";
  pauseOnBlur = true;
  doc;
  win;
  attached = false;
  rootEl = null;
  videoEl = null;
  imageEl = null;
  objectUrl = null;
  observeDom;
  observation = null;
  renderToken = 0;
  bootRequest = null;
  mediaRequest = null;
  onBlurOrHidden = () => {
    if (!this.enabled || !this.pauseOnBlur) return;
    if (this.doc.visibilityState === "hidden" || !this.doc.hasFocus()) {
      this.pauseVideo();
    }
  };
  onFocusOrVisible = () => {
    if (!this.enabled) return;
    if (this.pauseOnBlur && (this.doc.visibilityState === "hidden" || !this.doc.hasFocus())) {
      this.pauseVideo();
    } else if (this.doc.visibilityState !== "hidden" || !this.pauseOnBlur) {
      this.resumeVideo();
    }
  };
  constructor(config) {
    this.doc = config.doc ?? document;
    this.win = config.win ?? window;
    this.observeDom = config.observeDom ?? createPrismDomObserver(this.doc).subscribe;
    this.configure(config);
  }
  /**
   * Apply wallpaper settings and render or tear down the wallpaper backdrop.
   * @param config - Partial configuration update.
   */
  configure(config) {
    const source = `${this.mediaKind}:${this.mediaPath}`;
    this.bootRequest?.abort();
    this.bootRequest = null;
    if (typeof config.mediaPath === "string") {
      this.mediaPath = config.mediaPath.trim();
      this.mediaKind = config.mediaKind ?? (VIDEO_EXT_RE.test(this.mediaPath) ? "video" : "image");
    } else if (config.mediaKind) {
      this.mediaKind = config.mediaKind;
    }
    if (typeof config.opacity === "number") {
      this.opacity = Math.max(0.05, Math.min(0.85, config.opacity));
    }
    if (typeof config.blurPx === "number") {
      this.blurPx = Math.max(0, Math.min(24, config.blurPx));
    }
    if (typeof config.dimOpacity === "number") {
      this.dimOpacity = Math.max(0, Math.min(0.85, config.dimOpacity));
    }
    if (config.convOverlay === null) this.convOverlay = null;
    else if (typeof config.convOverlay === "number" && Number.isFinite(config.convOverlay)) {
      this.convOverlay = Math.max(0, Math.min(1, config.convOverlay));
    }
    if (config.fit === "cover" || config.fit === "contain") {
      this.fit = config.fit;
    }
    if (typeof config.pauseOnBlur === "boolean") {
      this.pauseOnBlur = config.pauseOnBlur;
    }
    if (typeof config.enabled === "boolean") {
      this.enabled = config.enabled;
    }
    if (!this.enabled || !this.mediaPath) {
      this.destroy();
      return;
    }
    this.attach();
    if (`${this.mediaKind}:${this.mediaPath}` === source && (this.imageEl || this.videoEl || this.mediaRequest)) {
      this.syncPresentation();
      if (!this.pauseOnBlur || this.doc.visibilityState !== "hidden" && this.doc.hasFocus()) this.resumeVideo();
      else this.onBlurOrHidden();
    } else void this.renderWallpaper();
  }
  syncPresentation() {
    const root = this.rootEl;
    if (!root) return;
    if (this.convOverlay === null) this.doc.documentElement.style.removeProperty("--ag-prism-wp-conv-scrim");
    else this.doc.documentElement.style.setProperty("--ag-prism-wp-conv-scrim", `${Math.round(this.convOverlay * 100)}%`);
    root.style.setProperty("--ag-wp-opacity", String(this.opacity));
    root.style.setProperty("--ag-wp-blur", `${this.blurPx}px`);
    root.style.setProperty("--ag-wp-dim", String(this.dimOpacity));
    root.style.setProperty("--ag-wp-fit", this.fit);
    const media = this.imageEl ?? this.videoEl;
    if (media) {
      media.style.opacity = String(this.opacity);
      media.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : "none";
      media.style.objectFit = this.fit;
    }
    const scrim = root.querySelector(".ag-prism-wallpaper-scrim");
    if (scrim) scrim.style.opacity = String(this.dimOpacity);
  }
  /** Pull wallpaper settings from host RPC when enabled in boot metadata. */
  async syncFromHostIfBootFlagEnabled() {
    if (!getPrismBootFlags(this.doc).wallpaperEnabled) return;
    this.bootRequest?.abort();
    const request = new AbortController();
    this.bootRequest = request;
    try {
      const state = await callPrismApi("/prism-api/wallpaper/rpc", {
        method: "POST",
        body: { action: "get-config" },
        signal: request.signal,
        doc: this.doc
      });
      if (request.signal.aborted || this.bootRequest !== request) return;
      if (state.enabled && state.mediaPath) {
        const nextKind = state.mediaKind ?? (state.mediaType === "video" ? "video" : state.mediaType === "image" ? "image" : void 0);
        const cfg = {
          enabled: true,
          mediaPath: state.mediaPath
        };
        if (nextKind !== void 0) cfg.mediaKind = nextKind;
        if (typeof state.opacity === "number") cfg.opacity = state.opacity;
        if (typeof state.blurPx === "number") cfg.blurPx = state.blurPx;
        if (typeof state.dimOverlay === "number") cfg.dimOpacity = state.dimOverlay;
        else if (typeof state.dimOpacity === "number") cfg.dimOpacity = state.dimOpacity;
        if (state.convOverlay === null || typeof state.convOverlay === "number") cfg.convOverlay = state.convOverlay;
        if (state.fit === "cover" || state.fit === "contain") cfg.fit = state.fit;
        if (typeof state.pauseOnBlur === "boolean") cfg.pauseOnBlur = state.pauseOnBlur;
        this.configure(cfg);
      }
    } catch {
    } finally {
      if (this.bootRequest === request) this.bootRequest = null;
    }
  }
  /** Attach window visibility/blur listeners and browser-hole DOM observer. */
  attach() {
    if (!this.enabled || this.attached) return;
    this.win.addEventListener("blur", this.onBlurOrHidden);
    this.win.addEventListener("focus", this.onFocusOrVisible);
    this.doc.addEventListener("visibilitychange", this.onFocusOrVisible);
    this.observation = this.observeDom([
      { target: this.doc.body, options: {
        attributes: true,
        subtree: true,
        childList: true,
        attributeFilter: ["data-has-browser-hole", "data-browser-hole"]
      } }
    ], () => {
      this.syncBrowserHoleState();
    });
    this.attached = true;
  }
  /** Release active video decoders, remove backdrop DOM, and detach listeners. */
  destroy() {
    this.enabled = false;
    this.bootRequest?.abort();
    this.bootRequest = null;
    this.mediaRequest?.abort();
    this.mediaRequest = null;
    this.renderToken += 1;
    this.releaseMediaElements();
    if (this.rootEl) {
      this.rootEl.remove();
      this.rootEl = null;
    }
    this.observation?.unsubscribe();
    this.observation = null;
    const html = this.doc.documentElement;
    html.removeAttribute("data-ag-cs-wallpaper");
    html.removeAttribute("data-ag-prism-wallpaper");
    html.removeAttribute("data-ag-prism-wallpaper-hole");
    html.style.removeProperty("--ag-prism-wp-conv-scrim");
    if (!this.attached) return;
    this.win.removeEventListener("blur", this.onBlurOrHidden);
    this.win.removeEventListener("focus", this.onFocusOrVisible);
    this.doc.removeEventListener("visibilitychange", this.onFocusOrVisible);
    this.attached = false;
  }
  async renderWallpaper() {
    const token = ++this.renderToken;
    this.mediaRequest?.abort();
    this.mediaRequest = null;
    const html = this.doc.documentElement;
    html.setAttribute("data-ag-cs-wallpaper", "true");
    html.setAttribute("data-ag-prism-wallpaper", "on");
    const root = this.ensureRoot();
    root.style.setProperty("--ag-wp-opacity", String(this.opacity));
    root.style.setProperty("--ag-wp-blur", `${this.blurPx}px`);
    root.style.setProperty("--ag-wp-dim", String(this.dimOpacity));
    root.style.setProperty("--ag-wp-fit", this.fit);
    this.syncBrowserHoleState();
    const streamUrl = buildPrismApiUrl(
      `/prism-api/wallpaper/media?path=${encodeURIComponent(this.mediaPath)}`,
      true,
      this.doc
    );
    if (this.mediaKind === "image") {
      const request = new AbortController();
      this.mediaRequest = request;
      try {
        const resolvedSrc = await this.resolveWithSmallBlobFallback(streamUrl, request.signal);
        if (request.signal.aborted || token !== this.renderToken || !this.enabled) {
          if (resolvedSrc !== streamUrl) URL.revokeObjectURL(resolvedSrc);
          return;
        }
        this.mountImage(root, resolvedSrc);
        if (resolvedSrc !== streamUrl) this.objectUrl = resolvedSrc;
      } finally {
        if (this.mediaRequest === request) this.mediaRequest = null;
      }
    } else {
      this.mountVideo(root, streamUrl);
    }
  }
  async resolveWithSmallBlobFallback(streamUrl, signal) {
    try {
      const response = await fetch(streamUrl, { credentials: "same-origin", signal });
      if (!response.ok) return streamUrl;
      const contentLenHeader = response.headers.get("content-length");
      const declaredLen = contentLenHeader ? Number.parseInt(contentLenHeader, 10) : 0;
      if (declaredLen > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl;
      }
      const blob = await response.blob();
      if (signal.aborted || blob.size > MAX_BLOB_FALLBACK_BYTES) {
        return streamUrl;
      }
      return URL.createObjectURL(blob);
    } catch {
      return streamUrl;
    }
  }
  ensureRoot() {
    if (this.rootEl) return this.rootEl;
    const existing = this.doc.getElementById("ag-prism-wallpaper-root");
    if (existing instanceof HTMLDivElement) {
      this.rootEl = existing;
      return existing;
    }
    const root = this.doc.createElement("div");
    root.id = "ag-prism-wallpaper-root";
    root.className = "ag-prism-wallpaper-root";
    root.setAttribute("aria-hidden", "true");
    root.setAttribute("data-testid", "prism-wallpaper-root");
    const surface = this.doc.querySelector("[data-prism-conversation-surface]") ?? this.doc.body;
    surface.prepend(root);
    this.rootEl = root;
    return root;
  }
  mountImage(root, src) {
    this.releaseMediaElements();
    const img = this.doc.createElement("img");
    img.className = "ag-prism-wallpaper-media";
    img.alt = "";
    img.decoding = "async";
    img.src = src;
    img.style.objectFit = this.fit;
    img.style.opacity = String(this.opacity);
    img.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : "none";
    const scrim = this.doc.createElement("div");
    scrim.className = "ag-prism-wallpaper-scrim";
    scrim.style.opacity = String(this.dimOpacity);
    root.replaceChildren(img, scrim);
    this.imageEl = img;
    this.syncPresentation();
  }
  mountVideo(root, src) {
    this.releaseMediaElements();
    const video = this.doc.createElement("video");
    video.className = "ag-prism-wallpaper-media";
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.autoplay = true;
    video.preload = "metadata";
    video.src = src;
    video.style.objectFit = this.fit;
    video.style.opacity = String(this.opacity);
    video.style.filter = this.blurPx > 0 ? `blur(${this.blurPx}px)` : "none";
    const scrim = this.doc.createElement("div");
    scrim.className = "ag-prism-wallpaper-scrim";
    scrim.style.opacity = String(this.dimOpacity);
    root.replaceChildren(video, scrim);
    this.videoEl = video;
    this.syncPresentation();
    if (this.pauseOnBlur && (this.doc.visibilityState === "hidden" || !this.doc.hasFocus())) {
      this.pauseVideo();
    } else {
      void Promise.resolve(video.play()).catch(() => void 0);
    }
  }
  pauseVideo() {
    if (this.videoEl) {
      this.videoEl.pause();
    }
    this.rootEl?.setAttribute("data-paused", "true");
  }
  resumeVideo() {
    this.rootEl?.removeAttribute("data-paused");
    if (this.videoEl) {
      void Promise.resolve(this.videoEl.play()).catch(() => void 0);
    }
  }
  syncBrowserHoleState() {
    const surface = this.doc.querySelector("[data-prism-conversation-surface]");
    if (surface && this.rootEl && this.rootEl.parentElement !== surface) surface.prepend(this.rootEl);
    const hole = this.doc.querySelector('[data-has-browser-hole="true"], [data-browser-hole="true"]');
    const html = this.doc.documentElement;
    if (hole) {
      html.setAttribute("data-ag-prism-wallpaper-hole", "true");
    } else {
      html.removeAttribute("data-ag-prism-wallpaper-hole");
    }
  }
  releaseMediaElements() {
    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.removeAttribute("src");
      try {
        this.videoEl.load();
      } catch {
      }
      this.videoEl.remove();
      this.videoEl = null;
    }
    if (this.imageEl) {
      this.imageEl.removeAttribute("src");
      this.imageEl.remove();
      this.imageEl = null;
    }
    this.revokeObjectUrl();
  }
  revokeObjectUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
};

// src/theme/client/deferred/wallpaper.ts
function create(config) {
  return new WallpaperController(config);
}

function __prismEnsureStyles(){for(const [id,css] of __prismStyles){if(!document.querySelector('style[data-prism-package-style='+JSON.stringify(id)+']')){const tag=document.createElement('style');tag.dataset.prismPackageStyle=id;tag.textContent=css;document.head.appendChild(tag)}}}

const output={...module.exports};for(const name of ['create','component']){const original=output[name];if(typeof original==='function')output[name]=function(...args){__prismEnsureStyles();return original(...args)}}return output}});
