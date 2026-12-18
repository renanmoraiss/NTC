'use client';

import { useEffect, useRef, useState } from 'react';

const labels = {
  entries: 'Páginas e notícias',
  categories: 'Categorias',
  laboratories: 'Laboratórios',
  equipment: 'Equipamentos',
  publications: 'Publicações',
  projects: 'Projetos',
  services: 'Serviços e técnicas',
  people: 'Equipe e pesquisadores',
  partners: 'Parceiros',
  media: 'Mídias',
  users: 'Usuários',
};

type CollectionSlug = keyof typeof labels;
type CollectionItem = { slug: CollectionSlug; group: string; columns: string[] };
type Navigation = { operationsEnabled: false; collections: CollectionItem[] };
type NavigationStatus = 'initializing' | 'idle' | 'loading' | 'denied' | 'ready';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validCollection(item: unknown): item is CollectionItem {
  return (
    isRecord(item) &&
    typeof item.slug === 'string' &&
    Object.hasOwn(labels, item.slug) &&
    typeof item.group === 'string' &&
    item.group.length > 0 &&
    item.group.length <= 80 &&
    Array.isArray(item.columns) &&
    item.columns.length > 0 &&
    item.columns.length <= 16 &&
    item.columns.every((column: unknown) => typeof column === 'string' && column.length <= 80)
  );
}

function validNavigation(data: unknown): data is Navigation {
  if (!isRecord(data) || data.operationsEnabled !== false || !Array.isArray(data.collections)) {
    return false;
  }
  const items: unknown[] = data.collections;
  return (
    items.length >= 1 &&
    items.length <= Object.keys(labels).length &&
    items.every(validCollection) &&
    new Set(items.map(({ slug }) => slug)).size === items.length
  );
}

// Somente metadados autorizados. O componente não recebe ou armazena credenciais.
export function AdminNavigation({ readEnabled = false }: { readEnabled?: boolean }) {
  const [items, setItems] = useState<CollectionItem[]>([]);
  const [status, setStatus] = useState<NavigationStatus>('initializing');
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    setStatus('idle');
    const clear = () => {
      pending.current?.abort();
      pending.current = null;
      setItems([]);
      setStatus('idle');
    };
    const visibility = () => {
      if (document.visibilityState === 'hidden') clear();
    };
    window.addEventListener('pagehide', clear);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('visibilitychange', visibility);
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  async function refresh() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setItems([]);
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/navigation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('navigation_denied');
      const data: unknown = await response.json();
      if (!validNavigation(data)) throw new Error('navigation_invalid');
      if (pending.current !== controller) return;
      setItems(data.collections);
      setStatus('ready');
    } catch {
      if (pending.current !== controller) return;
      setItems([]);
      setStatus('denied');
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const groups = [...new Set(items.map(({ group }) => group))];

  return (
    <section aria-labelledby="ntc-navigation-heading">
      <div className="ntc-navigation-toolbar">
        <h2 id="ntc-navigation-heading">Coleções</h2>
        <button
          type="button"
          onClick={refresh}
          disabled={status === 'initializing' || status === 'loading'}
        >
          Atualizar coleções
        </button>
      </div>
      <p role="status">
        {status === 'initializing' && 'Preparando interface…'}
        {status === 'idle' && 'Atualize para consultar sua autorização.'}
        {status === 'loading' && 'Consultando autorização…'}
        {status === 'denied' && 'Acesso indisponível. Confirme sua sessão com MFA.'}
        {status === 'ready' &&
          (readEnabled
            ? 'Coleções disponíveis. Consulte os registros abaixo.'
            : 'Coleções disponíveis. Operações ainda não habilitadas.')}
      </p>
      {groups.map((group) => (
        <section key={group} className="ntc-navigation-group" aria-label={group}>
          <h3>{group}</h3>
          <ul>
            {items
              .filter((item) => item.group === group)
              .map((item) => (
                <li key={item.slug} data-collection={item.slug}>
                  {labels[item.slug]}
                </li>
              ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
