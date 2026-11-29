import type { Evidence, Project } from '@erp/db';
import { groupByProduct } from '@/components/operacion/events';
import { formatDateTime, formatQuantity } from '@/lib/format';
import { ITEM_PAYMENT_STATUS } from '@/lib/labels';
import type { SessionUser } from '../auth';
import type { MatrixView } from '../matrix';
import type { ExecutionReportInput, ExecutionReportPhoto } from './execution-report';
import { safePdfFilename } from './matrix-pdf-data';

/** Pie de una fotografía: número, descripción, fecha de carga y quién la subió. */
export function photoCaption(evidence: Pick<Evidence, 'description' | 'uploadedAt' | 'uploadedByName'>, index: number): string {
  return [
    `Foto ${index + 1}`,
    evidence.description,
    formatDateTime(evidence.uploadedAt),
    evidence.uploadedByName ? `por ${evidence.uploadedByName}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Datos del informe de ejecución (PLAN.md, parte E1) a partir de la matriz que el usuario ve (ya
 * filtrada por su alcance y por el evento) y de las fotografías de cada ítem. Sin costos; el
 * estado de pago (el mismo de Abastecimiento) solo con `showPayments`.
 */
export function executionReportInput(
  view: MatrixView,
  project: Pick<Project, 'name' | 'clientName' | 'processCode'>,
  user: Pick<SessionUser, 'fullName'>,
  photos: ReadonlyMap<string, ExecutionReportPhoto[]>,
  options: { showPayments: boolean; now?: Date },
): ExecutionReportInput {
  const photosOf = (itemId: string) => photos.get(itemId) ?? [];
  return {
    projectName: project.name,
    clientName: project.clientName,
    processCode: project.processCode,
    eventName: view.event?.name ?? null,
    eventSchedule: view.event?.scheduleText ?? null,
    scopeLabel: view.scoped ? `Ítems asignados a ${user.fullName}` : 'Todos los ítems',
    generatedAt: formatDateTime(options.now ?? new Date()),
    generatedBy: user.fullName,
    demo: view.demo,
    showPayments: options.showPayments,
    groups: groupByProduct(view.items).map((group) => ({
      tdrRef: group.tdrRef,
      producto: group.producto,
      productoCodigo: group.productoCodigo,
      rows: group.items.map((item) => ({
        code: item.code,
        title: item.subproducto ?? item.producto,
        categoria: item.categoria,
        descripcion: item.descripcion || null,
        observacion: item.observacion,
        dias: formatQuantity(item.dias),
        cant: formatQuantity(item.cant),
        responsible: item.workerName,
        paymentStatus: options.showPayments ? ITEM_PAYMENT_STATUS[item.paymentStatus][0] : null,
        photos: photosOf(item.id),
      })),
    })),
    itemCount: view.items.length,
    itemsWithPhotos: view.items.filter((item) => photosOf(item.id).length > 0).length,
    photoCount: view.items.reduce((sum, item) => sum + photosOf(item.id).length, 0),
  };
}

export function executionReportFilename(projectName: string, eventName: string | null): string {
  return safePdfFilename(['Informe de ejecución', projectName, eventName]);
}
