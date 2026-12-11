// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi / Obsidian Prism. See LICENSE, NOTICE and NOTICE.upstream.
// Retained from RMvdesi/obsidian-prism@6a8919dd41ee5db907692d79cbf7094f18787456
// vendor/wallpaper/optics-vars-applier.js (1.0.9-beta.10).
// Modified 2026-12-09: private CJS registry, explicit sibling requires, native surface
// output maps in place of host DOM writes. Curator, stage/living, grain and parallax
// scheduling stay with the caller; createCssVarsApplier delivers their visual input.
// Theme adaptation: resolveDarkStageProfile is replaced by the supplied native
// profile. Original hard-coded `false` polarity arguments now use profile.isLight;
// light contrast diagnostics use p15Luma, and light titlebars retain their alpha.
// The original zonal/palette/spectrum/contrast/spatial algorithm sequence follows.
(function () {
  'use strict';
  // Keep this map literal so esbuild can see every sibling at build time. The
  // registry is module-local and is never copied to window/globalThis.
  const modules = Object.assign(Object.create(null), {
    __agPrismWpOpticsColor: require('./optics-color.cjs'),
    __agPrismWpOpticsVision: require('./optics-vision.cjs'),
    __agPrismWpOpticsDna: require('./optics-dna.cjs'),
    __agPrismWpOpticsTokens: require('./optics-tokens.cjs'),
  });
  const pick = (key) => modules[key];
  const cMod = pick('__agPrismWpOpticsColor'), vMod = pick('__agPrismWpOpticsVision');
  const dMod = pick('__agPrismWpOpticsDna'), tMod = pick('__agPrismWpOpticsTokens');
  const { clampNum: cl, rgbTuple, rgbCss, rgbToHex } = cMod;
  const WP = '--ag-prism-wp-';
  const AP_KEYS = 'ap-l:apL ap-t:apT ap-r:apR ap-b:apB ap-w:apW ap-h:apH sb-ap-t:sbApT sb-ap-b:sbApB sb-ap-h:sbApH plaque-left:plaqueLeft'.split(' ').map((s) => s.split(':'));
  const DP_KEYS = 'vibrant-rgb:vibrantTuple vibrant-hex:vibrantHex vibrant-soft:vibrantSoft vibrant-border:vibrantBorder muted-rgb:mutedTuple muted-hex:mutedHex surface-tint-rgb:surfaceTintTuple surface-paper-bg:surfacePaperBg surface-border:surfaceBorder refract-color:refractColor'.split(' ').map((s) => s.split(':'));
  const f3 = (v) => v.toFixed(3), n3 = (v) => String(+v.toFixed(3));
  const vars = (pairs, prefix = '') => Object.fromEntries(pairs.map(([k, v]) => [k.startsWith('--') ? k : prefix + k, String(v)]));

  /** No DOM, timers, renderer allocation or host state mutation in this resolver. */
  function resolveWallpaperSurfaceVisual(input) {
    const { optics: adv, profile: prof, layoutMetrics: lm } = input;
    const light = Boolean(prof.isLight), mood = adv.directorMood || 'auto';
    const stage = adv.stage === 'island' || adv.stage === 'aperture' ? adv.stage : 'melt';
    const mediaTag = input.mediaTag || 'CANVAS', curMk = input.mediaKey || '';
    let dnaData = input.dna, paletteData = input.paletteData;
    const rawFbDna = !dnaData || Boolean(dnaData.isFallbackDna) || (dnaData.pixelCount || 0) < 4;
    if (rawFbDna && curMk) {
      // Native light and dark analyses are independent: never borrow dark DNA for light.
      const cached = dMod.getCachedDna(curMk, light ? 'light' : 'dark');
      if (cached && !cached.isFallbackDna && (cached.pixelCount || 0) >= 4) {
        dnaData = cached;
        if (!paletteData || paletteData.isFallbackDna || (paletteData.pixelCount || 0) < 4) paletteData = cached;
      }
    }
    const isFbDna = !dnaData || Boolean(dnaData.isFallbackDna) || (dnaData.pixelCount || 0) < 4;
    const coldExtWait = Boolean(isFbDna && mediaTag !== 'CANVAS');
    const fbSeedRgb = coldExtWait ? [148, 156, 170] : prof.accentRgb;
    const dna = isFbDna ? Object.assign(dMod.buildFallbackDna(fbSeedRgb, light), { isFallbackDna: true }) : dnaData;
    const staleFbPal = Boolean(paletteData && (paletteData.isFallbackDna || (!isFbDna && paletteData !== dna && (paletteData.pixelCount || 0) === 0)));
    const pal = (!paletteData || staleFbPal) ? dna : paletteData;
    const sws = pal.swatches || [];
    const activeSw = sws[Math.round(cl(adv.selectedSwatchIndex, 0, Math.max(0, sws.length - 1), 0))] || { rgb: fbSeedRgb };
    const activeRimRgb = (activeSw.rgb || fbSeedRgb).slice();

    const exp = cl(input.exposure, 0.05, 0.95, 0.4), expT = cl((exp - 0.05) / 0.9, 0, 1, 0.39);
    const rawB = cl(input.blurPx, 0, 24, 0), eco = Boolean(input.performanceEco);
    const isCust = input.customized !== false, blurPx = eco && !isCust ? 0 : rawB;
    const mediaOp = cl(0.28 + Math.pow(expT, 0.72) * 0.72, 0.28, 1, 0.64);
    const fit = input.fit === 'contain' ? 'contain' : 'cover';
    const blurPad = blurPx > 0 ? Math.min(48, Math.ceil(blurPx * 2)) : 0;
    const tintOn = adv.adaptiveTint !== false, tintVal = tintOn ? '1' : '0';
    const tok = cMod.deriveCohesiveSurfaceTokens(tintOn && !coldExtWait ? activeRimRgb : fbSeedRgb, prof, cl(adv.surfaceCohesion, 0, 1, 0.75));
    const mTok = tMod.resolveDirectorMoodTokens(mood, dna, light);
    const xp = tMod.computeCrossThemeProtection(dna, light, mood);
    const wcag = adv.wcagLock !== false, sMode = (mood === 'focus' || stage === 'island') ? 'smoked' : 'clear';
    const highlightRolloff = xp.highlightRolloff;
    const isVid = mediaTag === 'VIDEO', isLive = mediaTag === 'LIVE_SCENE';
    const vidOrLiveBlurOn = (isVid || isLive) && blurPx > 0.2;
    const blurStr = `${blurPx > 0 && blurPx < 1 ? +blurPx.toFixed(1) : Math.round(blurPx)}px`;
    let fExpr = 'none';
    if (isVid || isLive) { if (vidOrLiveBlurOn) fExpr = `blur(${blurStr})`; }
    else {
      const fp = [];
      if (blurPx > 0) fp.push(`blur(${blurStr})`);
      if (highlightRolloff > 0) fp.push(`brightness(${highlightRolloff}) contrast(1.04) saturate(1.04)`);
      if (fp.length) fExpr = fp.join(' ');
    }
    const zDna = coldExtWait
      ? { ...dna, meanLuma: 0.58, p85Luma: 0.72, topRowGlare: 0.58, gridLuma: [[0.58, 0.58, 0.58, 0.58], [0.58, 0.58, 0.58, 0.58], [0.58, 0.58, 0.58, 0.58]] }
      : dna;
    const z = tMod.computeZonalSmokedGlassAlphas(zDna, mood, exp, light, wcag, sMode);
    const gRgb = Array.isArray(tok.glassRgb) && tok.glassRgb.length >= 3 ? tok.glassRgb : tok.l1, gCss = tok.glassCss || rgbTuple(gRgb);
    const gRim = tok.glassRimCss || 'rgba(255,255,255,0.09)', gBd = tok.glassBorderCss || 'rgba(255,255,255,0.08)';
    const readA = cl(z.readingAlpha, 0.1, 0.86, 0.36);
    const sideA = cl(z.sidebarAlpha, 0.34, 0.88, 0.54), topA = cl(z.topbarAlpha, 0.2, 0.90, 0.68);
    const auxA = cl(z.auxAlpha, 0.44, 0.88, 0.56), inA = cl(z.inputAlpha, 0.5, 0.9, 0.65);
    const sDim = cl(z.scrimDimAlpha, 0.02, sMode === 'smoked' ? 0.30 : 0.24, 0.09), dimOv = sDim;
    const gBlur = Math.round(cl(z.glassBlurPx, 0, 22, sMode === 'smoked' ? 14 : 10)), gSat = Math.round(cl(z.glassSaturatePct, 100, 125, 108));

    const effW = pal.meanLuma * 0.55 + (light ? pal.p15Luma : pal.p85Luma) * 0.45;
    const wv = Math.round(cl(effW, 0, 1, 0.14) * 255), iv = 1 - readA;
    const currentContrast = cMod.computeEffectiveContrast(effW, readA, blurPx, { ...prof, scrimRgb: gRgb });
    const currentApcaLc = vMod.computeApcaLc(prof.fgRgb, [gRgb[0] * readA + wv * iv, gRgb[1] * readA + wv * iv, gRgb[2] * readA + wv * iv]);
    const lowContrastWarning = Boolean(!wcag && currentContrast < 4.5);
    const rEdge = cl(0.46 - expT * 0.46, 0, 0.46, 0.16), lEdge = cl(0.62 - expT * 0.42, 0.14, 0.62, 0.4);
    const nEdge = cl(0.66 - expT * 0.4, 0.22, 0.66, 0.44), homeA = cl(0.24 - exp * 0.16, 0.04, 0.24);
    const surfA = cl(Math.max(readA + 0.06, 0.62), 0.58, 0.9, 0.72), compA = cl(inA + 0.04, 0.6, 0.92, 0.72), codeA = cl(Math.max(readA + 0.16, 0.86), 0.8, 0.94, 0.88);
    const focalOut = tMod.resolveFocalAndObjectPos({ ...adv, directorMood: mood }, input.focalPoint || dna.focal, dna.smartComposition, lm);
    const meltGrad = sMode === 'clear'
      ? tMod.buildClearFeatherCloudGradient(gRgb, readA, lm.colLeft, lm.colRight, lm.seatWidth, lm.narrow)
      : tMod.buildMeltScrimGradient(gRgb, readA, rEdge, lm.colLeft, lm.colRight, lm.seatWidth, lm.narrow, focalOut.fx, lEdge, nEdge);
    const sideGrad = tMod.buildSidebarMeltGradient(gRgb, sideA);
    const topGrad = tMod.buildTopGuardGradient(gRgb, dna.topRowGlare, dna.recommendedTopSpanPx, light);
    const cloudGrad = tMod.buildLocalLightFieldCloud(gRgb, dna, lm, input.viewportWidth || 1440, light, false, mood);
    const dockOpen = Boolean(input.dockOpen), sc = dna.smartComposition;
    const sy = vMod.computeSmartSubjectYield(sc || input.focalPoint || dna.focal, { ...lm, dockOpen }, dockOpen);
    const zones = sc?.rawZones ? vMod.solveSpatialZoneAlphas(sc.rawZones, light) : vMod.estimateSpatialZonesFromDna(dna, light);
    const cp = dna.chromaProfile;
    const dSeed = sc?.dualPaletteRaw ? (cp ? { ...sc.dualPaletteRaw, ...cp } : sc.dualPaletteRaw) : { ...(cp || {}), effectiveChroma: dna.effChroma ?? dna.meanChroma ?? 0.06, meanChroma: dna.meanChroma ?? 0.06, p95Chroma: dna.p95Chroma ?? dna.meanChroma ?? 0.06, vibrantSeed: activeRimRgb, mutedSeed: activeRimRgb };
    const dp = vMod.resolveDualPaletteTokens(dSeed, light);
    const toHex = vMod.rgbToHex || rgbToHex;
    const resolvedPersona = dna.persona || dp.persona || vMod.classifyWallpaperPersona(dna, light, dp.isMonochrome);
    const isMonoP = resolvedPersona === 'achromatic-silver' || dp.isMonochrome;
    const sp = tintOn ? vMod.derivePrismSpectrumTokens(sws, activeRimRgb, light, isMonoP, dna) : null;
    const persona = tintOn ? (sp.persona || resolvedPersona) : null;
    const trSrc = Array.isArray(dna.topRightRgb) && dna.topRightRgb.length >= 3 ? dna.topRightRgb : (dna.edgeColors?.top || prof.scrimRgb);
    const ro = highlightRolloff > 0 ? highlightRolloff : 1;
    const barA = cl(topA * 0.96, light ? 0.2 : 0.56, 0.94, light ? 0.28 : 0.72);
    const ovRgb = [0, 1, 2].map((i) => Math.round(cl((cl(trSrc[i] * ro, 0, 255, 0) * (1 - dimOv) + gRgb[i] * dimOv) * (1 - barA) + gRgb[i] * barA, 0, 255, 18)));
    const ovBg = toHex(ovRgb);
    const ovFg = Math.abs(vMod.computeApcaLc([250, 250, 250], ovRgb)) >= Math.abs(vMod.computeApcaLc([24, 24, 27], ovRgb)) ? '#FAFAFA' : '#18181B';
    const pPairs = sp ? [0, 1, 2, 3].flatMap((i) => { const g = sp[`glow${i}`] || sp[`sp${i}`]; return [[`prism-${i}`, sp[`sp${i}`].hex], [`prism-${i}-rgb`, sp[`sp${i}`].tuple], [`glow-${i}`, g.hex], [`glow-${i}-rgb`, g.tuple]]; }) : [];
    const palPairs = [...(tintOn ? DP_KEYS.map(([k, p]) => [k, dp[p]]) : []), ...pPairs,
      ['titlebar-overlay-bg', ovBg], ['titlebar-overlay-rgb', rgbTuple(ovRgb)], ['titlebar-overlay-fg', ovFg],
      ['--ag-prism-wp-divider', tok.divider], ['--ag-prism-wp-border-strong', tok.borderStrong]];

    const vibe = input.vibe || 'reactive', motion = input.motion || 'standard';
    const pActive = !eco && !input.reducedMotion && vibe !== 'static' && (motion === 'standard' || motion === 'ultra');
    const pScale = pActive ? 1.022 : 1, rimT = rgbTuple(activeRimRgb);
    const opV = n3(exp), mopV = n3(mediaOp), bpV = `${blurPad}px`, dmV = n3(dimOv);
    const splitPctCss = `${cl(input.splitPct, 0, 100, 50).toFixed(2)}%`;
    const zonePairs = ['top', 'left', 'center', 'bottom'].map((k) => [`--ag-wp-zone-${k}-a`, zones[k].alpha]);
    const rootVars = vars([['--ag-wp-focal-x', sy.focalXCss], ['--ag-wp-focal-y', sy.focalYCss], ['--ag-wp-yield-shift-x', sy.yieldShiftCss], ['--ag-wp-dim-alpha', f3(sDim)], ...zonePairs,
      ['opacity', opV], ['media-opacity', mopV], ['focus-media-opacity', mopV], ['blur', blurStr], ['filter', fExpr], ['blur-pad', bpV], ['dim', dmV], ['fit', fit],
      ['focal-x', `${Math.round(focalOut.fx * 100)}%`], ['focal-y', `${Math.round(focalOut.fy * 100)}%`], ['obj-pos', focalOut.objPos], ['scrim-rgb', rgbTuple(tok.l0)], ['scale', String(pScale)], ['split-x', splitPctCss]], WP);
    const mediaVars = vars([['opacity', opV], ['media-opacity', mopV], ['blur', blurStr], ['filter', fExpr], ['fit', fit]], WP);
    const dimVars = vars([['--ag-wp-dim-alpha', f3(sDim)], ...zonePairs, ['dim', dmV], ['scrim-rgb', rgbTuple(tok.l0)], ['split-x', splitPctCss]], WP);
    const themeVars = { ...vars(palPairs, '--ag-wp-'), ...vars([['rgb', gCss], ['rim', gRim], ['border', gBd], ['blur', `${gBlur}px`], ['sat', `${gSat}%`], ['read-a', f3(readA)], ['side-a', f3(sideA)], ['top-a', f3(topA)], ['aux-a', f3(auxA)], ['input-a', f3(inA)]], '--ag-wp-glass-') };
    const lColorPairs = [0, 1, 2, 3, 4].flatMap((i) => [[`l${i}`, rgbCss(tok[`l${i}`])], [`l${i}-rgb`, rgbTuple(tok[`l${i}`])]]);
    const sharedThemePairs = [...lColorPairs, ['code-bg', rgbCss(tok.codeRgb)], ['code-rgb', rgbTuple(tok.codeRgb)], ['code-head-rgb', rgbTuple(tok.codeHeadRgb)], ['border', tok.border], ['border-strong', tok.borderStrong], ['divider', tok.divider], ['shadow', tok.shadow], ['island-shadow', tok.islandShadow], ['surf-alpha', f3(surfA)], ['comp-alpha', f3(compA)], ['code-alpha', f3(codeA)], ['rim-rgb', rimT]];
    const readingVars = vars([['col-left', `${lm.colLeft.toFixed(1)}px`], ['col-right', `${lm.colRight.toFixed(1)}px`], ['col-width', `${lm.colWidth.toFixed(1)}px`], ['melt-bg', meltGrad], ['local-cloud', cloudGrad], ['reading-alpha', f3(readA)], ...AP_KEYS.filter(([k]) => k.startsWith('ap-')).map(([k, p]) => [k, `${lm[p]}px`]), ...sharedThemePairs], WP);
    const shellVars = vars([['split-x', splitPctCss], ['scrim-rgb', rgbTuple(tok.l0)], ['sidebar-rgb', rgbTuple(tok.l1)], ['tint-rgb', rimT], ['sidebar-alpha', f3(sideA)], ['home-alpha', f3(homeA)], ['shell-alpha', '0.000'], ['scale', String(pScale)], ['rim-top', tok.rimTop], ['sidebar-melt', sideGrad], ['top-guard', topGrad], ...AP_KEYS.filter(([k]) => k.startsWith('sb-ap-')).map(([k, p]) => [k, `${lm[p]}px`]), ...sharedThemePairs], WP);
    const brandOn = tintOn && adv.brandResonance !== false && !coldExtWait, grainOn = !eco && adv.filmGrain !== false;
    const brandTokens = brandOn ? cMod.deriveBrandAccentTokens(activeRimRgb, light, { archetype: dna.archetype, persona: resolvedPersona, sp0Rgb: sp?.sp0?.rgb }) : null;
    const attributes = {
      'data-ag-prism-wp-stage': stage, 'data-ag-prism-wp-scene': lm.scene, 'data-ag-prism-wp-narrow': lm.narrow ? '1' : '0',
      'data-ag-prism-wp-curated': '1', 'data-ag-prism-wp-ap-right': lm.apRight ? '1' : null, 'data-ag-prism-wp-ap-side': lm.apSide ? '1' : null,
      'data-ag-prism-wp-grain': grainOn ? '1' : null, 'data-ag-prism-wp-rim': adv.mascotResonance !== false ? '1' : null,
      'data-ag-wp-surface': sMode, 'data-ag-wp-adaptive-tint': tintVal, 'data-ag-wp-tint': tintVal,
      'data-ag-wp-persona': persona, 'data-ag-wp-mono': tintOn && isMonoP ? '1' : null,
      'data-ag-wp-bottom-aura': adv.bottomAura === false ? '0' : '1', 'data-ag-wp-video-blur': vidOrLiveBlurOn ? '1' : null,
      'data-ag-wp-mood': mood,
      // Native light paper veil uses the upstream light zonal output; never change host theme.
      'data-ag-prism-wp-paper-veil': light ? '1' : null,
    };
    if (light) rootVars['--ag-prism-wp-light-veil-alpha'] = f3(z.lightVeilAlpha);
    return {
      dna, paletteData: pal, activeRimRgb, tokens: tok, zonal: z, dualPalette: dp, spectrum: sp, spatialZones: zones,
      currentContrast, currentApcaLc, lowContrastWarning, highlightRolloff, coldExternalWait: coldExtWait,
      rootVars, mediaVars, dimVars, themeVars, readingVars, shellVars, attributes, brandTokens,
      grainEnabled: grainOn, parallaxActive: pActive, parallaxScale: pScale,
      mediaOpacity: mediaOp, filter: fExpr, focalOut,
      event: { tint: tintVal, persona, overlayBg: ovBg, overlayFg: ovFg, sp0: sp?.sp0.hex || '', glow0: sp?.glow0.hex || '',
        spSig: sp ? [0, 1, 2, 3].map((i) => sp[`sp${i}`].hex).join(',') : '', glowSig: sp ? [0, 1, 2, 3].map((i) => sp[`glow${i}`].hex).join(',') : '' },
      micaVisual: { fx: focalOut.fx, fy: focalOut.fy, yieldShiftX: parseFloat(sy.yieldShiftCss) || 0, fit, blurPx },
      stageVisual: { focalOut, moodTokens: mTok, prof, layoutMetrics: lm, exposure: exp, blurPx, customized: isCust, fit, vibe, activeRimRgb, tokens: tok, highlightRolloff, paused: Boolean(input.paused) },
    };
  }

  /** Injection replaces the upstream rt.livingStage/stageBridge/homePlaque calls. */
  function createCssVarsApplier({ getInput, onVisualState }) {
    return function applyCssVarsNow() {
      const input = getInput();
      if (!input) return;
      const visual = resolveWallpaperSurfaceVisual(input);
      onVisualState?.(visual);
      return visual;
    };
  }
  const exported = {
    resolveWallpaperSurfaceVisual, createCssVarsApplier, createOpticsVarsApplier: createCssVarsApplier,
  };
  module.exports = exported;
})();
