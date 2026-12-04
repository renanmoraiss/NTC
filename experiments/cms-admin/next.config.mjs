import { withPayload } from '@payloadcms/next/withPayload';
import { readAdminEnvironment } from './environment.mjs';

readAdminEnvironment();

export default withPayload(
  {
    poweredByHeader: false,
    turbopack: { root: import.meta.dirname },
    images: { remotePatterns: [] },
    async headers() {
      return [
        {
          source: '/:path*',
          headers: [
            { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
            { key: 'X-Content-Type-Options', value: 'nosniff' },
            { key: 'X-Frame-Options', value: 'DENY' },
            { key: 'Referrer-Policy', value: 'no-referrer' },
          ],
        },
      ];
    },
  },
  { devBundleServerPackages: false },
);
