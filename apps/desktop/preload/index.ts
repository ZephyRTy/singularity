import { contextBridge, ipcRenderer } from 'electron'
import { runtimeChannel, type DesktopAPI } from '@singularity/contracts'

const desktop: DesktopAPI = {
  describe: () => ipcRenderer.invoke(runtimeChannel),
  agent: {
    materials: point=>ipcRenderer.invoke('agent:materials',point),
    readMaterial: input=>ipcRenderer.invoke('agent:readMaterial',input),
    removeMaterial: input=>ipcRenderer.invoke('agent:removeMaterial',input),
    reopenReview: input=>ipcRenderer.invoke('agent:reopenReview',input),
    compareReview: input=>ipcRenderer.invoke('agent:compareReview',input),
    currentReview: point=>ipcRenderer.invoke('agent:currentReview',point),
    updateReview: update=>ipcRenderer.invoke('agent:updateReview',update),
    displayed: key=>ipcRenderer.invoke('agent:displayed',key),
    approveReview: input=>ipcRenderer.invoke('agent:approveReview',input),
    inspectSource: query=>ipcRenderer.invoke('agent:inspectSource',query),
    excerptSource: query=>ipcRenderer.invoke('agent:excerptSource',query),
    editSource: query=>ipcRenderer.invoke('agent:editSource',query),
    selectSource: query=>ipcRenderer.invoke('agent:selectSource',query),
    previewDraft: input=>ipcRenderer.invoke('agent:previewDraft',input),
    connectionLogs: ()=>ipcRenderer.invoke('agent:connectionLogs'),
    clearConnectionLogs: ()=>ipcRenderer.invoke('agent:clearConnectionLogs'),
    models: connection=>ipcRenderer.invoke('agent:models',connection),
    history: query=>ipcRenderer.invoke('agent:history',query),
    detail: query=>ipcRenderer.invoke('agent:detail',query),
    clearHistory: scope=>ipcRenderer.invoke('agent:clearHistory',scope),
    startup: () => ipcRenderer.invoke('agent:startup'),
    autoRestore: enabled => ipcRenderer.invoke('agent:autoRestore',enabled),
    status: () => ipcRenderer.invoke('agent:status'),
    connect: options => ipcRenderer.invoke('agent:connect',options),
    disconnect: () => ipcRenderer.invoke('agent:disconnect'),
    runSimulation: request => ipcRenderer.invoke('agent:runSimulation',request),
    compose: request => ipcRenderer.invoke('agent:compose',request),
    cancel: () => ipcRenderer.invoke('agent:cancel'),
    usage: () => ipcRenderer.invoke('agent:usage')
  },
  worlds: {
    inspectRepair: input=>ipcRenderer.invoke('worlds:inspectRepair',input),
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
