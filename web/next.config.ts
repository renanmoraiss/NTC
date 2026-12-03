import type { NextConfig } from 'next';
import { noIndexHeader, publicationOrigin } from './src/lib/publication-policy';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  trailingSlash: true,
  images: { formats: ['image/webp'], remotePatterns: [] },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          ...(publicationOrigin() ? [] : [{ key: 'X-Robots-Tag', value: noIndexHeader }]),
        ],
      },
    ];
  },
};
export default nextConfig;
