import { securityHeaders } from './securityHeaders.mjs';

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  // The shared packages ship TypeScript sources.
  transpilePackages: ['@kova/api-client', '@kova/domain'],
  // No ESLint config in the repo yet; type safety is enforced by `npm run typecheck`.
  eslint: { ignoreDuringBuilds: true },
  async headers() {
    const headers = securityHeaders({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV === 'development' });
    return [{ source: '/:path*', headers }];
  },
  // The phone app built for the browser lives in public/m (scripts/build-mobile-web.mjs, docs/web-celular.md).
  async rewrites() {
    return [{ source: '/m', destination: '/m/index.html' }];
  },
  webpack(config) {
    // Shared packages import siblings as './x.js' (ESM style) while the files are .ts.
    config.resolve.extensionAlias = { '.js': ['.ts', '.tsx', '.js'] };
    return config;
  },
};

export default nextConfig;
