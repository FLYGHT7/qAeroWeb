import { createReadStream } from 'node:fs'
import { cp, stat } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { securityHeaders } from './security-headers.ts'

const require = createRequire(import.meta.url)
const assets = resolve(dirname(require.resolve('cesium/package.json')), 'Build/Cesium')
const folders = ['Assets', 'ThirdParty', 'Widgets', 'Workers']
const contentTypes: Record<string, string> = {
  '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, fileURLToPath(new URL('../../', import.meta.url)), '')
  const apiPort = Number(process.env.VIEWER_API_PORT || environment.VIEWER_API_PORT || 3005)
  const port = Number(process.env.VIEWER_WEB_PORT || environment.VIEWER_WEB_PORT || 5175)

  return {
    plugins: [
      react(),
      {
        // Cesium incluye un token de demostración de su cuenta. El visor usa el suyo o ninguno.
        name: 'viewer-without-demo-token',
        apply: 'build',
        transform(code, id) {
          if (!/@cesium[\\/]engine[\\/]Source[\\/]Core[\\/]Ion\.js$/.test(id)) return
          const clean = code.replace(/"eyJ[\w.-]+"/, '""')
          if (clean === code) this.error('No se encontró el token de demostración de Cesium. Revisa dónde está ahora.')
          return { code: clean, map: null }
        },
      },
      {
        name: 'viewer-cesium-assets',
        configureServer(server) {
          server.middlewares.use('/cesium', (req, res, next) => {
            let pathname: string
            try {
              pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname)
            } catch {
              res.statusCode = 400
              res.end()
              return
            }
            const file = resolve(assets, '.' + pathname)
            if (!folders.some((folder) => file.startsWith(resolve(assets, folder) + sep))) {
              next()
              return
            }
            void stat(file).then((result) => {
              if (!result.isFile()) return next()
              res.setHeader('Content-Type', contentTypes[extname(file)] ?? 'application/octet-stream')
              res.setHeader('Content-Length', result.size)
              if (req.method === 'HEAD') return res.end()
              const stream = createReadStream(file)
              stream.on('error', (error) => res.destroy(error))
              stream.pipe(res)
            }, () => next())
          })
        },
        async closeBundle() {
          await Promise.all(folders.map((folder) =>
            cp(resolve(assets, folder), resolve(import.meta.dirname, 'dist', 'cesium', folder), { recursive: true }),
          ))
        },
      },
    ],
    // Del .env de la raíz, el navegador solo recibe las variables que empiezan por VITE_.
    envDir: fileURLToPath(new URL('../../', import.meta.url)),
    define: { CESIUM_BASE_URL: JSON.stringify('/cesium/') },
    server: {
      host: '127.0.0.1',
      port,
      strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${apiPort}` },
    },
    preview: {
      host: '127.0.0.1',
      headers: securityHeaders,
      proxy: { '/api': `http://127.0.0.1:${apiPort}` },
    },
    build: {
      rolldownOptions: {
        // Los controles de Cesium no se usan. Sin esto se incluirían igual, con una librería que evalúa texto
        // como código, algo que la política de contenido (CSP) bloquea.
        treeshake: { moduleSideEffects: [{ test: /@cesium[\\/]widgets/, sideEffects: false }] },
        output: { codeSplitting: { groups: [{ name: 'cesium', test: /node_modules[\\/](cesium|@cesium)[\\/]/ }] } },
      },
    },
  }
})
