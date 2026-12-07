import { describe, expect, it, vi } from 'vitest'
import { comparePrismReleaseVersion, findPrismPluginUpdate, PRISM_RELEASES_URL } from '../src/theme/shared/prism-release.ts'

describe('Prism plugin release discovery', () => {
  it('offers beta/rc packages only on the selected preview channel, ordered before stable', async () => {
    const release = (tag: string) => ({ draft: false, prerelease: tag.includes('-'), tag_name: tag, assets: [{
      name: `dsh-obsidian-prism-${tag.slice(1)}.tgz`, state: 'uploaded', size: 1024, digest: `sha256:${'a'.repeat(64)}`,
      browser_download_url: `${PRISM_RELEASES_URL}/download/${tag}/dsh-obsidian-prism-${tag.slice(1)}.tgz`,
    }] })
    const fetcher = vi.fn(async () => Response.json([release('v0.0.5-beta.2'), release('v0.0.5-rc.1')])) as typeof fetch
    await expect(findPrismPluginUpdate('v0.0.4', fetcher, 'stable')).resolves.toBeNull()
    await expect(findPrismPluginUpdate('v0.0.4', fetcher, 'beta')).resolves.toHaveProperty('version', 'v0.0.5-rc.1')
    expect(comparePrismReleaseVersion('v0.0.5-rc.1', 'v0.0.5-beta.20')).toBeGreaterThan(0)
    expect(comparePrismReleaseVersion('v0.0.5', 'v0.0.5-rc.1')).toBeGreaterThan(0)
  })
  it('upgrades an installed rc to stable without downgrading a stable install to an rc', async () => {
    const release = (version: string) => ({
      draft: false, tag_name: version,
      assets: [{
        name: `dsh-obsidian-prism-${version.slice(1)}.tgz`, state: 'uploaded',
        browser_download_url: `${PRISM_RELEASES_URL}/download/${version}/dsh-obsidian-prism-${version.slice(1)}.tgz`,
        digest: `sha256:${'a'.repeat(64)}`, size: 1024,
      }],
    })
    const fetchRelease = vi.fn(async () => Response.json([release('v0.0.1-rc.9'), release('v0.0.1')]))
    await expect(findPrismPluginUpdate('v0.0.1-rc.7', fetchRelease as unknown as typeof fetch))
      .resolves.toMatchObject({ version: 'v0.0.1' })
    await expect(findPrismPluginUpdate('v0.0.1', fetchRelease as unknown as typeof fetch)).resolves.toBeNull()
    const nextStable = vi.fn(async () => Response.json([release('v0.0.5'), release('v0.0.6')]))
    await expect(findPrismPluginUpdate('v0.0.5', nextStable as unknown as typeof fetch))
      .resolves.toMatchObject({ version: 'v0.0.6' })
    const currentStable = vi.fn(async () => Response.json([release('v0.0.6'), release('v0.0.7')]))
    await expect(findPrismPluginUpdate('v0.0.6', currentStable as typeof fetch)).resolves.toHaveProperty('version', 'v0.0.7')
    await expect(findPrismPluginUpdate('v0.0.7', currentStable as typeof fetch)).resolves.toBeNull()
    const futureStable = vi.fn(async () => Response.json([release('v0.0.7'), release('v0.0.8')]))
    await expect(findPrismPluginUpdate('v0.0.7', futureStable as typeof fetch)).resolves.toHaveProperty('version', 'v0.0.8')
    await expect(findPrismPluginUpdate('v0.0.8', futureStable as typeof fetch)).resolves.toBeNull()
    const followingStable = vi.fn(async () => Response.json([release('v0.0.8'), release('v0.0.9')]))
    await expect(findPrismPluginUpdate('v0.0.8', followingStable as typeof fetch)).resolves.toHaveProperty('version', 'v0.0.9')
    await expect(findPrismPluginUpdate('v0.0.9', followingStable as typeof fetch)).resolves.toBeNull()
    const laterStable = vi.fn(async () => Response.json([release('v0.0.9'), release('v0.0.10')]))
    await expect(findPrismPluginUpdate('v0.0.9', laterStable as typeof fetch)).resolves.toHaveProperty('version', 'v0.0.10')
  })

  it('selects the newest public GitHub tarball with a valid digest', async () => {
    const assetName = 'dsh-obsidian-prism-0.0.1-rc.5.tgz'
    const downloadUrl = `${PRISM_RELEASES_URL}/download/v0.0.1-rc.5/${assetName}`
    const fetchRelease = vi.fn(async () => Response.json([
      {
        draft: false,
        tag_name: 'v0.0.1-rc.5',
        assets: [{
          name: assetName,
          state: 'uploaded',
          browser_download_url: downloadUrl,
          digest: `sha256:${'a'.repeat(64)}`,
          size: 1024,
        }],
      },
      {
        draft: false,
        tag_name: 'v0.0.1-rc.4',
        assets: [],
      },
    ]))

    await expect(findPrismPluginUpdate('v0.0.1-rc.3', fetchRelease as unknown as typeof fetch))
      .resolves.toEqual({ version: 'v0.0.1-rc.5', downloadUrl })
    expect(fetchRelease).toHaveBeenCalledOnce()
  })

  it('skips draft releases and assets without a usable SHA-256 digest', async () => {
    const assetName = 'dsh-obsidian-prism-0.0.1-rc.5.tgz'
    const downloadUrl = `${PRISM_RELEASES_URL}/download/v0.0.1-rc.5/${assetName}`
    const fetchRelease = vi.fn(async () => Response.json([
      {
        draft: true,
        tag_name: 'v0.0.1-rc.6',
        assets: [{
          name: 'dsh-obsidian-prism-0.0.1-rc.6.tgz',
          state: 'uploaded',
          browser_download_url: `${PRISM_RELEASES_URL}/download/v0.0.1-rc.6/dsh-obsidian-prism-0.0.1-rc.6.tgz`,
          digest: `sha256:${'b'.repeat(64)}`,
          size: 1024,
        }],
      },
      {
        draft: false,
        tag_name: 'v0.0.1-rc.5',
        assets: [{
          name: assetName,
          state: 'uploaded',
          browser_download_url: downloadUrl,
          digest: 'sha256:missing',
          size: 1024,
        }],
      },
    ]))

    await expect(findPrismPluginUpdate('v0.0.1-rc.3', fetchRelease as unknown as typeof fetch))
      .resolves.toBeNull()
  })

  it('keeps stable installations on the stable channel even when a newer preview exists', async () => {
    const version = 'v0.0.5-rc.1'
    const fetchRelease = vi.fn(async () => Response.json([{ draft: false, tag_name: version, assets: [{
      name: 'dsh-obsidian-prism-0.0.5-rc.1.tgz', state: 'uploaded', size: 1024, digest: `sha256:${'a'.repeat(64)}`,
      browser_download_url: `${PRISM_RELEASES_URL}/download/${version}/dsh-obsidian-prism-0.0.5-rc.1.tgz`,
    }] }]))
    await expect(findPrismPluginUpdate('v0.0.4', fetchRelease as typeof fetch)).resolves.toBeNull()
  })

  it('distinguishes a network failure from a GitHub rate limit', async () => {
    await expect(findPrismPluginUpdate('v0.0.2', vi.fn(async () => { throw new TypeError('fetch failed') }) as typeof fetch)).rejects.toMatchObject({ stage: 'check', code: 'network' })
    await expect(findPrismPluginUpdate('v0.0.2', vi.fn(async () => new Response('', { status: 403 })) as typeof fetch)).rejects.toMatchObject({ stage: 'check', code: 'rate-limit' })
  })

  it('honors GitHub prerelease metadata even when the preview tag looks like a stable version', async () => {
    const version = 'v0.0.5'
    const fetchRelease = vi.fn(async () => Response.json([{ draft: false, prerelease: true, tag_name: version, assets: [{
      name: 'dsh-obsidian-prism-0.0.5.tgz', state: 'uploaded', size: 1024, digest: `sha256:${'a'.repeat(64)}`,
      browser_download_url: `${PRISM_RELEASES_URL}/download/${version}/dsh-obsidian-prism-0.0.5.tgz`,
    }] }]))
    await expect(findPrismPluginUpdate('v0.0.4', fetchRelease as typeof fetch)).resolves.toBeNull()
    await expect(findPrismPluginUpdate('v0.0.4-rc.1', fetchRelease as typeof fetch)).resolves.toHaveProperty('version', 'v0.0.5')
  })

  it.each([
    { failure: new TypeError('terminated'), code: 'network' },
    { failure: new DOMException('The operation timed out.', 'TimeoutError'), code: 'timeout' },
  ])('classifies a $code failure while reading the catalog body', async ({ failure, code }) => {
    const response = new Response()
    vi.spyOn(response, 'text').mockRejectedValueOnce(failure)
    const fetchRelease = vi.fn(async () => response)
    await expect(findPrismPluginUpdate('v0.0.4', fetchRelease as typeof fetch)).rejects.toMatchObject({ stage: 'check', code })
  })
})
