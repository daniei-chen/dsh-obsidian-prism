/** Native Hero frame: a centred greeting with the resident input docked from the first message. */
import { PrismWhaleEmblem } from './theme/client/ui/PrismWhaleEmblem.tsx'

/** Wrap the native scroll body without replacing its editor, session, or workspace controls. */
export function NativeHomeFrame({ hero, children, useStore }) {
  const enabled = useStore(state => state.settings.enabled)
  const logoInk = useStore(state => state.settings.logoInk)
  const accentTone = useStore(state => state.settings.accentTone)
  const locale = useStore(state => state.localeCode)
  const [title, preview] = ({
    'zh-CN': ['探索未至之境', '预览版'], 'zh-TW': ['探索未至之境', '預覽版'],
    en: ['Explore the uncharted', 'Preview'], ja: ['未知の世界へ', 'プレビュー'],
    ko: ['미지의 세계를 탐험하세요', '미리 보기'], es: ['Explora lo desconocido', 'Vista previa'],
    fr: ['Explorez de nouveaux horizons', 'Aperçu'], de: ['Entdecke neue Horizonte', 'Vorschau'],
    tr: ['Bilinmeyeni keşfedin', 'Önizleme'],
  }[locale] ?? ['Explore the uncharted', 'Preview'])
  return <div className="prism-native-frame" data-prism-home-frame={hero && enabled ? '' : undefined}>
    {children}
    {hero && enabled && <div className="prism-native-greeting" data-prism-home-heading="">
      <PrismWhaleEmblem size={34} logoInk={logoInk} accentTone={accentTone} />
      <h1>{title}</h1><span className="prism-native-preview">{preview}</span>
    </div>}
  </div>
}
