import type { JSX } from 'react';
import { AdminNavigation } from '../../components/AdminNavigation.tsx';
import { ContentRecords } from '../../components/ContentRecords.tsx';
import { DraftEditor } from './DraftEditor.jsx';
import { PrivateMediaUpload } from '../../components/PrivateMediaUpload.tsx';
import { MediaRights } from '../../components/MediaRights.tsx';
import { DashboardIntro } from '../../branding/Brand.tsx';
import '../ntc-admin-preview/navigation.css';

export function Dashboard(): JSX.Element {
  return (
    <div className="ntc-navigation-page" data-ntc-native-dashboard="true">
      <DashboardIntro />
      <AdminNavigation readEnabled />
      <ContentRecords />
      <DraftEditor />
      <PrivateMediaUpload />
      <MediaRights />
    </div>
  );
}
