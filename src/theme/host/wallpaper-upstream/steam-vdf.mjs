// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 RMvdesi (https://github.com/RMvdesi/obsidian-prism).
// Extracted 2026-12-10 from src/daemon/wallpaper-we-vdf.mjs at
// 6a8919dd41ee5db907692d79cbf7094f18787456. Only the library parser is used.
// Steam libraryfolders.vdf 轻量只读解析器（0 外部依赖 ESM）
export const WE_CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
export const WE_APP_ID = '431960';
export const MAX_STEAM_LIBRARY_ROOTS = 512;

/** 解析 Steam libraryfolders.vdf，优先返回明确包含目标 AppID（431960）的库根目录。 */
export function parseSteamLibraryFoldersForApp(vdfText, appId = WE_APP_ID) {
  if (typeof vdfText !== 'string' || !vdfText) return { matchedRoots: [], allRoots: [] };
  const targetApp = String(appId || '');
  if (!/^\d{1,16}$/.test(targetApp)) return { matchedRoots: [], allRoots: [] };
  const matchedRoots = []; const allRoots = [];
  const seenAll = new Set(); const seenMatched = new Set();
  const addRoot = (list, seen, raw) => {
    const unescaped = String(raw || '').replace(/\\\\/g, '\\').trim();
    if (list.length >= MAX_STEAM_LIBRARY_ROOTS || !unescaped || unescaped.length > 4096
      || WE_CONTROL_CHAR_RE.test(unescaped) || /^(?:[\\/]{2}|[\\/](?:[?.]+[\\/])+)/.test(unescaped)
      || !( /^[a-z]:[\\/]/i.test(unescaped) || /^[\\/](?![\\/])/.test(unescaped) )) return;
    const key = unescaped.replace(/[\\/]+/g, '/').replace(/\/+$/, '').toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key); list.push(unescaped);
  };
  let depth = 0; let inApps = false; let appsDepth = 0;
  let currentPath = ''; let currentHasApp = false; let pendingSection = '';

  for (const rawLine of vdfText.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//')) continue;
    if (line === '{') {
      depth += 1;
      if (pendingSection.toLowerCase() === 'apps') { inApps = true; appsDepth = depth; }
      pendingSection = ''; continue;
    }
    if (line === '}') {
      if (inApps && depth === appsDepth) { inApps = false; appsDepth = 0; }
      else if (depth === 2) {
        if (currentPath) {
          addRoot(allRoots, seenAll, currentPath);
          if (currentHasApp) addRoot(matchedRoots, seenMatched, currentPath);
        }
        currentPath = ''; currentHasApp = false;
      }
      depth = Math.max(0, depth - 1);
      pendingSection = '';
      continue;
    }
    const kv = /^"([^"]+)"\s+"([^"]*)"/.exec(line);
    if (kv) {
      if (inApps && kv[1] === targetApp) currentHasApp = true;
      else if (!inApps && depth === 2 && kv[1].toLowerCase() === 'path') {
        currentPath = kv[2]; addRoot(allRoots, seenAll, kv[2]);
      } else if (!inApps && depth <= 2 && /^\d+$/.test(kv[1])) {
        addRoot(allRoots, seenAll, kv[2]);
      }
      continue;
    }
    const sec = /^"([^"]+)"\s*$/.exec(line);
    if (sec) pendingSection = sec[1];
  }
  return { matchedRoots, allRoots };
}
