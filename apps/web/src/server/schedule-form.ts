/**
 * Datos de los formularios de actividad (PLAN.md, parte O1): eventos, trabajadores activos,
 * actividades de las que se puede depender e ítems de la matriz confirmada con su código.
 */
import { listActivities, listWorkers } from '@erp/db';
import type { ItemOption } from '@/components/operacion/schedule';
import type { Option } from '@/components/operacion/inline';
import { db } from './db';
import { ALL_EVENTS, loadMatrixView } from './matrix';

export interface ActivityFormData {
  events: Option[];
  workers: Option[];
  activities: Option[];
  items: ItemOption[];
}

export async function loadActivityFormData(projectId: string, excludeActivityId?: string): Promise<ActivityFormData | null> {
  const [view, workers, activities] = await Promise.all([
    loadMatrixView(projectId, undefined, ALL_EVENTS),
    listWorkers(db(), { onlyActive: true }),
    listActivities(db(), projectId),
  ]);
  if (!view) return null;
  const eventNames = new Map(view.events.map((event) => [event.id, event.name]));
  return {
    events: view.events.map((event) => ({ id: event.id, name: event.name })),
    workers: workers.map((worker) => ({ id: worker.id, name: worker.fullName })),
    activities: activities
      .filter((activity) => activity.id !== excludeActivityId)
      .map((activity) => ({ id: activity.id, name: activity.eventName ? `${activity.name} · ${activity.eventName}` : activity.name })),
    items: view.items.map((item) => ({
      id: item.id,
      code: item.code,
      name: item.eventId ? (item.subproducto ?? item.producto) : item.producto,
      producto: item.producto,
      eventId: item.eventId,
      eventName: item.eventId ? (eventNames.get(item.eventId) ?? null) : null,
    })),
  };
}

/** Valor de `?evento=` si es un evento del proyecto; si no, null. */
export function eventParam(value: string | string[] | undefined, events: readonly Option[]): string | null {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && events.some((event) => event.id === raw) ? raw : null;
}
