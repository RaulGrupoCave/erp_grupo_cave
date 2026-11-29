import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { listPurchaseOrders } from '@erp/db';
import { PaymentForm } from '@/components/operacion/payment-form';
import { Card, PageHeader } from '@/components/ui';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject } from '@/server/current-project';
import { db } from '@/server/db';
import { ALL_EVENTS, loadMatrixView, payableItems } from '@/server/matrix';

export const metadata: Metadata = { title: 'Registrar pago' };

export default async function NuevoPagoPage() {
  await requirePageUser('procurement.write');
  const project = await getCurrentProject();
  if (!project) redirect('/operacion/abastecimiento');
  const [orders, view] = await Promise.all([listPurchaseOrders(db(), project.id), loadMatrixView(project.id, undefined, ALL_EVENTS)]);
  if (!view) redirect('/operacion/abastecimiento');

  return (
    <>
      <PageHeader title="Registrar pago" subtitle={project.name} />
      <Card title="Datos del pago">
        <PaymentForm
          projectId={project.id}
          orders={orders.map((order) => ({ id: order.id, name: order.code }))}
          items={payableItems(view)}
          currency={project.currency}
        />
      </Card>
    </>
  );
}
