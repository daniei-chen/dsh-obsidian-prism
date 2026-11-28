import { createSign, generateKeyPairSync, randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'

// Minimal ASN.1 DER helpers for pure-Node X.509 v3 CA & leaf certificates (no external openssl binary).
function derLength(len: number): Buffer {
  if (len < 0x80) return Buffer.from([len])
  const bytes: number[] = []
  let rem = len
  while (rem > 0) {
    bytes.unshift(rem & 0xff)
    rem >>= 8
  }
  return Buffer.from([0x80 | bytes.length, ...bytes])
}

function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength(content.length), content])
}

const derSeq = (...items: Buffer[]): Buffer => derTag(0x30, Buffer.concat(items))
const derSet = (...items: Buffer[]): Buffer => derTag(0x31, Buffer.concat(items))
const derExplicit = (idx: number, content: Buffer): Buffer => derTag(0xa0 | idx, content)

function derInt(value: Buffer | number): Buffer {
  let buf = typeof value === 'number' ? Buffer.from(value.toString(16).padStart(2, '0'), 'hex') : value
  while (buf.length > 1 && buf[0] === 0 && (buf[1]! & 0x80) === 0) {
    buf = buf.subarray(1)
  }
  if ((buf[0]! & 0x80) !== 0) {
    buf = Buffer.concat([Buffer.from([0x00]), buf])
  }
  return derTag(0x02, buf)
}

function derBitString(bytes: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0x00]), bytes]))
}

function derOctetString(bytes: Buffer): Buffer {
  return derTag(0x04, bytes)
}

function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number)
  const out: number[] = [parts[0]! * 40 + parts[1]!]
  for (let i = 2; i < parts.length; i += 1) {
    let v = parts[i]!
    const enc: number[] = [v & 0x7f]
    v >>= 7
    while (v > 0) {
      enc.unshift(0x80 | (v & 0x7f))
      v >>= 7
    }
    out.push(...enc)
  }
  return derTag(0x06, Buffer.from(out))
}

function derUtf8(str: string): Buffer {
  return derTag(0x0c, Buffer.from(str, 'utf8'))
}

function derUtcTime(date: Date): Buffer {
  const yy = String(date.getUTCFullYear() % 100).padStart(2, '0')
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(date.getUTCDate()).padStart(2, '0')
  const hh = String(date.getUTCHours()).padStart(2, '0')
  const mi = String(date.getUTCMinutes()).padStart(2, '0')
  const ss = String(date.getUTCSeconds()).padStart(2, '0')
  return derTag(0x17, Buffer.from(`${yy}${mm}${dd}${hh}${mi}${ss}Z`, 'ascii'))
}

function derName(cn: string): Buffer {
  return derSeq(derSet(derSeq(derOid('2.5.4.3'), derUtf8(cn))))
}

function derToPem(label: string, der: Buffer): string {
  const b64 = der.toString('base64')
  const lines = b64.match(/.{1,64}/g) ?? []
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`
}

const SHA256_WITH_RSA_ALG = derSeq(derOid('1.2.840.113549.1.1.11'), Buffer.from([0x05, 0x00]))

function signX509(
  subjectCn: string,
  issuerCn: string,
  subjectSpkiDer: Buffer,
  issuerPrivateKeyPem: string,
  extensions: Buffer[],
): string {
  const now = new Date(Date.now() - 60_000)
  const exp = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
  const serial = randomBytes(8)
  serial[0] = (serial[0]! & 0x7f) | 0x01

  const tbs = derSeq(
    derExplicit(0, derInt(2)), // v3
    derInt(serial),
    SHA256_WITH_RSA_ALG,
    derName(issuerCn),
    derSeq(derUtcTime(now), derUtcTime(exp)),
    derName(subjectCn),
    subjectSpkiDer,
    derExplicit(3, derSeq(...extensions)),
  )

  const signer = createSign('RSA-SHA256')
  signer.update(tbs)
  const sig = signer.sign(issuerPrivateKeyPem)
  return derToPem('CERTIFICATE', derSeq(tbs, SHA256_WITH_RSA_ALG, derBitString(sig)))
}

function createMockGtxCertBundle(): {
  caCertPem: string
  leafKeyPem: string
  leafCertPem: string
} {
  const caKeys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })
  const leafKeys = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  })

  // basicConstraints (2.5.29.19): critical = true, cA = true
  const caBasicConstraints = derSeq(
    derOid('2.5.29.19'),
    Buffer.from([0x01, 0x01, 0xff]), // BOOLEAN TRUE
    derOctetString(derSeq(Buffer.from([0x01, 0x01, 0xff]))),
  )
  // keyUsage (2.5.29.15): keyCertSign (bit 5) + cRLSign (bit 6)
  const caKeyUsage = derSeq(
    derOid('2.5.29.15'),
    Buffer.from([0x01, 0x01, 0xff]),
    derOctetString(derTag(0x03, Buffer.from([0x01, 0x06]))),
  )
  const caCertPem = signX509(
    'DSH E2E Mock GTX Root CA',
    'DSH E2E Mock GTX Root CA',
    caKeys.publicKey,
    caKeys.privateKey,
    [caBasicConstraints, caKeyUsage],
  )

  // subjectAltName (2.5.29.17): DNS:translate.googleapis.com, DNS:www.bing.com
  const sanExt = derSeq(
    derOid('2.5.29.17'),
    derOctetString(
      derSeq(
        derTag(0x82, Buffer.from('translate.googleapis.com', 'ascii')),
        derTag(0x82, Buffer.from('www.bing.com', 'ascii')),
      ),
    ),
  )
  const leafBasicConstraints = derSeq(
    derOid('2.5.29.19'),
    derOctetString(derSeq()),
  )
  const leafCertPem = signX509(
    'translate.googleapis.com',
    'DSH E2E Mock GTX Root CA',
    leafKeys.publicKey,
    caKeys.privateKey,
    [leafBasicConstraints, sanExt],
  )

  return {
    caCertPem,
    leafKeyPem: leafKeys.privateKey,
    leafCertPem,
  }
}

export interface MockGtxProxyHandle {
  readonly proxyUrl: string
  readonly caCertPath: string
  readonly requests: Array<{ targetLang: string; query: string }>
  close(): Promise<void>
}

export async function startMockGtxProxy(tempDir: string): Promise<MockGtxProxyHandle> {
  const { caCertPem, leafKeyPem, leafCertPem } = createMockGtxCertBundle()
  const caCertPath = join(tempDir, 'mock-gtx-ca.pem')
  writeFileSync(caCertPath, caCertPem, 'utf8')

  const requests: Array<{ targetLang: string; query: string }> = []

  const tlsServer = https.createServer({ key: leafKeyPem, cert: leafCertPem }, (req, res) => {
    const parsed = new URL(req.url ?? '/', 'https://translate.googleapis.com')
    if (parsed.pathname === '/translate_a/single') {
      const targetLang = parsed.searchParams.get('tl') ?? 'zh-CN'
      const query = parsed.searchParams.get('q') ?? ''
      requests.push({ targetLang, query })
      const translated = `[译:${targetLang}] ${query}`
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify([[[translated, query, null, null, 1]], null, 'en']))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: 'Not found in mock GTX proxy' }))
  })

  await new Promise<void>((resolve) => {
    tlsServer.listen(0, '127.0.0.1', () => { resolve() })
  })
  const tlsPort = (tlsServer.address() as net.AddressInfo).port

  const proxyServer = http.createServer((_req, res) => {
    res.writeHead(405)
    res.end('CONNECT only')
  })

  const openSockets = new Set<Duplex>()
  proxyServer.on('connect', (req, clientSocket, head) => {
    const target = (req.url ?? '').toLowerCase()
    if (!target.startsWith('translate.googleapis.com:') && !target.startsWith('www.bing.com:')) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      clientSocket.destroy()
      return
    }
    openSockets.add(clientSocket)
    clientSocket.once('close', () => { openSockets.delete(clientSocket) })

    const upstream = net.connect(tlsPort, '127.0.0.1', () => {
      openSockets.add(upstream)
      upstream.once('close', () => { openSockets.delete(upstream) })
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      if (head.length > 0) upstream.write(head)
      upstream.pipe(clientSocket)
      clientSocket.pipe(upstream)
    })
    upstream.on('error', () => {
      clientSocket.destroy()
    })
    clientSocket.on('error', () => {
      upstream.destroy()
    })
  })

  await new Promise<void>((resolve) => {
    proxyServer.listen(0, '127.0.0.1', () => { resolve() })
  })
  const proxyPort = (proxyServer.address() as net.AddressInfo).port

  return {
    proxyUrl: `http://127.0.0.1:${String(proxyPort)}`,
    caCertPath,
    requests,
    async close() {
      for (const sock of openSockets) {
        sock.destroy()
      }
      proxyServer.closeAllConnections?.()
      tlsServer.closeAllConnections?.()
      await Promise.all([
        new Promise<void>((resolve) => { proxyServer.close(() => { resolve() }) }),
        new Promise<void>((resolve) => { tlsServer.close(() => { resolve() }) }),
      ])
    },
  }
}

export interface MockUsageProxyHandle {
  readonly baseUrl: string
  close(): Promise<void>
}

export async function startMockUsageRewriteProxy(
  targetBaseUrl: string,
  promptTokensOverride: number,
): Promise<MockUsageProxyHandle> {
  const target = new URL(targetBaseUrl)
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => { chunks.push(chunk) })
    req.on('end', () => {
      const reqBody = Buffer.concat(chunks)
      const fwdHeaders: Record<string, string | string[] | undefined> = { ...req.headers }
      delete fwdHeaders['accept-encoding']
      const upstreamReq = http.request(
        {
          hostname: target.hostname,
          port: Number(target.port),
          path: req.url,
          method: req.method,
          headers: fwdHeaders,
        },
        (upstreamRes) => {
          const ct = String(upstreamRes.headers['content-type'] ?? '')
          if (!ct.includes('text/event-stream')) {
            res.writeHead(upstreamRes.statusCode ?? 200, upstreamRes.headers)
            upstreamRes.pipe(res)
            return
          }
          const headers = { ...upstreamRes.headers }
          delete headers['content-length']
          res.writeHead(upstreamRes.statusCode ?? 200, headers)
          let buf = ''
          upstreamRes.setEncoding('utf8')
          upstreamRes.on('data', (chunk: string) => {
            buf += chunk
            const lines = buf.split('\n')
            buf = lines.pop() ?? ''
            for (const line of lines) {
              if (line.startsWith('data: ') && line !== 'data: [DONE]') {
                try {
                  const json = JSON.parse(line.slice(6)) as {
                    usage?: {
                      prompt_tokens?: number
                      prompt_cache_hit_tokens?: number
                      prompt_tokens_details?: { cached_tokens?: number }
                    }
                  }
                  if (json.usage !== undefined) {
                    json.usage.prompt_tokens = promptTokensOverride
                    if (typeof json.usage.prompt_cache_hit_tokens === 'number') {
                      json.usage.prompt_cache_hit_tokens = Math.floor(promptTokensOverride * 0.4)
                    }
                    if (json.usage.prompt_tokens_details !== undefined) {
                      json.usage.prompt_tokens_details.cached_tokens = Math.floor(promptTokensOverride * 0.4)
                    }
                    res.write(`data: ${JSON.stringify(json)}\n`)
                    continue
                  }
                } catch {
                  // Forward non-JSON or partial line untouched.
                }
              }
              res.write(`${line}\n`)
            }
          })
          upstreamRes.on('end', () => {
            if (buf !== '') res.write(buf)
            res.end()
          })
        },
      )
      upstreamReq.on('error', (err) => {
        if (!res.headersSent) res.writeHead(502)
        res.end(String(err))
      })
      if (reqBody.length > 0) upstreamReq.write(reqBody)
      upstreamReq.end()
    })
  })

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => { resolve() })
  })
  const port = (server.address() as net.AddressInfo).port
  return {
    baseUrl: `http://127.0.0.1:${String(port)}`,
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    },
  }
}
