/** Reveal seeded demo chats after content acceptance adds newer rows to the fixture. */
export async function revealDemonstrationChats(page, minimum = 1) {
  const workspace = page.locator('[data-sidebar-workspaces]')
  // Project partitions retain the native tree offscreen and render their own
  // navigation buttons. Use whichever visible occurrence owns the row.
  const rows = workspace.locator('[data-row-key^="session:"]:visible, [data-prism-org-session]:visible').filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  if (await rows.nth(minimum - 1).isVisible()) return
  // The isolated host can archive old demonstrations as it ages. Show the
  // seeded history through native controls rather than rewriting profile files.
  await page.getByRole('button', { name: '视图选项', exact: true }).click()
  await page.getByText('全部对话（显示已归档）', { exact: true }).click()
  // View changes and newly created sessions update the native list asynchronously.
  // An immediate isVisible() can precede the history expander's actual mount.
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await rows.nth(minimum - 1).isVisible()) return
    const more = workspace.getByText(/^展开其余.*个会话$/).first()
    if (await more.isVisible()) await more.click()
    await page.waitForTimeout(200)
  }
  await rows.nth(minimum - 1).waitFor({ state: 'visible' })
}
