import { expect, test } from '@playwright/test'

test('真实 Chromium：启动 SSE、人工审批及终态', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await page.getByRole('button', { name: '启动运行' }).click()
  await expect(page.getByText('等待人工审批', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: '批准此提案' }).click()
  await expect(page.locator('.run-bar').getByText('已完成', { exact: true })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Illegal invocation')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('真实 Chromium：断流恢复后可拒绝审批', async ({ page }) => {
  await page.goto('/')
  await page.locator('#scenario').selectOption('disconnect')
  await page.getByRole('button', { name: '启动运行' }).click()
  await expect(page.getByText('等待人工审批', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: '拒绝', exact: true }).click()
  await expect(page.locator('.run-bar').getByText('失败 / 阻塞', { exact: true })).toBeVisible({ timeout: 15_000 })
})
