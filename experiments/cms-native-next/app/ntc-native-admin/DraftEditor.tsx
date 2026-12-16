'use client';

import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { flushSync } from 'react-dom';
import {
  DRAFT_STRUCTURE_MAX_BYTES,
  DRAFT_REQUEST_MAX_BYTES as REQUEST_MAX_BYTES,
  DRAFT_MAX_BLOCKS,
  DRAFT_MAX_CATEGORIES,
  draftJsonBytes,
  validDraftStructure,
} from '../../native-draft-structure-contract.mts';
import { DraftBlocks } from './DraftBlocks.tsx';

import { empty, parseCategories, writeRequest, validDraft, validPublication, validRepairPlan, provenanceLabels, validPublicationHistory, validHistory, validComparison, validMediaPage, sameContent, fieldsFromDraft, sameRevision, type Draft, type DraftFields, type HistoryItem, type PublicationHistory, type Comparison, type MediaPage, type MediaItem, type RepairPlan, type PublicationPlan } from './draft-editor-contract.mts';

import { DraftComparison, DraftPreview, LocalConflict } from './DraftRevisionViews.tsx';
import { resolveConflictFields, type ConflictField, type ConflictResolution } from './draft-conflict.mts';
import { responseRecord, validBinding, validWithdrawPlan, validPublishedReceipt, type WithdrawPlan, type PublishedReceipt, type Suspension, type EditorStatus } from './draft-editor-session.mts';
import type { DraftCommand } from '../../native-draft-command.mts';
import type { EditableBlock } from './draft-block-fields.mts';

type EditorCommand = Exclude<DraftCommand['command'], 'publication-provenance'>;
type EditorTarget = number | 'approve' | 'reject' | null;

export function DraftEditor() {
  const [fields, setFields] = useState<DraftFields>(empty);
  const [loaded, setLoaded] = useState<Draft | null>(null);
  const [status, setStatus] = useState<EditorStatus>('initializing');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [publicationPage, setPublicationPage] = useState<PublicationHistory | null>(null);
  const [comparison, setComparison] = useState<Comparison | null>(null);
  const [preview, setPreview] = useState<Draft | null>(null);
  const [mediaPage, setMediaPage] = useState<MediaPage | null>(null);
  const [repairPlan, setRepairPlan] = useState<RepairPlan | null>(null);
  const [publishPlan, setPublishPlan] = useState<PublicationPlan | null>(null);
  const [publication, setPublication] = useState<PublishedReceipt | null>(null);
  const [withdrawPlan, setWithdrawPlan] = useState<WithdrawPlan | null>(null);
  const [returnPlan, setReturnPlan] = useState<PublicationPlan | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [submitConfirmed, setSubmitConfirmed] = useState(false);
  const [decisionConfirmed, setDecisionConfirmed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const binding = useRef<string | null>(null);
  const suspension = useRef<Suspension | null>(null);
  const [suspended, setSuspended] = useState(false);
  const [newEditing, setNewEditing] = useState(false);
  const [localConflict, setLocalConflict] = useState<Draft | null>(null);
  const [localChoices, setLocalChoices] = useState<ConflictField[]>([]);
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

  const resume = useCallback(async (resolution: ConflictResolution | null = null) => {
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
      const current: unknown = await response.json();
      if (pending.current !== controller || suspension.current !== snapshot) return;
      if (!snapshot.draft) {
        if (
          !responseRecord(current) || current.binding !== snapshot.binding ||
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
        setFields(resolveConflictFields(current, fields, resolution.selected));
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

  async function submit(command: EditorCommand, target: EditorTarget = null) {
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
    if (command === 'decide' && (!canDecide || (target !== 'approve' && target !== 'reject'))) return;
    if (['update', 'media'].includes(command) && inReview) return;
    if (command === 'submit' && !canSubmit) return;
    if (command === 'restore' && (!canRestore || !comparison || target !== comparison.previous.revision)) return;
    const { slug } = fields;
    const { data: write, structure } = writeRequest(fields, loaded);
    let data: Record<string, unknown> = command === 'session-check' ? { command } : write;
    const bySlug = ['get', 'repair-check', 'publish-check', 'publication', 'unpublish-check'];
    if (bySlug.includes(command) || command === 'return-check') {
      data = { command, slug };
    }
    if (command === 'publish') {
      if (!publishPlan) return;
      const { id, revision, round } = publishPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'unpublish') {
      if (!withdrawPlan) return;
      const { id, revision, publishedRevision, round } = withdrawPlan;
      data = { command, confirmed: true, id, revision, publishedRevision, round };
    }
    if (command === 'return') {
      if (!returnPlan) return;
      const { id, revision, round } = returnPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'repair') {
      if (!repairPlan) return;
      data = { command, confirmed: true, ...repairPlan };
    }
    if (command === 'history') {
      if (!loaded) return;
      data = { command, id: loaded.id, revision: loaded.revision };
    }
    if (command === 'publication-history') {
      if (!publicationId || typeof target !== 'number') return;
      data = { command, id: publicationId, before: target };
    }
    if (['preview', 'submit', 'decide'].includes(command)) {
      if (!loaded) return;
      data = { command, id: loaded.id, revision: loaded.revision, round: loaded.reviewRound };
      if (command === 'decide') data.decision = target;
    }
    if (command === 'media') {
      if (!loaded || typeof target !== 'number') return;
      data = {
        command,
        id: loaded.id,
        revision: loaded.revision,
        round: loaded.reviewRound,
        after: target,
      };
    }
    if (command === 'compare' || command === 'restore') {
      if (!loaded || typeof target !== 'number') return;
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
      const draft: unknown = await response.json();
      if (pending.current !== controller) return;
      if (command === 'session-check') {
        if (
          !responseRecord(draft) || !validBinding(draft.binding) ||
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
          !returnPlan || !responseRecord(draft) || draft.reviewState !== 'editing' ||
          !validPublication(draft, slug) ||
          draft.id !== returnPlan.id ||
          draft.revision !== returnPlan.revision ||
          draft.round !== returnPlan.round
        ) {
          throw new Error('return_invalid');
        }
        setFields({ ...empty, slug });
        setStatus('returned');
        return;
      }
      if (command === 'unpublish-check') {
        if (
          !validWithdrawPlan(draft, slug)
        ) {
          throw new Error('withdraw_plan_invalid');
        }
        setWithdrawPlan(draft);
        setStatus('withdrawPlan');
        return;
      }
      if (command === 'unpublish') {
        if (
          !withdrawPlan || !responseRecord(draft) || draft.status !== 'draft' ||
          draft.withdrawnRevision !== withdrawPlan.publishedRevision ||
          !validPublication(draft, slug) ||
          draft.id !== withdrawPlan.id ||
          draft.round !== withdrawPlan.round ||
          draft.revision <= withdrawPlan.publishedRevision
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
          !loaded || !validPublication(draft, slug) ||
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
          !validPublishedReceipt(draft, slug) ||
          (command === 'publish' &&
            (!publishPlan || draft.id !== publishPlan.id ||
              draft.revision !== publishPlan.revision ||
              draft.round !== publishPlan.round))
        ) {
          throw new Error('publication_invalid');
        }
        const receiptBinding = response.headers.get('X-NTC-Draft-Session');
        if (!validBinding(receiptBinding) ||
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
        if (!loaded || typeof target !== 'number' || !validMediaPage(draft, loaded, target)) throw new Error('media_invalid');
        setMediaPage(draft);
        setStatus('media');
        return;
      }
      if (command === 'publication-history') {
        if (response.headers.get('X-NTC-Draft-Session') !== binding.current ||
          !publicationId || typeof target !== 'number' || !validPublicationHistory(draft, publicationId, target)) throw new Error('publication_history_invalid');
        setPublicationPage(draft);
        setStatus('publicationHistory');
        return;
      }
      if (command === 'history') {
        if (!loaded || !validHistory(draft, loaded)) throw new Error('history_invalid');
        setHistory(draft.versions);
        const { reviewState, reviewRound, reviewAllowed } = draft;
        setLoaded({ ...loaded, reviewState, reviewRound, reviewAllowed });
        setStatus('history');
        return;
      }
      if (command === 'compare') {
        if (!loaded || typeof target !== 'number' || !validComparison(draft, loaded, target)) throw new Error('comparison_invalid');
        setComparison(draft);
        setLoaded(draft.current);
        setStatus('comparison');
        return;
      }
      if (command === 'decide') {
        const expected = target === 'approve' ? 'approved' : 'rejected';
        if (
          !loaded || !responseRecord(draft) || draft.id !== loaded.id ||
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
      if (!validBinding(confirmedBinding)) throw new Error('binding_invalid');
      if ((loaded || newEditing) && confirmedBinding !== binding.current) throw new Error('binding_changed');
      binding.current = confirmedBinding;
      if (
        command === 'repair' &&
        (!repairPlan || draft.id !== repairPlan.id ||
          draft.slug !== slug ||
          draft.revision <= repairPlan.revision ||
          draft.reviewRound !== repairPlan.round ||
          draft.reviewState !== 'editing')
      ) {
        throw new Error('repair_invalid');
      }
      if (command === 'preview') {
        if (
          !loaded || draft.id !== loaded.id ||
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
        (!loaded || !comparison || draft.id !== loaded.id ||
          draft.revision <= loaded.revision ||
          !sameContent(draft, comparison.previous))
      ) {
        throw new Error('restore_invalid');
      }
      if (
        command === 'submit' &&
        (!loaded || draft.id !== loaded.id ||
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
      const resultStatus: Partial<Record<EditorCommand, EditorStatus>> = {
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
  const clean = !!comparison && sameContent(editable, comparison.current);
  const inReview = loaded?.reviewState === 'submitted' || loaded?.reviewState === 'approved';
  const saved = !!loaded && sameContent(editable, loaded);
  const canDecide = saved && !!loaded?.reviewAllowed && decisionConfirmed && !busy;
  const reviewLabels = {
    editing: 'Rascunho em edição.',
    submitted: 'Aguardando revisão editorial.',
    approved: 'Revisão aprovada. Verifique a publicação controlada.',
    rejected: 'Revisão rejeitada. Rascunho liberado para edição.',
  };
  const canRestore = clean && confirmed && !busy && !inReview;
  const canSubmit = saved && submitConfirmed && !busy && !inReview;
  function insertMedia(item: MediaItem) {
    if (busy || inReview || fields.body.length >= DRAFT_MAX_BLOCKS || !mediaPage?.docs.includes(item)) return;
    const block: EditableBlock = { blockType: 'image', media: item.id, alt: item.alt, caption: '' };
    setFields((previous) => ({ ...previous, body: [...previous.body, block] }));
    setConfirmed(false);
    setSubmitConfirmed(false);
    setMediaPage(null);
    setStatus('mediaSelected');
  }

  const change = (field: Exclude<keyof DraftFields, 'body'>) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = event.target.value;
    if (field === 'kind' && value !== 'page' && value !== 'post') return;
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
    const base = suspension.current?.draft;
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
        {base && localConflict && status === 'suspendedConflict' && (
          <>
            <LocalConflict
              base={base}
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
              onClick={() => { if (publicationPage.next !== null) void submit('publication-history', publicationPage.next); }}>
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
              onClick={() => { if (mediaPage.next !== null) void submit('media', mediaPage.next); }}
            >
              Próxima página de imagens
            </button>
          </div>
        </section>
      )}
      {preview && <DraftPreview draft={preview} />}
      {loaded && history.length > 0 && (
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
