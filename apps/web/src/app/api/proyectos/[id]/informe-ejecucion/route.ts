import { getProject, listEvidenceFilesForItems } from '@erp/db';
import { can } from '@/domain/access/permissions';
import { authorize } from '@/server/auth';
import { db } from '@/server/db';
import { contentDisposition, jsonError, UUID } from '@/server/http';
import { loadMatrixView } from '@/server/matrix';
import { buildExecutionReportPdf, type ExecutionReportPhoto } from '@/server/pdf/execution-report';
import { executionReportFilename, executionReportInput, photoCaption } from '@/server/pdf/execution-report-data';
import { loadReportPhotos } from '@/server/pdf/report-images';
import { fileStorage } from '@/server/storage';

/**
 * «Generar informe» de Ejecución (PLAN.md, parte E1): PDF del evento con cada ítem y sus
 * fotografías y, para quien lee Abastecimiento, su estado de pago. Lleva solo los ítems que el
 * usuario ve en Ejecución (el empleado de campo, los suyos). Es una lectura: no se registra en el historial.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, 'Proyecto no encontrado.');
  const auth = await authorize('evidence.read', { projectId: id });
  if (!auth.ok) return jsonError(auth.status, auth.message);
  try {
    const project = await getProject(db(), id);
    if (!project) return jsonError(404, 'Proyecto no encontrado.');
    const evento = new URL(request.url).searchParams.get('evento') ?? undefined;
    const view = await loadMatrixView(project.id, auth.user, evento);
    if (!view) return jsonError(404, 'El proyecto todavía no tiene una matriz confirmada.');

    const storage = fileStorage();
    const files = await listEvidenceFilesForItems(
      db(),
      view.items.map((item) => item.id),
    );
    const counter = new Map<string, number>();
    const sources = files.map((file) => {
      const index = counter.get(file.itemId) ?? 0;
      counter.set(file.itemId, index + 1);
      return {
        id: file.id,
        itemId: file.itemId,
        caption: photoCaption(file, index),
        read: async () => (file.storageProvider === storage.provider ? storage.read(file.storageKey) : null),
      };
    });
    const loaded = await loadReportPhotos(sources);
    const photos = new Map<string, ExecutionReportPhoto[]>();
    sources.forEach((source, index) => {
      const photo = loaded[index];
      if (!photo) return;
      const list = photos.get(source.itemId) ?? [];
      list.push(photo);
      photos.set(source.itemId, list);
    });

    // El estado de pago es dato financiero: el empleado de campo no lo ve (igual que en pantalla).
    const showPayments = can(auth.user.role, 'procurement.read');
    const bytes = await buildExecutionReportPdf(executionReportInput(view, project, auth.user, photos, { showPayments }));
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(bytes.length),
        'Content-Disposition': contentDisposition('attachment', executionReportFilename(project.name, view.event?.name ?? null)),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('[erp] No se pudo generar el informe de ejecución', { projectId: id, error: error instanceof Error ? error.message : 'desconocido' });
    return jsonError(500, 'No se pudo generar el informe. Inténtalo de nuevo.');
  }
}
