import { describe, expect, it } from 'vitest'
import { authorizeQuery, entry, rendererFile } from './policy'

describe('desktop boundary', () => {
  it('accepts a no-argument query from the main frame', () => {
    expect(() => authorizeQuery(true, true, entry, [])).not.toThrow()
  })
  it.each([
    [false, true, entry, []],
    [true, false, entry, []],
    [true, true, undefined, []],
    [true, true, 'https://workbench/index.html', []],
    [true, true, entry + '?x', []],
    [true, true, entry, [{ command: 'exec' }]]
  ] as const)('rejects unauthorized sender, URL or arguments %#', (owner, main, url, args) => {
    expect(() => authorizeQuery(owner, main, url, [...args])).toThrow('E_FORBIDDEN')
  })
  it('limits packaged resources to the UI entry and its assets', () => {
    expect(rendererFile(entry)).toBe('index.html')
    expect(rendererFile('singularity://workbench/assets/index-Q_2.js')).toBe('assets/index-Q_2.js')
    for (const path of ['main.cjs', 'preload.cjs', '../package.json', 'assets/../main.js',
      'assets/%2e%2e/secret.js', 'assets/main.js?path=/etc', 'assets/other.html']) {
      expect(rendererFile('singularity://workbench/' + path)).toBeUndefined()
    }
    expect(rendererFile('singularity://untrusted/assets/main.js')).toBeUndefined()
  })
})
