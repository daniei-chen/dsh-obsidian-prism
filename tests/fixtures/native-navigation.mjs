/** Reveal seeded demo chats after content acceptance adds newer rows to the fixture. */
export async function revealDemonstrationChats(page, minimum = 1) {
  const workspace = page.locator('[data-sidebar-workspaces]')
  const rows = workspace.locator('[data-row-key^="session:"]').filter({ hasText: /RC8|Prism · 原生对话与工作区/ })
  if (await rows.count() >= minimum) return
  // The isolated host can archive old demonstrations as it ages. Show the
  // seeded history through native controls rather than rewriting profile files.
  await page.getByRole('button', { name: '视图选项', exact: true }).click()
  await page.getByText('全部对话（显示已归档）', { exact: true }).click()
  const more = workspace.getByText(/^展开其余.*个会话$/).first()
  if (await more.isVisible()) await more.click()
  await rows.nth(minimum - 1).waitFor({ state: 'visible' })
}
