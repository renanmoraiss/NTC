import { resolve } from 'node:path';
import type { NextConfig } from 'next';
import { withPayload } from '@payloadcms/next/withPayload';
import { readNativeNextEnvironment } from './native-next-environment.mts';

readNativeNextEnvironment();

export default withPayload(
  {
    poweredByHeader: false,
    turbopack: { root: resolve(import.meta.dirname, '..') },
    images: { remotePatterns: [] },
    skipTrailingSlashRedirect: true,
    async headers() {
      return [
        {
          source: '/:path*',
          headers: [
            { key: 'Cache-Control', value: 'private, no-store' },
            { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
          ],
        },
      ];
    },
  } satisfies NextConfig,
  { devBundleServerPackages: false },
);
