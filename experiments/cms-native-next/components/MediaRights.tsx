'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import type { MediaRightsCommand, runMediaRights } from '../native-media-rights.mts';

type MediaRightsRecord = Extract<
  Awaited<ReturnType<typeof runMediaRights>>,
  { status: 200 }
>['body'];
type DisplayedMedia = MediaRightsRecord & { title: string; alt: string };
type FormStatus = 'initializing' | 'idle' | 'loading' | 'loaded' | 'decided' | 'invalid' | 'denied';

function validRecord(data: unknown, id: number): data is DisplayedMedia {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return false;
  return (
    'id' in data &&
    data.id === id &&
    'title' in data &&
    typeof data.title === 'string' &&
    'alt' in data &&
    typeof data.alt === 'string' &&
    'sha256' in data &&
    typeof data.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(data.sha256) &&
    'rights' in data &&
    (data.rights === 'authorized' || data.rights === 'restricted') &&
    'round' in data &&
    typeof data.round === 'number' &&
    Number.isSafeInteger(data.round) &&
    data.round >= 0 &&
    data.round <= 2147483647 &&
    'decisionAllowed' in data &&
    typeof data.decisionAllowed === 'boolean'
  );
}

export function MediaRights() {
  const [id, setId] = useState('');
  const [record, setRecord] = useState<DisplayedMedia | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [status, setStatus] = useState<FormStatus>('initializing');
  const pending = useRef<AbortController | null>(null);
  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setId('');
    setRecord(null);
    setConfirmed(false);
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

  async function submit(data: MediaRightsCommand) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setRecord(null);
    setConfirmed(false);
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/media/rights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        body: JSON.stringify(data),
        signal: controller.signal,
      });
      if (pending.current !== controller) return;
      if (response.status !== 200) throw new Error('rights_denied');
      const result: unknown = await response.json();
      if (pending.current !== controller) return;
      if (!validRecord(result, data.id)) throw new Error('rights_invalid');
      if (
        data.command === 'decide' &&
        (result.round !== data.round + 1 ||
          result.sha256 !== data.sha256 ||
          result.rights !== (data.decision === 'authorize' ? 'authorized' : 'restricted'))
      ) {
        throw new Error('decision_invalid');
      }
      setRecord(result);
      setStatus(data.command === 'get' ? 'loaded' : 'decided');
    } catch {
      if (pending.current === controller) {
        setId('');
        setStatus('denied');
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  function inspect(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(id);
    if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(target) || target > 2147483647) {
      setRecord(null);
      setStatus('invalid');
      return;
    }
    void submit({ command: 'get', id: target });
  }

  function decide(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record?.decisionAllowed || !confirmed) {
      return;
    }
    void submit({
      command: 'decide',
      id: record.id,
      sha256: record.sha256,
      round: record.round,
      decision: record.rights === 'restricted' ? 'authorize' : 'revoke',
      confirmed: true,
    });
  }

  const busy = ['initializing', 'loading'].includes(status);
  const available = record?.rights === 'authorized';
  return (
    <section className="ntc-records" aria-labelledby="ntc-media-rights-title">
      <h2 id="ntc-media-rights-title">Disponibilidade de imagens</h2>
      <p>Imagens válidas ficam disponíveis por padrão. A retirada manual é opcional.</p>
      <form method="post" onSubmit={inspect}>
        <fieldset className="ntc-draft-fields" disabled={busy}>
          <legend>Consultar mídia privada</legend>
          <label>
            ID da mídia
            <input
              inputMode="numeric"
              value={id}
              onChange={(event) => {
                setId(event.target.value);
                setRecord(null);
                setConfirmed(false);
                setStatus('idle');
              }}
              required
            />
          </label>
          <button type="submit">Consultar imagem</button>
        </fieldset>
      </form>
      {record && (
        <div data-ntc-media-rights-record>
          <p>{record.title}</p>
          <p>{record.alt}</p>
          <p style={{ overflowWrap: 'anywhere' }}>SHA-256: {record.sha256}</p>
          <p>Alterações de disponibilidade: {record.round}</p>
          <p>{available ? 'Disponível na biblioteca' : 'Retirada da biblioteca'}</p>
          {record.decisionAllowed ? (
            <form method="post" onSubmit={decide}>
              <fieldset className="ntc-draft-fields" disabled={busy}>
                <legend>Alterar disponibilidade da mídia</legend>
                <p>A retirada impede novas referências. Não exclui o arquivo armazenado.</p>
                <label>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    required
                  />
                  Confirmo a alteração da disponibilidade desta imagem.
                </label>
                <button type="submit" disabled={!confirmed}>
                  {available ? 'Retirar da biblioteca' : 'Restaurar na biblioteca'}
                </button>
              </fieldset>
            </form>
          ) : (
            <p>Decisão indisponível para esta conta.</p>
          )}
        </div>
      )}
      <div className="ntc-records-controls">
        <button type="button" onClick={clear}>
          Limpar consulta de mídia
        </button>
      </div>
      <p role="status" data-ntc-media-rights-status>
        {status === 'initializing' && 'Preparando consulta…'}
        {status === 'idle' && 'Informe o ID da imagem privada.'}
        {status === 'loading' && 'Consultando…'}
        {status === 'loaded' && 'Registro consultado.'}
        {status === 'decided' && 'Disponibilidade atualizada.'}
        {status === 'invalid' && 'Identificador inválido.'}
        {status === 'denied' && 'Alteração de mídia não confirmada. Consulte novamente.'}
      </p>
    </section>
  );
}
