import { bindWorlds } from './worlds'
import { app, BrowserWindow, ipcMain, net, protocol, session } from 'electron'
import squirrelStartup from 'electron-squirrel-startup'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runtimeChannel, type RuntimeInfo } from '@singularity/contracts'
import { authorizeQuery, entry, rendererFile } from './policy'

async function start() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'singularity', privileges: { standard: true, secure: true } }
  ])
  await app.whenReady()
  const local = session.defaultSession
  local.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  local.setPermissionCheckHandler(() => false)
  local.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (_details, done) => done({ cancel: true }))
  protocol.handle('singularity', request => {
    const file = rendererFile(request.url)
    if (!file || request.method !== 'GET') return new Response(null, { status: 404 })
    return net.fetch(pathToFileURL(join(__dirname, 'renderer', file)).href)
  })

  const mac = process.platform === 'darwin'
  const win = new BrowserWindow({
    width: 1480, height: 940, minWidth: 1180, minHeight: 680,
    show: false, backgroundColor: '#111824', autoHideMenuBar: true,
    ...(mac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 14, y: 16 } } : {}),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      nodeIntegration: false, sandbox: true, contextIsolation: true,
      webviewTag: false, devTools: !app.isPackaged
    }
  })
  bindWorlds(win)
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => { if (event.url !== entry) event.preventDefault() })
  contents.on('will-attach-webview', event => event.preventDefault())
  ipcMain.handle(runtimeChannel, (event, ...args): RuntimeInfo => {
    const frame = event.senderFrame
    authorizeQuery(event.sender === contents, frame === contents.mainFrame, frame?.url, args)
    return {
      version: app.getVersion(), packaged: app.isPackaged, mode: 'offline-preview',
      platform: mac ? 'darwin' : process.platform === 'win32' ? 'win32' : 'other'
    }
  })
  win.once('ready-to-show', () => win.show())
  await win.loadURL(entry)
}

if (!squirrelStartup) {
  app.on('window-all-closed', () => app.quit())
  start().catch(error => {
    console.error('Desktop startup failed', error)
    app.exit(1)
  })
}
