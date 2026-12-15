'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const maxBytes = 5 * 1024 * 1024;

function validReceipt(data) {
  return (
    Number.isSafeInteger(data?.id) &&
    data.id > 0 &&
    data.status === 'published' &&
    data.rights === 'authorized' &&
    data.mimeType === 'image/png' &&
    Number.isSafeInteger(data.size) &&
    data.size > 0 &&
    data.size <= maxBytes &&
    /^[a-f0-9]{64}$/.test(data.sha256)
  );
}

export function PrivateMediaUpload() {
  const form = useRef(null);
  const pending = useRef(null);
  const [status, setStatus] = useState('initializing');
  const [receipt, setReceipt] = useState(null);
  const clear = useCallback(() => {
    pending.current?.abort();
    pending.current = null;
    form.current?.reset();
    setReceipt(null);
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

  async function submit(event) {
    event.preventDefault();
    if (pending.current) return;
    setReceipt(null);
    const data = new FormData(event.currentTarget);
    const file = data.get('image');
    const title = data.get('title')?.trim();
    const alt = data.get('alt')?.trim();
    if (!(file instanceof File) || file.size === 0 || file.size > maxBytes || !title || !alt) {
      setStatus('invalid');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setStatus('loading');
    try {
      const response = await fetch('/api/ntc/admin/media/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-NTC-Media-Title': encodeURIComponent(title),
          'X-NTC-Media-Alt': encodeURIComponent(alt),
        },
        body: file,
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (pending.current !== controller) return;
      if ([400, 413, 415].includes(response.status)) {
        setStatus('invalid');
        return;
      }
      if (response.status === 409) {
        setStatus('conflict');
        return;
      }
      if (response.status === 429) {
        setStatus('limited');
        return;
      }
      if (![200, 201].includes(response.status)) throw new Error('upload_denied');
      const result = await response.json();
      if (pending.current !== controller) return;
      if (!validReceipt(result)) throw new Error('upload_invalid');
      setReceipt(result);
      setStatus(response.status === 201 ? 'saved' : 'repeated');
    } catch {
      if (pending.current === controller) setStatus('denied');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        form.current?.reset();
      }
    }
  }

  return (
    <section className="ntc-records" aria-labelledby="ntc-private-upload-title">
      <h2 id="ntc-private-upload-title">Enviar imagem privada</h2>
      <p>JPEG, PNG ou WebP, até 5 MiB. Imagens válidas ficam disponíveis na biblioteca.</p>
      <form ref={form} method="post" onSubmit={submit}>
        <fieldset
          className="ntc-draft-fields"
          disabled={status === 'initializing' || status === 'loading'}
        >
          <legend>Nova imagem privada</legend>
          <label>
            Título da imagem privada
            <input name="title" maxLength={300} required />
          </label>
          <label>
            Texto alternativo da imagem privada
            <input name="alt" maxLength={500} required />
          </label>
          <label>
            Arquivo de imagem privada
            <input name="image" type="file" accept="image/jpeg,image/png,image/webp" required />
          </label>
          <button type="submit">Enviar para armazenamento privado</button>
        </fieldset>
        <div className="ntc-records-controls">
          <button type="button" onClick={clear}>
            Limpar envio de imagem
          </button>
        </div>
      </form>
      {receipt && (
        <p data-ntc-media-receipt>
          Imagem {receipt.id} disponível para utilização editorial. Arquivo armazenado em privado.
        </p>
      )}
      <p role="status" data-ntc-media-upload-status>
        {status === 'initializing' && 'Preparando formulário…'}
        {status === 'idle' && 'Selecione a imagem e informe os metadados.'}
        {status === 'loading' && 'Processando imagem…'}
        {status === 'saved' && 'Imagem privada armazenada.'}
        {status === 'repeated' && 'Imagem privada já registrada.'}
        {status === 'invalid' && 'Confira os campos, o formato e os limites da imagem.'}
        {status === 'conflict' && 'Cota excedida ou registro incompatível.'}
        {status === 'limited' && 'Limite temporário de envios atingido.'}
        {status === 'denied' && 'Envio não confirmado. Confira a sessão antes de repetir.'}
      </p>
    </section>
  );
}
