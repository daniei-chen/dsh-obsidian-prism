/**
 * Mounts plugin-owned global Prism stylesheets into `<head>` via `ctx.effect`
 * so disabling or unloading the plugin cleanly removes every injected tag.
 */

import type { Context } from '@deepseek-ai/cordis'
import prismCoreCss from './styles/prism-core.css?inline'

const PLUGIN_ID = '@deepseek-ai/dsh-client-ui-prism'

/**
 * Mount the global Prism optical stylesheet for the lifetime of `ctx`.
 * @param ctx - Owning plugin Cordis context.
 */
export function installPrismStyles(ctx: Context): void {
  /* v8 ignore next -- SSR guard when document is absent outside browser */
  if (typeof document === 'undefined') return
  ctx.effect(() => {
    const tag = document.createElement('style')
    tag.dataset.plugin = PLUGIN_ID
    tag.dataset.pluginCss = `${PLUGIN_ID}/prism-core.css`
    tag.textContent = prismCoreCss
    document.head.appendChild(tag)
    return () => {
      tag.remove()
    }
  }, 'ui-prism: prism-core stylesheet')
}
