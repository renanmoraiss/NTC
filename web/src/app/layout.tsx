import ReadingMotion from '@/components/reading-motion';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { isPublicRequest } from '@/lib/publication-policy';
import SiteHeader from '@/components/site-header';
import SiteFooter from '@/components/site-footer';
import WhatsAppLink from '@/components/whatsapp-link';
import { institution } from '@/lib/institutional-content';
import '@/styles/globals.css';

// Nonce CSP novo por resposta: não pré-renderizar HTML com nonce reutilizado.
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const publicRequest = isPublicRequest((await headers()).get('host'));
  return {
    title: {
      default: 'NTC / UNIFEI — Núcleo de Tecnologia em Compósitos',
      template: '%s | NTC / UNIFEI',
    },
    description: institution.purpose,
    icons: { icon: '/images/ntc-logo.png' },
    robots: publicRequest
      ? { index: true, follow: true }
      : { index: false, follow: false, nocache: true },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        <a href="#conteudo" className="skip-link">
          Pular para o conteúdo
        </a>
        <ReadingMotion />
        <SiteHeader />
        <main id="conteudo" tabIndex={-1}>
          {children}
        </main>
        <SiteFooter />
        <WhatsAppLink />
      </body>
    </html>
  );
}
