import { readNativeNextEnvironment } from '../../native-next-environment.mts';
import { AdminNavigation } from '../../components/AdminNavigation.tsx';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export default function Page() {
  readNativeNextEnvironment();
  return (
    <main className="ntc-navigation-page">
      <header>
        <p className="ntc-navigation-brand">NTC / UNIFEI</p>
        <h1>Gestão de conteúdo</h1>
        <p>Consulte as coleções disponíveis para sua sessão.</p>
      </header>
      <AdminNavigation />
    </main>
  );
}
