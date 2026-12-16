import config from '@payload-config';
import { NotFoundPage, generatePageMetadata } from '@payloadcms/next/views';
import { importMap } from '../importMap.js';

type MetadataProps = Pick<Parameters<typeof generatePageMetadata>[0], 'params' | 'searchParams'>;
type PageProps = Pick<Parameters<typeof NotFoundPage>[0], 'params' | 'searchParams'>;

export const generateMetadata = ({ params, searchParams }: MetadataProps) =>
  generatePageMetadata({ config, params, searchParams });

export default function NotFound({ params, searchParams }: PageProps) {
  return NotFoundPage({ config, params, searchParams, importMap });
}
