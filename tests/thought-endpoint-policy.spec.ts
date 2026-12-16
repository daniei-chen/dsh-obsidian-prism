import { describe, expect, it } from 'vitest'
import {
  isBlockedSsrfHost as sharedIsBlockedSsrfHost,
  isKeylessAllowedEndpoint as sharedIsKeylessAllowedEndpoint,
} from '../src/theme/shared/thought-endpoint-policy.ts'
import {
  isBlockedSsrfHost as hostIsBlockedSsrfHost,
  isKeylessAllowedEndpoint as hostIsKeylessAllowedEndpoint,
} from '../src/theme/host/thought-proxy.ts'

const allowedKeylessEndpoints = [
  'http://127.0.0.1:11434/v1',
  'http://localhost:1234/v1',
  'localhost:11434',
  'http://[::1]:11434/v1',
  'http://10.0.0.8:8000/v1',
  'http://172.16.0.1:8000/v1',
  'http://172.31.255.254:8000/v1',
  'http://192.168.1.50:11434/v1',
  'http://100.64.0.1:11434/v1',
  'http://[fd12::1]:8000/v1',
  'http://host.docker.internal:11434/v1',
  'http://gateway.docker.internal:11434/v1',
  'http://ollama.local:11434/v1',
  'http://lmstudio.lan:1234/v1',
  'http://studio.internal:1234/v1',
  'http://vllm.home:8000/v1',
  'http://box.arpa:8000/v1',
  'http://my-box:11434/v1',
  'https://vllm.local/v1',
] as const

const rejectedKeylessEndpoints = [
  '',
  'http://[fe80::1]:11434/v1',
  'http://169.254.169.254/latest/meta-data',
  'http://0.0.0.0:11434/v1',
  'http://100.100.100.200/v1',
  'http://metadata.google.internal/v1',
  'http://sub.metadata.google.internal/v1',
  'http://metadata.goog/v1',
  'http://metadata/v1',
  'http://instance-data/v1',
  'http://[fd00:ec2::254]:8000/v1',
  'http://[::ffff:169.254.169.254]:8000/v1',
  'http://127.0.0.1:22/v1',
  'http://localhost:6379/v1',
  'http://192.168.1.5:27017/v1',
  'ftp://127.0.0.1/v1',
  'file:///tmp/ollama',
  'http://example.com/v1',
  'https://api.openai.com/v1',
  'http://[::invalid',
  'http://localhost:99999/v1',
  'not a valid url',
  'http://ollama.local.example/v1',
  'http://my-box.example/v1',
  'http://93.184.216.34:8000/v1',
] as const

describe('thought endpoint keyless policy', () => {
  it.each(allowedKeylessEndpoints)('allows %s as a keyless endpoint', url => {
    expect(sharedIsKeylessAllowedEndpoint(url)).toBe(true)
    expect(hostIsKeylessAllowedEndpoint(url)).toBe(true)
  })

  it.each(rejectedKeylessEndpoints)('rejects %s as a keyless endpoint', url => {
    expect(sharedIsKeylessAllowedEndpoint(url)).toBe(false)
    expect(hostIsKeylessAllowedEndpoint(url)).toBe(false)
  })

  it('mirrors the host SSRF host checks used by the keyless policy', () => {
    const hosts = [
      '', '0.0.0.0', '127.0.0.1', '169.254.169.254', '100.100.100.200',
      'metadata.google.internal', 'sub.metadata.google.internal', 'metadata.goog',
      '::', '::1', 'fe80::1', 'fd12::1', 'fd00:ec2::254',
      '::ffff:169.254.169.254', '64:ff9b::169.254.169.254', 'bad:ipv6',
    ]
    for (const host of hosts) {
      expect(sharedIsBlockedSsrfHost(host), host).toBe(hostIsBlockedSsrfHost(host))
    }
  })
})
