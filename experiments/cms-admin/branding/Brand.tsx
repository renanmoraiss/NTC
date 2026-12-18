import type { JSX } from 'react';
import './brand.css';

export function Logo(): JSX.Element {
  return (
    <div className="ntc-admin-brand" data-ntc-brand="logo">
      <span className="ntc-admin-brand__plate">
        <img src="/ntc-brand/ntc-logo.png" alt="NTC" width={126} height={60} />
      </span>
    </div>
  );
}

export function LoginIntro(): JSX.Element {
  return (
    <div className="ntc-admin-brand" data-ntc-brand="login">
      <span className="ntc-admin-brand__name">NTC / UNIFEI</span>
      <span className="ntc-admin-brand__subtitle">Gestão de conteúdo institucional</span>
    </div>
  );
}

export function Icon(): JSX.Element {
  return (
    <svg
      className="ntc-admin-brand__icon"
      data-ntc-brand="navigation"
      role="img"
      aria-label="NTC"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      focusable="false"
    >
      <rect width="24" height="24" rx="5" fill="#12354a" />
      <text
        x="12"
        y="12"
        dominantBaseline="central"
        textAnchor="middle"
        textLength="20"
        lengthAdjust="spacingAndGlyphs"
        fontSize="9"
        fontWeight="700"
        fill="#fff"
      >
        NTC
      </text>
    </svg>
  );
}

export function DashboardIntro(): JSX.Element {
  return (
    <section className="ntc-admin-intro" aria-labelledby="ntc-admin-intro-heading">
      <p className="ntc-admin-intro__eyebrow">NTC / UNIFEI</p>
      <h2 id="ntc-admin-intro-heading">Gestão de conteúdo</h2>
      <p className="ntc-admin-intro__description">
        Painel administrativo do Núcleo de Tecnologia em Compósitos.
      </p>
    </section>
  );
}
