import { AdminNavigation } from '../ntc-admin-preview/AdminNavigation.jsx';
import { DashboardIntro } from './branding/Brand.jsx';
import '../ntc-admin-preview/navigation.css';

export function Dashboard() {
  return (
    <div className="ntc-navigation-page" data-ntc-native-dashboard="true">
      <DashboardIntro />
      <AdminNavigation />
    </div>
  );
}
