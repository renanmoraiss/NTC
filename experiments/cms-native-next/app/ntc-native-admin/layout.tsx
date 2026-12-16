import type { ReactNode } from 'react';
import '@payloadcms/next/css';
import { RootLayout } from '@payloadcms/next/layouts';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import config from '../../native-admin-config.mjs';
import { resolveNativeAdminUser } from '../../native-admin-session.mjs';
import { importMap } from './importMap.ts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function serverFunction() {
  'use server';
  // Abertura exclusiva de apresentação: não encaminhar ações genéricas do Payload.
  throw new Error('Operação administrativa indisponível.');
}

export default async function Layout({ children }: { children: ReactNode }) {
  if (!(await resolveNativeAdminUser(await headers()))) redirect('/ntc-admin-preview');
  return (
    <RootLayout config={config} importMap={importMap} serverFunction={serverFunction}>
      {children}
    </RootLayout>
  );
}
