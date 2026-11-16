'use client';

import { useState, type FormEvent } from 'react';
import { institution } from '@/lib/institutional-content';
import styles from './contact-request-form.module.css';

/** Sem backend homologado, a mensagem é preparada no cliente para envio pelo e-mail do visitante. */
export default function ContactRequestForm({
  subject = 'Contato pelo site do NTC',
}: {
  subject?: string;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const body = [
      `Nome: ${name.trim()}`,
      `E-mail: ${email.trim()}`,
      `Telefone: ${phone.trim() || 'Não informado'}`,
      '',
      message.trim(),
    ].join('\n');
    const href = `mailto:${institution.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    // O visitante continua responsável por confirmar o envio no aplicativo de e-mail.
    window.location.assign(href);
  }

  return (
    <section className={styles.panel} aria-labelledby="contact-request-title">
      <div className={styles.heading}>
        <span className="eyebrow">Atendimento técnico</span>
        <h2 id="contact-request-title">Fale com o NTC</h2>
        <p>
          Descreva sua necessidade de ensaio, fabricação ou pesquisa. Este formulário prepara uma
          mensagem para o e-mail institucional.
        </p>
      </div>
      <form className={styles.form} onSubmit={onSubmit}>
        <label>
          Nome <span aria-hidden="true">*</span>
          <input
            name="name"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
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
            onChange={(e) => setEmail(e.target.value)}
            required
            maxLength={160}
          />
        </label>
        <label>
          Telefone
          <input
            name="phone"
            autoComplete="tel"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            maxLength={40}
          />
        </label>
        <label className={styles.full}>
          Mensagem <span aria-hidden="true">*</span>
          <textarea
            name="message"
            rows={5}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            required
            minLength={10}
            maxLength={3500}
          />
        </label>
        <div className={styles.bottom}>
          <p>
            Ao clicar, seu aplicativo de e-mail será aberto com a mensagem pronta.{' '}
            <strong>O envio só acontece após sua confirmação no e-mail.</strong> Também é possível
            escrever diretamente para{' '}
            <a href={`mailto:${institution.email}`}>{institution.email}</a>.
          </p>
          <button className="button" type="submit">
            Preparar e-mail <span aria-hidden="true">→</span>
          </button>
        </div>
      </form>
    </section>
  );
}
