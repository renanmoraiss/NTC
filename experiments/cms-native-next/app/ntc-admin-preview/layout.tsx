import type { ReactNode } from 'react';
import './navigation.css';

export const metadata = { title: 'Gestão de conteúdo | NTC / UNIFEI' };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" className="ntc-navigation-preview">
      <body>{children}</body>
    </html>
  );
}
