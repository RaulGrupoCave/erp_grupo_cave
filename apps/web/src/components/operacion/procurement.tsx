'use client';

import { useActionState } from 'react';
import { FormMessage } from '@/components/ui';
import { IDLE } from '@/lib/action-state';
import { createOrder, removePayment } from '@/server/actions/procurement';
import { InlineError, useInlineSave } from './inline';

/** Alta rápida de una orden vacía. */
export function NewOrderForm({ projectId }: { projectId: string }) {
  const [state, action, pending] = useActionState(createOrder, IDLE);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2.5 border-t border-line bg-bg px-4 py-2.5" noValidate>
      {/* Parte AB1: la orden se crea aquí y sus ítems se eligen al registrar el pago. */}
      <input type="hidden" name="projectId" value={projectId} />
      <label htmlFor="nueva-orden" className="text-[0.5625rem] font-semibold tracking-[0.1em] text-mut2 uppercase">
        Nueva orden
      </label>
      <input
        id="nueva-orden"
        name="code"
        // Tras crearla, el campo vuelve vacío; con error conserva lo escrito.
        key={state.status === 'ok' ? state.message : 'codigo'}
        defaultValue={state.status === 'error' ? (state.values?.['code'] ?? '') : ''}
        className="field !w-37.5 !py-1.25"
        placeholder="Código, p. ej. OC-019"
        maxLength={40}
        autoComplete="off"
        aria-invalid={state.fieldErrors?.['code'] ? true : undefined}
      />
      <button type="submit" className="btn" disabled={pending}>
        {pending ? 'Creando…' : '+ Crear orden'}
      </button>
      <FormMessage status={state.status} message={state.fieldErrors?.['code']?.[0] ?? state.message} />
    </form>
  );
}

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

