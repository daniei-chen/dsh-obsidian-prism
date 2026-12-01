import { clientBundle } from '../tsdown.client.ts'

export default clientBundle(
  '@deepseek-ai/dsh-client-ui-prism',
  ['lib/types/index.js', 'lib/types/invariant.js'],
  { deferred: true },
)
