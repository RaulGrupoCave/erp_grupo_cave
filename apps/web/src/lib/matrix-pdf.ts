import type { UserRole } from '@erp/db';
import { can } from '@/domain/access/permissions';

/** Dirección de la descarga en PDF de la matriz de un evento (PLAN.md, parte R). */
export function matrixPdfHref(projectId: string, eventId: string | null): string {
  const base = `/api/proyectos/${projectId}/matriz`;
  return eventId ? `${base}?evento=${encodeURIComponent(eventId)}` : base;
}

/**
 * Precio unitario y subtotal por ítem: los ve quien cambia el costo de sus ítems (campo) o lee
 * el abastecimiento (superusuario y contabilidad). Igual en pantalla y en el PDF.
 */
export function canSeeItemCosts(role: UserRole): boolean {
  return can(role, 'items.plan_cost') || can(role, 'procurement.read');
}

/** Dirección del «Generar informe» de Ejecución: PDF con las fotografías (PLAN.md, parte E1). */
export function executionReportHref(projectId: string, eventId: string | null): string {
  const base = `/api/proyectos/${projectId}/informe-ejecucion`;
  return eventId ? `${base}?evento=${encodeURIComponent(eventId)}` : base;
}
