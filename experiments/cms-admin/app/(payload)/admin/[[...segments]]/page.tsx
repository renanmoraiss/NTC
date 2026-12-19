import config from '@payload-config';
import { RootPage, generatePageMetadata } from '@payloadcms/next/views';
import { importMap } from '../importMap.js';
import { type AdminViewProps, toPayloadViewProps } from './view-props.ts';

export const generateMetadata = (props: AdminViewProps) =>
  generatePageMetadata({ config, ...toPayloadViewProps(props) });

export default function Page(props: AdminViewProps) {
  return RootPage({ config, ...toPayloadViewProps(props), importMap });
}
