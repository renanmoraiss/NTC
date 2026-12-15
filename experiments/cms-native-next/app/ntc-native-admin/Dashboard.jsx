import { AdminNavigation } from '../ntc-admin-preview/AdminNavigation.jsx';
import { ContentRecords } from './ContentRecords.jsx';
import { DraftEditor } from './DraftEditor.jsx';
import { PrivateMediaUpload } from './PrivateMediaUpload.jsx';
import { MediaRights } from './MediaRights.jsx';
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
