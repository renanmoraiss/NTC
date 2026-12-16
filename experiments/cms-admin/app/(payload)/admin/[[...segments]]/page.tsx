import config from '@payload-config';
import { RootPage, generatePageMetadata } from '@payloadcms/next/views';
import { importMap } from '../importMap.js';

type MetadataProps = Pick<Parameters<typeof generatePageMetadata>[0], 'params' | 'searchParams'>;
type PageProps = Pick<Parameters<typeof RootPage>[0], 'params' | 'searchParams'>;

export const generateMetadata = ({ params, searchParams }: MetadataProps) =>
  generatePageMetadata({ config, params, searchParams });

export default function Page({ params, searchParams }: PageProps) {
  return RootPage({ config, params, searchParams, importMap });
}
