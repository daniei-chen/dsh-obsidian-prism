export type ScenePropertyValue = string | number | boolean | null
export type ScenePropertyValues = Record<string, ScenePropertyValue>
export interface SceneProperty {
  key: string
  type: string
  text: string
  label: string
  condition: string
  isDisplayOnly: boolean
  isDivider: boolean
  value: ScenePropertyValue
  options: Array<{ label: string; value: ScenePropertyValue }> | null
  min: number | null
  max: number | null
  step: number | null
}
interface ScenePropertySchema {
  properties: SceneProperty[]
  defaults: ScenePropertyValues
}
export function parseWeProjectProperties(project: unknown, options?: { lang?: string }): ScenePropertySchema
export function evaluateWeCondition(condition: string, values: ScenePropertyValues, options?: { fallbackOnSyntaxError?: boolean }): boolean
export function normalizePropertyValues(schema: SceneProperty[] | ScenePropertySchema, raw?: unknown): ScenePropertyValues
export function buildWeApplyPropertiesPayload(schema: SceneProperty[] | ScenePropertySchema, raw?: unknown): ScenePropertyValues
