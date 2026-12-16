// Adaptado do template blank oficial do Payload v3.94.2.
import type { ReactNode } from 'react';
import config from '@payload-config';
import '@payloadcms/next/css';
import { handleServerFunctions, RootLayout } from '@payloadcms/next/layouts';
import { importMap } from './admin/importMap.js';

export const dynamic = 'force-dynamic';

type ServerFunctionArgs = Omit<Parameters<typeof handleServerFunctions>[0], 'config' | 'importMap'>;

async function serverFunction(args: ServerFunctionArgs) {
  'use server';
  return handleServerFunctions({ ...args, config, importMap });
}

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <RootLayout config={config} importMap={importMap} serverFunction={serverFunction}>
      {children}
    </RootLayout>
  );
}
