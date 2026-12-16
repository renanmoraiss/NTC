import { CollectionCards } from '@payloadcms/next/rsc';
import { Dashboard } from './Dashboard.tsx';
import { Icon } from './branding/Brand.tsx';

export const importMap = {
  '@payloadcms/next/rsc#CollectionCards': CollectionCards,
  '/app/ntc-native-admin/Dashboard.tsx#Dashboard': Dashboard,
  '/app/ntc-native-admin/branding/Brand.tsx#Icon': Icon,
};
