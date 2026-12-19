import { contextBridge, ipcRenderer } from 'electron'
import { runtimeChannel, type DesktopAPI } from '@singularity/contracts'

const desktop: DesktopAPI = {
  describe: () => ipcRenderer.invoke(runtimeChannel),
  agent: {
    status: () => ipcRenderer.invoke('agent:status'),
    connect: options => ipcRenderer.invoke('agent:connect',options),
    disconnect: () => ipcRenderer.invoke('agent:disconnect'),
    compose: request => ipcRenderer.invoke('agent:compose',request),
    cancel: () => ipcRenderer.invoke('agent:cancel'),
    usage: () => ipcRenderer.invoke('agent:usage')
  },
  worlds: {
    list: () => ipcRenderer.invoke('worlds:list'),
    create: seed => ipcRenderer.invoke('worlds:create', seed),
    read: cursor => ipcRenderer.invoke('worlds:read', cursor),
    readAt: input => ipcRenderer.invoke('worlds:readAt',input),
    timeline: input => ipcRenderer.invoke('worlds:timeline',input),
    recover: world => ipcRenderer.invoke('worlds:recover',world),
    preview: change => ipcRenderer.invoke('worlds:preview', change),
    accept: id => ipcRenderer.invoke('worlds:accept', id),
    reject: id => ipcRenderer.invoke('worlds:reject', id),
    exportArchive: world => ipcRenderer.invoke('worlds:exportArchive', world),
    importArchive: () => ipcRenderer.invoke('worlds:importArchive')
  }
}
contextBridge.exposeInMainWorld('singularity', desktop)
