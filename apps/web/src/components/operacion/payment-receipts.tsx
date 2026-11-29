'use client';

import Link from 'next/link';
import { removePaymentReceipt } from '@/server/actions/payment-receipts';
import { InlineError, useInlineSave } from './inline';

/** Dirección de la página de comprobantes de pago de un ítem. */
export const receiptsHref = (itemId: string) => `/operacion/abastecimiento/comprobantes/${itemId}`;

/**
 * Celda «Comprobante» de un ítem en Abastecimiento: enlace a la página donde se ven y se suben
 * las fotografías de sus comprobantes de pago (el mismo cargador que las fotografías de Ejecución).
 */
export function PaymentReceiptCell({ itemId, itemLabel, count, canEdit }: { itemId: string; itemLabel: string; count: number; canEdit: boolean }) {
  if (count === 0 && !canEdit) return <span className="text-mut">—</span>;
  return (
    <Link
      href={receiptsHref(itemId)}
      className={count > 0 ? 'font-semibold whitespace-nowrap text-bl hover:underline' : 'btn !px-2 !py-1 text-[0.6875rem] whitespace-nowrap'}
      aria-label={count > 0 ? `Ver los ${count} comprobantes del ítem ${itemLabel}` : `Subir la foto del comprobante del ítem ${itemLabel}`}
    >
      {count > 0 ? `◫ ${count} ${count === 1 ? 'foto' : 'fotos'}` : '+ Foto'}
    </Link>
  );
}

/** Botón que elimina la fotografía de un comprobante tras confirmar. */
export function DeleteReceiptButton({ id, filename }: { id: string; filename: string }) {
  const { pending, error, save } = useInlineSave<'delete'>();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() => {
          if (window.confirm(`¿Eliminar el comprobante «${filename}»? Se borrará el archivo y no se puede deshacer.`)) {
            save('delete', () => removePaymentReceipt(id));
          }
        }}
      >
        {pending ? 'Eliminando…' : 'Eliminar'}
      </button>
      <InlineError message={error?.message} />
    </>
  );
}
