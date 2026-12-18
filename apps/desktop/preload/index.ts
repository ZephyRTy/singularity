import { contextBridge, ipcRenderer } from 'electron'
import { runtimeChannel, type DesktopAPI } from '@singularity/contracts'

const desktop: DesktopAPI = {
  describe: () => ipcRenderer.invoke(runtimeChannel)
}
contextBridge.exposeInMainWorld('singularity', desktop)
