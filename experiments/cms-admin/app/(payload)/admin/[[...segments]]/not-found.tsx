import config from '@payload-config';
import { NotFoundPage, generatePageMetadata } from '@payloadcms/next/views';
import { importMap } from '../importMap.js';
import { type AdminViewProps, toPayloadViewProps } from './view-props.ts';

export const generateMetadata = (props: AdminViewProps) =>
  generatePageMetadata({ config, ...toPayloadViewProps(props) });

export default function NotFound(props: Partial<AdminViewProps> = {}) {
  return NotFoundPage({ config, ...toPayloadViewProps(props), importMap });
}
