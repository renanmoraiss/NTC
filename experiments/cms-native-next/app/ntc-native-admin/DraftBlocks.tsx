'use client';

import { useLayoutEffect, useRef } from 'react';
import { DRAFT_MAX_BLOCKS, type DraftRun } from '../../native-draft-structure-contract.mts';
import { blockTypes, emptyRun, newBlock, replaceAt, moveBlock, isChoice, runFormats, headingLevels, listStyles, type EditableBlock, type BlockType } from './draft-block-fields.mts';

const formats = [
  ['plain', 'Normal'],
  ['strong', 'Negrito'],
  ['emphasis', 'Itálico'],
  ['both', 'Negrito e itálico'],
] as const satisfies readonly (readonly [DraftRun['format'], string])[];
const labels: Record<BlockType, string> = {
  paragraph: 'Parágrafo',
  heading: 'Título de seção',
  list: 'Lista',
  image: 'Imagem existente',
};
type RunFieldsProps = { runs: DraftRun[]; onChange: (runs: DraftRun[]) => void; prefix: string };

function RunFields({ runs, onChange, prefix }: RunFieldsProps) {
  return (
    <div className="ntc-draft-runs">
      {runs.map((run, index) => (
        <fieldset key={index} className="ntc-draft-fields">
          <legend>Trecho {index + 1}</legend>
          <label>
            Texto {prefix} — trecho {index + 1}
            <textarea
              value={run.text}
              maxLength={600}
              rows={2}
              required
              onChange={(event) =>
                onChange(replaceAt(runs, index, { ...run, text: event.target.value }))
              }
            />
          </label>
          <label>
            Formatação
            <select
              value={run.format}
              onChange={(event) => {
                const format = event.target.value;
                if (isChoice(format, runFormats)) onChange(replaceAt(runs, index, { ...run, format }));
              }}
            >
              {formats.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Link opcional (caminho local ou HTTPS)
            <input
              value={run.href}
              maxLength={2048}
              onChange={(event) =>
                onChange(replaceAt(runs, index, { ...run, href: event.target.value }))
              }
            />
          </label>
          <button
            type="button"
            disabled={runs.length === 1}
            onClick={() => onChange(runs.filter((_, position) => index !== position))}
          >
            Remover trecho
          </button>
        </fieldset>
      ))}
      <button
        type="button"
        disabled={runs.length >= 8}
        onClick={() => onChange([...runs, emptyRun()])}
      >
        Adicionar trecho
      </button>
    </div>
  );
}

type DraftBlocksProps = { body: EditableBlock[]; onChange: (body: EditableBlock[]) => void };

export function DraftBlocks({ body, onChange }: DraftBlocksProps) {
  const root = useRef<HTMLDivElement | null>(null);
  const focusIndex = useRef<number | null>(null);

  useLayoutEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const target = root.current?.querySelector<HTMLElement>('[data-ntc-draft-block="' + index + '"]');
    const fallback = root.current?.querySelector<HTMLElement>('[data-ntc-draft-add] button:not([disabled])');
    (target ?? fallback)?.focus();
  }, [body]);

  function changeOrder(next: EditableBlock[], index: number) {
    focusIndex.current = index;
    onChange(next);
  }

  function move(index: number, offset: -1 | 1) {
    const next = moveBlock(body, index, offset);
    if (next) changeOrder(next, index + offset);
  }

  return (
    <div ref={root} className="ntc-draft-runs">
      <h3>Conteúdo estruturado</h3>
      <p>Adicione até {DRAFT_MAX_BLOCKS} blocos. Imagens devem existir no catálogo autorizado do responsável.</p>
      {body.map((block, index) => {
        const change = (next: EditableBlock) => onChange(replaceAt(body, index, next));
        return (
          <fieldset
            key={index}
            className="ntc-draft-fields"
            data-ntc-draft-block={index}
            tabIndex={-1}
          >
            <legend>
              Bloco {index + 1} — {labels[block.blockType]}
            </legend>
            {block.blockType === 'paragraph' && (
              <RunFields
                runs={block.runs}
                onChange={(runs) => change({ ...block, runs })}
                prefix={'do bloco ' + (index + 1)}
              />
            )}
            {block.blockType === 'heading' && (
              <>
                <label>
                  Título do bloco {index + 1}
                  <input
                    value={block.text}
                    maxLength={300}
                    required
                    onChange={(event) => change({ ...block, text: event.target.value })}
                  />
                </label>
                <label>
                  Nível do título
                  <select
                    value={block.level}
                    onChange={(event) => {
                      const level = event.target.value;
                      if (isChoice(level, headingLevels)) change({ ...block, level });
                    }}
                  >
                    <option value="h2">H2</option>
                    <option value="h3">H3</option>
                    <option value="h4">H4</option>
                  </select>
                </label>
              </>
            )}
            {block.blockType === 'list' && (
              <>
                <label>
                  Tipo de lista
                  <select
                    value={block.style}
                    onChange={(event) => {
                      const style = event.target.value;
                      if (isChoice(style, listStyles)) change({ ...block, style });
                    }}
                  >
                    <option value="unordered">Marcadores</option>
                    <option value="ordered">Numeração</option>
                  </select>
                </label>
                {block.items.map((item, itemIndex) => (
                  <fieldset key={itemIndex} className="ntc-draft-fields">
                    <legend>Item {itemIndex + 1}</legend>
                    <RunFields
                      runs={item.runs}
                      onChange={(runs) =>
                        change({ ...block, items: replaceAt(block.items, itemIndex, { runs }) })
                      }
                      prefix={'do item ' + (itemIndex + 1)}
                    />
                    <button
                      type="button"
                      disabled={block.items.length === 1}
                      onClick={() =>
                        change({
                          ...block,
                          items: block.items.filter((_, position) => position !== itemIndex),
                        })
                      }
                    >
                      Remover item
                    </button>
                  </fieldset>
                ))}
                <button
                  type="button"
                  disabled={block.items.length >= 8}
                  onClick={() => change({ ...block, items: [...block.items, { runs: [emptyRun()] }] })}
                >
                  Adicionar item
                </button>
              </>
            )}
            {block.blockType === 'image' && (
              <>
                <label>
                  ID da mídia
                  <input
                    type="number"
                    min={1}
                    max={2147483647}
                    step={1}
                    value={block.media}
                    required
                    onChange={(event) =>
                      change({ ...block, media: event.target.value ? Number(event.target.value) : '' })
                    }
                  />
                </label>
                <label>
                  Texto alternativo
                  <input
                    value={block.alt}
                    maxLength={500}
                    required
                    onChange={(event) => change({ ...block, alt: event.target.value })}
                  />
                </label>
                <label>
                  Legenda
                  <input
                    value={block.caption}
                    maxLength={1000}
                    onChange={(event) => change({ ...block, caption: event.target.value })}
                  />
                </label>
              </>
            )}
            <div className="ntc-records-controls">
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>
                Subir bloco
              </button>
              <button
                type="button"
                disabled={index === body.length - 1}
                onClick={() => move(index, 1)}
              >
                Descer bloco
              </button>
              <button
                type="button"
                onClick={() =>
                  changeOrder(
                    body.filter((_, position) => position !== index),
                    Math.min(index, body.length - 2),
                  )
                }
              >
                Remover bloco
              </button>
            </div>
          </fieldset>
        );
      })}
      <div className="ntc-records-controls" data-ntc-draft-add>
        {blockTypes.map((type) => (
          <button
            key={type}
            type="button"
            disabled={body.length >= DRAFT_MAX_BLOCKS}
            onClick={() => changeOrder([...body, newBlock(type)], body.length)}
          >
            Adicionar {labels[type].toLowerCase()}
          </button>
        ))}
      </div>
    </div>
  );
}
