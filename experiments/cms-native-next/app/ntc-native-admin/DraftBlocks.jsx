'use client';

import { useLayoutEffect, useRef } from 'react';
import { DRAFT_MAX_BLOCKS } from '../../native-draft-structure-contract.mjs';

const formats = [
  ['plain', 'Normal'],
  ['strong', 'Negrito'],
  ['emphasis', 'Itálico'],
  ['both', 'Negrito e itálico'],
];
const labels = {
  paragraph: 'Parágrafo',
  heading: 'Título de seção',
  list: 'Lista',
  image: 'Imagem existente',
};
const emptyRun = () => ({ text: '', format: 'plain', href: '' });

function newBlock(type) {
  switch (type) {
    case 'paragraph':
      return { blockType: type, runs: [emptyRun()] };
    case 'heading':
      return { blockType: type, text: '', level: 'h2' };
    case 'list':
      return { blockType: type, style: 'unordered', items: [{ runs: [emptyRun()] }] };
    case 'image':
      return { blockType: type, media: '', alt: '', caption: '' };
  }
}

function replaceAt(items, index, value) {
  return items.map((item, position) => (position === index ? value : item));
}

function RunFields({ runs, onChange, prefix }) {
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
              onChange={(event) =>
                onChange(replaceAt(runs, index, { ...run, format: event.target.value }))
              }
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

export function DraftBlocks({ body, onChange }) {
  const root = useRef(null);
  const focusIndex = useRef(null);

  useLayoutEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const target = root.current?.querySelector('[data-ntc-draft-block="' + index + '"]');
    const fallback = root.current?.querySelector('[data-ntc-draft-add] button:not([disabled])');
    (target ?? fallback)?.focus();
  }, [body]);

  function changeOrder(next, index) {
    focusIndex.current = index;
    onChange(next);
  }

  function move(index, offset) {
    const next = [...body];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    changeOrder(next, index + offset);
  }

  return (
    <div ref={root} className="ntc-draft-runs">
      <h3>Conteúdo estruturado</h3>
      <p>Adicione até {DRAFT_MAX_BLOCKS} blocos. Imagens devem existir no catálogo autorizado do responsável.</p>
      {body.map((block, index) => {
        const change = (fields) => onChange(replaceAt(body, index, { ...block, ...fields }));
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
                onChange={(runs) => change({ runs })}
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
                    onChange={(event) => change({ text: event.target.value })}
                  />
                </label>
                <label>
                  Nível do título
                  <select
                    value={block.level}
                    onChange={(event) => change({ level: event.target.value })}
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
                    onChange={(event) => change({ style: event.target.value })}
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
                        change({ items: replaceAt(block.items, itemIndex, { runs }) })
                      }
                      prefix={'do item ' + (itemIndex + 1)}
                    />
                    <button
                      type="button"
                      disabled={block.items.length === 1}
                      onClick={() =>
                        change({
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
                  onClick={() => change({ items: [...block.items, { runs: [emptyRun()] }] })}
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
                      change({ media: event.target.value ? Number(event.target.value) : '' })
                    }
                  />
                </label>
                <label>
                  Texto alternativo
                  <input
                    value={block.alt}
                    maxLength={500}
                    required
                    onChange={(event) => change({ alt: event.target.value })}
                  />
                </label>
                <label>
                  Legenda
                  <input
                    value={block.caption}
                    maxLength={1000}
                    onChange={(event) => change({ caption: event.target.value })}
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
        {Object.entries(labels).map(([type, label]) => (
          <button
            key={type}
            type="button"
            disabled={body.length >= DRAFT_MAX_BLOCKS}
            onClick={() => changeOrder([...body, newBlock(type)], body.length)}
          >
            Adicionar {label.toLowerCase()}
          </button>
        ))}
      </div>
    </div>
  );
}
