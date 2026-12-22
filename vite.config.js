import { defineConfig } from 'vite'

// Built as one classic script: some places that host single pages refuse ES
// modules, and the game has nothing to split anyway.
const classic = {
  name: 'classic-script',
  enforce: 'post',
  transformIndexHtml: (html) => {
    const tags = []
    html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>\s*/g, (_, src) => { tags.push(`<script src="${src}"></script>`); return '' })
    return tags.length ? html.replace('</body>', `${tags.join('\n')}\n</body>`) : html
  },
  apply: 'build',
}

// Relative paths, so the same build works at a403.space/tarn/ and anywhere else.
export default defineConfig({
  base: './',
  plugins: [classic],
  build: { modulePreload: false, chunkSizeWarningLimit: 1200, rollupOptions: { output: { format: 'iife', entryFileNames: 'assets/tarn.js', assetFileNames: 'assets/tarn[extname]' } } },
})
