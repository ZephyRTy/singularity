export const entry = 'singularity://workbench/index.html'

export function rendererFile(url: string): string | undefined {
  if (url === entry) return 'index.html'
  return /^singularity:\/\/workbench\/(assets\/[\w-]+\.(?:css|js))$/.exec(url)?.[1]
}

export function authorizeQuery(
  fromWindow: boolean, mainFrame: boolean, url: string | undefined, args: unknown[], expected = 0
): void {
  if (!fromWindow || !mainFrame || url !== entry || args.length !== expected) {
    throw new Error('E_FORBIDDEN')
  }
}
