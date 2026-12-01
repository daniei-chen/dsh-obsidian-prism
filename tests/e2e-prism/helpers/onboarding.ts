import type { Locator, Page } from './browser.ts'

export async function assertAppReady(page: Page, timeoutMs = 30_000): Promise<void> {
  await page.waitForSelector('[data-app-frame]', { state: 'visible', timeout: timeoutMs })
}

export async function assertNoCredentialBlocker(page: Page): Promise<void> {
  const welcomeEn = page.getByRole('dialog', { name: /Internal Testing Notice/i })
  const welcomeZh = page.getByRole('dialog', { name: /内测声明/ })
  const keyEn = page.getByRole('dialog', { name: /Add an API key to get started/i })
  const keyZh = page.getByRole('dialog', { name: /添加一个 API Key 开始使用/i })

  const blockerCount =
    (await welcomeEn.count()) +
    (await welcomeZh.count()) +
    (await keyEn.count()) +
    (await keyZh.count())

  if (blockerCount > 0) {
    throw new Error(`Unexpected onboarding/credential blocker dialog present (count=${String(blockerCount)})`)
  }

  const isInert = await page.locator('#root').evaluate((el: Element) => (el as HTMLElement).inert)
  if (isInert) {
    throw new Error('#root is unexpectedly inert')
  }
}

export async function dismissWelcomeIfPresent(page: Page): Promise<boolean> {
  const welcomeDialog = page.getByRole('dialog', { name: /Internal Testing Notice|内测声明/i })
  if ((await welcomeDialog.count()) === 0) return false
  const continueBtn = welcomeDialog.getByRole('button', { name: /^(Continue|继续)$/i })
  await continueBtn.click()
  await welcomeDialog.waitFor({ state: 'detached', timeout: 10_000 })
  return true
}

export async function connectWorkspace(page: Page, dirPath: string): Promise<void> {
  const connectedComposer = page.locator('[data-composer-root] textarea:not([readonly]):enabled')
  const trigger = page.getByRole('textbox', { name: /Choose workspace|选择工作区/i })

  // Wait for either an already-connected enabled composer or the Choose workspace trigger.
  await page
    .locator(
      '[data-composer-root] textarea:not([readonly]):enabled, [data-composer-root] textarea[aria-label*="Choose workspace"], [data-composer-root] textarea[aria-label*="选择工作区"]',
    )
    .first()
    .waitFor({ state: 'visible', timeout: 15_000 })

  if ((await connectedComposer.count()) > 0 && (await connectedComposer.first().isEnabled())) {
    return
  }

  await trigger.waitFor({ state: 'visible', timeout: 15_000 })
  await trigger.click()

  const dialog = page.getByRole('dialog', { name: /Select Workspace Directory|选择工作区目录/i })
  const addWorkspace = page.getByRole('menuitem', { name: /Add workspace|添加工作区/i })
  await dialog.or(addWorkspace).or(connectedComposer).first().waitFor({ state: 'visible', timeout: 10_000 })
  if (await addWorkspace.isVisible()) await addWorkspace.click()
  else if (!(await dialog.isVisible()) && await connectedComposer.isVisible()) return
  await dialog.waitFor({ state: 'visible', timeout: 10_000 })

  const editPathBtn = dialog.getByRole('button', { name: /Edit path|编辑路径/i })
  await editPathBtn.click()

  const pathInput = dialog.getByRole('textbox', { name: /Edit path|编辑路径/i })
  await pathInput.fill(dirPath)
  await pathInput.press('Enter')

  const openBtn = dialog.getByRole('button', { name: /^(Open|打开)$/i })
  await openBtn.click()

  await connectedComposer.first().waitFor({ state: 'visible', timeout: 15_000 })
}

const lastPromptState = new WeakMap<
  Page,
  { assistantCount: number; snippet: string; prevMatchCount: number }
>()

export async function sendPrompt(page: Page, text: string): Promise<void> {
  const textarea = page.locator('[data-composer-root] textarea').first()
  await textarea.waitFor({ state: 'visible', timeout: 15_000 })
  const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 80)
  const snapshot = await page.evaluate((needle) => {
    const users = Array.from(document.querySelectorAll('[data-user-message]'))
    const prevMatchCount = users.filter((el) =>
      (el.textContent ?? '').replace(/\s+/g, ' ').includes(needle),
    ).length
    const assistantCount = document.querySelectorAll('[data-assistant-markdown]').length
    return { prevMatchCount, assistantCount }
  }, snippet)
  lastPromptState.set(page, {
    assistantCount: snapshot.assistantCount,
    snippet,
    prevMatchCount: snapshot.prevMatchCount,
  })
  await textarea.fill(text)
  const submitBtn = page.locator('[data-composer-submit]').first()
  if ((await submitBtn.count()) > 0 && (await submitBtn.isEnabled())) {
    await submitBtn.click()
  } else {
    await textarea.press('Enter')
  }
  const deadline = Date.now() + 15_000
  while (Date.now() < deadline) {
    const matchCount = await page.evaluate((needle) => {
      const users = Array.from(document.querySelectorAll('[data-user-message]'))
      return users.filter((el) => (el.textContent ?? '').replace(/\s+/g, ' ').includes(needle)).length
    }, snippet)
    if (matchCount > snapshot.prevMatchCount) {
      return
    }
    await page.waitForTimeout(50)
  }
}

export async function waitForSettledReply(
  page: Page,
  timeoutMs = 30_000,
): Promise<Locator> {
  const start = Date.now()
  const state = lastPromptState.get(page) ?? {
    assistantCount: await page.locator('[data-assistant-markdown]').count(),
    snippet: '',
    prevMatchCount: 0,
  }
  const deadline = start + timeoutMs
  while (Date.now() < deadline) {
    const status = await page.evaluate(({ assistantCount: prev, snippet, prevMatchCount }) => {
      const assistants = document.querySelectorAll('[data-assistant-markdown]')
      const count = assistants.length
      const streamingCount = document.querySelectorAll('[data-assistant-markdown][data-streaming]').length
      const stopCount = document.querySelectorAll('[data-composer-stop="true"]').length
      const runningCount = document.querySelectorAll('[data-state="running"]').length
      const users = Array.from(document.querySelectorAll('[data-user-message]'))
      const matchedUsers = snippet
        ? users.filter((el) => (el.textContent ?? '').replace(/\s+/g, ' ').includes(snippet))
        : users
      const targetUser =
        snippet && matchedUsers.length > prevMatchCount
          ? matchedUsers[matchedUsers.length - 1]
          : snippet
            ? null
            : users.length > 0
              ? users[users.length - 1]
              : null
      const lastAssistant = count > 0 ? assistants[count - 1] : null
      const followsTargetUser =
        targetUser === null || targetUser === undefined
          ? snippet
            ? false
            : count > prev
          : lastAssistant !== null &&
            lastAssistant !== undefined &&
            (targetUser.compareDocumentPosition(lastAssistant) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      return {
        ready: count > 0 && followsTargetUser && streamingCount === 0 && stopCount === 0 && runningCount === 0,
      }
    }, state)
    if (status.ready) {
      // Wait briefly to ensure multi-hop tool turns don't immediately reopen.
      await page.waitForTimeout(300)
      const stillActive =
        (await page.locator('[data-assistant-markdown][data-streaming], [data-composer-stop="true"], [data-state="running"]').count()) > 0
      if (!stillActive) {
        return page.locator('[data-assistant-markdown]').last()
      }
    }
    await page.waitForTimeout(100)
  }
  throw new Error(`Timed out after ${String(timeoutMs)}ms waiting for assistant reply to settle`)
}
