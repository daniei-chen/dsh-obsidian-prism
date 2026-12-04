/** Native Hero frame: a centred greeting with the resident input docked from the first message. */
import { PrismWhaleEmblem } from '../../packages/client/ui-prism/src/client/ui/PrismWhaleEmblem.tsx'

/** Wrap the native scroll body without replacing its editor, session, or workspace controls. */
export function NativeHomeFrame({ hero, children, useStore }) {
  const enabled = useStore(state => state.settings.enabled)
  const logoInk = useStore(state => state.settings.logoInk)
  const accentTone = useStore(state => state.settings.accentTone)
  return <div className="prism-native-frame" data-prism-home-frame={hero && enabled ? '' : undefined}>
    {children}
    {hero && enabled && <div className="prism-native-greeting" data-prism-home-heading="">
      <PrismWhaleEmblem size={34} logoInk={logoInk} accentTone={accentTone} />
      <h1>探索未至之境</h1><span className="prism-native-preview">预览版</span>
    </div>}
  </div>
}
