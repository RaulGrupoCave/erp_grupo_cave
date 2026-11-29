import type { Project } from '@erp/db';
import { groupByProduct } from '@/components/operacion/events';
import { formatAmount, formatDateTime, formatQuantity, formatUnitPrice } from '@/lib/format';
import type { SessionUser } from '../auth';
import type { MatrixView } from '../matrix';
import type { MatrixPdfInput } from './matrix-pdf';

/**
 * Datos del PDF a partir de la matriz que el usuario ve (ya filtrada por su alcance y por el
 * evento). Sin costos, las columnas P. unit y Subtotal no salen.
 */
export function matrixPdfInput(
  view: MatrixView,
  project: Pick<Project, 'name' | 'clientName' | 'processCode' | 'currency'>,
  user: Pick<SessionUser, 'fullName'>,
  options: { showCosts: boolean; now?: Date },
): MatrixPdfInput {
  const currency = project.currency;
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
    showCosts: options.showCosts,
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
        supplier: item.supplierName,
        dias: formatQuantity(item.dias),
        cant: formatQuantity(item.cant),
        unitPrice: options.showCosts ? formatUnitPrice(item.unitPrice, currency) : '',
        subtotal: options.showCosts ? formatAmount(item.plannedCost, currency) : '',
        responsible: item.workerName,
      })),
    })),
    itemCount: view.items.length,
    totalSubtotal: options.showCosts ? formatAmount(view.totals.plannedCost, currency) : null,
  };
}

/** Nombre del archivo descargado: «Matriz - Proyecto - Evento.pdf», sin caracteres de ruta. */
export function matrixPdfFilename(projectName: string, eventName: string | null): string {
  return safePdfFilename(['Matriz', projectName, eventName]);
}

/** «Parte - Parte - Parte.pdf», sin caracteres que no admite un nombre de archivo. */
export function safePdfFilename(parts: readonly (string | null)[]): string {
  const base = parts.filter(Boolean).join(' - ');
  return `${base.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)}.pdf`;
}
