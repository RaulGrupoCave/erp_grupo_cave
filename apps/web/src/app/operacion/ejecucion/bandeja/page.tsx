import type { Metadata } from 'next';
import Link from 'next/link';
import { getLatestPhotoBatch, listInboxPhotos } from '@erp/db';
import { AutoRefresh } from '@/components/requerimiento/AutoRefresh';
import { EventTabs, eventHref } from '@/components/operacion/events';
import { EvidenceUploader } from '@/components/operacion/evidences';
import { InboxBoard, PlacementPanel } from '@/components/operacion/photo-inbox';
import { DemoBanner, ModuleEmpty, ScopeBanner } from '@/components/operacion/shared';
import { Card, Note, PageHeader, Pill } from '@/components/ui';
import { can } from '@/domain/access/permissions';
import { formatDateTime } from '@/lib/format';
import { requirePageUser } from '@/server/auth';
import { getCurrentProject, requestedEvent } from '@/server/current-project';
import { db } from '@/server/db';
import { loadMatrixView } from '@/server/matrix';
import { placementStatus, sweepInterruptedPlacements } from '@/server/placement-runner';
import { maxEvidenceBytes } from '@/server/storage';

export const metadata: Metadata = { title: 'Fotos en lote' };

const TITLE = 'Fotos en lote';
const SUBTITLE =
  'Sube todas las fotos del evento de una vez y ubícalas en sus ítems, a mano o con la propuesta de la IA. Nada se guarda en un ítem hasta que lo confirmes.';

const BATCH_STATUS = {
  pending: { label: 'En cola', tone: 'bl' },
  processing: { label: 'La IA está revisando', tone: 'bl' },
  processed: { label: 'Propuesta lista', tone: 'vi' },
  failed: { label: 'Error', tone: 'ba' },
} as const;

export default async function BandejaPage({ searchParams }: { searchParams: Promise<{ evento?: string | string[] }> }) {
  const user = await requirePageUser('evidence.batch');
  const canCreate = can(user.role, 'projects.write');
  const project = await getCurrentProject();
  if (!project) return <ModuleEmpty title={TITLE} subtitle={SUBTITLE} reason="project" canCreate={canCreate} />;
  let view = await loadMatrixView(project.id, user, await requestedEvent((await searchParams).evento));
  // La bandeja es de un evento: con «todos los eventos» se abre el primero.
  if (view && view.events.length > 0 && !view.event) view = await loadMatrixView(project.id, user, view.events[0]!.id);
  if (!view) return <ModuleEmpty title={TITLE} subtitle={SUBTITLE} reason="matrix" canCreate={canCreate} />;

  const eventId = view.event?.id ?? null;
  await sweepInterruptedPlacements();
  const [photos, batch] = await Promise.all([
    listInboxPhotos(db(), { projectId: project.id, eventId, uploadedBy: view.scoped ? user.id : null }),
    getLatestPhotoBatch(db(), { projectId: project.id, eventId, createdBy: user.id }),
  ]);
  const ai = placementStatus();
  const running = batch?.status === 'pending' || batch?.status === 'processing';
  const items = view.items.map((item) => ({
    id: item.id,
    label: `${item.code} · ${item.eventId ? (item.subproducto ?? item.producto) : item.producto}${
      item.eventId && item.subproducto ? ` (${item.producto})` : item.subproducto ? ` · ${item.subproducto}` : ''
    }`,
  }));

  return (
    <>
      <AutoRefresh active={running} />
      <PageHeader
        title={TITLE}
        subtitle={SUBTITLE}
        actions={
          <Link href={eventHref('/operacion/ejecucion', eventId)} className="btn">
            ← Volver a Ejecución
          </Link>
        }
      />
      {view.demo ? <DemoBanner source={view.matrix.model} /> : null}
      {view.scoped ? <ScopeBanner count={view.items.length} /> : null}
      <EventTabs basePath="/operacion/ejecucion/bandeja" events={view.events} current={view.event} />

      <div className="space-y-4">
        <Card title={`1 · Subir fotos${view.event ? ` · ${view.event.name}` : ''}`}>
          <EvidenceUploader kind="inbox" projectId={project.id} eventId={eventId} maxBytes={maxEvidenceBytes()} />
        </Card>

        <Card
          title="2 · Ubicar con IA"
          actions={
            batch ? (
              <span className="inline-flex items-center gap-2 text-[0.6875rem] text-mut">
                <Pill tone={BATCH_STATUS[batch.status].tone}>{BATCH_STATUS[batch.status].label}</Pill>
                {formatDateTime(batch.createdAt)}
              </span>
            ) : undefined
          }
        >
          {batch?.status === 'failed' && batch.errorMessage ? (
            <p role="alert" className="px-4 pt-3 text-xs text-ba">
              Último pedido: {batch.errorMessage}
            </p>
          ) : null}
          <PlacementPanel
            projectId={project.id}
            eventId={eventId}
            photos={photos.map((photo) => ({ id: photo.id, proposed: photo.batchId !== null }))}
            ready={ai.ready}
            problems={ai.problems}
            running={running}
          />
        </Card>

        <Card title={`3 · Bandeja (${photos.length})`}>
          <InboxBoard
            photos={photos.map((photo) => ({
              id: photo.id,
              filename: photo.originalFilename,
              sizeBytes: photo.sizeBytes,
              uploadedByName: view.scoped ? null : photo.uploadedByName,
              batchId: photo.batchId,
              proposedItemId: photo.proposedItemId,
              proposedConfidence: photo.proposedConfidence,
              proposedReason: photo.proposedReason,
            }))}
            items={items}
          />
        </Card>
      </div>

      <Note>
        Las fotos de la bandeja todavía no cuentan como evidencia. Al guardarlas pasan al ítem elegido (con el mismo archivo) y aparecen en
        Ejecución y en el informe. {view.scoped ? 'Solo ves las fotos que subiste tú y solo puedes ubicarlas en tus ítems.' : ''}
      </Note>
    </>
  );
}
