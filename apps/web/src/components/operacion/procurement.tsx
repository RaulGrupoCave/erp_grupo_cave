'use client';

import { removePayment } from '@/server/actions/procurement';
import { InlineError, useInlineSave } from './inline';

/** Botón que elimina un pago tras confirmar. */
export function DeletePaymentButton({ id, version, summary }: { id: string; version: number; summary: string }) {
  const { pending, error, save } = useInlineSave<'delete'>();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => {
          if (window.confirm(`¿Eliminar el pago ${summary}? Esta acción no se puede deshacer.`)) {
            save('delete', () => removePayment({ id, version }));
          }
        }}
      >
        {pending ? 'Eliminando…' : 'Eliminar'}
      </button>
      <InlineError message={error?.message} />
    </>
  );
}

