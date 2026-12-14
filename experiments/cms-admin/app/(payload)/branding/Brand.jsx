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
    <span className="ntc-admin-brand__icon" aria-label="NTC" data-ntc-brand="navigation">
      NTC
    </span>
  );
}

export function DashboardIntro() {
  return (
    <section className="ntc-admin-intro" aria-labelledby="ntc-admin-intro-heading">
      <p className="ntc-admin-intro__eyebrow">NTC / UNIFEI</p>
      <h2 id="ntc-admin-intro-heading">Gestão de conteúdo institucional</h2>
      <p>Ambiente experimental local. Publicação e conteúdo institucional ainda não integrados.</p>
    </section>
  );
}
