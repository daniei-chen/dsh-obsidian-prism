/** Native catalog brand marks; identity uses IDs and names, never descriptions. */
import { IconApiOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import { MODEL_BRAND_ASSETS, MODEL_COLOR_BRAND_ASSETS } from './model-brand-assets.ts'
import css from './ModelBrandIcon.module.css'

type Brand = keyof typeof MODEL_BRAND_ASSETS
type Identity = { readonly id: string; readonly name: string }
type ProviderIdentity = Identity & { readonly models?: readonly Identity[] | undefined }

const BRAND_COLORS: Readonly<Record<Brand | 'generic', string>> = {
  deepseek: '#2f80ed', openai: '#10a37f', gemini: '#4285f4', claude: '#d97757',
  qwen: '#6155d9', zai: '#4f6ef7', kimi: '#1479ff', moonshot: '#6c5ce7',
  minimax: '#ef6c4d', mistral: '#f28b30', meta: '#4384ff', doubao: '#3370ff',
  grok: '#111111', perplexity: '#20b8a6', cohere: '#39594d',
  stepfun: '#1677ff', baichuan: '#2d6cdf', ai21: '#7057ff',
  baidu: '#2932e1', tencent: '#2f7df6', generic: '#8b5cf6',
}

const MODEL_RULES: readonly (readonly [Brand, RegExp])[] = [
  ['deepseek', /deepseek|深度求索/i],
  ['claude', /claude/i],
  ['gemini', /gemini/i],
  ['qwen', /qwen|qwq|qvq|通义|千问/i],
  ['zai', /\b(?:glm\d*|chatglm\d*|zhipu|zai)\b|z\.ai|智谱/i],
  ['kimi', /kimi/i],
  ['moonshot', /moonshot|月之暗面/i],
  ['minimax', /minimax|abab|海螺/i],
  ['mistral', /mistral|mixtral|codestral|devstral|magistral|ministral|pixtral/i],
  ['meta', /\bmeta\b|llama/i],
  ['doubao', /doubao|豆包|seed[- ]?(?:\d|oss|coder)/i],
  ['grok', /grok|x\.ai|\bxai\b/i],
  ['openai', /\bgpt(?:\b|\d)|\bo[134](?:\b|[-\d])|\bcodex(?:\b|[-/])|\bchatgpt\b/i],
]
const PROVIDER_RULES: readonly (readonly [Brand, RegExp])[] = [
  ['perplexity', /perplexity/i],
  ['cohere', /cohere/i],
  ['stepfun', /stepfun|阶跃星辰/i],
  ['baichuan', /baichuan|百川/i],
  ['ai21', /ai21/i],
  ['qwen', /dashscope|百炼|aliyun|阿里云/i],
  ['baidu', /baidu|qianfan|ernie|百度|文心/i],
  ['tencent', /tencent|hunyuan|腾讯|混元/i],
]

function matchBrand(text: string, rules: typeof MODEL_RULES): Brand | undefined {
  const normalized = text.replaceAll('_', '-')
  return rules.find(([, pattern]) => pattern.test(normalized))?.[0]
}

/**
 * Resolve a provider's most frequent known model family, keeping ties neutral.
 * Known model-provider IDs are used only when no model family is recognized.
 * @param provider - Optional provider ID and advertised model identities.
 * @returns A bundled brand key, or undefined for a tied or unrecognized catalog.
 */
export function resolveProviderBrand(provider?: ProviderIdentity): Brand | undefined {
  if (provider === undefined) return undefined
  const modelBrands = (provider.models ?? [])
    .map(model => resolveModelBrand(model))
    .filter((brand): brand is Brand => brand !== undefined)
  if (modelBrands.length > 0) {
    const counts = new Map<Brand, number>()
    for (const brand of modelBrands) counts.set(brand, (counts.get(brand) ?? 0) + 1)
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1])
    return ranked[0]?.[1] !== ranked[1]?.[1] ? ranked[0]?.[0] : undefined
  }
  return matchBrand(provider.id, PROVIDER_RULES)
}

/**
 * Resolve the model's own ID and name independently of its routing provider.
 * @param model - Optional model identity; absence requests the provider mark.
 * @param provider - Optional provider identity for provider-only rendering.
 * @returns The recognized model family, provider mark, or undefined for a neutral icon.
 */
export function resolveModelBrand(model?: Identity, provider?: ProviderIdentity): Brand | undefined {
  if (model === undefined) return resolveProviderBrand(provider)
  const brand = matchBrand(model.id, MODEL_RULES) ?? matchBrand(model.name, MODEL_RULES)
  if (brand !== undefined) return brand
  return undefined
}

/**
 * Render a decorative, locally bundled logo beside the catalog's accessible text.
 * @param props - Model and/or provider identity from the Host catalog.
 * @returns The identified brand mark or a neutral API icon.
 */
export function ModelBrandIcon({ model, provider }: { model?: Identity | undefined; provider?: ProviderIdentity | undefined }) {
  const brand = resolveModelBrand(model, provider)
  const color = BRAND_COLORS[brand ?? 'generic']
  const colorAsset = brand === undefined ? undefined : MODEL_COLOR_BRAND_ASSETS[brand]
  return (
    <span
      className={css.icon}
      data-model-brand-icon={brand ?? 'generic'}
      aria-hidden="true"
      style={brand === undefined || colorAsset !== undefined ? { color } : {
        color,
        maskImage: `url("${MODEL_BRAND_ASSETS[brand]}")`,
        WebkitMaskImage: `url("${MODEL_BRAND_ASSETS[brand]}")`,
      }}
    >
      {brand === undefined
        ? <IconApiOutline14 />
        : colorAsset !== undefined
          ? <img className={css.image} src={colorAsset} alt="" />
          : null}
    </span>
  )
}
