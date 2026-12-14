import Image from 'next/image';
import './brand.css';

export function Logo() {
  return (
    <div className="ntc-admin-brand" data-ntc-brand="login">
      <span className="ntc-admin-brand__plate">
        <Image src="/ntc-brand/ntc-logo.png" alt="NTC" width={126} height={60} unoptimized />
      </span>
      <span className="ntc-admin-brand__name">NTC / UNIFEI</span>
      <span className="ntc-admin-brand__subtitle">Gestão de conteúdo institucional</span>
    </div>
  );
}

export function Icon() {
  return (
    <span className="ntc-admin-brand__icon" role="img" aria-label="NTC" data-ntc-brand="navigation">
      N
    </span>
  );
}

export function DashboardIntro() {
  return (
    <section className="ntc-admin-intro" aria-labelledby="ntc-admin-intro-heading">
      <div className="ntc-admin-intro__heading">
        <p className="ntc-admin-intro__eyebrow">NTC / UNIFEI</p>
        <h2 id="ntc-admin-intro-heading">Gestão de conteúdo</h2>
        <p className="ntc-admin-intro__description">
          Área administrativa do Núcleo de Tecnologia em Compósitos.
        </p>
      </div>
      <div className="ntc-admin-intro__status">
        <span className="ntc-admin-intro__status-label">Ambiente experimental</span>
        <p>Conteúdo institucional e publicação ainda não integrados.</p>
      </div>
    </section>
  );
}
