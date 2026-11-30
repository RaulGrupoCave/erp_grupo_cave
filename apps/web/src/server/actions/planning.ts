'use server';

import { revalidatePath } from 'next/cache';
import {
  addItemResponsible,
  assignResponsibleBulk,
  getConfirmedMatrix,
  getItemProjectId,
  listProjectEvents,
  removeItemResponsible,
  saveItemPlan,
  withTransaction,
} from '@erp/db';
import type { InlineResult } from '@/lib/action-state';
import { audit, authorize } from '../auth';
import { db } from '../db';
import { toUserMessage } from '../errors';
import { bulkResponsibleSchema, firstIssue, planChangeSchema, responsibleChangeSchema } from '../schemas';

const ITEM_GONE = 'El ítem ya no existe. Recarga la página.';

/** Añade o quita un responsable de un ítem, que admite varios (se permite con la matriz confirmada). */
export async function assignResponsible(input: unknown): Promise<InlineResult> {
  const parsed = responsibleChangeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { itemId, workerId, assigned } = parsed.data;
  const auth = await authorize('items.assign', { itemId });
  if (!auth.ok) return auth;
  try {
    if ((await getItemProjectId(db(), itemId)) === null) return { ok: false, message: ITEM_GONE };
    await withTransaction(db(), async (tx) => {
      // Repetir el mismo cambio (doble clic u otra persona a la vez) no modifica nada ni deja historial.
      const changed = assigned ? await addItemResponsible(tx, itemId, workerId) : await removeItemResponsible(tx, itemId, workerId);
      if (changed) await audit(tx, auth.user, assigned ? 'item.assign' : 'item.unassign', 'tdr_items', itemId, { workerId });
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}

/**
 * Guarda un campo de la planificación de un ítem. Proveedor, precio unitario y subtotal (costo):
 * superusuario, contabilidad o el empleado de campo responsable del ítem (U-D3, R3). Cambiar el
 * precio unitario recalcula el subtotal en la misma operación. Contrato: solo el superusuario.
 */
export async function updateItemPlan(input: unknown): Promise<InlineResult> {
  const parsed = planChangeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const change = parsed.data;
  const permission = change.field === 'contractStatus' ? 'items.plan_contract' : 'items.plan_cost';
  const auth = await authorize(permission, { itemId: change.itemId });
  if (!auth.ok) return auth;
  try {
    if ((await getItemProjectId(db(), change.itemId)) === null) return { ok: false, message: ITEM_GONE };
    await withTransaction(db(), async (tx) => {
      await saveItemPlan(tx, change.itemId, change.version, { [change.field]: change.value });
      await audit(tx, auth.user, 'item_plan.update', 'tdr_items', change.itemId, { [change.field]: change.value });
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}

/**
 * Añade un mismo responsable a los ítems de un evento del proyecto (o de uno de sus
 * productos), sin quitar los que ya tengan. Solo el superusuario. Devuelve cuántos ítems cambiaron.
 */
export async function assignResponsibleToEvent(input: unknown): Promise<InlineResult & { changed?: number }> {
  const parsed = bulkResponsibleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  const { projectId, eventId, rubro, workerId, onlyUnassigned } = parsed.data;
  const auth = await authorize('items.assign', { projectId });
  if (!auth.ok) return auth;
  let changed = 0;
  try {
    const [matrix, events] = await Promise.all([getConfirmedMatrix(db(), projectId), listProjectEvents(db(), projectId)]);
    if (!matrix) return { ok: false, message: 'El proyecto todavía no tiene una matriz confirmada.' };
    if (!events.some((event) => event.id === eventId)) return { ok: false, message: 'El evento no pertenece a este proyecto. Recarga la página.' };
    await withTransaction(db(), async (tx) => {
      const itemIds = await assignResponsibleBulk(tx, matrix.extractionId, { eventId, rubro, onlyUnassigned }, workerId);
      changed = itemIds.length;
      if (changed > 0) {
        await audit(tx, auth.user, 'item.assign_bulk', 'project_events', eventId, { workerId, rubro, onlyUnassigned, items: changed });
      }
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true, changed };
}
