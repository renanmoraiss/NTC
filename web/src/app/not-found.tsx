import Link from 'next/link';
export default function NotFound() {
  return (
    <div className="container content-section">
      <span className="eyebrow">Página não encontrada</span>
      <h1>Esta página não foi encontrada.</h1>
      <p>Explore nossos laboratórios e publicações ou entre em contato com o NTC.</p>
      <Link className="text-link" href="/">
        Voltar à Home →
      </Link>
    </div>
  );
}
