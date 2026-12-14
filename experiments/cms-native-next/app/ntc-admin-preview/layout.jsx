import './navigation.css';

export const metadata = { title: 'Gestão de conteúdo | NTC / UNIFEI' };

export default function Layout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
