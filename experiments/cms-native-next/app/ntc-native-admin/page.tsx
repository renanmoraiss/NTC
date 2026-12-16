import { RootPage } from '@payloadcms/next/views';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import config from '../../native-admin-config.mjs';
import { resolveNativeAdminUser } from '../../native-admin-session.mjs';
import { importMap } from './importMap.ts';

export const metadata = { title: 'Painel de Controle | NTC / UNIFEI' };

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (!(await resolveNativeAdminUser(await headers()))) redirect('/ntc-admin-preview');
  if (Object.keys((await searchParams) ?? {}).length !== 0) redirect('/ntc-admin-preview');
  return RootPage({
    config,
    importMap,
    params: Promise.resolve({ segments: [] }),
    searchParams: Promise.resolve({}),
  });
}
