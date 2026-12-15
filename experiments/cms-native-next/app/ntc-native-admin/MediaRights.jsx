'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

function validRecord(data, id) {
  return (
    data?.id === id &&
    typeof data.title === 'string' &&
    typeof data.alt === 'string' &&
    typeof data.sha256 === 'string' &&
    /^[a-f0-9]{64}$/.test(data.sha256) &&
    ['authorized', 'restricted'].includes(data.rights) &&
    Number.isSafeInteger(data.round) &&
    data.round >= 0 &&
    data.round <= 2147483647 &&
    typeof data.decisionAllowed === 'boolean'
  );
}

export function MediaRights() {
  const [id, setId] = useState('');
  const [record, setRecord] = useState(null);
  const [evidence, setEvidence] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [status, setStatus] = useState('initializing');
  const pending = useRef(null);
  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    setId('');
    setRecord(null);
    setEvidence('');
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

  async function submit(data) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setRecord(null);
    setEvidence('');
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
      const result = await response.json();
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

  function inspect(event) {
    event.preventDefault();
    const target = Number(id);
    if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(target) || target > 2147483647) {
      setRecord(null);
      setStatus('invalid');
      return;
    }
    void submit({ command: 'get', id: target });
  }

  function decide(event) {
    event.preventDefault();
    if (
      !record?.decisionAllowed ||
      !confirmed ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{2,119}$/.test(evidence)
    ) {
      return;
    }
    void submit({
      command: 'decide',
      id: record.id,
      sha256: record.sha256,
      round: record.round,
      decision: record.rights === 'restricted' ? 'authorize' : 'revoke',
      evidence,
      confirmed: true,
    });
  }

  const busy = ['initializing', 'loading'].includes(status);
  return (
    <section className="ntc-records" aria-labelledby="ntc-media-rights-title">
      <h2 id="ntc-media-rights-title">Direitos de utilização de imagens</h2>
      <p>Consulte pelo ID do recibo. A decisão não publica arquivos no site.</p>
      <form method="post" onSubmit={inspect}>
        <fieldset className="ntc-draft-fields" disabled={busy}>
          <legend>Consultar mídia privada</legend>
          <label>
            ID da mídia para revisão
            <input
              inputMode="numeric"
              value={id}
              onChange={(event) => {
                setId(event.target.value);
                setRecord(null);
                setEvidence('');
                setConfirmed(false);
                setStatus('idle');
              }}
              required
            />
          </label>
          <button type="submit">Consultar direitos da imagem</button>
        </fieldset>
      </form>
      {record && (
        <div data-ntc-media-rights-record>
          <p>{record.title}</p>
          <p>{record.alt}</p>
          <p style={{ overflowWrap: 'anywhere' }}>SHA-256: {record.sha256}</p>
          <p>Revisão de direitos: {record.round}</p>
          <p>{record.rights === 'authorized' ? 'Utilização autorizada' : 'Utilização restrita'}</p>
          {record.decisionAllowed ? (
            <form method="post" onSubmit={decide}>
              <fieldset className="ntc-draft-fields" disabled={busy}>
                <legend>Decisão independente sobre direitos</legend>
                <p>Verifique a documentação institucional e sua correspondência com o digest.</p>
                <label>
                  Referência documental
                  <input
                    value={evidence}
                    onChange={(event) => setEvidence(event.target.value)}
                    minLength={3}
                    maxLength={120}
                    required
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    required
                  />
                  Confirmo a verificação documental para esta decisão.
                </label>
                <button type="submit" disabled={!confirmed || evidence.length < 3}>
                  {record.rights === 'restricted' ? 'Autorizar utilização' : 'Revogar autorização'}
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
          Limpar revisão de mídia
        </button>
      </div>
      <p role="status" data-ntc-media-rights-status>
        {status === 'initializing' && 'Preparando consulta…'}
        {status === 'idle' && 'Informe o ID da imagem privada.'}
        {status === 'loading' && 'Consultando…'}
        {status === 'loaded' && 'Registro consultado.'}
        {status === 'decided' && 'Decisão de direitos registrada.'}
        {status === 'invalid' && 'Identificador inválido.'}
        {status === 'denied' && 'Operação de direitos não confirmada. Consulte novamente.'}
      </p>
    </section>
  );
}
