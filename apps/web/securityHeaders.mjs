// Cabeceras de seguridad de toda la web, incluida la app del celular en /m (docs/seguridad.md).
// El mapa y el modelo 3D van en iframes `srcdoc`, que heredan esta misma política: por eso están acá sus dominios.
const MAP_SCRIPTS = ['https://unpkg.com/maplibre-gl@4.7.1/', 'https://unpkg.com/three@0.149.0/', 'https://unpkg.com/pmtiles@3.2.1/'];
const MAP_DATA = [
  'https://tiles.openfreemap.org',
  'https://overturemaps-extras-us-west-2.s3.amazonaws.com',
  'https://s3.amazonaws.com/elevation-tiles-prod/',
];

/** @param {{ supabaseUrl?: string, dev?: boolean }} o */
export function securityHeaders({ supabaseUrl, dev = false }) {
  let supabase = [];
  try {
    const u = new URL(supabaseUrl ?? '');
    supabase = [u.origin, u.origin.replace(/^http/, 'ws')];
  } catch { /* sin proyecto configurado: solo 'self' */ }
  const csp = {
    'default-src': ["'self'"],
    // 'unsafe-inline': las páginas son estáticas y Next escribe sus propios scripts adentro, sin nonce posible.
    'script-src': ["'self'", "'unsafe-inline'", ...MAP_SCRIPTS, ...(dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", "'unsafe-inline'", MAP_SCRIPTS[0]],
    'img-src': ["'self'", 'data:', 'blob:', ...supabase.slice(0, 1), ...MAP_DATA],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', 'blob:', ...supabase, ...MAP_DATA, ...(dev ? ['ws:'] : [])],
    'media-src': ["'self'", 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return [
    { key: 'Content-Security-Policy', value: Object.entries(csp).map(([k, v]) => [k, ...v].join(' ')).join('; ') },
    { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=(), browsing-topics=()' },
    // Vercel manda «*» en los archivos estáticos; ninguna otra web necesita leerlos.
    { key: 'Access-Control-Allow-Origin', value: 'https://kova-health.vercel.app' },
  ];
}
