// SPDX-License-Identifier: GPL-3.0-only
window.__ModuleLoader__.load({id:"dsh-obsidian-prism",chunk:"client.periodic-2d.js",factory(__prismRequire){const __prismStyles=[];const require=__prismRequire;const module={exports:{}};const exports=module.exports;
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

// src/theme/client/runtime/periodic-upstream/model-catalog.cjs
var require_model_catalog = __commonJS({
  "src/theme/client/runtime/periodic-upstream/model-catalog.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") {
        module2.exports = api;
      }
      if (root && typeof root === "object") {
        root.__agPeriodicModelCatalog = api;
      }
      if (typeof globalThis === "object" && globalThis) {
        globalThis.__agPeriodicModelCatalog = api;
      }
      if (typeof window === "object" && window) {
        window.__agPeriodicModelCatalog = api;
      }
    })(
      typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports,
      function() {
        "use strict";
        var AUX_PAGE_SIZE = 6;
        var DEFAULT_MAX_CONTEXT_TOKENS = 524288;
        var EFFORT_ORDER = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
        var EFFORT_NORM_MAP = {
          off: 0.12,
          minimal: 0.2,
          low: 0.25,
          medium: 0.5,
          high: 0.78,
          xhigh: 1,
          max: 1
        };
        var EFFORT_LABELS = {
          off: "Off",
          minimal: "Minimal",
          low: "Low",
          medium: "Medium",
          high: "High",
          xhigh: "Extra",
          max: "Max"
        };
        var EFFORT_LABELS_ZH = {
          off: "\u5173\u95ED",
          minimal: "\u6781\u4F4E",
          low: "\u4F4E\u601D\u8003",
          medium: "\u4E2D\u601D\u8003",
          high: "\u9AD8\u601D\u8003",
          xhigh: "\u8D85\u9AD8",
          max: "\u6781\u9AD8"
        };
        var MODEL_TRIGGER_TEXT_RE = /(?:gemini|hydrogen|carbon|neon|argon|flash|claude|sonnet|opus|haiku|gpt|openai|o1|o3|o4|codex|orchestrator|编排|调度器)/i;
        var EXCLUDED_FAMILY_RE = /\b(?:orchestrator|claude|anthropic|sonnet|opus|haiku|gpt|openai|codex|deepseek|llama|mistral|qwen)\b|\bo[134](?:-[a-z0-9]+)?\b|编排|调度器/i;
        var ZH_EFFORT_PAREN_RE = /\s*[（(]\s*(超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动|关闭)\s*[)）]\s*$/;
        var EN_EFFORT_PAREN_RE = /\s*\(\s*(off|minimal|low|medium|med|high|xhigh|extra|max|auto)(?:\s+thinking)?\s*\)\s*$/i;
        var RAW_SLOTS_90 = [
          [1, "H", "Hydrogen", "\u6C22", "1.008", 1, 1, "nonmetal"],
          [2, "He", "Helium", "\u6C26", "4.0026", 1, 18, "noble"],
          [3, "Li", "Lithium", "\u9502", "6.94", 2, 1, "alkali"],
          [4, "Be", "Beryllium", "\u94CD", "9.0122", 2, 2, "alkaline"],
          [5, "B", "Boron", "\u787C", "10.81", 2, 13, "metalloid"],
          [6, "C", "Carbon", "\u78B3", "12.011", 2, 14, "nonmetal"],
          [7, "N", "Nitrogen", "\u6C2E", "14.007", 2, 15, "nonmetal"],
          [8, "O", "Oxygen", "\u6C27", "15.999", 2, 16, "nonmetal"],
          [9, "F", "Fluorine", "\u6C1F", "18.998", 2, 17, "halogen"],
          [10, "Ne", "Neon", "\u6C16", "20.180", 2, 18, "noble"],
          [11, "Na", "Sodium", "\u94A0", "22.990", 3, 1, "alkali"],
          [12, "Mg", "Magnesium", "\u9541", "24.305", 3, 2, "alkaline"],
          [13, "Al", "Aluminium", "\u94DD", "26.982", 3, 13, "post-transition"],
          [14, "Si", "Silicon", "\u7845", "28.085", 3, 14, "metalloid"],
          [15, "P", "Phosphorus", "\u78F7", "30.974", 3, 15, "nonmetal"],
          [16, "S", "Sulfur", "\u786B", "32.06", 3, 16, "nonmetal"],
          [17, "Cl", "Chlorine", "\u6C2F", "35.45", 3, 17, "halogen"],
          [18, "Ar", "Argon", "\u6C29", "39.948", 3, 18, "noble"],
          [19, "K", "Potassium", "\u94BE", "39.098", 4, 1, "alkali"],
          [20, "Ca", "Calcium", "\u9499", "40.078", 4, 2, "alkaline"],
          [21, "Sc", "Scandium", "\u94AA", "44.956", 4, 3, "transition"],
          [22, "Ti", "Titanium", "\u949B", "47.867", 4, 4, "transition"],
          [23, "V", "Vanadium", "\u9492", "50.942", 4, 5, "transition"],
          [24, "Cr", "Chromium", "\u94EC", "51.996", 4, 6, "transition"],
          [25, "Mn", "Manganese", "\u9530", "54.938", 4, 7, "transition"],
          [26, "Fe", "Iron", "\u94C1", "55.845", 4, 8, "transition"],
          [27, "Co", "Cobalt", "\u94B4", "58.933", 4, 9, "transition"],
          [28, "Ni", "Nickel", "\u954D", "58.693", 4, 10, "transition"],
          [29, "Cu", "Copper", "\u94DC", "63.546", 4, 11, "transition"],
          [30, "Zn", "Zinc", "\u950C", "65.38", 4, 12, "transition"],
          [31, "Ga", "Gallium", "\u9553", "69.723", 4, 13, "post-transition"],
          [32, "Ge", "Germanium", "\u9517", "72.630", 4, 14, "metalloid"],
          [33, "As", "Arsenic", "\u7837", "74.922", 4, 15, "metalloid"],
          [34, "Se", "Selenium", "\u7852", "78.971", 4, 16, "nonmetal"],
          [35, "Br", "Bromine", "\u6EB4", "79.904", 4, 17, "halogen"],
          [36, "Kr", "Krypton", "\u6C2A", "83.798", 4, 18, "noble"],
          [37, "Rb", "Rubidium", "\u94F7", "85.468", 5, 1, "alkali"],
          [38, "Sr", "Strontium", "\u9536", "87.62", 5, 2, "alkaline"],
          [39, "Y", "Yttrium", "\u9487", "88.906", 5, 3, "transition"],
          [40, "Zr", "Zirconium", "\u9506", "91.224", 5, 4, "transition"],
          [41, "Nb", "Niobium", "\u94CC", "92.906", 5, 5, "transition"],
          [42, "Mo", "Molybdenum", "\u94BC", "95.95", 5, 6, "transition"],
          [43, "Tc", "Technetium", "\u951D", "98", 5, 7, "transition"],
          [44, "Ru", "Ruthenium", "\u948C", "101.07", 5, 8, "transition"],
          [45, "Rh", "Rhodium", "\u94D1", "102.91", 5, 9, "transition"],
          [46, "Pd", "Palladium", "\u94AF", "106.42", 5, 10, "transition"],
          [47, "Ag", "Silver", "\u94F6", "107.87", 5, 11, "transition"],
          [48, "Cd", "Cadmium", "\u9549", "112.41", 5, 12, "transition"],
          [49, "In", "Indium", "\u94DF", "114.82", 5, 13, "post-transition"],
          [50, "Sn", "Tin", "\u9521", "118.71", 5, 14, "post-transition"],
          [51, "Sb", "Antimony", "\u9511", "121.76", 5, 15, "metalloid"],
          [52, "Te", "Tellurium", "\u78B2", "127.60", 5, 16, "metalloid"],
          [53, "I", "Iodine", "\u7898", "126.90", 5, 17, "halogen"],
          [54, "Xe", "Xenon", "\u6C19", "131.29", 5, 18, "noble"],
          [55, "Cs", "Caesium", "\u94EF", "132.91", 6, 1, "alkali"],
          [56, "Ba", "Barium", "\u94A1", "137.33", 6, 2, "alkaline"],
          [57, "La", "Lanthanum", "\u9567", "138.91", 6, 3, "lanthanoid", "57-71"],
          [72, "Hf", "Hafnium", "\u94EA", "178.49", 6, 4, "transition"],
          [73, "Ta", "Tantalum", "\u94BD", "180.95", 6, 5, "transition"],
          [74, "W", "Tungsten", "\u94A8", "183.84", 6, 6, "transition"],
          [75, "Re", "Rhenium", "\u94FC", "186.21", 6, 7, "transition"],
          [76, "Os", "Osmium", "\u9507", "190.23", 6, 8, "transition"],
          [77, "Ir", "Iridium", "\u94F1", "192.22", 6, 9, "transition"],
          [78, "Pt", "Platinum", "\u94C2", "195.08", 6, 10, "transition"],
          [79, "Au", "Gold", "\u91D1", "196.97", 6, 11, "transition"],
          [80, "Hg", "Mercury", "\u6C5E", "200.59", 6, 12, "transition"],
          [81, "Tl", "Thallium", "\u94CA", "204.38", 6, 13, "post-transition"],
          [82, "Pb", "Lead", "\u94C5", "207.2", 6, 14, "post-transition"],
          [83, "Bi", "Bismuth", "\u94CB", "208.98", 6, 15, "post-transition"],
          [84, "Po", "Polonium", "\u948B", "209", 6, 16, "metalloid"],
          [85, "At", "Astatine", "\u7839", "210", 6, 17, "halogen"],
          [86, "Rn", "Radon", "\u6C21", "222", 6, 18, "noble"],
          [87, "Fr", "Francium", "\u94AB", "223", 7, 1, "alkali"],
          [88, "Ra", "Radium", "\u956D", "226", 7, 2, "alkaline"],
          [89, "Ac", "Actinium", "\u9515", "227", 7, 3, "actinoid", "89-103"],
          [104, "Rf", "Rutherfordium", "\u{2CB3B}", "267", 7, 4, "transition"],
          [105, "Db", "Dubnium", "\u{2CB4A}", "268", 7, 5, "transition"],
          [106, "Sg", "Seaborgium", "\u{2CB73}", "269", 7, 6, "transition"],
          [107, "Bh", "Bohrium", "\u{2CB5B}", "270", 7, 7, "transition"],
          [108, "Hs", "Hassium", "\u{2CB76}", "277", 7, 8, "transition"],
          [109, "Mt", "Meitnerium", "\u9FCF", "278", 7, 9, "transition"],
          [110, "Ds", "Darmstadtium", "\u{2B7FC}", "281", 7, 10, "transition"],
          [111, "Rg", "Roentgenium", "\u{2CB2D}", "282", 7, 11, "transition"],
          [112, "Cn", "Copernicium", "\u93B6", "285", 7, 12, "transition"],
          [113, "Nh", "Nihonium", "\u9268", "286", 7, 13, "post-transition"],
          [114, "Fl", "Flerovium", "\u{2B4E7}", "289", 7, 14, "post-transition"],
          [115, "Mc", "Moscovium", "\u9546", "290", 7, 15, "post-transition"],
          [116, "Lv", "Livermorium", "\u{2B7F7}", "293", 7, 16, "post-transition"],
          [117, "Ts", "Tennessine", "\u9FEC", "294", 7, 17, "halogen"],
          [118, "Og", "Oganesson", "\u9FEB", "294", 7, 18, "noble"]
        ];
        var RAW_FBLOCK_28 = [
          [58, "Ce", "Cerium", "\u94C8", "140.12", 57, "lanthanoid"],
          [59, "Pr", "Praseodymium", "\u9568", "140.91", 57, "lanthanoid"],
          [60, "Nd", "Neodymium", "\u9495", "144.24", 57, "lanthanoid"],
          [61, "Pm", "Promethium", "\u94B7", "145", 57, "lanthanoid"],
          [62, "Sm", "Samarium", "\u9490", "150.36", 57, "lanthanoid"],
          [63, "Eu", "Europium", "\u94D5", "151.96", 57, "lanthanoid"],
          [64, "Gd", "Gadolinium", "\u9486", "157.25", 57, "lanthanoid"],
          [65, "Tb", "Terbium", "\u94FD", "158.93", 57, "lanthanoid"],
          [66, "Dy", "Dysprosium", "\u955D", "162.50", 57, "lanthanoid"],
          [67, "Ho", "Holmium", "\u94AC", "164.93", 57, "lanthanoid"],
          [68, "Er", "Erbium", "\u94D2", "167.26", 57, "lanthanoid"],
          [69, "Tm", "Thulium", "\u94E5", "168.93", 57, "lanthanoid"],
          [70, "Yb", "Ytterbium", "\u9571", "173.05", 57, "lanthanoid"],
          [71, "Lu", "Lutetium", "\u9565", "174.97", 57, "lanthanoid"],
          [90, "Th", "Thorium", "\u948D", "232.04", 89, "actinoid"],
          [91, "Pa", "Protactinium", "\u9564", "231.04", 89, "actinoid"],
          [92, "U", "Uranium", "\u94C0", "238.03", 89, "actinoid"],
          [93, "Np", "Neptunium", "\u954E", "237", 89, "actinoid"],
          [94, "Pu", "Plutonium", "\u949A", "244", 89, "actinoid"],
          [95, "Am", "Americium", "\u9545", "243", 89, "actinoid"],
          [96, "Cm", "Curium", "\u9514", "247", 89, "actinoid"],
          [97, "Bk", "Berkelium", "\u952B", "247", 89, "actinoid"],
          [98, "Cf", "Californium", "\u950E", "251", 89, "actinoid"],
          [99, "Es", "Einsteinium", "\u953F", "252", 89, "actinoid"],
          [100, "Fm", "Fermium", "\u9544", "257", 89, "actinoid"],
          [101, "Md", "Mendelevium", "\u9494", "258", 89, "actinoid"],
          [102, "No", "Nobelium", "\u9518", "259", 89, "actinoid"],
          [103, "Lr", "Lawrencium", "\u94F9", "266", 89, "actinoid"]
        ];
        var ELEMENT_BY_NAME = /* @__PURE__ */ new Map();
        var SLOT_BY_Z = /* @__PURE__ */ new Map();
        var ELEMENTS_90 = Object.freeze(
          RAW_SLOTS_90.map(function(r) {
            var item = Object.freeze({
              z: r[0],
              slotZ: r[0],
              symbol: r[1],
              name: r[2],
              zh: r[3],
              mass: r[4],
              row: r[5],
              col: r[6],
              group: r[7],
              numLabel: r[8] || String(r[0])
            });
            SLOT_BY_Z.set(item.z, item);
            ELEMENT_BY_NAME.set(item.name.toLowerCase(), item);
            return item;
          })
        );
        for (var fi = 0; fi < RAW_FBLOCK_28.length; fi += 1) {
          var fr = RAW_FBLOCK_28[fi];
          var parentSlot = SLOT_BY_Z.get(fr[5]);
          var fItem = Object.freeze({
            z: fr[0],
            slotZ: fr[5],
            symbol: fr[1],
            name: fr[2],
            zh: fr[3],
            mass: fr[4],
            row: parentSlot ? parentSlot.row : 6,
            col: parentSlot ? parentSlot.col : 3,
            group: fr[6],
            numLabel: String(fr[0])
          });
          ELEMENT_BY_NAME.set(fItem.name.toLowerCase(), fItem);
        }
        ELEMENT_BY_NAME.set("aluminum", SLOT_BY_Z.get(13));
        ELEMENT_BY_NAME.set("cesium", SLOT_BY_Z.get(55));
        ELEMENT_BY_NAME.set("sulphur", SLOT_BY_Z.get(16));
        var GROUP_META = {
          nonmetal: { en: "Reactive Nonmetal", zh: "\u6D3B\u6CFC\u975E\u91D1\u5C5E" },
          noble: { en: "Noble Gas", zh: "\u7A00\u6709\u6C14\u4F53" },
          alkali: { en: "Alkali Metal", zh: "\u78B1\u91D1\u5C5E" },
          alkaline: { en: "Alkaline Earth Metal", zh: "\u78B1\u571F\u91D1\u5C5E" },
          metalloid: { en: "Metalloid", zh: "\u7C7B\u91D1\u5C5E" },
          halogen: { en: "Halogen", zh: "\u5364\u7D20" },
          "post-transition": { en: "Post-Transition Metal", zh: "\u540E\u8FC7\u6E21\u91D1\u5C5E" },
          transition: { en: "Transition Metal", zh: "\u8FC7\u6E21\u91D1\u5C5E" },
          lanthanoid: { en: "Lanthanoid Series", zh: "\u9567\u7CFB\u7A00\u571F" },
          actinoid: { en: "Actinoid Series", zh: "\u9515\u7CFB\u5143\u7D20" }
        };
        var ELEMENT_LORE = {
          1: {
            en: "Group 1 \xB7 Reactive Nonmetal \xB7 Agile High-Throughput Reasoning",
            zh: "\u7B2C 1 \u65CF \xB7 \u6D3B\u6CFC\u975E\u91D1\u5C5E \xB7 \u8F7B\u91CF\u75BE\u901F\u9AD8\u541E\u5410\u63A8\u7406\u6838"
          },
          6: {
            en: "Group 14 \xB7 Tetravalent Carbon Core \xB7 Flagship Deep Synthesis",
            zh: "\u7B2C 14 \u65CF \xB7 \u56DB\u4EF7\u78B3\u57FA\u6838\u5FC3 \xB7 \u65D7\u8230\u6DF1\u5EA6\u63A8\u7406\u4E0E\u5DE5\u7A0B\u4E3B\u529B"
          },
          10: {
            en: "Group 18 \xB7 Noble Gas \xB7 Luminous Low-Latency Multimodal",
            zh: "\u7B2C 18 \u65CF \xB7 \u7A00\u6709\u6C14\u4F53 \xB7 \u7075\u52A8\u591A\u6A21\u6001\u4E0E\u654F\u6377\u54CD\u5E94\u6838"
          },
          18: {
            en: "Group 18 \xB7 Noble Gas \xB7 Balanced Precision & Visual Craft",
            zh: "\u7B2C 18 \u65CF \xB7 \u7A00\u6709\u6C14\u4F53 \xB7 \u89C6\u89C9\u5BA1\u7F8E\u4E0E\u5747\u8861\u5206\u6790\u6838"
          }
        };
        var MINI_BADGE_SOUL_HEX = {
          1: { dark: "#56C8FA", light: "#0284C7" },
          6: { dark: "#669DF6", light: "#2563EB" },
          10: { dark: "#F4845F", light: "#D95D24" },
          18: { dark: "#9B7DF7", light: "#6D28D9" },
          orchestrator: { dark: "#E2B354", light: "#A16207" },
          flash: { dark: "#38BDF8", light: "#0284C7" },
          claude: { dark: "#DF8458", light: "#B45309" },
          gpt: { dark: "#4FD1C5", light: "#0F766E" },
          fallback: { dark: "#8EA4C8", light: "#475569" }
        };
        var MINI_BADGE_THEME_SUBSTRATES = {
          "obsidian-dark": {
            surfaceRgb: [255, 255, 255],
            surfaceBaseAlpha: 0.038,
            tintSurfaceAlpha: 0.092,
            borderRgb: [218, 228, 255],
            borderAlpha: 0.19,
            fgRgb: [204, 212, 226],
            fgTintMix: 0.36,
            borderTintMix: 0.28
          },
          "warm-dark": {
            surfaceRgb: [245, 236, 222],
            surfaceBaseAlpha: 0.046,
            tintSurfaceAlpha: 0.096,
            borderRgb: [232, 206, 174],
            borderAlpha: 0.22,
            fgRgb: [218, 208, 194],
            fgTintMix: 0.38,
            borderTintMix: 0.3
          },
          "crystal-light": {
            surfaceRgb: [15, 23, 42],
            surfaceBaseAlpha: 0.056,
            tintSurfaceAlpha: 0.096,
            borderRgb: [15, 23, 42],
            borderAlpha: 0.22,
            fgRgb: [26, 36, 52],
            fgTintMix: 0.24,
            borderTintMix: 0.26
          },
          "alabaster-light": {
            surfaceRgb: [42, 32, 20],
            surfaceBaseAlpha: 0.062,
            tintSurfaceAlpha: 0.096,
            borderRgb: [42, 32, 20],
            borderAlpha: 0.23,
            fgRgb: [36, 30, 24],
            fgTintMix: 0.22,
            borderTintMix: 0.24
          }
        };
        var CORE_FOUR_ELEMENTS = [
          { slotZ: 1, symbol: "H" },
          { slotZ: 6, symbol: "C" },
          { slotZ: 10, symbol: "Ne" },
          { slotZ: 18, symbol: "Ar" }
        ];
        var HUD_GEM_STYLES = {
          1: {
            dot: "linear-gradient(135deg, #38BDF8 0%, #7DD3FC 55%, #BAE6FD 100%)",
            glow: "rgba(56, 189, 248, 0.36)",
            ring: "rgba(56, 189, 248, 0.24)",
            haloDark: "rgba(56, 189, 248, 0.032)",
            haloLight: "rgba(2, 132, 199, 0.024)"
          },
          6: {
            dot: "linear-gradient(135deg, #2563EB 0%, #3B82F6 50%, #67E8F9 100%)",
            glow: "rgba(59, 130, 246, 0.38)",
            ring: "rgba(96, 165, 250, 0.26)",
            haloDark: "rgba(59, 130, 246, 0.034)",
            haloLight: "rgba(29, 78, 216, 0.024)"
          },
          10: {
            dot: "linear-gradient(135deg, #FF5A3D 0%, #FF6B4A 52%, #FFB347 100%)",
            glow: "rgba(255, 107, 74, 0.38)",
            ring: "rgba(255, 138, 92, 0.25)",
            haloDark: "rgba(255, 107, 74, 0.032)",
            haloLight: "rgba(234, 88, 12, 0.024)"
          },
          18: {
            dot: "linear-gradient(135deg, #3B66F5 0%, #7C5CFF 55%, #A78BFA 100%)",
            glow: "rgba(124, 92, 255, 0.38)",
            ring: "rgba(139, 92, 246, 0.26)",
            haloDark: "rgba(124, 92, 255, 0.034)",
            haloLight: "rgba(109, 40, 217, 0.024)"
          },
          fallback: {
            dot: "linear-gradient(180deg, #60A5FA 0%, #3B82F6 100%)",
            glow: "rgba(59, 130, 246, 0.34)",
            ring: "rgba(96, 165, 250, 0.22)",
            haloDark: "rgba(59, 130, 246, 0.048)",
            haloLight: "rgba(37, 99, 235, 0.036)"
          },
          monoDark: {
            dot: "linear-gradient(180deg, #F1F5F9 0%, #CBD5E1 100%)",
            glow: "rgba(226, 232, 240, 0.36)",
            ring: "rgba(226, 232, 240, 0.22)",
            haloDark: "rgba(208, 216, 230, 0.058)",
            haloLight: "rgba(100, 116, 139, 0.045)"
          },
          monoLight: {
            dot: "linear-gradient(180deg, #334155 0%, #0F172A 100%)",
            glow: "rgba(51, 65, 85, 0.26)",
            ring: "rgba(51, 65, 85, 0.18)",
            haloDark: "rgba(208, 216, 230, 0.058)",
            haloLight: "rgba(71, 85, 105, 0.045)"
          }
        };
        function parseHexRgb255(hex, fallbackRgb) {
          var s = String(hex || "").trim();
          if (s.charAt(0) === "#") s = s.slice(1);
          if (s.length === 3) {
            s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
          }
          if (s.length !== 6) return fallbackRgb || [136, 150, 172];
          var num = parseInt(s, 16);
          if (isNaN(num)) return fallbackRgb || [136, 150, 172];
          return [num >> 16 & 255, num >> 8 & 255, num & 255];
        }
        function lerpRgb255(a, b, t) {
          var k = t < 0 ? 0 : t > 1 ? 1 : t;
          return [
            Math.round(a[0] + (b[0] - a[0]) * k),
            Math.round(a[1] + (b[1] - a[1]) * k),
            Math.round(a[2] + (b[2] - a[2]) * k)
          ];
        }
        function rgba255Css(rgb, alpha) {
          var a = Math.round((alpha < 0 ? 0 : alpha > 1 ? 1 : alpha) * 1e3) / 1e3;
          return "rgba(" + rgb[0] + ", " + rgb[1] + ", " + rgb[2] + ", " + a + ")";
        }
        function rgb255ToHex(rgb) {
          var to2 = function(v) {
            var h = Math.max(0, Math.min(255, Math.round(v))).toString(16);
            return h.length === 1 ? "0" + h : h;
          };
          return ("#" + to2(rgb[0]) + to2(rgb[1]) + to2(rgb[2])).toUpperCase();
        }
        function resolveThemeNativeMiniBadgeColors(tintKey, profile) {
          var prof = profile || { id: "obsidian-dark", isLight: false, isMono: false, accent: "follow", primaryHex: "#669DF6" };
          var kitId = MINI_BADGE_THEME_SUBSTRATES[prof.id] ? prof.id : prof.isLight ? "crystal-light" : "obsidian-dark";
          var sub = MINI_BADGE_THEME_SUBSTRATES[kitId];
          if (prof.isMono || prof.accent === "mono") {
            var monoFg = prof.isLight ? kitId === "alabaster-light" ? "#3B352E" : "#334155" : kitId === "warm-dark" ? "#CFC8BE" : "#C8CDD6";
            return {
              bg: rgba255Css(sub.surfaceRgb, sub.surfaceBaseAlpha + 0.012),
              fg: monoFg,
              border: rgba255Css(sub.borderRgb, sub.borderAlpha)
            };
          }
          var soulEntry = MINI_BADGE_SOUL_HEX[tintKey] || MINI_BADGE_SOUL_HEX.fallback;
          var soulHex = prof.isLight ? soulEntry.light : soulEntry.dark;
          var soulRgb = parseHexRgb255(soulHex, sub.fgRgb);
          var harmonyRgb = soulRgb;
          var acc = String(prof.accent || "follow");
          if (acc === "cobalt" || acc === "iris" || acc === "amber") {
            var hostAccRgb = parseHexRgb255(prof.primaryHex, soulRgb);
            harmonyRgb = lerpRgb255(hostAccRgb, soulRgb, 0.25);
          } else if (kitId === "warm-dark" && tintKey === "orchestrator") {
            harmonyRgb = [228, 182, 98];
          }
          var bgRgb = lerpRgb255(sub.surfaceRgb, harmonyRgb, 0.62);
          var borderRgb = lerpRgb255(sub.borderRgb, harmonyRgb, sub.borderTintMix);
          var fgRgb = lerpRgb255(sub.fgRgb, harmonyRgb, sub.fgTintMix);
          return {
            bg: rgba255Css(bgRgb, sub.tintSurfaceAlpha),
            fg: rgb255ToHex(fgRgb),
            border: rgba255Css(borderRgb, sub.borderAlpha + 0.04)
          };
        }
        var BENCHMARK_SOURCE_CITATION = "Artificial Analysis v5.0 \xB7 Terminal-Bench \xB7 SWE-bench (2026Q4)";
        var BENCHMARK_SOURCE_CITATION_SHORT = "AA v5 \xB7 TermBench \xB7 SWE-bench (2026Q4)";
        var RADAR_AXES = [
          { key: "aa", zh: "AA v5", en: "AA v5", vertexZh: "\u63A8\u7406", vertexEn: "AA" },
          { key: "term", zh: "TermBench", en: "TermBench", vertexZh: "\u7EC8\u7AEF", vertexEn: "Term" },
          { key: "sci", zh: "HLE-D", en: "HLE-D", vertexZh: "\u79D1\u5B66", vertexEn: "Sci" },
          { key: "swe", zh: "SWE-Pro", en: "SWE-Pro", vertexZh: "\u5DE5\u7A0B", vertexEn: "SWE" },
          { key: "tps", zh: "\u541E\u5410\u6781\u901F", en: "Velocity", vertexZh: "\u6781\u901F", vertexEn: "Speed" }
        ];
        var BENCHMARK_CEILINGS = {
          aa: 100,
          term: 100,
          "HLE-D": 100,
          "GPQA-D": 100,
          "MMLU-Pro": 100,
          "SWE-Pro": 100,
          AutoBench: 100,
          DeepSWE: 100,
          "SWE-Ver": 100,
          "SWE-Verified": 100,
          tps: 400
        };
        var BENCHMARK_2026Q4_DB = {
          10: {
            sciName: "HLE-D",
            sweName: "AutoBench",
            tps: 110,
            tiers: {
              low: { aa: 47, term: 32.8, sci: 54.2, swe: 64 },
              medium: { aa: 55, term: 51.4, sci: 62.8, swe: 72.5 },
              high: { aa: 60, term: 61.9, sci: 68.4, swe: 77.8 },
              xhigh: { aa: 61, term: 63.6, sci: 71.3, swe: 79.3 }
            },
            defaultTier: "high"
          },
          6: {
            sciName: "HLE-D",
            sweName: "SWE-Pro",
            tps: 68,
            tiers: {
              low: { aa: 50, term: 46.5, sci: 55, swe: 74 },
              medium: { aa: 56, term: 58.4, sci: 63.5, swe: 80.6 },
              high: { aa: 60, term: 65.2, sci: 69.1, swe: 84.5 }
            },
            defaultTier: "high"
          },
          18: {
            sciName: "HLE-D",
            sweName: "AutoBench",
            tps: 82,
            tiers: {
              low: { aa: 42, term: 44, sci: 45, swe: 62 },
              medium: { aa: 47, term: 57.1, sci: 52.4, swe: 69.5 },
              high: { aa: 50, term: 55.1, sci: 56.7, swe: 72.4 }
            },
            defaultTier: "high"
          },
          1: {
            sciName: "HLE-D",
            sweName: "AutoBench",
            tps: 168,
            tiers: {
              low: { aa: 38, term: 18.5, sci: 32.2, swe: 60.5 },
              medium: { aa: 46, term: 41.2, sci: 46.5, swe: 68.4 },
              high: { aa: 51, term: 54, sci: 54.6, swe: 74.2 },
              xhigh: { aa: 54, term: 53.5, sci: 58.8, swe: 76.1 }
            },
            defaultTier: "high"
          },
          "claude-opus": {
            sciName: "GPQA-D",
            sweName: "SWE-Pro",
            tps: 54,
            tiers: {
              low: { aa: 51, term: 54.2, sci: 86.4, swe: 79.5 },
              medium: { aa: 57, term: 61.5, sci: 91.2, swe: 85.8 },
              high: { aa: 60, term: 66.4, sci: 93.9, swe: 89.9 }
            },
            defaultTier: "high"
          },
          "claude-sonnet": {
            sciName: "GPQA-D",
            sweName: "SWE-Pro",
            tps: 88,
            tiers: {
              low: { aa: 46, term: 53, sci: 85, swe: 71.2 },
              medium: { aa: 52, term: 61.8, sci: 90.8, swe: 77.4 },
              high: { aa: 56, term: 70.6, sci: 94.1, swe: 81.3 }
            },
            defaultTier: "high"
          },
          flash: {
            sciName: "GPQA-D",
            sweName: "DeepSWE",
            tps: 215,
            tiers: {
              low: { aa: 25, term: 14.2, sci: 84, swe: 64.2 },
              medium: { aa: 28, term: 17.5, sci: 91.5, swe: 70.1 },
              high: { aa: 31, term: 19.7, sci: 95.3, swe: 73.7 }
            },
            defaultTier: "high"
          },
          "gpt-oss": {
            sciName: "MMLU-Pro",
            sweName: "SWE-Verified",
            tps: 135,
            tiers: {
              low: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 },
              medium: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 },
              high: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 }
            },
            defaultTier: "high"
          }
        };
        var ELEMENT_SPEC_PROFILES = {
          1: {
            badge: "01 \xB7 H \xB7 AGILE",
            accentHex: "#38BDF8",
            secondaryHex: "#7DD3FC",
            accentHexLight: "#0284C7",
            secondaryHexLight: "#0EA5E9",
            glowRgba: "rgba(56, 189, 248, 0.28)",
            roleTag: "HIGH-THROUGHPUT",
            switchSpecZh: "Sky-Ice Crystal",
            switchSpecEn: "Sky-Ice Crystal",
            taglineZh: "\u7B2C 1 \u65CF\u6D3B\u6CFC\u975E\u91D1\u5C5E \xB7 \u8F7B\u91CF\u75BE\u901F\u9AD8\u541E\u5410\u5E76\u53D1\u63A8\u7406\u6838",
            taglineEn: "Group 1 Reactive Nonmetal \xB7 Agile High-Throughput Reasoning Core",
            scenesZh: ["\u9AD8\u9891\u68C0\u7D22", "512K \u5E76\u53D1", "\u6781\u901F\u54CD\u5E94"],
            scenesEn: ["Fast Search", "512K Shard", "Low Latency"]
          },
          6: {
            badge: "06 \xB7 C \xB7 PRO",
            accentHex: "#3B82F6",
            secondaryHex: "#67E8F9",
            accentHexLight: "#1D4ED8",
            secondaryHexLight: "#0284C7",
            glowRgba: "rgba(59, 130, 246, 0.30)",
            roleTag: "COBALT \xB7 PRO",
            switchSpecZh: "Cobalt Diamond Prism",
            switchSpecEn: "Cobalt Diamond Prism",
            taglineZh: "\u7B2C 14 \u65CF\u56DB\u4EF7\u78B3\u57FA\u6838\u5FC3 \xB7 \u65D7\u8230\u6DF1\u5EA6\u5408\u6210\u4E0E\u590D\u6742\u5DE5\u7A0B\u4E3B\u529B",
            taglineEn: "Group 14 Tetravalent Carbon \xB7 Flagship Deep Synthesis & Architecture",
            scenesZh: ["\u6DF1\u5EA6\u63A8\u7406", "512K \u67B6\u6784", "\u4EE3\u7801\u4E3B\u529B"],
            scenesEn: ["Reasoning", "512K Arch", "Code Pro"]
          },
          10: {
            badge: "10 \xB7 Ne \xB7 FLOW",
            accentHex: "#FF6B4A",
            secondaryHex: "#FFB347",
            accentHexLight: "#EA580C",
            secondaryHexLight: "#D97706",
            glowRgba: "rgba(255, 107, 74, 0.30)",
            roleTag: "CORAL \xB7 FLOW",
            switchSpecZh: "Coral-Gold Glass",
            switchSpecEn: "Coral-Gold Glass",
            taglineZh: "\u7B2C 18 \u65CF\u7A00\u6709\u6C14\u4F53 \xB7 \u4F4E\u5EF6\u8FDF\u6D41\u5F0F\u591A\u6A21\u6001\u4E0E\u521B\u610F\u524D\u7AEF\u6838",
            taglineEn: "Group 18 Noble Gas \xB7 Luminous Low-Latency Multimodal & UI Craft",
            scenesZh: ["\u6D41\u5F0F\u7F16\u7801", "\u591A\u6A21\u6001", "\u521B\u610F\u524D\u6CBF"],
            scenesEn: ["Live Coding", "Multimodal", "UI Craft"]
          },
          18: {
            badge: "18 \xB7 Ar \xB7 PRO",
            accentHex: "#7C5CFF",
            secondaryHex: "#4F7CFF",
            accentHexLight: "#6D28D9",
            secondaryHexLight: "#4338CA",
            glowRgba: "rgba(124, 92, 255, 0.30)",
            roleTag: "INDIGO \xB7 QA",
            switchSpecZh: "Indigo-Violet Prism",
            switchSpecEn: "Indigo-Violet Prism",
            taglineZh: "\u7B2C 18 \u65CF\u7A00\u6709\u6C14\u4F53 \xB7 \u9AD8\u5BA1\u7F8E\u591A\u6A21\u6001\u89C6\u89C9\u8D28\u68C0\u4E0E\u7CBE\u5BC6\u5206\u6790\u6838",
            taglineEn: "Group 18 Noble Gas \xB7 High-Aesthetic Visual QA & Balanced Precision",
            scenesZh: ["\u89C6\u89C9\u9A8C\u8BC1", "512K \u5BA1\u6821", "\u7CBE\u5BC6\u5206\u6790"],
            scenesEn: ["Visual QA", "512K Audit", "Precision"]
          },
          fallback: {
            badge: "ELEMENT \xB7 SERIES",
            accentHex: "#60A5FA",
            secondaryHex: "#38BDF8",
            accentHexLight: "#2563EB",
            secondaryHexLight: "#0284C7",
            glowRgba: "rgba(96, 165, 250, 0.24)",
            roleTag: "ELEMENT CORE",
            switchSpecZh: "Crystal Prism",
            switchSpecEn: "Crystal Prism",
            taglineZh: "Google \u5316\u5B66\u5143\u7D20\u76F4\u8FDE\u5E8F\u5217 \xB7 \u539F\u751F\u5168\u6A21\u6001\u957F\u7A97\u53E3\u63A8\u7406\u6838",
            taglineEn: "Google Chemical Element Series \xB7 Native Long-Context Core",
            scenesZh: ["\u901A\u7528\u63A8\u7406", "\u4EE3\u7801\u751F\u6210", "512K \u957F\u7A97"],
            scenesEn: ["Reasoning", "Code Gen", "512K Ctx"]
          }
        };
        var AUX_MODEL_PRESETS = [
          {
            id: "orchestrator",
            oledAuxId: "orchestrator",
            miniKey: "orchestrator",
            shortLabel: "Orch",
            subLabel: "LATCH",
            badgeCode: "ORCH",
            defaultTitle: "Orchestrator",
            roleTag: "DUAL-CORE",
            accentHex: "#8B5CF6",
            accentHexLight: "#6D28D9",
            secondaryHex: "#F5B942",
            secondaryHexLight: "#B45309",
            glowRgba: "rgba(139, 92, 246, 0.32)",
            taglineZh: "\u661F\u4E91\u7D2B\u84DD\xD7\u6696\u91D1\u81EA\u9501\u7F16\u6392\u5F00\u5173 \xB7 \u4E3B\u6838\u89C4\u5212 + 1H \u9AD8\u901F\u5378\u8F7D",
            taglineEn: "Dual-Core Latching Mode Switch \xB7 Planner Core + 1H Offload",
            scenesZh: ["\u53CC\u6838\u89C4\u5212", "512K \u8DEF\u7531", "1H \u5378\u8F7D"],
            scenesEn: ["Dual-Core", "512K Route", "1H Offload"]
          },
          {
            id: "flash",
            oledAuxId: "flash",
            miniKey: "flash",
            shortLabel: "Flash",
            subLabel: "3.8",
            badgeCode: "FLASH",
            defaultTitle: "Gemini 3.8 Flash",
            roleTag: "HYPER-SPEED",
            accentHex: "#00D4FF",
            accentHexLight: "#0284C7",
            secondaryHex: "#67E8F9",
            secondaryHexLight: "#0891B2",
            glowRgba: "rgba(0, 212, 255, 0.30)",
            taglineZh: "\u7535\u5149\u9752\u84DD\u4E9A\u79D2\u7EA7\u54CD\u5E94\u6838 \xB7 \u5927\u89C4\u6A21\u4EE3\u7801\u68C0\u7D22\u4E0E\u9AD8\u9891\u5206\u8BCA\u4E3B\u529B",
            taglineEn: "Sub-Second Hyper-Velocity Core \xB7 Rapid Codebase Exploration & Triage",
            scenesZh: ["\u6781\u901F\u68C0\u7D22", "\u65E5\u5FD7\u521D\u7B5B", "\u9AD8\u9891\u5E76\u53D1"],
            scenesEn: ["Fast Search", "Log Triage", "Parallel"]
          },
          {
            id: "claude-opus",
            oledAuxId: "claude",
            miniKey: "claude",
            shortLabel: "Opus",
            subLabel: "5.5",
            badgeCode: "OPUS",
            defaultTitle: "Claude Opus 5.5",
            roleTag: "ARTISAN \xB7 DEEP",
            accentHex: "#E07A48",
            accentHexLight: "#C25929",
            secondaryHex: "#F4A261",
            secondaryHexLight: "#B45309",
            glowRgba: "rgba(224, 122, 72, 0.30)",
            taglineZh: "Anthropic \u9676\u571F\u6696\u73C0\u6676\u4F53\u65D7\u8230 \xB7 \u6DF1\u5EA6\u5BA1\u8BA1\u3001\u67B6\u6784\u601D\u8FA8\u4E0E\u7EC6\u817B\u5199\u4F5C\u6838",
            taglineEn: "Flagship Artisan Reasoning \xB7 Deep Code Audit & Nuanced Synthesis",
            scenesZh: ["\u6DF1\u5EA6\u5BA1\u9605", "\u67B6\u6784\u601D\u8FA8", "\u7CBE\u5DE5\u5199\u4F5C"],
            scenesEn: ["Code Audit", "Deep Debug", "Craft"]
          },
          {
            id: "claude-sonnet",
            oledAuxId: "claude",
            miniKey: "claude",
            shortLabel: "Sonnet",
            subLabel: "5.5",
            badgeCode: "SONNET",
            defaultTitle: "Claude Sonnet 5.5",
            roleTag: "AGILE \xB7 CODE",
            accentHex: "#D97742",
            accentHexLight: "#B45309",
            secondaryHex: "#F4B26A",
            secondaryHexLight: "#D97706",
            glowRgba: "rgba(217, 119, 66, 0.28)",
            taglineZh: "Anthropic \u9676\u571F\u6696\u73C0\u654F\u6377\u7F16\u7801\u6838 \xB7 \u9AD8\u9891\u7EC4\u4EF6\u6784\u5EFA\u4E0E\u5DE5\u5177\u94FE\u534F\u540C\u4E3B\u529B",
            taglineEn: "Balanced Agile Coding Core \xB7 Rapid UI Engineering & Tool Use",
            scenesZh: ["\u524D\u7AEF\u7CBE\u5DE5", "\u654F\u6377\u8FED\u4EE3", "\u5DE5\u5177\u534F\u540C"],
            scenesEn: ["UI Craft", "Fast Build", "Tool Use"]
          },
          {
            id: "gpt-oss",
            oledAuxId: "gpt",
            miniKey: "gpt",
            shortLabel: "GPT",
            subLabel: "120B",
            badgeCode: "GPT",
            defaultTitle: "GPT-OSS 120B",
            roleTag: "MATRIX \xB7 LOGIC",
            accentHex: "#4FD1C5",
            accentHexLight: "#0F766E",
            secondaryHex: "#99F6E4",
            secondaryHexLight: "#0D9488",
            glowRgba: "rgba(79, 209, 197, 0.28)",
            taglineZh: "\u6781\u7B80\u94F6\u9752\u51B0\u8584\u8377\u903B\u8F91\u77E9\u9635\u63A8\u7406\u6838 \xB7 \u540E\u7AEF\u903B\u8F91\u4EA4\u53C9\u6838\u9A8C\u4E0E\u5F00\u653E\u6743\u91CD\u63A8\u7406",
            taglineEn: "Silver-Mint Logic Matrix \xB7 Backend Cross-Verification & Math",
            scenesZh: ["\u7B97\u6CD5\u63A8\u6F14", "\u540E\u7AEF\u76F2\u5BA1", "\u903B\u8F91\u6821\u9A8C"],
            scenesEn: ["Algorithms", "Audit", "Logic Check"]
          },
          {
            id: "blind",
            oledAuxId: "standby",
            miniKey: "fallback",
            shortLabel: "\u2014",
            subLabel: "LOCK",
            badgeCode: "AUX",
            defaultTitle: "Aux Macro Slot \u2014 Reserved",
            roleTag: "RESERVED",
            accentHex: "#64748B",
            accentHexLight: "#475569",
            secondaryHex: "#475569",
            secondaryHexLight: "#334155",
            glowRgba: "rgba(100, 116, 139, 0.22)",
            taglineZh: "\u5B9A\u5236 CNC \u94DD\u5408\u91D1 2x3 \u526F\u76D8\u9884\u7559\u6269\u5C55\u952E\u4F4D \xB7 \u6697\u523B\u9633\u6781\u76F2\u952E",
            taglineEn: "Bespoke CNC 2x3 Aux Macro Pad Reserved Anodized Blind Keycap",
            scenesZh: ["\u6269\u5C55\u5E2D\u4F4D", "\u6697\u523B\u76F2\u952E", "AUX-06"],
            scenesEn: ["Reserved", "Blind Cap", "AUX-06"]
          }
        ];
        function normalizeZhEffortWord(word) {
          if (word === "\u8D85\u9AD8" || word === "\u6781\u9AD8" || word === "\u8D85\u6DF1") return "xhigh";
          if (word === "\u4E2D" || word === "\u4E2D\u7B49" || word === "\u4E2D\u601D\u8003") return "medium";
          if (word === "\u4F4E" || word === "\u4F4E\u601D\u8003" || word === "\u6781\u4F4E" || word === "\u6700\u4F4E") return "low";
          if (word === "\u5173\u95ED") return "off";
          if (word === "\u81EA\u52A8") return "auto";
          return "high";
        }
        function normalizeEnEffortWord(word) {
          var w = String(word || "").toLowerCase();
          if (w === "extra") return "xhigh";
          if (w === "med") return "medium";
          return w;
        }
        function stripEffortSuffixFromLabel(rawLabel) {
          var clean = String(rawLabel || "").replace(/^.*?\bcurrent:\s*/i, "").trim();
          var effort = "";
          var hasExplicit = false;
          var zhM = ZH_EFFORT_PAREN_RE.exec(clean);
          if (zhM) {
            effort = normalizeZhEffortWord(zhM[1]);
            clean = clean.slice(0, zhM.index).trim();
            hasExplicit = true;
          } else {
            var enM = EN_EFFORT_PAREN_RE.exec(clean);
            if (enM) {
              effort = normalizeEnEffortWord(enM[1]);
              clean = clean.slice(0, enM.index).trim();
              hasExplicit = true;
            } else {
              var bareEn = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(clean);
              if (bareEn) {
                var rEff = bareEn[1].toLowerCase().replace(/\s+/g, "");
                effort = rEff === "extrahigh" ? "xhigh" : normalizeEnEffortWord(rEff);
                clean = clean.slice(0, bareEn.index).trim();
                hasExplicit = true;
              } else {
                var bareZh = /\s+(超高思考|极高思考|高思考|中等思考|中思考|低思考|极低思考|最低思考|超深|超高|极高|中等|极低|最低|自动|关闭|高|中|低)\s*$/.exec(
                  clean
                );
                if (bareZh) {
                  effort = normalizeZhEffortWord(bareZh[1].replace(/思考$/, ""));
                  clean = clean.slice(0, bareZh.index).trim();
                  hasExplicit = true;
                }
              }
            }
          }
          return {
            baseName: clean || String(rawLabel || "").trim(),
            effort: effort && EFFORT_LABELS[effort] ? effort : "",
            hasExplicitEffort: hasExplicit
          };
        }
        function parseElementModelLabel(input) {
          if (!input) return null;
          var rawLabel = "";
          var modelId = "";
          if (typeof input === "string") {
            rawLabel = input.trim();
          } else if (typeof input === "object") {
            if (input.isCustom) return null;
            rawLabel = typeof input.label === "string" ? input.label.trim() : "";
            modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
          }
          if (!rawLabel) return null;
          if (EXCLUDED_FAMILY_RE.test(rawLabel) || modelId && EXCLUDED_FAMILY_RE.test(modelId)) {
            return null;
          }
          var baseName = rawLabel.replace(/^.*?\bcurrent:\s*/i, "").trim();
          var effort = "";
          var hasExplicitEffort = false;
          var zhMatch = ZH_EFFORT_PAREN_RE.exec(baseName);
          if (zhMatch) {
            effort = normalizeZhEffortWord(zhMatch[1]);
            baseName = baseName.slice(0, zhMatch.index).trim();
            hasExplicitEffort = true;
          } else {
            var enMatch = EN_EFFORT_PAREN_RE.exec(baseName);
            if (enMatch) {
              effort = normalizeEnEffortWord(enMatch[1]);
              baseName = baseName.slice(0, enMatch.index).trim();
              hasExplicitEffort = true;
            } else {
              var bareEnMatch = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(baseName);
              if (bareEnMatch) {
                var rawEff = bareEnMatch[1].toLowerCase().replace(/\s+/g, "");
                effort = rawEff === "extrahigh" ? "xhigh" : normalizeEnEffortWord(rawEff);
                baseName = baseName.slice(0, bareEnMatch.index).trim();
                hasExplicitEffort = true;
              } else {
                var bareZhMatch = /\s+(超高思考|极高思考|高思考|中等思考|中思考|低思考|极低思考|最低思考|超深|超高|极高|中等|极低|最低|自动|关闭|高|中|低)\s*$/.exec(
                  baseName
                );
                if (bareZhMatch) {
                  effort = normalizeZhEffortWord(bareZhMatch[1].replace(/思考$/, ""));
                  baseName = baseName.slice(0, bareZhMatch.index).trim();
                  hasExplicitEffort = true;
                }
              }
            }
          }
          if (!baseName || EXCLUDED_FAMILY_RE.test(baseName)) return null;
          if (effort === "auto") return null;
          var tokens = baseName.replace(/[^a-zA-Z0-9.]+/g, " ").trim().split(/\s+/).filter(Boolean);
          if (!tokens.length) return null;
          var hasGooglePrefix = /\b(?:gemini|google)\b/i.test(baseName) || /\bgemini\b/i.test(modelId);
          if (!hasGooglePrefix) return null;
          var matchedElement = null;
          for (var i = tokens.length - 1; i >= 0; i -= 1) {
            var tok = tokens[i].toLowerCase();
            if (tok === "gemini" || tok === "google") continue;
            if (/^\d+(?:\.\d+)*$/.test(tok)) continue;
            var elHit = ELEMENT_BY_NAME.get(tok);
            if (elHit) {
              matchedElement = elHit;
              break;
            }
            return null;
          }
          if (!matchedElement) return null;
          var normEffort = effort && EFFORT_LABELS[effort] ? effort : "medium";
          var slot = SLOT_BY_Z.get(matchedElement.slotZ) || matchedElement;
          return {
            z: matchedElement.z,
            slotZ: slot.z,
            symbol: slot.symbol,
            elementSymbol: matchedElement.symbol,
            name: slot.name,
            elementName: matchedElement.name,
            zh: slot.zh,
            mass: slot.mass,
            group: slot.group,
            baseName,
            effort: normEffort,
            effortLabel: hasExplicitEffort ? EFFORT_LABELS[normEffort] || normEffort : "Default",
            hasExplicitEffort
          };
        }
        function matchGoogleElementModels(modelOptions, effortIndex) {
          var grouped = /* @__PURE__ */ new Map();
          function ingestOption(opt, forcedEffort) {
            if (!opt) return;
            var optionObj = typeof opt === "string" ? { label: opt, value: opt } : opt;
            if (typeof optionObj.label !== "string") return;
            var parsed = parseElementModelLabel(optionObj);
            if (!parsed) return;
            var eff = forcedEffort ? normalizeEnEffortWord(forcedEffort) : parsed.effort;
            if (!EFFORT_LABELS[eff]) eff = parsed.effort || "medium";
            var entry = grouped.get(parsed.slotZ);
            if (!entry) {
              var slot = SLOT_BY_Z.get(parsed.slotZ);
              entry = {
                z: parsed.z,
                slotZ: parsed.slotZ,
                symbol: slot ? slot.symbol : parsed.symbol,
                name: parsed.elementName || parsed.name,
                zh: slot ? slot.zh : parsed.zh,
                mass: slot ? slot.mass : parsed.mass,
                group: slot ? slot.group : parsed.group,
                baseName: parsed.baseName,
                _byEffort: /* @__PURE__ */ new Map()
              };
              grouped.set(parsed.slotZ, entry);
            }
            if (!entry._byEffort.has(eff)) {
              entry._byEffort.set(eff, {
                effort: eff,
                label: parsed.hasExplicitEffort || forcedEffort ? EFFORT_LABELS[eff] || eff : "Default",
                option: optionObj,
                modelOption: optionObj
              });
            }
          }
          if (Array.isArray(modelOptions)) {
            for (var i = 0; i < modelOptions.length; i += 1) {
              ingestOption(modelOptions[i], "");
            }
          }
          if (effortIndex instanceof Map) {
            effortIndex.forEach(function(innerMap) {
              if (!(innerMap instanceof Map)) return;
              innerMap.forEach(function(opt, effKey) {
                ingestOption(opt, String(effKey || ""));
              });
            });
          }
          var result = [];
          var byZ = /* @__PURE__ */ new Map();
          var bySymbol = /* @__PURE__ */ new Map();
          var sortedKeys = Array.from(grouped.keys()).sort(function(a, b) {
            return a - b;
          });
          for (var k = 0; k < sortedKeys.length; k += 1) {
            var slotZ = sortedKeys[k];
            var raw = grouped.get(slotZ);
            var levels = [];
            for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
              var ek = EFFORT_ORDER[ei];
              if (raw._byEffort.has(ek)) {
                levels.push(raw._byEffort.get(ek));
              }
            }
            var finalized = {
              z: raw.z,
              slotZ: raw.slotZ,
              symbol: raw.symbol,
              name: raw.name,
              elementName: raw.name,
              zh: raw.zh,
              mass: raw.mass,
              group: raw.group,
              baseName: raw.baseName,
              levels,
              defaultOption: levels.length ? levels[levels.length - 1].option : null
            };
            result.push(finalized);
            byZ.set(slotZ, finalized);
            bySymbol.set(finalized.symbol, finalized);
          }
          Object.defineProperty(result, "byZ", { value: byZ, enumerable: false });
          Object.defineProperty(result, "bySymbol", { value: bySymbol, enumerable: false });
          return result;
        }
        function resolveBenchmarkMetrics(benchKey, effortCode, zh, isAvailable) {
          var useZh = Boolean(zh);
          var normEff = String(effortCode || "").toLowerCase();
          if (isAvailable === false) {
            return {
              isKnownBenchmark: false,
              scores: null,
              ratios: null,
              rawValues: null,
              rows: [],
              compactText: useZh ? "\u672A\u5F00\u653E\u5E2D\u4F4D" : "Locked Slot",
              effort: normEff,
              isAvailable: false
            };
          }
          var hasRecord = benchKey !== void 0 && benchKey !== null && Object.prototype.hasOwnProperty.call(BENCHMARK_2026Q4_DB, benchKey);
          var rec = hasRecord ? BENCHMARK_2026Q4_DB[benchKey] : null;
          if (!rec) {
            return {
              isKnownBenchmark: false,
              scores: null,
              ratios: null,
              rawValues: null,
              rows: [],
              compactText: useZh ? "\u6682\u65E0\u6743\u5A01\u8DD1\u5206\u6570\u636E" : "No Benchmark Data",
              effort: normEff,
              isAvailable: true
            };
          }
          if (normEff === "max" || normEff === "extra") normEff = "xhigh";
          if (normEff === "minimal" || normEff === "off") normEff = "low";
          var tier = rec.tiers[normEff] || normEff === "xhigh" && rec.tiers.high || rec.tiers[rec.defaultTier] || rec.tiers.high || rec.tiers.medium;
          var sciCeil = BENCHMARK_CEILINGS[rec.sciName] || 100;
          var sweCeil = BENCHMARK_CEILINGS[rec.sweName] || 100;
          var r0 = Math.max(0.06, Math.min(1, tier.aa / BENCHMARK_CEILINGS.aa));
          var r1 = Math.max(0.06, Math.min(1, tier.term / BENCHMARK_CEILINGS.term));
          var r2 = Math.max(0.06, Math.min(1, tier.sci / sciCeil));
          var r3 = Math.max(0.06, Math.min(1, tier.swe / sweCeil));
          var r4 = Math.max(0.06, Math.min(1, rec.tps / BENCHMARK_CEILINGS.tps));
          var sweDisplayLbl = rec.sweName === "SWE-Verified" ? "SWE-Ver" : rec.sweName;
          var aaStr = String(tier.aa);
          var termStr = tier.term.toFixed(1) + "%";
          var sciStr = tier.sci.toFixed(1) + "%";
          var sweStr = tier.swe.toFixed(1) + "%";
          var tpsStr = rec.tps + " tok/s";
          var scoresArr = [r0, r1, r2, r3, r4];
          return {
            isKnownBenchmark: true,
            scores: scoresArr,
            ratios: scoresArr.slice(),
            rawValues: [tier.aa, tier.term, tier.sci, tier.swe, rec.tps],
            rows: [
              { label: "AA v5", valText: aaStr, fillPct: Math.round(r0 * 100), raw: tier.aa, unit: "int" },
              { label: "TermBench", valText: termStr, fillPct: Math.round(r1 * 100), raw: tier.term, unit: "pct" },
              { label: rec.sciName, valText: sciStr, fillPct: Math.round(r2 * 100), raw: tier.sci, unit: "pct" },
              { label: sweDisplayLbl, valText: sweStr, fillPct: Math.round(r3 * 100), raw: tier.swe, unit: "pct" },
              { label: useZh ? "\u541E\u5410\u901F\u7387" : "Velocity", valText: tpsStr, fillPct: Math.round(r4 * 100), raw: rec.tps, unit: "tps" }
            ],
            compactText: "AA " + aaStr + " \xB7 Term " + termStr + " \xB7 " + tpsStr,
            effort: normEff || rec.defaultTier,
            isAvailable: true
          };
        }
        function readNativeOptionDescription(optionObj) {
          if (!optionObj || typeof optionObj !== "object") return "";
          var cand = typeof optionObj.description === "string" ? optionObj.description : typeof optionObj.subtitle === "string" ? optionObj.subtitle : typeof optionObj.detail === "string" ? optionObj.detail : "";
          return cand.trim();
        }
        function buildNeutralAuxPreset(id, baseName, shortLabel, subLabel, badgeCode, nativeDesc, styleHint) {
          var title = baseName || shortLabel || "Native Model";
          var desc = nativeDesc ? String(nativeDesc).trim() : "";
          var isClaudeFamily = styleHint === "claude";
          return {
            id,
            oledAuxId: isClaudeFamily ? "claude" : "standby",
            miniKey: isClaudeFamily ? "claude" : "fallback",
            shortLabel: shortLabel || "Aux",
            subLabel: subLabel || "EXT",
            badgeCode: badgeCode || "AUX",
            defaultTitle: title,
            roleTag: isClaudeFamily ? "CLAUDE \xB7 NATIVE" : "NATIVE \xB7 MODEL",
            accentHex: isClaudeFamily ? "#D97742" : "#8EA4C8",
            accentHexLight: isClaudeFamily ? "#B45309" : "#475569",
            secondaryHex: isClaudeFamily ? "#F4B26A" : "#A5B4FC",
            secondaryHexLight: isClaudeFamily ? "#D97706" : "#64748B",
            glowRgba: isClaudeFamily ? "rgba(217, 119, 66, 0.24)" : "rgba(142, 164, 200, 0.24)",
            taglineZh: desc || title + " \xB7 \u539F\u751F\u6A21\u578B\u914D\u7F6E\uFF08\u6682\u65E0 2026Q4 \u57FA\u51C6\u8DD1\u5206\uFF09",
            taglineEn: desc || title + " \xB7 Native model configuration (no benchmark data)",
            scenesZh: ["\u539F\u751F\u6A21\u578B", "\u63A8\u7406\u6863\u4F4D", "\u6269\u5C55\u5E2D\u4F4D"],
            scenesEn: ["Native", "Thinking", "Ext Slot"]
          };
        }
        function extractShortToken(baseName) {
          var cleanShort = String(baseName || "").replace(/[^A-Za-z0-9]+/g, " ").trim().split(/\s+/)[0] || "Aux";
          if (cleanShort.length > 6) cleanShort = cleanShort.slice(0, 6);
          return cleanShort;
        }
        function extractSubVersionToken(baseName) {
          var mSize = /\b(\d+[bBmM])\b/.exec(baseName);
          if (mSize) return mSize[1].toUpperCase();
          var mVer = /\b([vVrR]?\d+(?:\.\d+)?)\b/.exec(baseName);
          if (mVer) return mVer[1].toUpperCase();
          return "EXT";
        }
        function classifyNonElementOption(optionObj, forcedEffortKey) {
          var opt = typeof optionObj === "string" ? { label: optionObj, value: optionObj } : optionObj || {};
          var rawLabel = typeof opt.label === "string" ? opt.label.trim() : "";
          var modelId = typeof opt.modelId === "string" ? opt.modelId.trim() : "";
          var nativeDesc = readNativeOptionDescription(opt);
          var hay = (rawLabel + " " + modelId).toLowerCase();
          if (opt.nativeSelection) {
            var nativeBase = stripEffortSuffixFromLabel(rawLabel).baseName;
            var nativeEffort = normalizeEnEffortWord(opt.nativeSelection.reasoningEffort) || "high";
            var nativeShort = extractShortToken(nativeBase);
            var nativeKey = "native:" + JSON.stringify([opt.nativeSelection.provider, opt.nativeSelection.model]);
            return {
              groupKey: nativeKey,
              priority: 5,
              preset: buildNeutralAuxPreset(nativeKey, nativeBase, nativeShort, extractSubVersionToken(nativeBase), nativeShort.toUpperCase(), nativeDesc, ""),
              baseName: nativeBase,
              nativeDescription: nativeDesc,
              variantEffort: nativeEffort,
              variantLabel: opt.nativeSelection.reasoningEffort ? EFFORT_LABELS[nativeEffort] || nativeEffort : "Default",
              preferAsDefault: true,
              isKnownBenchmark: false
            };
          }
          if (/orchestrator|编排|调度器/.test(hay)) {
            var isVariant = /\(/.test(rawLabel);
            return {
              groupKey: "orchestrator",
              priority: 0,
              preset: AUX_MODEL_PRESETS[0],
              baseName: "Orchestrator",
              nativeDescription: nativeDesc,
              variantEffort: "",
              variantLabel: "",
              preferAsDefault: !isVariant,
              isKnownBenchmark: false
            };
          }
          var stripped = stripEffortSuffixFromLabel(rawLabel);
          var effResolved = forcedEffortKey ? normalizeEnEffortWord(forcedEffortKey) : stripped.effort;
          var hasExp = Boolean(forcedEffortKey || stripped.hasExplicitEffort);
          if (!EFFORT_LABELS[effResolved]) effResolved = "";
          if (/\bflash\b/.test(hay)) {
            var verFlash = /\b(\d+\.\d+)\b/.exec(stripped.baseName);
            var fEff = effResolved || "high";
            return {
              groupKey: "flash",
              priority: 1,
              preset: AUX_MODEL_PRESETS[1],
              baseName: stripped.baseName,
              nativeDescription: nativeDesc,
              subLabelOverride: verFlash ? verFlash[1] : "FAST",
              variantEffort: fEff,
              variantLabel: hasExp ? EFFORT_LABELS[fEff] || fEff : "Adaptive",
              preferAsDefault: !hasExp || fEff === "high",
              isKnownBenchmark: true
            };
          }
          if (/\bopus\b/.test(hay)) {
            var verOpus = /\b(\d+(?:\.\d+)?)\b/.exec(stripped.baseName);
            var oEff = effResolved || "high";
            return {
              groupKey: "claude-opus",
              priority: 2,
              preset: AUX_MODEL_PRESETS[2],
              baseName: stripped.baseName,
              nativeDescription: nativeDesc,
              subLabelOverride: verOpus ? verOpus[1] : "DEEP",
              variantEffort: oEff,
              variantLabel: hasExp ? EFFORT_LABELS[oEff] || oEff : "High",
              preferAsDefault: !hasExp || oEff === "high",
              isKnownBenchmark: true
            };
          }
          if (/\bsonnet\b/.test(hay)) {
            var verSonnet = /\b(\d+(?:\.\d+)?)\b/.exec(stripped.baseName);
            var sEff = effResolved || "high";
            return {
              groupKey: "claude-sonnet",
              priority: 3,
              preset: AUX_MODEL_PRESETS[3],
              baseName: stripped.baseName,
              nativeDescription: nativeDesc,
              shortLabelOverride: "Sonnet",
              badgeCodeOverride: "SONNET",
              subLabelOverride: verSonnet ? verSonnet[1] : "CODE",
              variantEffort: sEff,
              variantLabel: hasExp ? EFFORT_LABELS[sEff] || sEff : "Adaptive",
              preferAsDefault: !hasExp || sEff === "high",
              isKnownBenchmark: true
            };
          }
          if (/\b(?:haiku|claude|anthropic)\b/.test(hay)) {
            var isHaiku = /\bhaiku\b/.test(hay);
            var clShort = isHaiku ? "Haiku" : "Claude";
            var clBadge = isHaiku ? "HAIKU" : "CLAUDE";
            var clSub = extractSubVersionToken(stripped.baseName);
            var clEff = effResolved || "high";
            var clGroup = isHaiku ? "claude-haiku" : "custom:" + stripped.baseName.toLowerCase();
            return {
              groupKey: clGroup,
              priority: isHaiku ? 3.5 : 3.7,
              preset: buildNeutralAuxPreset(clGroup, stripped.baseName, clShort, clSub, clBadge, nativeDesc, "claude"),
              baseName: stripped.baseName,
              nativeDescription: nativeDesc,
              shortLabelOverride: clShort,
              badgeCodeOverride: clBadge,
              subLabelOverride: clSub,
              variantEffort: clEff,
              variantLabel: hasExp ? EFFORT_LABELS[clEff] || clEff : "Default",
              preferAsDefault: !hasExp || clEff === "high",
              isKnownBenchmark: false
            };
          }
          if (/\bgpt[-_\s]?oss\b/.test(hay)) {
            var subGpt = /\b(\d+[bB])\b/.exec(stripped.baseName);
            var gEff = effResolved || "medium";
            return {
              groupKey: "gpt-oss",
              priority: 4,
              preset: AUX_MODEL_PRESETS[4],
              baseName: stripped.baseName,
              nativeDescription: nativeDesc,
              shortLabelOverride: "GPT",
              badgeCodeOverride: "GPT",
              subLabelOverride: subGpt ? subGpt[1].toUpperCase() : "OSS",
              variantEffort: gEff,
              variantLabel: hasExp ? EFFORT_LABELS[gEff] || gEff : "Adaptive",
              preferAsDefault: !hasExp || gEff === "high" || gEff === "medium",
              isKnownBenchmark: true
            };
          }
          var cleanShort = extractShortToken(stripped.baseName);
          var cleanSub = extractSubVersionToken(stripped.baseName);
          var cleanBadge = cleanShort.toUpperCase();
          var customKey = "custom:" + stripped.baseName.toLowerCase();
          var cEff = effResolved || "high";
          return {
            groupKey: customKey,
            priority: 5,
            preset: buildNeutralAuxPreset(customKey, stripped.baseName, cleanShort, cleanSub, cleanBadge, nativeDesc, ""),
            baseName: stripped.baseName,
            nativeDescription: nativeDesc,
            shortLabelOverride: cleanShort,
            badgeCodeOverride: cleanBadge,
            subLabelOverride: cleanSub,
            variantEffort: cEff,
            variantLabel: hasExp ? EFFORT_LABELS[cEff] || cEff : "Default",
            preferAsDefault: true,
            isKnownBenchmark: false
          };
        }
        function buildBlindAuxSlot(slotIndex) {
          var bp = AUX_MODEL_PRESETS[5];
          return {
            slotIndex,
            auxIndex: slotIndex,
            id: "blind-" + slotIndex,
            groupKey: "blind-" + slotIndex,
            oledAuxId: "standby",
            miniKey: "fallback",
            shortLabel: bp.shortLabel,
            subLabel: bp.subLabel,
            badgeCode: bp.badgeCode,
            title: bp.defaultTitle,
            roleTag: bp.roleTag,
            accentHex: bp.accentHex,
            accentHexLight: bp.accentHexLight,
            secondaryHex: bp.secondaryHex,
            secondaryHexLight: bp.secondaryHexLight,
            glowRgba: bp.glowRgba,
            taglineZh: bp.taglineZh,
            taglineEn: bp.taglineEn,
            tagline: bp.taglineEn,
            scenesZh: bp.scenesZh,
            scenesEn: bp.scenesEn,
            scenes: bp.scenesEn.slice(),
            nativeDescription: "",
            isKnownBenchmark: false,
            scores: null,
            available: false,
            levels: [],
            defaultOption: null,
            allOptions: []
          };
        }
        function unwrapAuxList(list) {
          if (Array.isArray(list)) return list;
          if (list && Array.isArray(list.allAuxModels)) return list.allAuxModels;
          return [];
        }
        function getAuxPageCount(list) {
          var arr = unwrapAuxList(list);
          if (!arr.length) return 0;
          return Math.ceil(arr.length / AUX_PAGE_SIZE);
        }
        function getAuxPageSlice(list, page) {
          var arr = unwrapAuxList(list);
          if (!arr.length) return [];
          var pageCount = Math.ceil(arr.length / AUX_PAGE_SIZE);
          var p = Number(page);
          if (!Number.isFinite(p) || p < 0) p = 0;
          p = Math.floor(p);
          if (p >= pageCount) p = pageCount - 1;
          var start = p * AUX_PAGE_SIZE;
          return arr.slice(start, start + AUX_PAGE_SIZE);
        }
        function findAuxPageForId(list, id) {
          var arr = unwrapAuxList(list);
          if (!arr.length || id === void 0 || id === null || id === "") return -1;
          var target = String(id).trim().toLowerCase();
          for (var i = 0; i < arr.length; i += 1) {
            var item = arr[i];
            if (!item) continue;
            if (item.id !== void 0 && String(item.id).toLowerCase() === target || item.groupKey !== void 0 && String(item.groupKey).toLowerCase() === target || item.title !== void 0 && String(item.title).toLowerCase() === target || item.defaultOption && (item.defaultOption.modelId && String(item.defaultOption.modelId).toLowerCase() === target || item.defaultOption.value && String(item.defaultOption.value).toLowerCase() === target || item.defaultOption.label && String(item.defaultOption.label).toLowerCase() === target)) {
              return Math.floor(i / AUX_PAGE_SIZE);
            }
          }
          return -1;
        }
        function padAuxPageSlots(pageSlice) {
          var out = Array.isArray(pageSlice) ? pageSlice.slice(0, AUX_PAGE_SIZE) : [];
          for (var i = out.length; i < AUX_PAGE_SIZE; i += 1) {
            out.push(buildBlindAuxSlot(i));
          }
          return out;
        }
        function matchHostAuxModels(modelOptions, effortIndex, orchestratorPlanners, options) {
          var opts = options && typeof options === "object" ? options : {};
          var useZh = Boolean(opts.zh);
          var hasHostMenu = Array.isArray(modelOptions) && modelOptions.length > 0;
          if (!hasHostMenu) {
            var demoOut = [];
            var demoReal = [];
            for (var di = 0; di < AUX_PAGE_SIZE; di += 1) {
              var dp = AUX_MODEL_PRESETS[di];
              var isDemoAvail = di < 5;
              var demoOpt = isDemoAvail ? { label: dp.defaultTitle, value: dp.id, modelId: dp.id } : null;
              var demoBench = resolveBenchmarkMetrics(dp.id, "high", useZh, isDemoAvail);
              var demoSlot = {
                slotIndex: di,
                auxIndex: di,
                id: dp.id,
                groupKey: dp.id,
                oledAuxId: dp.oledAuxId,
                miniKey: dp.miniKey,
                shortLabel: dp.shortLabel,
                subLabel: dp.subLabel,
                badgeCode: dp.badgeCode,
                title: dp.defaultTitle,
                roleTag: dp.roleTag,
                accentHex: dp.accentHex,
                accentHexLight: dp.accentHexLight || dp.accentHex,
                secondaryHex: dp.secondaryHex,
                secondaryHexLight: dp.secondaryHexLight || dp.secondaryHex,
                glowRgba: dp.glowRgba,
                taglineZh: dp.taglineZh,
                taglineEn: dp.taglineEn,
                tagline: useZh ? dp.taglineZh : dp.taglineEn,
                scenesZh: dp.scenesZh,
                scenesEn: dp.scenesEn,
                scenes: (useZh ? dp.scenesZh : dp.scenesEn).slice(),
                nativeDescription: "",
                isKnownBenchmark: Boolean(demoBench.isKnownBenchmark),
                scores: demoBench.isKnownBenchmark && demoBench.scores ? demoBench.scores.slice() : null,
                available: isDemoAvail,
                levels: isDemoAvail && dp.id !== "orchestrator" ? [{ effort: "high", label: "Adaptive", option: demoOpt, modelOption: demoOpt }] : [],
                defaultOption: demoOpt,
                allOptions: demoOpt ? [demoOpt] : []
              };
              demoOut.push(demoSlot);
              if (isDemoAvail) demoReal.push(demoSlot);
            }
            Object.defineProperty(demoOut, "allAuxModels", { value: demoReal, enumerable: false });
            return demoOut;
          }
          var groups = /* @__PURE__ */ new Map();
          var orderCounter = 0;
          function ingestAuxOpt(rawOpt, forcedEffKey) {
            if (!rawOpt) return;
            var optObj = typeof rawOpt === "string" ? { label: rawOpt, value: rawOpt } : rawOpt.nodeType === 1 ? { label: String(rawOpt.textContent || "").trim(), _domNode: rawOpt } : rawOpt;
            if (!optObj || typeof optObj.label !== "string" || !optObj.label.trim()) return;
            if (parseElementModelLabel(optObj)) return;
            var cls = classifyNonElementOption(optObj, forcedEffKey);
            var g = groups.get(cls.groupKey);
            if (!g) {
              g = {
                groupKey: cls.groupKey,
                priority: cls.priority,
                order: orderCounter++,
                preset: cls.preset,
                baseName: cls.baseName,
                nativeDescription: cls.nativeDescription || "",
                shortLabel: cls.shortLabelOverride || cls.preset.shortLabel,
                subLabel: cls.subLabelOverride || cls.preset.subLabel,
                badgeCode: cls.badgeCodeOverride || cls.preset.badgeCode,
                byEffort: /* @__PURE__ */ new Map(),
                defaultOption: optObj,
                hasPreferredDefault: Boolean(cls.preferAsDefault),
                allOptions: []
              };
              groups.set(cls.groupKey, g);
            } else if (!g.nativeDescription && cls.nativeDescription) {
              g.nativeDescription = cls.nativeDescription;
            }
            if (g.allOptions.indexOf(optObj) === -1) {
              g.allOptions.push(optObj);
            }
            if (!g.hasPreferredDefault && cls.preferAsDefault) {
              g.defaultOption = optObj;
              g.hasPreferredDefault = true;
            }
            if (cls.groupKey !== "orchestrator") {
              var effCode = cls.variantEffort || "high";
              if (!g.byEffort.has(effCode)) {
                g.byEffort.set(effCode, {
                  effort: effCode,
                  label: cls.variantLabel || "Adaptive",
                  option: optObj,
                  modelOption: optObj
                });
              }
            }
          }
          for (var i = 0; i < modelOptions.length; i += 1) {
            ingestAuxOpt(modelOptions[i], "");
          }
          if (effortIndex instanceof Map) {
            effortIndex.forEach(function(innerMap) {
              if (!(innerMap instanceof Map)) return;
              innerMap.forEach(function(opt, effKey) {
                ingestAuxOpt(opt, String(effKey || ""));
              });
            });
          }
          if (Array.isArray(orchestratorPlanners)) {
            for (var pi = 0; pi < orchestratorPlanners.length; pi += 1) {
              var pOpt = orchestratorPlanners[pi];
              if (pOpt && !parseElementModelLabel(pOpt) && groups.size > 0) {
                var pCls = classifyNonElementOption(pOpt, "");
                if (groups.has(pCls.groupKey)) {
                  ingestAuxOpt(pOpt, "");
                }
              }
            }
          }
          var sortedGroups = Array.from(groups.values()).sort(function(a, b) {
            if (a.priority !== b.priority) return a.priority - b.priority;
            return a.order - b.order;
          });
          var totalSlots = Math.max(AUX_PAGE_SIZE, sortedGroups.length);
          var slots = [];
          var realAuxModels = [];
          for (var k = 0; k < totalSlots; k += 1) {
            if (k < sortedGroups.length) {
              var sg = sortedGroups[k];
              var pr = sg.preset;
              var orderedLevels = [];
              for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
                var ek = EFFORT_ORDER[ei];
                if (sg.byEffort.has(ek)) {
                  orderedLevels.push(sg.byEffort.get(ek));
                }
              }
              sg.byEffort.forEach(function(lvObj, lvKey) {
                if (EFFORT_ORDER.indexOf(lvKey) === -1) {
                  orderedLevels.push(lvObj);
                }
              });
              if (orderedLevels.length >= 2) {
                for (var li = 0; li < orderedLevels.length; li += 1) {
                  if (EFFORT_LABELS[orderedLevels[li].effort]) {
                    orderedLevels[li].label = EFFORT_LABELS[orderedLevels[li].effort];
                  }
                }
              }
              var slotId = sg.groupKey;
              var initBench = resolveBenchmarkMetrics(slotId, "high", useZh, true);
              var taglineZh = sg.nativeDescription || pr.taglineZh;
              var taglineEn = sg.nativeDescription || pr.taglineEn;
              var slotItem = {
                slotIndex: k,
                auxIndex: k,
                id: slotId,
                groupKey: sg.groupKey,
                oledAuxId: pr.oledAuxId,
                miniKey: pr.miniKey,
                shortLabel: sg.shortLabel,
                subLabel: sg.subLabel,
                badgeCode: sg.badgeCode,
                title: sg.baseName,
                roleTag: pr.roleTag,
                accentHex: pr.accentHex,
                accentHexLight: pr.accentHexLight || pr.accentHex,
                secondaryHex: pr.secondaryHex,
                secondaryHexLight: pr.secondaryHexLight || pr.secondaryHex,
                glowRgba: pr.glowRgba,
                taglineZh,
                taglineEn,
                tagline: useZh ? taglineZh : taglineEn,
                scenesZh: pr.scenesZh,
                scenesEn: pr.scenesEn,
                scenes: (useZh ? pr.scenesZh : pr.scenesEn).slice(),
                nativeDescription: sg.nativeDescription || "",
                isKnownBenchmark: Boolean(initBench.isKnownBenchmark),
                scores: initBench.isKnownBenchmark && initBench.scores ? initBench.scores.slice() : null,
                available: true,
                levels: orderedLevels,
                defaultOption: sg.defaultOption,
                allOptions: sg.allOptions
              };
              slots.push(slotItem);
              realAuxModels.push(slotItem);
            } else {
              slots.push(buildBlindAuxSlot(k));
            }
          }
          Object.defineProperty(slots, "allAuxModels", { value: realAuxModels, enumerable: false });
          return slots;
        }
        function getGroupLabel(group, zh) {
          var meta = GROUP_META[group] || GROUP_META.transition;
          return zh ? meta.zh : meta.en;
        }
        function getElementSpecProfile(z) {
          return ELEMENT_SPEC_PROFILES[z] || ELEMENT_SPEC_PROFILES.fallback;
        }
        function getElementLore(z, zh) {
          var slot = SLOT_BY_Z.get(Number(z));
          var lore = ELEMENT_LORE[Number(z)];
          if (lore) return zh ? lore.zh : lore.en;
          if (!slot) {
            return zh ? "Google \u5316\u5B66\u5143\u7D20\u76F4\u8FDE\u5E8F\u5217" : "Google Chemical Element Series";
          }
          var groupText = getGroupLabel(slot.group, zh);
          return zh ? "\u7B2C " + slot.col + " \u65CF \xB7 " + groupText + " \xB7 Google \u5143\u7D20\u76F4\u8FDE\u6A21\u578B" : "Group " + slot.col + " \xB7 " + groupText + " \xB7 Google Element Series";
        }
        function getRadarAxes(zh) {
          return RADAR_AXES.map(function(ax) {
            return {
              key: ax.key,
              label: zh ? ax.zh : ax.en,
              vertexLabel: zh ? ax.vertexZh : ax.vertexEn
            };
          });
        }
        function resolveElementDisplay(slotOrZ, zh) {
          var useZh = Boolean(zh);
          var slot = typeof slotOrZ === "object" && slotOrZ ? slotOrZ : SLOT_BY_Z.get(Number(slotOrZ)) || ELEMENTS_90[5];
          var prof = getElementSpecProfile(slot.z);
          return {
            z: slot.z,
            symbol: slot.symbol,
            name: slot.name,
            displayName: useZh ? slot.name + " (" + slot.zh + ")" : slot.name,
            groupLabel: getGroupLabel(slot.group, useZh),
            lore: getElementLore(slot.z, useZh),
            roleTag: prof.roleTag,
            switchSpec: useZh ? prof.switchSpecZh : prof.switchSpecEn,
            tagline: useZh ? prof.taglineZh : prof.taglineEn,
            scenes: (useZh ? prof.scenesZh : prof.scenesEn).slice()
          };
        }
        function resolveAuxSlotDisplay(slot, zh) {
          var useZh = Boolean(zh);
          if (!slot || typeof slot !== "object") {
            return {
              title: "",
              shortLabel: "",
              roleTag: "",
              tagline: "",
              scenes: [],
              nativeDescription: ""
            };
          }
          var nativeDesc = typeof slot.nativeDescription === "string" ? slot.nativeDescription.trim() : "";
          return {
            id: slot.id || "",
            title: slot.title || "",
            shortLabel: slot.shortLabel || "",
            roleTag: slot.roleTag || "",
            tagline: nativeDesc || (useZh ? slot.taglineZh || slot.taglineEn || "" : slot.taglineEn || ""),
            scenes: (useZh ? slot.scenesZh || slot.scenesEn || [] : slot.scenesEn || []).slice(),
            nativeDescription: nativeDesc
          };
        }
        function getLocalizedEffortLabel(effortCode, zh) {
          var code = String(effortCode || "").toLowerCase();
          if (zh && EFFORT_LABELS_ZH[code]) return EFFORT_LABELS_ZH[code];
          return EFFORT_LABELS[code] || effortCode || "";
        }
        return {
          AUX_PAGE_SIZE,
          DEFAULT_MAX_CONTEXT_TOKENS,
          EFFORT_ORDER,
          EFFORT_NORM_MAP,
          EFFORT_LABELS,
          EFFORT_LABELS_ZH,
          MODEL_TRIGGER_TEXT_RE,
          EXCLUDED_FAMILY_RE,
          ZH_EFFORT_PAREN_RE,
          EN_EFFORT_PAREN_RE,
          ELEMENTS_90,
          SLOT_BY_Z,
          ELEMENT_BY_NAME,
          GROUP_META,
          ELEMENT_LORE,
          ELEMENT_SPEC_PROFILES,
          MINI_BADGE_SOUL_HEX,
          MINI_BADGE_THEME_SUBSTRATES,
          CORE_FOUR_ELEMENTS,
          HUD_GEM_STYLES,
          BENCHMARK_SOURCE_CITATION,
          BENCHMARK_SOURCE_CITATION_SHORT,
          RADAR_AXES,
          BENCHMARK_CEILINGS,
          BENCHMARK_2026Q4_DB,
          AUX_MODEL_PRESETS,
          parseHexRgb255,
          lerpRgb255,
          rgba255Css,
          rgb255ToHex,
          resolveThemeNativeMiniBadgeColors,
          normalizeZhEffortWord,
          normalizeEnEffortWord,
          stripEffortSuffixFromLabel,
          parseElementModelLabel,
          matchGoogleElementModels,
          resolveBenchmarkMetrics,
          classifyNonElementOption,
          matchHostAuxModels,
          getAuxPageCount,
          getAuxPageSlice,
          findAuxPageForId,
          padAuxPageSlots,
          getGroupLabel,
          getElementSpecProfile,
          getElementLore,
          getRadarAxes,
          resolveElementDisplay,
          resolveAuxSlotDisplay,
          getLocalizedEffortLabel
        };
      }
    );
  }
});

// src/theme/client/runtime/periodic-upstream/orch-live-badge.cjs
var require_orch_live_badge = __commonJS({
  "src/theme/client/runtime/periodic-upstream/orch-live-badge.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") {
        module2.exports = api;
      }
      if (root && typeof root === "object") {
        root.__agPeriodicOrchLiveBadge = api;
      }
      if (typeof globalThis === "object" && globalThis) {
        globalThis.__agPeriodicOrchLiveBadge = api;
      }
      if (typeof window === "object" && window) {
        window.__agPeriodicOrchLiveBadge = api;
      }
    })(
      typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports,
      function() {
        "use strict";
        var BAR_SELECTOR = '[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, [data-ag-pulse-bar="true"], #ag-pulse-status-bar';
        var ORCH_LABEL_RE = /orchestrator|\u7f16\u6392|\u8c03\u5ea6\u5668/i;
        var ORCH_ONLY_RE = /^(?:orchestrator|\u7f16\u6392|\u8c03\u5ea6\u5668)$/i;
        function resolvePulseHostForTelemetry(doc, rt, opts) {
          var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
          var tel = rt && rt.__agPrismTelemetry;
          try {
            if (anchor && tel && typeof tel.getBarForView === "function") {
              var byView = tel.getBarForView(anchor);
              if (byView && byView.shadowRoot) return byView;
            }
          } catch (e0) {
          }
          try {
            if (anchor && typeof anchor.closest === "function") {
              var inputPane = anchor.closest('[data-testid="agent-input-box"]');
              if (inputPane && typeof inputPane.querySelector === "function") {
                var inputBar = inputPane.querySelector(BAR_SELECTOR);
                if (inputBar && inputBar.shadowRoot) return inputBar;
              }
              var convPane = anchor.closest('[data-testid="conversation-view"]');
              if (convPane && convPane !== inputPane && typeof convPane.querySelector === "function") {
                var convBar = convPane.querySelector(BAR_SELECTOR);
                if (convBar && convBar.shadowRoot) return convBar;
              }
            }
          } catch (e1) {
          }
          try {
            if (tel && typeof tel.getActiveBar === "function") {
              var actBar = tel.getActiveBar();
              if (actBar && actBar.shadowRoot) return actBar;
            }
          } catch (e2) {
          }
          try {
            if (!doc) return null;
            return typeof doc.getElementById === "function" && (doc.getElementById("ag-prism-pulse-bar") || doc.getElementById("ag-pulse-status-bar")) || typeof doc.querySelector === "function" && doc.querySelector(BAR_SELECTOR) || null;
          } catch (e3) {
            return null;
          }
        }
        function resolveLiveModelDomNode(doc, rt, opts) {
          var pulseHost = resolvePulseHostForTelemetry(doc, rt, opts);
          var sr = pulseHost && pulseHost.shadowRoot;
          if (!sr) return null;
          var node = typeof sr.getElementById === "function" && sr.getElementById("context-model") || typeof sr.querySelector === "function" && sr.querySelector("#context-model") || null;
          return node ? { pulseHost, node } : null;
        }
        function sanitizeLiveInvokedModelLabel(raw) {
          var s = String(raw || "").replace(/\s+/g, " ").trim();
          if (!s || s === "\u2014" || s === "-") return "";
          if (/^antigravity\s+model$/i.test(s)) return "";
          if (ORCH_ONLY_RE.test(s)) return "";
          return s;
        }
        function readHostLiveInvokedModel(doc, rt, opts) {
          var tel = rt && rt.__agPrismTelemetry;
          var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
          try {
            var hit = resolveLiveModelDomNode(doc, rt, opts);
            if (hit && hit.node) {
              var domModel = sanitizeLiveInvokedModelLabel(hit.node.textContent);
              if (domModel) {
                var isFallbackBar = typeof hit.pulseHost.getAttribute === "function" && hit.pulseHost.getAttribute("data-ag-prism-fallback") === "1";
                var skipLocalEst = false;
                if (isFallbackBar && tel && typeof tel.getSnapshotForBar === "function") {
                  try {
                    var hostSnap = tel.getSnapshotForBar(hit.pulseHost);
                    if (hostSnap && hostSnap.connection === "local-estimate") skipLocalEst = true;
                  } catch (eSnap0) {
                  }
                }
                if (!skipLocalEst) return domModel;
              }
            }
          } catch (eDom) {
          }
          try {
            if (tel && typeof tel.getSnapshotForBar === "function") {
              var scopedBar = anchor && typeof tel.getBarForView === "function" ? tel.getBarForView(anchor) : typeof tel.getActiveBar === "function" ? tel.getActiveBar() : null;
              var snap = tel.getSnapshotForBar(scopedBar || anchor);
              if (snap && typeof snap === "object" && snap.connection !== "local-estimate" && snap.speed) {
                var snapModel = sanitizeLiveInvokedModelLabel(
                  snap.speed.context && snap.speed.context.model || snap.speed.model || ""
                );
                if (snapModel) return snapModel;
              }
            }
          } catch (eSnap1) {
          }
          return "";
        }
        function resolveLiveOrchBadge(btn, ctx) {
          if (!btn || !ctx || !ctx.catalog || !ctx.hostBridge) return null;
          var liveModel = readHostLiveInvokedModel(ctx.doc, ctx.root, { anchorBtn: btn });
          if (!liveModel) return null;
          var elP = ctx.catalog.parseElementModelLabel(liveModel);
          if (elP) {
            var slot = ctx.slotByZ && typeof ctx.slotByZ.get === "function" ? ctx.slotByZ.get(elP.slotZ) : null;
            return {
              shortLabel: ctx.hostBridge.formatOrchElementCompactBadge(elP.slotZ, slot),
              miniKey: elP.slotZ === 1 ? 1 : "orchestrator",
              liveModel,
              slotZ: elP.slotZ
            };
          }
          if (/\b(?:opus|sonnet|haiku|claude|flash|gpt|codex)\b/i.test(liveModel)) {
            return {
              shortLabel: ctx.hostBridge.formatOrchAuxCompactBadge(liveModel, liveModel),
              miniKey: "orchestrator",
              liveModel,
              slotZ: null
            };
          }
          return null;
        }
        function isOrchTriggerButton(btn, hostBridge) {
          if (!btn || !hostBridge) return false;
          var lbl = hostBridge.readCleanButtonLabel(btn, false);
          if (ORCH_LABEL_RE.test(lbl)) return true;
          try {
            var badge = typeof btn.querySelector === "function" ? btn.querySelector(".ag-pp-mini-keycap") : null;
            if (badge && typeof badge.getAttribute === "function" && badge.getAttribute("data-aux-id") === "orchestrator") {
              return true;
            }
          } catch (e) {
          }
          return false;
        }
        function createLiveModelObserverManager(ctx) {
          var observers = /* @__PURE__ */ new Map();
          var attachTimer = 0;
          var attachAttempts = 0;
          function clearAttachTimer() {
            if (attachTimer && ctx.clearTimer) {
              ctx.clearTimer(attachTimer);
              attachTimer = 0;
            }
          }
          function disconnect() {
            clearAttachTimer();
            attachAttempts = 0;
            observers.forEach(function(obs) {
              try {
                obs.disconnect();
              } catch (e) {
              }
            });
            observers.clear();
          }
          function ensure(buttons) {
            if (!ctx || !ctx.doc || !ctx.hostBridge) return;
            var activeNodes = /* @__PURE__ */ new Set();
            var hasOrchBtn = false;
            var missingNode = false;
            var ObsCtor = ctx.root && ctx.root.MutationObserver || (typeof MutationObserver === "function" ? MutationObserver : null);
            for (var i = 0; i < buttons.length; i += 1) {
              var btn = buttons[i];
              if (!isOrchTriggerButton(btn, ctx.hostBridge)) continue;
              hasOrchBtn = true;
              var hit = resolveLiveModelDomNode(ctx.doc, ctx.root, { anchorBtn: btn });
              if (hit && hit.node) {
                if (hit.node === ctx.doc || hit.node === ctx.doc.body || hit.node === ctx.doc.documentElement) continue;
                activeNodes.add(hit.node);
                if (ObsCtor && !observers.has(hit.node)) {
                  try {
                    var mo = new ObsCtor(function() {
                      if (ctx.isActive && ctx.isActive()) ctx.scheduleBadgeSync(30);
                    });
                    mo.observe(hit.node, { childList: true, characterData: true, subtree: true });
                    observers.set(hit.node, mo);
                  } catch (eMo) {
                  }
                }
              } else {
                missingNode = true;
              }
            }
            observers.forEach(function(obs, node) {
              if (!activeNodes.has(node) || node && node.isConnected === false) {
                try {
                  obs.disconnect();
                } catch (e) {
                }
                observers.delete(node);
              }
            });
            var rt = ctx.root;
            var hasTelemetryHost = Boolean(rt && (rt.agPulseHost || rt.__agPrismTelemetry || rt.__agCsPulseBridgeInst));
            if (!hasOrchBtn || !missingNode || !hasTelemetryHost) {
              clearAttachTimer();
              attachAttempts = 0;
              return;
            }
            if (!attachTimer && attachAttempts < 10 && ctx.setTimer) {
              attachTimer = ctx.setTimer(function() {
                attachTimer = 0;
                attachAttempts += 1;
                if (ctx.isActive && ctx.isActive()) ctx.scheduleBadgeSync(0);
              }, 600);
            }
          }
          return {
            ensure,
            disconnect
          };
        }
        return {
          resolvePulseHostForTelemetry,
          resolveLiveModelDomNode,
          sanitizeLiveInvokedModelLabel,
          readHostLiveInvokedModel,
          resolveLiveOrchBadge,
          createLiveModelObserverManager
        };
      }
    );
  }
});

// src/theme/client/runtime/periodic-upstream/periodic-2d-style.cjs
var require_periodic_2d_style = __commonJS({
  "src/theme/client/runtime/periodic-upstream/periodic-2d-style.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") module2.exports = api;
      if (root && typeof root === "object") root.__agPeriodic2dStyle = api;
      if (typeof globalThis === "object" && globalThis) globalThis.__agPeriodic2dStyle = api;
      if (typeof window === "object" && window) window.__agPeriodic2dStyle = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      var STYLE_ID = "ag-prism-periodic-picker-css";
      var ROOT_ID = "ag-prism-periodic-picker-root";
      var ROOT_MARKER_ATTR = "data-ag-prism-periodic-picker";
      var SVG_NS = "http://www.w3.org/2000/svg";
      var K = ".ag-pp2d-", R = "#" + ROOT_ID, P = R + " " + K, C = P + "cell", A = C + ".is-avail";
      var N = R + '[data-compact="narrow"] ' + K, X = R + '[data-compact="xs"] ' + K, S = R + '[data-short-viewport="1"] ' + K;
      var V = "var(--p2-", G = "linear-gradient(", B = "cubic-bezier(", PN = "pointer-events:none";
      var TR = "transparent", IM = " !important", W = "rgba(255,255,255,", WV = "var(--ag-wp-prism-";
      var M_EL = ":is(" + ["shell", "veil", "spot", "well", "effort-cursor", "effort-btn", "cell", "num", "ripple", "aux-btn", "close-btn"].map(function(c) {
        return K + c;
      }).join(",") + ")";
      function noAnim(pre) {
        return pre + " " + M_EL + "," + pre + " " + K + "veil::before," + pre + " " + K + "cell::before," + pre + " " + K + "cell::after";
      }
      function M(t, sel) {
        return R + '[data-motion="' + t + '"]' + (sel || "");
      }
      var EL_F = "fg,prism,sel,sel-bd,glow,rgb".split(",");
      function elDef(k, fg, pr, s1, s2, sb, gl, rgb) {
        var p = "--p2-el" + k, vs = [fg, pr, G + "158deg," + s1 + " 0%," + s2 + " 100%)", sb, gl, rgb];
        return EL_F.map(function(f, i) {
          return p + "-" + f + ":" + vs[i] + ";";
        }).join("");
      }
      function elMap(z) {
        return EL_F.map(function(f) {
          return "--p2-el-" + f + ":" + V + "el" + z + "-" + f + ");";
        }).join("");
      }
      function elBind(z) {
        return A + '[data-z="' + z + '"]{' + elMap(z) + "}";
      }
      function followBind(z) {
        return R + '[data-accent="follow"][data-active-z="' + z + '"]{--p2-cursor:' + V + "el" + z + "-prism);--p2-active-rgb:" + V + "el" + z + "-rgb);}";
      }
      function shortCss(p) {
        return p + "shell{min-height:198px;max-height:232px;padding:7px 9px 5px;gap:5px;}" + p + "grid{grid-template-rows:repeat(7,minmax(19px,1fr));gap:1.5px;}" + p + "well-sub{display:none;}";
      }
      var WP = 'html[data-ag-prism-wallpaper="on"][data-ag-wp-tint="1"] ' + R;
      var WP_FB = ["#38BDF8|56,189,248", "#4F8BFF|79,139,255", "#F0784C|240,120,76", "#9370F8|147,112,248"].map(function(s) {
        return s.split("|");
      });
      function wpElDef(k, i, j, lt) {
        var p = "--p2-el" + k, cm = "color-mix(in srgb,", a = WV + i + "," + WP_FB[i][0] + ")", b = WV + j + "," + WP_FB[j][0] + ")", r = WV + i + "-rgb," + WP_FB[i][1] + ")";
        var vs = [
          cm + a + (lt ? " 58%,#0F172A)" : " 38%,#F8FAFC)"),
          lt ? cm + a + " 88%,#FFFFFF)" : a,
          G + "158deg," + cm + a + (lt ? " 88%,#FFFFFF)," + cm + b + " 84%,#FFFFFF))" : " 74%,#0F172A)," + cm + b + " 62%,#0B1120))"),
          "rgba(" + r + (lt ? ",.76)" : ",.72)"),
          "rgba(" + r + (lt ? ",.22)" : ",.28)"),
          r
        ];
        return EL_F.map(function(f, idx) {
          return p + "-" + f + ":" + vs[idx] + ";";
        }).join("");
      }
      function wpFam(lt) {
        return [[1, 0, 1], [6, 1, 2], [10, 2, 3], [18, 3, 0], ["f", 0, 2]].map(function(m) {
          return wpElDef(m[0], m[1], m[2], lt);
        }).join("");
      }
      var KIT_KEYS = "float-bg,glass-bg,glass-sheen,glass-bd,glass-shadow,spot-rgb,hairline,float-shadow,fg,sub,aux-idle,dim,blind-fg,blind-num,blind-hover-bg,blind-hover-ring,blind-hover-fg,near1-bg,near1-fg,near1-num,near2-bg,near2-fg,near2-num,rail-line,cursor,focus,aux-accent,lock-dash,lock-dot,lock-fg,hover-wash,idle-bg,idle-hover,idle-bevel".split(",");
      function kitVars(vals) {
        var out = "";
        for (var i = 0; i < KIT_KEYS.length; i += 1) if (vals[i] !== void 0) out += "--p2-" + KIT_KEYS[i] + ":" + vals[i] + ";";
        return out;
      }
      var OBSIDIAN_KIT = kitVars([
        "rgba(16,18,25,0.96)",
        "rgba(17,19,27,0.78)",
        G + "180deg,rgba(214,228,255,0.085) 0%," + W + "0.015) 28%,rgba(0,0,0,0) 58%)",
        "rgba(218,228,255,0.14)",
        "inset 0 1px 0 rgba(235,243,255,0.13),0 22px 48px -16px rgba(0,0,0,0.76),0 4px 14px -4px rgba(0,0,0,0.5)",
        "186,214,255",
        "rgba(218,228,255,0.12)",
        "0 22px 48px -14px rgba(0,0,0,0.78),0 4px 14px -4px rgba(0,0,0,0.52)",
        "#F1F2F6",
        "#B4B9C9",
        "#A6AEBF",
        "#9CA4B8",
        "#667088",
        "#4A5368",
        "rgba(210,224,255,0.075)",
        "rgba(218,228,255,0.16)",
        "#DCE6F7",
        "rgba(196,218,255,0.022)",
        "#9AA9C2",
        "#7686A1",
        TR,
        "#738099",
        "#566278",
        "rgba(210,224,255,0.13)",
        "#669DF6",
        "#60A5FA",
        "#E08A5B",
        "rgba(154,166,184,0.32)",
        "#7E8A9E",
        "#6E7A8E",
        "rgba(218,232,255,0.075)",
        W + "0.042)",
        W + "0.09)",
        W + "0.085)"
      ]);
      var WARM_KIT = kitVars([
        "rgba(24,22,19,0.96)",
        "rgba(26,24,21,0.80)",
        G + "180deg,rgba(252,236,214,0.08) 0%,rgba(255,244,228,0.015) 28%,rgba(0,0,0,0) 58%)",
        "rgba(245,232,212,0.145)",
        "inset 0 1px 0 rgba(255,244,228,0.12),0 22px 48px -16px rgba(0,0,0,0.78),0 4px 14px -4px rgba(0,0,0,0.52)",
        "246,222,196",
        "rgba(245,232,212,0.13)",
        "0 22px 48px -14px rgba(0,0,0,0.80),0 4px 14px -4px rgba(0,0,0,0.54)",
        "#F2EFE9",
        "#C2BBB0",
        "#B4ACA0",
        "#A59D90",
        "#756B60",
        "#585046",
        "rgba(245,230,210,0.075)",
        "rgba(245,232,212,0.16)",
        "#EFE4D8",
        "rgba(245,228,205,0.022)",
        "#B0A394",
        "#897C6E",
        TR,
        "#82766A",
        "#665C52",
        "rgba(240,220,196,0.14)",
        "#D97757",
        "#E59A6E",
        "#E08A5B",
        "rgba(196,178,158,0.34)",
        "#9A8B7C",
        "#807467",
        "rgba(245,232,212,0.072)",
        "rgba(245,230,210,0.042)",
        "rgba(245,230,210,0.09)",
        "rgba(255,244,228,0.085)"
      ]);
      var CRYSTAL_KIT = kitVars([
        "rgba(248,251,255,0.97)",
        "rgba(250,252,255,0.80)",
        G + "180deg," + W + "0.88) 0%,rgba(244,248,255,0.32) 32%," + W + "0) 64%)",
        "rgba(15,23,42,0.125)",
        "inset 0 1px 0 " + W + "0.94),0 18px 40px -14px rgba(15,23,42,0.16),0 2px 8px -2px rgba(15,23,42,0.06)",
        "37,99,235",
        "rgba(15,23,42,0.11)",
        "0 18px 42px -12px rgba(15,23,42,0.20),0 2px 8px -2px rgba(15,23,42,0.08)",
        "#0F172A",
        "#45556C",
        "#4D5C73",
        "#53637A",
        "#7A889E",
        "#98A5B9",
        "rgba(15,23,42,0.055)",
        "rgba(15,23,42,0.13)",
        "#1E293B",
        "rgba(37,99,235,0.022)",
        "#4E5D75",
        "#708097",
        TR,
        "#707E95",
        "#919DB1",
        "rgba(15,23,42,0.12)",
        "#2563EB",
        "#2563EB",
        "#C25929",
        "rgba(71,85,105,0.34)",
        "#64748B",
        "#68768C",
        "rgba(15,23,42,0.052)",
        W + "0.72)",
        W + "0.96)",
        W + "0.85)"
      ]);
      var ALABASTER_KIT = kitVars([
        "rgba(250,248,242,0.97)",
        "rgba(252,250,244,0.82)",
        G + "180deg,rgba(255,254,250,0.88) 0%,rgba(248,244,234,0.34) 32%," + W + "0) 64%)",
        "rgba(52,40,26,0.13)",
        "inset 0 1px 0 rgba(255,254,250,0.94),0 18px 40px -14px rgba(42,32,20,0.16),0 2px 8px -2px rgba(42,32,20,0.06)",
        "180,104,52",
        "rgba(52,40,26,0.12)",
        "0 18px 42px -12px rgba(42,32,20,0.20),0 2px 8px -2px rgba(42,32,20,0.08)",
        "#1C1814",
        "#4E463D",
        "#564D43",
        "#5C5349",
        "#857B6F",
        "#A59B8E",
        "rgba(42,32,20,0.058)",
        "rgba(42,32,20,0.14)",
        "#2A241E",
        "rgba(180,104,52,0.022)",
        "#5D5246",
        "#807465",
        TR,
        "#7E7468",
        "#9B9285",
        "rgba(52,40,26,0.13)",
        "#C25934",
        "#B45309",
        "#B54D28",
        "rgba(98,88,74,0.34)",
        "#78716C",
        "#746C61",
        "rgba(42,32,20,0.054)",
        "rgba(255,253,249,0.74)",
        W + "0.96)",
        W + "0.86)"
      ]);
      var PICKER_2D_CSS = [
        R + '{position:relative;inset:auto;z-index:24;flex:0 0 auto;width:100%;box-sizing:border-box;display:flex;justify-content:center;align-items:stretch;padding:6px 10px 7px;overflow:visible;isolation:isolate;contain:layout style;font-family:"Inter","SF Pro Display",-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans SC",sans-serif;',
        OBSIDIAN_KIT,
        "--p2-active-rgb:90,148,248;--p2-spot-alpha:0.095;--p2-spot-mid:0.030;--p2-veil-alpha:0.13;--p2-sheen:" + W + "0.34);--p2-cur-glow:0.32;",
        "--p2-el-ey:0.36;--p2-el-ex:0.14;--p2-el-hey:0.58;--p2-el-hex:0.28;--p2-sel-facet:" + W + "0.44);--p2-sel-sheen:" + W + "0.18);",
        elDef(1, "#93DCFD", "#38BDF8", "#1E9CE0", "#0B6EA8", "rgba(158,229,255,0.68)", "rgba(56,189,248,0.36)", "56,189,248"),
        elDef(6, "#B8D4FE", "#5A94F8", "#3D7FF0", "#2152C4", "rgba(173,209,255,0.68)", "rgba(90,148,248,0.38)", "90,148,248"),
        elDef(10, "#FCD0BA", "#EC7E52", "#E26B3E", "#B4421A", "rgba(255,202,175,0.68)", "rgba(236,126,82,0.36)", "236,126,82"),
        elDef(18, "#D8C7FE", "#9674F6", "#8660EE", "#5F38C2", "rgba(220,204,255,0.68)", "rgba(150,116,246,0.38)", "150,116,246"),
        elDef("f", "#CBD5E1", "#669DF6", "#3B82F6", "#2563EB", "rgba(165,204,255,0.64)", "rgba(59,130,246,0.30)", "102,157,246"),
        "--p2-orch-fg:#EDD6A8;--p2-orch-line:" + G + "90deg,#9B7DF7 0%,#DFA94B 100%);--p2-sel-ink:#FFFFFF;--p2-radius:13px;--p2-cell-r:5px;",
        "--p2-open-dur:190ms;--p2-close-dur:165ms;--p2-open-ease:" + B + "0.22,1,0.36,1);--p2-close-ease:" + B + "0.4,0,0.2,1);",
        "--p2-cur-dur:150ms;--p2-cur-ease:" + B + "0.2,0,0,1);--p2-cell-dur:120ms;--p2-swap-dur:130ms;}",
        "@starting-style{" + R + '[data-open="1"] ' + K + "shell{opacity:0;transform:translate3d(0,8px,0);}}",
        R + '[data-closing="1"]{' + PN + ";}",
        P + "drawer{min-height:0;width:100%;display:flex;justify-content:center;align-items:stretch;}",
        M("off") + "{--p2-open-dur:0ms;--p2-close-dur:0ms;--p2-cur-dur:0ms;--p2-cell-dur:0ms;--p2-swap-dur:0ms;transition:none" + IM + ";}",
        noAnim(M("off")) + ',html[data-ag-cs-motion="off"] ' + R + "," + noAnim('html[data-ag-cs-motion="off"] ' + R) + "{transition:none" + IM + ";animation:none" + IM + ";}",
        M("off", " " + K + "shell") + "{transform:none" + IM + ";}",
        M("off", " :is(" + K + "spot," + K + "veil," + K + "ripple)") + "{display:none" + IM + ";}",
        M("subtle") + "{--p2-open-dur:130ms;--p2-close-dur:110ms;--p2-open-ease:ease-out;--p2-close-ease:ease-in;--p2-cur-dur:120ms;--p2-cur-ease:ease-out;--p2-cell-dur:100ms;}",
        M("subtle", " " + K + "shell") + "{transform:none;}",
        M("subtle", " :is(" + K + "spot," + K + "veil)") + "," + M("standard", " :is(" + K + "spot," + K + "veil)") + "{display:none;}",
        M("ultra") + "{--p2-open-dur:230ms;--p2-close-dur:200ms;--p2-open-ease:" + B + "0.22,1,0.36,1);--p2-close-ease:" + B + "0.4,0,0.2,1);--p2-cur-dur:180ms;--p2-cur-ease:" + B + "0.22,1.24,0.36,1);--p2-cell-dur:130ms;--p2-swap-dur:140ms;}",
        R + '[data-in-flow="0"]{position:fixed;left:0;right:0;bottom:8px;top:auto;z-index:2147483640;padding:4px 12px 8px;}',
        R + '[data-in-flow="0"] ' + K + "shell{box-shadow:" + V + "float-shadow)," + V + "glass-shadow);}",
        R + '[data-corners="sharp"]{--p2-radius:4px;--p2-cell-r:2px;}',
        R + '[data-corners="soft"]{--p2-radius:16px;--p2-cell-r:7px;}',
        R + '[data-kit="warm-dark"]{' + WARM_KIT + "}",
        R + '[data-theme="light"]{--p2-spot-alpha:0.095;--p2-spot-mid:0.036;--p2-veil-alpha:0.14;--p2-sheen:' + W + "0.56);--p2-cur-glow:0.20;--p2-el-ey:0.36;--p2-el-ex:0.16;--p2-el-hey:0.58;--p2-el-hex:0.30;" + elDef(1, "#0369A1", "#0284C7", "#0EA5E9", "#0369A1", "rgba(2,132,199,0.74)", "rgba(2,132,199,0.28)", "2,132,199") + elDef(6, "#1D4ED8", "#2563EB", "#3B82F6", "#1D4ED8", "rgba(29,78,216,0.74)", "rgba(37,99,235,0.30)", "37,99,235") + elDef(10, "#B54715", "#D95D24", "#EA6738", "#C2410C", "rgba(194,65,12,0.74)", "rgba(217,93,36,0.28)", "217,93,36") + elDef(18, "#5B21B6", "#7C3AED", "#7C3AED", "#5B21B6", "rgba(91,33,182,0.74)", "rgba(109,40,217,0.30)", "124,58,237") + elDef("f", "#1E40AF", "#2563EB", "#3B82F6", "#1D4ED8", "rgba(29,78,216,0.70)", "rgba(37,99,235,0.24)", "37,99,235") + "--p2-orch-fg:#5B21B6;--p2-orch-line:" + G + "90deg,#7C3AED 0%,#D97706 100%);}",
        R + '[data-kit="crystal-light"]{' + CRYSTAL_KIT + "}",
        R + '[data-kit="alabaster-light"]{' + ALABASTER_KIT + elDef(10, "#A84318", "#C25934", "#D96538", "#A8401B", "rgba(168,64,27,0.74)", "rgba(194,89,52,0.28)", "194,89,52") + "--p2-orch-line:" + G + "90deg,#7C3AED 0%,#B45309 100%);}",
        [1, 6, 10, 18].map(followBind).join("\n"),
        R + '[data-accent="follow"][data-active-kind="aux"]{--p2-cursor:' + V + "aux-accent);--p2-active-rgb:224,138,91;}",
        R + '[data-accent="follow"][data-theme="light"][data-active-kind="aux"]{--p2-active-rgb:194,89,41;}',
        R + '[data-accent="cobalt"]{--p2-cursor:#3B82F6;--p2-focus:#3B82F6;--p2-aux-accent:#3B82F6;--p2-active-rgb:59,130,246;}',
        R + '[data-accent="iris"]{--p2-cursor:#8B5CF6;--p2-focus:#8B5CF6;--p2-aux-accent:#8B5CF6;--p2-active-rgb:139,92,246;}',
        R + '[data-accent="amber"]{--p2-cursor:#D97706;--p2-focus:#F59E0B;--p2-aux-accent:#D97706;--p2-active-rgb:217,119,6;}',
        R + '[data-accent="mono"][data-theme="dark"]{--p2-cursor:#E2E8F0;--p2-cur-glow:0.18;--p2-focus:#CBD5E1;--p2-aux-accent:#E2E8F0;--p2-orch-fg:#F4F6FA;--p2-orch-line:' + G + "90deg,#E2E8F0 0%,#94A3B8 100%);--p2-sel-ink:#0F172A;--p2-sel-facet:" + W + "0.72);--p2-sel-sheen:" + W + "0.22);--p2-active-rgb:218,224,234;}",
        R + '[data-accent="mono"][data-theme="dark"] ' + K + "cell.is-avail{--p2-el-fg:#D8DCE4;--p2-el-prism:#CBD5E1;--p2-el-sel:" + G + "158deg,#F1F4F8 0%,#C9CFD9 100%);--p2-el-sel-bd:#F8FAFC;--p2-el-glow:rgba(226,232,240,0.22);--p2-el-rgb:214,218,226;}",
        R + '[data-accent="mono"][data-theme="light"]{--p2-cursor:#1E293B;--p2-cur-glow:0.12;--p2-focus:#334155;--p2-aux-accent:#1E293B;--p2-orch-fg:#0F172A;--p2-orch-line:' + G + "90deg,#475569 0%,#0F172A 100%);--p2-sel-ink:#F8FAFC;--p2-active-rgb:30,41,59;}",
        R + '[data-accent="mono"][data-theme="light"] ' + K + "cell.is-avail{--p2-el-fg:#1E293B;--p2-el-prism:#334155;--p2-el-sel:" + G + "158deg,#475569 0%,#1E293B 100%);--p2-el-sel-bd:#0F172A;--p2-el-glow:rgba(15,23,42,0.18);--p2-el-rgb:30,41,59;}",
        P + "shell{position:relative;isolation:isolate;width:min(100%,760px);min-height:248px;max-height:296px;margin:0;box-sizing:border-box;display:flex;flex-direction:column;gap:9px;padding:12px 12px 9px;background:" + TR + ";border:1px solid " + V + "glass-bd);border-radius:" + V + "radius);box-shadow:" + V + "glass-shadow);color:" + V + "fg);overflow:visible;opacity:0;transform:translate3d(0,8px,0);transition:opacity " + V + "open-dur) " + V + "open-ease),transform " + V + "open-dur) " + V + "open-ease);}",
        P + 'shell::before{content:"";position:absolute;inset:0;z-index:-1;border-radius:inherit;' + PN + ";transform:translateZ(0);contain:layout style paint;background-color:" + V + "glass-bg);background-image:" + V + "glass-sheen);backdrop-filter:blur(20px) saturate(145%);-webkit-backdrop-filter:blur(20px) saturate(145%);}",
        'html[data-ag-cs-perf-mode="performance"] ' + P + 'shell::before,html[data-ag-cs-perf-mode="eco"] ' + P + 'shell::before,html[data-ag-cs-motion="off"] ' + P + "shell::before," + M("off", " " + K + "shell::before") + "{backdrop-filter:none" + IM + ";-webkit-backdrop-filter:none" + IM + ";background-color:" + V + "float-bg);}",
        R + '[data-open="1"] ' + K + "shell{opacity:1;transform:translate3d(0,0,0);}",
        R + '[data-closing="1"] ' + K + "shell{opacity:0;transform:translate3d(0,6px,0);transition-duration:" + V + "close-dur);transition-timing-function:" + V + "close-ease);}",
        P + "veil{display:none;position:absolute;inset:0;border-radius:inherit;overflow:hidden;z-index:3;" + PN + ";}",
        P + 'veil::before{content:"";position:absolute;inset:0;opacity:0;transform:translateX(-100%);background:' + G + "108deg," + TR + " 18%,rgba(" + V + "active-rgb)," + V + "veil-alpha)) 48%," + W + "0.06) 54%," + TR + " 82%);}",
        M("ultra", '[data-enter="1"] ' + K + "veil") + "{display:block;}",
        M("ultra", '[data-enter="1"] ' + K + "veil::before") + "{animation:agPp2dVeil 240ms " + B + "0.18,0.85,0.32,1) both;}",
        P + "spot{display:none;position:absolute;inset:0;border-radius:inherit;z-index:1;" + PN + ";opacity:" + V + "spot-op,0);transition:opacity 180ms ease;background:radial-gradient(156px circle at " + V + "mx,50%) " + V + "my,50%),rgba(" + V + "spot-rgb)," + V + "spot-alpha)) 0%,rgba(" + V + "spot-rgb)," + V + "spot-mid)) 46%," + TR + " 74%);}",
        M("ultra", '[data-spot="1"] ' + K + "spot") + "{display:block;}",
        P + "grid{position:relative;z-index:2;display:grid;grid-template-columns:repeat(18,minmax(0,1fr));grid-template-rows:repeat(7,minmax(27px,1fr));gap:2.5px;flex:1 1 auto;min-height:0;align-items:stretch;}",
        P + "well{grid-column:3 / 13;grid-row:1 / 4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:4px 14px;min-width:0;min-height:0;text-align:center;border:none;background:" + TR + ";}",
        M("standard", " " + K + "well.is-swap-a") + "," + M("ultra", " " + K + "well.is-swap-a") + "{animation:agPp2dSwapA " + V + "swap-dur) " + B + "0.2,0,0,1) both;}",
        M("standard", " " + K + "well.is-swap-b") + "," + M("ultra", " " + K + "well.is-swap-b") + "{animation:agPp2dSwapB " + V + "swap-dur) " + B + "0.2,0,0,1) both;}",
        P + 'well-title{max-width:100%;font-size:14.5px;font-weight:640;line-height:1.25;letter-spacing:-0.015em;font-feature-settings:"chws" 1;color:' + V + "fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        P + "well-sub{max-width:100%;font-size:11px;font-weight:450;line-height:1.44;letter-spacing:0.005em;color:" + V + "sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}",
        P + "effort-row{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:4px;min-height:23px;max-width:100%;}",
        P + "effort-row[hidden]," + P + "effort-bar[hidden]," + P + "effort-note[hidden]{display:none;}",
        P + "effort-bar{position:relative;display:inline-flex;align-items:center;gap:3px;padding:0 2px 3px;border:none;border-bottom:1px solid " + V + "rail-line);background:" + TR + ";max-width:100%;}",
        P + "effort-cursor{position:absolute;left:0;bottom:-1px;height:2px;width:0;border-radius:1px;background:" + V + "cursor);box-shadow:0 0 8px rgba(" + V + "active-rgb)," + V + "cur-glow));opacity:0;" + PN + ";transform:translateX(0);transition:transform " + V + "cur-dur) " + V + "cur-ease),width " + V + "cur-dur) " + V + "cur-ease),opacity 110ms ease,background-color 140ms ease;}",
        P + 'effort-bar[data-cursor-ready="1"] ' + K + "effort-cursor{opacity:1;}",
        P + "effort-btn{position:relative;appearance:none;border:none;background:" + TR + ";color:" + V + "sub);font-family:inherit;font-size:11px;font-weight:500;line-height:1.25;padding:2px 9px 3px;border-radius:4px;cursor:pointer;white-space:nowrap;transition:color " + V + "cell-dur) ease;}",
        P + "effort-btn:hover{color:" + V + "fg);}",
        P + "effort-btn.is-active{color:" + V + "fg);font-weight:640;}",
        P + 'effort-bar:not([data-cursor-ready="1"]) ' + K + 'effort-btn.is-active::after{content:"";position:absolute;left:5px;right:5px;bottom:-3px;height:2px;border-radius:1px;background:' + V + "cursor);}",
        P + "effort-note{font-size:10.5px;font-weight:450;line-height:1.48;color:" + V + "dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}",
        C + "{position:relative;appearance:none;margin:0;padding:1px;min-width:0;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:" + V + "cell-r);background:" + TR + ";border:1px solid " + TR + ";color:" + V + "blind-fg);font-family:inherit;cursor:default;user-select:none;-webkit-user-select:none;transition:background-color " + V + "cell-dur) ease,border-color " + V + "cell-dur) ease,color " + V + "cell-dur) ease,transform " + V + "cell-dur) ease,box-shadow " + V + "cell-dur) ease;}",
        C + ".is-blind:hover{background:" + V + "blind-hover-bg);box-shadow:inset 0 0 0 1px " + V + "blind-hover-ring);color:" + V + "blind-hover-fg);}",
        C + ".is-blind:hover " + K + "num{color:" + V + "sub);}",
        M("ultra", " " + K + 'cell.is-blind[data-near="1"]') + "{background:" + V + "near1-bg);color:" + V + "near1-fg);}",
        M("ultra", " " + K + 'cell.is-blind[data-near="1"] ' + K + "num") + "{color:" + V + "near1-num);}",
        M("ultra", " " + K + 'cell.is-blind[data-near="2"]') + "{background:" + V + "near2-bg);color:" + V + "near2-fg);}",
        M("ultra", " " + K + 'cell.is-blind[data-near="2"] ' + K + "num") + "{color:" + V + "near2-num);}",
        P + 'num{position:absolute;top:2px;left:3px;font-family:var(--ag-cs-mono-stack,"JetBrains Mono","SF Mono",Consolas,ui-monospace,monospace);font-size:7.5px;font-weight:550;line-height:1;color:' + V + "blind-num);font-variant-numeric:tabular-nums;" + PN + ";letter-spacing:-0.02em;transition:color " + V + "cell-dur) ease,opacity " + V + "cell-dur) ease;}",
        P + "sym{font-size:10.5px;font-weight:560;line-height:1;margin-top:4px;" + PN + ";letter-spacing:-0.01em;}",
        A + "{" + elMap("f") + "cursor:pointer;overflow:hidden;background:" + V + "idle-bg);border-style:solid;border-width:1px;border-top-color:rgba(" + V + "el-rgb)," + V + "el-ey));border-bottom-color:rgba(" + V + "el-rgb)," + V + "el-ey));border-left-color:rgba(" + V + "el-rgb)," + V + "el-ex));border-right-color:rgba(" + V + "el-rgb)," + V + "el-ex));box-shadow:inset 0 1px 0 " + V + "idle-bevel);color:" + V + "el-fg);}",
        [1, 6, 10, 18].map(elBind).join("\n"),
        M("ultra", '[data-enter="1"] ' + K + "cell.is-avail") + "{animation:agPp2dCrystalIn 175ms " + B + "0.22,1,0.36,1) " + V + "stagger,0ms) both;}",
        A + '::before{content:"";position:absolute;left:20%;right:20%;bottom:1.5px;height:1.5px;border-radius:1px;background:' + V + "el-prism);opacity:0.85;" + PN + ";transition:opacity " + V + "cell-dur) ease,left " + V + "cell-dur) ease,right " + V + "cell-dur) ease;}",
        A + '::after{content:"";position:absolute;inset:-4px -60%;' + PN + ";opacity:0;transform:translateX(-110%) skewX(-24deg);background:" + G + "90deg," + TR + "," + V + "sheen) 50%," + TR + ");}",
        M("ultra", " " + K + "cell.is-avail.is-sheen::after") + "{animation:agPp2dSheen 280ms " + B + "0.2,0.8,0.3,1) both;}",
        M("standard", " :is(" + K + "cell.is-avail," + K + "aux-btn).is-press") + "," + M("ultra", " :is(" + K + "cell.is-avail," + K + "aux-btn).is-press") + "{animation:agPp2dPress 220ms " + B + "0.22,0.9,0.34,1) both;}",
        P + "ripple{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:999px;" + PN + ";background:radial-gradient(circle," + W + "0.38) 0%,rgba(" + V + "el-rgb," + V + "active-rgb)),0.44) 44%," + TR + " 72%);animation:agPp2dRipple 320ms " + B + "0.16,0.82,0.28,1) forwards;}",
        A + " " + K + "num{color:currentColor;opacity:0.78;font-size:8.5px;}",
        A + " " + K + "sym{font-size:12px;font-weight:680;margin-top:4px;}",
        A + ":hover{background:" + V + "idle-hover);border-top-color:rgba(" + V + "el-rgb)," + V + "el-hey));border-bottom-color:rgba(" + V + "el-rgb)," + V + "el-hey));border-left-color:rgba(" + V + "el-rgb)," + V + "el-hex));border-right-color:rgba(" + V + "el-rgb)," + V + "el-hex));transform:translateY(-0.5px);}",
        M("subtle", " " + K + "cell.is-avail:hover") + "," + M("off", " " + K + "cell.is-avail:hover") + "{transform:none;}",
        A + ":hover::before{opacity:1;left:12%;right:12%;}",
        A + ".is-selected{background:" + G + "180deg," + V + "sel-sheen) 0%," + W + "0.03) 34%," + TR + " 36%)," + V + "el-sel);border-color:" + V + "el-sel-bd);color:" + V + "sel-ink);box-shadow:inset 0 1px 0 " + V + "sel-facet),inset 0 2px 5px " + W + "0.14),inset 0 -1px 0 rgba(0,0,0,0.18),0 4px 14px -3px " + V + "el-glow);}",
        A + ".is-selected::before{left:22%;right:22%;bottom:1.5px;opacity:0.90;background:" + W + "0.72);}",
        R + '[data-accent="mono"][data-theme="dark"] ' + K + "cell.is-avail.is-selected::before{background:rgba(15,23,42,0.42);}",
        A + ".is-selected " + K + "num{opacity:0.92;}",
        C + ".is-orch-locked{background:" + TR + ";border:1px dashed " + V + "lock-dash);color:" + V + "lock-fg);opacity:0.60;cursor:not-allowed;box-shadow:none;}",
        C + '.is-orch-locked::after{content:"";position:absolute;top:2.5px;right:2.5px;width:3.5px;height:3.5px;border-radius:999px;background:' + V + "lock-dot);" + PN + ";}",
        P + "aux-rail{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:7px;flex:0 0 auto;min-height:25px;}",
        P + 'aux-rail::before{content:"";position:absolute;top:0;left:4px;right:4px;height:1px;background:' + G + "90deg," + TR + "," + V + "hairline) 14%," + V + "hairline) 86%," + TR + ");" + PN + ";}",
        P + "aux-list{display:flex;align-items:center;gap:4px;min-width:0;flex:1 1 auto;overflow-x:auto;scrollbar-width:none;}",
        P + "aux-list::-webkit-scrollbar{display:none;}",
        P + "aux-btn{position:relative;overflow:hidden;appearance:none;flex:0 0 auto;height:23px;padding:0 7px;border-radius:5px;display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;background:" + TR + ";border:none;color:" + V + "aux-idle);font-family:inherit;font-size:10.5px;font-weight:500;line-height:1.25;cursor:pointer;white-space:nowrap;transition:color " + V + "cell-dur) ease,background-color " + V + "cell-dur) ease;}",
        P + "aux-btn:hover:not(.is-orch-locked){color:" + V + "fg);background:" + V + "hover-wash);}",
        P + "aux-btn.is-selected{color:" + V + "fg);font-weight:620;background:" + V + "hover-wash);}",
        P + 'aux-btn.is-selected::before{content:"";position:absolute;left:7px;right:7px;bottom:0;height:1.5px;border-radius:1px;background:' + V + "aux-accent);" + PN + ";}",
        P + "aux-btn.is-orch-latched{color:" + V + "orch-fg);font-weight:620;background:" + V + "hover-wash);}",
        P + 'aux-btn.is-orch-latched::before{content:"";position:absolute;left:7px;right:7px;bottom:0;height:1.5px;border-radius:1px;background:' + V + "orch-line);" + PN + ";}",
        P + "aux-btn.is-orch-locked{background:" + TR + ";border:none;border-radius:0;color:" + V + "lock-fg);opacity:0.56;padding-right:12px;cursor:not-allowed;}",
        P + 'aux-btn.is-orch-locked::before{content:"";position:absolute;left:6px;right:10px;bottom:1px;height:0;border-bottom:1px dashed ' + V + "lock-dash);" + PN + ";}",
        P + 'aux-btn.is-orch-locked::after{content:"";position:absolute;top:5px;right:4px;width:3px;height:3px;border-radius:999px;background:' + V + "lock-dot);" + PN + ";}",
        P + "aux-meta{display:flex;align-items:center;flex:0 0 auto;}",
        P + "close-btn{appearance:none;width:22px;height:22px;padding:0;border-radius:5px;border:1px solid " + TR + ";background:" + TR + ";color:" + V + "sub);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background-color 110ms ease,color 110ms ease;}",
        P + "close-btn:hover{background:" + V + "hover-wash);color:" + V + "fg);}",
        R + " :is(" + ["cell", "effort-btn", "aux-btn", "close-btn"].map(function(c) {
          return K + c;
        }).join(",") + "):focus-visible{outline:2px solid " + V + "focus);outline-offset:1px;z-index:2;}",
        N + "shell," + X + "shell{padding:9px 9px 7px;gap:6px;}",
        N + "grid," + X + "grid{gap:1.5px;}",
        N + "num," + X + "num{display:none;}",
        N + "sym{margin-top:0;font-size:9.5px;}",
        N + "cell.is-avail " + K + "sym{margin-top:0;font-size:10.5px;}",
        N + "well{padding:2px 8px 3px;}",
        R + '[data-compact="xs"]{padding:4px 6px 5px;}',
        X + "shell{min-height:218px;padding:8px 7px 6px;gap:5px;}",
        X + "grid{gap:1.5px;grid-template-rows:repeat(7,minmax(22px,1fr));}",
        X + "cell{padding:0;}",
        X + "sym{margin-top:0;font-size:8.8px;letter-spacing:-0.02em;}",
        X + "cell.is-avail " + K + "sym{margin-top:0;font-size:9.5px;}",
        X + "well{padding:1px 4px 2px;gap:2px;}",
        X + "well-title{font-size:12.5px;}",
        X + "well-sub{font-size:10px;}",
        X + "effort-row{margin-top:2px;min-height:20px;}",
        X + "effort-bar{gap:2px;}",
        X + "effort-btn{font-size:10px;padding:2px 6px 2px;}",
        X + "aux-list{gap:2px;}",
        X + "aux-btn{font-size:10px;height:21px;padding:0 5px;}",
        shortCss(S),
        "@keyframes agPp2dVeil{0%{opacity:0;transform:translateX(-85%);}35%{opacity:1;}100%{opacity:0;transform:translateX(105%);}}",
        "@keyframes agPp2dCrystalIn{0%{opacity:0.42;transform:translateY(3px) scale(0.96);}100%{opacity:1;transform:translateY(0) scale(1);}}",
        "@keyframes agPp2dPress{0%{transform:scale(1);}38%{transform:scale(0.93);}100%{transform:scale(1);}}",
        "@keyframes agPp2dRipple{0%{opacity:0.85;transform:scale(0.5);}100%{opacity:0;transform:scale(4.6);}}",
        "@keyframes agPp2dSheen{0%{opacity:0;transform:translateX(-110%) skewX(-24deg);}35%{opacity:0.95;}100%{opacity:0;transform:translateX(135%) skewX(-24deg);}}",
        ["A", "B"].map(function(k) {
          return "@keyframes agPp2dSwap" + k + "{0%{opacity:0.68;transform:translateY(2.5px);}100%{opacity:1;transform:translateY(0);}}";
        }).join("\n"),
        "@media (max-height:360px){" + shortCss(P) + "}",
        ".ag-pp-hold-ring{position:fixed;" + PN + ";z-index:2147483645;box-sizing:border-box;}",
        ".ag-pp-hold-ring svg{display:block;width:100%;height:100%;overflow:visible;}",
        ".ag-pp-mini-keycap{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:0.5px;height:16px;padding:0 5px;margin:0 3px 0 0;border-radius:4px;box-sizing:border-box;flex:0 0 auto;background:var(--mk-bg," + W + '0.045));color:var(--mk-fg,var(--secondary-foreground,#C8D0DF));border:1px solid var(--mk-border,rgba(218,228,255,0.19));box-shadow:none;font-family:var(--ag-cs-mono-stack,"JetBrains Mono","SF Mono",Consolas,ui-monospace,monospace);font-size:9.5px;font-weight:600;line-height:1;vertical-align:middle;' + PN + ";user-select:none;-webkit-user-select:none;font-variant-numeric:tabular-nums;letter-spacing:0.015em;}",
        ".ag-pp-mk-z{position:relative;font-size:8.5px;font-weight:600;line-height:1;opacity:0.78;letter-spacing:0.01em;}",
        ".ag-pp-mk-z:empty{display:none;}",
        ".ag-pp-mk-sym{position:relative;font-size:10px;font-weight:660;line-height:1;letter-spacing:0.015em;}",
        'html[data-ag-pp-holding="1"] [role="tooltip"],html[data-ag-pp-open="1"] [role="tooltip"]{opacity:0' + IM + ";visibility:hidden" + IM + ";" + PN + IM + ";}",
        '@media (prefers-reduced-motion:reduce){:root:not([data-ag-cs-ignore-rm="1"]) ' + R + "," + noAnim(':root:not([data-ag-cs-ignore-rm="1"]) ' + R) + "{transition:none" + IM + ";animation:none" + IM + ";}}",
        WP + "{--p2-spot-rgb:" + WV + "0-rgb,186,214,255);--p2-cursor:" + WV + "0,#669DF6);--p2-focus:" + WV + "1,#60A5FA);--p2-active-rgb:" + WV + "0-rgb,79,139,255);--p2-orch-line:" + G + "90deg," + WV + "0,#A78BFA)," + WV + "1,#60A5FA) 52%," + WV + "2,#EAB308));--p2-wp-bar:" + G + "90deg," + WV + "0,#669DF6)," + WV + "1,#9B72CB)," + WV + "2,#EA4335)," + WV + "3,#FBBC04));" + wpFam(false) + "}",
        WP + '[data-theme="light"]{--p2-spot-rgb:' + WV + "0-rgb,37,99,235);--p2-cursor:" + WV + "0,#2563EB);--p2-focus:" + WV + "1,#2563EB);--p2-active-rgb:" + WV + "0-rgb,37,99,235);" + wpFam(true) + "}",
        WP + " " + K + "spot{background:radial-gradient(156px circle at " + V + "mx,50%) " + V + "my,50%),rgba(" + V + "spot-rgb)," + V + "spot-alpha)),rgba(" + WV + "1-rgb," + V + "spot-rgb))," + V + "spot-mid)) 46%," + TR + " 74%);}",
        WP + " " + K + "cell.is-avail:not(.is-selected){background:" + G + "162deg,rgba(" + V + "el-rgb),.11),rgba(" + V + "el-rgb),.03))," + V + "idle-bg);}",
        WP + '[data-theme="light"] ' + K + "cell.is-avail:not(.is-selected){background:" + G + "162deg,rgba(" + V + "el-rgb),.09),rgba(" + V + "el-rgb),.025))," + V + "idle-bg);}",
        WP + " " + K + "cell.is-avail:not(.is-selected):hover{box-shadow:inset 0 1px 0 #FFFFFF38,0 0 10px -2px " + V + "el-glow);}",
        WP + " " + K + "cell.is-avail:not(.is-selected):hover::before{background:" + V + "wp-bar);}"
      ].join("\n");
      function buildPicker2dCss() {
        return PICKER_2D_CSS;
      }
      function safeRemove(n) {
        if (!n) return;
        if (typeof n.remove === "function") n.remove();
        else if (n.parentNode && typeof n.parentNode.removeChild === "function") n.parentNode.removeChild(n);
        else if (n.parentElement && typeof n.parentElement.removeChild === "function") n.parentElement.removeChild(n);
      }
      function setStyleVar(el, prop, val) {
        if (!el || !el.style) return;
        if (val === null || val === void 0 || val === "") {
          if (typeof el.style.removeProperty === "function") el.style.removeProperty(prop);
          else delete el.style[prop];
          return;
        }
        if (typeof el.style.setProperty === "function") el.style.setProperty(prop, String(val));
        else el.style[prop] = String(val);
      }
      function mkEl(doc, tag, cls, txt) {
        var el = doc.createElement(tag);
        if (cls) el.className = cls;
        if (txt !== void 0 && txt !== null) el.textContent = String(txt);
        return el;
      }
      function mkSvg(doc, tag, attrs) {
        var el = typeof doc.createElementNS === "function" ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag);
        if (attrs) {
          var ks = Object.keys(attrs);
          for (var i = 0; i < ks.length; i += 1) el.setAttribute(ks[i], String(attrs[ks[i]]));
        }
        return el;
      }
      function markPeriodicOwnedRoot(el) {
        if (!el || typeof el !== "object") return el;
        if (typeof el.setAttribute === "function") {
          el.setAttribute("data-ag-no-i18n", "");
          el.setAttribute("data-ag-owned", "1");
          el.setAttribute("translate", "no");
          el.setAttribute("data-no-translate", "1");
          el.setAttribute("data-ag-localization-skip", "true");
          el.setAttribute("data-agy-no-translate", "true");
          el.setAttribute("data-antigravity-zh-skip", "1");
        }
        if (el.classList && typeof el.classList.add === "function") {
          if (!el.classList.contains("notranslate")) el.classList.add("notranslate");
        } else if (!/(?:^|\s)notranslate(?:\s|$)/.test(String(el.className || ""))) el.className = el.className ? el.className + " notranslate" : "notranslate";
        return el;
      }
      function ensureStyles(doc) {
        if (!doc) return null;
        var ex = typeof doc.getElementById === "function" ? doc.getElementById(STYLE_ID) : null;
        if (ex) {
          if (ex.getAttribute && ex.getAttribute("data-p2d") !== "6") {
            ex.textContent = PICKER_2D_CSS;
            ex.setAttribute("data-p2d", "6");
          }
          return ex;
        }
        var st = doc.createElement("style");
        st.id = STYLE_ID;
        st.setAttribute("id", STYLE_ID);
        st.setAttribute("data-p2d", "6");
        st.textContent = PICKER_2D_CSS;
        var t = doc.head || doc.documentElement;
        if (t && typeof t.appendChild === "function") t.appendChild(st);
        return st;
      }
      function cleanupUiResiduals(doc) {
        if (!doc) return;
        try {
          var de = doc.documentElement;
          if (de && typeof de.removeAttribute === "function") {
            de.removeAttribute(ROOT_MARKER_ATTR);
            de.removeAttribute("data-ag-pp-open");
            de.removeAttribute("data-ag-pp-holding");
          }
        } catch (e) {
        }
        try {
          if (typeof doc.getElementById === "function") {
            safeRemove(doc.getElementById(STYLE_ID));
            safeRemove(doc.getElementById(ROOT_ID));
          }
          if (typeof doc.querySelectorAll === "function") {
            var list = doc.querySelectorAll("#" + STYLE_ID + ", #" + ROOT_ID + ", .ag-pp-hold-ring, .ag-pp-mini-keycap");
            for (var i = 0; i < list.length; i += 1) safeRemove(list[i]);
          }
        } catch (e2) {
        }
      }
      var cachedComputedThemeByDoc = typeof WeakMap === "function" ? /* @__PURE__ */ new WeakMap() : null;
      function invalidateComputedThemeCache(doc) {
        if (cachedComputedThemeByDoc && doc && typeof doc === "object") cachedComputedThemeByDoc.delete(doc);
      }
      function detectLightDarkMode(doc, rt) {
        try {
          var de = doc && doc.documentElement;
          if (de && typeof de.getAttribute === "function") {
            var ex = de.getAttribute("data-ag-cs-theme") || de.getAttribute("data-theme") || "";
            if (ex === "light" || ex === "dark") return ex;
          }
          if (de && de.classList && typeof de.classList.contains === "function") {
            if (de.classList.contains("light") && !de.classList.contains("dark")) return "light";
            if (de.classList.contains("dark")) return "dark";
          }
          if (cachedComputedThemeByDoc && doc && typeof doc === "object") {
            var hit = cachedComputedThemeByDoc.get(doc);
            if (hit === "light" || hit === "dark") return hit;
          }
          if (rt && typeof rt.getComputedStyle === "function" && (doc.body || de)) {
            var bg = rt.getComputedStyle(doc.body || de).backgroundColor || "";
            var m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/i.exec(bg);
            if (m && (m[4] === void 0 || parseFloat(m[4]) > 0.1)) {
              var res = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]) > 145 ? "light" : "dark";
              if (cachedComputedThemeByDoc) cachedComputedThemeByDoc.set(doc, res);
              return res;
            }
          }
          var fb = rt && typeof rt.matchMedia === "function" && rt.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
          if (cachedComputedThemeByDoc && doc && typeof doc === "object") cachedComputedThemeByDoc.set(doc, fb);
          return fb;
        } catch (e) {
          return "dark";
        }
      }
      function resolvePrismThemeProfile(doc, rt) {
        var de = doc && doc.documentElement;
        var ga = function(a) {
          try {
            return de && typeof de.getAttribute === "function" ? de.getAttribute(a) || "" : "";
          } catch (e) {
            return "";
          }
        };
        var rawP = ga("data-ag-cs-palette").toLowerCase();
        var palette = rawP === "warm" || rawP === "claude" || rawP === "host" || rawP === "obsidian" ? rawP : "obsidian";
        var theme = detectLightDarkMode(doc, rt), isLight = theme === "light";
        var lightPreset = ga("data-ag-cs-light-preset").toLowerCase() === "alabaster" ? "alabaster" : "crystal";
        var rawA = ga("data-ag-cs-accent").toLowerCase();
        var accent = rawA === "cobalt" || rawA === "iris" || rawA === "amber" || rawA === "mono" || rawA === "follow" ? rawA : "follow";
        var rawC = ga("data-ag-cs-corners").toLowerCase();
        var corners = rawC === "sharp" || rawC === "soft" ? rawC : "balanced";
        var isWarm = palette === "warm" || palette === "claude";
        var kitId = isLight ? isWarm || lightPreset === "alabaster" ? "alabaster-light" : "crystal-light" : isWarm ? "warm-dark" : "obsidian-dark";
        var primaryHex = accent === "cobalt" ? isLight ? "#2563EB" : "#669DF6" : accent === "iris" ? isLight ? "#7C3AED" : "#A58AF8" : accent === "amber" ? isLight ? "#D97706" : "#F2B84B" : accent === "mono" ? isLight ? "#334155" : "#D4D7E0" : kitId === "warm-dark" ? "#D97757" : kitId === "alabaster-light" ? "#B45309" : kitId === "crystal-light" ? "#2563EB" : "#669DF6";
        return { id: kitId, theme, isLight, palette, lightPreset, accent, isMono: accent === "mono", corners, primaryHex };
      }
      function resolveEffectiveMotion(doc, rt) {
        try {
          var de = doc && doc.documentElement;
          var ga = function(a) {
            return de && typeof de.getAttribute === "function" ? String(de.getAttribute(a) || "").trim().toLowerCase() : "";
          };
          var rawM = ga("data-ag-cs-motion"), perf = ga("data-ag-cs-perf-mode"), ignoreRm = ga("data-ag-cs-ignore-rm") === "1";
          var sysRm = Boolean(rt && typeof rt.matchMedia === "function" && rt.matchMedia("(prefers-reduced-motion: reduce)").matches);
          if (rawM === "off" || sysRm && !ignoreRm) return "off";
          var tier = rawM === "subtle" || rawM === "standard" || rawM === "ultra" ? rawM : "standard";
          if ((perf === "performance" || perf === "eco") && (tier === "standard" || tier === "ultra")) return "subtle";
          return tier;
        } catch (e) {
          return "standard";
        }
      }
      function isReducedMotion(doc, rt) {
        return resolveEffectiveMotion(doc, rt) === "off";
      }
      return {
        STYLE_ID,
        ROOT_ID,
        ROOT_MARKER_ATTR,
        PICKER_2D_CSS,
        buildPicker2dCss,
        safeRemove,
        setStyleVar,
        mkEl,
        mkSvg,
        markPeriodicOwnedRoot,
        ensureStyles,
        cleanupUiResiduals,
        invalidateComputedThemeCache,
        detectLightDarkMode,
        resolvePrismThemeProfile,
        resolveEffectiveMotion,
        isReducedMotion
      };
    });
  }
});

// src/theme/client/runtime/periodic-upstream/periodic-2d-view.cjs
var require_periodic_2d_view = __commonJS({
  "src/theme/client/runtime/periodic-upstream/periodic-2d-view.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") module2.exports = api;
      if (root && typeof root === "object") root.__agPeriodic2dView = api;
      if (typeof globalThis === "object" && globalThis) globalThis.__agPeriodic2dView = api;
      if (typeof window === "object" && window) window.__agPeriodic2dView = api;
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      var EFF_K = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
      function mkEff(s) {
        return mkObj(EFF_K, s.split("|"));
      }
      var ZH_TW_EL_MAP = {};
      "\u6C22\u6C2B,\u9502\u92F0,\u94CD\u9239,\u94A0\u9209,\u9541\u9382,\u94DD\u92C1,\u7845\u77FD,\u94BE\u9240,\u9499\u9223,\u94AA\u9227,\u949B\u9226,\u9492\u91E9,\u94EC\u927B,\u9530\u9333,\u94C1\u9435,\u94B4\u9237,\u954D\u93B3,\u94DC\u9285,\u950C\u92C5,\u9553\u93B5,\u9517\u937A,\u94F7\u92A3,\u9536\u9376,\u9487\u91D4,\u9506\u92EF,\u94CC\u922E,\u94BC\u926C,\u951D\u939D,\u948C\u91D5,\u94D1\u92A0,\u94AF\u9200,\u94F6\u9280,\u9549\u9398,\u94DF\u92A6,\u9521\u932B,\u9511\u92BB,\u78B2\u78B2,\u94EF\u92AB,\u94A1\u92C7,\u9567\u946D,\u94EA\u927F,\u94BD\u926D,\u94A8\u93A2,\u94FC\u9338,\u9507\u92E8,\u94F1\u92A5,\u94C2\u9251,\u94CA\u9248,\u94C5\u925B,\u94CB\u924D,\u948B\u91D9,\u7839\u7808,\u94AB\u9345,\u956D\u9433,\u9515\u9312,\u{2CB3B}\u946A,\u{2CB4A}\u{289C0},\u{2CB73}\u{28B4E},\u{2CB5B}\u{28A0F},\u{2CB76}\u{28B46},\u9FCF\u4951,\u{2B7FC}\u943D,\u{2CB2D}\u9300,\u{2B4E7}\u9207,\u9546\u93CC,\u{2B7F7}\u925D,\u94C8\u9230,\u9568\u9420,\u9495\u91F9,\u94B7\u9255,\u9490\u91E4,\u94D5\u92AA,\u9486\u91D3,\u94FD\u92F1,\u955D\u93D1,\u94AC\u9225,\u94D2\u927A,\u94E5\u92A9,\u9571\u943F,\u9565\u9465,\u948D\u91F7,\u9564\u93F7,\u94C0\u923E,\u954E\u933C,\u949A\u923D,\u9545\u92C2,\u9514\u92E6,\u952B\u9273,\u950E\u9272,\u953F\u9440,\u9544\u9428,\u9494\u9346,\u9518\u9369,\u94F9\u9412".split(",").forEach(function(p) {
        var cs = Array.from(p);
        if (cs.length >= 2) ZH_TW_EL_MAP[cs[0]] = cs[1];
      });
      function toZhTwElement(zhName) {
        return ZH_TW_EL_MAP[zhName] || zhName;
      }
      var GRP_K = ["nonmetal", "noble", "alkali", "alkaline", "metalloid", "halogen", "post-transition", "transition", "lanthanoid", "actinoid"];
      var AUX_K = ["claude-opus", "claude-sonnet", "claude-haiku", "flash", "gpt-oss", "codex"];
      function mkObj(ks, vs) {
        var o = {};
        for (var i = 0; i < ks.length; i += 1) o[ks[i]] = vs[i];
        return o;
      }
      function mkPack(a, eff, g, el, ax) {
        return {
          pickerAria: a[0],
          emptyTitle: a[1],
          closeAria: a[2],
          ctx512k: a[3],
          thinkAria: a[4],
          orchShort: "#0 ORCH",
          orchActive: a[5],
          orchTitle: a[6],
          orchLockedNote: a[7],
          orch1hNote: a[8],
          noTiersNote: a[9],
          grpPre: a[10],
          grpSuf: a[11],
          noModels: a[12],
          effLabels: eff,
          groups: mkObj(GRP_K, g),
          elSub: { 1: el[0], 6: el[1], 10: el[2], 18: el[3] },
          auxSub: mkObj(AUX_K, ax)
        };
      }
      var I18N_PACKS = {
        "zh-CN": mkPack(
          ["\u6807\u51C6\u5143\u7D20\u5468\u671F\u8868\u6A21\u578B\u9009\u62E9\u5668", "\u5143\u7D20\u5468\u671F\u8868", "\u5173\u95ED\u6A21\u578B\u9009\u62E9\u5668 (Esc)", "512K \u4E0A\u4E0B\u6587", "\u601D\u8003\u6DF1\u5EA6", "#0 ORCH \xB7 \u6FC0\u6D3B", "\u53CC\u6838\u7F16\u6392\u6A21\u5F0F\uFF08\u4E3B\u89C4\u5212\u6838 + 1H \u6267\u884C\u6838\uFF09", "\u5F53\u524D\u5DF2\u5F00\u542F #0 \u7F16\u6392\u5668\uFF0C\u4EC5\u89C4\u5212\u6838\u53EF\u7528\uFF08\u70B9 #0 \u5173\u95ED\uFF09", "\u5F53\u524D\u5DF2\u5F00\u542F #0 \u7F16\u6392\u5668\uFF0C1H \u4EFB\u540E\u53F0\u6267\u884C\u6838\uFF08\u70B9 #0 \u5173\u95ED\uFF09", "\u81EA\u9002\u5E94\u63A8\u7406 \xB7 \u65E0\u591A\u6863\u601D\u8003\u5207\u6362", "\u7B2C ", " \u65CF", "\u5F53\u524D\u5BBF\u4E3B\u672A\u8FD4\u56DE\u53EF\u7528\u6A21\u578B"],
          mkEff("\u5173\u95ED|\u6781\u4F4E|\u4F4E|\u4E2D|\u9AD8|\u8D85\u9AD8|\u6781\u9AD8"),
          ["\u6D3B\u6CFC\u975E\u91D1\u5C5E", "\u7A00\u6709\u6C14\u4F53", "\u78B1\u91D1\u5C5E", "\u78B1\u571F\u91D1\u5C5E", "\u7C7B\u91D1\u5C5E", "\u5364\u7D20", "\u540E\u8FC7\u6E21\u91D1\u5C5E", "\u8FC7\u6E21\u91D1\u5C5E", "\u9567\u7CFB\u5143\u7D20", "\u9515\u7CFB\u5143\u7D20"],
          ["\u8F7B\u91CF\u9AD8\u901F\u63A8\u7406 \xB7 \u9AD8\u541E\u5410\u65E5\u5E38\u4EFB\u52A1", "\u6DF1\u5EA6\u63A8\u7406\u4E0E\u590D\u6742\u5DE5\u7A0B\u4E3B\u529B", "\u4F4E\u5EF6\u8FDF\u591A\u6A21\u6001\u4E0E\u4EA4\u4E92\u6784\u5EFA", "\u5747\u8861\u63A8\u7406\u4E0E\u89C6\u89C9\u6821\u9A8C"],
          ["\u6DF1\u5EA6\u4EE3\u7801\u5BA1\u8BA1\u3001\u67B6\u6784\u8BBE\u8BA1\u4E0E\u5199\u4F5C", "\u65E5\u5E38\u7F16\u7801\u4E0E\u5FEB\u901F\u8FED\u4EE3", "\u8F7B\u91CF\u4F4E\u5EF6\u8FDF\u65E5\u5E38\u54CD\u5E94", "\u6781\u901F\u8F7B\u91CF\u54CD\u5E94", "\u901A\u7528\u63A8\u7406\u4E0E\u5F00\u653E\u4EFB\u52A1", "\u4E13\u6CE8\u4EE3\u7801\u751F\u6210\u4E0E\u91CD\u6784"]
        ),
        "zh-TW": mkPack(
          ["\u6A19\u6E96\u5143\u7D20\u9031\u671F\u8868\u6A21\u578B\u9078\u64C7\u5668", "\u5143\u7D20\u9031\u671F\u8868", "\u95DC\u9589\u6A21\u578B\u9078\u64C7\u5668 (Esc)", "512K \u4E0A\u4E0B\u6587", "\u601D\u8003\u6DF1\u5EA6", "#0 ORCH \xB7 \u555F\u7528", "\u96D9\u6838\u7DE8\u6392\u6A21\u5F0F\uFF08\u4E3B\u898F\u5283\u6838 + 1H \u57F7\u884C\u6838\uFF09", "\u76EE\u524D\u5DF2\u958B\u555F #0 \u7DE8\u6392\u5668\uFF0C\u50C5\u898F\u5283\u6838\u53EF\u7528\uFF08\u9EDE #0 \u95DC\u9589\uFF09", "\u76EE\u524D\u5DF2\u958B\u555F #0 \u7DE8\u6392\u5668\uFF0C1H \u4EFB\u80CC\u666F\u57F7\u884C\u6838\uFF08\u9EDE #0 \u95DC\u9589\uFF09", "\u81EA\u9069\u61C9\u63A8\u7406 \xB7 \u7121\u591A\u6A94\u601D\u8003\u5207\u63DB", "\u7B2C ", " \u65CF", "\u76EE\u524D\u5BBF\u4E3B\u672A\u56DE\u50B3\u53EF\u7528\u6A21\u578B"],
          mkEff("\u95DC\u9589|\u6975\u4F4E|\u4F4E|\u4E2D|\u9AD8|\u8D85\u9AD8|\u6975\u9AD8"),
          ["\u6D3B\u6F51\u975E\u91D1\u5C6C", "\u7A00\u6709\u6C23\u9AD4", "\u9E7C\u91D1\u5C6C", "\u9E7C\u571F\u91D1\u5C6C", "\u985E\u91D1\u5C6C", "\u9E75\u7D20", "\u5F8C\u904E\u6E21\u91D1\u5C6C", "\u904E\u6E21\u91D1\u5C6C", "\u946D\u7CFB\u5143\u7D20", "\u9312\u7CFB\u5143\u7D20"],
          ["\u8F15\u91CF\u9AD8\u901F\u63A8\u7406 \xB7 \u9AD8\u541E\u5410\u65E5\u5E38\u4EFB\u52D9", "\u6DF1\u5EA6\u63A8\u7406\u8207\u8907\u96DC\u5DE5\u7A0B\u4E3B\u529B", "\u4F4E\u5EF6\u9072\u591A\u6A21\u614B\u8207\u4E92\u52D5\u5EFA\u7F6E", "\u5747\u8861\u63A8\u7406\u8207\u8996\u89BA\u6821\u9A57"],
          ["\u6DF1\u5EA6\u7A0B\u5F0F\u78BC\u5BE9\u8A08\u3001\u67B6\u69CB\u8A2D\u8A08\u8207\u5BEB\u4F5C", "\u65E5\u5E38\u7DE8\u78BC\u8207\u5FEB\u901F\u8FED\u4EE3", "\u8F15\u91CF\u4F4E\u5EF6\u9072\u65E5\u5E38\u56DE\u61C9", "\u6975\u901F\u8F15\u91CF\u56DE\u61C9", "\u901A\u7528\u63A8\u7406\u8207\u958B\u653E\u4EFB\u52D9", "\u5C08\u6CE8\u7A0B\u5F0F\u78BC\u751F\u6210\u8207\u91CD\u69CB"]
        ),
        en: mkPack(
          ["Periodic Table Model Picker", "Periodic Table", "Close model picker (Esc)", "512K context", "Thinking Level", "#0 ORCH \xB7 ACTIVE", "Dual-core planning & 1H background execution", "#0 Orchestrator active \xB7 Planners only (click #0 to turn off)", "#0 Orchestrator active \xB7 1H runs background steps (click #0 to turn off)", "Adaptive reasoning \xB7 No thinking tiers", "Group ", "", "No live models detected"],
          mkEff("Off|Min|Low|Medium|High|Extra|Max"),
          ["Reactive Nonmetal", "Noble Gas", "Alkali Metal", "Alkaline Earth", "Metalloid", "Halogen", "Post-Transition", "Transition Metal", "Lanthanoid", "Actinoid"],
          ["Fast lightweight reasoning & high throughput", "Deep reasoning & complex engineering", "Low-latency multimodal & UI building", "Balanced reasoning & visual verification"],
          ["Deep code audit, architecture & writing", "Everyday coding & fast iteration", "Lightweight low-latency assistant", "Fast lightweight responses", "General reasoning & open tasks", "Focused code generation & refactoring"]
        ),
        ja: mkPack(
          ["\u6A19\u6E96\u5468\u671F\u8868\u30E2\u30C7\u30EB\u30D4\u30C3\u30AB\u30FC", "\u5468\u671F\u8868", "\u30E2\u30C7\u30EB\u9078\u629E\u3092\u9589\u3058\u308B (Esc)", "512K \u30B3\u30F3\u30C6\u30AD\u30B9\u30C8", "\u63A8\u8AD6\u30EC\u30D9\u30EB", "#0 ORCH \xB7 \u6709\u52B9", "\u30C7\u30E5\u30A2\u30EB\u30B3\u30A2\u8A08\u753B\u3068 1H \u5B9F\u884C\u30E2\u30FC\u30C9", "#0 ORCH \u6709\u52B9\u4E2D \xB7 \u8A08\u753B\u30B3\u30A2\u306E\u307F\u9078\u629E\u53EF\uFF08#0 \u3067\u89E3\u9664\uFF09", "#0 ORCH \u6709\u52B9\u4E2D \xB7 1H \u306F\u9AD8\u901F\u5B9F\u884C\u30B3\u30A2\u62C5\u5F53\uFF08#0 \u3067\u89E3\u9664\uFF09", "\u30A2\u30C0\u30D7\u30C6\u30A3\u30D6\u63A8\u8AD6 \xB7 \u63A8\u8AD6\u30EC\u30D9\u30EB\u5207\u66FF\u306A\u3057", "\u7B2C ", " \u65CF", "\u5229\u7528\u53EF\u80FD\u306A\u30E2\u30C7\u30EB\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093"],
          mkEff("\u30AA\u30D5|\u6975\u4F4E|\u4F4E|\u4E2D|\u9AD8|\u8D85\u9AD8|\u6700\u5927"),
          ["\u975E\u91D1\u5C5E\u5143\u7D20", "\u5E0C\u30AC\u30B9", "\u30A2\u30EB\u30AB\u30EA\u91D1\u5C5E", "\u30A2\u30EB\u30AB\u30EA\u571F\u985E", "\u534A\u91D1\u5C5E", "\u30CF\u30ED\u30B2\u30F3", "\u8CA7\u91D1\u5C5E", "\u9077\u79FB\u91D1\u5C5E", "\u30E9\u30F3\u30BF\u30CE\u30A4\u30C9", "\u30A2\u30AF\u30C1\u30CE\u30A4\u30C9"],
          ["\u8EFD\u91CF\u30FB\u9AD8\u30B9\u30EB\u30FC\u30D7\u30C3\u30C8\u63A8\u8AD6", "\u6DF1\u5C64\u63A8\u8AD6\u3068\u8907\u96D1\u306A\u958B\u767A\u30BF\u30B9\u30AF", "\u4F4E\u9045\u5EF6\u30DE\u30EB\u30C1\u30E2\u30FC\u30C0\u30EB\u3068 UI \u5236\u4F5C", "\u30D0\u30E9\u30F3\u30B9\u306E\u53D6\u308C\u305F\u63A8\u8AD6\u3068\u8996\u899A\u691C\u8A3C"],
          ["\u6DF1\u3044\u30B3\u30FC\u30C9\u76E3\u67FB\u30FB\u8A2D\u8A08\u30FB\u57F7\u7B46", "\u65E5\u5E38\u7684\u306A\u30B3\u30FC\u30C7\u30A3\u30F3\u30B0\u3068\u9AD8\u901F\u53CD\u5FA9", "\u8EFD\u91CF\u30FB\u4F4E\u9045\u5EF6\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8", "\u9AD8\u901F\u30FB\u8EFD\u91CF\u30EC\u30B9\u30DD\u30F3\u30B9", "\u6C4E\u7528\u63A8\u8AD6\u3068\u30AA\u30FC\u30D7\u30F3\u30BF\u30B9\u30AF", "\u30B3\u30FC\u30C9\u751F\u6210\u3068\u30EA\u30D5\u30A1\u30AF\u30BF\u30EA\u30F3\u30B0\u7279\u5316"]
        ),
        ko: mkPack(
          ["\uD45C\uC900 \uC8FC\uAE30\uC728\uD45C \uBAA8\uB378 \uC120\uD0DD\uAE30", "\uC8FC\uAE30\uC728\uD45C", "\uBAA8\uB378 \uC120\uD0DD\uAE30 \uB2EB\uAE30 (Esc)", "512K \uCEE8\uD14D\uC2A4\uD2B8", "\uC0AC\uACE0 \uC218\uC900", "#0 ORCH \xB7 \uD65C\uC131", "\uB4C0\uC5BC \uCF54\uC5B4 \uACC4\uD68D \uBC0F 1H \uC2E4\uD589 \uBAA8\uB4DC", "#0 \uC624\uCF00\uC2A4\uD2B8\uB808\uC774\uD130 \uD65C\uC131 \xB7 \uD50C\uB798\uB108\uB9CC \uC120\uD0DD \uAC00\uB2A5 (#0 \uD074\uB9AD\uD574 \uD574\uC81C)", "#0 \uC624\uCF00\uC2A4\uD2B8\uB808\uC774\uD130 \uD65C\uC131 \xB7 1H\uB294 \uC2E4\uD589\uAE30 \uB2F4\uB2F9 (#0 \uD074\uB9AD\uD574 \uD574\uC81C)", "\uC801\uC751\uD615 \uCD94\uB860 \xB7 \uC0AC\uACE0 \uB2E8\uACC4 \uC870\uC808 \uC5C6\uC74C", "", "\uC871", "\uC0AC\uC6A9 \uAC00\uB2A5\uD55C \uBAA8\uB378\uC774 \uC5C6\uC2B5\uB2C8\uB2E4"],
          mkEff("\uB054|\uCD5C\uC18C|\uB0AE\uC74C|\uBCF4\uD1B5|\uB192\uC74C|\uCD08\uACE0|\uCD5C\uB300"),
          ["\uBE44\uAE08\uC18D", "\uBE44\uD65C\uC131 \uAE30\uCCB4", "\uC54C\uCE7C\uB9AC \uAE08\uC18D", "\uC54C\uCE7C\uB9AC \uD1A0\uAE08\uC18D", "\uC900\uAE08\uC18D", "\uD560\uB85C\uC820", "\uC804\uC774\uD6C4 \uAE08\uC18D", "\uC804\uC774 \uAE08\uC18D", "\uB780\uD0C0\uB118\uC871", "\uC545\uD2F0\uB284\uC871"],
          ["\uACBD\uB7C9 \uACE0\uC18D \uCD94\uB860 \uBC0F \uB192\uC740 \uCC98\uB9AC\uB7C9", "\uC2EC\uCE35 \uCD94\uB860\uACFC \uBCF5\uC7A1\uD55C \uC5D4\uC9C0\uB2C8\uC5B4\uB9C1", "\uC800\uC9C0\uC5F0 \uBA40\uD2F0\uBAA8\uB2EC \uBC0F UI \uAD6C\uD604", "\uADE0\uD615 \uC7A1\uD78C \uCD94\uB860\uACFC \uC2DC\uAC01 \uAC80\uC99D"],
          ["\uC2EC\uCE35 \uCF54\uB4DC \uAC10\uC0AC, \uC544\uD0A4\uD14D\uCC98 \uC124\uACC4 \uBC0F \uC791\uBB38", "\uC77C\uC0C1 \uCF54\uB529\uACFC \uBE60\uB978 \uBC18\uBCF5 \uC791\uC5C5", "\uACBD\uB7C9 \uC800\uC9C0\uC5F0 \uC751\uB2F5", "\uBE60\uB978 \uACBD\uB7C9 \uC751\uB2F5", "\uBC94\uC6A9 \uCD94\uB860 \uBC0F \uAC1C\uBC29\uD615 \uC791\uC5C5", "\uCF54\uB4DC \uC0DD\uC131 \uBC0F \uB9AC\uD329\uD130\uB9C1 \uD2B9\uD654"]
        ),
        es: mkPack(
          ["Selector de modelos Tabla Peri\xF3dica", "Tabla Peri\xF3dica", "Cerrar selector de modelos (Esc)", "contexto 512K", "Nivel de pensamiento", "#0 ORCH \xB7 ACTIVO", "Planificaci\xF3n dual y ejecuci\xF3n r\xE1pida en 1H", "#0 Orch activo \xB7 Solo planificadores (clic en #0 para desactivar)", "#0 Orch activo \xB7 1H ejecuta en segundo plano (clic en #0 para desactivar)", "Razonamiento adaptable \xB7 Sin niveles de pensamiento", "Grupo ", "", "No se detectaron modelos activos"],
          mkEff("Apag.|M\xEDn.|Bajo|Medio|Alto|Extra|M\xE1x."),
          ["No metal", "Gas noble", "Metal alcalino", "Alcalinot\xE9rreo", "Metaloide", "Hal\xF3geno", "Post-transici\xF3n", "Metal de transici\xF3n", "Lant\xE1nido", "Act\xEDnido"],
          ["Razonamiento r\xE1pido de alto rendimiento", "Razonamiento profundo e ingenier\xEDa compleja", "Multimodal de baja latencia e interfaces", "Razonamiento equilibrado y control visual"],
          ["Auditor\xEDa de c\xF3digo, arquitectura y redacci\xF3n", "C\xF3digo diario e iteraci\xF3n r\xE1pida", "Asistente ligero de baja latencia", "Respuestas r\xE1pidas y ligeras", "Razonamiento general y tareas abiertas", "Generaci\xF3n y refactorizaci\xF3n de c\xF3digo"]
        ),
        fr: mkPack(
          ["S\xE9lecteur de mod\xE8les Tableau P\xE9riodique", "Tableau P\xE9riodique", "Fermer le s\xE9lecteur (Esc)", "contexte 512K", "Niveau de r\xE9flexion", "#0 ORCH \xB7 ACTIF", "Planification double c\u0153ur et ex\xE9cution 1H", "#0 Orch actif \xB7 Planificateurs seuls (cliquer #0 pour d\xE9sactiver)", "#0 Orch actif \xB7 1H ex\xE9cute en arri\xE8re-plan (cliquer #0 pour d\xE9sactiver)", "Raisonnement adaptatif \xB7 Aucun palier de r\xE9flexion", "Groupe ", "", "Aucun mod\xE8le actif d\xE9tect\xE9"],
          mkEff("Arr\xEAt|Min.|Bas|Moyen|Haut|Extra|Max"),
          ["Non-m\xE9tal", "Gaz noble", "M\xE9tal alcalin", "Alcalino-terreux", "M\xE9tallo\xEFde", "Halog\xE8ne", "Post-transition", "M\xE9tal de transition", "Lanthanide", "Actinide"],
          ["Raisonnement rapide \xE0 haut d\xE9bit", "Raisonnement profond et ing\xE9nierie complexe", "Multimodal faible latence et interfaces", "Raisonnement \xE9quilibr\xE9 et v\xE9rification visuelle"],
          ["Audit de code, architecture et r\xE9daction", "Code quotidien et it\xE9ration rapide", "Assistant l\xE9ger \xE0 faible latence", "R\xE9ponses rapides et l\xE9g\xE8res", "Raisonnement g\xE9n\xE9ral et t\xE2ches ouvertes", "G\xE9n\xE9ration et refactorisation de code"]
        ),
        de: mkPack(
          ["Periodensystem-Modellauswahl", "Periodensystem", "Modellauswahl schlie\xDFen (Esc)", "512K Kontext", "Denktiefe", "#0 ORCH \xB7 AKTIV", "Dual-Core-Planung und schnelle 1H-Ausf\xFChrung", "#0 Orch aktiv \xB7 Nur Planer verf\xFCgbar (#0 zum Deaktivieren klicken)", "#0 Orch aktiv \xB7 1H l\xE4uft als Hintergrund-Runner (#0 zum Deaktivieren)", "Adaptives Schlussfolgern \xB7 Keine Denkstufen", "Gruppe ", "", "Keine aktiven Modelle erkannt"],
          mkEff("Aus|Min.|Niedrig|Mittel|Hoch|Extra|Max"),
          ["Nichtmetall", "Edelgas", "Alkalimetall", "Erdalkalimetall", "Halbmetall", "Halogen", "Nach\xFCbergangsmetall", "\xDCbergangsmetall", "Lanthanoid", "Actinoid"],
          ["Schnelles Schlussfolgern mit hohem Durchsatz", "Tiefes Schlussfolgern und komplexe Entwicklung", "Geringe Latenz, Multimodal und UI", "Ausgewogenes Schlussfolgern und Sichtpr\xFCfung"],
          ["Tiefe Code-Pr\xFCfung, Architektur und Texte", "Allt\xE4gliches Coding und schnelle Iteration", "Leichter Assistent mit geringer Latenz", "Schnelle leichte Antworten", "Allgemeines Schlussfolgern und offene Aufgaben", "Code-Generierung und Refactoring"]
        ),
        tr: mkPack(
          ["Periyodik Tablo Model Se\xE7ici", "Periyodik Tablo", "Model se\xE7iciyi kapat (Esc)", "512K ba\u011Flam", "D\xFC\u015F\xFCnme D\xFCzeyi", "#0 ORCH \xB7 AKT\u0130F", "\xC7ift \xE7ekirdek planlama ve 1H h\u0131zl\u0131 y\xFCr\xFCtme", "#0 Orch etkin \xB7 Yaln\u0131zca planlay\u0131c\u0131lar (kapatmak i\xE7in #0 t\u0131klay\u0131n)", "#0 Orch etkin \xB7 1H arka plan y\xFCr\xFCt\xFCc\xFCs\xFCd\xFCr (kapatmak i\xE7in #0)", "Uyarlanabilir ak\u0131l y\xFCr\xFCtme \xB7 D\xFC\u015F\xFCnme kademesi yok", "Grup ", "", "Etkin model alg\u0131lanmad\u0131"],
          mkEff("Kapal\u0131|Min|D\xFC\u015F\xFCk|Orta|Y\xFCksek|Ekstra|Maks"),
          ["Ametal", "Soygaz", "Alkali Metal", "Toprak Alkali", "Yar\u0131 Metal", "Halojen", "Ge\xE7i\u015F Sonras\u0131", "Ge\xE7i\u015F Metali", "Lantanit", "Aktinit"],
          ["H\u0131zl\u0131 hafif ak\u0131l y\xFCr\xFCtme ve y\xFCksek verim", "Derin ak\u0131l y\xFCr\xFCtme ve karma\u015F\u0131k m\xFChendislik", "D\xFC\u015F\xFCk gecikmeli \xE7ok modlu aray\xFCz", "Dengeli ak\u0131l y\xFCr\xFCtme ve g\xF6rsel kontrol"],
          ["Derin kod denetimi, mimari ve yaz\u0131m", "G\xFCnl\xFCk kodlama ve h\u0131zl\u0131 yineleme", "Hafif d\xFC\u015F\xFCk gecikmeli asistan", "H\u0131zl\u0131 ve hafif yan\u0131tlar", "Genel ak\u0131l y\xFCr\xFCtme ve a\xE7\u0131k g\xF6revler", "Kod \xFCretimi ve yeniden d\xFCzenleme"]
        )
      };
      function normalizePeriodicLang(raw) {
        var s = String(raw || "").trim().toLowerCase().replace(/_/g, "-");
        if (!s || s === "auto") return "";
        if (s === "yue" || s.indexOf("yue-") === 0 || s === "zh-yue" || s.indexOf("cantonese") !== -1) return "zh-CN";
        if (/^zh-(tw|hant|hk|mo)/.test(s) || s === "tw" || s === "hant") return "zh-TW";
        if (/^zh(?:$|-)/.test(s)) return "zh-CN";
        if (/^(ja|jp)(?:$|-)/.test(s) || s === "japanese") return "ja";
        if (/^(ko|kr)(?:$|-)/.test(s) || s === "korean") return "ko";
        if (/^es(?:$|-)/.test(s) || s === "spanish") return "es";
        if (/^fr(?:$|-)/.test(s) || s === "french") return "fr";
        if (/^de(?:$|-)/.test(s) || s === "german") return "de";
        if (/^tr(?:$|-)/.test(s) || s === "turkish") return "tr";
        if (/^en(?:$|-)/.test(s) || s === "english") return "en";
        return "";
      }
      function resolveLocale(doc, rt) {
        try {
          var de = doc && doc.documentElement;
          var nA = normalizePeriodicLang(de && de.getAttribute && (de.getAttribute("data-ag-cs-lang") || de.getAttribute("lang")) || "");
          if (nA) return nA;
          var nav = rt && "navigator" in rt ? rt.navigator : typeof navigator !== "undefined" ? navigator : null;
          var nN = normalizePeriodicLang(nav && nav.language || "");
          if (nN) return nN;
        } catch (e) {
        }
        return "en";
      }
      function getI18nPack(lang) {
        return I18N_PACKS[normalizePeriodicLang(lang) || "en"] || I18N_PACKS.en;
      }
      function clearChildren(n) {
        if (!n) return;
        while (n.firstChild) n.removeChild(n.firstChild);
      }
      function sa(el, k, v) {
        var s = String(v);
        if (el.getAttribute(k) !== s) el.setAttribute(k, s);
      }
      function mkCloseSvg(doc, mkSvg) {
        var s = mkSvg(doc, "svg", { width: "12", height: "12", viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true" });
        s.appendChild(mkSvg(doc, "path", { d: "M3 3L9 9M9 3L3 9", stroke: "currentColor", "stroke-width": "1.5", "stroke-linecap": "round" }));
        return s;
      }
      function auxCode(slot, fn) {
        return typeof fn === "function" ? fn(slot.id, slot.title || slot.shortLabel) : String(slot.badgeCode || "AX").slice(0, 2).toUpperCase();
      }
      function fmtAuxBtn(slot, orch, pk, fn) {
        return slot.id === "orchestrator" ? orch ? pk.orchActive : pk.orchShort : auxCode(slot, fn) + " \xB7 " + (slot.shortLabel || slot.title || "Aux");
      }
      function fmtAuxTitle(slot, orch, pk, fn) {
        return slot.id === "orchestrator" ? (orch ? pk.orchActive : pk.orchShort) + " \xB7 Orchestrator" : auxCode(slot, fn) + " \xB7 " + (slot.title || slot.shortLabel || "Aux");
      }
      function auxSub(slot, pk) {
        return !slot ? "" : slot.nativeDescription || pk.auxSub && pk.auxSub[slot.id] || slot.title || slot.shortLabel || "";
      }
      function fmtCtx(tel, pk) {
        return tel && tel.available && tel.usedLabel && tel.maxLabel ? tel.usedLabel + " / " + tel.maxLabel : "\u2014";
      }
      function createPeriodic2dView(opts) {
        var doc = opts.doc, rt = opts.root || doc && doc.defaultView || null;
        var cat = opts.catalog, sty = opts.styleApi, cb = opts.callbacks || {};
        var mkEl = sty.mkEl, mkSvg = sty.mkSvg;
        var reqRaf = rt && typeof rt.requestAnimationFrame === "function" ? rt.requestAnimationFrame.bind(rt) : null;
        var cRaf = rt && typeof rt.cancelAnimationFrame === "function" ? rt.cancelAnimationFrame.bind(rt) : null;
        var setT = rt && typeof rt.setTimeout === "function" ? rt.setTimeout.bind(rt) : setTimeout;
        var clrT = rt && typeof rt.clearTimeout === "function" ? rt.clearTimeout.bind(rt) : clearTimeout;
        var rootEl = sty.markPeriodicOwnedRoot(mkEl(doc, "div", "ag-pp2d-root"));
        rootEl.id = sty.ROOT_ID;
        sa(rootEl, "id", sty.ROOT_ID);
        sa(rootEl, "role", "region");
        sa(rootEl, "aria-modal", "false");
        sa(rootEl, "data-picker-variant", "standard");
        sa(rootEl, "data-open", "0");
        sa(rootEl, "data-motion", "standard");
        var drawerEl = mkEl(doc, "div", "ag-pp2d-drawer");
        var shellEl = mkEl(doc, "div", "ag-pp2d-shell");
        sa(shellEl, "data-ag-cs-prism-box", "1");
        sa(shellEl, "data-ag-cs-prism-reflect", "top");
        var veilEl = mkEl(doc, "div", "ag-pp2d-veil");
        sa(veilEl, "aria-hidden", "true");
        var spotEl = mkEl(doc, "div", "ag-pp2d-spot");
        sa(spotEl, "aria-hidden", "true");
        var gridEl = mkEl(doc, "div", "ag-pp2d-grid");
        sa(gridEl, "role", "grid");
        var wellEl = mkEl(doc, "div", "ag-pp2d-well");
        sa(wellEl, "data-testid", "ag-pp-well");
        var wTitle = mkEl(doc, "div", "ag-pp2d-well-title");
        sa(wTitle, "data-testid", "ag-pp-well-title");
        var wSub = mkEl(doc, "div", "ag-pp2d-well-sub muted");
        sa(wSub, "data-testid", "ag-pp-well-sub");
        var effRow = mkEl(doc, "div", "ag-pp2d-effort-row");
        var effBar = mkEl(doc, "div", "ag-pp2d-effort-bar");
        sa(effBar, "role", "radiogroup");
        sa(effBar, "data-testid", "ag-pp-effort-bar");
        var effCur = mkEl(doc, "span", "ag-pp2d-effort-cursor");
        sa(effCur, "aria-hidden", "true");
        var effNote = mkEl(doc, "div", "ag-pp2d-effort-note muted");
        sa(effNote, "data-testid", "ag-pp-effort-note");
        effNote.hidden = true;
        effRow.appendChild(effBar);
        effRow.appendChild(effNote);
        wellEl.appendChild(wTitle);
        wellEl.appendChild(wSub);
        wellEl.appendChild(effRow);
        gridEl.appendChild(wellEl);
        var els90 = cat && Array.isArray(cat.ELEMENTS_90) ? cat.ELEMENTS_90 : [];
        var cellByZ = /* @__PURE__ */ new Map(), cellByRC = /* @__PURE__ */ new Map(), rcByZ = /* @__PURE__ */ new Map(), nearCells = [];
        var curMotion = "standard", fxTimers = /* @__PURE__ */ new Set(), spotRaf = 0, spotHideTm = 0, shellRect = null, pendX = 0, pendY = 0;
        var swapFlip = false, auxBtnByIdx = /* @__PURE__ */ new Map();
        function trackTimer(fn, ms) {
          var id = setT(function() {
            fxTimers.delete(id);
            fn();
          }, ms);
          fxTimers.add(id);
          return id;
        }
        function setPrismReflect(active) {
          if (active) {
            sa(shellEl, "data-ag-cs-prism-box", "1");
            sa(shellEl, "data-ag-cs-prism-reflect", "top");
          } else {
            shellEl.removeAttribute("data-ag-cs-prism-box");
          }
        }
        function clearNear() {
          for (var i2 = 0; i2 < nearCells.length; i2 += 1) nearCells[i2].removeAttribute("data-near");
          nearCells.length = 0;
        }
        function updateNear(z, isBlind) {
          clearNear();
          if (curMotion !== "ultra" || !isBlind || z === null || z === void 0) return;
          var pos = rcByZ.get(z);
          if (!pos) return;
          for (var dr = -1; dr <= 1; dr += 1) {
            for (var dc = -1; dc <= 1; dc += 1) {
              if (!dr && !dc) continue;
              var hit = cellByRC.get(pos.row + dr + ":" + (pos.col + dc));
              if (!hit || hit.cell.getAttribute("data-available") === "1" || hit.cell.getAttribute("data-orch-locked") === "1") continue;
              sa(hit.cell, "data-near", Math.abs(dr) + Math.abs(dc) === 1 ? "1" : "2");
              nearCells.push(hit.cell);
            }
          }
        }
        function cancelSpotRaf() {
          if (spotRaf && cRaf) cRaf(spotRaf);
          spotRaf = 0;
        }
        function clearSpotHide() {
          if (spotHideTm) {
            clrT(spotHideTm);
            fxTimers.delete(spotHideTm);
            spotHideTm = 0;
          }
        }
        function hideSpot(immediate) {
          cancelSpotRaf();
          clearSpotHide();
          shellRect = null;
          sty.setStyleVar(spotEl, "--p2-spot-op", "0");
          if (immediate) rootEl.removeAttribute("data-spot");
          else if (rootEl.getAttribute("data-spot") === "1") spotHideTm = trackTimer(function() {
            spotHideTm = 0;
            rootEl.removeAttribute("data-spot");
          }, 190);
        }
        function flushSpot() {
          spotRaf = 0;
          if (curMotion !== "ultra" || !shellRect) {
            hideSpot(true);
            return;
          }
          clearSpotHide();
          sa(rootEl, "data-spot", "1");
          sty.setStyleVar(spotEl, "--p2-mx", Math.round(pendX - shellRect.left) + "px");
          sty.setStyleVar(spotEl, "--p2-my", Math.round(pendY - shellRect.top) + "px");
          sty.setStyleVar(spotEl, "--p2-spot-op", "1");
        }
        function queueSpot(ev) {
          if (curMotion !== "ultra" || !ev) return;
          if (!shellRect && typeof shellEl.getBoundingClientRect === "function") shellRect = shellEl.getBoundingClientRect();
          if (!shellRect || shellRect.width <= 0) return;
          pendX = Number(ev.clientX) || 0;
          pendY = Number(ev.clientY) || 0;
          if (!spotRaf) {
            if (reqRaf) spotRaf = reqRaf(flushSpot);
            else flushSpot();
          }
        }
        for (var i = 0; i < els90.length; i += 1) {
          (function(sl) {
            var c = mkEl(doc, "button", "ag-pp2d-cell is-blind");
            c.type = "button";
            sa(c, "data-z", sl.z);
            sa(c, "data-symbol", sl.symbol);
            sa(c, "data-group", sl.group);
            sa(c, "data-available", "0");
            sa(c, "data-orch-locked", "0");
            sa(c, "aria-label", sl.z + " " + sl.symbol + " " + sl.name);
            sty.setStyleVar(c, "grid-column", String(sl.col));
            sty.setStyleVar(c, "grid-row", String(sl.row));
            c.appendChild(mkEl(doc, "span", "ag-pp2d-num", sl.numLabel || String(sl.z)));
            c.appendChild(mkEl(doc, "span", "ag-pp2d-sym", sl.symbol));
            var onH = function() {
              updateNear(sl.z, c.getAttribute("data-available") !== "1" && c.getAttribute("data-orch-locked") !== "1");
              if (cb.onElementHover) cb.onElementHover(sl.z);
            };
            c.addEventListener("pointerenter", onH);
            c.addEventListener("focus", onH);
            c.addEventListener("click", function(ev) {
              if (ev && ev.stopPropagation) ev.stopPropagation();
              if (cb.onElementClick) cb.onElementClick(sl.z);
            });
            cellByZ.set(sl.z, c);
            cellByRC.set(sl.row + ":" + sl.col, { cell: c, z: sl.z });
            rcByZ.set(sl.z, { row: sl.row, col: sl.col });
            gridEl.appendChild(c);
          })(els90[i]);
        }
        gridEl.addEventListener("pointerenter", function(ev) {
          if (curMotion !== "ultra") return;
          if (typeof shellEl.getBoundingClientRect === "function") shellRect = shellEl.getBoundingClientRect();
          queueSpot(ev);
        });
        gridEl.addEventListener("pointermove", queueSpot);
        gridEl.addEventListener("pointerleave", function() {
          hideSpot();
          clearNear();
          if (cb.onHoverClear) cb.onHoverClear();
        });
        var auxRail = mkEl(doc, "div", "ag-pp2d-aux-rail");
        sa(auxRail, "data-testid", "ag-pp-aux-rail");
        var auxList = mkEl(doc, "div", "ag-pp2d-aux-list"), auxMeta = mkEl(doc, "div", "ag-pp2d-aux-meta");
        var closeBtn = mkEl(doc, "button", "ag-pp2d-close-btn");
        closeBtn.type = "button";
        sa(closeBtn, "data-testid", "ag-pp-close-btn");
        closeBtn.appendChild(mkCloseSvg(doc, mkSvg));
        closeBtn.addEventListener("click", function(ev) {
          if (ev && ev.stopPropagation) ev.stopPropagation();
          if (cb.onClose) cb.onClose();
        });
        auxMeta.appendChild(closeBtn);
        auxRail.appendChild(auxList);
        auxRail.appendChild(auxMeta);
        auxList.addEventListener("pointerleave", function() {
          if (cb.onHoverClear) cb.onHoverClear();
        });
        shellEl.appendChild(veilEl);
        shellEl.appendChild(spotEl);
        shellEl.appendChild(gridEl);
        shellEl.appendChild(auxRail);
        drawerEl.appendChild(shellEl);
        rootEl.appendChild(drawerEl);
        var lastCellsSig = "", lastAuxSig = "", lastEffSig = "", lastCurKey = "", cursorRaf = 0, effBtns = /* @__PURE__ */ new Map(), actEffBtn = null;
        function cancelCursorRaf() {
          if (cursorRaf && cRaf) cRaf(cursorRaf);
          cursorRaf = 0;
        }
        function measureCursorNow() {
          cursorRaf = 0;
          if (!actEffBtn || effBar.hidden) {
            lastCurKey = "";
            effBar.removeAttribute("data-cursor-ready");
            return;
          }
          var w = Number(actEffBtn.offsetWidth) || 0, x = Number(actEffBtn.offsetLeft) || 0;
          if (w <= 0) {
            lastCurKey = "";
            effBar.removeAttribute("data-cursor-ready");
            return;
          }
          var ins = Math.min(6, Math.floor(w * 0.16));
          var tx = x + ins, cw = Math.max(8, w - ins * 2), cKey = tx + ":" + cw;
          if (cKey === lastCurKey && effBar.getAttribute("data-cursor-ready") === "1") return;
          lastCurKey = cKey;
          sty.setStyleVar(effCur, "transform", "translateX(" + tx + "px)");
          sty.setStyleVar(effCur, "width", cw + "px");
          sa(effBar, "data-cursor-ready", "1");
        }
        function posCursor(btn, syncNow) {
          actEffBtn = btn || null;
          if (!actEffBtn || effBar.hidden) {
            cancelCursorRaf();
            lastCurKey = "";
            effBar.removeAttribute("data-cursor-ready");
            return;
          }
          if (syncNow || !reqRaf) {
            cancelCursorRaf();
            measureCursorNow();
            return;
          }
          if (!cursorRaf) cursorRaf = reqRaf(measureCursorNow);
        }
        function syncCells(st) {
          var av = st.availableByZ, fu = st.fullAvailableByZ, orch = Boolean(st.orchLatched);
          var selZ = st.selectedAuxIndex === null ? st.selectedZ : null;
          var sig = (orch ? "1" : "0") + "|" + (selZ === null ? "" : selZ) + "|";
          if (av && av.size) av.forEach(function(_v, z) {
            sig += z + ",";
          });
          sig += "|";
          if (orch && fu && fu.size) fu.forEach(function(_v, z) {
            sig += z + ",";
          });
          if (sig === lastCellsSig) return;
          lastCellsSig = sig;
          var avIdx = 0;
          cellByZ.forEach(function(c, z) {
            var isAv = Boolean(av && av.has(z)), isLk = Boolean(orch && fu && fu.has(z) && !isAv), isSel = isAv && selZ === z;
            var keepPr = c.classList && c.classList.contains("is-press"), keepSh = c.classList && c.classList.contains("is-sheen");
            var cls = "ag-pp2d-cell " + (isAv ? "is-avail" : isLk ? "is-orch-locked" : "is-blind") + (isSel ? " is-selected" : "") + (keepPr ? " is-press" : "") + (keepSh ? " is-sheen" : "");
            if (c.className !== cls) c.className = cls;
            sa(c, "data-available", isAv ? "1" : "0");
            sa(c, "data-orch-locked", isLk ? "1" : "0");
            if (isAv) {
              sty.setStyleVar(c, "--p2-stagger", Math.min(72, avIdx * 24) + "ms");
              avIdx += 1;
              c.removeAttribute("aria-disabled");
              sa(c, "aria-pressed", isSel ? "true" : "false");
            } else {
              sty.setStyleVar(c, "--p2-stagger", "");
              sa(c, "aria-disabled", "true");
              c.removeAttribute("aria-pressed");
            }
          });
        }
        function syncAux(st, pk) {
          var list = Array.isArray(st.effectiveAuxAll) ? st.effectiveAuxAll : [];
          var orch = Boolean(st.orchLatched), selA = st.selectedAuxIndex;
          var vis = [], sig = [st.lang, orch ? "1" : "0", String(selA)];
          for (var i2 = 0; i2 < list.length; i2 += 1) {
            var s = list[i2];
            if (!s || !s.id || String(s.id).indexOf("blind-") === 0 || !s.available && !s.orchLocked) continue;
            vis.push({ slot: s, idx: i2 });
            sig.push(s.id + ":" + (s.available ? 1 : 0) + ":" + (s.orchLocked ? 1 : 0));
          }
          var next = sig.join("|");
          if (next === lastAuxSig) return;
          lastAuxSig = next;
          auxBtnByIdx.clear();
          clearChildren(auxList);
          for (var k = 0; k < vis.length; k += 1) {
            (function(sl, idx) {
              var isO = sl.id === "orchestrator", isLk = Boolean(!isO && sl.orchLocked), isS = Boolean(!isO && sl.available && selA === idx);
              var b = mkEl(doc, "button", "ag-pp2d-aux-btn", fmtAuxBtn(sl, orch, pk, st.resolveAuxCode));
              b.type = "button";
              sa(b, "data-aux-id", sl.id);
              sa(b, "data-aux-index", idx);
              sa(b, "data-available", sl.available ? "1" : "0");
              sa(b, "data-orch-locked", isLk ? "1" : "0");
              if (isO) {
                sa(b, "data-latched", orch ? "1" : "0");
                sa(b, "aria-pressed", orch ? "true" : "false");
                if (orch) b.classList.add("is-orch-latched");
              } else if (isLk) {
                b.classList.add("is-orch-locked");
                sa(b, "aria-disabled", "true");
              } else {
                if (isS) b.classList.add("is-selected");
                sa(b, "aria-pressed", isS ? "true" : "false");
              }
              var onAh = function() {
                clearNear();
                if (cb.onAuxHover) cb.onAuxHover(idx);
              };
              b.addEventListener("pointerenter", onAh);
              b.addEventListener("focus", onAh);
              b.addEventListener("click", function(ev) {
                if (ev && ev.stopPropagation) ev.stopPropagation();
                if (cb.onAuxClick) cb.onAuxClick(idx);
              });
              auxBtnByIdx.set(idx, b);
              auxList.appendChild(b);
            })(vis[k].slot, vis[k].idx);
          }
        }
        function syncEffort(levels, actEff, note, pk, key) {
          if (note) {
            effRow.hidden = false;
            effBar.hidden = true;
            effNote.hidden = false;
            effNote.textContent = note;
            posCursor(null);
            return;
          }
          if (!Array.isArray(levels) || levels.length < 2) {
            effBar.hidden = true;
            posCursor(null);
            if (Array.isArray(levels) && levels.length === 1) {
              effRow.hidden = false;
              effNote.hidden = false;
              effNote.textContent = pk.noTiersNote;
            } else {
              effNote.hidden = true;
              effNote.textContent = "";
              effRow.hidden = true;
            }
            return;
          }
          var wasHidden = effBar.hidden;
          effRow.hidden = false;
          effNote.hidden = true;
          effBar.hidden = false;
          sa(effBar, "aria-label", pk.thinkAria);
          var sig = key + ":" + levels.map(function(lv) {
            return lv.effort;
          }).join(",");
          var rebuilt = sig !== lastEffSig;
          if (rebuilt) {
            lastEffSig = sig;
            lastCurKey = "";
            effBtns.clear();
            clearChildren(effBar);
            for (var i2 = 0; i2 < levels.length; i2 += 1) {
              (function(lv) {
                var b = mkEl(doc, "button", "ag-pp2d-effort-btn", pk.effLabels && pk.effLabels[lv.effort] || lv.label || lv.effort);
                b.type = "button";
                sa(b, "role", "radio");
                sa(b, "data-ag-pp-effort", lv.effort);
                b.addEventListener("click", function(ev) {
                  if (ev && ev.stopPropagation) ev.stopPropagation();
                  if (cb.onEffortClick) cb.onEffortClick(lv.effort);
                });
                effBtns.set(lv.effort, b);
                effBar.appendChild(b);
              })(levels[i2]);
            }
            effBar.appendChild(effCur);
          }
          var prevBtn = actEffBtn;
          actEffBtn = null;
          effBtns.forEach(function(b, code) {
            var isA = code === actEff;
            var cls = isA ? "ag-pp2d-effort-btn is-active" : "ag-pp2d-effort-btn";
            if (b.className !== cls) b.className = cls;
            sa(b, "aria-checked", isA ? "true" : "false");
            if (isA) actEffBtn = b;
          });
          if (rebuilt || wasHidden || actEffBtn !== prevBtn || effBar.getAttribute("data-cursor-ready") !== "1") posCursor(actEffBtn);
        }
        function syncWell(st, pk) {
          var ctxSuf = fmtCtx(st.telemetry, pk), isZh = st.lang === "zh-CN" || st.lang === "zh-TW", orch = Boolean(st.orchLatched);
          var byZ = cat && cat.SLOT_BY_Z;
          if (st.hoveredZ !== null && (!st.availableByZ || !st.availableByZ.has(st.hoveredZ))) {
            var hs = byZ && byZ.get(st.hoveredZ);
            if (hs) {
              if (orch && st.fullAvailableByZ && st.fullAvailableByZ.has(st.hoveredZ)) {
                var le = st.fullAvailableByZ.get(st.hoveredZ);
                wTitle.textContent = hs.z + hs.symbol + " \xB7 " + (le && le.baseName || hs.name);
                wSub.textContent = (pk.elSub && pk.elSub[hs.z] || hs.name) + " \xB7 " + ctxSuf;
                syncEffort([], "", hs.z === 1 ? pk.orch1hNote : pk.orchLockedNote, pk, "lock-" + hs.z);
              } else {
                var zhElName = st.lang === "zh-TW" ? toZhTwElement(hs.zh) : hs.zh;
                wTitle.textContent = hs.numLabel + " \xB7 " + hs.symbol + " \xB7 " + (isZh && zhElName ? zhElName + " / " + hs.name : hs.name);
                wSub.textContent = hs.mass + " u \xB7 " + pk.grpPre + hs.col + pk.grpSuf + " \xB7 " + (pk.groups && pk.groups[hs.group] || hs.group);
                syncEffort([], "", "", pk, "blind-" + hs.z);
              }
              return;
            }
          }
          if (st.hoveredAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.hoveredAuxIndex]) {
            var ha = st.effectiveAuxAll[st.hoveredAuxIndex];
            wTitle.textContent = fmtAuxTitle(ha, orch, pk, st.resolveAuxCode);
            if (ha.id === "orchestrator") {
              wSub.textContent = pk.orchTitle + " \xB7 " + ctxSuf;
              syncEffort([], "", "", pk, "aux-orch");
              return;
            }
            wSub.textContent = auxSub(ha, pk) + " \xB7 " + ctxSuf;
            if (ha.orchLocked) syncEffort([], "", pk.orchLockedNote, pk, "aux-lock-" + ha.id);
            else syncEffort(ha.levels, st.getEffortForAux(st.hoveredAuxIndex, ha), "", pk, "aux-" + ha.id);
            return;
          }
          var fZ = st.hoveredZ !== null && st.availableByZ && st.availableByZ.has(st.hoveredZ) ? st.hoveredZ : st.selectedAuxIndex === null ? st.selectedZ : null;
          if (fZ !== null && st.availableByZ && st.availableByZ.has(fZ)) {
            var en = st.availableByZ.get(fZ);
            var pre = orch ? st.formatOrchElBadge ? st.formatOrchElBadge(fZ) : "0\xB7" + fZ + en.symbol : fZ + en.symbol;
            wTitle.textContent = orch ? pre + " \xB7 Orchestrator (" + en.name + " + 1H)" : pre + " \xB7 " + en.baseName;
            wSub.textContent = (orch ? pk.orchTitle : pk.elSub && pk.elSub[fZ] || en.name) + " \xB7 " + ctxSuf;
            syncEffort(en.levels, st.getEffortForZ(fZ, en), "", pk, "el-" + fZ);
            return;
          }
          if (st.selectedAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.selectedAuxIndex]) {
            var saSlot = st.effectiveAuxAll[st.selectedAuxIndex];
            var ap = orch ? st.formatOrchAuxBadge ? st.formatOrchAuxBadge(saSlot.id, saSlot.shortLabel || saSlot.title) : "0\xB7" + saSlot.shortLabel : "";
            wTitle.textContent = orch ? ap + " \xB7 Orchestrator (" + saSlot.title + " + 1H)" : fmtAuxTitle(saSlot, orch, pk, st.resolveAuxCode);
            wSub.textContent = (orch ? pk.orchTitle : auxSub(saSlot, pk)) + " \xB7 " + ctxSuf;
            syncEffort(saSlot.levels, st.getEffortForAux(st.selectedAuxIndex, saSlot), "", pk, "sel-aux-" + saSlot.id);
            return;
          }
          wTitle.textContent = pk.emptyTitle;
          wSub.textContent = pk.noModels;
          syncEffort([], "", "", pk, "none");
        }
        function triggerEnterFx() {
          if (curMotion !== "ultra") return;
          sa(rootEl, "data-enter", "1");
          trackTimer(function() {
            rootEl.removeAttribute("data-enter");
          }, 260);
        }
        function triggerSelectFx(kind, targetId) {
          if (curMotion === "off" || curMotion === "subtle") return;
          swapFlip = !swapFlip;
          wellEl.classList.remove("is-swap-a");
          wellEl.classList.remove("is-swap-b");
          var swCls = swapFlip ? "is-swap-a" : "is-swap-b";
          wellEl.classList.add(swCls);
          trackTimer(function() {
            wellEl.classList.remove(swCls);
          }, 160);
          var targetEl = kind === "cell" ? cellByZ.get(targetId) : kind === "aux" ? auxBtnByIdx.get(targetId) : null;
          if (targetEl) {
            targetEl.classList.remove("is-press");
            targetEl.classList.add("is-press");
            trackTimer(function() {
              targetEl.classList.remove("is-press");
            }, 240);
            if (curMotion === "ultra") {
              var rip = mkEl(doc, "span", "ag-pp2d-ripple");
              sa(rip, "aria-hidden", "true");
              targetEl.appendChild(rip);
              trackTimer(function() {
                sty.safeRemove(rip);
              }, 330);
              if (kind === "cell") {
                targetEl.classList.remove("is-sheen");
                targetEl.classList.add("is-sheen");
                trackTimer(function() {
                  targetEl.classList.remove("is-sheen");
                }, 300);
              }
            }
          }
        }
        function stopFx() {
          hideSpot(true);
          clearNear();
          cancelCursorRaf();
          fxTimers.forEach(function(id) {
            clrT(id);
          });
          fxTimers.clear();
          rootEl.removeAttribute("data-enter");
          rootEl.removeAttribute("data-spot");
        }
        function sync(st) {
          var pk = getI18nPack(st.lang), pf = st.profile || { id: "obsidian-dark", theme: "dark", accent: "follow", corners: "balanced", isMono: false };
          var nextM = st.motionTier || "standard";
          if (nextM !== curMotion) {
            curMotion = nextM;
            if (curMotion !== "ultra") {
              hideSpot(true);
              clearNear();
              rootEl.removeAttribute("data-enter");
            }
          }
          sa(rootEl, "aria-label", pk.pickerAria);
          sa(rootEl, "data-motion", curMotion);
          sa(rootEl, "data-kit", pf.id);
          sa(rootEl, "data-theme", pf.theme);
          sa(rootEl, "data-accent", pf.accent || "follow");
          sa(rootEl, "data-corners", pf.corners || "balanced");
          sa(rootEl, "data-mono", pf.isMono ? "1" : "0");
          sa(rootEl, "data-orch-latched", st.orchLatched ? "1" : "0");
          sa(rootEl, "data-compact", st.compactTier || "wide");
          sa(rootEl, "data-short-viewport", st.shortViewport ? "1" : "0");
          var actZ = st.hoveredZ !== null && st.availableByZ && st.availableByZ.has(st.hoveredZ) ? st.hoveredZ : st.selectedAuxIndex === null && st.selectedZ !== null && st.availableByZ && st.availableByZ.has(st.selectedZ) ? st.selectedZ : null;
          var actAux = Boolean(st.hoveredAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.hoveredAuxIndex] && st.effectiveAuxAll[st.hoveredAuxIndex].id !== "orchestrator" || st.hoveredZ === null && st.hoveredAuxIndex === null && st.selectedAuxIndex !== null);
          if (actZ !== null) sa(rootEl, "data-active-z", actZ);
          else rootEl.removeAttribute("data-active-z");
          if (actAux) sa(rootEl, "data-active-kind", "aux");
          else rootEl.removeAttribute("data-active-kind");
          sa(closeBtn, "aria-label", pk.closeAria);
          closeBtn.title = pk.closeAria;
          syncCells(st);
          syncAux(st, pk);
          syncWell(st, pk);
        }
        return {
          rootEl,
          drawerEl,
          shellEl,
          gridEl,
          wellEl,
          spotEl,
          cellByZ,
          sync,
          setPrismReflect,
          triggerEnterFx,
          triggerSelectFx,
          stopFx,
          refreshCursor: function(syncNow) {
            shellRect = null;
            lastCurKey = "";
            posCursor(actEffBtn, Boolean(syncNow));
          },
          destroy: function() {
            setPrismReflect(false);
            stopFx();
            sty.safeRemove(rootEl);
            cellByZ.clear();
            cellByRC.clear();
            rcByZ.clear();
            auxBtnByIdx.clear();
            effBtns.clear();
            actEffBtn = null;
            lastCellsSig = "";
            lastAuxSig = "";
            lastEffSig = "";
            lastCurKey = "";
          }
        };
      }
      function classifyDirectAuxBadge(rawLbl, mid, oFn) {
        var h = (String(rawLbl || "") + " " + String(mid || "")).toLowerCase();
        if (!h.trim()) return null;
        if (/orchestrator|编排|调度器/.test(h)) return { kind: "aux", auxId: "orchestrator", shortLabel: oFn ? oFn() : "0\xB76C", miniKey: "orchestrator" };
        if (/\bopus\b/.test(h)) return { kind: "aux", auxId: "claude-opus", shortLabel: "OP", miniKey: "claude" };
        if (/\bsonnet\b/.test(h)) return { kind: "aux", auxId: "claude-sonnet", shortLabel: "SN", miniKey: "claude" };
        if (/\bhaiku\b/.test(h)) return { kind: "aux", auxId: "claude-haiku", shortLabel: "HK", miniKey: "claude" };
        if (/\b(?:claude|anthropic)\b/.test(h)) return { kind: "aux", auxId: "claude-sonnet", shortLabel: "CL", miniKey: "claude" };
        if (/\bflash\b/.test(h)) return { kind: "aux", auxId: "flash", shortLabel: "FL", miniKey: "flash" };
        if (/\bcodex\b/.test(h)) return { kind: "aux", auxId: "codex", shortLabel: "CX", miniKey: "gpt" };
        if (/\b(?:gpt|openai)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(h)) return { kind: "aux", auxId: "gpt-oss", shortLabel: "GP", miniKey: "gpt" };
        return null;
      }
      function placeMiniBadge(btn, badge) {
        var g = typeof btn.querySelector === "function" ? btn.querySelector('[data-testid="model-selector-icon"]') : null;
        if (g && g.parentNode === btn && typeof btn.insertBefore === "function") {
          if (badge.parentNode !== btn || g.nextSibling !== badge) {
            if (g.nextSibling) btn.insertBefore(badge, g.nextSibling);
            else btn.appendChild(badge);
          }
          return;
        }
        if (typeof btn.insertBefore === "function" && btn.firstChild) {
          if (btn.firstChild !== badge) btn.insertBefore(badge, btn.firstChild);
          return;
        }
        if (badge.parentNode !== btn && typeof btn.appendChild === "function") btn.appendChild(badge);
      }
      return {
        I18N_PACKS,
        normalizePeriodicLang,
        resolveLocale,
        getI18nPack,
        createPeriodic2dView,
        classifyDirectAuxBadge,
        placeMiniBadge
      };
    });
  }
});

// src/theme/client/runtime/periodic-upstream/periodic-2d-sync.cjs
var require_periodic_2d_sync = __commonJS({
  "src/theme/client/runtime/periodic-upstream/periodic-2d-sync.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") module2.exports = api;
      var hs = [root, typeof globalThis === "object" ? globalThis : null, typeof window === "object" ? window : null];
      for (var i = 0; i < hs.length; i += 1) {
        if (hs[i] && typeof hs[i] === "object" && hs[i].__agPeriodic2dView && typeof hs[i].__agPeriodic2dView === "object") {
          hs[i].__agPeriodic2dView.__sync = api;
        }
      }
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      var MENU_SEL = '[data-testid="model-selector-panel"],[role="menu"],[data-radix-popper-content-wrapper],[data-radix-menu-content]';
      function isFn(v) {
        return typeof v === "function";
      }
      function normTarget(n) {
        return n && n.nodeType === 3 ? n.parentNode : n;
      }
      function stopEv(ev) {
        if (!ev) return;
        if (isFn(ev.preventDefault)) ev.preventDefault();
        if (isFn(ev.stopPropagation)) ev.stopPropagation();
        if (isFn(ev.stopImmediatePropagation)) ev.stopImmediatePropagation();
      }
      function isConn(docRef, n) {
        if (!n || typeof n !== "object" || n.isConnected === false) return false;
        if (n.parentNode) {
          for (var c = n, g = 0; c && g < 64; c = c.parentNode, g += 1) {
            if (c.isConnected === false) return false;
            if (docRef && (c === docRef || c === docRef.body || c === docRef.documentElement)) return true;
          }
          return false;
        }
        return n.isConnected === true || Boolean(docRef && (n === docRef || n === docRef.body || n === docRef.documentElement));
      }
      function isIn(node, target) {
        if (!node || !target) return false;
        try {
          return node === target || isFn(node.contains) && Boolean(node.contains(target));
        } catch (e) {
          return false;
        }
      }
      function isEditable(ev, docRef, ownRoot) {
        var chk = function(n) {
          if (!n || typeof n !== "object" || ownRoot && isIn(ownRoot, n)) return false;
          var tag = typeof n.tagName === "string" ? n.tagName.toUpperCase() : "";
          if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || n.isContentEditable === true) return true;
          if (isFn(n.getAttribute)) {
            var ce = n.getAttribute("contenteditable"), r = n.getAttribute("role");
            if (ce === "" || ce === "true" || ce === "plaintext-only" || r === "textbox" || r === "searchbox" || r === "combobox") return true;
          }
          var anc = isFn(n.closest) && n.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""],[role="textbox"]');
          return Boolean(anc && (!ownRoot || !isIn(ownRoot, anc)));
        };
        return chk(ev && ev.target) || Boolean(docRef && chk(docRef.activeElement));
      }
      function mkSynthEvent(doc, rt, kind, type, init) {
        var w = doc && doc.defaultView || rt || (typeof globalThis !== "undefined" ? globalThis : null);
        var Ctor = kind === "pointer" && w && isFn(w.PointerEvent) && w.PointerEvent || w && isFn(w.MouseEvent) && w.MouseEvent || w && isFn(w.Event) && w.Event || null;
        if (Ctor) {
          try {
            return new Ctor(type, init);
          } catch (e) {
          }
        }
        return Object.assign({
          type,
          bubbles: true,
          cancelable: true,
          composed: true,
          defaultPrevented: false,
          propagationStopped: false,
          immediatePropagationStopped: false,
          preventDefault: function() {
            this.defaultPrevented = true;
          },
          stopPropagation: function() {
            this.propagationStopped = true;
          },
          stopImmediatePropagation: function() {
            this.immediatePropagationStopped = true;
            this.propagationStopped = true;
          }
        }, init);
      }
      function isNativeMenuOpen(docRef, btn, ownRoot) {
        try {
          if (btn && isFn(btn.getAttribute)) {
            if (btn.getAttribute("aria-expanded") === "true" || btn.getAttribute("data-state") === "open") return true;
            var pop = btn.getAttribute("data-popup-open");
            if (pop !== null && pop !== "false") return true;
          }
          if (docRef && isFn(docRef.querySelectorAll)) {
            var ms = docRef.querySelectorAll(MENU_SEL);
            for (var i = 0; i < ms.length; i += 1) {
              var m = ms[i];
              if (!m || ownRoot && isIn(ownRoot, m)) continue;
              if (isFn(m.getAttribute) && (m.getAttribute("data-state") === "closed" || m.getAttribute("aria-hidden") === "true" || m.hasAttribute && m.hasAttribute("hidden"))) continue;
              if (isFn(m.getBoundingClientRect)) {
                var r = m.getBoundingClientRect();
                if (r && r.width === 0 && r.height === 0 && !(m.textContent && String(m.textContent).trim())) continue;
              }
              return true;
            }
          }
        } catch (e) {
        }
        return false;
      }
      function resolveHost(doc, br, trig) {
        try {
          var eff = (trig && isConn(doc, trig) ? trig : null) || br.findFallbackModelTrigger(doc, trig);
          var conv = eff && eff.closest && eff.closest('[data-testid="conversation-view"]') || doc && doc.querySelector && doc.querySelector('[data-testid="conversation-view"]');
          if (conv && isFn(conv.appendChild)) return { host: conv, inFlow: true };
        } catch (e) {
        }
        return { host: doc ? doc.body : null, inFlow: false };
      }
      function resolveHoldRingStops(p) {
        if (p.accent === "cobalt") return { track: p.isLight ? "rgba(37,99,235,0.16)" : "rgba(102,157,246,0.20)", stops: p.isLight ? [["0%", "#3B82F6"], ["100%", "#1D4ED8"]] : [["0%", "#8AC4FF"], ["100%", "#4F8BFF"]] };
        if (p.accent === "iris") return { track: p.isLight ? "rgba(124,58,237,0.16)" : "rgba(165,138,248,0.20)", stops: p.isLight ? [["0%", "#8B5CF6"], ["100%", "#5B21B6"]] : [["0%", "#C4B5FD"], ["100%", "#8B5CF6"]] };
        if (p.accent === "amber") return { track: p.isLight ? "rgba(180,83,9,0.18)" : "rgba(242,184,75,0.20)", stops: p.isLight ? [["0%", "#D97706"], ["100%", "#B45309"]] : [["0%", "#FDE68A"], ["100%", "#D97706"]] };
        if (p.accent === "mono") return { track: p.isLight ? "rgba(15,23,42,0.15)" : "rgba(212,215,224,0.18)", stops: p.isLight ? [["0%", "#475569"], ["100%", "#0F172A"]] : [["0%", "#F2F4F8"], ["100%", "#9BA3B4"]] };
        if (p.id === "warm-dark") return { track: "rgba(245,232,212,0.18)", stops: [["0%", "#F2B18C"], ["100%", "#D97757"]] };
        if (p.id === "alabaster-light") return { track: "rgba(52,40,26,0.15)", stops: [["0%", "#D97757"], ["100%", "#A8431E"]] };
        if (p.isLight) return { track: "rgba(15,23,42,0.14)", stops: [["0%", "#3B82F6"], ["100%", "#1D4ED8"]] };
        return { track: "rgba(218,228,255,0.16)", stops: [["0%", "#8AC4FF"], ["100%", "#669DF6"]] };
      }
      function spawnHoldRing(doc, rt, sty, btn, reqRaf, holdOpenDelayMs, holdRingDelayMs) {
        if (!doc || !doc.body || !btn || !isFn(btn.getBoundingClientRect)) return null;
        var rect = btn.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return null;
        var spec = resolveHoldRingStops(sty.resolvePrismThemeProfile(doc, rt));
        var pad = 2, w = Math.round(rect.width + pad * 2), h = Math.round(rect.height + pad * 2);
        var rw = Math.max(2, w - 2), rh = Math.max(2, h - 2), maxR = Math.min(rw, rh) / 2, r = maxR;
        try {
          if (rt && isFn(rt.getComputedStyle)) {
            var parsedR = parseFloat((rt.getComputedStyle(btn) || {}).borderRadius);
            if (Number.isFinite(parsedR) && parsedR >= 0) r = Math.min(maxR, parsedR + pad - 1);
          }
        } catch (e) {
        }
        var rStr = r.toFixed(2);
        var wrap = sty.markPeriodicOwnedRoot(sty.mkEl(doc, "div", "ag-pp-hold-ring"));
        sty.setStyleVar(wrap, "left", Math.round(rect.left - pad) + "px");
        sty.setStyleVar(wrap, "top", Math.round(rect.top - pad) + "px");
        sty.setStyleVar(wrap, "width", w + "px");
        sty.setStyleVar(wrap, "height", h + "px");
        var svg = sty.mkSvg(doc, "svg", { viewBox: "0 0 " + w + " " + h, fill: "none", "aria-hidden": "true" }), defs = sty.mkSvg(doc, "defs");
        var grad = sty.mkSvg(doc, "linearGradient", { id: "ag-pp-ring-grad", x1: "0%", y1: "0%", x2: "100%", y2: "100%" });
        for (var i = 0; i < spec.stops.length; i += 1) grad.appendChild(sty.mkSvg(doc, "stop", { offset: spec.stops[i][0], "stop-color": spec.stops[i][1] }));
        defs.appendChild(grad);
        svg.appendChild(defs);
        svg.appendChild(sty.mkSvg(doc, "rect", { x: "1", y: "1", width: String(rw), height: String(rh), rx: rStr, ry: rStr, stroke: spec.track, "stroke-width": "0.9" }));
        var prog = sty.mkSvg(doc, "rect", { x: "1", y: "1", width: String(rw), height: String(rh), rx: rStr, ry: rStr, pathLength: "1", stroke: "url(#ag-pp-ring-grad)", "stroke-width": "1.4", "stroke-linecap": "round", "stroke-dasharray": "1" });
        svg.appendChild(prog);
        wrap.appendChild(svg);
        doc.body.appendChild(wrap);
        var reduced = Boolean(sty && isFn(sty.isReducedMotion) && sty.isReducedMotion(doc, rt));
        var cRaf = rt && isFn(rt.cancelAnimationFrame) ? rt.cancelAnimationFrame.bind(rt) : null;
        var stopped = false, anim = null;
        var handle = {
          el: wrap,
          raf: 0,
          anim: null,
          stop: function() {
            stopped = true;
            if (anim) {
              try {
                if (isFn(anim.cancel)) anim.cancel();
              } catch (e2) {
              }
              anim = null;
              handle.anim = null;
            }
            if (handle.raf && cRaf) cRaf(handle.raf);
            handle.raf = 0;
          },
          remove: function() {
            handle.stop();
            sty.safeRemove(wrap);
          }
        };
        if (reduced) {
          prog.setAttribute("stroke-dashoffset", "0");
          prog.setAttribute("opacity", "0.78");
          return handle;
        }
        prog.setAttribute("stroke-dashoffset", "1");
        var remainMs = Math.max(80, (Number(holdOpenDelayMs) || 420) - (Number(holdRingDelayMs) || 110));
        if (isFn(prog.animate)) {
          try {
            anim = prog.animate([{ strokeDashoffset: "1" }, { strokeDashoffset: "0" }], { duration: remainMs, easing: "linear", fill: "forwards" });
          } catch (e3) {
            anim = null;
          }
          if (anim) {
            handle.anim = anim;
            return handle;
          }
        }
        var nowMs = function() {
          return rt && rt.performance && isFn(rt.performance.now) ? rt.performance.now() : Date.now();
        };
        var startMs = nowMs();
        var step = function() {
          handle.raf = 0;
          if (stopped || doc && doc.hidden || wrap.isConnected === false) return;
          var p = Math.max(0, Math.min(1, (nowMs() - startMs) / remainMs));
          prog.setAttribute("stroke-dashoffset", p >= 1 ? "0" : (1 - p).toFixed(4));
          if (p < 1 && reqRaf) handle.raf = reqRaf(step);
        };
        if (reqRaf) handle.raf = reqRaf(step);
        else prog.setAttribute("stroke-dashoffset", "0");
        return handle;
      }
      function inferOrchBadge(ctx, rawLbl, cat, br, slotByZ, comZ) {
        var cs = [];
        if (ctx && ctx.orchestratorPick && ctx.orchestratorPick.model) cs.push(ctx.orchestratorPick.model);
        var pm = rawLbl ? /\(([^)]+)\)/.exec(String(rawLbl)) : null;
        if (pm && pm[1]) {
          cs.push("Gemini 4 " + pm[1].trim());
          cs.push(pm[1].trim());
        }
        if (ctx && ctx.orchestratorDefaultPlanner) cs.push(ctx.orchestratorDefaultPlanner);
        for (var i = 0; i < cs.length; i += 1) {
          var p = cat.parseElementModelLabel(cs[i]);
          if (p) return br.formatOrchElementCompactBadge(p.slotZ, slotByZ.get(p.slotZ));
          var rs = typeof cs[i] === "string" ? cs[i] : String(cs[i].label || cs[i].modelId || "");
          if (/\b(?:opus|sonnet|haiku|claude|flash|gpt|codex)\b/i.test(rs)) return br.formatOrchAuxCompactBadge(rs, rs);
        }
        return comZ !== null ? br.formatOrchElementCompactBadge(comZ, slotByZ.get(comZ)) : "0\xB76C";
      }
      function resolveBadge(btn, env) {
        if (!btn) return null;
        var rt = env.rt, doc = env.doc, cat = env.cat, br = env.br, vw = env.vw, olb = env.olb;
        var slotByZ = env.slotByZ, exclRe = env.exclRe;
        var ctx = br.readHostModelContext(btn, rt, doc), sel = ctx && ctx.selectedModel;
        var cln = br.readCleanButtonLabel(btn, false), cLbl = sel && typeof sel.label === "string" ? sel.label.trim() : "";
        var getLive = function() {
          return olb && isFn(olb.resolveLiveOrchBadge) ? olb.resolveLiveOrchBadge(btn, { doc, root: rt, catalog: cat, hostBridge: br, slotByZ }) : null;
        };
        var comAux = env.getComAux ? env.getComAux(btn) : null;
        if (comAux) {
          var mBtn = cln && cln === comAux.label;
          var mCtx = (!cln || cln === cLbl) && cLbl && cLbl === comAux.label;
          if (mBtn || mCtx) {
            var lv0 = comAux.id === "orchestrator" ? getLive() : null;
            return {
              kind: "aux",
              auxId: comAux.id,
              shortLabel: lv0 ? lv0.shortLabel : comAux.shortLabel,
              miniKey: lv0 ? lv0.miniKey : comAux.miniKey || "fallback",
              liveModel: lv0 ? lv0.liveModel : ""
            };
          }
          if (!env.isOpen() && (cln || cLbl) && env.clearComAux) env.clearComAux(btn);
        }
        var mkAux = function(raw, mid) {
          var ah2 = vw.classifyDirectAuxBadge(raw, mid, function() {
            return inferOrchBadge(ctx, raw, cat, br, slotByZ, env.getComZ ? env.getComZ(btn) : null);
          });
          if (ah2 && ah2.auxId === "orchestrator") {
            var lv = getLive();
            if (lv) {
              ah2.shortLabel = lv.shortLabel;
              ah2.miniKey = lv.miniKey;
              ah2.liveModel = lv.liveModel || "";
            } else ah2.liveModel = "";
          }
          return ah2;
        };
        if (cln) {
          if (!exclRe.test(cln)) {
            var dir = cat.parseElementModelLabel(cln) || (sel && sel.modelId ? cat.parseElementModelLabel({ label: cln, modelId: sel.modelId }) : null);
            if (dir) return { kind: "element", slotZ: dir.slotZ, symbol: dir.symbol };
          }
          var ah = mkAux(cln, sel && typeof sel.modelId === "string" && (!cLbl || cLbl === cln) ? sel.modelId : "");
          return ah || null;
        }
        if (sel) {
          var fp = cat.parseElementModelLabel(sel);
          return fp ? { kind: "element", slotZ: fp.slotZ, symbol: fp.symbol } : mkAux(sel.label, sel.modelId);
        }
        return null;
      }
      function syncMiniKeycapOnButton(btn, prof, env) {
        if (!btn || !env.doc) return;
        var doc = env.doc, sty = env.sty, vw = env.vw, cat = env.cat;
        var ex = btn.querySelector ? btn.querySelector(".ag-pp-mini-keycap") : null;
        var d = resolveBadge(btn, env);
        if (!d) {
          if (ex) sty.safeRemove(ex);
          return;
        }
        var isA = d.kind === "aux", zT = isA ? "" : String(d.slotZ), sT = isA ? d.shortLabel : d.symbol;
        var lm = isA && d.liveModel ? String(d.liveModel) : "";
        var col = cat.resolveThemeNativeMiniBadgeColors(isA ? d.miniKey : d.slotZ, prof);
        var sig = (isA ? "aux:" + d.auxId + ":" + sT + ":" + (d.miniKey || "") + ":" + lm : d.slotZ + ":" + d.symbol) + ":" + prof.id + ":" + prof.accent + ":" + (prof.isMono ? "1" : "0");
        var b = ex || sty.markPeriodicOwnedRoot(sty.mkEl(doc, "span", "ag-pp-mini-keycap"));
        if (!ex) {
          b.setAttribute("aria-hidden", "true");
          b.appendChild(sty.mkEl(doc, "span", "ag-pp-mk-z", zT));
          b.appendChild(sty.mkEl(doc, "span", "ag-pp-mk-sym", sT));
        }
        vw.placeMiniBadge(btn, b);
        if (b.getAttribute("data-sig") !== sig) {
          b.setAttribute("data-sig", sig);
          var zn = b.querySelector ? b.querySelector(".ag-pp-mk-z") : b.firstChild;
          var sn = b.querySelector ? b.querySelector(".ag-pp-mk-sym") : b.children && b.children[1];
          if (zn && zn.textContent !== zT) zn.textContent = zT;
          if (sn && sn.textContent !== sT) sn.textContent = sT;
          if (isA) {
            b.removeAttribute("data-z");
            b.setAttribute("data-aux-id", d.auxId);
            if (lm) b.setAttribute("data-live-model", lm);
            else b.removeAttribute("data-live-model");
          } else {
            b.removeAttribute("data-aux-id");
            b.removeAttribute("data-live-model");
            b.setAttribute("data-z", String(d.slotZ));
          }
          b.setAttribute("data-symbol", sT);
          sty.setStyleVar(b, "--mk-bg", col.bg);
          sty.setStyleVar(b, "--mk-fg", col.fg);
          sty.setStyleVar(b, "--mk-border", col.border);
        }
      }
      function buildOrchestratorRegistry(ctx, cat) {
        var az = /* @__PURE__ */ new Set(), aa = /* @__PURE__ */ new Set(), pz = /* @__PURE__ */ new Map(), pa = /* @__PURE__ */ new Map(), lbs = cat && cat.EFFORT_LABELS || {};
        var rec = function(raw, fe) {
          if (!raw) return;
          var o = typeof raw === "string" ? { label: raw, value: raw } : raw;
          if (!o || typeof o.label !== "string" || !o.label.trim()) return;
          var pe = cat.parseElementModelLabel(o);
          if (pe) {
            az.add(pe.slotZ);
            var ec = fe ? cat.normalizeEnEffortWord(fe) : pe.effort || "high";
            if (!lbs[ec]) ec = "high";
            var zm = pz.get(pe.slotZ) || /* @__PURE__ */ new Map();
            pz.set(pe.slotZ, zm);
            if (!zm.has(ec)) zm.set(ec, o);
            return;
          }
          var c = cat.classifyNonElementOption(o, fe);
          if (c && c.groupKey && c.groupKey !== "orchestrator") {
            aa.add(c.groupKey);
            var am = pa.get(c.groupKey) || /* @__PURE__ */ new Map();
            pa.set(c.groupKey, am);
            if (!am.has(c.variantEffort || "high")) am.set(c.variantEffort || "high", o);
          }
        };
        if (ctx && Array.isArray(ctx.orchestratorPlanners)) for (var i = 0; i < ctx.orchestratorPlanners.length; i += 1) rec(ctx.orchestratorPlanners[i], "");
        if (ctx && ctx.orchestratorPlannerIndex instanceof Map) ctx.orchestratorPlannerIndex.forEach(function(m) {
          if (m instanceof Map) m.forEach(function(o, k) {
            rec(o, String(k || ""));
          });
        });
        if (!az.size && !aa.size) {
          az.add(6);
          az.add(10);
          az.add(18);
          aa.add("claude-opus");
        }
        return { allowedZSet: az, allowedAuxIdSet: aa, plannerByZ: pz, plannerByAuxId: pa };
      }
      function mergeOrderedLevels(base, pMap, cat) {
        var ord = cat && cat.EFFORT_ORDER || ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
        var lbs = cat && cat.EFFORT_LABELS || {}, byE = /* @__PURE__ */ new Map(), out = [];
        for (var i = 0; Array.isArray(base) && i < base.length; i += 1) if (base[i] && base[i].effort) byE.set(base[i].effort, Object.assign({}, base[i]));
        if (pMap instanceof Map) pMap.forEach(function(o, e) {
          if (!byE.has(e)) byE.set(e, { effort: e, label: lbs[e] || e, option: o, modelOption: o });
        });
        for (var k = 0; k < ord.length; k += 1) if (byE.has(ord[k])) out.push(byE.get(ord[k]));
        byE.forEach(function(lv, k2) {
          if (ord.indexOf(k2) === -1) out.push(lv);
        });
        return out;
      }
      return {
        isFn,
        normTarget,
        stopEv,
        isConn,
        isIn,
        isEditable,
        mkSynthEvent,
        isNativeMenuOpen,
        resolveHost,
        resolveHoldRingStops,
        spawnHoldRing,
        inferOrchBadge,
        resolveBadge,
        syncMiniKeycapOnButton,
        buildOrchestratorRegistry,
        mergeOrderedLevels
      };
    });
  }
});

// src/theme/client/runtime/periodic-upstream/periodic-2d-picker.cjs
var require_periodic_2d_picker = __commonJS({
  "src/theme/client/runtime/periodic-upstream/periodic-2d-picker.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") module2.exports = api;
      if (root && typeof root === "object") {
        root.__agPeriodic2dPicker = api;
        root.__agPrismPeriodicPickerFactory = api;
      }
      if (typeof globalThis === "object" && globalThis) {
        globalThis.__agPeriodic2dPicker = api;
        globalThis.__agPrismPeriodicPickerFactory = api;
      }
      if (typeof window === "object" && window) {
        window.__agPeriodic2dPicker = api;
        window.__agPrismPeriodicPickerFactory = api;
      }
    })(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports, function() {
      "use strict";
      var HOLD_RING_MS = 110, HOLD_OPEN_MS = 420, HOLD_DRIFT_SQ = 144;
      var SUP_CLICK_MS = 650, SUP_TRAIL_MS = 260, SHORT_VP_H = 360, NARROW_W = 620, XS_W = 480, LOCK_GUARD_MS = 280;
      var THEME_ATTRS = ["data-ag-cs-palette", "data-ag-cs-theme", "data-theme", "data-ag-cs-light-preset", "data-ag-cs-accent", "data-ag-cs-corners", "data-ag-cs-motion", "data-ag-cs-perf-mode", "data-ag-cs-ignore-rm", "data-ag-cs-effort-memory", "data-ag-cs-lang", "class"];
      function resolveSibling(rt, key, reqPath) {
        var hs = [rt, typeof globalThis === "object" ? globalThis : null, typeof window === "object" ? window : null];
        for (var i = 0; i < hs.length; i += 1) if (hs[i] && typeof hs[i][key] === "object" && hs[i][key]) return hs[i][key];
        if (typeof require === "function" && reqPath) {
          try {
            var m = require(reqPath);
            if (m && typeof m === "object") return m;
          } catch (e) {
          }
        }
        return null;
      }
      var defCat = resolveSibling(null, "__agPeriodicModelCatalog", "./model-catalog.js") || {};
      var defBr = resolveSibling(null, "__agPeriodicHostBridge", "./host-bridge.js") || {};
      var defOrch = resolveSibling(null, "__agPeriodicOrchLiveBadge", "./orch-live-badge.js");
      var defSty = resolveSibling(null, "__agPeriodic2dStyle", "./periodic-2d-style.js") || {};
      var defView = resolveSibling(null, "__agPeriodic2dView", "./periodic-2d-view.js") || {};
      var defSync = defView && defView.__sync || resolveSibling(null, "__agPeriodic2dSync", "./periodic-2d-sync.js") || {};
      function mountPeriodicPicker(options) {
        var opts = options && typeof options === "object" ? options : {};
        var rt = opts.root || (typeof window !== "undefined" ? window : globalThis);
        var doc = opts.doc || rt && rt.document || (typeof document !== "undefined" ? document : null);
        var cat = resolveSibling(rt, "__agPeriodicModelCatalog", "./model-catalog.js") || defCat;
        var br = opts.hostBridge || resolveSibling(rt, "__agPeriodicHostBridge", "./host-bridge.js") || defBr;
        var olb = resolveSibling(rt, "__agPeriodicOrchLiveBadge", "./orch-live-badge.js") || defOrch;
        var sty = resolveSibling(rt, "__agPeriodic2dStyle", "./periodic-2d-style.js") || defSty;
        var vw = resolveSibling(rt, "__agPeriodic2dView", "./periodic-2d-view.js") || defView;
        var sy = vw && vw.__sync || resolveSibling(rt, "__agPeriodic2dSync", "./periodic-2d-sync.js") || defSync;
        var isFn = sy.isFn || function(v) {
          return typeof v === "function";
        };
        var SLOT_BY_Z = cat.SLOT_BY_Z || /* @__PURE__ */ new Map(), EXCL_RE = cat.EXCLUDED_FAMILY_RE || br.EXCLUDED_FAMILY_RE;
        var setT = rt && isFn(rt.setTimeout) ? rt.setTimeout.bind(rt) : setTimeout;
        var clrT = rt && isFn(rt.clearTimeout) ? rt.clearTimeout.bind(rt) : clearTimeout;
        var setI = rt && isFn(rt.setInterval) ? rt.setInterval.bind(rt) : typeof setInterval === "function" ? setInterval : null;
        var clrI = rt && isFn(rt.clearInterval) ? rt.clearInterval.bind(rt) : typeof clearInterval === "function" ? clearInterval : null;
        var reqRaf = rt && isFn(rt.requestAnimationFrame) ? rt.requestAnimationFrame.bind(rt) : null;
        var cRaf = rt && isFn(rt.cancelAnimationFrame) ? rt.cancelAnimationFrame.bind(rt) : null;
        if (rt && rt.__agPrismPeriodicPicker && isFn(rt.__agPrismPeriodicPicker.destroy)) {
          try {
            rt.__agPrismPeriodicPicker.destroy();
          } catch (e) {
          }
        }
        if (opts.mode === "off") {
          if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc);
          if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
          if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, false);
          var offApi = {
            __prismPickerMode: "standard",
            destroy: function() {
              if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc);
            },
            getStatus: function() {
              return { status: "off", mode: "off", pickerVariant: "standard", rendererMode: "2d-dom", open: false, orchLatched: false, motionTier: "off" };
            },
            setMode: function(m) {
              return m === "on" ? mountPeriodicPicker({ root: rt, doc, mode: "on", effortMemory: opts.effortMemory }) : offApi;
            },
            open: function() {
              return false;
            },
            close: function() {
            },
            isOpen: function() {
              return false;
            },
            syncBadges: function() {
            },
            onHostTriggerChanged: function() {
            }
          };
          return offApi;
        }
        var curMode = "on", dead = false, view = null, closingView = null, closeTm = 0, anchorBtn = null, hostCtx = null;
        var fullEls = [], fullByZ = /* @__PURE__ */ new Map(), fullAux = [], effAux = [];
        var availEls = [], availByZ = /* @__PURE__ */ new Map(), orchReg = null, orchOn = false;
        var selZ = null, selAux = null, hovZ = null, hovAux = null;
        var effByZ = /* @__PURE__ */ new Map(), effByAux = /* @__PURE__ */ new Map(), comZ = null, comAuxBadge = null, telemetry = null;
        var hold = null, ringOn = false, replaying = false, pendLpBtn = null;
        var supMs = 0, supBtn = null, trailMs = 0, trailBtn = null;
        var badgeTm = 0, lockTm = 0, resizeRaf = 0, pendOpenOff = null, pendVerifyTm = 0;
        var themeObs = null, liveModelMgr = null, rmMql = null, rmHandler = null;
        var cachedW = rt && Number(rt.innerWidth) || 1024, cachedH = rt && Number(rt.innerHeight) || 800;
        var dLs = [], rLs = [];
        function onD(t, fn, cap) {
          if (doc && doc.addEventListener) {
            doc.addEventListener(t, fn, Boolean(cap));
            dLs.push([t, fn, Boolean(cap)]);
          }
        }
        function onR(t, fn, cap) {
          if (rt && rt.addEventListener) {
            rt.addEventListener(t, fn, Boolean(cap));
            rLs.push([t, fn, Boolean(cap)]);
          }
        }
        function unbind() {
          for (var i = 0; i < dLs.length; i += 1) if (doc && doc.removeEventListener) doc.removeEventListener(dLs[i][0], dLs[i][1], dLs[i][2]);
          for (var j = 0; j < rLs.length; j += 1) if (rt && rt.removeEventListener) rt.removeEventListener(rLs[j][0], rLs[j][1], rLs[j][2]);
          dLs.length = 0;
          rLs.length = 0;
        }
        function isLock(b) {
          return isFn(br.isModelTriggerLocked) && Boolean(br.isModelTriggerLocked(b, doc));
        }
        function effMemOpts() {
          var v = opts.effortMemory;
          if (v === void 0) {
            try {
              v = doc && doc.documentElement && isFn(doc.documentElement.getAttribute) ? doc.documentElement.getAttribute("data-ag-cs-effort-memory") : void 0;
            } catch (e) {
              v = void 0;
            }
          }
          return { effortMemory: v };
        }
        function syncHost() {
          try {
            if (rt && rt.__agPrism && isFn(rt.__agPrism.sync)) rt.__agPrism.sync();
          } catch (e) {
          }
          try {
            if (rt && rt.__agCodexEffortSliderInstance && isFn(rt.__agCodexEffortSliderInstance.rescan)) rt.__agCodexEffortSliderInstance.rescan();
          } catch (e2) {
          }
        }
        function syncRim() {
          try {
            if (rt && isFn(rt.__agPrismRimSync)) rt.__agPrismRimSync();
          } catch (e) {
          }
          syncHost();
        }
        function curMotionTier() {
          return isFn(sty.resolveEffectiveMotion) ? sty.resolveEffectiveMotion(doc, rt) : "standard";
        }
        function closeDelayMs(tier) {
          return tier === "subtle" ? 120 : tier === "ultra" ? 210 : 175;
        }
        function cancelResizeRaf() {
          if (resizeRaf && cRaf) cRaf(resizeRaf);
          resizeRaf = 0;
        }
        function flushClosing() {
          if (closeTm) {
            clrT(closeTm);
            closeTm = 0;
          }
          if (closingView) {
            closingView.destroy();
            closingView = null;
          }
        }
        function readDims(hostNode) {
          var rw = rt && Number(rt.innerWidth) || 1024;
          var pw = hostNode && Number(hostNode.clientWidth) || rw;
          cachedW = Math.min(rw, pw > 0 ? pw : rw);
          cachedH = rt && Number(rt.innerHeight) || 800;
        }
        var badgeStore = olb && isFn(olb.createTriggerBadgeStore) ? olb.createTriggerBadgeStore({ readCtx: br.readHostModelContext, root: rt, doc }) : null;
        var badgeEnv = {
          rt,
          doc,
          cat,
          br,
          vw,
          sty,
          olb,
          slotByZ: SLOT_BY_Z,
          exclRe: EXCL_RE,
          getComZ: function(b) {
            return badgeStore ? badgeStore.getZ(b || anchorBtn) : comZ;
          },
          getComAux: function(b) {
            return badgeStore ? badgeStore.getAux(b || anchorBtn) : comAuxBadge;
          },
          clearComAux: function(b) {
            if (badgeStore) badgeStore.clearAux(b || anchorBtn);
            else comAuxBadge = null;
          },
          isOpen: function() {
            return Boolean(view && !dead);
          }
        };
        function inferOrchBadge(ctx, rawLbl) {
          var z = badgeStore ? badgeStore.getZ(anchorBtn) : comZ;
          return sy.inferOrchBadge(ctx, rawLbl, cat, br, SLOT_BY_Z, z);
        }
        function recomputeAvail() {
          var reg = orchReg || sy.buildOrchestratorRegistry(hostCtx, cat);
          if (!orchOn) {
            availEls = fullEls.slice();
            availByZ = new Map(fullByZ);
            effAux = fullAux.map(function(s) {
              return Object.assign({}, s, { available: Boolean(s.available), orchLocked: false, levels: (s.levels || []).slice() });
            });
            return;
          }
          availEls = [];
          availByZ = /* @__PURE__ */ new Map();
          for (var i = 0; i < fullEls.length; i += 1) {
            var e = fullEls[i];
            if (!reg.allowedZSet.has(e.slotZ)) continue;
            var cl = Object.assign({}, e, { levels: sy.mergeOrderedLevels(e.levels, reg.plannerByZ.get(e.slotZ), cat) });
            availEls.push(cl);
            availByZ.set(e.slotZ, cl);
          }
          effAux = fullAux.map(function(s) {
            if (s.id === "orchestrator") return Object.assign({}, s, { available: Boolean(s.available), orchLocked: false, levels: [] });
            var ok = Boolean(s.available && reg.allowedAuxIdSet.has(s.id));
            return Object.assign({}, s, { available: ok, orchLocked: Boolean(s.available && !ok), levels: ok ? sy.mergeOrderedLevels(s.levels, reg.plannerByAuxId.get(s.id), cat) : (s.levels || []).slice() });
          });
        }
        function ensureOrchSel() {
          if (selZ !== null && availByZ.has(selZ)) return;
          if (selAux !== null && effAux[selAux] && effAux[selAux].id !== "orchestrator" && effAux[selAux].available) return;
          selAux = null;
          if (availByZ.has(6)) {
            selZ = 6;
            return;
          }
          if (availEls.length) {
            selZ = availEls[0].slotZ;
            return;
          }
          selZ = null;
          for (var i = 0; i < effAux.length; i += 1) if (effAux[i] && effAux[i].id !== "orchestrator" && effAux[i].available) {
            selAux = i;
            return;
          }
        }
        function scheduleBadgeSync(delayMs, refreshOpen) {
          if (dead || curMode === "off") return;
          if (refreshOpen) {
            if (badgeTm) clrT(badgeTm);
            badgeTm = setT(function() {
              badgeTm = 0;
              if (!dead && curMode === "on") {
                syncBadges();
                if (view) {
                  hydrate(anchorBtn);
                  syncView();
                }
              }
            }, Math.max(16, Number(delayMs) || 40));
            return;
          }
          if (badgeTm) return;
          badgeTm = setT(function() {
            badgeTm = 0;
            if (!dead && curMode === "on") syncBadges();
          }, Math.max(16, Number(delayMs) || 40));
        }
        function syncBadges() {
          if (dead || curMode === "off" || !doc) return;
          sty.ensureStyles(doc);
          var prof = sty.resolvePrismThemeProfile(doc, rt), btns = br.collectVisibleModelTriggerButtons(doc);
          if (anchorBtn && sy.isConn(doc, anchorBtn) && btns.indexOf(anchorBtn) === -1 && (!isFn(br.isInsideExcludedZone) || !br.isInsideExcludedZone(anchorBtn))) {
            btns.push(anchorBtn);
          }
          for (var i = 0; i < btns.length; i += 1) sy.syncMiniKeycapOnButton(btns[i], prof, badgeEnv);
          if (!liveModelMgr && olb && isFn(olb.createLiveModelObserverManager)) {
            liveModelMgr = olb.createLiveModelObserverManager({
              doc,
              root: rt,
              hostBridge: br,
              isNodeConnectedToDoc: sy.isConn,
              setTimer: setT,
              clearTimer: clrT,
              isActive: function() {
                return !dead && curMode === "on";
              },
              scheduleBadgeSync
            });
          }
          if (liveModelMgr) liveModelMgr.ensure(btns);
        }
        function hydrate(btn) {
          hostCtx = br.readHostModelContext(btn, rt, doc);
          var mOpts = hostCtx && Array.isArray(hostCtx.modelOptions) ? hostCtx.modelOptions : [];
          var eIdx = hostCtx ? hostCtx.effortIndex : null;
          var hasOpts = mOpts.length > 0 || eIdx instanceof Map && eIdx.size > 0;
          var lang = vw.resolveLocale(doc, rt);
          var mEl = hasOpts ? cat.matchGoogleElementModels(mOpts, eIdx) : [];
          fullEls = mEl.slice();
          fullByZ = mEl.byZ || /* @__PURE__ */ new Map();
          var mAux = hasOpts ? cat.matchHostAuxModels(mOpts, eIdx, hostCtx && hostCtx.orchestratorPlanners, { zh: lang === "zh-CN" || lang === "zh-TW" }) : [];
          fullAux = (Array.isArray(mAux.allAuxModels) ? mAux.allAuxModels : []).filter(function(s) {
            return s && s.available && s.id && String(s.id).indexOf("blind-") !== 0;
          });
          orchReg = sy.buildOrchestratorRegistry(hostCtx, cat);
          var hasOrch = fullAux.some(function(s) {
            return s.id === "orchestrator" && s.available;
          });
          var selOpt = hostCtx && hostCtx.selectedModel, cln = btn ? br.readCleanButtonLabel(btn, false) : "";
          var probe = selOpt || (cln ? { label: cln } : null);
          orchOn = Boolean(hasOrch && probe && /orchestrator|编排|调度器/i.test(String(probe.label || "") + " " + String(probe.modelId || "")));
          recomputeAvail();
          selZ = null;
          selAux = null;
          var matchTarget = function(obj) {
            var p = cat.parseElementModelLabel(obj);
            if (p && availByZ.has(p.slotZ)) {
              selZ = p.slotZ;
              if (p.effort) effByZ.set(p.slotZ, p.effort);
              return;
            }
            var c = cat.classifyNonElementOption(obj, "");
            for (var i = 0; i < effAux.length; i += 1) {
              if (effAux[i].id !== "orchestrator" && effAux[i].available && effAux[i].id === c.groupKey) {
                selAux = i;
                if (c.variantEffort) effByAux.set(i, c.variantEffort);
                return;
              }
            }
          };
          if (orchOn) {
            var pm = hostCtx && hostCtx.orchestratorPick && hostCtx.orchestratorPick.model;
            if (pm) matchTarget(pm);
            ensureOrchSel();
          } else if (probe) matchTarget(probe);
          if (selZ === null && selAux === null) {
            if (availByZ.has(6)) selZ = 6;
            else if (availEls.length) selZ = availEls[0].slotZ;
            else {
              for (var k = 0; k < effAux.length; k += 1) if (effAux[k].id !== "orchestrator" && effAux[k].available) {
                selAux = k;
                break;
              }
            }
          }
          telemetry = isFn(br.readHostContextTelemetry) ? br.readHostContextTelemetry(doc, rt, { anchorBtn: btn }) : null;
        }
        function commit() {
          var prevZ = badgeStore ? badgeStore.getZ(anchorBtn) : comZ;
          var prevAux = badgeStore ? badgeStore.getAux(anchorBtn) : comAuxBadge;
          var r = br.syncHostWithActiveState({
            doc,
            root: rt,
            activeHostCtx: hostCtx,
            orchLatched: orchOn,
            selectedZ: selZ,
            selectedAuxIndex: selAux,
            availableByZ: availByZ,
            auxSlots: effAux,
            fullAuxSlots: fullAux,
            activeEffortByZ: effByZ,
            activeEffortByAux: effByAux,
            orchRegistry: orchReg,
            slotByZ: SLOT_BY_Z,
            activeCommittedElementZ: prevZ,
            activeCommittedAuxBadge: prevAux,
            inferOrchCompactBadgeFromHost: inferOrchBadge,
            anchorBtn,
            onAfterCommit: syncBadges,
            effortMemory: effMemOpts().effortMemory
          });
          if (r) {
            comZ = r.activeCommittedElementZ;
            comAuxBadge = r.activeCommittedAuxBadge;
            if (badgeStore) badgeStore.set(anchorBtn, comZ, comAuxBadge, br.collectVisibleModelTriggerButtons(doc));
          }
          syncBadges();
          syncHost();
        }
        function syncView() {
          if (!view || dead) return;
          view.sync({
            lang: vw.resolveLocale(doc, rt),
            profile: sty.resolvePrismThemeProfile(doc, rt),
            motionTier: curMotionTier(),
            availableByZ: availByZ,
            fullAvailableByZ: fullByZ,
            effectiveAuxAll: effAux,
            orchLatched: orchOn,
            selectedZ: selZ,
            selectedAuxIndex: selAux,
            hoveredZ: hovZ,
            hoveredAuxIndex: hovAux,
            telemetry,
            compactTier: cachedW < XS_W ? "xs" : cachedW < NARROW_W ? "narrow" : "wide",
            shortViewport: cachedH < SHORT_VP_H,
            getEffortForZ: function(z, e) {
              var lv = br.resolveLevelForElement(e, "", effByZ.get(z) || "", br.getRememberedEffort(rt, doc, e.baseName || e.name, orchOn, effMemOpts()));
              return lv ? lv.effort : "";
            },
            getEffortForAux: function(idx, s) {
              var lv = br.resolveLevelForAuxSlot(s, "", effByAux.get(idx) || "", br.getRememberedEffort(rt, doc, s.title || s.shortLabel, orchOn, effMemOpts()));
              return lv ? lv.effort : "";
            },
            resolveAuxCode: br.resolveAuxTwoLetterBadgeCode,
            formatOrchElBadge: function(z) {
              return br.formatOrchElementCompactBadge(z, SLOT_BY_Z.get(z));
            },
            formatOrchAuxBadge: br.formatOrchAuxCompactBadge
          });
        }
        function onElClick(z) {
          if (dead || !view || isLock(anchorBtn)) {
            if (isLock(anchorBtn)) close();
            return;
          }
          if (!availByZ.has(z)) return;
          if (selZ === z && selAux === null) {
            close();
            return;
          }
          selZ = z;
          selAux = null;
          hovZ = null;
          hovAux = null;
          commit();
          syncView();
          if (view && view.triggerSelectFx) view.triggerSelectFx("cell", z);
        }
        function onAuxClick(idx) {
          if (dead || !view || isLock(anchorBtn)) {
            if (isLock(anchorBtn)) close();
            return;
          }
          var s = effAux[idx];
          if (!s) return;
          if (s.id === "orchestrator") {
            if (!s.available) return;
            orchOn = !orchOn;
            recomputeAvail();
            if (orchOn) ensureOrchSel();
            commit();
            syncView();
            if (view && view.triggerSelectFx) view.triggerSelectFx("aux", idx);
            return;
          }
          if (!s.available || s.orchLocked) return;
          if (selAux === idx && selZ === null) {
            close();
            return;
          }
          selAux = idx;
          selZ = null;
          hovZ = null;
          hovAux = null;
          commit();
          syncView();
          if (view && view.triggerSelectFx) view.triggerSelectFx("aux", idx);
        }
        function onEffClick(code) {
          if (dead || !view || isLock(anchorBtn)) return;
          var norm = br.normalizeEffortToken(code);
          if (!norm) return;
          var tZ = hovZ !== null && availByZ.has(hovZ) ? hovZ : selZ;
          var tA = hovAux !== null && effAux[hovAux] && effAux[hovAux].available && effAux[hovAux].id !== "orchestrator" ? hovAux : selAux;
          if (tZ !== null && availByZ.has(tZ) && hovAux === null) {
            selZ = tZ;
            selAux = null;
            effByZ.set(tZ, norm);
            var e = availByZ.get(tZ);
            br.writeSharedEffortMemory(rt, doc, e.baseName || e.name, norm, orchOn, effMemOpts());
            commit();
            syncView();
          } else if (tA !== null && effAux[tA] && effAux[tA].available && effAux[tA].id !== "orchestrator") {
            selAux = tA;
            selZ = null;
            effByAux.set(tA, norm);
            var s = effAux[tA];
            br.writeSharedEffortMemory(rt, doc, s.title || s.shortLabel, norm, orchOn, effMemOpts());
            commit();
            syncView();
          }
        }
        function stopLock() {
          if (lockTm && clrI) {
            clrI(lockTm);
            lockTm = 0;
          }
        }
        function open(btn) {
          if (dead || curMode === "off" || !doc) return false;
          var trig = btn || br.findFallbackModelTrigger(doc);
          if (isLock(trig)) return false;
          anchorBtn = trig || null;
          sty.ensureStyles(doc);
          hydrate(anchorBtn);
          hovZ = null;
          hovAux = null;
          var reviving = Boolean(!view && closingView && sy.isConn(doc, closingView.rootEl));
          if (reviving) {
            if (closeTm) {
              clrT(closeTm);
              closeTm = 0;
            }
            view = closingView;
            closingView = null;
          } else {
            flushClosing();
            if (!view) {
              view = vw.createPeriodic2dView({
                doc,
                root: rt,
                catalog: cat,
                styleApi: sty,
                callbacks: {
                  onElementHover: function(z) {
                    if (hovZ !== z || hovAux !== null) {
                      hovZ = z;
                      hovAux = null;
                      syncView();
                    }
                  },
                  onAuxHover: function(i) {
                    if (hovAux !== i || hovZ !== null) {
                      hovAux = i;
                      hovZ = null;
                      syncView();
                    }
                  },
                  onHoverClear: function() {
                    if (hovZ !== null || hovAux !== null) {
                      hovZ = null;
                      hovAux = null;
                      syncView();
                    }
                  },
                  onElementClick: onElClick,
                  onAuxClick,
                  onEffortClick: onEffClick,
                  onClose: close
                }
              });
            }
          }
          var m = sy.resolveHost(doc, br, anchorBtn);
          if (!m.host) return false;
          readDims(m.host);
          var freshMount = view.rootEl.parentNode !== m.host;
          view.rootEl.setAttribute("data-in-flow", m.inFlow ? "1" : "0");
          view.rootEl.removeAttribute("data-closing");
          if (view.setPrismReflect) view.setPrismReflect(true);
          syncView();
          view.rootEl.setAttribute("data-open", "1");
          if (freshMount) m.host.appendChild(view.rootEl);
          if (!reviving && view.triggerEnterFx) view.triggerEnterFx();
          if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, true);
          if (br.dismissNativeHostMenu) br.dismissNativeHostMenu(hostCtx, doc);
          stopLock();
          if (setI) lockTm = setI(function() {
            if (dead || !view) stopLock();
            else if (isLock(anchorBtn)) close(true);
          }, LOCK_GUARD_MS);
          syncRim();
          return true;
        }
        function close(immediate) {
          stopLock();
          cancelResizeRaf();
          hovZ = null;
          hovAux = null;
          if (view) {
            var mTier = curMotionTier();
            if (view.setPrismReflect) view.setPrismReflect(false);
            if (immediate || dead || mTier === "off") {
              flushClosing();
              view.destroy();
              view = null;
            } else {
              flushClosing();
              closingView = view;
              view = null;
              if (closingView.stopFx) closingView.stopFx();
              closingView.rootEl.setAttribute("data-closing", "1");
              closingView.rootEl.setAttribute("data-open", "0");
              closeTm = setT(flushClosing, closeDelayMs(mTier));
            }
          } else if (immediate) flushClosing();
          if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, false);
          if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, anchorBtn, false);
          syncRim();
        }
        function cancelHold(willOpen) {
          var p = hold, chk = ringOn || Boolean(p && p.ring);
          if (p) {
            if (p.rTm) clrT(p.rTm);
            if (p.oTm) clrT(p.oTm);
            if (p.ring) {
              if (isFn(p.ring.remove)) p.ring.remove();
              else {
                if (p.ring.raf && cRaf) cRaf(p.ring.raf);
                if (p.ring.el) sty.safeRemove(p.ring.el);
              }
            }
            hold = null;
          }
          ringOn = false;
          if (chk && doc && doc.querySelectorAll) {
            var rs = doc.querySelectorAll(".ag-pp-hold-ring");
            for (var i = 0; i < rs.length; i += 1) sty.safeRemove(rs[i]);
          }
          if (p) {
            if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
            if (!willOpen && !view && br.suppressNativeTooltip) br.suppressNativeTooltip(doc, p.btn, false);
          }
        }
        function armSup(b) {
          supMs = Date.now() + SUP_CLICK_MS;
          supBtn = b || null;
        }
        function armTrail(b) {
          trailBtn = b || null;
          trailMs = Date.now() + SUP_TRAIL_MS;
        }
        function replayNativeClick(btn, meta) {
          if (!btn || !isFn(btn.dispatchEvent) || dead || isLock(btn)) return false;
          var m = meta || {}, cx = Number(m.clientX) || 0, cy = Number(m.clientY) || 0;
          var pid = m.pointerId !== void 0 ? m.pointerId : 1;
          var pt = typeof m.pointerType === "string" && m.pointerType ? m.pointerType : "mouse";
          supMs = 0;
          supBtn = null;
          trailMs = 0;
          trailBtn = null;
          var ok = false;
          replaying = true;
          try {
            var b = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: cx, clientY: cy };
            var pB = Object.assign({ pointerId: pid, pointerType: pt, isPrimary: true }, b);
            var mB = Object.assign({ detail: 1 }, b);
            var seq = [
              ["pointer", "pointerdown", Object.assign({ buttons: 1 }, pB)],
              ["mouse", "mousedown", Object.assign({ buttons: 1 }, mB)],
              ["pointer", "pointerup", Object.assign({ buttons: 0 }, pB)],
              ["mouse", "mouseup", Object.assign({ buttons: 0 }, mB)],
              ["mouse", "click", Object.assign({ buttons: 0 }, mB)]
            ];
            for (var i = 0; i < seq.length; i += 1) {
              try {
                btn.dispatchEvent(sy.mkSynthEvent(doc, rt, seq[i][0], seq[i][1], seq[i][2]));
                ok = true;
              } catch (e) {
              }
            }
          } finally {
            replaying = false;
          }
          armTrail(btn);
          if (!m.wasNativeMenuOpen && typeof Promise === "function") {
            Promise.resolve().then(function() {
              if (dead || view || !sy.isConn(doc, btn) || sy.isNativeMenuOpen(doc, btn, null)) return;
              var fb = br.readHostModelContext(btn, rt, doc);
              if (fb && isFn(fb.setIsOpen)) {
                try {
                  fb.setIsOpen(true);
                } catch (e) {
                }
              }
            });
          }
          return ok;
        }
        function isMod(ev) {
          return dead || curMode === "off" || !ev || replaying || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey;
        }
        function onDown(ev) {
          if (isMod(ev)) return;
          var tgt = sy.normTarget(ev.target);
          if (view && sy.isIn(view.rootEl, tgt)) return;
          var trig = br.matchModelTriggerButton(tgt, rt, doc);
          if (!trig) {
            if (view) close();
            return;
          }
          if (isLock(trig)) {
            cancelHold(false);
            if (view) close();
            return;
          }
          sy.stopEv(ev);
          cancelHold(false);
          pendLpBtn = null;
          trailMs = 0;
          trailBtn = null;
          if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, true);
          if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, trig, true);
          var sx = Number(ev.clientX) || 0, sy0 = Number(ev.clientY) || 0;
          var st = {
            btn: trig,
            wasOpen: Boolean(view),
            wasNativeMenuOpen: sy.isNativeMenuOpen(doc, trig, view ? view.rootEl : null),
            pid: ev.pointerId !== void 0 ? ev.pointerId : 1,
            pt: typeof ev.pointerType === "string" && ev.pointerType ? ev.pointerType : "mouse",
            sx,
            sy: sy0,
            lx: sx,
            ly: sy0,
            drifted: false,
            longP: false,
            ring: null,
            rTm: 0,
            oTm: 0
          };
          hold = st;
          st.rTm = setT(function() {
            if (hold !== st || dead || isLock(trig)) {
              cancelHold(false);
              return;
            }
            st.rTm = 0;
            st.ring = sy.spawnHoldRing(doc, rt, sty, trig, reqRaf, HOLD_OPEN_MS, HOLD_RING_MS);
            if (st.ring) ringOn = true;
          }, HOLD_RING_MS);
          st.oTm = setT(function() {
            if (hold !== st || dead || isLock(trig)) {
              cancelHold(false);
              return;
            }
            st.longP = true;
            pendLpBtn = trig;
            cancelHold(true);
            armSup(trig);
            if (st.wasOpen && trig === anchorBtn) close();
            else {
              if (br.dismissNativeHostMenu) br.dismissNativeHostMenu(br.readHostModelContext(trig, rt, doc), doc);
              open(trig);
            }
          }, HOLD_OPEN_MS);
        }
        function onMouseDown(ev) {
          if (isMod(ev) || view && sy.isIn(view.rootEl, sy.normTarget(ev.target))) return;
          var tgt = sy.normTarget(ev.target), nowMs = Date.now();
          if (hold && sy.isIn(hold.btn, tgt) || supMs && nowMs <= supMs && (!supBtn || sy.isIn(supBtn, tgt)) || trailMs && nowMs <= trailMs && sy.isIn(trailBtn, tgt)) sy.stopEv(ev);
        }
        function onMove(ev) {
          if (!hold || !ev || dead) return;
          var mx = Number(ev.clientX) || 0, my = Number(ev.clientY) || 0;
          hold.lx = mx;
          hold.ly = my;
          var dx = mx - hold.sx, dy = my - hold.sy;
          if (!hold.drifted && dx * dx + dy * dy >= HOLD_DRIFT_SQ) {
            hold.drifted = true;
            if (hold.rTm) {
              clrT(hold.rTm);
              hold.rTm = 0;
            }
            if (hold.oTm) {
              clrT(hold.oTm);
              hold.oTm = 0;
            }
            if (hold.ring) {
              if (isFn(hold.ring.remove)) hold.ring.remove();
              else {
                if (hold.ring.raf && cRaf) cRaf(hold.ring.raf);
                if (hold.ring.el) sty.safeRemove(hold.ring.el);
              }
              hold.ring = null;
            }
            if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
            if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, hold.btn, false);
          }
        }
        function onUp(ev) {
          if (dead || curMode === "off" || !ev || replaying) return;
          if (pendLpBtn) {
            var lp = pendLpBtn;
            pendLpBtn = null;
            armSup(lp);
            if (!view || !sy.isIn(view.rootEl, sy.normTarget(ev.target))) sy.stopEv(ev);
            return;
          }
          if (!hold) return;
          var st = hold, btn = st.btn;
          if (isLock(btn)) {
            cancelHold(false);
            armTrail(btn);
            if (view) close();
            return;
          }
          var ux = ev.clientX !== void 0 ? Number(ev.clientX) || st.sx : st.lx;
          var uy = ev.clientY !== void 0 ? Number(ev.clientY) || st.sy : st.ly;
          var dx = ux - st.sx, dy = uy - st.sy, drifted = st.drifted || dx * dx + dy * dy >= HOLD_DRIFT_SQ;
          sy.stopEv(ev);
          cancelHold(false);
          var inBtn = sy.isIn(btn, sy.normTarget(ev.target));
          if ((!drifted || inBtn) && !st.longP && sy.isConn(doc, btn)) {
            if (view) close(true);
            replayNativeClick(btn, { clientX: ux, clientY: uy, pointerId: ev.pointerId !== void 0 ? ev.pointerId : st.pid, pointerType: typeof ev.pointerType === "string" && ev.pointerType ? ev.pointerType : st.pt, wasNativeMenuOpen: st.wasNativeMenuOpen });
          } else armTrail(btn);
        }
        function onCancel() {
          pendLpBtn = null;
          if (hold) {
            var b = hold.btn;
            cancelHold(false);
            armTrail(b);
          }
        }
        function onSupClick(ev) {
          if (replaying) return;
          var tgt = sy.normTarget(ev && ev.target);
          if (trailMs) {
            if (Date.now() > trailMs) {
              trailMs = 0;
              trailBtn = null;
            } else if (ev && sy.isIn(trailBtn, tgt)) {
              sy.stopEv(ev);
              if (ev.type === "click") {
                trailMs = 0;
                trailBtn = null;
              }
              return;
            }
          }
          if (!supMs) {
            if (ev && ev.type === "click" && !view) scheduleBadgeSync(60);
            return;
          }
          if (Date.now() > supMs) {
            supMs = 0;
            supBtn = null;
            return;
          }
          if (ev && view && sy.isIn(view.rootEl, tgt)) return;
          sy.stopEv(ev);
          if (ev && ev.type === "click") {
            supMs = 0;
            supBtn = null;
          }
        }
        function onKey(ev) {
          if (hold) cancelHold(false);
          if (!view || !ev) return;
          if (ev.key === "Escape") {
            sy.stopEv(ev);
            close();
            return;
          }
          if (sy.isEditable(ev, doc, view.rootEl)) return;
        }
        function onResize() {
          if (hold) cancelHold(false);
          if (!view || dead) return;
          if (!reqRaf) {
            readDims(view.rootEl.parentElement);
            syncView();
            if (view.refreshCursor) view.refreshCursor(true);
            return;
          }
          if (resizeRaf) return;
          resizeRaf = reqRaf(function() {
            resizeRaf = 0;
            if (dead || !view) return;
            readDims(view.rootEl.parentElement);
            syncView();
            if (view && view.refreshCursor) view.refreshCursor(true);
          });
        }
        function onEnvChange() {
          if (dead || curMode === "off") return;
          sty.invalidateComputedThemeCache(doc);
          syncBadges();
          if (view) {
            readDims(view.rootEl.parentElement);
            syncView();
          }
        }
        function watchTheme() {
          var Obs = rt && rt.MutationObserver || (typeof MutationObserver === "function" ? MutationObserver : null);
          if (Obs && doc && doc.documentElement) {
            if (themeObs) try {
              themeObs.disconnect();
            } catch (e) {
            }
            themeObs = new Obs(onEnvChange);
            try {
              themeObs.observe(doc.documentElement, { attributes: true, attributeFilter: THEME_ATTRS });
            } catch (e) {
            }
          }
          if (rt && isFn(rt.matchMedia)) {
            try {
              var mql = rt.matchMedia("(prefers-reduced-motion: reduce)");
              if (mql && isFn(mql.addEventListener)) {
                rmMql = mql;
                rmHandler = onEnvChange;
                mql.addEventListener("change", rmHandler);
              }
            } catch (e2) {
            }
          }
        }
        function consumePending() {
          var po = rt && rt.__agPeriodicPendingOpen;
          if (!po || typeof po !== "object") return;
          try {
            delete rt.__agPeriodicPendingOpen;
          } catch (e) {
            rt.__agPeriodicPendingOpen = null;
          }
          var dAt = Number(po.pointerDownAt) || 0, age = Date.now() - dAt;
          if (!po.autoOpen || po.releasedEarly || !Number.isFinite(age) || age < 0 || age >= 2500) return;
          if (po.releasedAt) {
            if (Number(po.releasedAt) - dAt >= 260) try {
              open(po.trigger || null);
            } catch (e) {
            }
            return;
          }
          if (!po.trigger || age >= 260 || !doc || !doc.addEventListener) {
            try {
              open(po.trigger || null);
            } catch (e) {
            }
            return;
          }
          var trig = po.trigger, wasOpenAtMount = sy.isNativeMenuOpen(doc, trig, null), done = false, tm = 0;
          var off = function() {
            if (done) return;
            done = true;
            if (tm) {
              clrT(tm);
              tm = 0;
            }
            try {
              doc.removeEventListener("pointerup", onPendUp, true);
              doc.removeEventListener("pointercancel", off, true);
            } catch (e) {
            }
            pendOpenOff = null;
          };
          var onPendUp = function(ev) {
            off();
            if (dead || view || wasOpenAtMount || !sy.isConn(doc, trig) || isLock(trig)) return;
            var cx = ev && ev.clientX !== void 0 ? Number(ev.clientX) || 0 : 0, cy = ev && ev.clientY !== void 0 ? Number(ev.clientY) || 0 : 0;
            var pid = ev && ev.pointerId !== void 0 ? ev.pointerId : 1, pt = ev && typeof ev.pointerType === "string" && ev.pointerType ? ev.pointerType : "mouse";
            if (pendVerifyTm) clrT(pendVerifyTm);
            pendVerifyTm = setT(function() {
              pendVerifyTm = 0;
              if (dead || view || !sy.isConn(doc, trig) || isLock(trig) || sy.isNativeMenuOpen(doc, trig, null)) return;
              replayNativeClick(trig, { clientX: cx, clientY: cy, pointerId: pid, pointerType: pt, wasNativeMenuOpen: false });
            }, 85);
          };
          pendOpenOff = off;
          doc.addEventListener("pointerup", onPendUp, true);
          doc.addEventListener("pointercancel", off, true);
          tm = setT(function() {
            if (!done) {
              off();
              if (!dead && curMode === "on") try {
                open(trig || null);
              } catch (e) {
              }
            }
          }, Math.max(16, 260 - age));
        }
        function activate() {
          if (!doc || !doc.documentElement) return;
          doc.documentElement.setAttribute(sty.ROOT_MARKER_ATTR, "1");
          sty.ensureStyles(doc);
          onD("pointerdown", onDown, true);
          onD("mousedown", onMouseDown, true);
          onD("pointermove", onMove, true);
          onD("pointerup", onUp, true);
          onD("pointercancel", onCancel, true);
          onD("contextmenu", onCancel, true);
          onD("mouseup", onSupClick, true);
          onD("click", onSupClick, true);
          onD("keydown", onKey, true);
          onR("resize", onResize, false);
          watchTheme();
          syncBadges();
        }
        function deactivate() {
          if (pendOpenOff) pendOpenOff();
          if (pendVerifyTm) {
            clrT(pendVerifyTm);
            pendVerifyTm = 0;
          }
          cancelHold(false);
          cancelResizeRaf();
          pendLpBtn = null;
          replaying = false;
          if (badgeTm) {
            clrT(badgeTm);
            badgeTm = 0;
          }
          if (liveModelMgr) liveModelMgr.disconnect();
          if (themeObs) {
            try {
              themeObs.disconnect();
            } catch (e) {
            }
            themeObs = null;
          }
          if (rmMql && rmHandler && isFn(rmMql.removeEventListener)) {
            try {
              rmMql.removeEventListener("change", rmHandler);
            } catch (e2) {
            }
          }
          rmMql = null;
          rmHandler = null;
          supMs = 0;
          supBtn = null;
          trailMs = 0;
          trailBtn = null;
          close(true);
          unbind();
          sty.invalidateComputedThemeCache(doc);
          if (badgeStore) badgeStore.reset();
          comZ = null;
          comAuxBadge = null;
          anchorBtn = null;
          if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc);
        }
        var api = {
          __prismPickerMode: "standard",
          destroy: function() {
            if (dead) return;
            dead = true;
            curMode = "off";
            deactivate();
            if (rt && rt.__agPrismPeriodicPicker === api) {
              try {
                delete rt.__agPrismPeriodicPicker;
              } catch (e) {
                rt.__agPrismPeriodicPicker = void 0;
              }
            }
          },
          getStatus: function() {
            return { status: dead ? "destroyed" : curMode === "on" ? "active" : "off", mode: curMode, pickerVariant: "standard", rendererMode: "2d-dom", motionTier: curMotionTier(), open: Boolean(view && !dead), orchLatched: Boolean(orchOn), selectedZ: selZ, selectedAuxIndex: selAux, availableCount: availEls.length };
          },
          setMode: function(m) {
            if (dead) return api;
            var n = m === "off" ? "off" : "on";
            if (n !== curMode) {
              curMode = n;
              if (n === "off") deactivate();
              else activate();
            }
            return api;
          },
          open,
          close,
          isOpen: function() {
            return Boolean(view && !dead);
          },
          syncBadges,
          onHostTriggerChanged: function() {
            scheduleBadgeSync(40, true);
          }
        };
        activate();
        if (rt && typeof rt === "object") {
          rt.__agPrismPeriodicPicker = api;
          rt.__agPeriodicFullLoaded = true;
          consumePending();
        }
        return api;
      }
      return Object.assign({ mountPeriodicPicker, createPeriodicModelPickerController: mountPeriodicPicker }, defCat, defBr, defSty, defView);
    });
  }
});

// src/theme/client/runtime/periodic-upstream/host-bridge.cjs
var require_host_bridge = __commonJS({
  "src/theme/client/runtime/periodic-upstream/host-bridge.cjs"(exports, module2) {
    "use strict";
    (function(root, factory) {
      var api = factory();
      if (typeof module2 === "object" && module2 && typeof module2.exports === "object") {
        module2.exports = api;
      }
      if (root && typeof root === "object") {
        root.__agPeriodicHostBridge = api;
      }
      if (typeof globalThis === "object" && globalThis) {
        globalThis.__agPeriodicHostBridge = api;
      }
      if (typeof window === "object" && window) {
        window.__agPeriodicHostBridge = api;
      }
    })(
      typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : exports,
      function() {
        "use strict";
        var ROOT_ID = "ag-prism-periodic-picker-root";
        var DEFAULT_MAX_CONTEXT_TOKENS = 524288;
        var EFFORT_MEMORY_KEY = "ag.prism.effortMemory.v1";
        var EFFORT_MEMORY_CAP = 64;
        var EFFORT_ORDER = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
        var EFFORT_VALID_MAP = /* @__PURE__ */ Object.create(null);
        for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
          EFFORT_VALID_MAP[EFFORT_ORDER[ei]] = true;
        }
        var EFFORT_LABELS = {
          off: "Off",
          minimal: "Minimal",
          low: "Low",
          medium: "Medium",
          high: "High",
          xhigh: "Extra",
          max: "Max"
        };
        var MODEL_TRIGGER_TEXT_RE = /(?:gemini|hydrogen|carbon|neon|argon|flash|claude|sonnet|opus|haiku|gpt|openai|o1|o3|o4|codex|orchestrator|编排|调度器)/i;
        var EXCLUDED_FAMILY_RE = /\b(?:orchestrator|claude|anthropic|sonnet|opus|haiku|gpt|openai|codex|deepseek|llama|mistral|qwen)\b|\bo[134](?:-[a-z0-9]+)?\b|编排|调度器/i;
        var ZH_EFFORT_PAREN_RE = /\s*[（(]\s*(超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动|关闭)\s*[)）]\s*$/;
        var EN_EFFORT_PAREN_RE = /\s*\(\s*(off|minimal|low|medium|med|high|xhigh|extra(?:\s+high)?|max|auto)(?:\s+thinking)?\s*\)\s*$/i;
        var suppressedTooltipRecords = typeof WeakMap === "function" ? /* @__PURE__ */ new WeakMap() : null;
        var suppressedTooltipList = [];
        function resolveModelCatalogModule(rt) {
          var host = rt || (typeof globalThis !== "undefined" ? globalThis : null);
          if (host && host.__agPeriodicModelCatalog && typeof host.__agPeriodicModelCatalog === "object") {
            return host.__agPeriodicModelCatalog;
          }
          if (typeof globalThis === "object" && globalThis && globalThis.__agPeriodicModelCatalog) {
            return globalThis.__agPeriodicModelCatalog;
          }
          if (typeof require === "function") {
            try {
              var mod = require_model_catalog();
              if (mod && typeof mod === "object") return mod;
            } catch (e) {
            }
          }
          return null;
        }
        function normalizeEffortToken(raw) {
          var w = String(raw || "").trim().toLowerCase();
          if (w === "extra" || w === "extrahigh" || w === "extra high") return "xhigh";
          if (w === "med") return "medium";
          if (w === "\u8D85\u9AD8" || w === "\u6781\u9AD8" || w === "\u8D85\u6DF1") return "xhigh";
          if (w === "\u4E2D" || w === "\u4E2D\u7B49" || w === "\u4E2D\u601D\u8003") return "medium";
          if (w === "\u4F4E" || w === "\u4F4E\u601D\u8003" || w === "\u6781\u4F4E" || w === "\u6700\u4F4E") return "low";
          if (w === "\u5173\u95ED") return "off";
          if (w === "\u9AD8" || w === "\u9AD8\u601D\u8003" || w === "\u6DF1\u5EA6\u601D\u8003" || w === "\u601D\u8003\u4E2D" || w === "\u601D\u8003") return "high";
          return EFFORT_VALID_MAP[w] ? w : "";
        }
        function stripEffortBaseName(rawLabel, rt) {
          var clean = String(rawLabel || "").replace(/^.*?\bcurrent:\s*/i, "").trim();
          var cat = resolveModelCatalogModule(rt);
          if (cat && typeof cat.stripEffortSuffixFromLabel === "function") {
            var res = cat.stripEffortSuffixFromLabel(clean);
            if (res && typeof res.baseName === "string" && res.baseName.trim()) {
              clean = res.baseName.trim();
            }
          }
          var zm = ZH_EFFORT_PAREN_RE.exec(clean);
          if (zm) {
            clean = clean.slice(0, zm.index).trim();
          } else {
            var em = EN_EFFORT_PAREN_RE.exec(clean);
            if (em) {
              clean = clean.slice(0, em.index).trim();
            } else {
              var bare = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(clean);
              if (bare) clean = clean.slice(0, bare.index).trim();
            }
          }
          return clean || String(rawLabel || "").trim();
        }
        function resolveStorage(rt) {
          try {
            if (rt && rt.localStorage && typeof rt.localStorage.getItem === "function") {
              return rt.localStorage;
            }
          } catch (e) {
          }
          try {
            if (typeof globalThis === "object" && globalThis && globalThis.localStorage) {
              return globalThis.localStorage;
            }
          } catch (e2) {
          }
          try {
            if (typeof localStorage !== "undefined" && localStorage) return localStorage;
          } catch (e3) {
          }
          return null;
        }
        function isEffortMemoryEnabled(doc, opts) {
          if (opts && (opts.effortMemory === "off" || opts.effortMemory === false || opts.rememberEffort === false)) {
            return false;
          }
          try {
            var de = doc && doc.documentElement;
            if (de && typeof de.getAttribute === "function") {
              if (de.getAttribute("data-ag-cs-effort-memory") === "off") return false;
            }
          } catch (e) {
          }
          return true;
        }
        function sanitizeEffortBucket(src) {
          var out = /* @__PURE__ */ Object.create(null);
          if (!src || typeof src !== "object") return out;
          var keys = Object.keys(src);
          var count = 0;
          for (var i = 0; i < keys.length && count < EFFORT_MEMORY_CAP; i += 1) {
            var k = String(keys[i] || "").trim();
            var v = normalizeEffortToken(src[keys[i]]);
            if (k && v) {
              out[k] = v;
              count += 1;
            }
          }
          return out;
        }
        function trimEffortBucket(obj) {
          var out = /* @__PURE__ */ Object.create(null);
          var keys = Object.keys(obj || {});
          var start = Math.max(0, keys.length - EFFORT_MEMORY_CAP);
          for (var i = start; i < keys.length; i += 1) {
            var k = String(keys[i] || "").trim();
            var v = normalizeEffortToken(obj[keys[i]]);
            if (k && v) out[k] = v;
          }
          return out;
        }
        function readSharedEffortMemory(rt, doc, opts) {
          var enabled = isEffortMemoryEnabled(doc, opts);
          var empty = { v: 1, enabled, models: /* @__PURE__ */ Object.create(null), orch: /* @__PURE__ */ Object.create(null) };
          if (!enabled) return empty;
          var storage = resolveStorage(rt);
          if (!storage) return empty;
          try {
            var raw = storage.getItem(EFFORT_MEMORY_KEY);
            if (!raw) return empty;
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
              empty.models = sanitizeEffortBucket(parsed.models);
              empty.orch = sanitizeEffortBucket(parsed.orch);
            }
          } catch (e) {
          }
          return empty;
        }
        function writeSharedEffortMemory(rt, doc, keyOrPatch, effort, isOrch, opts) {
          var effOpts = keyOrPatch && typeof keyOrPatch === "object" && typeof effort === "object" && effort !== null ? effort : opts;
          if (!isEffortMemoryEnabled(doc, effOpts)) return false;
          var storage = resolveStorage(rt);
          if (!storage || typeof storage.setItem !== "function") return false;
          var cur = readSharedEffortMemory(rt, doc, effOpts);
          if (keyOrPatch && typeof keyOrPatch === "object") {
            if (keyOrPatch.models && typeof keyOrPatch.models === "object") {
              var mKeys = Object.keys(keyOrPatch.models);
              for (var mi = 0; mi < mKeys.length; mi += 1) {
                var mk = String(mKeys[mi] || "").trim();
                var mv = normalizeEffortToken(keyOrPatch.models[mKeys[mi]]);
                if (mk && mv) {
                  delete cur.models[mk];
                  cur.models[mk] = mv;
                }
              }
            }
            if (keyOrPatch.orch && typeof keyOrPatch.orch === "object") {
              var oKeys = Object.keys(keyOrPatch.orch);
              for (var oi = 0; oi < oKeys.length; oi += 1) {
                var ok = String(oKeys[oi] || "").trim();
                var ov = normalizeEffortToken(keyOrPatch.orch[oKeys[oi]]);
                if (ok && ov) {
                  delete cur.orch[ok];
                  cur.orch[ok] = ov;
                }
              }
            }
          } else {
            var baseKey = stripEffortBaseName(keyOrPatch, rt);
            var normEff = normalizeEffortToken(effort);
            if (!baseKey || !normEff) return false;
            var bucket = isOrch ? cur.orch : cur.models;
            if (bucket[baseKey] === normEff) return true;
            delete bucket[baseKey];
            bucket[baseKey] = normEff;
          }
          try {
            storage.setItem(
              EFFORT_MEMORY_KEY,
              JSON.stringify({
                v: 1,
                models: trimEffortBucket(cur.models),
                orch: trimEffortBucket(cur.orch)
              })
            );
            return true;
          } catch (e) {
            return false;
          }
        }
        function getRememberedEffort(rt, doc, modelKey, isOrch, opts) {
          var mem = readSharedEffortMemory(rt, doc, opts);
          if (!mem.enabled) return "";
          var baseKey = stripEffortBaseName(modelKey, rt);
          if (!baseKey) return "";
          var bucket = isOrch ? mem.orch : mem.models;
          var rawHit = bucket[baseKey] || bucket[String(modelKey || "").trim()] || "";
          return rawHit ? normalizeEffortToken(rawHit) : "";
        }
        function isOwnTooltipNode(node) {
          if (!node || typeof node !== "object") return false;
          if (node.classList && typeof node.classList.contains === "function" && node.classList.contains("ag-pp-bench-tooltip")) {
            return true;
          }
          if (typeof node.closest === "function") {
            return Boolean(node.closest("#" + ROOT_ID));
          }
          return false;
        }
        function setHoldTooltipSuppression(doc, holding) {
          if (!doc || !doc.documentElement) return;
          var de = doc.documentElement;
          try {
            if (holding) {
              if (typeof de.setAttribute === "function" && de.getAttribute("data-ag-pp-holding") !== "1") {
                de.setAttribute("data-ag-pp-holding", "1");
              }
            } else if (typeof de.removeAttribute === "function") {
              if (!de.hasAttribute || de.hasAttribute("data-ag-pp-holding")) {
                de.removeAttribute("data-ag-pp-holding");
              }
            }
          } catch (e) {
          }
        }
        function setOpenTooltipSuppression(doc, open) {
          if (!doc || !doc.documentElement) return;
          var de = doc.documentElement;
          try {
            if (open) {
              if (typeof de.setAttribute === "function" && de.getAttribute("data-ag-pp-open") !== "1") {
                de.setAttribute("data-ag-pp-open", "1");
              }
            } else if (typeof de.removeAttribute === "function") {
              if (!de.hasAttribute || de.hasAttribute("data-ag-pp-open")) {
                de.removeAttribute("data-ag-pp-open");
              }
            }
          } catch (e) {
          }
        }
        function dispatchNonBubblingPointerLeave(btn, doc) {
          if (!btn || typeof btn.dispatchEvent !== "function") return;
          try {
            var win = doc && doc.defaultView || (typeof window !== "undefined" ? window : null);
            var PE = win && win.PointerEvent || (typeof PointerEvent === "function" ? PointerEvent : null);
            var EV = win && win.Event || (typeof Event === "function" ? Event : null);
            var evObj = null;
            if (typeof PE === "function") {
              evObj = new PE("pointerleave", { bubbles: false, cancelable: false });
            } else if (typeof EV === "function") {
              evObj = new EV("pointerleave", { bubbles: false, cancelable: false });
            } else {
              evObj = { type: "pointerleave", bubbles: false, cancelable: false };
            }
            btn.dispatchEvent(evObj);
          } catch (e) {
            try {
              btn.dispatchEvent({ type: "pointerleave", bubbles: false, cancelable: false });
            } catch (e2) {
            }
          }
        }
        function hideTooltipElement(tt) {
          if (!tt || isOwnTooltipNode(tt)) return;
          try {
            if (suppressedTooltipRecords && !suppressedTooltipRecords.has(tt)) {
              suppressedTooltipRecords.set(tt, {
                opacity: tt.style ? tt.style.opacity : "",
                visibility: tt.style ? tt.style.visibility : "",
                pointerEvents: tt.style ? tt.style.pointerEvents : ""
              });
              suppressedTooltipList.push(tt);
            }
            if (typeof tt.setAttribute === "function") {
              tt.setAttribute("data-ag-pp-suppressed-tt", "1");
            }
            if (tt.style) {
              if (typeof tt.style.setProperty === "function") {
                tt.style.setProperty("opacity", "0", "important");
                tt.style.setProperty("visibility", "hidden", "important");
                tt.style.setProperty("pointer-events", "none", "important");
              } else {
                tt.style.opacity = "0";
                tt.style.visibility = "hidden";
                tt.style.pointerEvents = "none";
              }
            }
          } catch (e) {
          }
        }
        function restoreHiddenTooltips() {
          while (suppressedTooltipList.length > 0) {
            var tt = suppressedTooltipList.pop();
            if (!tt) continue;
            var prev = suppressedTooltipRecords ? suppressedTooltipRecords.get(tt) : null;
            if (suppressedTooltipRecords) suppressedTooltipRecords.delete(tt);
            try {
              if (typeof tt.removeAttribute === "function") {
                tt.removeAttribute("data-ag-pp-suppressed-tt");
              }
              if (tt.style && prev) {
                if (typeof tt.style.removeProperty === "function") {
                  if (prev.opacity) tt.style.opacity = prev.opacity;
                  else tt.style.removeProperty("opacity");
                  if (prev.visibility) tt.style.visibility = prev.visibility;
                  else tt.style.removeProperty("visibility");
                  if (prev.pointerEvents) tt.style.pointerEvents = prev.pointerEvents;
                  else tt.style.removeProperty("pointer-events");
                } else {
                  tt.style.opacity = prev.opacity || "";
                  tt.style.visibility = prev.visibility || "";
                  tt.style.pointerEvents = prev.pointerEvents || "";
                }
              }
            } catch (e) {
            }
          }
        }
        function suppressNativeTooltip(doc, triggerBtn, active) {
          var on = Boolean(active);
          setHoldTooltipSuppression(doc, on);
          if (!on) {
            restoreHiddenTooltips();
            return;
          }
          if (triggerBtn) {
            dispatchNonBubblingPointerLeave(triggerBtn, doc);
            try {
              var activeEl = doc && doc.activeElement;
              var hasFocus = activeEl === triggerBtn || activeEl && typeof triggerBtn.contains === "function" && triggerBtn.contains(activeEl);
              if (hasFocus && typeof triggerBtn.blur === "function") {
                triggerBtn.blur();
              }
            } catch (e) {
            }
          }
          if (doc && typeof doc.querySelectorAll === "function") {
            try {
              var tooltips = doc.querySelectorAll('[role="tooltip"]');
              for (var i = 0; i < tooltips.length; i += 1) {
                hideTooltipElement(tooltips[i]);
              }
            } catch (e) {
            }
          }
        }
        function formatCompactTokensK(tokens) {
          var n = Math.max(0, Number(tokens) || 0);
          if (n >= 524288 && Math.abs(n - 524288) < 1024) return "512K";
          if (n >= 1e3) {
            var kVal = n / 1024;
            return (kVal >= 100 ? kVal.toFixed(0) : kVal.toFixed(1).replace(/\.0$/, "")) + "K";
          }
          return String(Math.round(n));
        }
        function parseTokenStringNumber(str) {
          if (!str || typeof str !== "string") return NaN;
          var trimmed = str.trim();
          if (!trimmed) return NaN;
          var slashIdx = trimmed.indexOf("/");
          var target = slashIdx !== -1 ? trimmed.slice(0, slashIdx).trim() : trimmed;
          if (!target || /^[—\-]+$/.test(target)) return NaN;
          var m = /(\d+(?:\.\d+)?)\s*([kKmM])?\b/.exec(target.replace(/,/g, ""));
          if (!m) return NaN;
          var num = parseFloat(m[1]);
          if (!Number.isFinite(num)) return NaN;
          var unit = (m[2] || "").toLowerCase();
          if (unit === "k") return Math.round(num * 1024);
          if (unit === "m") return Math.round(num * 1024 * 1024);
          return Math.round(num);
        }
        function resolvePulseHostForTelemetry(doc, rt, opts) {
          var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
          var tel = rt && rt.__agPrismTelemetry;
          try {
            if (anchor && tel && typeof tel.getBarForView === "function") {
              var byView = tel.getBarForView(anchor);
              if (byView && byView.shadowRoot) return byView;
            }
          } catch (e0) {
          }
          try {
            if (anchor && typeof anchor.closest === "function") {
              var pane = anchor.closest('[data-testid="conversation-view"], [data-testid="agent-input-box"]');
              if (pane && typeof pane.querySelector === "function") {
                var localBar = pane.querySelector(
                  '[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, [data-ag-pulse-bar="true"], #ag-pulse-status-bar'
                );
                if (localBar && localBar.shadowRoot) return localBar;
              }
            }
          } catch (e1) {
          }
          try {
            if (tel && typeof tel.getActiveBar === "function") {
              var actBar = tel.getActiveBar();
              if (actBar && actBar.shadowRoot) return actBar;
            }
          } catch (e2) {
          }
          try {
            if (!doc) return null;
            return typeof doc.getElementById === "function" && (doc.getElementById("ag-prism-pulse-bar") || doc.getElementById("ag-pulse-status-bar")) || typeof doc.querySelector === "function" && doc.querySelector("[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, #ag-pulse-status-bar") || null;
          } catch (e3) {
            return null;
          }
        }
        function extractTelemetrySnapshotObj(rt, doc, opts) {
          if (!rt || typeof rt !== "object") return null;
          var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
          if (rt.__agPrismTelemetry && typeof rt.__agPrismTelemetry.getSnapshotForBar === "function") {
            try {
              var scopedBar = anchor && typeof rt.__agPrismTelemetry.getBarForView === "function" ? rt.__agPrismTelemetry.getBarForView(anchor) : typeof rt.__agPrismTelemetry.getActiveBar === "function" ? rt.__agPrismTelemetry.getActiveBar() : null;
              var scopedSnap = rt.__agPrismTelemetry.getSnapshotForBar(scopedBar || anchor);
              if (scopedSnap && typeof scopedSnap === "object") {
                var sp = scopedSnap.speed || null;
                var cx = sp && sp.context ? sp.context : null;
                if (cx || sp) {
                  return {
                    usedTokens: cx && cx.usedTokens !== void 0 ? cx.usedTokens : sp ? sp.totalTokens : void 0,
                    maxTokens: cx && cx.maxTokens > 0 ? cx.maxTokens : void 0,
                    usedFraction: cx && typeof cx.usedFraction === "number" ? cx.usedFraction : void 0,
                    kvCacheRate: sp && sp.cache && typeof sp.cache.hitRate === "number" ? sp.cache.hitRate : sp ? sp.cacheHitRate : void 0,
                    tps: sp && typeof sp.tps === "number" ? sp.tps : void 0
                  };
                }
              }
            } catch (eSc) {
            }
          }
          var candidates = [rt.__agPrismTelemetry, rt.__agPrismUsage, rt.__agPrismMetrics];
          for (var i = 0; i < candidates.length; i += 1) {
            var c = candidates[i];
            if (!c || typeof c !== "object") continue;
            if (typeof c.getState === "function") {
              try {
                var st = c.getState();
                if (st && typeof st === "object") return st;
              } catch (e) {
              }
            }
            if (c.snapshot && typeof c.snapshot === "object") return c.snapshot;
            return c;
          }
          if (rt.__agCsPulseBridgeInst && typeof rt.__agCsPulseBridgeInst.getDebugState === "function") {
            try {
              var dbg = rt.__agCsPulseBridgeInst.getDebugState();
              if (dbg && typeof dbg === "object") return dbg;
            } catch (e2) {
            }
          }
          return null;
        }
        function queryTelemetryDomNode(doc, selectorList, rt, opts) {
          if (!doc) return null;
          try {
            var pulseHost = resolvePulseHostForTelemetry(doc, rt, opts);
            var sr = pulseHost && pulseHost.shadowRoot;
            if (sr) {
              for (var j = 0; j < selectorList.length; j += 1) {
                var srSel = selectorList[j];
                if (typeof sr.querySelector === "function") {
                  var srHit = sr.querySelector(srSel);
                  if (srHit) return srHit;
                }
              }
            }
          } catch (e2) {
          }
          var scope = doc;
          try {
            var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
            var pane = anchor && typeof anchor.closest === "function" ? anchor.closest('[data-testid="conversation-view"]') : null;
            if (pane) scope = pane;
          } catch (eP) {
          }
          for (var i = 0; i < selectorList.length; i += 1) {
            var sel = selectorList[i];
            if (typeof scope.querySelector === "function") {
              try {
                var hit = scope.querySelector(sel);
                if (hit) return hit;
              } catch (e) {
              }
            }
            if (scope !== doc && typeof doc.querySelector === "function") {
              try {
                var docHit = doc.querySelector(sel);
                if (docHit) return docHit;
              } catch (eD) {
              }
            }
          }
          return null;
        }
        function buildOfflineTelemetryResult(reason) {
          return {
            available: false,
            reason: reason || "offline",
            usedTokens: null,
            maxTokens: null,
            pct: null,
            kvCacheRate: null,
            pulsePoints: null,
            usedLabel: "\u2014",
            maxLabel: "\u2014",
            freeLabel: "\u2014",
            ratio: null,
            percentText: "\u2014",
            cacheText: "\u2014",
            tpsText: "\u2014",
            healthLevel: "offline",
            pulse: null
          };
        }
        function readHostContextTelemetry(doc, rt, opts) {
          var skipDomScan = Boolean(opts && opts.skipDomScan);
          try {
            var de = doc && doc.documentElement;
            if (de && typeof de.getAttribute === "function" && de.getAttribute("data-ag-cs-telemetry") === "off") {
              return buildOfflineTelemetryResult("disabled");
            }
          } catch (e) {
          }
          var maxTokens = NaN;
          var usedTokens = NaN;
          var pctDirect = NaN;
          var cacheRate = NaN;
          var tps = NaN;
          var pulsePoints = null;
          try {
            var src = extractTelemetrySnapshotObj(rt, doc, opts);
            if (src) {
              if (src.telemetryModule === "off" || src.disabled === true || src.enabled === false) {
                return buildOfflineTelemetryResult("disabled");
              }
              var rawMax = src.maxTokens || src.contextLimit || src.windowSize;
              if (typeof rawMax === "number" && Number.isFinite(rawMax) && rawMax > 0) {
                maxTokens = Math.round(rawMax);
              }
              var rawUsed = src.usedTokens !== void 0 ? src.usedTokens : src.contextTokens !== void 0 ? src.contextTokens : src.totalTokens !== void 0 ? src.totalTokens : src.tokens;
              if (typeof rawUsed === "number" && Number.isFinite(rawUsed) && rawUsed >= 0) {
                usedTokens = rawUsed;
              } else if (typeof rawUsed === "string") {
                usedTokens = parseTokenStringNumber(rawUsed);
              }
              if (!Number.isFinite(usedTokens) && typeof src.usedFraction === "number" && Number.isFinite(src.usedFraction) && src.usedFraction >= 0) {
                var capForFrac = Number.isFinite(maxTokens) ? maxTokens : DEFAULT_MAX_CONTEXT_TOKENS;
                usedTokens = Math.round(Math.max(0, Math.min(1, src.usedFraction)) * capForFrac);
                maxTokens = capForFrac;
              }
              var rawCache = src.kvCacheRate !== void 0 ? src.kvCacheRate : src.cacheHitRate;
              if (typeof rawCache === "number" && Number.isFinite(rawCache) && rawCache >= 0) {
                cacheRate = rawCache <= 1 ? rawCache * 100 : rawCache;
              }
              if (typeof src.tps === "number" && Number.isFinite(src.tps) && src.tps >= 0) {
                tps = src.tps;
              }
              var rawHist = Array.isArray(src.pulsePoints) ? src.pulsePoints : Array.isArray(src.history) ? src.history : null;
              if (rawHist && rawHist.length >= 2) {
                var validPts = [];
                for (var hi = 0; hi < Math.min(12, rawHist.length); hi += 1) {
                  var hv = Number(rawHist[hi]);
                  if (Number.isFinite(hv)) {
                    validPts.push(Math.max(0, Math.min(1, hv)));
                  }
                }
                if (validPts.length >= 2) pulsePoints = validPts;
              }
            }
          } catch (e2) {
          }
          if (!Number.isFinite(usedTokens) && doc && !skipDomScan) {
            try {
              var tokNode = queryTelemetryDomNode(
                doc,
                ['[data-testid="context-tokens"]', "#context-tokens", '#ag-pulse-status-bar [data-testid*="token"]'],
                rt,
                opts
              );
              if (tokNode && typeof tokNode.textContent === "string") {
                var parsedTok = parseTokenStringNumber(tokNode.textContent);
                if (Number.isFinite(parsedTok) && parsedTok >= 0) {
                  usedTokens = parsedTok;
                  if (!Number.isFinite(maxTokens)) {
                    var slashPos = tokNode.textContent.indexOf("/");
                    if (slashPos !== -1) {
                      var parsedDenom = parseTokenStringNumber(tokNode.textContent.slice(slashPos + 1));
                      if (Number.isFinite(parsedDenom) && parsedDenom > 0) {
                        maxTokens = parsedDenom;
                      }
                    }
                  }
                }
              }
              if (!Number.isFinite(usedTokens)) {
                var pctNode = queryTelemetryDomNode(doc, ['[data-testid="context-percent"]', "#context-percent"], rt, opts);
                if (pctNode && typeof pctNode.textContent === "string") {
                  var pm = /(\d+(?:\.\d+)?)\s*%/.exec(pctNode.textContent);
                  if (pm) {
                    pctDirect = Math.max(0, Math.min(100, parseFloat(pm[1])));
                    if (!Number.isFinite(maxTokens)) maxTokens = DEFAULT_MAX_CONTEXT_TOKENS;
                    usedTokens = Math.round(pctDirect / 100 * maxTokens);
                  }
                }
              }
              if (!Number.isFinite(tps)) {
                var tpsNode = queryTelemetryDomNode(doc, ['[data-testid="tps"]', "#tps"], rt, opts);
                if (tpsNode && typeof tpsNode.textContent === "string") {
                  var tm = /(\d+(?:\.\d+)?)/.exec(tpsNode.textContent);
                  if (tm) tps = parseFloat(tm[1]);
                }
              }
            } catch (e3) {
            }
          }
          if (!Number.isFinite(usedTokens) || usedTokens < 0) {
            var offRes = buildOfflineTelemetryResult("offline");
            if (skipDomScan) offRes.domScanDeferred = true;
            return offRes;
          }
          if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
            maxTokens = DEFAULT_MAX_CONTEXT_TOKENS;
          }
          usedTokens = Math.max(0, Math.min(maxTokens, Math.round(usedTokens)));
          var ratio = maxTokens > 0 ? Math.max(0, Math.min(1, usedTokens / maxTokens)) : 0;
          var pct = Number.isFinite(pctDirect) ? Math.round(pctDirect * 10) / 10 : Math.round(ratio * 1e3) / 10;
          var normCache = Number.isFinite(cacheRate) ? Math.round(Math.max(0, Math.min(100, cacheRate)) * 10) / 10 : null;
          var normTps = Number.isFinite(tps) ? Math.round(tps) : null;
          return {
            available: true,
            reason: "live",
            usedTokens,
            maxTokens,
            pct,
            kvCacheRate: normCache,
            pulsePoints,
            usedLabel: formatCompactTokensK(usedTokens),
            maxLabel: formatCompactTokensK(maxTokens),
            freeLabel: formatCompactTokensK(Math.max(0, maxTokens - usedTokens)),
            ratio,
            percentText: pct.toFixed(1) + "%",
            cacheText: normCache !== null ? Math.round(normCache) + "%" : "\u2014",
            tpsText: normTps !== null ? normTps + " tok/s" : "\u2014",
            healthLevel: ratio > 0.78 ? "warn" : "ok",
            pulse: pulsePoints
          };
        }
        function getReactFiber(el) {
          if (!el || typeof el !== "object") return null;
          var raw = null;
          var keys = Object.keys(el);
          for (var i = 0; i < keys.length; i += 1) {
            var k = keys[i];
            if (k.indexOf("__reactFiber$") === 0 || k.indexOf("__reactInternalInstance$") === 0) {
              raw = el[k];
              break;
            }
          }
          if (!raw) return null;
          if (raw.alternate) {
            var rootFiber = raw;
            var guard = 0;
            while (rootFiber.return && guard < 80) {
              rootFiber = rootFiber.return;
              guard += 1;
            }
            if (rootFiber && rootFiber.stateNode && rootFiber.stateNode.current && rootFiber.stateNode.current !== rootFiber) {
              return raw.alternate;
            }
          }
          return raw;
        }
        function readHostModelContextFromFiber(el) {
          var startFiber = getReactFiber(el);
          if (!startFiber) return null;
          var selectorCtx = null;
          var innerPopoverProps = null;
          var outerPopoverProps = null;
          var conversationId = void 0;
          var hasConversationSelector = false;
          var globalModelCtx = null;
          var cur = startFiber;
          for (var step = 0; cur && step < 500; step += 1, cur = cur.return) {
            var props = cur.memoizedProps;
            if (!props || typeof props !== "object") continue;
            if (!selectorCtx && props.value && typeof props.value === "object") {
              var val = props.value;
              if (val.effortIndex instanceof Map && Array.isArray(val.modelOptions)) {
                selectorCtx = val;
              }
            }
            if (typeof props.setIsOpen === "function" && typeof props.setSelectedModel === "function" && Array.isArray(props.modelOptions)) {
              if (!innerPopoverProps) innerPopoverProps = props;
              outerPopoverProps = props;
            }
            if (!hasConversationSelector && "conversationId" in props && "placement" in props) {
              hasConversationSelector = true;
              conversationId = props.conversationId;
            }
            if (!globalModelCtx && props.value && typeof props.value === "object" && typeof props.value.setModelConfigByLabelForConversation === "function") {
              globalModelCtx = props.value;
            }
            if (selectorCtx && outerPopoverProps && hasConversationSelector && globalModelCtx) {
              break;
            }
          }
          if (!selectorCtx && !innerPopoverProps && !outerPopoverProps && !globalModelCtx) return null;
          var modelOptions = outerPopoverProps && outerPopoverProps.modelOptions || innerPopoverProps && innerPopoverProps.modelOptions || selectorCtx && selectorCtx.modelOptions || globalModelCtx && globalModelCtx.visibleModelConfigs || [];
          var selectedModel = outerPopoverProps && outerPopoverProps.selectedModel || innerPopoverProps && innerPopoverProps.selectedModel || selectorCtx && selectorCtx.selectedModel || globalModelCtx && (hasConversationSelector && typeof globalModelCtx.getModelConfigForConversation === "function" ? globalModelCtx.getModelConfigForConversation(conversationId) : globalModelCtx.currentModelConfig) || null;
          var pickFn = function(obj, key) {
            return obj && typeof obj[key] === "function" ? obj[key] : null;
          };
          var orchPlanners = selectorCtx && Array.isArray(selectorCtx.orchestratorPlanners) ? selectorCtx.orchestratorPlanners : null;
          var orchPlannerIndex = selectorCtx && selectorCtx.orchestratorPlannerIndex instanceof Map ? selectorCtx.orchestratorPlannerIndex : null;
          var orchDef = selectorCtx && selectorCtx.orchestratorDefaultPlanner || null;
          var orchPick = selectorCtx && selectorCtx.orchestratorPick && typeof selectorCtx.orchestratorPick === "object" ? selectorCtx.orchestratorPick : null;
          return {
            effortIndex: selectorCtx && selectorCtx.effortIndex instanceof Map ? selectorCtx.effortIndex : null,
            modelOptions,
            selectedModel,
            orchestratorPlanners: orchPlanners,
            orchestratorPlannerIndex: orchPlannerIndex,
            orchestratorDefaultPlanner: orchDef,
            orchestratorPick: orchPick,
            conversationId,
            setModelConfigByLabelForConversation: pickFn(globalModelCtx, "setModelConfigByLabelForConversation"),
            setCurrentModelConfigByLabel: pickFn(globalModelCtx, "setCurrentModelConfigByLabel"),
            unwrappedSetSelectedModel: pickFn(outerPopoverProps, "setSelectedModel") || pickFn(innerPopoverProps, "setSelectedModel") || pickFn(selectorCtx, "setSelectedModel"),
            setIsOpen: pickFn(outerPopoverProps, "setIsOpen") || pickFn(innerPopoverProps, "setIsOpen") || pickFn(selectorCtx, "setIsOpen")
          };
        }
        function isInsideExcludedZoneForMenuScan(node) {
          if (!node || typeof node.closest !== "function") return false;
          return Boolean(node.closest("#" + ROOT_ID + ", .ag-cs-settings-sec, #ag-cs-settings-modal"));
        }
        function isOwnedDecorationNode(node) {
          if (!node || typeof node !== "object") return false;
          var cl = node.classList;
          if (cl && typeof cl.contains === "function") {
            if (cl.contains("ag-cs-model-glyph") || cl.contains("ag-pp-mini-keycap")) return true;
          }
          if (typeof node.getAttribute === "function") {
            if (node.getAttribute("data-ag-owned") === "1") return true;
          }
          return false;
        }
        function readCleanButtonLabel(btn, includeAria) {
          if (!btn) return "";
          var parts = [];
          function walk(node) {
            if (!node || isOwnedDecorationNode(node)) return;
            if (node.nodeType === 3) {
              parts.push(node.nodeValue || "");
              return;
            }
            if (node.childNodes && node.childNodes.length > 0) {
              for (var i = 0; i < node.childNodes.length; i += 1) {
                walk(node.childNodes[i]);
              }
              return;
            }
            if (node.children && node.children.length > 0) {
              var nonOwned = 0;
              for (var j = 0; j < node.children.length; j += 1) {
                var ch = node.children[j];
                if (isOwnedDecorationNode(ch)) continue;
                nonOwned += 1;
                walk(ch);
              }
              if (!nonOwned && typeof node._text === "string" && node._text) {
                parts.push(node._text);
              }
              return;
            }
            if (typeof node._text === "string") {
              parts.push(node._text);
            } else if (typeof node.textContent === "string") {
              parts.push(node.textContent);
            }
          }
          walk(btn);
          if (includeAria && typeof btn.getAttribute === "function") {
            var aria = btn.getAttribute("aria-label") || "";
            if (aria) parts.push(aria);
          }
          return parts.join(" ").replace(/\s+/g, " ").trim();
        }
        function readHostModelContextFromDomMenu(el, docRef) {
          if (!docRef || typeof docRef.querySelectorAll !== "function") return null;
          try {
            var nodes = docRef.querySelectorAll(
              '[data-testid="model-selector-panel"] [role="menuitem"], [data-testid="model-selector-panel"] [role="option"], [data-testid="model-selector-panel"] button, [role="menu"] [role="menuitem"], [role="listbox"] [role="option"]'
            );
            if (!nodes || nodes.length === 0) return null;
            var optsList = [];
            for (var i = 0; i < nodes.length; i += 1) {
              var itemNode = nodes[i];
              if (!itemNode || isInsideExcludedZoneForMenuScan(itemNode)) continue;
              var txt = typeof itemNode.textContent === "string" ? itemNode.textContent.replace(/\s+/g, " ").trim() : "";
              if (!txt) continue;
              var mid = typeof itemNode.getAttribute === "function" && (itemNode.getAttribute("data-model-id") || itemNode.getAttribute("data-value")) || "";
              optsList.push({
                label: txt,
                modelId: mid,
                _domNode: itemNode
              });
            }
            if (optsList.length === 0) return null;
            var currentText = el ? readCleanButtonLabel(el, false) : "";
            var selectedOpt = null;
            for (var j = 0; j < optsList.length; j += 1) {
              if (currentText && optsList[j].label === currentText) {
                selectedOpt = optsList[j];
                break;
              }
            }
            if (!selectedOpt && optsList.length > 0 && currentText) {
              selectedOpt = { label: currentText, modelId: "" };
            }
            return {
              modelOptions: optsList,
              selectedModel: selectedOpt,
              _isDomMenuCtx: true
            };
          } catch (e) {
            return null;
          }
        }
        function readHostModelContext(el, rt, docRef) {
          var mock = rt && rt.__agPeriodicMockHost;
          if (mock && typeof mock === "object") {
            if (typeof mock.getContext === "function") {
              var dyn = mock.getContext(el);
              if (dyn) return dyn;
            }
            if (Array.isArray(mock.modelOptions)) {
              return mock;
            }
          }
          var fiberCtx = readHostModelContextFromFiber(el);
          if (fiberCtx) return fiberCtx;
          var effectiveDoc = docRef || rt && rt.document || null;
          return readHostModelContextFromDomMenu(el, effectiveDoc);
        }
        function elementMatches(el, selector) {
          if (!el) return false;
          if (typeof el.matches === "function") return el.matches(selector);
          return false;
        }
        function isInsideExcludedZone(el) {
          if (!el || typeof el.closest !== "function") return false;
          return Boolean(
            el.closest(
              "#" + ROOT_ID + ', [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], .ag-cs-settings-sec, #ag-cs-settings-modal'
            )
          );
        }
        function isLikelyComposerToolbar(btn) {
          if (!btn || typeof btn.closest !== "function") return false;
          return Boolean(
            btn.closest(
              '[role="toolbar"], form, [data-testid*="composer"], [data-testid*="input"], .ag-cs-home-panel, footer'
            )
          );
        }
        function matchModelTriggerButton(target, rt, doc) {
          if (!target || typeof target.closest !== "function") return null;
          var btn = target.closest('button, [role="button"]');
          if (!btn) return null;
          if (isInsideExcludedZone(btn)) return null;
          if (elementMatches(btn, '[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]')) {
            return btn;
          }
          if (typeof btn.querySelector === "function" && btn.querySelector(".ag-cs-model-glyph")) {
            return btn;
          }
          var hasPopup = typeof btn.hasAttribute === "function" && btn.hasAttribute("aria-haspopup");
          if (hasPopup || isLikelyComposerToolbar(btn)) {
            var labelText = readCleanButtonLabel(btn, true);
            if (MODEL_TRIGGER_TEXT_RE.test(labelText) && readHostModelContext(btn, rt, doc)) {
              return btn;
            }
          }
          return null;
        }
        function isTriggerCandidateVisible(el) {
          if (!el || el.isConnected === false || el.hidden === true) return false;
          if (el.style && (el.style.display === "none" || el.style.visibility === "hidden")) return false;
          if (typeof el.closest === "function" && el.closest("[hidden], .hidden")) return false;
          if (typeof el.checkVisibility === "function") {
            try {
              if (!el.checkVisibility()) return false;
            } catch (e) {
            }
          }
          return true;
        }
        function isSubagentTriggerNode(el) {
          return Boolean(el && typeof el.closest === "function" && el.closest('[data-testid="subagent-tab-conversation"]'));
        }
        function isTriggerExpanded(el) {
          if (!el || typeof el.getAttribute !== "function") return false;
          return el.getAttribute("aria-expanded") === "true" || el.getAttribute("data-state") === "open" || typeof el.hasAttribute === "function" && el.hasAttribute("data-popup-open") && el.getAttribute("data-popup-open") !== "false";
        }
        function findTriggerWithinScope(scope) {
          if (!scope) return null;
          var sel = '[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]';
          if (elementMatches(scope, sel) && !isInsideExcludedZone(scope) && !isSubagentTriggerNode(scope) && scope.isConnected !== false) {
            return scope;
          }
          if (typeof scope.querySelectorAll === "function") {
            var list = scope.querySelectorAll(sel);
            var fallback = null;
            for (var i = 0; i < list.length; i += 1) {
              var cand = list[i];
              if (!cand || isInsideExcludedZone(cand) || isSubagentTriggerNode(cand)) continue;
              if (isTriggerCandidateVisible(cand)) return cand;
              if (!fallback) fallback = cand;
            }
            if (fallback) return fallback;
            var glyphs = scope.querySelectorAll(".ag-cs-model-glyph");
            for (var j = 0; j < glyphs.length; j += 1) {
              var g = glyphs[j];
              var gBtn = g && typeof g.closest === "function" ? g.closest('button, [role="button"]') : null;
              if (gBtn && !isInsideExcludedZone(gBtn) && !isSubagentTriggerNode(gBtn)) {
                if (isTriggerCandidateVisible(gBtn)) return gBtn;
                if (!fallback) fallback = gBtn;
              }
            }
            return fallback;
          }
          if (typeof scope.querySelector === "function") {
            var single = scope.querySelector(sel);
            if (single && !isInsideExcludedZone(single) && !isSubagentTriggerNode(single)) return single;
          }
          return null;
        }
        function isHintConnected(doc, node) {
          if (!node || typeof node !== "object" || node.isConnected === false) return false;
          if (node.parentNode) {
            var cur = node;
            var guard = 0;
            while (cur && guard < 64) {
              if (cur.isConnected === false) return false;
              if (doc && (cur === doc || cur === doc.body || cur === doc.documentElement)) return true;
              cur = cur.parentNode;
              guard += 1;
            }
            return false;
          }
          return true;
        }
        function findFallbackModelTrigger(doc, hintEl) {
          if (!doc || typeof doc.querySelector !== "function") return null;
          var paneSel = '[data-testid="agent-input-box"], [data-testid="conversation-view"], .surface-composer-card, [data-tiling-pane]';
          if (isHintConnected(doc, hintEl)) {
            var fromHintDirect = findTriggerWithinScope(hintEl);
            if (fromHintDirect) return fromHintDirect;
            if (typeof hintEl.closest === "function") {
              var hintPane = hintEl.closest(paneSel);
              if (hintPane) {
                var fromHintPane = findTriggerWithinScope(hintPane);
                if (fromHintPane) return fromHintPane;
              }
            }
          }
          var allTriggers = [];
          if (typeof doc.querySelectorAll === "function") {
            try {
              var nodes = doc.querySelectorAll('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
              for (var i = 0; i < nodes.length; i += 1) {
                var n = nodes[i];
                if (!n || isInsideExcludedZone(n) || isSubagentTriggerNode(n)) continue;
                allTriggers.push(n);
                if (isTriggerExpanded(n) && isTriggerCandidateVisible(n)) return n;
              }
            } catch (eAll) {
            }
          }
          try {
            var act = doc.activeElement;
            if (act && act !== doc.body && act !== doc.documentElement && !isInsideExcludedZone(act)) {
              var actDirect = findTriggerWithinScope(act);
              if (actDirect) return actDirect;
              if (typeof act.closest === "function") {
                var actPane = act.closest(paneSel);
                if (actPane) {
                  var fromActPane = findTriggerWithinScope(actPane);
                  if (fromActPane) return fromActPane;
                }
              }
            }
          } catch (eAct) {
          }
          var firstHidden = null;
          for (var k = 0; k < allTriggers.length; k += 1) {
            if (isTriggerCandidateVisible(allTriggers[k])) return allTriggers[k];
            if (!firstHidden) firstHidden = allTriggers[k];
          }
          if (firstHidden) return firstHidden;
          var explicit = doc.querySelector('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
          if (explicit && !isInsideExcludedZone(explicit)) return explicit;
          var glyph = doc.querySelector(".ag-cs-model-glyph");
          if (glyph && typeof glyph.closest === "function") {
            var gBtn = glyph.closest('button, [role="button"]');
            if (gBtn && !isInsideExcludedZone(gBtn)) return gBtn;
          }
          return null;
        }
        function isModelTriggerLocked(triggerBtn, doc) {
          var btn = triggerBtn || findFallbackModelTrigger(doc);
          var hint = "";
          if (btn) {
            try {
              if (btn.disabled === true || typeof btn.hasAttribute === "function" && btn.hasAttribute("disabled")) return true;
              if (typeof btn.getAttribute === "function") {
                if (btn.getAttribute("aria-disabled") === "true") return true;
                var dd = btn.getAttribute("data-disabled");
                if (dd !== null && dd !== void 0 && dd !== "false") return true;
                hint = (btn.getAttribute("aria-label") || "") + " " + (btn.getAttribute("title") || "");
                if (/cannot be changed while.*running|运行中.*无法切换/i.test(hint)) return true;
              }
              var cls = typeof btn.className === "string" ? btn.className : "";
              if (cls && cls.indexOf("cursor-not-allowed") !== -1) return true;
              if (/\/btw\b|messages sent after this turn|下一轮/i.test(hint)) return false;
            } catch (eBtn) {
            }
          }
          var scope = null, hasExplicitPane = false;
          if (btn && typeof btn.closest === "function") {
            scope = btn.closest('[data-testid="agent-input-box"]') || btn.closest('[data-testid="conversation-view"]');
            if (scope) hasExplicitPane = true;
          }
          if (!scope && !hasExplicitPane && doc && doc.activeElement && typeof doc.activeElement.closest === "function") {
            var actBox = doc.activeElement.closest('[data-testid="agent-input-box"]') || doc.activeElement.closest('[data-testid="conversation-view"]');
            if (actBox && !isSubagentTriggerNode(actBox)) scope = actBox;
          }
          if (!scope && !hasExplicitPane && doc && typeof doc.querySelectorAll === "function") {
            try {
              var boxes = doc.querySelectorAll('[data-testid="agent-input-box"]');
              for (var i = 0; i < boxes.length; i += 1) {
                if (boxes[i] && !isSubagentTriggerNode(boxes[i])) {
                  scope = boxes[i];
                  break;
                }
              }
            } catch (eBox) {
            }
          }
          if (scope && typeof scope.querySelector === "function") {
            try {
              var cancelBtn = scope.querySelector('[data-testid="input-cancel-button"]');
              if (cancelBtn && cancelBtn.hidden !== true && !(cancelBtn.style && cancelBtn.style.display === "none")) return true;
            } catch (eCan) {
            }
          }
          return false;
        }
        function collectVisibleModelTriggerButtons(doc) {
          var found = [];
          if (!doc || typeof doc.querySelectorAll !== "function") return found;
          var pushUnique = function(btn) {
            if (!btn || isInsideExcludedZone(btn)) return;
            if (found.indexOf(btn) === -1) found.push(btn);
          };
          try {
            var triggers = doc.querySelectorAll('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
            for (var i = 0; i < triggers.length; i += 1) {
              pushUnique(triggers[i]);
            }
            var glyphs = doc.querySelectorAll(".ag-cs-model-glyph");
            for (var j = 0; j < glyphs.length; j += 1) {
              var g = glyphs[j];
              if (g && typeof g.closest === "function") {
                pushUnique(g.closest('button, [role="button"]'));
              }
            }
          } catch (e) {
          }
          return found;
        }
        function dismissNativeHostMenu(ctx, doc) {
          if (ctx && typeof ctx.setIsOpen === "function") {
            try {
              ctx.setIsOpen(false);
            } catch (e) {
            }
          }
          if (!doc || typeof doc.querySelectorAll !== "function") return;
          try {
            var menus = doc.querySelectorAll(
              '[data-testid="model-selector-panel"], [data-radix-popper-content-wrapper] [role="menu"], [data-radix-popper-content-wrapper] [role="listbox"]'
            );
            for (var i = 0; i < menus.length; i += 1) {
              var menuEl = menus[i];
              if (menuEl && typeof menuEl.dispatchEvent === "function" && typeof KeyboardEvent === "function") {
                menuEl.dispatchEvent(
                  new KeyboardEvent("keydown", {
                    key: "Escape",
                    code: "Escape",
                    keyCode: 27,
                    bubbles: true,
                    cancelable: true
                  })
                );
              }
            }
          } catch (e) {
          }
        }
        function triggerDomMenuItemIfPresent(targetOption, doc) {
          if (!targetOption) return false;
          var domTarget = targetOption._domNode || targetOption.element || targetOption.el || null;
          if (!domTarget && doc && typeof doc.querySelectorAll === "function" && targetOption.label) {
            try {
              var items = doc.querySelectorAll(
                '[data-testid="model-selector-panel"] [role="menuitem"], [data-testid="model-selector-panel"] [role="option"], [data-testid="model-selector-panel"] button, [role="menu"] [role="menuitem"], [role="listbox"] [role="option"]'
              );
              for (var i = 0; i < items.length; i += 1) {
                var candidate = items[i];
                if (!candidate || candidate.classList && candidate.classList.contains("demo-native-item")) continue;
                var t = typeof candidate.textContent === "string" ? candidate.textContent.replace(/\s+/g, " ").trim() : "";
                if (t === targetOption.label) {
                  domTarget = candidate;
                  break;
                }
              }
            } catch (e) {
            }
          }
          if (!domTarget) return false;
          try {
            if (typeof domTarget.click === "function") {
              domTarget.click();
              return true;
            }
            if (typeof domTarget.dispatchEvent === "function") {
              domTarget.dispatchEvent({
                type: "click",
                button: 0,
                bubbles: true,
                cancelable: true,
                preventDefault: function() {
                },
                stopPropagation: function() {
                },
                stopImmediatePropagation: function() {
                }
              });
              return true;
            }
          } catch (e) {
          }
          return false;
        }
        function commitModelOption(ctx, targetOption, doc, onAfterCommit, anchorBtn) {
          if (!targetOption || !targetOption.label) return false;
          var applied = false;
          try {
            if (typeof targetOption.onClick === "function") {
              targetOption.onClick(targetOption);
              applied = true;
            } else if (typeof targetOption.click === "function" && !targetOption.nodeType) {
              targetOption.click();
              applied = true;
            }
            if (ctx && typeof ctx.onSelectModel === "function") {
              ctx.onSelectModel(targetOption);
              ctx.selectedModel = targetOption;
              applied = true;
            }
            if (ctx && typeof ctx.setModelConfigByLabelForConversation === "function") {
              ctx.setModelConfigByLabelForConversation(targetOption.label, ctx.conversationId, true);
              ctx.selectedModel = targetOption;
              triggerDomMenuItemIfPresent(targetOption, doc);
              if (typeof onAfterCommit === "function") onAfterCommit(targetOption);
              return true;
            }
            if (ctx && typeof ctx.unwrappedSetSelectedModel === "function") {
              var paneScope = anchorBtn && typeof anchorBtn.closest === "function" ? anchorBtn.closest('[data-testid="agent-input-box"], [data-testid="conversation-view"]') : null;
              var editor = (paneScope && typeof paneScope.querySelector === "function" ? paneScope.querySelector('[contenteditable="true"]') : null) || (doc && typeof doc.querySelector === "function" ? doc.querySelector('[contenteditable="true"]') : null);
              var prevActive = doc ? doc.activeElement : null;
              var blockEditorSteal = function(ev) {
                if (ev && typeof ev.stopPropagation === "function") ev.stopPropagation();
                if (editor && typeof editor.blur === "function") {
                  try {
                    editor.blur();
                  } catch (e) {
                  }
                }
              };
              if (editor && typeof editor.addEventListener === "function") {
                editor.addEventListener("focus", blockEditorSteal, true);
              }
              try {
                ctx.unwrappedSetSelectedModel(targetOption);
                ctx.selectedModel = targetOption;
                if (editor && doc && doc.activeElement === editor && typeof editor.blur === "function") {
                  try {
                    editor.blur();
                  } catch (e) {
                  }
                  if (prevActive && prevActive !== editor && typeof prevActive.focus === "function") {
                    try {
                      prevActive.focus();
                    } catch (e) {
                    }
                  }
                }
              } finally {
                if (editor && typeof editor.removeEventListener === "function") {
                  editor.removeEventListener("focus", blockEditorSteal, true);
                }
              }
              triggerDomMenuItemIfPresent(targetOption, doc);
              if (typeof onAfterCommit === "function") onAfterCommit(targetOption);
              return true;
            }
            if (ctx && typeof ctx.setCurrentModelConfigByLabel === "function") {
              ctx.setCurrentModelConfigByLabel(targetOption.label);
              ctx.selectedModel = targetOption;
              triggerDomMenuItemIfPresent(targetOption, doc);
              if (typeof onAfterCommit === "function") onAfterCommit(targetOption);
              return true;
            }
            if (triggerDomMenuItemIfPresent(targetOption, doc)) {
              if (ctx) ctx.selectedModel = targetOption;
              applied = true;
            } else if (ctx && ctx._isDomMenuCtx) {
              ctx.selectedModel = targetOption;
              applied = true;
            }
          } catch (e) {
          }
          if (applied && typeof onAfterCommit === "function") onAfterCommit(targetOption);
          return applied;
        }
        function commitOrchestratorPlannerPick(ctx, plannerOpt) {
          if (!ctx || !plannerOpt) return false;
          var pick = ctx.orchestratorPick;
          if (!pick || typeof pick !== "object") return false;
          var applied = false;
          try {
            var valToSelect = plannerOpt.value !== void 0 && plannerOpt.value !== null && plannerOpt.value !== "" ? plannerOpt.value : plannerOpt.modelId || plannerOpt.label;
            if (typeof pick.select === "function") {
              pick.select(valToSelect, plannerOpt);
              applied = true;
            }
            pick.model = plannerOpt;
          } catch (e) {
          }
          return applied;
        }
        function formatOrchElementCompactBadge(slotZ, optSlot) {
          var zNum = Number(slotZ) || 6;
          var sym = optSlot && optSlot.symbol ? String(optSlot.symbol) : zNum === 1 ? "H" : zNum === 10 ? "Ne" : zNum === 18 ? "Ar" : "C";
          if (sym.length === 1) return "0\xB7" + zNum + sym;
          return "0\xB7" + sym;
        }
        function resolveAuxTwoLetterBadgeCode(groupIdOrText, fallbackTitle) {
          var probe = (String(groupIdOrText || "") + " " + String(fallbackTitle || "")).toLowerCase();
          if (/\bopus\b|claude-opus/.test(probe)) return "OP";
          if (/\bsonnet\b|claude-sonnet/.test(probe)) return "SN";
          if (/\bhaiku\b|claude-haiku/.test(probe)) return "HK";
          if (/\b(?:claude|anthropic)\b/.test(probe)) return "CL";
          if (/\bflash\b/.test(probe)) return "FL";
          if (/\bcodex\b/.test(probe)) return "CX";
          if (/\b(?:gpt|openai|gpt-oss)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(probe)) return "GP";
          var cleaned = String(fallbackTitle || groupIdOrText || "AX").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
          return cleaned.slice(0, 2) || "AX";
        }
        function formatOrchAuxCompactBadge(auxIdOrText, fallbackTitle) {
          var probe = (String(auxIdOrText || "") + " " + String(fallbackTitle || "")).toLowerCase();
          if (/\bopus\b|claude-opus/.test(probe)) return "0\xB7Op";
          if (/\bsonnet\b|claude-sonnet/.test(probe)) return "0\xB7Sn";
          if (/\bhaiku\b|claude-haiku/.test(probe)) return "0\xB7Hk";
          if (/\b(?:claude|anthropic)\b/.test(probe)) return "0\xB7Cl";
          if (/\bflash\b/.test(probe)) return "0\xB7Fl";
          if (/\bcodex\b/.test(probe)) return "0\xB7Cx";
          if (/\b(?:gpt|openai|gpt-oss)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(probe)) return "0\xB7Gp";
          return "0\xB7Ax";
        }
        function findHostOrchestratorOption(fullAuxSlots, activeHostCtx, plannerNameHint) {
          var orchSlot = fullAuxSlots && fullAuxSlots[0] && fullAuxSlots[0].id === "orchestrator" ? fullAuxSlots[0] : null;
          if (orchSlot && Array.isArray(orchSlot.allOptions) && orchSlot.allOptions.length > 0) {
            if (plannerNameHint) {
              var hintLower = String(plannerNameHint).toLowerCase();
              for (var i = 0; i < orchSlot.allOptions.length; i += 1) {
                var cand = orchSlot.allOptions[i];
                if (cand && typeof cand.label === "string" && cand.label.toLowerCase().indexOf(hintLower) !== -1) {
                  return cand;
                }
              }
            }
            if (orchSlot.defaultOption) return orchSlot.defaultOption;
            return orchSlot.allOptions[0];
          }
          if (activeHostCtx && Array.isArray(activeHostCtx.modelOptions)) {
            for (var j = 0; j < activeHostCtx.modelOptions.length; j += 1) {
              var mo = activeHostCtx.modelOptions[j];
              if (mo && typeof mo.label === "string" && /orchestrator|编排|调度器/i.test(mo.label)) {
                return mo;
              }
            }
          }
          return { label: "Orchestrator", value: "orchestrator", modelId: "orchestrator" };
        }
        function resolvePlannerOptionForPick(orchRegistry, kind, zOrAuxId, effortCode, fallbackOpt) {
          if (orchRegistry) {
            var map = kind === "element" ? orchRegistry.plannerByZ && orchRegistry.plannerByZ.get(zOrAuxId) : orchRegistry.plannerByAuxId && orchRegistry.plannerByAuxId.get(zOrAuxId);
            if (map instanceof Map && map.size > 0) {
              if (effortCode && map.has(effortCode)) return map.get(effortCode);
              if (map.has("high")) return map.get("high");
              var firstVal = map.values().next();
              if (firstVal && !firstVal.done) return firstVal.value;
            }
          }
          return fallbackOpt || null;
        }
        function findMatchingEffortLevel(levels, rawEffort) {
          var want = normalizeEffortToken(rawEffort);
          if (!want || !Array.isArray(levels)) return null;
          for (var i = 0; i < levels.length; i += 1) {
            var lv = levels[i];
            if (!lv) continue;
            if (lv.effort === want || normalizeEffortToken(lv.effort) === want) return lv;
          }
          return null;
        }
        function resolveLevelForElement(entry, preferredEffort, rememberedLocal, rememberedShared) {
          if (!entry || !entry.levels || !entry.levels.length) return null;
          var candidates = [preferredEffort, rememberedLocal, rememberedShared, "high", "medium"];
          for (var c = 0; c < candidates.length; c += 1) {
            var hit = findMatchingEffortLevel(entry.levels, candidates[c]);
            if (hit) return hit;
          }
          return entry.levels[entry.levels.length - 1];
        }
        function resolveLevelForAuxSlot(auxSlot, preferredEffort, rememberedLocal, rememberedShared) {
          if (!auxSlot || !auxSlot.levels || !auxSlot.levels.length) return null;
          var candidates = [preferredEffort, rememberedLocal, rememberedShared, "high", "medium"];
          for (var c = 0; c < candidates.length; c += 1) {
            var hit = findMatchingEffortLevel(auxSlot.levels, candidates[c]);
            if (hit) return hit;
          }
          for (var j = 0; j < auxSlot.levels.length; j += 1) {
            if (auxSlot.defaultOption && auxSlot.levels[j].option === auxSlot.defaultOption) {
              return auxSlot.levels[j];
            }
          }
          return auxSlot.levels[0];
        }
        function syncHostWithActiveState(params) {
          var p = params || {};
          var doc = p.doc || null;
          var rt = p.root || (typeof globalThis !== "undefined" ? globalThis : null);
          var activeHostCtx = p.activeHostCtx || null;
          var orchLatched = Boolean(p.orchLatched);
          var selectedZ = p.selectedZ !== void 0 ? p.selectedZ : null;
          var selectedAuxIndex = p.selectedAuxIndex !== void 0 ? p.selectedAuxIndex : null;
          var availableByZ = p.availableByZ;
          var auxSlots = p.auxSlots || [];
          var fullAuxSlots = p.fullAuxSlots || auxSlots;
          var activeEffortByZ = p.activeEffortByZ;
          var activeEffortByAux = p.activeEffortByAux;
          var orchRegistry = p.orchRegistry || null;
          var slotByZ = p.slotByZ || null;
          var onAfterCommit = p.syncMiniKeycapBadges || p.onAfterCommit || null;
          var prevCommittedZ = p.activeCommittedElementZ !== void 0 ? p.activeCommittedElementZ : null;
          var inferOrchBadge = p.inferOrchCompactBadgeFromHost;
          var anchorBtn = p.anchorBtn || null;
          var result = {
            committed: false,
            hasModified: false,
            activeCommittedElementZ: prevCommittedZ,
            activeCommittedAuxBadge: p.activeCommittedAuxBadge || null
          };
          if (orchLatched) {
            if (selectedZ !== null && availableByZ && availableByZ.has(selectedZ)) {
              var elEntry = availableByZ.get(selectedZ);
              var elSlot = slotByZ && typeof slotByZ.get === "function" ? slotByZ.get(selectedZ) : null;
              var memElEff = getRememberedEffort(rt, doc, elEntry.baseName || elEntry.name, true, p);
              var prefElEff = activeEffortByZ && activeEffortByZ.get(selectedZ) || "";
              var elChosen = resolveLevelForElement(elEntry, "", prefElEff, memElEff);
              if (elChosen && activeEffortByZ) activeEffortByZ.set(selectedZ, elChosen.effort);
              if (elChosen) writeSharedEffortMemory(rt, doc, elEntry.baseName || elEntry.name, elChosen.effort, true, p);
              var elPlannerOpt = resolvePlannerOptionForPick(
                orchRegistry,
                "element",
                selectedZ,
                elChosen ? elChosen.effort : "high",
                elChosen ? elChosen.option : null
              );
              var orchOptEl = findHostOrchestratorOption(
                fullAuxSlots,
                activeHostCtx,
                elEntry.name || elSlot && elSlot.name || ""
              );
              result.activeCommittedElementZ = null;
              result.activeCommittedAuxBadge = {
                id: "orchestrator",
                label: orchOptEl.label,
                shortLabel: formatOrchElementCompactBadge(selectedZ, elSlot),
                miniKey: "orchestrator"
              };
              var didCommitOrchEl = commitModelOption(activeHostCtx, orchOptEl, doc, onAfterCommit, anchorBtn);
              var didPickEl = commitOrchestratorPlannerPick(activeHostCtx, elPlannerOpt);
              if (didCommitOrchEl || didPickEl) {
                result.committed = true;
                result.hasModified = true;
              }
              if (typeof onAfterCommit === "function") onAfterCommit();
              return result;
            }
            if (selectedAuxIndex !== null && selectedAuxIndex > 0 && auxSlots[selectedAuxIndex]) {
              var aSlot = auxSlots[selectedAuxIndex];
              var memAuxEff = getRememberedEffort(rt, doc, aSlot.title || aSlot.shortLabel, true, p);
              var prefAuxEff = activeEffortByAux && activeEffortByAux.get(selectedAuxIndex) || "";
              var aChosen = resolveLevelForAuxSlot(aSlot, "", prefAuxEff, memAuxEff);
              if (aChosen && activeEffortByAux) activeEffortByAux.set(selectedAuxIndex, aChosen.effort);
              if (aChosen) writeSharedEffortMemory(rt, doc, aSlot.title || aSlot.shortLabel, aChosen.effort, true, p);
              var aFallbackOpt = aChosen && aChosen.option || aSlot.defaultOption;
              var aPlannerOpt = resolvePlannerOptionForPick(
                orchRegistry,
                "aux",
                aSlot.id,
                aChosen ? aChosen.effort : "high",
                aFallbackOpt
              );
              var orchOptAux = findHostOrchestratorOption(fullAuxSlots, activeHostCtx, aSlot.shortLabel || aSlot.title || "");
              result.activeCommittedElementZ = null;
              result.activeCommittedAuxBadge = {
                id: "orchestrator",
                label: orchOptAux.label,
                shortLabel: formatOrchAuxCompactBadge(aSlot.id, aSlot.shortLabel || aSlot.title),
                miniKey: "orchestrator"
              };
              var didCommitOrchAux = commitModelOption(activeHostCtx, orchOptAux, doc, onAfterCommit, anchorBtn);
              var didPickAux = commitOrchestratorPlannerPick(activeHostCtx, aPlannerOpt);
              if (didCommitOrchAux || didPickAux) {
                result.committed = true;
                result.hasModified = true;
              }
              if (typeof onAfterCommit === "function") onAfterCommit();
              return result;
            }
            return result;
          }
          if (selectedZ !== null && availableByZ && availableByZ.has(selectedZ)) {
            var stEntry = availableByZ.get(selectedZ);
            var memStEff = getRememberedEffort(rt, doc, stEntry.baseName || stEntry.name, false, p);
            var prefStEff = activeEffortByZ && activeEffortByZ.get(selectedZ) || "";
            var stChosen = resolveLevelForElement(stEntry, "", prefStEff, memStEff);
            result.activeCommittedAuxBadge = null;
            result.activeCommittedElementZ = selectedZ;
            if (stChosen) {
              if (activeEffortByZ) activeEffortByZ.set(selectedZ, stChosen.effort);
              writeSharedEffortMemory(rt, doc, stEntry.baseName || stEntry.name, stChosen.effort, false, p);
              if (commitModelOption(activeHostCtx, stChosen.option, doc, onAfterCommit, anchorBtn)) {
                result.committed = true;
                result.hasModified = true;
              } else if (typeof onAfterCommit === "function") {
                onAfterCommit();
              }
            }
            return result;
          }
          if (selectedAuxIndex !== null && selectedAuxIndex >= 0 && auxSlots[selectedAuxIndex]) {
            var stAux = auxSlots[selectedAuxIndex];
            var memStAuxEff = getRememberedEffort(rt, doc, stAux.title || stAux.shortLabel, false, p);
            var prefStAuxEff = activeEffortByAux && activeEffortByAux.get(selectedAuxIndex) || "";
            var stAuxChosen = resolveLevelForAuxSlot(stAux, "", prefStAuxEff, memStAuxEff);
            var stOpt = stAuxChosen && stAuxChosen.option || stAux.defaultOption;
            if (stAuxChosen) {
              if (activeEffortByAux) activeEffortByAux.set(selectedAuxIndex, stAuxChosen.effort);
              if (stAux.id !== "orchestrator") {
                writeSharedEffortMemory(rt, doc, stAux.title || stAux.shortLabel, stAuxChosen.effort, false, p);
              }
            }
            var prevElemZForOrch = prevCommittedZ;
            result.activeCommittedElementZ = null;
            if (stOpt) {
              var stShortBadge = stAux.id === "orchestrator" ? prevElemZForOrch !== null ? formatOrchElementCompactBadge(
                prevElemZForOrch,
                slotByZ && typeof slotByZ.get === "function" ? slotByZ.get(prevElemZForOrch) : null
              ) : typeof inferOrchBadge === "function" ? inferOrchBadge(activeHostCtx, stOpt.label) : "0\xB76C" : resolveAuxTwoLetterBadgeCode(stAux.id, stAux.title || stOpt.label);
              result.activeCommittedAuxBadge = {
                id: stAux.id,
                label: stOpt.label,
                shortLabel: stShortBadge,
                miniKey: stAux.miniKey
              };
              if (commitModelOption(activeHostCtx, stOpt, doc, onAfterCommit, anchorBtn)) {
                result.committed = true;
                result.hasModified = true;
              } else if (typeof onAfterCommit === "function") {
                onAfterCommit();
              }
            }
          }
          return result;
        }
        return {
          ROOT_ID,
          DEFAULT_MAX_CONTEXT_TOKENS,
          EFFORT_MEMORY_KEY,
          EFFORT_ORDER,
          EFFORT_LABELS,
          MODEL_TRIGGER_TEXT_RE,
          EXCLUDED_FAMILY_RE,
          getReactFiber,
          readHostModelContextFromFiber,
          readHostModelContextFromDomMenu,
          readHostModelContext,
          commitModelOption,
          commitOrchestratorPlannerPick,
          triggerDomMenuItemIfPresent,
          syncHostWithActiveState,
          findFallbackModelTrigger,
          isModelTriggerLocked,
          collectVisibleModelTriggerButtons,
          matchModelTriggerButton,
          readCleanButtonLabel,
          dismissNativeHostMenu,
          readHostContextTelemetry,
          formatCompactTokensK,
          parseTokenStringNumber,
          suppressNativeTooltip,
          setHoldTooltipSuppression,
          setOpenTooltipSuppression,
          isEffortMemoryEnabled,
          normalizeEffortToken,
          readSharedEffortMemory,
          writeSharedEffortMemory,
          getRememberedEffort,
          isInsideExcludedZone,
          isInsideExcludedZoneForMenuScan,
          isLikelyComposerToolbar,
          isOwnedDecorationNode,
          formatOrchElementCompactBadge,
          formatOrchAuxCompactBadge,
          resolveAuxTwoLetterBadgeCode,
          findHostOrchestratorOption,
          resolvePlannerOptionForPick,
          resolveLevelForElement,
          resolveLevelForAuxSlot
        };
      }
    );
  }
});

// src/theme/client/deferred/periodic-2d.ts
var periodic_2d_exports = {};
__export(periodic_2d_exports, {
  create: () => createNativePeriodicPicker
});
module.exports = __toCommonJS(periodic_2d_exports);

// src/theme/client/runtime/native-periodic-2d.ts
var import_model_catalog = __toESM(require_model_catalog(), 1);
var import_orch_live_badge = __toESM(require_orch_live_badge(), 1);
var import_periodic_2d_style = __toESM(require_periodic_2d_style(), 1);
var import_periodic_2d_view = __toESM(require_periodic_2d_view(), 1);
var import_periodic_2d_sync = __toESM(require_periodic_2d_sync(), 1);
var import_periodic_2d_picker = __toESM(require_periodic_2d_picker(), 1);

// src/theme/client/runtime/native-periodic-bridge.ts
var import_host_bridge = __toESM(require_host_bridge(), 1);
function periodicNativeContext(options) {
  const state = options.getState();
  const modelOptions = state.groups.flatMap((group) => group.models.flatMap((model) => {
    const levels = model.reasoning?.efforts.length ? model.reasoning.efforts : [{ id: void 0, name: "" }];
    return levels.map((level) => ({
      label: `${model.name} [${group.name}]${level.name ? ` (${level.name})` : ""}`,
      description: model.description ?? "",
      value: JSON.stringify([group.id, model.id, level.id ?? null]),
      nativeSelection: { provider: group.id, model: model.id, ...level.id === void 0 ? {} : { reasoningEffort: level.id } }
    }));
  }));
  const selectedModel = modelOptions.find((option) => {
    const selection = option.nativeSelection;
    if (selection.provider !== state.current?.provider || selection.model !== state.current.model) return false;
    const model = state.groups.find((group) => group.id === selection.provider)?.models.find((model2) => model2.id === selection.model);
    return selection.reasoningEffort === (state.current.reasoningEffort ?? model?.reasoning?.defaultEffort);
  }) ?? null;
  return {
    modelOptions,
    selectedModel,
    unwrappedSetSelectedModel(option) {
      const selection = option.nativeSelection;
      if (!selection || options.getState().pending !== null || !modelOptions.some((candidate) => candidate.nativeSelection === selection)) return;
      void options.select(selection).then((result) => {
        if (!result.ok) options.onError(new Error(result.error?.message ?? "The host refused the model selection."));
      }).catch(options.onError);
    }
  };
}
function createNativePeriodicBridge(options) {
  const doc = options.doc ?? document;
  const win = options.win ?? window;
  const trigger = () => [...doc.querySelectorAll('[data-composer-card] button[aria-haspopup="menu"]')].find((button) => button.querySelector("[data-provider-id][data-model-id]") || /选择模型|Select model/i.test(button.getAttribute("aria-label") ?? "")) ?? null;
  const locked = (button) => {
    const state = options.getState();
    return !state.groups.some((group) => group.models.length) || Boolean(button?.disabled && state.pending === null);
  };
  const bridge = {
    ...import_host_bridge.default,
    readHostModelContext: () => periodicNativeContext(options),
    readCleanButtonLabel: (button) => button?.textContent?.trim() ?? "",
    collectVisibleModelTriggerButtons: () => {
      const button = trigger();
      return button && button.getClientRects().length ? [button] : [];
    },
    findFallbackModelTrigger: trigger,
    matchModelTriggerButton: () => null,
    isModelTriggerLocked: locked,
    readHostContextTelemetry: () => ({
      available: false,
      reason: "offline",
      usedTokens: null,
      maxTokens: null,
      pct: null,
      kvCacheRate: null,
      pulsePoints: null,
      usedLabel: "\u2014",
      maxLabel: "\u2014",
      freeLabel: "\u2014",
      ratio: null,
      percentText: "\u2014",
      cacheText: "\u2014",
      tpsText: "\u2014",
      healthLevel: "offline",
      pulse: null
    }),
    setHoldTooltipSuppression: () => {
    },
    setOpenTooltipSuppression: () => {
    }
  };
  return { doc, win, bridge, trigger, locked };
}

// src/theme/client/runtime/native-periodic-2d.ts
function createNativePeriodicPicker(options) {
  const { doc, win, bridge, trigger, locked } = createNativePeriodicBridge(options);
  const controller = import_periodic_2d_picker.default.mountPeriodicPicker({ root: win, doc, hostBridge: bridge, mode: "on" });
  return {
    open() {
      const button = trigger();
      if (!button || options.getState().pending !== null || locked(button)) return false;
      return controller.open(button);
    },
    destroy() {
      controller.destroy();
    },
    getStatus() {
      return controller.getStatus();
    }
  };
}

function __prismEnsureStyles(){for(const [id,css] of __prismStyles){if(!document.querySelector('style[data-prism-package-style='+JSON.stringify(id)+']')){const tag=document.createElement('style');tag.dataset.prismPackageStyle=id;tag.textContent=css;document.head.appendChild(tag)}}}

const output={...module.exports};for(const name of ['create','component']){const original=output[name];if(typeof original==='function')output[name]=function(...args){__prismEnsureStyles();return original(...args)}}return output}});
