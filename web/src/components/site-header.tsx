'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { navigationGroups, navigationLinks, type NavigationDestination } from '@/lib/navigation';
import { institution } from '@/lib/institutional-content';
import ContactIcon from './contact-icon';
import SocialLinks from './social-links';
import styles from './site-header.module.css';

function Chevron() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none">
      <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function NavigationLink({
  destination,
  onNavigate,
  pathname,
}: {
  destination: NavigationDestination;
  onNavigate: () => void;
  pathname: string;
}) {
  return (
    <Link
      href={destination.href}
      onClick={onNavigate}
      aria-current={
        pathname.replace(/\/$/, '') === destination.href.replace(/\/$/, '') ? 'page' : undefined
      }
    >
      {destination.label}
    </Link>
  );
}

export default function SiteHeader() {
  const pathname = usePathname();
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  function closeNavigation() {
    setOpenGroup(null);
    setMobileOpen(false);
  }

  useEffect(() => {
    // Sinaliza que os controles do menu já possuem handlers ativos após a hidratação.
    const navigationElement = navigationRef.current;
    navigationElement?.setAttribute('data-hydrated', 'true');

    function handlePointerDown(event: PointerEvent) {
      if (event.target instanceof Node && !headerRef.current?.contains(event.target)) {
        setOpenGroup(null);
        setMobileOpen(false);
      }
    }

    const breakpoint = window.matchMedia('(min-width: 1180px)');
    function resetAtBreakpoint() {
      setOpenGroup(null);
      setMobileOpen(false);
    }

    document.addEventListener('pointerdown', handlePointerDown);
    breakpoint.addEventListener('change', resetAtBreakpoint);
    return () => {
      navigationElement?.removeAttribute('data-hydrated');
      document.removeEventListener('pointerdown', handlePointerDown);
      breakpoint.removeEventListener('change', resetAtBreakpoint);
    };
  }, []);

  function handleEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    if (openGroup) {
      event.preventDefault();
      triggerRefs.current[openGroup]?.focus();
      setOpenGroup(null);
    } else if (mobileOpen) {
      event.preventDefault();
      menuButtonRef.current?.focus();
      setMobileOpen(false);
    }
  }

  function handleBlur(event: FocusEvent<HTMLElement>) {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
      closeNavigation();
    }
  }

  return (
    <header ref={headerRef} className={styles.header} onKeyDown={handleEscape} onBlur={handleBlur}>
      <div className={styles.topbar}>
        <div className={styles.topbarInner}>
          <a className={styles.phone} href={institution.phoneHref}>
            <ContactIcon name="phone" size={15} />
            {institution.phone}
          </a>
          <SocialLinks />
        </div>
      </div>
      <div className={styles.main}>
        <Link
          href="/"
          className={styles.brand}
          onClick={closeNavigation}
          aria-label="NTC — página inicial"
        >
          <Image src="/images/ntc-logo.png" alt="NTC" width={126} height={60} priority />
          <span>
            Núcleo de Tecnologia
            <br />
            em Compósitos
          </span>
        </Link>

        <button
          type="button"
          ref={menuButtonRef}
          className={styles.menuToggle}
          aria-label={mobileOpen ? 'Fechar menu' : 'Menu'}
          aria-expanded={mobileOpen}
          aria-controls="primary-navigation"
          onClick={() => {
            setMobileOpen((current) => !current);
            setOpenGroup(null);
          }}
        >
          <span>{mobileOpen ? 'Fechar' : 'Menu'}</span>
          <svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none">
            {mobileOpen ? (
              <path d="m6 6 12 12M6 18 18 6" stroke="currentColor" strokeWidth="1.5" />
            ) : (
              <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="1.5" />
            )}
          </svg>
        </button>

        <nav
          ref={navigationRef}
          id="primary-navigation"
          aria-label="Navegação principal"
          className={styles.navigation}
          data-open={mobileOpen}
        >
          <ul className={styles.navigationList}>
            <li>
              <Link
                href="/"
                aria-current={pathname === '/' ? 'page' : undefined}
                onClick={closeNavigation}
              >
                Home
              </Link>
            </li>
            {navigationGroups.map((group) => (
              <li className={styles.group} key={group.id}>
                <button
                  type="button"
                  className={styles.groupTrigger}
                  ref={(element) => {
                    triggerRefs.current[group.id] = element;
                  }}
                  aria-expanded={openGroup === group.id}
                  aria-controls={`navigation-${group.id}`}
                  onClick={() =>
                    setOpenGroup((current) => (current === group.id ? null : group.id))
                  }
                >
                  {group.label}
                  <Chevron />
                </button>
                <div
                  id={`navigation-${group.id}`}
                  className={styles.dropdown}
                  hidden={openGroup !== group.id}
                >
                  {group.sections.map((section, index) => (
                    <div className={styles.section} key={section.label ?? `${group.id}-${index}`}>
                      {section.label && <p className={styles.sectionLabel}>{section.label}</p>}
                      <ul>
                        {section.items.map((destination) => (
                          <li key={destination.href}>
                            <NavigationLink
                              destination={destination}
                              onNavigate={closeNavigation}
                              pathname={pathname}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </li>
            ))}
            {navigationLinks.map((destination) => (
              <li key={destination.href}>
                <NavigationLink
                  destination={destination}
                  onNavigate={closeNavigation}
                  pathname={pathname}
                />
              </li>
            ))}
            <li>
              <Link
                href="/busca/"
                className={styles.searchLink}
                aria-label="Pesquisar no site"
                title="Pesquisar no site"
                aria-current={pathname === '/busca/' || pathname === '/busca' ? 'page' : undefined}
                onClick={closeNavigation}
              >
                <svg
                  aria-hidden="true"
                  width="21"
                  height="21"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 4.5 4.5" />
                </svg>
              </Link>
            </li>
            <li>
              <Link
                href="/contato/"
                className={styles.contact}
                aria-current={
                  pathname === '/contato/' || pathname === '/contato' ? 'page' : undefined
                }
                onClick={closeNavigation}
              >
                Contato<span aria-hidden="true">→</span>
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
