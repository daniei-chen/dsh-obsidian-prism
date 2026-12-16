import { describe, expect, it } from 'vitest'
import {
  resolveThoughtProxySelection,
  validateThoughtEndpointUrl,
  validateThoughtProxyUrl,
} from '../src/theme/shared/thought-endpoint-policy.ts'
import {
  validateOpenAiBaseUrl,
  validateProxyUrl,
} from '../src/theme/host/thought-proxy.ts'

const allowedEndpoints = [
  'http://127.0.0.1:11434/v1',
  'http://localhost:1234/v1',
  '192.168.1.8:11434/v1',
  'http://10.0.0.5:8000/v1',
  'http://172.16.4.8:1234/v1',
  'http://host.docker.internal:11434/v1',
  'http://lmstudio.lan:1234/v1',
  'http://ollama:11434/v1',
  'https://api.example.test/v1/',
] as const

const rejectedEndpoints = [
  '',
  'not a valid url',
  'ftp://127.0.0.1/v1',
  'file:///tmp/ollama',
  'http://user:secret-pass@localhost:11434/v1',
  'http://169.254.169.254/latest/meta-data',
  'http://metadata.google.internal/v1',
  'http://100.100.100.200/v1',
  'http://[fd00:ec2::254]:8000/v1',
  'http://[::ffff:169.254.169.254]:8000/v1',
  'http://127.0.0.1:22/v1',
  'http://192.168.1.5:6379/v1',
  'http://localhost:27017/v1',
  'http://localhost:99999/v1',
  'http://[::invalid',
] as const

const allowedProxies = [
  'http://127.0.0.1:7890',
  'socks5://192.168.1.5:1080',
  'socks5h://proxy.local:1080',
  'https://proxy.example.com:8443',
  'http://user:secret-pass@127.0.0.1:8080',
] as const

const rejectedProxies = [
  '',
  'bad-url',
  'ftp://proxy.example.com:21',
  'http://127.0.0.1:22',
  'socks5://127.0.0.1:6379',
  'http://169.254.169.254:8080',
  'http://metadata.google.internal:8080',
  'http://localhost:99999',
  'http://[::invalid',
  'http://127.0.0.1:8080\n',
] as const

describe('shared thought endpoint and proxy validation', () => {
  it.each(allowedEndpoints)('accepts and normalizes safe endpoint %s identically to host', url => {
    const shared = validateThoughtEndpointUrl(url)
    expect(shared.ok).toBe(true)
    expect(shared).toEqual(validateOpenAiBaseUrl(url))
    if (shared.ok) {
      expect(shared.url.endsWith('/')).toBe(false)
      expect(shared.insecureHttp).toBe(shared.url.startsWith('http://'))
    }
  })

  it.each(rejectedEndpoints)('rejects unsafe or malformed endpoint %s identically to host', url => {
    const shared = validateThoughtEndpointUrl(url)
    expect(shared).toEqual(validateOpenAiBaseUrl(url))
    expect(shared.ok).toBe(false)
  })

  it('normalizes a scheme-less endpoint to HTTPS like the host save path', () => {
    expect(validateThoughtEndpointUrl('api.example.test/v1/')).toEqual({
      ok: true,
      url: 'https://api.example.test/v1',
      insecureHttp: false,
    })
  })

  it.each(allowedProxies)('accepts safe proxy %s identically to host', proxy => {
    const shared = validateThoughtProxyUrl(proxy)
    expect(shared).toEqual(validateProxyUrl(proxy))
    expect(shared.ok).toBe(true)
  })

  it.each(rejectedProxies)('rejects unsafe or malformed proxy %s identically to host', proxy => {
    const shared = validateThoughtProxyUrl(proxy)
    expect(shared).toEqual(validateProxyUrl(proxy))
    expect(shared.ok).toBe(false)
  })

  it('reports blocked SSRF hosts and unsafe ports without pretending success', () => {
    expect(validateThoughtEndpointUrl('http://169.254.169.254/v1')).toMatchObject({
      ok: false,
      reason: 'blocked-ssrf-host',
      error: 'Blocked target host (SSRF protection)',
    })
    expect(validateThoughtEndpointUrl('http://localhost:22/v1')).toMatchObject({
      ok: false,
      reason: 'blocked-port',
      error: 'Blocked target port: 22',
    })
    expect(validateThoughtProxyUrl('http://metadata.google.internal:8080')).toEqual({
      ok: false,
      error: 'Blocked SSRF proxy host',
    })
    expect(validateThoughtProxyUrl('socks5://127.0.0.1:6379')).toEqual({
      ok: false,
      error: 'Blocked proxy port: 6379',
    })
  })

  it('resolves explicit connection-test proxy overrides without mixing saved settings', () => {
    const savedProxy = 'socks5://alice:secretPass@127.0.0.1:1080'
    const saved = {
      proxyMode: 'custom' as const,
      proxyUrl: savedProxy,
      maskedProxyUrl: 'socks5://***@127.0.0.1:1080',
    }
    expect(resolveThoughtProxySelection(saved)).toEqual({
      ok: true,
      override: null,
      mode: 'custom',
      proxyUrl: savedProxy,
    })
    expect(resolveThoughtProxySelection(saved, { proxyMode: 'direct', customProxyUrl: '' })).toEqual({
      ok: true,
      override: { proxyMode: 'direct', customProxyUrl: '' },
      mode: 'direct',
      proxyUrl: '',
    })
    expect(resolveThoughtProxySelection(saved, { proxyMode: 'auto', customProxyUrl: '' })).toMatchObject({
      ok: true,
      mode: 'auto',
      proxyUrl: '',
    })
    expect(resolveThoughtProxySelection(saved, {
      proxyMode: 'custom',
      customProxyUrl: 'http://127.0.0.1:7891',
    })).toMatchObject({ ok: true, mode: 'custom', proxyUrl: 'http://127.0.0.1:7891/' })
    expect(resolveThoughtProxySelection(saved, {
      proxyMode: 'custom',
      customProxyUrl: saved.maskedProxyUrl,
    })).toMatchObject({ ok: true, mode: 'custom', proxyUrl: savedProxy })
    expect(resolveThoughtProxySelection(saved, {
      proxyMode: 'custom',
      customProxyUrl: 'http://***@127.0.0.1:7891',
    })).toEqual({ ok: false, error: 'Invalid proxy credentials' })
    expect(resolveThoughtProxySelection(saved, {
      proxyMode: 'custom',
      customProxyUrl: '',
    })).toMatchObject({ ok: true, mode: 'custom', proxyUrl: '' })
    expect(resolveThoughtProxySelection(saved, {
      proxyMode: 'direct',
      customProxyUrl: 'http://169.254.169.254:8080',
    })).toEqual({ ok: false, error: 'Blocked SSRF proxy host' })
  })

  it.each([
    ['http://169.254.169.254:8080', 'Blocked SSRF proxy host'],
    ['http://127.0.0.1:22', 'Blocked proxy port: 22'],
    ['ftp://proxy.example.test:21', 'Unsupported proxy protocol: ftp:'],
    ['http://[::invalid', 'Malformed proxy URL'],
    ['http://127.0.0.1:8080\n', 'Invalid proxy URL'],
    ['http://***@127.0.0.1:8080', 'Invalid proxy credentials'],
  ])('rejects override proxy %s with the same policy as save', (customProxyUrl, error) => {
    const saved = {
      proxyMode: 'custom' as const,
      proxyUrl: 'http://127.0.0.1:7890',
      maskedProxyUrl: 'http://127.0.0.1:7890/',
    }
    expect(resolveThoughtProxySelection(saved, { proxyMode: 'custom', customProxyUrl }))
      .toEqual({ ok: false, error })
  })
})
