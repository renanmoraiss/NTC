// Adaptado do template blank oficial do Payload v3.94.2.
import config from '@payload-config';
import '@payloadcms/next/css';
import { handleServerFunctions, RootLayout } from '@payloadcms/next/layouts';
import type { ServerFunctionClient } from 'payload';
import type { ReactNode } from 'react';
import { importMap } from './admin/importMap.js';

export const dynamic = 'force-dynamic';

async function serverFunction(args: Parameters<ServerFunctionClient>[0]) {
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
