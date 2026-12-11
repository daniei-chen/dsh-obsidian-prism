import type { ReactNode } from 'react'
import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import { WALLPAPER_THEME_COPY } from '../../shared/wallpaper-theme-copy.ts'
import type { WallpaperResetField } from '../../shared/wallpaper-recipes.ts'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
import { matchingWallpaperOpticalPreset, type WallpaperOpticalPreset, type WallpaperOpticalVisual } from '../../shared/wallpaper-optical-presets.ts'
import css from './PrismSettings.module.css'

const COPY = {
  en: ['Source', 'Local media', 'Built-in optical world', 'Obsidian caustics', 'Daylight blinds', 'Liquid mica', 'Stage', 'Melt', 'Island', 'Aperture', 'Director mood', 'Auto', 'Editorial', 'Focus', 'Immersive', 'Focal point', 'Left', 'Center', 'Right', 'Adaptive tint', 'Bottom aura', 'Film grain', 'Reading contrast protection', 'Surface cohesion'],
  'zh-CN': ['背景来源', '本地媒体', '内置光学世界', '黑曜焦散', '日光百叶', '液态云母', '舞台', '融入', '浮岛', '光圈', '导演氛围', '自动', '编辑', '专注', '沉浸', '焦点', '左侧', '居中', '右侧', '自适应色调', '底部光晕', '胶片颗粒', '阅读对比度保护', '表面色彩融合'],
  'zh-TW': ['背景來源', '本機媒體', '內建光學世界', '黑曜焦散', '日光百葉', '液態雲母', '舞台', '融入', '浮島', '光圈', '導演氛圍', '自動', '編輯', '專注', '沉浸', '焦點', '左側', '置中', '右側', '自適應色調', '底部光暈', '膠片顆粒', '閱讀對比保護', '表面色彩融合'],
  ja: ['背景ソース', 'ローカルメディア', '内蔵の光学背景', '黒曜の光', '日光ブラインド', '液体マイカ', 'ステージ', '融合', 'アイランド', '開口', '演出', '自動', '編集', '集中', '没入', '焦点', '左', '中央', '右', '適応色調', '下部の光', 'フィルム粒子', '読みやすさを保護', '表面の色の調和'],
  ko: ['배경 소스', '로컬 미디어', '내장 광학 배경', '흑요석 빛', '햇빛 블라인드', '액체 운모', '무대', '혼합', '섬', '조리개', '연출 분위기', '자동', '편집', '집중', '몰입', '초점', '왼쪽', '가운데', '오른쪽', '적응형 색조', '하단 빛', '필름 입자', '읽기 대비 보호', '표면 색상 조화'],
  de: ['Quelle', 'Lokale Medien', 'Integrierter optischer Hintergrund', 'Obsidianlicht', 'Sonnenjalousien', 'Flüssiger Glimmer', 'Bühne', 'Verschmelzen', 'Insel', 'Blende', 'Stimmung', 'Auto', 'Redaktionell', 'Fokus', 'Immersiv', 'Brennpunkt', 'Links', 'Mitte', 'Rechts', 'Adaptive Tönung', 'Unteres Leuchten', 'Filmkorn', 'Lesekontrast schützen', 'Farbharmonie der Flächen'],
  es: ['Origen', 'Medio local', 'Fondo óptico integrado', 'Cáusticas de obsidiana', 'Persianas de luz', 'Mica líquida', 'Escenario', 'Fusión', 'Isla', 'Apertura', 'Ambiente', 'Auto', 'Editorial', 'Concentración', 'Inmersión', 'Punto focal', 'Izquierda', 'Centro', 'Derecha', 'Tinte adaptativo', 'Aura inferior', 'Grano de película', 'Proteger contraste de lectura', 'Armonía de superficies'],
  fr: ['Source', 'Média local', 'Fond optique intégré', 'Caustiques d’obsidienne', 'Stores de lumière', 'Mica liquide', 'Scène', 'Fusion', 'Îlot', 'Ouverture', 'Ambiance', 'Auto', 'Éditorial', 'Concentration', 'Immersion', 'Point focal', 'Gauche', 'Centre', 'Droite', 'Teinte adaptative', 'Aura inférieure', 'Grain de film', 'Protéger le contraste du texte', 'Harmonie des surfaces'],
  tr: ['Kaynak', 'Yerel medya', 'Dahili optik arka plan', 'Obsidyen ışığı', 'Gün ışığı panjurları', 'Sıvı mika', 'Sahne', 'Birleşim', 'Ada', 'Açıklık', 'Yönetmen havası', 'Otomatik', 'Editoryal', 'Odak', 'Sürükleyici', 'Odak noktası', 'Sol', 'Orta', 'Sağ', 'Uyarlanabilir renk', 'Alt ışık', 'Film tanesi', 'Okuma kontrastını koru', 'Yüzey renk uyumu'],
} satisfies Record<PrismLocaleCode, string[]>

const LIVING_COPY: Record<PrismLocaleCode, [string, string]> = {
  en: ['Video ambient light', 'Home artwork plaque'], 'zh-CN': ['视频环境光', '首页壁纸铭牌'],
  'zh-TW': ['影片環境光', '首頁桌布銘牌'], ja: ['動画の環境光', 'ホームの壁紙プレート'],
  ko: ['동영상 주변 조명', '홈 배경화면 명패'], de: ['Video-Umgebungslicht', 'Bildplakette auf der Startseite'],
  es: ['Luz ambiental del vídeo', 'Placa del fondo en inicio'], fr: ['Lumière ambiante vidéo', 'Plaque du fond à l’accueil'],
  tr: ['Video ortam ışığı', 'Ana sayfa eser plakası'],
}
const DEPTH_COPY: Record<PrismLocaleCode, string> = {
  en: 'Artwork foreground depth', 'zh-CN': '壁纸前景景深', 'zh-TW': '桌布前景景深',
  ja: '壁紙の前景の奥行き', ko: '배경화면 전경 깊이', de: 'Vordergrundtiefe des Bildes',
  es: 'Profundidad del primer plano', fr: 'Profondeur du premier plan', tr: 'Eser ön plan derinliği',
}

const BRAND_COPY: Record<PrismLocaleCode, string> = {
  en: 'Brand resonance', 'zh-CN': '品牌共振', 'zh-TW': '品牌共振',
  ja: 'ブランドの共鳴', ko: '브랜드 공명', de: 'Markenresonanz',
  es: 'Resonancia de marca', fr: 'Résonance de marque', tr: 'Marka rezonansı',
}

const PRESET_COPY: Record<PrismLocaleCode, [string, string, string, string]> = {
  en: ['Optical presets', 'Focus', 'Balanced', 'Airy'],
  'zh-CN': ['光学档位', '专注', '均衡', '通透'], 'zh-TW': ['光學檔位', '專注', '均衡', '通透'],
  ja: ['光学プリセット', '集中', 'バランス', '開放的'], ko: ['광학 프리셋', '집중', '균형', '개방감'],
  de: ['Optische Voreinstellungen', 'Fokus', 'Ausgewogen', 'Luftig'],
  es: ['Preajustes ópticos', 'Concentración', 'Equilibrado', 'Aireado'],
  fr: ['Préréglages optiques', 'Concentration', 'Équilibré', 'Aéré'],
  tr: ['Optik ön ayarlar', 'Odak', 'Dengeli', 'Ferah'],
}

const ACTIVITY_COPY: Record<PrismLocaleCode, [string, string, string, string]> = {
  en: ['Wallpaper activity', 'Static', 'Ambient', 'Reactive'],
  'zh-CN': ['壁纸动态', '静态', '环境动效', '随会话响应'],
  'zh-TW': ['桌布動態', '靜態', '環境動效', '隨對話反應'],
  ja: ['壁紙の動き', '静止', 'アンビエント', '会話に反応'],
  ko: ['배경화면 움직임', '정적', '주변 효과', '대화에 반응'],
  de: ['Hintergrundbewegung', 'Statisch', 'Umgebungseffekte', 'Reaktiv'],
  es: ['Movimiento del fondo', 'Estático', 'Ambiental', 'Reactivo'],
  fr: ['Animation du fond', 'Statique', 'Ambiante', 'Réactive'],
  tr: ['Duvar kâğıdı hareketi', 'Statik', 'Ortam efektleri', 'Tepkisel'],
}

type RenderReset = (field: WallpaperResetField, value: unknown, label: string) => ReactNode

export function WallpaperOpticsControls({ value, locale, onChange, renderReset, onApplyPreset, visual }: {
  value: WallpaperOptics; locale: PrismLocaleCode; onChange(patch: Partial<WallpaperOptics>): void
  renderReset?: RenderReset
  onApplyPreset?(preset: WallpaperOpticalPreset): void
  visual?: WallpaperOpticalVisual
}) {
  const copy = COPY[locale] ?? COPY.en
  const [activity, staticLabel, ambient, reactive] = ACTIVITY_COPY[locale]
  const activePreset = visual ? matchingWallpaperOpticalPreset(visual) : value.preset
  const select = (key: 'source' | 'builtinId' | 'stage' | 'directorMood' | 'focalMode', label: number, options: Array<[string, number]>) => (
    <div className={css.row}>
      <label className={css.wallpaperControlLabel}>
        <span className={css.rowTitle}>{copy[label]}</span>
        <select className={css.wbSelect} data-prism-wallpaper-field={key} value={value[key]} onChange={event => onChange({ [key]: event.target.value })}>
          {options.map(([id, text]) => <option key={id} value={id}>{copy[text]}</option>)}
        </select>
      </label>
      {key !== 'source' && key !== 'builtinId' && renderReset?.(key, value[key], copy[label])}
    </div>
  )
  return <div data-prism-wallpaper-optics="">
    {select('source', 0, [['local', 1], ['builtin', 2]])}
    {value.source === 'builtin' && select('builtinId', 2, [['obsidian-caustics', 3], ['daylight-blinds', 4], ['liquid-mica', 5]])}
    {select('stage', 6, [['melt', 7], ['island', 8], ['aperture', 9]])}
    {select('directorMood', 10, [['auto', 11], ['editorial', 12], ['focus', 13], ['immersive', 14]])}
    {onApplyPreset && <div className={`${css.row} ${css.wallpaperPresetRow}`}>
      <span className={css.rowTitle}>{PRESET_COPY[locale][0]}</span>
      <div role="group" aria-label={PRESET_COPY[locale][0]} className={`${css.segmented} ${css.wallpaperPresetGroup}`}>
        {(['focus', 'balanced', 'airy'] as const).map((preset, index) => <button key={preset} type="button"
          className={activePreset === preset ? `${css.segBtn} ${css.segBtnActive}` : css.segBtn}
          data-prism-wallpaper-optical-preset={preset} aria-pressed={activePreset === preset}
          onClick={() => onApplyPreset(preset)}>{PRESET_COPY[locale][index + 1]}</button>)}
      </div>
    </div>}
    <label className={css.row}>
      <span className={css.rowTitle}>{activity}</span>
      <select className={css.wbSelect} data-prism-wallpaper-field="vibe" value={value.vibe}
        onChange={event => onChange({ vibe: event.target.value as WallpaperOptics['vibe'] })}>
        <option value="static">{staticLabel}</option>
        <option value="ambient">{ambient}</option>
        <option value="reactive">{reactive}</option>
      </select>
    </label>
    {value.source === 'local' && select('focalMode', 15, [['auto', 11], ['left', 16], ['center', 17], ['right', 18]])}
    {(['adaptiveTint', 'bottomAura', 'filmGrain', 'wcagLock'] as const).map((key, index) => <div key={key} className={css.row}>
      <label className={css.wallpaperControlLabel}>
        <span className={css.rowTitle}>{copy[19 + index]}</span>
        <input type="checkbox" data-prism-wallpaper-field={key} checked={value[key]} onChange={event => onChange({ [key]: event.target.checked })} />
      </label>
      {(key === 'adaptiveTint' || key === 'bottomAura') && renderReset?.(key, value[key], copy[19 + index])}
    </div>)}
    <div className={css.row}>
      <label className={css.wallpaperControlLabel}>
        <span className={css.rowTitle}>{BRAND_COPY[locale]}</span>
        <input type="checkbox" data-prism-wallpaper-field="brandResonance" checked={value.brandResonance}
          onChange={event => onChange({ brandResonance: event.target.checked })} />
      </label>
      {renderReset?.('brandResonance', value.brandResonance, BRAND_COPY[locale])}
    </div>
    {(['ambilight', 'homePlaque'] as const).map((key, index) => <label key={key} className={css.row}>
      <span className={css.rowTitle}>{LIVING_COPY[locale][index]}</span>
      <input type="checkbox" data-prism-wallpaper-field={key} checked={value[key]} onChange={event => onChange({ [key]: event.target.checked })} />
    </label>)}
    <label className={css.row}>
      <span className={css.rowTitle}>{DEPTH_COPY[locale]}</span>
      <input type="checkbox" data-prism-wallpaper-field="depthSandwich" checked={value.depthSandwich !== 'off'} onChange={event => onChange({ depthSandwich: event.target.checked ? 'auto' : 'off' })} />
    </label>
    <label className={css.row}>
      <span className={css.rowTitle}>{WALLPAPER_THEME_COPY[locale][0]}</span>
      <input type="checkbox" data-prism-wallpaper-field="pauseOnLightTheme" checked={value.pauseOnLightTheme}
        onChange={event => onChange({ pauseOnLightTheme: event.target.checked })} />
    </label>
    <label className={css.row}>
      <span className={css.rowTitle}>{copy[23]}</span>
      <input type="range" min={0} max={1} step={0.05} value={value.surfaceCohesion} data-prism-wallpaper-field="surfaceCohesion"
        onChange={event => onChange({ surfaceCohesion: Number(event.target.value) })} />
    </label>
  </div>
}
