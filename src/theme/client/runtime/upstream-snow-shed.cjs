// SPDX-License-Identifier: GPL-3.0-only
// Obsidian Prism 1.0.9-beta.10, RMvdesi and contributors.
// Retained coverage sampler and mist/dust/flake engine from src/runtime/holiday-snow-enhancer.js.
// Pinned commit 6a8919dd41ee5db907692d79cbf7094f18787456; SHA-256 c4b6e67040d1cb3e96b87dc8716380668a0e9290098788524be9ada1c1c0d14c.
// Harness owns this canvas and RAF lifetime; foreign-host callback interception is omitted.
'use strict'
const fn = v => typeof v === 'function';
const LOGIC_H = 112, RIDGE_Y = 16, MAX_PARTICLES = 128;
const TYPE_COOLDOWN_MS = 85, BURST_COOLDOWN_MS = 260, MIN_SNOW_LOAD = 0.04, SAMPLE_COLS = 64;
  const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
  const ZERO_COVERAGE = Object.freeze({ globalLoad: 0, localLoad: 0, heightFactor: 0, effectiveLoad: 0, burstLoad: 0, activeXs: Object.freeze([]) });

  function measureSnowCoverage(overlayEl, caretRatio, customSampler) {
    if (fn(customSampler)) {
      const raw = customSampler(overlayEl, caretRatio);
      if (!raw || typeof raw !== 'object') return ZERO_COVERAGE;
      const gLoad = clamp01(Number(raw.globalLoad));
      const hFactor = clamp01(raw.heightFactor !== undefined ? Number(raw.heightFactor) : gLoad);
      const wGlobal = clamp01(gLoad * (0.15 + 0.85 * hFactor));
      const lLoad = raw.localLoad !== undefined ? clamp01(Number(raw.localLoad)) : wGlobal;
      const eff = raw.effectiveLoad !== undefined
        ? clamp01(Number(raw.effectiveLoad))
        : Math.max(lLoad * 0.55 + wGlobal * 0.45, wGlobal * 0.65);
      const burst = raw.burstLoad !== undefined ? clamp01(Number(raw.burstLoad)) : wGlobal;
      return { globalLoad: gLoad, localLoad: lLoad, heightFactor: hFactor, effectiveLoad: eff, burstLoad: burst, activeXs: Array.isArray(raw.activeXs) ? raw.activeXs : [] };
    }

    const hostCv = overlayEl?.querySelector?.('canvas') || null;
    if (!hostCv) return ZERO_COVERAGE;
    const cw = hostCv.width | 0;
    const ch = hostCv.height | 0;
    if (cw < 8 || ch < 8) return ZERO_COVERAGE;
    const hostCtx = hostCv.getContext?.('2d');
    if (!fn(hostCtx?.getImageData)) return ZERO_COVERAGE;

    // Official mEd snow ridge sits in bottom 64%..80% vertical band (e.g. y=79..99 on 124px canvas)
    const y0 = Math.max(0, Math.floor(ch * 0.64));
    const y1 = Math.min(ch, Math.max(y0 + 1, Math.ceil(ch * 0.8)));
    const bandH = y1 - y0;
    let data;
    try { data = hostCtx.getImageData(0, y0, cw, bandH)?.data; } catch { return ZERO_COVERAGE; }
    if (!data || data.length < cw * bandH * 4) return ZERO_COVERAGE;

    const hasCaret = Number.isFinite(caretRatio);
    const clampedCaret = hasCaret ? Math.max(0.05, Math.min(0.95, caretRatio)) : 0.5;
    const cols = Math.min(SAMPLE_COLS, cw);
    const yStep = bandH > 12 ? 2 : 1;
    const sampledRows = Math.max(1, Math.ceil(bandH / yStep));

    let coveredCols = 0;
    let heightSum = 0;
    let localTotal = 0;
    let localCovered = 0;
    let localHeightSum = 0;
    const activeXs = [];

    for (let c = 0; c < cols; c++) {
      const u = (c + 0.5) / cols;
      const x = Math.min(cw - 1, Math.floor(u * cw));
      let snowRows = 0;
      for (let ry = 0; ry < bandH; ry += yStep) {
        const idx = (ry * cw + x) * 4;
        if (data[idx + 3] >= 28 && data[idx] + data[idx + 1] + data[idx + 2] >= 420) snowRows += 1;
      }
      const colFrac = snowRows / sampledRows;
      if (colFrac > 0) {
        coveredCols += 1;
        heightSum += colFrac;
        activeXs.push(u);
      }
      if (hasCaret && Math.abs(u - clampedCaret) <= 0.12) {
        localTotal += 1;
        if (colFrac > 0) {
          localCovered += 1;
          localHeightSum += colFrac;
        }
      }
    }
    if (coveredCols === 0) return ZERO_COVERAGE;

    const globalLoad = coveredCols / cols;
    const heightFactor = clamp01(heightSum / coveredCols);
    const weightedGlobal = clamp01(globalLoad * (0.15 + 0.85 * heightFactor));
    const localHeight = localCovered > 0 ? clamp01(localHeightSum / localCovered) : 0;
    const localLoad = hasCaret && localTotal > 0
      ? clamp01((localCovered / localTotal) * (0.15 + 0.85 * localHeight))
      : weightedGlobal;
    const effectiveLoad = Math.max(localLoad * 0.55 + weightedGlobal * 0.45, weightedGlobal * 0.65);

    return { globalLoad, localLoad, heightFactor, effectiveLoad, burstLoad: weightedGlobal, activeXs };
  }


function createSnowShed({ doc: D, win: W, isSuspended, isLight }) {
  const R = Math.random;
  const nowMs = () => W.performance.now();
  const h = { getAttribute: () => isLight() ? 'light' : 'dark' };
  const susp = isSuspended;
  const oR = W.requestAnimationFrame.bind(W), oC = W.cancelAnimationFrame.bind(W);
  const rF = oR, cF = oC;
  const pool = [];
  let dead = false, cv = null, ctx = null, activeShell = null, cvWidth = 0, cvDpr = 1;
  let sR = 0, prevTs = 0, writeCursor = 0, lastTypeAt = -Infinity, lastBurstAt = -Infinity, lastSnowLoad = 0;
  let spriteTheme = '', mistSprite = null, dustSprite = null;
    const clr = () => {
      if (sR) { if (oC) cF(sR); sR = 0; }
      if (cv) { cv.remove?.(); cv = null; }
      ctx = activeShell = null; cvWidth = prevTs = writeCursor = 0; pool.length = 0;
    };

    const bakeRadialSprite = (size, stops) => {
      const c = D.createElement?.('canvas');
      if (!c) return null;
      c.width = size; c.height = size;
      const c2 = c.getContext?.('2d');
      if (c2 && fn(c2.createRadialGradient) && fn(c2.fillRect)) {
        const half = size / 2, g = c2.createRadialGradient(half, half, 0, half, half, half);
        for (const [pos, col] of stops) g.addColorStop(pos, col);
        c2.fillStyle = g; c2.fillRect(0, 0, size, size);
      }
      return c;
    };

    const ensureSprites = (isLight) => {
      const key = isLight ? 'light' : 'dark';
      if (spriteTheme === key && mistSprite && dustSprite) return;
      spriteTheme = key;
      mistSprite = bakeRadialSprite(32, isLight
        ? [[0, 'rgba(148,184,220,0.92)'], [0.28, 'rgba(164,196,228,0.62)'], [0.58, 'rgba(176,204,232,0.22)'], [0.82, 'rgba(186,212,236,0.05)'], [1, 'rgba(186,212,236,0)']]
        : [[0, 'rgba(238,246,255,0.92)'], [0.28, 'rgba(220,236,255,0.58)'], [0.58, 'rgba(206,228,252,0.20)'], [0.82, 'rgba(196,222,250,0.05)'], [1, 'rgba(196,222,250,0)']]);
      dustSprite = bakeRadialSprite(12, isLight
        ? [[0, 'rgba(138,176,214,0.95)'], [0.45, 'rgba(156,190,224,0.45)'], [1, 'rgba(156,190,224,0)']]
        : [[0, 'rgba(244,249,255,0.96)'], [0.45, 'rgba(220,236,255,0.46)'], [1, 'rgba(220,236,255,0)']]);
    };

    const pushParticle = (p) => { if (pool.length < MAX_PARTICLES) pool.push(p); else { pool[writeCursor] = p; writeCursor = (writeCursor + 1) % MAX_PARTICLES; } };

    const pickSnowX = (w, isType, caretRatio, activeXs) => {
      const pad = 12, clampX = (x) => Math.max(pad, Math.min(w - pad, x));
      const hasCaret = isType && Number.isFinite(caretRatio), targetU = hasCaret ? Math.max(0.05, Math.min(0.95, caretRatio)) : 0.5;
      if (activeXs && activeXs.length > 0) {
        let candidates = activeXs;
        if (hasCaret && R() < 0.8) { const near = activeXs.filter((u) => Math.abs(u - targetU) <= 0.16); if (near.length > 0) candidates = near; }
        const u = candidates[(R() * candidates.length) | 0];
        return clampX(u * w + (R() - 0.5) * (w / SAMPLE_COLS) * 1.6);
      }
      if (hasCaret && R() < 0.78) return clampX(targetU * w + (R() + R() - 1) * 90);
      return pad + R() * Math.max(20, w - pad * 2);
    };

    const spawnParticles = (w, isType, caretRatio, cov) => {
      const load = isType ? cov.effectiveLoad : cov.burstLoad, norm = clamp01((load - MIN_SNOW_LOAD) / (1 - MIN_SNOW_LOAD)), activeXs = cov.activeXs;
      let mistCount, dustCount, flakeCount;
      if (isType) {
        if (load < 0.3) { mistCount = 2 + Math.round(norm * 5); dustCount = 3 + Math.round(norm * 8); flakeCount = 0; }
        else if (load < 0.65) { const mid = (load - 0.3) / 0.35; mistCount = 4 + Math.round(mid * 4); dustCount = 6 + Math.round(mid * 6); flakeCount = 1 + (mid > 0.5 ? 1 : 0); }
        else { const hi = Math.min(1, (load - 0.65) / 0.35); mistCount = 7 + Math.round(hi * 5); dustCount = 10 + Math.round(hi * 6); flakeCount = 2 + Math.round(hi * 2); }
      } else {
        mistCount = Math.max(6, Math.round(6 + norm * 24)); dustCount = Math.max(10, Math.round(10 + norm * 34)); flakeCount = load >= 0.3 ? Math.round(3 + norm * 7) : 0;
      }
      const spreadScale = 0.72 + norm * 0.55, sizeScale = 0.8 + norm * 0.55, mistBaseAlpha = 0.055 + norm * 0.115;
      const emitLayer = (count, kind, make) => { for (let i = 0; i < count; i++) pushParticle({ x: pickSnowX(w, isType, caretRatio, activeXs), kind, age: 0, phase: R() * 6.283, ...make() }); };
      emitLayer(mistCount, 0, () => ({ y: RIDGE_Y + (R() - 0.5) * 4, vx: (R() - 0.5) * 34 * spreadScale, vy: -6 + R() * 20, r: (10 + R() * 10) * sizeScale, alpha: mistBaseAlpha * (0.78 + R() * 0.42), life: 0.52 + R() * 0.28, sway: 6 + R() * 8, freq: 2.8 + R() * 2.2, drag: 1.9 + R() * 0.7, g: 18 + R() * 24 }));
      emitLayer(dustCount, 1, () => ({ y: RIDGE_Y + (R() - 0.5) * 4, vx: (R() - 0.5) * 58 * spreadScale, vy: -8 + R() * 26, r: 0.6 + R() * 0.8, alpha: 0.32 + norm * 0.34 + R() * 0.18, life: 0.46 + R() * 0.32, sway: 8 + R() * 10, freq: 4.2 + R() * 3.3, drag: 2.2 + R() * 1.2, g: 35 + R() * 40 }));
      emitLayer(flakeCount, 2, () => ({ y: RIDGE_Y + (R() - 0.5) * 3, vx: (R() - 0.5) * 42 * spreadScale, vy: -12 + R() * 28, r: 1.4 + R() * 0.7, alpha: 0.45 + norm * 0.32 + R() * 0.12, life: 0.52 + R() * 0.3, sway: 10 + R() * 10, freq: 4.0 + R() * 2.6, drag: 1.6 + R() * 0.7, g: 55 + R() * 40 }));
    };

    const stepShed = (ts) => {
      sR = 0;
      if (dead || susp() || !oR || !cv || !ctx || cv.isConnected === false) return clr();
      const dt = prevTs ? Math.min(0.05, Math.max(0.004, (ts - prevTs) / 1000)) : 0.016;
      prevTs = ts;
      if (fn(ctx.setTransform)) ctx.setTransform(cvDpr, 0, 0, cvDpr, 0, 0);
      ctx.clearRect(0, 0, cvWidth, LOGIC_H);
      const isLight = h?.getAttribute?.('data-ag-cs-theme') === 'light';
      ensureSprites(isLight);
      const canDrawImg = fn(ctx.drawImage) && mistSprite && dustSprite;
      let writeIdx = 0;
      for (let i = 0; i < pool.length; i++) {
        const p = pool[i];
        p.age += dt;
        if (p.age >= p.life) continue;
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp; p.vy = p.vy * damp + p.g * dt;
        const swayVx = p.sway ? Math.sin(p.age * p.freq + p.phase) * p.sway : 0;
        p.x += (p.vx + swayVx) * dt; p.y += p.vy * dt;
        if (p.y > LOGIC_H + 24 || p.x < -32 || p.x > cvWidth + 32) continue;
        const progress = p.age / p.life, rem = 1 - progress, fadeIn = p.age < 0.06 ? p.age / 0.06 : 1, a = p.alpha * fadeIn * rem * rem;
        if (a > 0.005) {
          ctx.globalAlpha = a;
          if (canDrawImg) {
            const isMist = p.kind === 0, rad = isMist ? p.r * (0.7 + 0.9 * progress) : p.r * (p.kind === 2 ? 2.1 : 1.9);
            ctx.drawImage(isMist ? mistSprite : dustSprite, p.x - rad, p.y - rad, rad * 2, rad * 2);
          } else if (fn(ctx.beginPath) && fn(ctx.arc) && fn(ctx.fill)) {
            ctx.fillStyle = isLight ? '#94b8dc' : '#dcecff'; ctx.beginPath(); ctx.arc(p.x, p.y, p.kind === 0 ? p.r * 0.4 : p.r, 0, 6.2832); ctx.fill();
          }
        }
        pool[writeIdx++] = p;
      }
      pool.length = writeIdx;
      if (writeCursor >= pool.length) writeCursor = 0;
      if (pool.length === 0) return clr();
      sR = rF(stepShed);
    };

    const ensureCanvas = (sh, w) => {
      const nextDpr = Math.min(Math.max(Number(W.devicePixelRatio) || 1, 1), 2);
      if (cv && ctx && activeShell === sh && cv.isConnected !== false) {
        if (cvWidth !== w || cvDpr !== nextDpr) {
          cvWidth = w; cvDpr = nextDpr; cv.width = Math.round(w * nextDpr); cv.height = Math.round(LOGIC_H * nextDpr);
          if (!fn(ctx.setTransform) && nextDpr !== 1) ctx.scale?.(nextDpr, nextDpr);
        }
        return true;
      }
      if (cv) { cv.remove?.(); cv = ctx = null; }
      const c = D.createElement('canvas'), c2 = c?.getContext?.('2d');
      if (!c2) return false;
      c.className = 'ag-cs-snow-shed-cv'; c.width = Math.round(w * nextDpr); c.height = Math.round(LOGIC_H * nextDpr);
      if (!fn(c2.setTransform) && nextDpr !== 1) c2.scale?.(nextDpr, nextDpr);
      sh.appendChild(c); cv = c; ctx = c2; activeShell = sh; cvWidth = w; cvDpr = nextDpr;
      return true;
    };


  return {
    trigger(overlay, shell, width, opts = {}) {
      const isType = opts.mode === 'type', now = nowMs();
      if (dead || susp() || !overlay?.isConnected || !shell?.isConnected || !shell.contains(overlay)) return false;
      if (isType ? now - lastTypeAt < TYPE_COOLDOWN_MS : now - lastBurstAt < BURST_COOLDOWN_MS) return false;
      let cov;
      try { cov = measureSnowCoverage(overlay, opts.caretRatio); } catch { return false; }
      const load = isType ? cov.effectiveLoad : cov.burstLoad;
      lastSnowLoad = load;
      if (load < MIN_SNOW_LOAD || width < 80 || !ensureCanvas(shell, Math.round(width))) return false;
      if (isType) lastTypeAt = now; else lastBurstAt = now;
      spawnParticles(width, isType, opts.caretRatio, cov);
      if (!sR) { prevTs = 0; sR = rF(stepShed); }
      return true;
    },
    resize(width) { if (cv && activeShell) ensureCanvas(activeShell, Math.round(width)); },
    clear: clr,
    getStatus: () => ({ particleCount: pool.length, snowLoad: lastSnowLoad, active: Boolean(cv) }),
    destroy() { dead = true; clr(); mistSprite = dustSprite = null; },
  };
}
module.exports = { measureSnowCoverage, createSnowShed };
