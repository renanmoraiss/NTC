'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { validDraftStructure } from '../../native-draft-structure-contract.mjs';
import { DraftBlocks } from './DraftBlocks.jsx';

const empty = { slug: '', kind: 'page', title: '', summary: '', body: [], categoryText: '' };

function parseCategories(text) {
  const value = text.trim();
  if (!value) return [];
  if (!/^\d+(?:\s*,\s*\d+)*$/.test(value)) return null;
  return value.split(',').map(Number);
}

function writeRequest(fields, loaded) {
  const { slug, kind, title, summary, body, categoryText } = fields;
  const structure = { body, categories: parseCategories(categoryText) };
  const data = loaded
    ? { command: 'update', id: loaded.id, revision: loaded.revision, title, summary, ...structure }
    : { command: 'create', slug, kind, title, summary, ...structure };
  return { data, structure };
}

function requestBytes(data) {
  return new TextEncoder().encode(JSON.stringify(data)).length;
}

function validDraft(data) {
  return (
    Number.isSafeInteger(data?.id) &&
    data.id > 0 &&
    Number.isSafeInteger(data.revision) &&
    data.revision > 0 &&
    data.status === 'draft' &&
    ['page', 'post'].includes(data.kind) &&
    typeof data.slug === 'string' &&
    data.slug.length <= 160 &&
    typeof data.title === 'string' &&
    data.title.length <= 300 &&
    typeof data.summary === 'string' &&
    data.summary.length <= 600 &&
    validDraftStructure({ body: data.body, categories: data.categories })
  );
}

function validHistory(data, loaded) {
  return (
    loaded &&
    data?.id === loaded.id &&
    data.revision === loaded.revision &&
    Array.isArray(data.versions) &&
    data.versions.length > 0 &&
    data.versions.length <= 10 &&
    data.versions.every(
      (item, index) =>
        Number.isSafeInteger(item?.revision) &&
        item.revision > 0 &&
        (index === 0
          ? item.revision === loaded.revision
          : item.revision < data.versions[index - 1].revision) &&
        typeof item.title === 'string' &&
        item.title.length > 0 &&
        item.title.length <= 300,
    )
  );
}

export function DraftEditor() {
  const [fields, setFields] = useState(empty);
  const [loaded, setLoaded] = useState(null);
  const [status, setStatus] = useState('initializing');
  const [history, setHistory] = useState([]);
  const pending = useRef(null);
  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setFields(empty);
    setLoaded(null);
    setHistory([]);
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

  async function submit(command) {
    if (pending.current) return;
    const { slug } = fields;
    const { data: write, structure } = writeRequest(fields, loaded);
    let data = write;
    if (command === 'get') data = { command, slug };
    if (command === 'history') data = { command, id: loaded.id, revision: loaded.revision };
    const writing = command === 'create' || command === 'update';
    setHistory([]);
    if ((writing && !validDraftStructure(structure)) || requestBytes(data) > 4096) {
      setStatus('invalid');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        body: JSON.stringify(data),
      });
      if (pending.current !== controller) return;
      if (response.status === 409) {
        setLoaded(null);
        setFields({ ...empty, slug });
        setStatus('conflict');
        return;
      }
      if (response.status === 400 || response.status === 413) {
        setStatus('invalid');
        return;
      }
      if (!response.ok) throw new Error('draft_denied');
      const draft = await response.json();
      if (pending.current !== controller) return;
      if (command === 'history') {
        if (!validHistory(draft, loaded)) throw new Error('history_invalid');
        setHistory(draft.versions);
        setStatus('history');
        return;
      }
      if (!validDraft(draft)) throw new Error('draft_invalid');
      setLoaded({ id: draft.id, revision: draft.revision });
      setFields({
        slug: draft.slug,
        kind: draft.kind,
        title: draft.title,
        summary: draft.summary,
        body: draft.body,
        categoryText: draft.categories.join(', '),
      });
      setStatus(command === 'get' ? 'loaded' : 'saved');
    } catch {
      if (pending.current !== controller) return;
      setLoaded(null);
      setFields(empty);
      setStatus('denied');
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const busy = status === 'initializing' || status === 'loading';
  const bytes = requestBytes(writeRequest(fields, loaded).data);
  const change = (field) => (event) => {
    const value = event.target.value;
    setFields((previous) => ({ ...previous, [field]: value }));
  };

  return (
    <section className="ntc-records" aria-labelledby="ntc-draft-heading">
      <h2 id="ntc-draft-heading">Rascunhos de páginas e notícias</h2>
      <p>Crie e revise conteúdo estruturado. Não é possível publicar nesta interface.</p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit(loaded ? 'update' : 'create');
        }}
      >
        <fieldset disabled={busy} className="ntc-draft-fields">
          <legend>Dados do rascunho</legend>
          <label htmlFor="ntc-draft-slug">Identificador estável</label>
          <input
            id="ntc-draft-slug"
            value={fields.slug}
            onChange={change('slug')}
            maxLength={160}
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            required
            readOnly={!!loaded}
          />
          <label htmlFor="ntc-draft-kind">Tipo editorial</label>
          <select
            id="ntc-draft-kind"
            value={fields.kind}
            onChange={change('kind')}
            disabled={!!loaded}
          >
            <option value="page">Página</option>
            <option value="post">Notícia</option>
          </select>
          <label htmlFor="ntc-draft-title">Título do rascunho</label>
          <input
            id="ntc-draft-title"
            value={fields.title}
            onChange={change('title')}
            maxLength={300}
            required
          />
          <label htmlFor="ntc-draft-summary">Resumo do rascunho</label>
          <textarea
            id="ntc-draft-summary"
            value={fields.summary}
            onChange={change('summary')}
            maxLength={600}
            rows={3}
          />
          <label htmlFor="ntc-draft-categories">IDs das categorias publicadas</label>
          <input
            id="ntc-draft-categories"
            value={fields.categoryText}
            onChange={change('categoryText')}
            maxLength={160}
            placeholder="Ex.: 12, 34"
          />
          <p>Consulte os identificadores nas coleções Categorias e Mídias acima.</p>
          <DraftBlocks
            body={fields.body}
            onChange={(body) => setFields((previous) => ({ ...previous, body }))}
          />
          <p id="ntc-draft-budget" data-ntc-draft-budget={bytes}>
            Solicitação de gravação: {bytes} / 4096 bytes.
            {bytes > 4096 && ' Reduza o conteúdo antes de salvar.'}
          </p>
          <div className="ntc-records-controls">
            <button type="submit" aria-describedby="ntc-draft-budget">
              {loaded ? 'Salvar revisão' : 'Criar rascunho'}
            </button>
            {!loaded && (
              <button type="button" onClick={() => submit('get')} disabled={!fields.slug}>
                Abrir rascunho
              </button>
            )}
            {loaded && (
              <button type="button" onClick={() => submit('history')}>
                Consultar histórico
              </button>
            )}
            <button type="button" onClick={clear}>
              Limpar formulário
            </button>
          </div>
        </fieldset>
      </form>
      {history.length > 0 && (
        <div className="ntc-records-scroll">
          <table data-ntc-draft-history>
            <caption>Histórico de revisões — somente leitura</caption>
            <thead>
              <tr>
                <th scope="col">Revisão</th>
                <th scope="col">Título salvo</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.revision}>
                  <td>{item.revision}</td>
                  <td>{item.title}</td>
                  <td>{item.revision === loaded.revision ? 'Atual' : 'Anterior'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p role="status" data-ntc-draft-status>
        {status === 'initializing' && 'Preparando editor…'}
        {status === 'idle' && 'Informe o identificador para abrir ou criar um rascunho.'}
        {status === 'loading' && 'Processando solicitação…'}
        {status === 'loaded' && 'Rascunho aberto.'}
        {status === 'saved' && 'Rascunho salvo.'}
        {status === 'history' && 'Histórico disponível. Nenhuma revisão foi alterada.'}
        {status === 'conflict' &&
          'Conflito de identificador ou revisão. Abra novamente antes de editar.'}
        {status === 'invalid' &&
          'Confira campos, referências autorizadas e o limite de 4096 bytes por solicitação.'}
        {status === 'denied' &&
          'Operação não confirmada. Confira a sessão e consulte o rascunho antes de repetir.'}
      </p>
    </section>
  );
}
