'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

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
};
const states = { draft: 'Rascunho', published: 'Publicado' };

function validResult(data, collection, after) {
  return (
    data?.collection === collection &&
    Array.isArray(data.docs) &&
    data.docs.length <= 20 &&
    data.docs.every(
      (doc, index) =>
        Number.isSafeInteger(doc?.id) &&
        doc.id > (index === 0 ? after : data.docs[index - 1].id) &&
        (doc.title === null || (typeof doc.title === 'string' && doc.title.length <= 300)) &&
        [null, 'draft', 'published'].includes(doc.status),
    ) &&
    (data.next === null || (data.docs.length === 20 && data.next === data.docs.at(-1).id))
  );
}

export function ContentRecords() {
  const [collection, setCollection] = useState('entries');
  const [docs, setDocs] = useState([]);
  const [next, setNext] = useState(null);
  const [after, setAfter] = useState(0);
  const [status, setStatus] = useState('initializing');
  const pending = useRef(null);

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
      const data = await response.json();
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
            clear();
            setCollection(event.target.value);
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
                  <td>{states[doc.status] ?? 'Não definida'}</td>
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
