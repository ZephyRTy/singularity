// Exercise a real sandboxed window. CI uses the packaged binary on both hosts.
import { _electron } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import { createRequire } from 'node:module'

const packaged = !process.argv.includes('--dev')
const executable = process.platform === 'darwin'
  ? 'Singularity.app/Contents/MacOS/Singularity'
  : 'Singularity.exe'
const binary = process.env.SINGULARITY_BINARY ||
  resolve('out', `Singularity-${process.platform}-${process.arch}`, executable)
const profile = await mkdtemp(join(tmpdir(), 'singularity-test-'))
const start = performance.now()
let app
try {
  app = await _electron.launch({
    executablePath: packaged ? binary : createRequire(import.meta.url)('electron'),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + profile, '--disable-background-networking'],
    timeout: 30000
  })
  const page = await app.firstWindow()
  const errors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', err => errors.push(err.message))
  page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text()) })
  await page.locator('[data-node-id="lin"]').waitFor()
  const readyMs = Math.round(performance.now() - start)
  const info = await page.evaluate(() => window.singularity.describe())
  assert.equal(info.packaged, packaged)
  assert.equal(info.mode, 'offline-preview')
  assert.equal(info.platform, process.platform)
  assert.deepEqual(await page.evaluate(() => [
    Object.keys(window.singularity), typeof require, typeof process, typeof window.ipcRenderer
  ]), [['describe'], 'undefined', 'undefined', 'undefined'])
  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const { sandbox, contextIsolation, nodeIntegration } = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences()
    return { sandbox, contextIsolation, nodeIntegration }
  })
  assert.deepEqual(prefs, { sandbox: true, contextIsolation: true, nodeIntegration: false })
  await app.context().setOffline(true)
  await page.reload()
  await page.locator('[data-node-id="lin"]').waitFor()
  assert.equal(await page.evaluate(() => window.open('about:blank') === null), true)
  for (const [width, height] of [[1480, 940], [1180, 700]]) {
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size), [width, height])
    await page.waitForFunction(w => window.innerWidth === w, width)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    if (process.env.SINGULARITY_SHOTS) {
      await page.screenshot({ path: join(process.env.SINGULARITY_SHOTS, width + '.png') })
    }
    assert.deepEqual(await page.evaluate(() => {
      const viewport = document.getElementById('graph-viewport').getBoundingClientRect()
      const clipped = [...document.querySelectorAll('.graph-node')].filter(node => {
        const b = node.getBoundingClientRect()
        return b.left < viewport.left || b.right > viewport.right || b.bottom > viewport.bottom
      })
      const overflow = [...document.querySelectorAll('.topbar-left, .topbar-right')].filter(el => el.scrollWidth > el.clientWidth)
      return clipped.concat(overflow).map(node => node.className)
    }), [])
  }
  await page.locator('#split-resizer').press('ArrowLeft')
  assert.equal(await page.locator('#split-resizer').getAttribute('aria-valuenow'), '425')
  await page.locator('#split-resizer').press('ArrowRight')
  await page.locator('[data-node-id="guild"]').press('Enter')
  assert.match(await page.locator('.drawer-title').innerText(), /钟表行会/)
  for (const [i, id] of ['graph', 'rules', 'timeline', 'wiki', 'compare'].entries()) {
    await page.keyboard.press(String(i + 1))
    await page.locator(`[data-view="${id}"][aria-selected="true"]`).waitFor()
  }
  await page.locator('[data-view="graph"]').click()
  await page.locator('[data-perspective="guild"]').click()
  await page.locator('#btn-return-author').click()
  await page.locator('#btn-settings').click()
  await page.getByLabel('角色数', { exact: true }).fill('5')
  assert.equal(await page.locator('output').textContent(), '100 次')
  await page.keyboard.press('Escape')
  for (const world of ['last-memory', 'divine-sword', 'empty-world', 'time-market']) {
    await page.locator('#btn-worlds').click()
    await page.locator(`[data-switch-world="${world}"]`).click()
    await page.locator('#dialog-worlds').waitFor({ state: 'hidden' })
    await page.locator(world === 'empty-world' ? '.empty-observatory' : '.graph-node').first().waitFor()
  }
  await page.locator('#composer-input').fill('新增设定：雾港时间当铺')
  await page.locator('#btn-send').click()
  await page.locator('.graph-node.is-draft').waitFor()
  await page.reload()
  await page.locator('[data-node-id="lin"]').waitFor()
  assert.equal(await page.locator('.graph-node.is-draft').count(), 0)
  assert.deepEqual(errors, [])
  const workingSetKiB = await app.evaluate(({app}) =>
    app.getAppMetrics().reduce((total, item) => total + item.memory.workingSetSize, 0))
  console.log({ ...info, readyMs, workingSetMiB: Math.round(workingSetKiB / 1024) })
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
