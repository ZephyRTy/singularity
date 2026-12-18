import { build as bundle } from 'esbuild'
import { build as render } from 'vite'

await bundle({
  entryPoints: { main: 'main/index.ts', preload: 'preload/index.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  bundle: true,
  loader: { '.sql': 'text' },
  external: ['electron']
})
await render({
  root: 'renderer',
  base: './',
  build: { outDir: '../dist/renderer', emptyOutDir: true }
})
