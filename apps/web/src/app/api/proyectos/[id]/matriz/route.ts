import { getProject } from '@erp/db';
import { canSeeItemCosts } from '@/lib/matrix-pdf';
import { authorize } from '@/server/auth';
import { db } from '@/server/db';
import { contentDisposition, jsonError, UUID } from '@/server/http';
import { loadMatrixView } from '@/server/matrix';
import { buildMatrixPdf } from '@/server/pdf/matrix-pdf';
import { matrixPdfFilename, matrixPdfInput } from '@/server/pdf/matrix-pdf-data';

/**
 * Descarga en PDF de la matriz confirmada de un evento (PLAN.md, parte R). Lleva solo los ítems
 * que el usuario ve en Requerimiento: todos para superusuario y contabilidad, los suyos para el
 * empleado de campo. Es una lectura: no se registra en el historial.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, 'Proyecto no encontrado.');
  const auth = await authorize('matrix.read', { projectId: id });
  if (!auth.ok) return jsonError(auth.status, auth.message);
  try {
    const project = await getProject(db(), id);
    if (!project) return jsonError(404, 'Proyecto no encontrado.');
    const evento = new URL(request.url).searchParams.get('evento') ?? undefined;
    const view = await loadMatrixView(project.id, auth.user, evento);
    if (!view) return jsonError(404, 'El proyecto todavía no tiene una matriz confirmada.');
    const bytes = await buildMatrixPdf(matrixPdfInput(view, project, auth.user, { showCosts: canSeeItemCosts(auth.user.role) }));
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Length': String(bytes.length),
        'Content-Disposition': contentDisposition('attachment', matrixPdfFilename(project.name, view.event?.name ?? null)),
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    console.error('[erp] No se pudo generar el PDF de la matriz', { projectId: id, error: error instanceof Error ? error.message : 'desconocido' });
    return jsonError(500, 'No se pudo generar el PDF. Inténtalo de nuevo.');
  }
}
