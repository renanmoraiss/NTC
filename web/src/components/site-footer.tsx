import Image from 'next/image';
import Link from 'next/link';
import { institution } from '@/lib/institutional-content';
import ContactIcon from './contact-icon';
import SocialLinks from './social-links';
import styles from './site-footer.module.css';

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.grid}`}>
        <div>
          <Image src="/images/ntc-logo-white.png" alt="NTC" width={126} height={60} unoptimized />
          <p className={styles.name}>{institution.name}</p>
          <p>{institution.university}</p>
          <p className={styles.purpose}>{institution.purpose}</p>
          <div className={styles.socials}>
            <SocialLinks placement="footer" />
          </div>
        </div>
        <div>
          <h2>Informações de contato</h2>
          <address>
            {institution.address.map((line) => (
              <span key={line}>
                {line}
                <br />
              </span>
            ))}
          </address>
          <a className={styles.contactLink} href={institution.phoneHref}>
            <ContactIcon name="phone" size={18} />
            {institution.phone}
          </a>
          <a className={styles.contactLink} href={`mailto:${institution.email}`}>
            <ContactIcon name="mail" size={18} />
            {institution.email}
          </a>
        </div>
        <nav aria-label="Navegação do rodapé">
          <h2>Explore o NTC</h2>
          <Link prefetch={false} href="/quem-somos/">
            Quem Somos
          </Link>
          <Link prefetch={false} href="/equipamentos/">
            Equipamentos
          </Link>
          <Link prefetch={false} href="/publicacoes/">
            Publicações
          </Link>
          <Link prefetch={false} href="/parceiros/">
            Parceiros
          </Link>
          <Link prefetch={false} href="/gestao-da-qualidade/">
            Gestão da Qualidade
          </Link>
          <Link prefetch={false} href="/como-solicitar-servicos/">
            Solicitar Serviços
          </Link>
        </nav>
      </div>
      <div className={`container ${styles.bottom}`}>
        <p>Núcleo de Tecnologia em Compósitos — Itajubá, Minas Gerais</p>
      </div>
    </footer>
  );
}
