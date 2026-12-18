'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  DRAFT_STRUCTURE_MAX_BYTES,
  DRAFT_REQUEST_MAX_BYTES as REQUEST_MAX_BYTES,
  DRAFT_MAX_BLOCKS,
  DRAFT_MAX_CATEGORIES,
  draftJsonBytes,
  validDraftStructure,
} from '../../native-draft-structure-contract.mts';
import { DraftBlocks } from '../../components/DraftBlocks.tsx';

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

function validReview(data) {
  return (
    ['editing', 'submitted', 'approved', 'rejected'].includes(data.reviewState) &&
    Number.isSafeInteger(data.reviewRound) &&
    data.reviewRound >= 0 &&
    data.reviewRound <= 2147483647 &&
    (data.reviewState === 'editing' || data.reviewRound > 0) &&
    typeof data.reviewAllowed === 'boolean' &&
    (!data.reviewAllowed || data.reviewState === 'submitted')
  );
}

function validDraft(data) {
  return (
    Number.isSafeInteger(data?.id) &&
    data.id > 0 &&
    Number.isSafeInteger(data.revision) &&
    data.revision > 0 &&
    data.status === 'draft' &&
    validReview(data) &&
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

function validPublication(data, slug) {
  const validId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
  return validId(data?.id) && validId(data.revision) && validId(data.round) && data.slug === slug;
}

function validRepairPlan(data) {
  const validId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
  const validPositions = (positions, max) =>
    Array.isArray(positions) &&
    positions.length <= max &&
    positions.every(
      (position, index) =>
        validId(position) && position <= max && (index === 0 || position > positions[index - 1]),
    );
  return (
    validId(data?.id) &&
    validId(data.revision) &&
    (data.round === 0 || validId(data.round)) &&
    validPositions(data.positions, DRAFT_MAX_BLOCKS) &&
    validPositions(data.categoryPositions, DRAFT_MAX_CATEGORIES) &&
    data.positions.length + data.categoryPositions.length > 0
  );
}

const provenanceLabels = {
  verified: 'Verificada',
  indeterminate: 'Indeterminada',
  inconsistent: 'Inconsistente',
};

function validPublicationHistory(data, id, before) {
  const validId = (value) => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
  return (
    data?.id === id &&
    Object.keys(data).sort().join(',') === 'docs,id,next' &&
    Array.isArray(data.docs) &&
    data.docs.length <= 5 &&
    data.docs.every((item, index) =>
      item && Object.keys(item).sort().join(',') === 'classification,current,publishedRevision' &&
      validId(item.publishedRevision) &&
      (before === 0 || item.publishedRevision < before) &&
      (index === 0 || item.publishedRevision < data.docs[index - 1].publishedRevision) &&
      Object.hasOwn(provenanceLabels, item.classification) &&
      typeof item.current === 'boolean'
    ) &&
    data.docs.filter((item) => item.current).length <= 1 &&
    (data.next === null || (data.docs.length === 5 && data.next === data.docs[4].publishedRevision))
  );
}

function validHistory(data, loaded) {
  return (
    loaded &&
    data?.id === loaded.id &&
    data.revision === loaded.revision &&
    validReview(data) &&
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

function validComparison(data, loaded, target) {
  return (
    validDraft(data?.current) &&
    validDraft(data?.previous) &&
    data.current.id === loaded.id &&
    data.previous.id === loaded.id &&
    data.current.revision === loaded.revision &&
    data.previous.revision === target &&
    target < loaded.revision &&
    data.current.slug === data.previous.slug &&
    data.current.kind === data.previous.kind
  );
}

const formatLabels = {
  plain: 'Normal',
  strong: 'Negrito',
  emphasis: 'Itálico',
  both: 'Negrito e itálico',
};

function RevisionRuns({ runs }) {
  return (
    <ul>
      {runs.map((run, index) => (
        <li key={index}>
          {`${run.text} (${formatLabels[run.format]})`}
          {run.href && <p>Link: {run.href}</p>}
        </li>
      ))}
    </ul>
  );
}

function RevisionBody({ body }) {
  if (!body.length) return 'Sem blocos';
  return (
    <ol>
      {body.map((block, index) => (
        <li key={index}>
          {block.blockType === 'heading' && (
            <p>
              Título ({block.level}): {block.text}
            </p>
          )}
          {block.blockType === 'paragraph' && (
            <>
              Parágrafo
              <RevisionRuns runs={block.runs} />
            </>
          )}
          {block.blockType === 'list' && (
            <>
              Lista ({block.style === 'ordered' ? 'numeração' : 'marcadores'})
              <ol>
                {block.items.map((item, position) => (
                  <li key={position}>
                    <RevisionRuns runs={item.runs} />
                  </li>
                ))}
              </ol>
            </>
          )}
          {block.blockType === 'image' && (
            <p>
              Mídia {block.media}. Alternativa: {block.alt}. Legenda: {block.caption || '—'}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function DraftComparison({ comparison }) {
  const { previous, current } = comparison;
  const rows = [
    ['title', 'Título'],
    ['summary', 'Resumo'],
    ['body', 'Blocos de conteúdo'],
    ['categories', 'Categorias (IDs)'],
  ];
  function value(document, field) {
    if (field === 'body') return <RevisionBody body={document.body} />;
    if (field === 'categories') return document.categories.join(', ') || '—';
    return document[field] || '—';
  }
  return (
    <div className="ntc-records-scroll">
      <table data-ntc-draft-comparison>
        <caption>Comparação de revisões salvas — não inclui alterações não gravadas</caption>
        <thead>
          <tr>
            <th scope="col">Campo</th>
            <th scope="col">Anterior ({previous.revision})</th>
            <th scope="col">Atual ({current.revision})</th>
            <th scope="col">Diferença</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([field, label]) => (
            <tr key={field}>
              <th scope="row">{label}</th>
              <td>{value(previous, field)}</td>
              <td>{value(current, field)}</td>
              <td>
                {JSON.stringify(previous[field]) === JSON.stringify(current[field])
                  ? 'Igual'
                  : 'Alterado'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PreviewRuns({ runs }) {
  return runs.map((run, index) => {
    let content = run.text;
    if (run.format === 'strong' || run.format === 'both') content = <strong>{content}</strong>;
    if (run.format === 'emphasis' || run.format === 'both') content = <em>{content}</em>;
    return (
      <span key={index}>
        {content}
        {run.href && <small>{` (Link desativado: ${run.href})`}</small>}
      </span>
    );
  });
}

function PreviewBlock({ block }) {
  if (block.blockType === 'heading') {
    const Heading = { h2: 'h4', h3: 'h5', h4: 'h6' }[block.level];
    return <Heading>{block.text}</Heading>;
  }
  if (block.blockType === 'paragraph') {
    return (
      <p>
        <PreviewRuns runs={block.runs} />
      </p>
    );
  }
  if (block.blockType === 'list') {
    const List = block.style === 'ordered' ? 'ol' : 'ul';
    return (
      <List>
        {block.items.map((item, index) => (
          <li key={index}>
            <PreviewRuns runs={item.runs} />
          </li>
        ))}
      </List>
    );
  }
  if (block.blockType === 'image') {
    return (
      <figure>
        <p>{`Mídia ${block.media} — arquivo não carregado`}</p>
        <p>{`Texto alternativo: ${block.alt}`}</p>
        {block.caption && <figcaption>{block.caption}</figcaption>}
      </figure>
    );
  }
  return null;
}

function DraftPreview({ draft }) {
  return (
    <article
      className="ntc-draft-preview"
      data-ntc-draft-preview
      aria-labelledby="ntc-draft-preview-title"
    >
      <p>Prévia privada da revisão salva — não publicada</p>
      <p>{`Revisão ${draft.revision} · ciclo ${draft.reviewRound}`}</p>
      <h3 id="ntc-draft-preview-title">{draft.title}</h3>
      {draft.summary && <p>{draft.summary}</p>}
      {draft.body.map((block, index) => (
        <PreviewBlock key={index} block={block} />
      ))}
      <p>{`Categorias (IDs): ${draft.categories.join(', ') || '—'}`}</p>
    </article>
  );
}

function validMediaPage(page, loaded, after) {
  return (
    page?.id === loaded.id &&
    page.revision === loaded.revision &&
    page.round === loaded.reviewRound &&
    Array.isArray(page.docs) &&
    page.docs.length <= 20 &&
    page.docs.every(
      (item, index) =>
        Number.isSafeInteger(item?.id) &&
        item.id > (index === 0 ? after : page.docs[index - 1].id) &&
        item.id <= 2147483647 &&
        typeof item.title === 'string' &&
        item.title.length > 0 &&
        item.title.length <= 300 &&
        typeof item.alt === 'string' &&
        item.alt.trim().length > 0 &&
        item.alt.length <= 500,
    ) &&
    (page.next === null || (page.docs.length === 20 && page.next === page.docs[19].id))
  );
}

function sameContent(left, right) {
  return (
    left.slug === right.slug &&
    left.kind === right.kind &&
    left.title === right.title &&
    left.summary === right.summary &&
    JSON.stringify(left.body) === JSON.stringify(right.body) &&
    JSON.stringify(left.categories) === JSON.stringify(right.categories)
  );
}

function fieldsFromDraft(draft) {
  return {
    slug: draft.slug,
    kind: draft.kind,
    title: draft.title,
    summary: draft.summary,
    body: draft.body,
    categoryText: draft.categories.join(', '),
  };
}

function sameRevision(left, right) {
  return (
    left.id === right.id &&
    left.revision === right.revision &&
    left.reviewRound === right.reviewRound &&
    left.reviewState === right.reviewState &&
    left.reviewAllowed === right.reviewAllowed &&
    sameContent(left, right)
  );
}

const conflictFields = [
  ['title', 'Título'],
  ['summary', 'Resumo'],
  ['body', 'Blocos de conteúdo'],
  ['categoryText', 'Categorias (IDs)'],
];

function LocalConflict({ base, local, current, selected, onSelect }) {
  const original = fieldsFromDraft(base);
  const remote = fieldsFromDraft(current);
  const frozen = ['submitted', 'approved'].includes(current.reviewState);
  const display = (data, field) =>
    field === 'body' ? <RevisionBody body={data.body} /> : data[field] || '—';
  return (
    <div className="ntc-records-scroll">
      <table data-ntc-local-conflict>
        <caption>Conflito editorial — revisão original, edição local e revisão atual</caption>
        <thead>
          <tr>
            <th scope="col">Campo</th>
            <th scope="col">Original ({base.revision})</th>
            <th scope="col">Minha edição (não gravada)</th>
            <th scope="col">Atual ({current.revision})</th>
            <th scope="col">Escolha local</th>
          </tr>
        </thead>
        <tbody>
          {conflictFields.map(([field, label]) => {
            const changed = JSON.stringify(local[field]) !== JSON.stringify(remote[field]);
            return (
              <tr key={field}>
                <th scope="row">{label}</th>
                <td>{display(original, field)}</td>
                <td>{display(local, field)}</td>
                <td>{display(remote, field)}</td>
                <td>
                  <label>
                    <input
                      type="checkbox"
                      checked={selected.includes(field)}
                      disabled={frozen || !changed}
                      onChange={(event) => onSelect(field, event.target.checked)}
                    />
                    Usar edição local: {label}
                  </label>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p>
        {frozen
          ? 'A revisão atual está congelada. Somente a versão salva pode ser aberta.'
          : 'Campos não marcados usarão a revisão atual. Confira os blocos e categorias como conjuntos.'}
        {' Nenhuma escolha grava conteúdo automaticamente.'}
      </p>
    </div>
  );
}

export function DraftEditor() {
  const [fields, setFields] = useState(empty);
  const [loaded, setLoaded] = useState(null);
  const [status, setStatus] = useState('initializing');
  const [history, setHistory] = useState([]);
  const [publicationPage, setPublicationPage] = useState(null);
  const [comparison, setComparison] = useState(null);
  const [preview, setPreview] = useState(null);
  const [mediaPage, setMediaPage] = useState(null);
  const [repairPlan, setRepairPlan] = useState(null);
  const [publishPlan, setPublishPlan] = useState(null);
  const [publication, setPublication] = useState(null);
  const [withdrawPlan, setWithdrawPlan] = useState(null);
  const [returnPlan, setReturnPlan] = useState(null);
  const [confirmed, setConfirmed] = useState(false);
  const [submitConfirmed, setSubmitConfirmed] = useState(false);
  const [decisionConfirmed, setDecisionConfirmed] = useState(false);
  const pending = useRef(null);
  const binding = useRef(null);
  const suspension = useRef(null);
  const [suspended, setSuspended] = useState(false);
  const [newEditing, setNewEditing] = useState(false);
  const [localConflict, setLocalConflict] = useState(null);
  const [localChoices, setLocalChoices] = useState([]);
  const invalidatePlans = useCallback(() => {
    setLocalConflict(null);
    setLocalChoices([]);
    setHistory([]);
    setPublicationPage(null);
    setComparison(null);
    setPreview(null);
    setMediaPage(null);
    setRepairPlan(null);
    setPublishPlan(null);
    setPublication(null);
    setWithdrawPlan(null);
    setReturnPlan(null);
    setConfirmed(false);
    setSubmitConfirmed(false);
    setDecisionConfirmed(false);
  }, []);

  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    binding.current = null;
    suspension.current = null;
    setSuspended(false);
    setNewEditing(false);
    setFields(empty);
    setLoaded(null);
    invalidatePlans();
    setStatus('idle');
  }, [invalidatePlans]);

  const resume = useCallback(async (resolution = null) => {
    const snapshot = suspension.current;
    if (!snapshot || pending.current || document.visibilityState !== 'visible') return;
    const controller = new AbortController();
    pending.current = controller;
    setLocalConflict(null);
    setLocalChoices([]);
    setStatus('revalidating');
    try {
      const response = await fetch('/api/ntc/admin/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-NTC-Draft-Session': snapshot.binding,
        },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        body: JSON.stringify(
          snapshot.draft ? { command: 'get', slug: snapshot.draft.slug } : { command: 'session-check' },
        ),
      });
      if (pending.current !== controller || suspension.current !== snapshot) return;
      if ([401, 403, 404].includes(response.status)) {
        clear();
        setStatus('denied');
        return;
      }
      if (!response.ok) throw new Error('resume_unavailable');
      const current = await response.json();
      if (pending.current !== controller || suspension.current !== snapshot) return;
      if (!snapshot.draft) {
        if (
          current?.binding !== snapshot.binding ||
          response.headers.get('X-NTC-Draft-Session') !== snapshot.binding
        ) {
          clear();
          setStatus('denied');
          return;
        }
        suspension.current = null;
        setSuspended(false);
        setStatus(snapshot.reason === 'conflict' ? 'newConflict' : snapshot.reason === 'uncertain' ? 'newUncertain' : 'newResumed');
        return;
      }
      if (
        !validDraft(current) ||
        response.headers.get('X-NTC-Draft-Session') !== snapshot.binding ||
        current.id !== snapshot.draft.id
      ) {
        clear();
        setStatus('denied');
        return;
      }
      if (resolution) {
        if (!sameRevision(current, resolution.current)) {
          setLocalConflict(current);
          setStatus('suspendedConflict');
          return;
        }
        const next = fieldsFromDraft(current);
        if (!['submitted', 'approved'].includes(current.reviewState)) {
          for (const [field] of conflictFields) {
            if (resolution.selected.includes(field)) next[field] = fields[field];
          }
        }
        setFields(next);
      } else if (!sameRevision(current, snapshot.draft)) {
        setLocalConflict(current);
        setStatus('suspendedConflict');
        return;
      }
      setLoaded(current);
      suspension.current = null;
      setSuspended(false);
      setStatus(resolution ? 'reconciled' : 'resumed');
    } catch {
      if (pending.current === controller && suspension.current === snapshot) {
        setStatus('suspendedError');
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [clear, fields]);

  useEffect(() => {
    setStatus('idle');
    return () => {
      pending.current?.abort();
      pending.current = null;
      binding.current = null;
      suspension.current = null;
    };
  }, []);

  useEffect(() => {
    const visibility = () => {
      if (document.visibilityState === 'hidden') {
        pending.current?.abort();
        pending.current = null;
        flushSync(() => {
          if ((!loaded && !newEditing) || !binding.current) {
            clear();
            return;
          }
          suspension.current ??= { draft: loaded, binding: binding.current };
          invalidatePlans();
          setSuspended(true);
          setStatus('suspended');
        });
      } else if (document.visibilityState === 'visible') {
        void resume();
      }
    };
    const discard = () => flushSync(clear);
    window.addEventListener('pagehide', discard);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pagehide', discard);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [clear, invalidatePlans, loaded, newEditing, resume]);

  async function submit(command, target) {
    if (pending.current || suspension.current) return;
    if (command === 'session-check' && (loaded || newEditing)) return;
    if (command === 'create' && (!newEditing || !binding.current || loaded)) return;
    if (newEditing && command !== 'create') return;
    const publicationId = loaded?.id ?? publication?.id ?? publicationPage?.id;
    if (command === 'publication-history' && (!publicationId || !binding.current ||
      (target !== 0 && target !== publicationPage?.next))) return;
    if (command === 'repair-check' && loaded) return;
    const unloadedOnly = ['publication', 'unpublish-check', 'unpublish', 'return-check', 'return'];
    if (unloadedOnly.includes(command) && loaded) return;
    if (command === 'return' && (!returnPlan || !confirmed)) return;
    if (command === 'unpublish' && (!withdrawPlan || !confirmed)) return;
    if (command === 'publish-check' && (!saved || loaded?.reviewState !== 'approved')) return;
    if (command === 'publish' && (!publishPlan || !confirmed || !saved)) return;
    if (command === 'repair' && (!repairPlan || !confirmed || loaded)) return;
    const requiresDraft = ['history', 'compare', 'restore', 'submit', 'decide', 'preview', 'media'];
    if (requiresDraft.includes(command) && !loaded) {
      return;
    }
    if (command === 'decide' && (!canDecide || !['approve', 'reject'].includes(target))) return;
    if (['update', 'media'].includes(command) && inReview) return;
    if (command === 'submit' && !canSubmit) return;
    if (command === 'restore' && (!canRestore || target !== comparison.previous.revision)) return;
    const { slug } = fields;
    const { data: write, structure } = writeRequest(fields, loaded);
    let data = command === 'session-check' ? { command } : write;
    const bySlug = ['get', 'repair-check', 'publish-check', 'publication', 'unpublish-check'];
    if (bySlug.includes(command) || command === 'return-check') {
      data = { command, slug };
    }
    if (command === 'publish') {
      const { id, revision, round } = publishPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'unpublish') {
      const { id, revision, publishedRevision, round } = withdrawPlan;
      data = { command, confirmed: true, id, revision, publishedRevision, round };
    }
    if (command === 'return') {
      const { id, revision, round } = returnPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'repair') data = { command, confirmed: true, ...repairPlan };
    if (command === 'history') data = { command, id: loaded.id, revision: loaded.revision };
    if (command === 'publication-history') data = { command, id: publicationId, before: target };
    if (['preview', 'submit', 'decide'].includes(command)) {
      data = { command, id: loaded.id, revision: loaded.revision, round: loaded.reviewRound };
      if (command === 'decide') data.decision = target;
    }
    if (command === 'media') {
      data = {
        command,
        id: loaded.id,
        revision: loaded.revision,
        round: loaded.reviewRound,
        after: target,
      };
    }
    if (command === 'compare' || command === 'restore') {
      data = { command, id: loaded.id, revision: loaded.revision, target };
    }
    const writing = command === 'create' || command === 'update';
    setHistory([]);
    setPublicationPage(null);
    setComparison(null);
    setPreview(null);
    setMediaPage(null);
    setRepairPlan(null);
    setPublishPlan(null);
    setPublication(null);
    setWithdrawPlan(null);
    setReturnPlan(null);
    setConfirmed(false);
    setSubmitConfirmed(false);
    setDecisionConfirmed(false);
    if ((writing && !validDraftStructure(structure)) || draftJsonBytes(data) > REQUEST_MAX_BYTES) {
      setStatus('invalid');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/drafts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...((loaded || newEditing || command === 'publication-history') && binding.current ? { 'X-NTC-Draft-Session': binding.current } : {}),
        },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
        body: JSON.stringify(data),
      });
      if (pending.current !== controller) return;
      if (response.status === 409 && command === 'create' && newEditing && binding.current) {
        suspension.current = { draft: null, binding: binding.current, reason: 'conflict' };
        invalidatePlans();
        setSuspended(true);
        setStatus('suspended');
        return;
      }
      if (response.status === 409 && loaded && binding.current) {
        suspension.current = { draft: loaded, binding: binding.current };
        invalidatePlans();
        setSuspended(true);
        setStatus('suspended');
        return;
      }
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
      if ([401, 403, 404].includes(response.status)) {
        clear();
        setStatus('denied');
        return;
      }
      if (!response.ok) throw new Error('draft_denied');
      const draft = await response.json();
      if (pending.current !== controller) return;
      if (command === 'session-check') {
        if (
          !/^[a-f0-9]{64}$/.test(draft?.binding ?? '') ||
          response.headers.get('X-NTC-Draft-Session') !== draft.binding
        ) throw new Error('binding_invalid');
        binding.current = draft.binding;
        setFields(empty);
        setNewEditing(true);
        setStatus('newReady');
        return;
      }
      if (command === 'return-check') {
        if (!validPublication(draft, slug)) throw new Error('return_plan_invalid');
        setReturnPlan(draft);
        setStatus('returnPlan');
        return;
      }
      if (command === 'return') {
        if (
          !validPublication(draft, slug) ||
          draft.id !== returnPlan.id ||
          draft.revision !== returnPlan.revision ||
          draft.round !== returnPlan.round ||
          draft.reviewState !== 'editing'
        ) {
          throw new Error('return_invalid');
        }
        setFields({ ...empty, slug });
        setStatus('returned');
        return;
      }
      if (command === 'unpublish-check') {
        if (
          !validPublication(draft, slug) ||
          !Number.isSafeInteger(draft.publishedRevision) ||
          draft.publishedRevision <= draft.revision ||
          draft.publishedRevision > 2147483647
        ) {
          throw new Error('withdraw_plan_invalid');
        }
        setWithdrawPlan(draft);
        setStatus('withdrawPlan');
        return;
      }
      if (command === 'unpublish') {
        if (
          !validPublication(draft, slug) ||
          draft.id !== withdrawPlan.id ||
          draft.round !== withdrawPlan.round ||
          draft.withdrawnRevision !== withdrawPlan.publishedRevision ||
          draft.revision <= draft.withdrawnRevision ||
          draft.status !== 'draft'
        ) {
          throw new Error('withdraw_invalid');
        }
        setLoaded(null);
        setFields({ ...empty, slug });
        setStatus('withdrawn');
        return;
      }
      if (command === 'publish-check') {
        if (
          !validPublication(draft, slug) ||
          draft.id !== loaded.id ||
          draft.revision !== loaded.revision ||
          draft.round !== loaded.reviewRound
        ) {
          throw new Error('publication_plan_invalid');
        }
        setPublishPlan(draft);
        setStatus('publishPlan');
        return;
      }
      if (command === 'publish' || command === 'publication') {
        if (
          !validPublication(draft, slug) ||
          draft.status !== 'published' ||
          !Number.isSafeInteger(draft.publishedRevision) ||
          draft.publishedRevision <= draft.revision ||
          (command === 'publish' &&
            (draft.id !== publishPlan.id ||
              draft.revision !== publishPlan.revision ||
              draft.round !== publishPlan.round))
        ) {
          throw new Error('publication_invalid');
        }
        const receiptBinding = response.headers.get('X-NTC-Draft-Session');
        if (!/^[a-f0-9]{64}$/.test(receiptBinding ?? '') ||
          (command === 'publish' && receiptBinding !== binding.current)) throw new Error('binding_invalid');
        binding.current = receiptBinding;
        setLoaded(null);
        setFields({ ...empty, slug });
        setPublication(draft);
        setStatus('published');
        return;
      }
      if (command === 'repair-check') {
        if (!validRepairPlan(draft)) throw new Error('repair_plan_invalid');
        setLoaded(null);
        setFields({ ...empty, slug });
        setRepairPlan({
          id: draft.id,
          revision: draft.revision,
          round: draft.round,
          positions: draft.positions,
          categoryPositions: draft.categoryPositions,
        });
        setStatus('repairPlan');
        return;
      }
      if (command === 'media') {
        if (!validMediaPage(draft, loaded, target)) throw new Error('media_invalid');
        setMediaPage(draft);
        setStatus('media');
        return;
      }
      if (command === 'publication-history') {
        if (response.headers.get('X-NTC-Draft-Session') !== binding.current ||
          !validPublicationHistory(draft, publicationId, target)) throw new Error('publication_history_invalid');
        setPublicationPage(draft);
        setStatus('publicationHistory');
        return;
      }
      if (command === 'history') {
        if (!validHistory(draft, loaded)) throw new Error('history_invalid');
        setHistory(draft.versions);
        const { reviewState, reviewRound, reviewAllowed } = draft;
        setLoaded({ ...loaded, reviewState, reviewRound, reviewAllowed });
        setStatus('history');
        return;
      }
      if (command === 'compare') {
        if (!validComparison(draft, loaded, target)) throw new Error('comparison_invalid');
        setComparison(draft);
        setLoaded(draft.current);
        setStatus('comparison');
        return;
      }
      if (command === 'decide') {
        const expected = target === 'approve' ? 'approved' : 'rejected';
        if (
          draft?.id !== loaded.id ||
          draft.revision !== loaded.revision ||
          draft.reviewRound !== loaded.reviewRound ||
          draft.reviewState !== expected
        ) {
          throw new Error('decision_invalid');
        }
        setLoaded(null);
        setFields({ ...empty, slug });
        setStatus(expected);
        return;
      }
      if (!validDraft(draft)) throw new Error('draft_invalid');
      const confirmedBinding = response.headers.get('X-NTC-Draft-Session');
      if (!/^[a-f0-9]{64}$/.test(confirmedBinding ?? '')) throw new Error('binding_invalid');
      if ((loaded || newEditing) && confirmedBinding !== binding.current) throw new Error('binding_changed');
      binding.current = confirmedBinding;
      if (
        command === 'repair' &&
        (draft.id !== repairPlan.id ||
          draft.slug !== slug ||
          draft.revision <= repairPlan.revision ||
          draft.reviewRound !== repairPlan.round ||
          draft.reviewState !== 'editing')
      ) {
        throw new Error('repair_invalid');
      }
      if (command === 'preview') {
        if (
          draft.id !== loaded.id ||
          draft.revision !== loaded.revision ||
          draft.reviewRound !== loaded.reviewRound ||
          !sameContent(draft, loaded)
        ) {
          throw new Error('preview_invalid');
        }
        setLoaded(draft);
        setPreview(draft);
        setStatus('preview');
        return;
      }
      if (
        command === 'restore' &&
        (draft.id !== loaded.id ||
          draft.revision <= loaded.revision ||
          !sameContent(draft, comparison.previous))
      ) {
        throw new Error('restore_invalid');
      }
      if (
        command === 'submit' &&
        (draft.id !== loaded.id ||
          draft.revision !== loaded.revision ||
          draft.reviewState !== 'submitted' ||
          draft.reviewRound !== loaded.reviewRound + 1 ||
          !sameContent(draft, loaded))
      ) {
        throw new Error('submit_invalid');
      }
      setLoaded(draft);
      setNewEditing(false);
      setFields(fieldsFromDraft(draft));
      const resultStatus = {
        get: 'loaded',
        repair: 'repaired',
        restore: 'restored',
        submit: 'submitted',
      };
      setStatus(resultStatus[command] ?? 'saved');
    } catch {
      if (pending.current !== controller) return;
      if ((loaded || newEditing) && binding.current) {
        suspension.current = { draft: loaded, binding: binding.current, reason: 'uncertain' };
        invalidatePlans();
        setSuspended(true);
        setStatus('suspendedError');
      } else {
        clear();
        setStatus('denied');
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  const busy = status === 'initializing' || status === 'loading';
  const { data: writeData, structure: writeStructure } = writeRequest(fields, loaded);
  const bytes = draftJsonBytes(writeData);
  const structureBytes = draftJsonBytes(writeStructure);
  const structureValid = validDraftStructure(writeStructure);
  const overBudget = bytes > REQUEST_MAX_BYTES || structureBytes > DRAFT_STRUCTURE_MAX_BYTES;
  const editable = { ...fields, categories: parseCategories(fields.categoryText) };
  const clean = comparison && sameContent(editable, comparison.current);
  const inReview = ['submitted', 'approved'].includes(loaded?.reviewState);
  const saved = loaded && sameContent(editable, loaded);
  const canDecide = saved && loaded?.reviewAllowed && decisionConfirmed && !busy;
  const reviewLabels = {
    editing: 'Rascunho em edição.',
    submitted: 'Aguardando revisão editorial.',
    approved: 'Revisão aprovada. Verifique a publicação controlada.',
    rejected: 'Revisão rejeitada. Rascunho liberado para edição.',
  };
  const canRestore = clean && confirmed && !busy && !inReview;
  const canSubmit = saved && submitConfirmed && !busy && !inReview;
  function insertMedia(item) {
    if (busy || inReview || fields.body.length >= DRAFT_MAX_BLOCKS || !mediaPage?.docs.includes(item)) return;
    const block = { blockType: 'image', media: item.id, alt: item.alt, caption: '' };
    setFields((previous) => ({ ...previous, body: [...previous.body, block] }));
    setConfirmed(false);
    setSubmitConfirmed(false);
    setMediaPage(null);
    setStatus('mediaSelected');
  }

  const change = (field) => (event) => {
    const value = event.target.value;
    setPublicationPage(null);
    setRepairPlan(null);
    setPublishPlan(null);
    setPublication(null);
    setWithdrawPlan(null);
    setReturnPlan(null);
    setConfirmed(false);
    setSubmitConfirmed(false);
    setFields((previous) => ({ ...previous, [field]: value }));
  };

  if (suspended) {
    return (
      <section className="ntc-records" aria-labelledby="ntc-draft-heading">
        <h2 id="ntc-draft-heading">Rascunhos de páginas e notícias</h2>
        <p role="status" data-ntc-draft-suspended>
          {status === 'suspendedConflict'
            ? 'A revisão mudou. Compare as versões antes de continuar.'
            : status === 'suspendedError'
              ? 'Não foi possível revalidar. O conteúdo permanece oculto.'
              : 'Edição oculta até a revalidação da sessão e da revisão.'}
        </p>
        {localConflict && status === 'suspendedConflict' && (
          <>
            <LocalConflict
              base={suspension.current.draft}
              local={fields}
              current={localConflict}
              selected={localChoices}
              onSelect={(field, checked) =>
                setLocalChoices((previous) =>
                  checked ? [...previous, field] : previous.filter((item) => item !== field),
                )
              }
            />
            <button
              type="button"
              onClick={() => resume({ current: localConflict, selected: localChoices })}
            >
              Aplicar escolhas ao formulário
            </button>
          </>
        )}
        <button type="button" disabled={status === 'revalidating'} onClick={() => resume()}>
          Revalidar sessão editorial
        </button>
        <button type="button" onClick={clear}>Descartar edição local</button>
      </section>
    );
  }

  return (
    <section className="ntc-records" aria-labelledby="ntc-draft-heading">
      <h2 id="ntc-draft-heading">Rascunhos de páginas e notícias</h2>
      <p>Crie e revise conteúdo. A publicação é experimental e não altera o site público.</p>
      {!loaded && !newEditing && (
        <button type="button" disabled={busy} onClick={() => submit('session-check')}>
          Iniciar novo rascunho
        </button>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit(loaded ? 'update' : 'create');
        }}
      >
        <fieldset disabled={busy || inReview} className="ntc-draft-fields">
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
          <fieldset disabled={!loaded && !newEditing} className="ntc-draft-fields">
          <legend>Conteúdo editorial</legend>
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
            onChange={(body) => {
              setRepairPlan(null);
              setPublishPlan(null);
              setPublication(null);
              setWithdrawPlan(null);
              setReturnPlan(null);
              setConfirmed(false);
              setSubmitConfirmed(false);
              setFields((previous) => ({ ...previous, body }));
            }}
          />
          </fieldset>
          <p id="ntc-draft-budget" data-ntc-draft-budget={bytes}>
            Solicitação de gravação: {bytes} / {REQUEST_MAX_BYTES} bytes.
            {bytes > REQUEST_MAX_BYTES && ' Reduza o conteúdo antes de salvar.'}
          </p>
          <p id="ntc-draft-structure-budget" data-ntc-draft-structure-budget={structureBytes}>
            Estrutura editorial: {structureBytes} / {DRAFT_STRUCTURE_MAX_BYTES} bytes.
            {structureBytes > DRAFT_STRUCTURE_MAX_BYTES && ' Reduza os blocos ou categorias antes de salvar.'}
          </p>
          {!structureValid && !overBudget && (
            <p id="ntc-draft-structure-invalid">Confira os blocos e categorias antes de salvar.</p>
          )}
          <div className="ntc-records-controls">
            <button
              type="submit"
              disabled={(!loaded && !newEditing) || !structureValid || overBudget}
              aria-describedby={
                !structureValid && !overBudget
                  ? 'ntc-draft-budget ntc-draft-structure-budget ntc-draft-structure-invalid'
                  : 'ntc-draft-budget ntc-draft-structure-budget'
              }
            >
              {loaded ? 'Salvar revisão' : 'Criar rascunho'}
            </button>
            {!loaded && !newEditing && (
              <button type="button" onClick={() => submit('get')} disabled={!fields.slug}>
                Abrir rascunho
              </button>
            )}
            {!loaded && !newEditing && (
              <button type="button" onClick={() => submit('repair-check')} disabled={!fields.slug}>
                Verificar referências bloqueadas
              </button>
            )}
            {!loaded && !newEditing && (
              <button type="button" onClick={() => submit('publication')} disabled={!fields.slug}>
                Consultar recibo de publicação
              </button>
            )}
            {!loaded && !newEditing && (
              <button
                type="button"
                onClick={() => submit('unpublish-check')}
                disabled={!fields.slug}
              >
                Verificar retirada de publicação
              </button>
            )}
            {!loaded && !newEditing && (
              <button type="button" onClick={() => submit('return-check')} disabled={!fields.slug}>
                Verificar devolução à edição
              </button>
            )}
            {loaded && !inReview && (
              <button type="button" onClick={() => submit('history')}>
                Consultar histórico
              </button>
            )}
            {!inReview && (
              <button type="button" onClick={clear}>
                Limpar formulário
              </button>
            )}
          </div>
        </fieldset>
      </form>
      {withdrawPlan && (
        <fieldset disabled={busy} data-ntc-withdraw-plan>
          <legend>Retirar publicação e reabrir edição</legend>
          <p>Versão publicada: {withdrawPlan.publishedRevision}.</p>
          <p>Será criado um rascunho. Uma nova aprovação será necessária para publicar.</p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Confirmo a retirada desta publicação.
          </label>
          <button type="button" disabled={!confirmed} onClick={() => submit('unpublish')}>
            Retirar publicação
          </button>
        </fieldset>
      )}
      {returnPlan && (
        <fieldset disabled={busy} data-ntc-return-plan>
          <legend>Devolver aprovação à edição</legend>
          <p>A aprovação será invalidada, sem apagar texto ou histórico.</p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Confirmo a devolução da revisão aprovada.
          </label>
          <button type="button" disabled={!confirmed} onClick={() => submit('return')}>
            Devolver para edição
          </button>
        </fieldset>
      )}
      {repairPlan && (
        <fieldset disabled={busy} data-ntc-repair-plan>
          <legend>Recuperar rascunho com referências bloqueadas</legend>
          {repairPlan.positions.length > 0 && (
            <p>Blocos de imagem indisponíveis: {repairPlan.positions.join(', ')}.</p>
          )}
          {repairPlan.categoryPositions.length > 0 && (
            <p>Posições de categorias indisponíveis: {repairPlan.categoryPositions.join(', ')}.</p>
          )}
          <p>Uma nova revisão sem essas referências invalidará a aprovação anterior.</p>
          <label>
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            Confirmo a remoção das referências indisponíveis.
          </label>
          <button type="button" disabled={!confirmed} onClick={() => submit('repair')}>
            Recuperar como nova revisão
          </button>
        </fieldset>
      )}
      {loaded && (
        <div>
          <p data-ntc-review-state>{reviewLabels[loaded.reviewState]}</p>
          <div className="ntc-records-controls">
            <button type="button" disabled={busy} onClick={() => submit('preview')}>
              Visualizar revisão salva
            </button>
            <button type="button" disabled={busy} onClick={() => submit('publication-history', 0)}>
              Consultar histórico de publicações
            </button>
            {!inReview && (
              <button type="button" disabled={busy} onClick={() => submit('media', 0)}>
                Consultar imagens autorizadas
              </button>
            )}
          </div>
          {loaded.reviewState === 'approved' && (
            <div className="ntc-records-controls">
              <button
                type="button"
                disabled={busy || !saved}
                onClick={() => submit('publish-check')}
              >
                Verificar publicação controlada
              </button>
            </div>
          )}
          {publishPlan && (
            <fieldset disabled={busy || !saved} data-ntc-publish-plan>
              <legend>Publicação da revisão aprovada</legend>
              <p>
                Revisão {publishPlan.revision}, ciclo {publishPlan.round}. Somente na fixture.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                Confirmo a publicação experimental desta revisão.
              </label>
              <button type="button" disabled={!confirmed} onClick={() => submit('publish')}>
                Publicar revisão aprovada
              </button>
            </fieldset>
          )}
          {loaded.reviewAllowed && (
            <fieldset disabled={busy}>
              <legend>Decisão editorial</legend>
              <p>Decida sobre a revisão e o ciclo atuais. Aprovar não publica o conteúdo.</p>
              <label>
                <input
                  type="checkbox"
                  checked={decisionConfirmed}
                  onChange={(event) => setDecisionConfirmed(event.target.checked)}
                />
                Confirmo a decisão sobre a revisão submetida.
              </label>
              <div className="ntc-records-controls">
                <button
                  type="button"
                  disabled={!canDecide}
                  onClick={() => submit('decide', 'approve')}
                >
                  Aprovar revisão
                </button>
                <button
                  type="button"
                  disabled={!canDecide}
                  onClick={() => submit('decide', 'reject')}
                >
                  Rejeitar revisão
                </button>
              </div>
            </fieldset>
          )}
          {inReview ? (
            <div className="ntc-records-controls">
              <button type="button" disabled={busy} onClick={() => submit('history')}>
                Consultar histórico
              </button>
              <button type="button" disabled={busy} onClick={clear}>
                Limpar formulário
              </button>
            </div>
          ) : (
            <fieldset disabled={!saved || busy}>
              <legend>Submeter para revisão editorial</legend>
              <p>A revisão salva ficará bloqueada para edição e restauração.</p>
              {!saved && <p>Salve as alterações antes de submeter.</p>}
              <label>
                <input
                  type="checkbox"
                  checked={submitConfirmed}
                  onChange={(event) => setSubmitConfirmed(event.target.checked)}
                />
                Confirmo a submissão da revisão salva.
              </label>
              <div className="ntc-records-controls">
                <button type="button" disabled={!canSubmit} onClick={() => submit('submit')}>
                  Enviar para revisão
                </button>
              </div>
            </fieldset>
          )}
        </div>
      )}
      {publication && (
        <div data-ntc-publication-receipt>
          <p>Publicação experimental confirmada: {publication.slug}.</p>
          <p>Versão publicada: {publication.publishedRevision}.</p>
          <button type="button" disabled={busy} onClick={() => submit('publication-history', 0)}>
            Consultar histórico de publicações
          </button>
        </div>
      )}
      {publicationPage && (
        <section className="ntc-records-scroll" data-ntc-publication-history aria-label="Histórico de publicações">
          <p>Proveniência histórica não garante disponibilidade atual das referências.</p>
          <table>
            <caption>Histórico de publicações — somente leitura</caption>
            <thead>
              <tr>
                <th scope="col">Versão publicada</th>
                <th scope="col">Proveniência</th>
                <th scope="col">Situação</th>
                <th scope="col">Comparação</th>
              </tr>
            </thead>
            <tbody>
              {publicationPage.docs.map((item) => (
                <tr key={item.publishedRevision}>
                  <td>{item.publishedRevision}</td>
                  <td>{provenanceLabels[item.classification]}</td>
                  <td>{item.current ? 'Vigente' : 'Anterior'}</td>
                  <td>
                    {loaded && !item.current && item.publishedRevision < loaded.revision &&
                      item.classification === 'verified' ? (
                      <button type="button" disabled={busy} onClick={() => submit('compare', item.publishedRevision)}>
                        Comparar publicação {item.publishedRevision}
                      </button>
                    ) : 'Indisponível'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {publicationPage.docs.length === 0 && <p>Nenhuma publicação encontrada nesta página.</p>}
          <div className="ntc-records-controls">
            <button type="button" disabled={busy} onClick={() => submit('publication-history', 0)}>
              Primeira página de publicações
            </button>
            <button type="button" disabled={busy || publicationPage.next === null}
              onClick={() => submit('publication-history', publicationPage.next)}>
              Próxima página de publicações
            </button>
          </div>
        </section>
      )}
      {mediaPage && !inReview && (
        <section
          className="ntc-records-scroll"
          data-ntc-media-page
          aria-label="Imagens autorizadas"
        >
          <p>Imagens do responsável pelo rascunho. Nenhum arquivo é carregado nesta consulta.</p>
          <table>
            <caption>Biblioteca de imagens disponíveis para referência</caption>
            <thead>
              <tr>
                <th scope="col">ID</th>
                <th scope="col">Título</th>
                <th scope="col">Texto alternativo</th>
                <th scope="col">Selecionar</th>
              </tr>
            </thead>
            <tbody>
              {mediaPage.docs.map((item) => (
                <tr key={item.id}>
                  <td>{item.id}</td>
                  <td>{item.title}</td>
                  <td>{item.alt}</td>
                  <td>
                    <button
                      type="button"
                      disabled={busy || fields.body.length >= DRAFT_MAX_BLOCKS}
                      onClick={() => insertMedia(item)}
                    >
                      Usar imagem {item.id}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!mediaPage.docs.length && <p>Nenhuma imagem autorizada nesta página.</p>}
          <div className="ntc-records-controls">
            <button type="button" disabled={busy} onClick={() => submit('media', 0)}>
              Primeira página de imagens
            </button>
            <button
              type="button"
              disabled={busy || mediaPage.next === null}
              onClick={() => submit('media', mediaPage.next)}
            >
              Próxima página de imagens
            </button>
          </div>
        </section>
      )}
      {preview && <DraftPreview draft={preview} />}
      {history.length > 0 && (
        <div className="ntc-records-scroll">
          <table data-ntc-draft-history>
            <caption>Histórico de revisões — somente leitura</caption>
            <thead>
              <tr>
                <th scope="col">Revisão</th>
                <th scope="col">Título salvo</th>
                <th scope="col">Situação</th>
                <th scope="col">Comparar</th>
              </tr>
            </thead>
            <tbody>
              {history.map((item) => (
                <tr key={item.revision}>
                  <td>{item.revision}</td>
                  <td>{item.title}</td>
                  <td>{item.revision === loaded.revision ? 'Atual' : 'Anterior'}</td>
                  <td>
                    {item.revision !== loaded.revision && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => submit('compare', item.revision)}
                      >
                        Comparar revisão {item.revision}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {comparison && (
        <>
          <DraftComparison comparison={comparison} />
          <fieldset disabled={!clean || busy || inReview}>
            <legend>Restaurar versão anterior</legend>
            <p>Cria uma nova revisão de rascunho. As dez revisões recentes e as evidências protegidas são preservadas conforme a política de retenção.</p>
            {!clean && <p>Salve ou descarte as alterações não gravadas antes de restaurar.</p>}
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              Confirmo a restauração como nova revisão.
            </label>
            <div className="ntc-records-controls">
              <button
                type="button"
                disabled={!canRestore}
                onClick={() => submit('restore', comparison.previous.revision)}
              >
                Restaurar como nova revisão
              </button>
            </div>
          </fieldset>
        </>
      )}
      <p role="status" data-ntc-draft-status>
        {status === 'initializing' && 'Preparando editor…'}
        {status === 'idle' && 'Informe o identificador para abrir ou criar um rascunho.'}
        {status === 'loading' && 'Processando solicitação…'}
        {status === 'loaded' && 'Rascunho aberto.'}
        {status === 'resumed' && 'Sessão revalidada. Edição local preservada.'}
        {status === 'newReady' && 'Sessão vinculada. Novo rascunho em edição.'}
        {status === 'newResumed' && 'Sessão revalidada. Novo rascunho preservado.'}
        {status === 'newConflict' && 'Identificador já utilizado. Conteúdo preservado; escolha outro identificador antes de criar.'}
        {status === 'newUncertain' && 'Criação não confirmada. O identificador pode já existir. Confira antes de criar novamente; nenhuma repetição foi automática.'}
        {status === 'reconciled' && 'Escolhas aplicadas ao formulário. Nenhuma alteração foi gravada.'}
        {status === 'repairPlan' && 'Recuperação disponível. Nenhuma revisão foi alterada.'}
        {status === 'repaired' && 'Rascunho recuperado. Nova revisão em edição.'}
        {status === 'returnPlan' && 'Devolução disponível. Nenhuma revisão foi alterada.'}
        {status === 'returned' && 'Aprovação devolvida. Abra o rascunho para editar.'}
        {status === 'publishPlan' && 'Revisão elegível para publicação experimental.'}
        {status === 'published' && 'Publicação experimental confirmada.'}
        {status === 'withdrawPlan' && 'Retirada disponível. Nenhuma revisão foi alterada.'}
        {status === 'withdrawn' && 'Publicação retirada. Abra o rascunho para editar.'}
        {status === 'saved' && 'Rascunho salvo.'}
        {status === 'restored' && 'Versão restaurada como nova revisão de rascunho.'}
        {status === 'submitted' && 'Rascunho enviado para revisão editorial.'}
        {status === 'approved' && 'Revisão aprovada. Abra novamente para consultar.'}
        {status === 'rejected' && 'Revisão rejeitada. Abra novamente para editar.'}
        {status === 'preview' && 'Prévia privada disponível. Nenhuma revisão foi alterada.'}
        {status === 'media' && 'Biblioteca disponível. Nenhuma revisão foi alterada.'}
        {status === 'mediaSelected' && 'Imagem adicionada ao formulário. Salve para confirmar.'}
        {status === 'history' && 'Histórico disponível. Nenhuma revisão foi alterada.'}
        {status === 'publicationHistory' && 'Histórico de publicações disponível. Nenhuma revisão foi alterada.'}
        {status === 'comparison' && 'Comparação disponível. Nenhuma revisão foi alterada.'}
        {status === 'conflict' &&
          'Conflito de identificador ou revisão. Abra novamente antes de editar.'}
        {status === 'invalid' &&
          `Confira campos, referências autorizadas e os limites de ${DRAFT_STRUCTURE_MAX_BYTES} bytes por estrutura e ${REQUEST_MAX_BYTES} por solicitação.`}
        {status === 'denied' &&
          'Operação não confirmada. Confira a sessão e consulte o rascunho antes de repetir.'}
      </p>
    </section>
  );
}
