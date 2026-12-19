import type { RootPage } from '@payloadcms/next/views';

type SearchValue = string | string[];

export type AdminViewProps = {
  params: Promise<{ segments?: string[] }>;
  searchParams: Promise<Record<string, SearchValue | undefined>>;
};

export function toPayloadViewProps({
  params,
  searchParams,
}: Partial<AdminViewProps>): Pick<Parameters<typeof RootPage>[0], 'params' | 'searchParams'> {
  return {
    params: Promise.resolve(params).then((route) => ({ segments: route?.segments ?? [] })),
    searchParams: Promise.resolve(searchParams).then((query) =>
      Object.fromEntries(
        Object.entries(query ?? {}).filter(
          (entry): entry is [string, SearchValue] => entry[1] !== undefined,
        ),
      ),
    ),
  };
}
