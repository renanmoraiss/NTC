'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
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
    // Navegação institucional por documento: não depende do transporte RSC.
    <a
      href={destination.href}
      onClick={onNavigate}
      aria-current={
        pathname.replace(/\/$/, '') === destination.href.replace(/\/$/, '') ? 'page' : undefined
      }
    >
      {destination.label}
    </a>
  );
}

export default function SiteHeader() {
  const pathname = usePathname();
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const navigationRef = useRef<HTMLElement>(null);
  const mobileDetailsRef = useRef<HTMLDetailsElement>(null);
  const mobileSummaryRef = useRef<HTMLElement>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const closeNavigation = useCallback(() => {
    setOpenGroup(null);
    const mobileMenu = mobileDetailsRef.current;
    if (mobileMenu) {
      mobileMenu.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((group) => {
        group.open = false;
      });
      mobileMenu.open = false;
    }
  }, []);

  useEffect(() => {
    // Sinaliza que os controles do menu já possuem handlers ativos após a hidratação.
    const navigationElement = navigationRef.current;
    navigationElement?.setAttribute('data-hydrated', 'true');

    function handleOutsideClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Node)) return;

      // Considera apenas o botão e o painel do grupo aberto, não o cabeçalho inteiro.
      const expandedTrigger = navigationRef.current?.querySelector<HTMLButtonElement>(
        'button[aria-expanded="true"]',
      );
      if (expandedTrigger && !expandedTrigger.closest('li')?.contains(target)) {
        setOpenGroup(null);
      }

      const mobileMenu = mobileDetailsRef.current;
      if (!mobileMenu?.open) return;
      if (!mobileMenu.contains(target)) {
        closeNavigation();
        return;
      }

      const expandedGroup = mobileMenu.querySelector<HTMLDetailsElement>('details[open]');
      if (expandedGroup && !expandedGroup.contains(target)) {
        expandedGroup.open = false;
      }
    }

    const breakpoint = window.matchMedia('(min-width: 1180px)');
    function resetAtBreakpoint() {
      closeNavigation();
    }

    document.addEventListener('click', handleOutsideClick, true);
    breakpoint.addEventListener('change', resetAtBreakpoint);
    return () => {
      navigationElement?.removeAttribute('data-hydrated');
      document.removeEventListener('click', handleOutsideClick, true);
      breakpoint.removeEventListener('change', resetAtBreakpoint);
    };
  }, [closeNavigation]);

  function handleEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    if (openGroup) {
      event.preventDefault();
      triggerRefs.current[openGroup]?.focus();
      setOpenGroup(null);
    } else if (mobileDetailsRef.current?.open) {
      event.preventDefault();
      const expandedGroup =
        mobileDetailsRef.current.querySelector<HTMLDetailsElement>('details[open]');
      if (expandedGroup) {
        expandedGroup.open = false;
        expandedGroup.querySelector('summary')?.focus();
      } else {
        mobileDetailsRef.current.open = false;
        mobileSummaryRef.current?.focus();
      }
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
          prefetch={false}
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

        <nav
          ref={navigationRef}
          id="primary-navigation"
          aria-label="Navegação principal"
          className={styles.navigation}
        >
          <ul className={styles.navigationList}>
            <li>
              <Link
                prefetch={false}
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
                prefetch={false}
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
                prefetch={false}
                href="/contato/"
                className={styles.contact}
                aria-current={
                  pathname === '/contato/' || pathname === '/contato' ? 'page' : undefined
                }
                onClick={closeNavigation}
              >
                Contato
              </Link>
            </li>
          </ul>
        </nav>
        <details
          id="mobile-navigation-details"
          ref={mobileDetailsRef}
          className={styles.mobileDetails}
        >
          <summary ref={mobileSummaryRef} className={styles.mobileSummary} aria-label="Menu">
            <span>Menu</span>
            <svg
              className={styles.mobileIconClosed}
              aria-hidden="true"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
            >
              <path d="M3 6h18M3 12h18M3 18h18" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            <svg
              className={styles.mobileIconOpen}
              aria-hidden="true"
              width="21"
              height="21"
              viewBox="0 0 24 24"
              fill="none"
            >
              <path d="m6 6 12 12M6 18 18 6" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          </summary>
          <nav className={styles.mobileNavigation} aria-label="Navegação principal">
            <ul className={styles.mobileList}>
              <li>
                <Link
                  prefetch={false}
                  href="/"
                  onClick={closeNavigation}
                  aria-current={pathname === '/' ? 'page' : undefined}
                >
                  Home
                </Link>
              </li>
              {navigationGroups.map((group) => (
                <li key={group.id}>
                  <details
                    className={styles.mobileGroup}
                    data-group={group.id}
                    name="ntc-mobile-nav-group"
                  >
                    <summary>
                      {group.label}
                      <Chevron />
                    </summary>
                    <div className={styles.mobileSubmenu}>
                      {group.sections.map((section, index) => (
                        <div
                          className={styles.section}
                          key={section.label ?? `${group.id}-${index}`}
                        >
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
                  </details>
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
                  prefetch={false}
                  href="/busca/"
                  className={styles.mobileSearch}
                  aria-current={
                    pathname === '/busca/' || pathname === '/busca' ? 'page' : undefined
                  }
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
                  <span>Pesquisar no site</span>
                </Link>
              </li>
              <li>
                <Link
                  prefetch={false}
                  href="/contato/"
                  className={styles.mobileContact}
                  aria-current={
                    pathname === '/contato/' || pathname === '/contato' ? 'page' : undefined
                  }
                  onClick={closeNavigation}
                >
                  Contato
                </Link>
              </li>
            </ul>
          </nav>
        </details>
      </div>
    </header>
  );
}
