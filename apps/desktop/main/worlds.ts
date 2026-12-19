import { createAgent } from './agent'
import { app, dialog, ipcMain, type BrowserWindow } from 'electron'
import { open, rename, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { Worlds, archiveLimit } from '../../../packages/application/src/worlds'
import { id } from '../../../packages/application/src/input'
import { Store } from '../../../packages/storage/src/database'
import type { WorldAPI } from '@singularity/contracts'
import { authorizeQuery } from './policy'

const filters = [{ name: 'Singularity', extensions: ['singularity'] }]

export function bindWorlds(win: BrowserWindow) {
  const store = new Store(join(app.getPath('userData'), 'worlds.sqlite'))
  const worlds = new Worlds(store)
  app.once('will-quit', () => store.close())

  const api: WorldAPI = {
    list: async () => worlds.list(),
    create: async seed => worlds.create(seed),
    read: async point => worlds.read(point),
    readAt: async input=>worlds.readAt(input),
    timeline: async input=>worlds.timeline(input),
    recover: async world=>worlds.recover(world),
    preview: async change => worlds.preview(change),
    accept: async key => worlds.accept(key),
    reject: async key => worlds.reject(key),
    exportArchive: async value => {
      const world = id(value)
      const { canceled, filePath } = await dialog.showSaveDialog(win, {
        filters, defaultPath: 'World.singularity', title: '导出单世界归档'
      })
      if (canceled || !filePath) return false
      if (!filePath.toLowerCase().endsWith('.singularity')) throw Error('E_EXTENSION')
      const content = worlds.exportArchive(world)
      const temp = filePath + '.' + randomUUID() + '.tmp'
      try {
        await writeFile(temp, content, { flag: 'wx', mode: 0o600, flush: true })
        await rename(temp, filePath)
      } finally {
        await unlink(temp).catch(() => {})
      }
      return true
    },
    importArchive: async () => {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        filters, properties: ['openFile'], title: '导入为独立副本'
      })
      const path = filePaths[0]
      if (canceled || !path) return null
      const file = await open(path, 'r')
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.size > archiveLimit) throw Error('E_SIZE')
        return worlds.importArchive(await file.readFile('utf8'))
      } finally {
        await file.close()
      }
    }
  }
  const channels = {worlds:api,agent:createAgent(win,worlds)}
  for (const [group,methods] of Object.entries(channels)) for (const [name, invoke] of Object.entries(methods)) {
    ipcMain.handle(group+':' + name, async (event, ...args) => {
      const frame = event.senderFrame
      authorizeQuery(event.sender === win.webContents, frame === win.webContents.mainFrame,
        frame?.url, args, invoke.length)
      try {
        return await invoke(...args)
      } catch (err) {
        const code = err instanceof Error && /^E_[A-Z_]+( |$)/.test(err.message)
          ? err.message.split(' ')[0] : 'E_STORAGE'
        throw Error(code)
      }
    })
  }
}
