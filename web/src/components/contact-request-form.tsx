'use client';

import DraftForm from './draft-form';
import { useState, useRef, useEffect, type FormEvent } from 'react';
import { contactFormProfile } from '@/lib/contact-form-profile';
import { buildEmailDraft, validContactPhone, type EmailDraft } from '@/lib/email-draft';
import { institution } from '@/lib/institutional-content';
import styles from './contact-request-form.module.css';

/** O envio real sempre ocorre fora do site, com confirmação explícita no cliente de e-mail. */
export default function ContactRequestForm({ sourceSlug }: { sourceSlug: string }) {
  const profile = contactFormProfile(sourceSlug);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [testType, setTestType] = useState('');
  const [samples, setSamples] = useState('');
  const [conditions, setConditions] = useState('');
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');

  const confirmation = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (draft) confirmation.current?.focus();
  }, [draft]);

  function clearPrepared() {
    setDraft(null);
    setError('');
    setCopyStatus('');
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((phone.trim() || profile.phoneRequired) && !validContactPhone(phone)) {
      event.currentTarget.querySelector<HTMLInputElement>('input[name="phone"]')?.focus();
      setError(
        'Informe um telefone válido com DDD (10 ou 11 dígitos, com código do país quando aplicável).',
      );
      return;
    }

    const prepared = buildEmailDraft({
      name,
      email,
      phone,
      message,
      subject: subject.trim() || profile.subject,
      context: profile.context,
      testType: profile.technicalDetails ? testType : '',
      samples: profile.technicalDetails ? samples : '',
      conditions: profile.technicalDetails ? conditions : '',
    });
    setError('');
    setCopyStatus('');
    setDraft(prepared);

    // A interação do usuário abre um rascunho; nenhuma solicitação é enviada pelo site.
    try {
      window.location.assign(prepared.href);
    } catch {
      setCopyStatus(
        'O aplicativo de e-mail não pôde ser aberto. Utilize a opção de copiar a mensagem abaixo.',
      );
    }
  }

  async function copyPrepared() {
    if (!draft) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Área de transferência indisponível');
      await navigator.clipboard.writeText(draft.copyText);
      setCopyStatus(
        'Mensagem copiada. Cole o texto em seu aplicativo de e-mail e envie para o NTC.',
      );
    } catch {
      setCopyStatus(
        'Não foi possível copiar automaticamente. Selecione o texto abaixo para copiar manualmente.',
      );
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="contact-request-title">
      <div className={styles.heading}>
        <span className="eyebrow">Atendimento técnico</span>
        <h2 id="contact-request-title">Fale com o NTC</h2>
        <p>
          {profile.context
            ? 'Descreva sua solicitação para ' +
              profile.context +
              '. Os dados serão preparados para o seu e-mail.'
            : 'Descreva sua necessidade de ensaio, fabricação ou pesquisa. Este formulário prepara uma mensagem para o e-mail institucional.'}
        </p>
        {profile.technicalDetails && (
          <p className={styles.instructions} id="technical-form-help">
            Informe o tipo de ensaio, o tipo e número de amostras e eventuais condições
            particulares. Os campos técnicos adicionais são opcionais e ajudam a organizar o pedido.
          </p>
        )}
      </div>
      <DraftForm className={styles.form} onSubmit={onSubmit}>
        <label>
          Nome <span aria-hidden="true">*</span>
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
          E-mail <span aria-hidden="true">*</span>
          <input
            name="email"
            type="email"
            autoComplete="email"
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
          Telefone {profile.phoneRequired && <span aria-hidden="true">*</span>}
          <input
            name="phone"
            autoComplete="tel"
            type="tel"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              clearPrepared();
            }}
            required={profile.phoneRequired}
            aria-invalid={error ? true : undefined}
            aria-describedby={
              error ? 'contact-phone-help contact-phone-error' : 'contact-phone-help'
            }
            maxLength={40}
          />
          <small className={styles.help} id="contact-phone-help">
            {profile.phoneRequired
              ? 'Obrigatório para Ensaios Mecânicos; inclua o DDD.'
              : 'Opcional; se informar, inclua o DDD.'}
          </small>
        </label>
        {profile.showSubject && (
          <label>
            Assunto
            <input
              name="subject"
              value={subject}
              onChange={(event) => {
                setSubject(event.target.value);
                clearPrepared();
              }}
              maxLength={160}
            />
          </label>
        )}
        {profile.technicalDetails && (
          <>
            <label>
              Tipo de ensaio (opcional)
              <input
                name="testType"
                value={testType}
                onChange={(event) => {
                  setTestType(event.target.value);
                  clearPrepared();
                }}
                maxLength={120}
              />
            </label>
            <label>
              Tipo e número de amostras (opcional)
              <input
                name="samples"
                value={samples}
                onChange={(event) => {
                  setSamples(event.target.value);
                  clearPrepared();
                }}
                maxLength={160}
              />
            </label>
            <label className={styles.full}>
              Condições particulares (opcional)
              <textarea
                name="conditions"
                rows={3}
                value={conditions}
                onChange={(event) => {
                  setConditions(event.target.value);
                  clearPrepared();
                }}
                maxLength={600}
              />
            </label>
          </>
        )}
        <label className={styles.full}>
          Mensagem {profile.messageRequired && <span aria-hidden="true">*</span>}
          <textarea
            name="message"
            rows={5}
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              clearPrepared();
            }}
            required={profile.messageRequired}
            minLength={profile.messageRequired ? 10 : undefined}
            maxLength={3500}
          />
        </label>
        {error && (
          <p id="contact-phone-error" className={styles.validation} role="alert">
            {error}
          </p>
        )}
        <div className={styles.bottom}>
          <p>
            Ao clicar, seu aplicativo de e-mail poderá abrir com a mensagem preenchida.{' '}
            <strong>O envio só acontece após sua confirmação no e-mail.</strong> O site não recebe
            nem armazena a solicitação. Caso nenhum aplicativo abra, copie a mensagem preparada. O
            destinatário será <a href={'mailto:' + institution.email}>{institution.email}</a>.
          </p>
          <button className="button" type="submit">
            Preparar e-mail <span aria-hidden="true">→</span>
          </button>
        </div>
      </DraftForm>
      {draft && (
        <section className={styles.prepared} aria-labelledby="prepared-email-title">
          <h3 ref={confirmation} tabIndex={-1} id="prepared-email-title">
            Mensagem preparada — ainda não enviada
          </h3>
          <p>
            Confirme o envio no seu aplicativo de e-mail. Se ele não abrir, use o link abaixo ou
            copie os dados para uma mensagem manual.
          </p>
          <p>
            <strong>Para:</strong> {draft.to}
          </p>
          <p>
            <strong>Assunto:</strong> {draft.subject}
          </p>
          <label htmlFor="prepared-email-text">Mensagem para copiar</label>
          <textarea
            id="prepared-email-text"
            className={styles.preview}
            readOnly
            rows={10}
            value={draft.copyText}
            onFocus={(event) => event.currentTarget.select()}
          />
          <div className={styles.actions}>
            <a className="button" href={draft.href}>
              Abrir aplicativo de e-mail →
            </a>
            <button className={styles.copyButton} type="button" onClick={copyPrepared}>
              Copiar mensagem
            </button>
          </div>
          {copyStatus && <p role="status">{copyStatus}</p>}
        </section>
      )}
    </section>
  );
}
