export const runtimeChannel = 'runtime:describe'

export interface RuntimeInfo {
  version: string
  platform: 'darwin' | 'win32' | 'other'
  packaged: boolean
  mode: 'offline-preview'
}

export interface DesktopAPI {
  describe(): Promise<RuntimeInfo>
}
