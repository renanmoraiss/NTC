'use client';

import DraftForm from './draft-form';
import { useState, type FormEvent } from 'react';
import { buildEmailDraft } from '@/lib/email-draft';
import { institution, verifiedWhatsApp, whatsappHref } from '@/lib/institutional-content';
import {
  buildServiceRequestMessage,
  buildServiceWhatsAppHref,
  serviceOptions,
  type ServiceRequestInput,
} from '@/lib/service-request';
import styles from './service-request-form.module.css';

type PreparedRequest = {
  href: string;
  text: string;
  channel: 'whatsapp' | 'email';
};

const isWhatsAppAvailable = Boolean(whatsappHref(verifiedWhatsApp));

export default function ServiceRequestForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [service, setService] = useState('');
  const [details, setDetails] = useState('');
  const [prepared, setPrepared] = useState<PreparedRequest | null>(null);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  function clearPrepared() {
    setPrepared(null);
    setError('');
    setCopyStatus('');
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() || !service.trim() || details.trim().length < 10) {
      setError(
        'Informe seu nome, o serviço desejado e uma descrição com pelo menos 10 caracteres.',
      );
      return;
    }

    const input: ServiceRequestInput = { name, email, organization, service, details };
    const whatsapp = buildServiceWhatsAppHref(verifiedWhatsApp, input);
    const fallback = buildEmailDraft({
      name,
      email,
      phone: '',
      subject: 'Solicitação de serviços — ' + service,
      context: service,
      message:
        'Empresa/instituição: ' +
        (organization.trim() || 'Não informada') +
        '\n\n' +
        details.trim(),
    });
    const request: PreparedRequest = whatsapp
      ? { href: whatsapp, text: buildServiceRequestMessage(input), channel: 'whatsapp' }
      : { href: fallback.href, text: fallback.copyText, channel: 'email' };

    setPrepared(request);
    setError('');
    setCopyStatus('');
    // O contato é aberto somente pelo clique do visitante; o envio requer ação no aplicativo.
    try {
      window.location.assign(request.href);
    } catch {
      setCopyStatus('Não foi possível abrir o aplicativo. Copie a mensagem preparada abaixo.');
    }
  }

  async function copyPrepared() {
    if (!prepared) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard indisponível');
      await navigator.clipboard.writeText(prepared.text);
      setCopyStatus('Mensagem copiada. Cole no aplicativo e confirme o envio.');
    } catch {
      setCopyStatus('Selecione e copie manualmente o texto da mensagem abaixo.');
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="service-request-heading">
      <div className={styles.heading}>
        <span className={styles.eyebrow}>Solicitação inicial</span>
        <h2 id="service-request-heading">Conte o que você precisa</h2>
        <p>
          Preencha os dados abaixo para apresentar sua demanda. Nossa equipe avaliará a viabilidade,
          os prazos e o orçamento antes da contratação.
        </p>
      </div>
      <DraftForm className={styles.form} onSubmit={onSubmit}>
        <label>
          Nome completo <span aria-hidden="true">*</span>
          <input
            name="name"
            autoComplete="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearPrepared();
            }}
            required
            maxLength={120}
          />
        </label>
        <label>
          E-mail para contato <span aria-hidden="true">*</span>
          <input
            name="email"
            autoComplete="email"
            type="email"
            value={email}
            onChange={(event) => {
              setEmail(event.target.value);
              clearPrepared();
            }}
            required
            maxLength={160}
          />
        </label>
        <label>
          Empresa ou instituição (opcional)
          <input
            name="organization"
            autoComplete="organization"
            value={organization}
            onChange={(event) => {
              setOrganization(event.target.value);
              clearPrepared();
            }}
            maxLength={160}
          />
        </label>
        <label>
          Serviço desejado <span aria-hidden="true">*</span>
          <select
            name="service"
            value={service}
            onChange={(event) => {
              setService(event.target.value);
              clearPrepared();
            }}
            required
          >
            <option value="">Selecione uma opção</option>
            {serviceOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.full}>
          Descreva sua necessidade <span aria-hidden="true">*</span>
          <textarea
            name="details"
            rows={4}
            value={details}
            onChange={(event) => {
              setDetails(event.target.value);
              clearPrepared();
            }}
            placeholder="Informe o material ou componente, o objetivo do serviço e, se souber, a quantidade de amostras ou o método desejado."
            required
            minLength={10}
            maxLength={2500}
          />
        </label>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
        <div className={styles.actions}>
          <p className={styles.disclaimer}>
            {isWhatsAppAvailable
              ? 'Ao continuar, o WhatsApp será aberto com sua mensagem. O envio só acontece quando você confirmar no aplicativo.'
              : 'Ao continuar, seu aplicativo de e-mail poderá abrir com a solicitação preenchida. O envio só acontece quando você confirmar.'}{' '}
            O site não recebe nem armazena os dados deste formulário.
          </p>
          <button className={styles.submit} type="submit">
            {isWhatsAppAvailable ? 'Continuar no WhatsApp' : 'Preparar e-mail de solicitação'}
            <span aria-hidden="true"> →</span>
          </button>
        </div>
      </DraftForm>
      {prepared && (
        <div className={styles.prepared} role="status">
          <h3>Solicitação preparada — ainda não enviada</h3>
          <p>
            {prepared.channel === 'whatsapp'
              ? 'Confirme o envio no WhatsApp. Se o aplicativo não abrir, copie a mensagem abaixo.'
              : 'Confirme o envio no seu aplicativo de e-mail para ' +
                institution.email +
                '. Se ele não abrir, copie a mensagem abaixo.'}
          </p>
          <label htmlFor="service-prepared-text">Mensagem para copiar</label>
          <textarea id="service-prepared-text" readOnly rows={8} value={prepared.text} />
          <div className={styles.preparedActions}>
            <a
              href={prepared.href}
              target={prepared.channel === 'whatsapp' ? '_blank' : undefined}
              rel={prepared.channel === 'whatsapp' ? 'noopener noreferrer' : undefined}
            >
              {prepared.channel === 'whatsapp' ? 'Abrir WhatsApp' : 'Abrir aplicativo de e-mail'}
            </a>
            <button type="button" onClick={copyPrepared}>
              Copiar mensagem
            </button>
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </div>
      )}
    </section>
  );
}
