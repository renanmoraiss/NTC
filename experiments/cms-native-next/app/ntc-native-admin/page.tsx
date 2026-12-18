import { RootPage } from '@payloadcms/next/views';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import config from '../../native-admin-config.mts';
import { resolveNativeAdminUser } from '../../native-admin-session.mts';
import { importMap } from './importMap.js';

export const metadata = { title: 'Painel de Controle | NTC / UNIFEI' } satisfies Metadata;

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!(await resolveNativeAdminUser(await headers()))) redirect('/ntc-admin-preview');
  if (Object.keys((await searchParams) ?? {}).length !== 0) redirect('/ntc-admin-preview');
  return RootPage({
    config,
    importMap,
    params: Promise.resolve({ segments: [] }),
    searchParams: Promise.resolve({}),
  });
}
