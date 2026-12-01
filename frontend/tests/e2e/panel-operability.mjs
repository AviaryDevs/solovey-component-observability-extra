import { readFile } from 'node:fs/promises'

const supportResponse = response => {
  const url = new URL(response.url())
  return url.pathname.endsWith('/api/diagnostics/bundle') && url.searchParams.get('view') === 'support'
}

// The product's existing browser runner discovers this owner-local contribution.
export async function run({page,expect,successfulObject}) {
  await page.goto('audit')
  await expect(page.locator('#audit-since-filter')).toBeVisible()
  await expect(page.locator('#audit-until-filter')).toBeVisible()
  await successfulObject(await page.request.get('api/security/audit?limit=25'))
  await page.goto('diagnostics')
  await expect(page.locator('.diagnostics')).toBeVisible()
  await expect(page.getByText('Log inspector',{exact:true})).toBeVisible()
  await successfulObject(await page.request.get('api/diagnostics/report'))
  await successfulObject(await page.request.get('api/logs/entries?count=10'))

  const previous = await page.evaluate(() => localStorage.getItem('sui:ui:mode'))
  try {
    for (const mode of ['classic', 'nexus']) {
      await page.evaluate(value => localStorage.setItem('sui:ui:mode', value), mode)
      await page.goto('diagnostics')
      await expect(page.locator('html')).toHaveAttribute('data-ui-mode', mode)
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async value => sessionStorage.setItem('diagnostics-support-copy', value) },
        })
        sessionStorage.removeItem('diagnostics-support-copy')
      })

      const [copiedResponse] = await Promise.all([
        page.waitForResponse(supportResponse),
        page.getByRole('button', { name: 'Copy for support', exact: true }).click(),
      ])
      const copied = await successfulObject(copiedResponse)
      expect(copied.schema).toBe('solovey.diagnostics-support/v1')
      await expect.poll(() => page.evaluate(() => {
        const text = sessionStorage.getItem('diagnostics-support-copy')
        return text ? JSON.parse(text) : null
      })).toEqual(copied.report)

      const [downloaded, downloadedResponse] = await Promise.all([
        page.waitForEvent('download'),
        page.waitForResponse(supportResponse),
        page.getByRole('button', { name: 'Download support bundle', exact: true }).click(),
      ])
      expect(downloaded.suggestedFilename()).toMatch(/^solovey-ui-support-\d+\.json$/)
      const bundle = await successfulObject(downloadedResponse)
      expect(bundle.schema).toBe('solovey.diagnostics-support/v1')
      expect(JSON.parse(await readFile(await downloaded.path(), 'utf8'))).toEqual(bundle)
    }
  } finally {
    await page.evaluate(value => {
      sessionStorage.removeItem('diagnostics-support-copy')
      if (value === null) localStorage.removeItem('sui:ui:mode')
      else localStorage.setItem('sui:ui:mode', value)
    }, previous)
  }
}
