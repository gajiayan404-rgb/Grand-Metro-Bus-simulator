import fs from 'fs';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';

const MODEL_MIME_MAP: Record<string, string> = {
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * Serves `public/models/**` straight from disk in dev so freshly compiled
 * multi-city GLBs / nav binaries never fall back to `index.html`.
 */
function liveModelsMiddlewarePlugin(): Plugin {
  const modelsRoot = path.resolve(__dirname, 'public', 'models');
  return {
    name: 'live-models-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0];
        if (!cleanUrl.startsWith('/models/')) {
          next();
          return;
        }
        const relPath = cleanUrl.slice('/models/'.length);
        const absPath = path.resolve(modelsRoot, relPath);
        if (!absPath.startsWith(modelsRoot) || !fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) {
          res.statusCode = 404;
          res.end(`Model asset not found: ${cleanUrl}`);
          return;
        }
        const ext = path.extname(absPath).toLowerCase();
        const stat = fs.statSync(absPath);
        res.statusCode = 200;
        res.setHeader('Content-Type', MODEL_MIME_MAP[ext] || 'application/octet-stream');
        res.setHeader('Content-Length', stat.size);
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(absPath).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [liveModelsMiddlewarePlugin()],
  server: {
    watch: {
      ignored: ['**/public/models/**'],
    },
  },
});
