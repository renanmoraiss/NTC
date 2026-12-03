import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import Link from 'next/link';
import { institution } from '@/lib/institutional-content';
import styles from './page.module.css';
import ContactRequestForm from '@/components/contact-request-form';
import TechnicalVisual from '@/components/technical-visual';

export const metadata: Metadata = {
  title: 'Contato',
  ...canonicalMetadata('/contato/'),
};

export default function ContactPage() {
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <h1>Contato</h1>
          <a className="text-link" href="#atendimento">
            Fale com o NTC ↓
          </a>
        </div>
      </div>
      <div className="container page-visual-shell">
        <TechnicalVisual slug="quem-somos" />
      </div>
      <section
        className={`container content-section ${styles.grid}`}
        aria-label="Canais de contato"
      >
        <div>
          <h2>NTC / UNIFEI</h2>
          <address className={styles.address}>
            {institution.address.map((line) => (
              <span key={line}>
                {line}
                <br />
              </span>
            ))}
          </address>
          <p>
            <a className="text-link" href={institution.phoneHref}>
              {institution.phone}
            </a>
            <br />
            <a className="text-link" href={`mailto:${institution.email}`}>
              {institution.email}
            </a>
          </p>
        </div>
        <div className={styles.formNotice}>
          <h2>Solicitações e atendimento</h2>
          <p>
            Envie sua consulta para a equipe do NTC, incluindo o tipo de análise, material,
            componentes e prazos esperados.
          </p>
          <p>
            Para entender as etapas de orçamento, ensaio e entrega de resultados, consulte o
            processo de solicitação de serviços.
          </p>
          <Link className="text-link" href="/como-solicitar-servicos/">
            Como solicitar serviços →
          </Link>
        </div>
      </section>
      <div className="container" id="atendimento">
        <ContactRequestForm sourceSlug="contato" />
      </div>
    </>
  );
}
