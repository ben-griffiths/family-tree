// Dev helper: screenshots of the built site via `vite preview`.
// Usage: node scripts/screenshots.mjs [baseUrl]
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:4173/family-tree/'
const out = '.shots'
const browser = await chromium.launch()
const errors = []

for (const [label, viewport] of [
  ['desktop', { width: 1280, height: 820 }],
  ['mobile', { width: 390, height: 844 }],
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${label} console: ${m.text()}`))
  await page.goto(base + '#/family/ben-griffiths')
  await page.waitForSelector('.pcard', { timeout: 15000 })
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${out}/${label}-family.png` })
  await page.locator('.f3 div.card', { hasText: 'Ben Griffiths' }).first().click()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${out}/${label}-family-drawer.png` })
  await page.getByRole('button', { name: 'Close record' }).click()
  await page.waitForTimeout(300)
  for (const v of ['fan', 'timeline', 'list']) {
    await page.goto(base + `#/${v}/ben-griffiths`)
    await page.waitForTimeout(900)
    await page.screenshot({ path: `${out}/${label}-${v}.png`, fullPage: v !== 'list' })
  }
  await page.close()
}
await browser.close()
console.log(errors.length ? errors.join('\n') : 'No page errors.')
