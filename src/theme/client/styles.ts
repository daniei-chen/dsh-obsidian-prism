/**
 * Mounts plugin-owned global Prism stylesheets into `<head>` via `ctx.effect`
 * so disabling or unloading the plugin cleanly removes every injected tag.
 */

import type { Context } from '@deepseek-ai/cordis'
import prismCoreCss from './styles/prism-core.css?inline'
import prismUserBubblesCss from './styles/prism-user-bubbles.css?inline'
import prismPermissionIconsCss from './styles/prism-permission-icons.css?inline'
import prismWorkbenchCss from './styles/prism-workbench.css?inline'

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
    const bubbleTag = document.createElement('style')
    bubbleTag.dataset.plugin = PLUGIN_ID
    bubbleTag.dataset.pluginCss = `${PLUGIN_ID}/prism-user-bubbles.css`
    bubbleTag.textContent = prismUserBubblesCss
    document.head.appendChild(bubbleTag)
    const permissionTag = document.createElement('style')
    permissionTag.dataset.plugin = PLUGIN_ID
    permissionTag.dataset.pluginCss = `${PLUGIN_ID}/prism-permission-icons.css`
    permissionTag.textContent = prismPermissionIconsCss
    document.head.appendChild(permissionTag)
    const workbenchTag = document.createElement('style')
    workbenchTag.dataset.plugin = PLUGIN_ID
    workbenchTag.dataset.pluginCss = `${PLUGIN_ID}/prism-workbench.css`
    workbenchTag.textContent = prismWorkbenchCss
    document.head.appendChild(workbenchTag)
    return () => {
      workbenchTag.remove()
      permissionTag.remove()
      bubbleTag.remove()
      tag.remove()
    }
  }, 'ui-prism: prism-core stylesheet')
}
