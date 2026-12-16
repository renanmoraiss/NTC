'use client';

import type { ReactNode } from 'react';
import type { DraftBlock, DraftRun } from '../../native-draft-structure-contract.mts';
import type { EditableBlock } from './draft-block-fields.mts';
import { fieldsFromDraft, type Draft, type DraftFields, type Comparison } from './draft-editor-contract.mts';
import { conflictFields, isFrozenDraft, type ConflictField } from './draft-conflict.mts';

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

export function DraftComparison({ comparison }: { comparison: Comparison }) {
  const { previous, current } = comparison;
  const rows = [
    ['title', 'Título'],
    ['summary', 'Resumo'],
    ['body', 'Blocos de conteúdo'],
    ['categories', 'Categorias (IDs)'],
  ] as const;
  function value(document: Draft, field: (typeof rows)[number][0]): ReactNode {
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

export function DraftPreview({ draft }: { draft: Draft }) {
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

type LocalConflictProps = {
  base: Draft;
  local: DraftFields;
  current: Draft;
  selected: ConflictField[];
  onSelect: (field: ConflictField, checked: boolean) => void;
};

export function LocalConflict({ base, local, current, selected, onSelect }: LocalConflictProps) {
  const original = fieldsFromDraft(base);
  const remote = fieldsFromDraft(current);
  const frozen = isFrozenDraft(current);
  const display = (data: DraftFields, field: ConflictField): ReactNode =>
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

