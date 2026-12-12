/** One source for private Harness/Prism state locations and preview exclusions. */
import os from 'node:os'
import path from 'node:path'

export const PRISM_CONFIG_FILES = {
  thought: 'ui-prism-thought.json',
  suggester: 'ui-prism-suggester.json',
  wallpaper: 'ui-prism-wallpaper.json',
} as const
export const PRISM_PRIVATE_DIRECTORY = 'ui-prism'
export const HARNESS_CREDENTIAL_FILE = '.credentials.yaml'

export function harnessHome(): string {
  return process.env.DSH_HOME?.trim() || path.join(os.homedir(), '.dsh')
}

export function prismConfigPath(area: keyof typeof PRISM_CONFIG_FILES): string {
  return path.join(harnessHome(), PRISM_CONFIG_FILES[area])
}

export function prismPrivateDirectory(...segments: string[]): string {
  return path.join(harnessHome(), PRISM_PRIVATE_DIRECTORY, ...segments)
}

/** Also exclude atomic temporaries, historical backups and recovery copies. */
export function isPrivateConfigName(name: string): boolean {
  return [HARNESS_CREDENTIAL_FILE, ...Object.values(PRISM_CONFIG_FILES)].some(file => {
    // Match the atomic writer's .<basename>.<pid>.<6 random bytes>.tmp spelling,
    // including the doubled dot when the protected basename already starts with one.
    const atomicPrefix = `.${file}.`
    return name === file || name.startsWith(`${file}.`) || name.startsWith(`${file}-`)
      || file.endsWith('.json') && name.startsWith(`${file.slice(0, -5)}.`)
      || name.startsWith(atomicPrefix) && /^[1-9]\d*\.[a-f0-9]{12}\.tmp$/.test(name.slice(atomicPrefix.length))
  })
}
