'use client';

import { useSyncExternalStore, type ComponentPropsWithoutRef } from 'react';
import { institution } from '@/lib/institutional-content';

const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

export default function DraftForm({
  className,
  children,
  onSubmit,
}: Pick<ComponentPropsWithoutRef<'form'>, 'className' | 'children' | 'onSubmit'>) {
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  return (
    <form method="dialog" onSubmit={onSubmit}>
      {!ready && (
        <p>
          Para entrar em contato por e-mail, escreva para{' '}
          <a href={`mailto:${institution.email}`}>{institution.email}</a>.
        </p>
      )}
      <fieldset disabled={!ready} className={className}>
        {children}
      </fieldset>
    </form>
  );
}
