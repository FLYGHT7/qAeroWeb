/**
 * Cabeceras con las que se sirve la interfaz. La vista previa las aplica, y Nginx debe enviar las mismas.
 * Al añadir un mapa base hay que sumar aquí su servidor.
 */
const tiles = 'https://tile.openstreetmap.org https://tiles.maps.eox.at'
/** Relieve, edificios 3D y los logos que Cesium obliga a mostrar. */
const ion = 'https://api.cesium.com https://assets.ion.cesium.com'

export const securityHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    // Cesium compila WebAssembly y crea sus procesos desde blob:.
    "script-src 'self' 'wasm-unsafe-eval'",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${tiles} ${ion}`,
    `connect-src 'self' ${tiles} ${ion}`,
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=()',
  // OpenStreetMap exige saber desde qué sitio se piden las teselas.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
}
