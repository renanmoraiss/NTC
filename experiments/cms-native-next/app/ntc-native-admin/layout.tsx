import '@payloadcms/next/css';
import { RootLayout } from '@payloadcms/next/layouts';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import config from '../../native-admin-config.mts';
import { resolveNativeAdminUser } from '../../native-admin-session.mts';
import { importMap } from './importMap.js';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function serverFunction(): Promise<never> {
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
