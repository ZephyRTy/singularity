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
  const launch = () => _electron.launch({
    executablePath: packaged ? binary : createRequire(import.meta.url)('electron'),
    args: [...(packaged ? [] : ['.']), '--user-data-dir=' + profile, '--disable-background-networking'],
    timeout: 30000
  })
  app = await launch()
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
  ]), [['describe', 'worlds'], 'undefined', 'undefined', 'undefined'])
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
  const theme = async (window, mode) => {
    await window.locator('html[data-theme="'+mode+'"]').waitFor()
    const label = await window.locator('#btn-theme-cycle').getAttribute('aria-label')
    assert.ok(label.includes({light:'冷灰制图',dark:'午夜星图',split:'日夜双面'}[mode]))
    const schemes = await window.evaluate(() => ['.ms-scope','.ob-scope'].map(selector =>
      getComputedStyle(document.querySelector(selector)).colorScheme))
    assert.deepEqual(schemes, mode==='split' ? ['light','dark'] : [mode,mode])
  }
  const capture = async (window, name) => {
    if (process.env.SINGULARITY_SHOTS) await window.screenshot({path: join(process.env.SINGULARITY_SHOTS, name+'.png')})
  }
  await theme(page,'light')
  await page.locator('#btn-theme-cycle').click()
  await theme(page,'dark')
  await capture(page,'demo-dark')
  await page.locator('#btn-theme-cycle').click()
  await theme(page,'split')
  await capture(page,'demo-split')
  await page.locator('#btn-theme-cycle').click()
  await theme(page,'light')
  await page.locator('#split-resizer').press('ArrowLeft')
  assert.equal(await page.locator('#split-resizer').getAttribute('aria-valuenow'), '425')
  await page.locator('#split-resizer').press('ArrowRight')
  await page.locator('#split-resizer').press('End')
  assert.equal(await page.locator('#split-resizer').getAttribute('aria-valuenow'),'540')
  await capture(page,'narrow')
  assert.equal(await page.locator('.topbar-right').evaluate(bar=>bar.scrollWidth<=bar.clientWidth),true)
  await page.locator('#split-resizer').press('Home')
  assert.equal(await page.locator('#split-resizer').getAttribute('aria-valuenow'),'340')
  await page.reload()
  await page.locator('[data-node-id="lin"]').waitFor()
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
  await page.locator('[data-theme-choice=dark]').click()
  await theme(page,'dark')
  await capture(page,'appearance')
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
  await page.locator('#btn-worlds').click()
  await page.getByRole('button', { name: '创建本地世界' }).click()
  const preview = page.getByRole('button', { name: '预览变更' })
  await preview.waitFor()
  assert.equal(await page.locator('[name=from]').inputValue(), 'lin')
  assert.equal(await page.locator('[name=to]').inputValue(), 'guild')
  await theme(page,'dark')
  const split = page.locator('#split-resizer')
  await split.press('End')
  assert.equal(await split.getAttribute('aria-valuenow'),'540')
  assert.equal(await page.locator('.local-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth),true)
  await page.locator('#btn-toggle-drawer').click()
  await page.locator('#provenance-drawer').waitFor({state:'hidden'})
  await page.locator('[data-entity=lin]').press('Enter')
  assert.equal(await page.locator('.drawer-title').textContent(),'林')
  await page.getByLabel('收起时间轴').click()
  assert.equal(await page.locator('.local-track').count(),0)
  await page.getByLabel('展开时间轴').click()
  await split.press('ArrowLeft')
  assert.equal(await split.getAttribute('aria-valuenow'),'528')
  await page.locator('input[name=amount]').fill('50')
  await preview.click()
  await page.getByText(/E_VALUE/).waitFor()
  await page.locator('input[name=amount]').fill('12')
  await preview.click()
  await capture(page,'local-dark')
  await page.locator('#btn-theme-cycle').click()
  await theme(page,'split')
  await capture(page,'local-split')
  await page.locator('#btn-settings').click()
  assert.equal(await page.locator('[data-theme-choice=split]').getAttribute('aria-pressed'),'true')
  await page.locator('[data-theme-choice=light]').click()
  await page.getByLabel('关闭设置').click()
  await theme(page,'light')
  await capture(page,'local-light')
  await page.locator('#btn-theme-cycle').click()
  await page.getByRole('button', { name: '确认提交至试演' }).click()
  await page.getByText('28 日', {exact:true}).waitFor()
  if (process.env.SINGULARITY_SHOTS) {
    await page.screenshot({ path:join(process.env.SINGULARITY_SHOTS,'market.png') })
  }
  assert.deepEqual(errors, [])
  await app.close()
  app = await launch()
  const reopened = await app.firstWindow()
  reopened.setDefaultTimeout(6000)
  await reopened.getByText('28 日', {exact:true}).waitFor()
  await theme(reopened,'dark')
  await reopened.getByRole('button',{name:'上一修订'}).click()
  await reopened.getByText('40 日',{exact:true}).waitFor()
  await reopened.getByText(/历史只读/).waitFor()
  await reopened.getByRole('button',{name:'下一修订'}).click()
  await reopened.getByText('28 日',{exact:true}).waitFor()
  await reopened.getByRole('tab',{name:'试演 r1'}).press('ArrowLeft')
  await reopened.getByText('40 日',{exact:true}).waitFor()
  await reopened.locator('#btn-settings').click()
  await reopened.locator('[data-theme-choice=light]').click()
  await reopened.keyboard.press('Escape')
  await reopened.getByRole('tab', {name:'正史 r0'}).click()
  await reopened.getByText('40 日', {exact:true}).waitFor()
  const filePath = join(profile, '时间 集市.singularity')
  await app.evaluate(({dialog}, path) => {
    dialog.showSaveDialog = async () => ({canceled:false, filePath:path})
    dialog.showOpenDialog = async () => ({canceled:false, filePaths:[path]})
  }, filePath)
  await reopened.getByRole('button', {name:'世界库与归档'}).click()
  await reopened.getByText('导出 .singularity…').click()
  await reopened.getByText('归档已导出。').waitFor()
  await reopened.getByText('导入为副本…').click()
  await reopened.waitForFunction(async () => (await window.singularity.worlds.list()).length === 2)
  await reopened.getByRole('tab', {name:'试演 r1'}).click()
  await reopened.getByText('28 日', {exact:true}).waitFor()
  reopened.on('pageerror', err => errors.push(err.message))
  const button = name => reopened.getByRole('button', {name, exact:true})
  const shot = async name => {
    if (process.env.SINGULARITY_SHOTS) await reopened.screenshot({path:join(process.env.SINGULARITY_SHOTS,name+'.png')})
  }
  async function createLocal(template, name) {
    await button('世界库与归档').click()
    await reopened.locator('[data-template="'+template+'"]').click()
    if (template === 'last-memory') await shot('library')
    await button('创建本地世界').click()
    await reopened.locator('.title-chronicle').filter({hasText:name}).waitFor()
  }
  async function confirmTrial() {
    await button('确认提交至试演').click()
    await button('预览变更').waitFor()
  }
  await createLocal('last-memory','最后的记忆')
  await button('预览变更').click()
  await reopened.locator('[data-event=faded]').waitFor()
  assert.match(await reopened.locator('.local-diff').innerText(), /神力（派生）/)
  await shot('memory')
  await confirmTrial()
  assert.match(await reopened.locator('[data-entity=river]').innerText(), /否/)
  await reopened.getByRole('tab',{name:'正史 r0'}).click()
  await reopened.locator('[data-event=faded]').waitFor({state:'hidden'})
  await createLocal('divine-sword','弑神之剑')
  await button('预览变更').click()
  await reopened.getByText(/E_PREVENTED/).waitFor()
  await reopened.locator('[name=option]').selectOption('2')
  await button('预览变更').click()
  await reopened.getByText(/E_UNKNOWN/).waitFor()
  await reopened.locator('[name=option]').selectOption('1')
  await button('预览变更').click()
  await confirmTrial()
  await reopened.locator('[data-event=mourned]').waitFor()
  await shot('sword')
  await createLocal('resonance','回声之海')
  await button('预览变更').click()
  await confirmTrial()
  assert.equal(await reopened.getByText('5 弦',{exact:true}).count(),2)
  await createLocal('empty-world','空白世界')
  for (const name of ['城','港']) {
    await reopened.locator('[name=newName]').fill(name)
    await button('预览变更').click()
    await confirmTrial()
  }
  await button('建立关联').click()
  await button('预览变更').click()
  await confirmTrial()
  assert.equal(await reopened.locator('.local-network svg text').textContent(),'关联')
  await button('建立关联').click()
  const from = reopened.locator('[name=from]')
  const to = reopened.locator('[name=to]')
  const first = await from.inputValue()
  await from.selectOption(await to.inputValue())
  await to.selectOption(first)
  await button('预览变更').click()
  await confirmTrial()
  await reopened.locator('.local-network g[aria-label="城 ↔ 港"], .local-network g[aria-label="港 ↔ 城"]').waitFor()
  await shot('empty')
  assert.deepEqual(errors, [])
  const workingSetKiB = await app.evaluate(({app}) =>
    app.getAppMetrics().reduce((total, item) => total + item.memory.workingSetSize, 0))
  console.log({ ...info, readyMs, workingSetMiB: Math.round(workingSetKiB / 1024) })
} finally {
  await app?.close()
  await rm(profile, { recursive: true, force: true, maxRetries: 3 })
}
