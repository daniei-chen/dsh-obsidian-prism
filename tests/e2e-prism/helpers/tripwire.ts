import type { ConsoleMessage, Page, Response } from './browser.ts'

const IGNORED_WARNINGS = [
  'Error with Permissions-Policy header: Unrecognized feature:',
]

const FATAL_WARNING_PATTERN =
  /connection lost|gap repair|discontinuous|Failed to load plugins|__ModuleLoader__/i

export interface HttpErrorRecord {
  readonly url: string
  readonly status: number
}

export interface TripwireOptions {
  /** Return true to allow a specific >=400 response in intentional negative tests. */
  readonly allowHttpResponse?: (url: string, status: number) => boolean
  /** Return true to allow a specific console error in intentional negative tests. */
  readonly allowConsoleError?: (message: string) => boolean
}

export interface TripwireAssertOptions {
  readonly allowConsoleErrors?: boolean
  readonly allowHttpErrors?: boolean
  readonly allowFatalWarnings?: boolean
  readonly allowInertRoot?: boolean
}

export interface PageTripwire {
  readonly pageErrors: string[]
  readonly consoleErrors: string[]
  readonly warnings: string[]
  readonly fatalWarnings: string[]
  readonly httpErrors: HttpErrorRecord[]
  assertClean(options?: TripwireAssertOptions): Promise<void>
  reset(): void
}

export function attachTripwire(page: Page, options: TripwireOptions = {}): PageTripwire {
  const pageErrors: string[] = []
  const consoleErrors: string[] = []
  const warnings: string[] = []
  const fatalWarnings: string[] = []
  const httpErrors: HttpErrorRecord[] = []

  page.on('pageerror', (error: Error) => {
    pageErrors.push(error.message)
  })

  page.on('console', (message: ConsoleMessage) => {
    const type = message.type()
    const text = message.text()
    if (type === 'error') {
      if (options.allowConsoleError?.(text) === true) return
      consoleErrors.push(text)
    } else if (type === 'warning') {
      if (IGNORED_WARNINGS.some(ignored => text.includes(ignored))) return
      warnings.push(text)
      if (FATAL_WARNING_PATTERN.test(text)) {
        fatalWarnings.push(text)
      }
    }
  })

  page.on('response', (response: Response) => {
    const status = response.status()
    if (status < 400) return
    const url = response.url()
    if (options.allowHttpResponse?.(url, status) === true) return
    httpErrors.push({ url, status })
  })

  return {
    pageErrors,
    consoleErrors,
    warnings,
    fatalWarnings,
    httpErrors,
    reset() {
      pageErrors.length = 0
      consoleErrors.length = 0
      warnings.length = 0
      fatalWarnings.length = 0
      httpErrors.length = 0
    },
    async assertClean(assertOpts: TripwireAssertOptions = {}) {
      const problems: string[] = []
      if (pageErrors.length > 0) {
        problems.push(`pageErrors: ${JSON.stringify(pageErrors)}`)
      }
      if (!assertOpts.allowConsoleErrors && consoleErrors.length > 0) {
        problems.push(`consoleErrors: ${JSON.stringify(consoleErrors)}`)
      }
      if (!assertOpts.allowFatalWarnings && fatalWarnings.length > 0) {
        problems.push(`fatalWarnings: ${JSON.stringify(fatalWarnings)}`)
      }
      if (!assertOpts.allowHttpErrors && httpErrors.length > 0) {
        problems.push(`httpErrors: ${JSON.stringify(httpErrors)}`)
      }
      if (!assertOpts.allowInertRoot) {
        const rootCount = await page.locator('#root').count()
        if (rootCount > 0) {
          const isInert = await page.locator('#root').evaluate(el => (el as HTMLElement).inert)
          if (isInert) {
            problems.push('#root is unexpectedly inert === true')
          }
        }
      }
      if (problems.length > 0) {
        throw new Error(`Tripwire failed:\n${problems.join('\n')}`)
      }
    },
  }
}
