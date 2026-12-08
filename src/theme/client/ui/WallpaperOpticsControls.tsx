import type { WallpaperOptics } from '../../shared/wallpaper-optics.ts'
import type { PrismLocaleCode } from '../../shared/i18n.ts'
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

export function WallpaperOpticsControls({ value, locale, onChange }: {
  value: WallpaperOptics; locale: PrismLocaleCode; onChange(patch: Partial<WallpaperOptics>): void
}) {
  const copy = COPY[locale] ?? COPY.en
  const select = (key: 'source' | 'builtinId' | 'stage' | 'directorMood' | 'focalMode', label: number, options: Array<[string, number]>) => (
    <label className={css.row}>
      <span className={css.rowTitle}>{copy[label]}</span>
      <select className={css.wbSelect} data-prism-wallpaper-field={key} value={value[key]} onChange={event => onChange({ [key]: event.target.value })}>
        {options.map(([id, text]) => <option key={id} value={id}>{copy[text]}</option>)}
      </select>
    </label>
  )
  return <div data-prism-wallpaper-optics="">
    {select('source', 0, [['local', 1], ['builtin', 2]])}
    {value.source === 'builtin' && select('builtinId', 2, [['obsidian-caustics', 3], ['daylight-blinds', 4], ['liquid-mica', 5]])}
    {select('stage', 6, [['melt', 7], ['island', 8], ['aperture', 9]])}
    {select('directorMood', 10, [['auto', 11], ['editorial', 12], ['focus', 13], ['immersive', 14]])}
    {value.source === 'local' && select('focalMode', 15, [['auto', 11], ['left', 16], ['center', 17], ['right', 18]])}
    {(['adaptiveTint', 'bottomAura', 'filmGrain', 'wcagLock'] as const).map((key, index) => <label key={key} className={css.row}>
      <span className={css.rowTitle}>{copy[19 + index]}</span>
      <input type="checkbox" data-prism-wallpaper-field={key} checked={value[key]} onChange={event => onChange({ [key]: event.target.checked })} />
    </label>)}
    <label className={css.row}>
      <span className={css.rowTitle}>{copy[23]}</span>
      <input type="range" min={0} max={1} step={0.05} value={value.surfaceCohesion} data-prism-wallpaper-field="surfaceCohesion"
        onChange={event => onChange({ surfaceCohesion: Number(event.target.value) })} />
    </label>
  </div>
}
