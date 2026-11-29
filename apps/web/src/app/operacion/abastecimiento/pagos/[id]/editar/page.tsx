import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPayment, getProject, listPurchaseOrders } from '@erp/db';
import { PaymentForm } from '@/components/operacion/payment-form';
import { Card, PageHeader } from '@/components/ui';
import { ALLOCATION_PREFIX } from '@/lib/constants';
import { formatAmount } from '@/lib/format';
import { requirePageUser } from '@/server/auth';
import { db } from '@/server/db';
import { ALL_EVENTS, loadMatrixView, payableItems } from '@/server/matrix';

export const metadata: Metadata = { title: 'Editar pago' };

/** Importe como se escribe en un campo: «8.400,50», sin símbolo de moneda. */
const amountText = (amount: string) => formatAmount(amount, 'USD').slice(1);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditarPagoPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser('procurement.write');
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const payment = await getPayment(db(), id);
  if (!payment) notFound();
  // Las órdenes y los ítems del proyecto del pago (no los del proyecto seleccionado arriba).
  const [orders, view, project] = await Promise.all([
    listPurchaseOrders(db(), payment.projectId),
    loadMatrixView(payment.projectId, undefined, ALL_EVENTS),
    getProject(db(), payment.projectId),
  ]);
  // Lo pagado de cada ítem se muestra sin contar la parte de este mismo pago.
  const own = new Map(payment.allocations.map((allocation) => [allocation.itemId, allocation.amount]));

  return (
    <>
      <PageHeader title="Editar pago" subtitle={payment.concept} />
      <Card title="Datos del pago">
        <PaymentForm
          projectId={payment.projectId}
          orders={orders.map((order) => ({ id: order.id, name: order.code }))}
          items={payableItems(view, own)}
          currency={project?.currency ?? null}
          initial={{
            id: payment.id,
            version: String(payment.version),
            orderId: payment.orderId,
            paidOn: payment.paidOn,
            concept: payment.concept,
            method: payment.method,
            amount: payment.amount,
            support: payment.support,
            ...Object.fromEntries(payment.allocations.map((allocation) => [`${ALLOCATION_PREFIX}${allocation.itemId}`, amountText(allocation.amount)])),
          }}
        />
      </Card>
    </>
  );
}
