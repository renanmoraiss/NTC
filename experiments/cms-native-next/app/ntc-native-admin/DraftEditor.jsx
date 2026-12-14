'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const empty = { slug: '', kind: 'page', title: '', summary: '' };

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
    data.summary.length <= 600
  );
}

export function DraftEditor() {
  const [fields, setFields] = useState(empty);
  const [loaded, setLoaded] = useState(null);
  const [status, setStatus] = useState('initializing');
  const pending = useRef(null);
  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setFields(empty);
    setLoaded(null);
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
    const controller = new AbortController();
    pending.current = controller;
    setStatus('loading');
    const { slug, kind, title, summary } = fields;
    const data =
      command === 'get'
        ? { command, slug }
        : command === 'create'
          ? { command, slug, kind, title, summary }
          : { command, id: loaded.id, revision: loaded.revision, title, summary };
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
      if (!response.ok) throw new Error('draft_denied');
      const draft = await response.json();
      if (pending.current !== controller) return;
      if (!validDraft(draft)) throw new Error('draft_invalid');
      setLoaded({ id: draft.id, revision: draft.revision });
      setFields({
        slug: draft.slug,
        kind: draft.kind,
        title: draft.title,
        summary: draft.summary,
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
  const change = (field) => (event) => {
    const value = event.target.value;
    setFields((previous) => ({ ...previous, [field]: value }));
  };

  return (
    <section className="ntc-records" aria-labelledby="ntc-draft-heading">
      <h2 id="ntc-draft-heading">Rascunhos de páginas e notícias</h2>
      <p>Crie e revise rascunhos simples. Não é possível publicar nesta interface.</p>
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
          <div className="ntc-records-controls">
            <button type="submit">{loaded ? 'Salvar revisão' : 'Criar rascunho'}</button>
            {!loaded && (
              <button type="button" onClick={() => submit('get')} disabled={!fields.slug}>
                Abrir rascunho
              </button>
            )}
            <button type="button" onClick={clear}>
              Limpar formulário
            </button>
          </div>
        </fieldset>
      </form>
      <p role="status" data-ntc-draft-status>
        {status === 'initializing' && 'Preparando editor…'}
        {status === 'idle' && 'Informe o identificador para abrir ou criar um rascunho.'}
        {status === 'loading' && 'Processando solicitação…'}
        {status === 'loaded' && 'Rascunho aberto.'}
        {status === 'saved' && 'Rascunho salvo.'}
        {status === 'conflict' &&
          'Conflito de identificador ou revisão. Abra novamente antes de editar.'}
        {status === 'denied' &&
          'Operação não confirmada. Confira a sessão e consulte o rascunho antes de repetir.'}
      </p>
    </section>
  );
}
