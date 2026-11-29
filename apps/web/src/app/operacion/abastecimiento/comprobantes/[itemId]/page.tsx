import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { listItemPaymentReceipts } from '@erp/db';
import { eventHref } from '@/components/operacion/events';
import { EvidenceUploader } from '@/components/operacion/evidences';
import { DeleteReceiptButton } from '@/components/operacion/payment-receipts';
import { DemoBanner } from '@/components/operacion/shared';
import { Card, EmptyState, FichaGrid, Note, PageHeader, Pill } from '@/components/ui';
import { can } from '@/domain/access/permissions';
import { formatAmount, formatBytes, formatDateTime } from '@/lib/format';
import { ITEM_PAYMENT_STATUS } from '@/lib/labels';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject } from '@/server/current-project';
import { db } from '@/server/db';
import { UUID } from '@/server/http';
import { ALL_EVENTS, loadMatrixView } from '@/server/matrix';
import { maxEvidenceBytes } from '@/server/storage';

export const metadata: Metadata = { title: 'Comprobantes del ítem' };

/**
 * Comprobantes de pago de un ítem (parte AB2): la misma pantalla que las fotografías de
 * Ejecución, con el mismo cargador (elegir varias o tomar la foto con el celular). Las ve quien
 * lee Abastecimiento; las sube y elimina quien lo edita.
 */
export default async function ComprobantesItemPage({ params }: { params: Promise<{ itemId: string }> }) {
  const user = await requirePageUser('procurement.read');
  const canWrite = can(user.role, 'procurement.write');
  const { itemId } = await params;
  if (!UUID.test(itemId)) notFound();
  const project = await getCurrentProject();
  if (!project) notFound();
  const view = await loadMatrixView(project.id, user, ALL_EVENTS);
  const item = view?.items.find((row) => row.id === itemId);
  if (!view || !item) notFound();

  const receipts = await listItemPaymentReceipts(db(), item.id);
  const event = view.events.find((candidate) => candidate.id === item.eventId) ?? null;
  const ordered = item.orderCode !== null;
  const money = (amount: string | null) => formatAmount(amount, project.currency);
  const [statusLabel, statusTone] = ITEM_PAYMENT_STATUS[item.paymentStatus];

  return (
    <>
      <PageHeader
        title={`Comprobantes · ítem ${item.code}`}
        subtitle={event ? `${item.subproducto ?? item.producto} · ${item.producto} · ${event.name}` : `${item.producto} · ${item.rubro}`}
        actions={
          <Link href={eventHref('/operacion/abastecimiento', item.eventId)} className="btn">
            ← Volver a Abastecimiento
          </Link>
        }
      />
      {view.demo ? <DemoBanner source={view.matrix.model} /> : null}

      <Card title="Entregable">
        <FichaGrid
          items={[
            { label: 'Proveedor', value: item.supplierName ?? '—' },
            { label: 'Orden', value: item.orderCode ?? 'Sin orden' },
            { label: 'Costo', value: money(ordered ? item.orderAmount : item.plannedCost) },
            { label: 'Pagado', value: ordered ? money(item.paidAmount) : '—' },
            { label: 'Saldo', value: money(ordered ? item.balance : item.plannedCost) },
            { label: 'Estado de pago', value: <Pill tone={statusTone}>{statusLabel}</Pill> },
          ]}
        />
      </Card>

      {canWrite ? (
        <Card title="Subir comprobantes">
          <EvidenceUploader itemId={item.id} maxBytes={maxEvidenceBytes()} kind="receipt" />
        </Card>
      ) : null}

      <Card title={`${receipts.length} ${receipts.length === 1 ? 'comprobante' : 'comprobantes'}`}>
        {receipts.length === 0 ? (
          <EmptyState icon="◫" title="Sin comprobantes todavía">
            <p>{canWrite ? 'Sube la foto del comprobante de cada pago de este ítem.' : 'Todavía no se ha subido ningún comprobante de este ítem.'}</p>
          </EmptyState>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(13.75rem,1fr))] gap-4 p-4">
            {receipts.map((receipt) => (
              <li key={receipt.id} className="overflow-hidden rounded-md border border-line bg-bg">
                <a href={`/api/comprobantes/${receipt.id}`} target="_blank" rel="noopener" title="Abrir a tamaño completo">
                  {/* Archivo privado servido por la propia aplicación: no pasa por el optimizador de imágenes. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/comprobantes/${receipt.id}`}
                    alt={`Comprobante ${receipt.originalFilename} del ítem ${item.code}`}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[4/3] w-full bg-line object-cover"
                  />
                </a>
                <div className="bg-card px-3 py-2.5">
                  <p className="text-[0.6875rem] break-all text-mut2">
                    {receipt.originalFilename} · {formatBytes(receipt.sizeBytes)}
                  </p>
                  <p className="text-[0.6875rem] text-mut2">
                    Cargado el {formatDateTime(receipt.uploadedAt)}
                    {receipt.uploadedByName ? ` por ${receipt.uploadedByName}` : ''}
                  </p>
                  {canWrite ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <DeleteReceiptButton id={receipt.id} filename={receipt.originalFilename} />
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Note>
        Los comprobantes se guardan en el almacenamiento privado, no en la base de datos, y solo los ven quienes consultan Abastecimiento.
      </Note>
    </>
  );
}
