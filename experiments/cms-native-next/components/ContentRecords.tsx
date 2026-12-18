'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { readNativeContent } from '../native-content-read.mts';

type ContentPage = Exclude<Awaited<ReturnType<typeof readNativeContent>>, false>;
type ContentCollection = ContentPage['collection'];
type ContentRecord = ContentPage['docs'][number];
type LoadStatus = 'initializing' | 'idle' | 'loading' | 'ready' | 'denied';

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
} satisfies Record<ContentCollection, string>;
const states = { draft: 'Rascunho', published: 'Publicado' };
const pageSize = 20;

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isContentCollection(value: string): value is ContentCollection {
  return Object.hasOwn(labels, value);
}

function validRecord(value: unknown): value is ContentRecord {
  return (
    isObject(value) &&
    typeof value.id === 'number' &&
    Number.isSafeInteger(value.id) &&
    (value.title === null || (typeof value.title === 'string' && value.title.length <= 300)) &&
    (value.status === null || value.status === 'draft' || value.status === 'published')
  );
}

function validResult(
  data: unknown,
  collection: ContentCollection,
  after: number,
): data is ContentPage {
  if (!isObject(data) || data.collection !== collection || !Array.isArray(data.docs)) {
    return false;
  }
  const docs: unknown[] = data.docs;
  if (docs.length > pageSize) return false;
  let lastId = after;
  for (const doc of docs) {
    if (!validRecord(doc) || doc.id <= lastId) return false;
    lastId = doc.id;
  }
  return data.next === null || (docs.length === pageSize && data.next === lastId);
}

export function ContentRecords() {
  const [collection, setCollection] = useState<ContentCollection>('entries');
  const [docs, setDocs] = useState<ContentRecord[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [after, setAfter] = useState(0);
  const [status, setStatus] = useState<LoadStatus>('initializing');
  const pending = useRef<AbortController | null>(null);

  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setDocs([]);
    setNext(null);
    setAfter(0);
    setStatus('idle');
  }, []);

  useEffect(() => {
    setStatus('idle');
    const hide = () => {
      if (document.visibilityState === 'hidden') clear();
    };
    window.addEventListener('pagehide', clear);
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.removeEventListener('pagehide', clear);
      document.removeEventListener('visibilitychange', hide);
      pending.current?.abort();
      pending.current = null;
    };
  }, [clear]);

  async function load(cursor = 0) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setDocs([]);
    setNext(null);
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection, after: cursor }),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) throw new Error('content_denied');
      const data: unknown = await response.json();
      if (!validResult(data, collection, cursor)) throw new Error('content_invalid');
      if (pending.current !== controller) return;
      setDocs(data.docs);
      setNext(data.next);
      setAfter(cursor);
      setStatus('ready');
    } catch {
      if (pending.current !== controller) return;
      setDocs([]);
      setNext(null);
      setAfter(0);
      setStatus('denied');
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  return (
    <section className="ntc-records" aria-labelledby="ntc-records-heading">
      <h2 id="ntc-records-heading">Consultar registros</h2>
      <p>Consulta dos registros persistidos, sem edição ou publicação.</p>
      <div className="ntc-records-controls">
        <label htmlFor="ntc-records-collection">Coleção</label>
        <select
          id="ntc-records-collection"
          value={collection}
          disabled={status === 'initializing'}
          onChange={(event) => {
            const selected = event.currentTarget.value;
            if (!isContentCollection(selected)) return;
            clear();
            setCollection(selected);
          }}
        >
          {Object.entries(labels).map(([slug, label]) => (
            <option key={slug} value={slug}>
              {label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => load()}
          disabled={status === 'initializing' || status === 'loading'}
        >
          Consultar
        </button>
      </div>
      <p role="status" data-ntc-content-status>
        {status === 'initializing' && 'Preparando consulta…'}
        {status === 'idle' && 'Selecione uma coleção para consultar.'}
        {status === 'loading' && 'Consultando registros autorizados…'}
        {status === 'denied' && 'Consulta indisponível. Confirme sua sessão com MFA.'}
        {status === 'ready' &&
          (docs.length ? 'Registros disponíveis.' : 'Nenhum registro disponível.')}
      </p>
      {docs.length > 0 && (
        <div className="ntc-records-scroll">
          <table>
            <caption>{labels[collection]}</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Título</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => (
                <tr key={doc.id} data-ntc-record={doc.id}>
                  <td>{doc.id}</td>
                  <td>{doc.title || 'Sem título'}</td>
                  <td>{doc.status === null ? 'Não definida' : states[doc.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {status === 'ready' && (after > 0 || next !== null) && (
        <div className="ntc-records-controls">
          {after > 0 && (
            <button type="button" onClick={() => load()}>
              Primeira página
            </button>
          )}
          {next !== null && (
            <button type="button" onClick={() => load(next)}>
              Próxima página
            </button>
          )}
        </div>
      )}
    </section>
  );
}
