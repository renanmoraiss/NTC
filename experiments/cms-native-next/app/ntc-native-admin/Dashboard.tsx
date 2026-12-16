import { AdminNavigation } from '../ntc-admin-preview/AdminNavigation.tsx';
import { ContentRecords } from './ContentRecords.tsx';
import { DraftEditor } from './DraftEditor.tsx';
import { PrivateMediaUpload } from './PrivateMediaUpload.tsx';
import { MediaRights } from './MediaRights.tsx';
import { DashboardIntro } from './branding/Brand.jsx';
import '../ntc-admin-preview/navigation.css';

export function Dashboard() {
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
