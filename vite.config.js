import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve } from 'path';
import { gzipSync } from 'zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function adminSpaFallbackPlugin() {
  return {
    name: 'playgo-admin-spa-fallback',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ? req.url.split('?')[0] : '';
        if (url === '/admin' || url.startsWith('/admin/')) {
          req.url = '/admin.html';
        }
        next();
      });
    }
  };
}

// Engine Stockfish untuk review catur: disajikan dari node_modules saat dev, disalin ke dist/engine saat build
// (plus versi .gz, dikirim server bila browser mendukung karena Nginx default tidak mengompres file wasm)
const ENGINE_DIR = resolve(__dirname, 'node_modules/stockfish/bin');
const ENGINE_FILES = ['stockfish-18-lite-single.js', 'stockfish-18-lite-single.wasm'];

function stockfishEnginePlugin() {
  return {
    name: 'playgo-stockfish-engine',
    configureServer(server) {
      server.middlewares.use('/engine', (req, res, next) => {
        const name = (req.url || '').split('?')[0].replace(/^\//, '');
        if (!ENGINE_FILES.includes(name)) return next();
        res.setHeader('Content-Type', name.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        createReadStream(join(ENGINE_DIR, name)).pipe(res);
      });
    },
    writeBundle(options) {
      const outDir = join(options.dir || resolve(__dirname, 'dist'), 'engine');
      mkdirSync(outDir, { recursive: true });
      for (const name of ENGINE_FILES) {
        const data = readFileSync(join(ENGINE_DIR, name));
        writeFileSync(join(outDir, name), data);
        writeFileSync(join(outDir, `${name}.gz`), gzipSync(data, { level: 9 }));
      }
    }
  };
}

export default defineConfig({
  plugins: [react(), adminSpaFallbackPlugin(), stockfishEnginePlugin()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        admin: resolve(__dirname, 'admin.html')
      }
    }
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:5172',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://localhost:5172',
        ws: true
      }
    }
  }
});
