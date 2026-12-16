import { CollectionCards } from '@payloadcms/next/rsc';
import { Dashboard } from './Dashboard.tsx';
import { Icon } from './branding/Brand.jsx';

export const importMap = {
  '@payloadcms/next/rsc#CollectionCards': CollectionCards,
  '/app/ntc-native-admin/Dashboard.tsx#Dashboard': Dashboard,
  '/app/ntc-native-admin/branding/Brand.jsx#Icon': Icon,
};
