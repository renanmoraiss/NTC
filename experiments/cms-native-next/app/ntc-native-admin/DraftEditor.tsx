'use client';

import type { ChangeEvent, ReactNode } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  DRAFT_STRUCTURE_MAX_BYTES,
  DRAFT_REQUEST_MAX_BYTES as REQUEST_MAX_BYTES,
  DRAFT_MAX_BLOCKS,
  DRAFT_MAX_CATEGORIES,
  draftJsonBytes,
  validDraftStructure,
  validReferenceId,
  type DraftBlock,
  type DraftRun,
  type DraftStructure,
} from '../../native-draft-structure-contract.mts';
import { DraftBlocks, type EditableBlock } from '../../components/DraftBlocks.tsx';

type EditorFields = {
  slug: string;
  kind: string;
  title: string;
  summary: string;
  body: EditableBlock[];
  categoryText: string;
};

const reviewStates = ['editing', 'submitted', 'approved', 'rejected'] as const;
type ReviewState = (typeof reviewStates)[number];
type Review = { reviewState: ReviewState; reviewRound: number; reviewAllowed: boolean };
type Draft = DraftStructure &
  Review & {
    id: number;
    revision: number;
    status: 'draft';
    kind: 'page' | 'post';
    slug: string;
    title: string;
    summary: string;
  };
type DraftContent = Omit<EditorFields, 'categoryText'> & { categories: number[] | null };
type DraftComparisonResult = { current: Draft; previous: Draft };
type DraftVersion = { revision: number; title: string };
type DraftHistory = Review & { id: number; revision: number; versions: DraftVersion[] };
type MediaEntry = { id: number; title: string; alt: string };
type MediaPage = {
  id: number;
  revision: number;
  round: number;
  docs: MediaEntry[];
  next: number | null;
};
type PublicationPlan = { id: number; revision: number; round: number; slug: string };
type WithdrawalPlan = PublicationPlan & { publishedRevision: number };
type RepairPlan = {
  id: number;
  revision: number;
  round: number;
  positions: number[];
  categoryPositions: number[];
};
type PublicationEntry = {
  publishedRevision: number;
  classification: keyof typeof provenanceLabels;
  current: boolean;
};
type PublicationPage = { id: number; docs: PublicationEntry[]; next: number | null };
type Suspension = { draft: Draft | null; binding: string; reason?: 'conflict' | 'uncertain' };
type Resolution = { current: Draft; selected: ConflictField[] };
type EditorStatus =
  | 'initializing'
  | 'idle'
  | 'loading'
  | 'loaded'
  | 'revalidating'
  | 'resumed'
  | 'newReady'
  | 'newResumed'
  | 'newConflict'
  | 'newUncertain'
  | 'suspended'
  | 'suspendedConflict'
  | 'suspendedError'
  | 'reconciled'
  | 'repairPlan'
  | 'repaired'
  | 'returnPlan'
  | 'returned'
  | 'publishPlan'
  | 'published'
  | 'withdrawPlan'
  | 'withdrawn'
  | 'saved'
  | 'restored'
  | 'submitted'
  | 'approved'
  | 'rejected'
  | 'preview'
  | 'media'
  | 'mediaSelected'
  | 'history'
  | 'publicationHistory'
  | 'comparison'
  | 'conflict'
  | 'invalid'
  | 'denied';

type SlugCommand =
  'get' | 'repair-check' | 'publish-check' | 'publication' | 'unpublish-check' | 'return-check';
type Revision = Pick<Draft, 'id' | 'revision'>;
type ReviewRevision = Revision & { round: number };
type DraftRequest =
  | ReturnType<typeof writeRequest>['data']
  | { command: 'session-check' }
  | { command: SlugCommand; slug: string }
  | ({ command: 'publish' | 'return'; confirmed: true } & ReviewRevision)
  | ({ command: 'unpublish'; confirmed: true; publishedRevision: number } & ReviewRevision)
  | ({ command: 'repair'; confirmed: true } & RepairPlan)
  | ({ command: 'history' } & Revision)
  | { command: 'publication-history'; id: number; before: number }
  | ({ command: 'preview' | 'submit' } & ReviewRevision)
  | ({ command: 'decide'; decision: 'approve' | 'reject' } & ReviewRevision)
  | ({ command: 'media'; after: number } & ReviewRevision)
  | ({ command: 'compare' | 'restore'; target: number } & Revision);

type SubmitArgs =
  | [command: 'decide', decision: 'approve' | 'reject']
  | [command: 'compare' | 'restore' | 'media' | 'publication-history', target: number]
  | [
      command:
        | SlugCommand
        | 'session-check'
        | 'create'
        | 'update'
        | 'repair'
        | 'publish'
        | 'unpublish'
        | 'return'
        | 'history'
        | 'preview'
        | 'submit',
    ];

const empty: EditorFields = {
  slug: '',
  kind: 'page',
  title: '',
  summary: '',
  body: [],
  categoryText: '',
};

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object';
const array = (value: unknown): value is unknown[] => Array.isArray(value);
const safeInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value);
const validBinding = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

function parseCategories(text: string) {
  const value = text.trim();
  if (!value) return [];
  if (!/^\d+(?:\s*,\s*\d+)*$/.test(value)) return null;
  return value.split(',').map(Number);
}

function writeRequest(fields: EditorFields, loaded: Draft | null) {
  const { slug, kind, title, summary, body, categoryText } = fields;
  const structure = { body, categories: parseCategories(categoryText) };
  const data = loaded
    ? {
        command: 'update' as const,
        id: loaded.id,
        revision: loaded.revision,
        title,
        summary,
        ...structure,
      }
    : { command: 'create' as const, slug, kind, title, summary, ...structure };
  return { data, structure };
}

function validReview(data: Record<string, unknown>): data is Review & Record<string, unknown> {
  return (
    reviewStates.some((state) => state === data.reviewState) &&
    safeInteger(data.reviewRound) &&
    data.reviewRound >= 0 &&
    data.reviewRound <= 2147483647 &&
    (data.reviewState === 'editing' || data.reviewRound > 0) &&
    typeof data.reviewAllowed === 'boolean' &&
    (!data.reviewAllowed || data.reviewState === 'submitted')
  );
}

function validDraft(data: unknown): data is Draft {
  return (
    record(data) &&
    safeInteger(data.id) &&
    data.id > 0 &&
    safeInteger(data.revision) &&
    data.revision > 0 &&
    data.status === 'draft' &&
    validReview(data) &&
    (data.kind === 'page' || data.kind === 'post') &&
    typeof data.slug === 'string' &&
    data.slug.length <= 160 &&
    typeof data.title === 'string' &&
    data.title.length <= 300 &&
    typeof data.summary === 'string' &&
    data.summary.length <= 600 &&
    validDraftStructure({ body: data.body, categories: data.categories })
  );
}

function validPublication(
  data: unknown,
  slug: string,
): data is PublicationPlan & Record<string, unknown> {
  return (
    record(data) &&
    validReferenceId(data.id) &&
    validReferenceId(data.revision) &&
    validReferenceId(data.round) &&
    data.slug === slug
  );
}

function validPositions(positions: unknown, max: number): positions is number[] {
  return (
    array(positions) &&
    positions.length <= max &&
    positions.every((position, index) => {
      const previous = positions[index - 1];
      return (
        validReferenceId(position) &&
        position <= max &&
        (index === 0 || (typeof previous === 'number' && position > previous))
      );
    })
  );
}

function validRepairPlan(data: unknown): data is RepairPlan {
  return (
    record(data) &&
    validReferenceId(data.id) &&
    validReferenceId(data.revision) &&
    (data.round === 0 || validReferenceId(data.round)) &&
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

function validPublicationEntry(item: unknown): item is PublicationEntry {
  return (
    record(item) &&
    Object.keys(item).sort().join(',') === 'classification,current,publishedRevision' &&
    validReferenceId(item.publishedRevision) &&
    typeof item.classification === 'string' &&
    Object.hasOwn(provenanceLabels, item.classification) &&
    typeof item.current === 'boolean'
  );
}

function validPublicationHistory(
  data: unknown,
  id: number,
  before: number,
): data is PublicationPage {
  if (
    !record(data) ||
    data.id !== id ||
    Object.keys(data).sort().join(',') !== 'docs,id,next' ||
    !array(data.docs) ||
    data.docs.length > 5 ||
    !data.docs.every(validPublicationEntry)
  )
    return false;
  const docs = data.docs;
  return (
    docs.every(({ publishedRevision }, index) => {
      const previous = docs[index - 1];
      return (
        (before === 0 || publishedRevision < before) &&
        (index === 0 || (previous !== undefined && publishedRevision < previous.publishedRevision))
      );
    }) &&
    docs.filter((item) => item.current).length <= 1 &&
    (data.next === null || (docs.length === 5 && data.next === docs[4]?.publishedRevision))
  );
}

function validVersion(item: unknown): item is DraftVersion {
  return (
    record(item) &&
    safeInteger(item.revision) &&
    item.revision > 0 &&
    typeof item.title === 'string' &&
    item.title.length > 0 &&
    item.title.length <= 300
  );
}

function validHistory(data: unknown, loaded: Draft): data is DraftHistory {
  if (
    !record(data) ||
    data.id !== loaded.id ||
    data.revision !== loaded.revision ||
    !validReview(data) ||
    !array(data.versions) ||
    data.versions.length === 0 ||
    data.versions.length > 10 ||
    !data.versions.every(validVersion)
  )
    return false;
  const versions = data.versions;
  return versions.every(({ revision }, index) => {
    const previous = versions[index - 1];
    return index === 0
      ? revision === loaded.revision
      : previous !== undefined && revision < previous.revision;
  });
}

function validComparison(
  data: unknown,
  loaded: Draft,
  target: number,
): data is DraftComparisonResult {
  return (
    record(data) &&
    validDraft(data.current) &&
    validDraft(data.previous) &&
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

function RevisionRuns({ runs }: { runs: DraftRun[] }) {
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

function RevisionBody({ body }: { body: EditableBlock[] }) {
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

function DraftComparison({ comparison }: { comparison: DraftComparisonResult }) {
  const { previous, current } = comparison;
  const rows = [
    ['title', 'Título'],
    ['summary', 'Resumo'],
    ['body', 'Blocos de conteúdo'],
    ['categories', 'Categorias (IDs)'],
  ] as const;
  function value(document: Draft, field: (typeof rows)[number][0]) {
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

function PreviewRuns({ runs }: { runs: DraftRun[] }) {
  return runs.map((run, index) => {
    let content: ReactNode = run.text;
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

function PreviewBlock({ block }: { block: DraftBlock }) {
  if (block.blockType === 'heading') {
    const Heading = ({ h2: 'h4', h3: 'h5', h4: 'h6' } as const)[block.level];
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

function DraftPreview({ draft }: { draft: Draft }) {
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

function validMediaEntry(item: unknown): item is MediaEntry {
  return (
    record(item) &&
    validReferenceId(item.id) &&
    typeof item.title === 'string' &&
    item.title.length > 0 &&
    item.title.length <= 300 &&
    typeof item.alt === 'string' &&
    item.alt.trim().length > 0 &&
    item.alt.length <= 500
  );
}

function validMediaPage(page: unknown, loaded: Draft, after: number): page is MediaPage {
  if (
    !record(page) ||
    page.id !== loaded.id ||
    page.revision !== loaded.revision ||
    page.round !== loaded.reviewRound ||
    !array(page.docs) ||
    page.docs.length > 20 ||
    !page.docs.every(validMediaEntry)
  )
    return false;
  const docs = page.docs;
  return (
    docs.every(({ id }, index) => {
      const previous = docs[index - 1];
      return index === 0 ? id > after : previous !== undefined && id > previous.id;
    }) &&
    (page.next === null || (docs.length === 20 && page.next === docs[19]?.id))
  );
}

function sameContent(left: DraftContent, right: DraftContent) {
  return (
    left.slug === right.slug &&
    left.kind === right.kind &&
    left.title === right.title &&
    left.summary === right.summary &&
    JSON.stringify(left.body) === JSON.stringify(right.body) &&
    JSON.stringify(left.categories) === JSON.stringify(right.categories)
  );
}

function fieldsFromDraft(draft: Draft): EditorFields {
  return {
    slug: draft.slug,
    kind: draft.kind,
    title: draft.title,
    summary: draft.summary,
    body: draft.body,
    categoryText: draft.categories.join(', '),
  };
}

function sameRevision(left: Draft, right: Draft) {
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
] as const;
type ConflictField = (typeof conflictFields)[number][0];

type LocalConflictProps = {
  base: Draft;
  local: EditorFields;
  current: Draft;
  selected: ConflictField[];
  onSelect: (field: ConflictField, checked: boolean) => void;
};

function LocalConflict({ base, local, current, selected, onSelect }: LocalConflictProps) {
  const original = fieldsFromDraft(base);
  const remote = fieldsFromDraft(current);
  const frozen = ['submitted', 'approved'].includes(current.reviewState);
  const display = (data: EditorFields, field: ConflictField) =>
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
  const [loaded, setLoaded] = useState<Draft | null>(null);
  const [status, setStatus] = useState<EditorStatus>('initializing');
  const [history, setHistory] = useState<DraftVersion[]>([]);
  const [publicationPage, setPublicationPage] = useState<PublicationPage | null>(null);
  const [comparison, setComparison] = useState<DraftComparisonResult | null>(null);
  const [preview, setPreview] = useState<Draft | null>(null);
  const [mediaPage, setMediaPage] = useState<MediaPage | null>(null);
  const [repairPlan, setRepairPlan] = useState<RepairPlan | null>(null);
  const [publishPlan, setPublishPlan] = useState<PublicationPlan | null>(null);
  const [publication, setPublication] = useState<WithdrawalPlan | null>(null);
  const [withdrawPlan, setWithdrawPlan] = useState<WithdrawalPlan | null>(null);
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

  const resume = useCallback(
    async (resolution: Resolution | null = null) => {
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
            snapshot.draft
              ? { command: 'get', slug: snapshot.draft.slug }
              : { command: 'session-check' },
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
            !record(current) ||
            current.binding !== snapshot.binding ||
            response.headers.get('X-NTC-Draft-Session') !== snapshot.binding
          ) {
            clear();
            setStatus('denied');
            return;
          }
          suspension.current = null;
          setSuspended(false);
          setStatus(
            snapshot.reason === 'conflict'
              ? 'newConflict'
              : snapshot.reason === 'uncertain'
                ? 'newUncertain'
                : 'newResumed',
          );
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
              if (!resolution.selected.includes(field)) continue;
              if (field === 'body') next.body = fields.body;
              else next[field] = fields[field];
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
    },
    [clear, fields],
  );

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

  async function submit(...[command, target]: SubmitArgs) {
    if (pending.current || suspension.current) return;
    if (command === 'session-check' && (loaded || newEditing)) return;
    if (command === 'create' && (!newEditing || !binding.current || loaded)) return;
    if (newEditing && command !== 'create') return;
    const publicationId = loaded?.id ?? publication?.id ?? publicationPage?.id;
    const unloadedOnly = [
      'publication',
      'unpublish-check',
      'unpublish',
      'return-check',
      'return',
      'repair-check',
    ];
    if (unloadedOnly.includes(command) && loaded) return;
    if (command === 'publish-check' && (!saved || loaded?.reviewState !== 'approved')) return;
    if ((command === 'update' || command === 'media') && inReview) return;
    const { slug } = fields;
    const { data: write, structure } = writeRequest(fields, loaded);
    let data: DraftRequest = command === 'session-check' ? { command } : write;
    if (
      command === 'get' ||
      command === 'repair-check' ||
      command === 'publish-check' ||
      command === 'publication' ||
      command === 'unpublish-check' ||
      command === 'return-check'
    ) {
      data = { command, slug };
    }
    if (command === 'publish') {
      if (!publishPlan || !confirmed || !saved) return;
      const { id, revision, round } = publishPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'unpublish') {
      if (!withdrawPlan || !confirmed) return;
      const { id, revision, publishedRevision, round } = withdrawPlan;
      data = { command, confirmed: true, id, revision, publishedRevision, round };
    }
    if (command === 'return') {
      if (!returnPlan || !confirmed) return;
      const { id, revision, round } = returnPlan;
      data = { command, confirmed: true, id, revision, round };
    }
    if (command === 'repair') {
      if (!repairPlan || !confirmed || loaded) return;
      data = { command, confirmed: true, ...repairPlan };
    }
    if (command === 'history') {
      if (!loaded) return;
      data = { command, id: loaded.id, revision: loaded.revision };
    }
    if (command === 'publication-history') {
      if (!publicationId || !binding.current || (target !== 0 && target !== publicationPage?.next))
        return;
      data = { command, id: publicationId, before: target };
    }
    if (command === 'preview' || command === 'submit' || command === 'decide') {
      if (
        !loaded ||
        (command === 'submit' && !canSubmit) ||
        (command === 'decide' && (!canDecide || !['approve', 'reject'].includes(target)))
      )
        return;
      const revision = { id: loaded.id, revision: loaded.revision, round: loaded.reviewRound };
      data =
        command === 'decide'
          ? { command, ...revision, decision: target }
          : { command, ...revision };
    }
    if (command === 'media') {
      if (!loaded) return;
      data = {
        command,
        id: loaded.id,
        revision: loaded.revision,
        round: loaded.reviewRound,
        after: target,
      };
    }
    if (command === 'compare' || command === 'restore') {
      if (
        !loaded ||
        (command === 'restore' && (!canRestore || target !== comparison?.previous.revision))
      )
        return;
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
          ...((loaded || newEditing || command === 'publication-history') && binding.current
            ? { 'X-NTC-Draft-Session': binding.current }
            : {}),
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
          !record(draft) ||
          !validBinding(draft.binding) ||
          response.headers.get('X-NTC-Draft-Session') !== draft.binding
        )
          throw new Error('binding_invalid');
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
          !returnPlan ||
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
          !safeInteger(draft.publishedRevision) ||
          draft.publishedRevision <= draft.revision ||
          draft.publishedRevision > 2147483647
        ) {
          throw new Error('withdraw_plan_invalid');
        }
        setWithdrawPlan({ ...draft, publishedRevision: draft.publishedRevision });
        setStatus('withdrawPlan');
        return;
      }
      if (command === 'unpublish') {
        if (
          !validPublication(draft, slug) ||
          !withdrawPlan ||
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
          !loaded ||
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
          !safeInteger(draft.publishedRevision) ||
          draft.publishedRevision <= draft.revision ||
          (command === 'publish' &&
            (!publishPlan ||
              draft.id !== publishPlan.id ||
              draft.revision !== publishPlan.revision ||
              draft.round !== publishPlan.round))
        ) {
          throw new Error('publication_invalid');
        }
        const receiptBinding = response.headers.get('X-NTC-Draft-Session');
        if (
          !validBinding(receiptBinding) ||
          (command === 'publish' && receiptBinding !== binding.current)
        )
          throw new Error('binding_invalid');
        binding.current = receiptBinding;
        setLoaded(null);
        setFields({ ...empty, slug });
        setPublication({ ...draft, publishedRevision: draft.publishedRevision });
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
        if (!loaded || !validMediaPage(draft, loaded, target)) throw new Error('media_invalid');
        setMediaPage(draft);
        setStatus('media');
        return;
      }
      if (command === 'publication-history') {
        if (
          response.headers.get('X-NTC-Draft-Session') !== binding.current ||
          !publicationId ||
          !validPublicationHistory(draft, publicationId, target)
        )
          throw new Error('publication_history_invalid');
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
        if (!loaded || !validComparison(draft, loaded, target))
          throw new Error('comparison_invalid');
        setComparison(draft);
        setLoaded(draft.current);
        setStatus('comparison');
        return;
      }
      if (command === 'decide') {
        const expected = target === 'approve' ? 'approved' : 'rejected';
        if (
          !record(draft) ||
          !loaded ||
          draft.id !== loaded.id ||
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
      if ((loaded || newEditing) && confirmedBinding !== binding.current)
        throw new Error('binding_changed');
      binding.current = confirmedBinding;
      if (
        command === 'repair' &&
        (!repairPlan ||
          draft.id !== repairPlan.id ||
          draft.slug !== slug ||
          draft.revision <= repairPlan.revision ||
          draft.reviewRound !== repairPlan.round ||
          draft.reviewState !== 'editing')
      ) {
        throw new Error('repair_invalid');
      }
      if (command === 'preview') {
        if (
          !loaded ||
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
        (!loaded ||
          draft.id !== loaded.id ||
          draft.revision <= loaded.revision ||
          !comparison ||
          !sameContent(draft, comparison.previous))
      ) {
        throw new Error('restore_invalid');
      }
      if (
        command === 'submit' &&
        (!loaded ||
          draft.id !== loaded.id ||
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
      const resultStatus: Partial<Record<SubmitArgs[0], EditorStatus>> = {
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
  const inReview = loaded?.reviewState === 'submitted' || loaded?.reviewState === 'approved';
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
  function insertMedia(item: MediaEntry) {
    if (
      busy ||
      inReview ||
      fields.body.length >= DRAFT_MAX_BLOCKS ||
      !mediaPage?.docs.includes(item)
    )
      return;
    const block: DraftBlock = { blockType: 'image', media: item.id, alt: item.alt, caption: '' };
    setFields((previous) => ({ ...previous, body: [...previous.body, block] }));
    setConfirmed(false);
    setSubmitConfirmed(false);
    setMediaPage(null);
    setStatus('mediaSelected');
  }

  const change =
    (field: Exclude<keyof EditorFields, 'body'>) =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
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
        <button type="button" onClick={clear}>
          Descartar edição local
        </button>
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
            <button
              type="button"
              disabled={busy || publicationPage.next === null}
              onClick={() => {
                if (publicationPage.next !== null) {
                  void submit('publication-history', publicationPage.next);
                }
              }}
            >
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
              onClick={() => {
                if (mediaPage.next !== null) void submit('media', mediaPage.next);
              }}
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
