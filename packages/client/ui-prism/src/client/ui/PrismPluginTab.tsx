import type { PropsRuntime, PropsStore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { DEEPY_WHALE_ART_URL } from '../assets/deepy-whale.ts'
import type { createPrismStore } from '../store.ts'
import css from './PrismPluginTab.module.css'

const RELEASE = 'v0.0.1-rc.1'
const RELEASES = 'https://github.com/daniei-chen/dsh-obsidian-prism/releases'

const copy = {
  'zh-CN': {
    description: '适配 DeepSeek Harness 的光学主题，带有像素小鲸、原生推理滑条和上下文海浪。',
    version: '当前版本', channel: '升级渠道', preview: '实测版',
    releases: '查看新版', guide: '在 GitHub 下载并手动安装新版。',
  },
  'zh-TW': {
    description: '為 DeepSeek Harness 打造的光學主題，包含像素小鯨、原生推理滑桿和上下文海浪。',
    version: '目前版本', channel: '更新管道', preview: '實測版',
    releases: '查看新版', guide: '在 GitHub 下載並手動安裝新版。',
  },
  en: {
    description: 'An optical theme for DeepSeek Harness, with a pixel whale, native reasoning slider, and context wave.',
    version: 'Installed version', channel: 'Update channel', preview: 'Preview',
    releases: 'View releases', guide: 'Download and install updates from GitHub.',
  },
}

type PrismPluginTabProps = PropsRuntime<'settings.plugins.tab'> & PropsStore<ReturnType<typeof createPrismStore>>

export function PrismPluginTab({ useStore }: PrismPluginTabProps) {
  const locale = useStore(state => state.localeCode)
  const text = locale === 'zh-CN' || locale === 'zh-TW' ? copy[locale] : copy.en
  return (
    <article className={css.card} data-prism-plugin-card="" aria-label="DSH Obsidian Prism">
      <header className={css.header}>
        <div className={css.whale} aria-hidden="true">
          <img src={DEEPY_WHALE_ART_URL} alt="" width={64} height={32} />
        </div>
        <div className={css.identity}>
          <h3>DSH Obsidian Prism</h3>
          <p>{text.description}</p>
        </div>
      </header>
      <div className={css.footer}>
        <dl className={css.meta}>
          <div><dt>{text.version}</dt><dd data-prism-release="">{RELEASE}</dd></div>
          <div><dt>{text.channel}</dt><dd><span className={css.channel}>{text.preview}</span></dd></div>
        </dl>
        <div className={css.actions}>
          <a className={css.link} href={RELEASES} target="_blank" rel="noopener noreferrer">
            {text.releases}<span aria-hidden="true">↗</span>
          </a>
          <p>{text.guide}</p>
        </div>
      </div>
    </article>
  )
}
