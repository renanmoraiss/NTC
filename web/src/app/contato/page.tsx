import type { Metadata } from 'next';
import Link from 'next/link';
import { institution, homeContent } from '@/lib/institutional-content';
import styles from './page.module.css';
import ContactRequestForm from '@/components/contact-request-form';
import TechnicalVisual from '@/components/technical-visual';

export const metadata: Metadata = { title: 'Contato' };

export default function ContactPage() {
  return (
    <>
      <div className="page-heading">
        <div className="container">
          <Link href="/" className="text-link">
            ← Home
          </Link>
          <h1>Contato</h1>
          <p>Informações de contato</p>
        </div>
      </div>
      <div className="container">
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
      <div className="container">
        <ContactRequestForm subject="Contato pelo site do NTC" />
      </div>
      <section className={`container ${styles.services}`} aria-labelledby="solicitacoes">
        <h2 id="solicitacoes">Solicitações de orçamento</h2>
        <p>
          Antes de formalizar a contratação, consulte o fluxo de atendimento e as condições do
          serviço.
        </p>
        <ul>
          {homeContent.laboratories.map((lab) => (
            <li key={lab.path}>
              <Link className="text-link" href={`/${lab.path}`}>
                {lab.title}
                <span aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
          <li>
            <Link className="text-link" href="/como-solicitar-servicos/">
              Como Solicitar Serviços →
            </Link>
          </li>
          <li>
            <Link className="text-link" href="/caracterizacao-de-materiais/">
              Caracterização de Materiais →
            </Link>
          </li>
          <li>
            <Link className="text-link" href="/projeto-de-p-e-d/">
              P&D →
            </Link>
          </li>
        </ul>
      </section>
    </>
  );
}
