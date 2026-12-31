/**
 * Headers the web app is served with. The preview applies them, and Nginx must send the same ones.
 * When adding a basemap, add its server here.
 */
const tiles = 'https://tile.openstreetmap.org https://tiles.maps.eox.at https://tiles.openfreemap.org'
/** Terrain, 3D buildings and the logos that Cesium requires. */
const ion = 'https://api.cesium.com https://assets.ion.cesium.com'

export const securityHeaders = {
  'Content-Security-Policy': [
    "default-src 'none'",
    // Cesium compiles WebAssembly and creates its workers from blob:.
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
  // OpenStreetMap requires knowing which site requests the tiles.
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Content-Type-Options': 'nosniff',
}
