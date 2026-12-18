import { CollectionCards } from '@payloadcms/next/rsc';
import type { ImportMap } from 'payload';
import { Dashboard } from './Dashboard.tsx';
import { Icon } from '../../branding/Brand.tsx';

export const importMap = {
  '@payloadcms/next/rsc#CollectionCards': CollectionCards,
  '/app/ntc-native-admin/Dashboard.tsx#Dashboard': Dashboard,
  '/branding/Brand.tsx#Icon': Icon,
} satisfies ImportMap;
