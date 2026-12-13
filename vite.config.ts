import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * 公开部署缓存策略（dev 与 preview 均生效）：
 *   - wasm / 模型：长缓存 + immutable（文件名带 hash 或内容稳定）
 *   - HTML：短缓存（no-cache），保证入口更新立即可见
 * 真实部署（如 GitHub Pages）需在托管侧配置等价响应头。
 */
function applyCacheHeaders(req: { url?: string }, res: { setHeader: (k: string, v: string) => void }) {
  const url = req.url || '';
  if (/\/wasm\//.test(url) || /\/models\//.test(url)) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (/\.html(?:$|\?)/.test(url)) {
    res.setHeader('Cache-Control', 'no-cache');
  }
}

function cacheHeadersPlugin(): Plugin {
  return {
    name: 'spellcraft-cache-headers',
    configureServer(server) {
      server.middlewares.use((req: any, res: any, next: any) => { applyCacheHeaders(req, res); next(); });
    },
    configurePreviewServer(server) {
      server.middlewares.use((req: any, res: any, next: any) => { applyCacheHeaders(req, res); next(); });
    },
  };
}

export default defineConfig({
  // relative asset paths: the build works from any folder or GitHub Pages subpath
  base: './',
  plugins: [cacheHeadersPlugin()],
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        demo: resolve(__dirname, 'index.html'),
        lab: resolve(__dirname, 'lab.html'),
        pop: resolve(__dirname, 'pop.html'),
        'gesture-check': resolve(__dirname, 'gesture-check.html'),
        spellcraft: resolve(__dirname, 'spellcraft.html'),
      },
    },
  },
});
