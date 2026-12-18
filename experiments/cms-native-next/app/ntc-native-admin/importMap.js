import { CollectionCards } from '@payloadcms/next/rsc';
import { Dashboard } from './Dashboard.jsx';
import { Icon } from '../../branding/Brand.tsx';

export const importMap = {
  '@payloadcms/next/rsc#CollectionCards': CollectionCards,
  '/app/ntc-native-admin/Dashboard.jsx#Dashboard': Dashboard,
  '/branding/Brand.tsx#Icon': Icon,
};
