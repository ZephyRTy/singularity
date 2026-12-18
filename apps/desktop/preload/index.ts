import { contextBridge, ipcRenderer } from 'electron'
import { runtimeChannel, type DesktopAPI } from '@singularity/contracts'

const desktop: DesktopAPI = {
  describe: () => ipcRenderer.invoke(runtimeChannel),
  worlds: {
    list: () => ipcRenderer.invoke('worlds:list'),
    create: seed => ipcRenderer.invoke('worlds:create', seed),
    read: cursor => ipcRenderer.invoke('worlds:read', cursor),
    preview: change => ipcRenderer.invoke('worlds:preview', change),
    accept: id => ipcRenderer.invoke('worlds:accept', id),
    reject: id => ipcRenderer.invoke('worlds:reject', id),
    exportArchive: world => ipcRenderer.invoke('worlds:exportArchive', world),
    importArchive: () => ipcRenderer.invoke('worlds:importArchive')
  }
}
contextBridge.exposeInMainWorld('singularity', desktop)
