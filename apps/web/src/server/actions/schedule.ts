'use server';

/**
 * Alta, edición y baja de actividades (Planificación) y de controles del checklist previo
 * (Ejecución). PLAN.md, parte O1: solo el superusuario (`schedule.write`, `checks.manage`).
 * Cada cambio se valida en el servidor y queda en audit_log en la misma transacción.
 */
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  copyPreEventChecks,
  createActivity,
  createPreEventCheck,
  deleteActivity,
  deletePreEventCheck,
  getActivityProjectId,
  getPreEventCheckProjectId,
  movePreEventCheck,
  updateActivityDetails,
  updatePreEventCheck,
  withTransaction,
} from '@erp/db';
import { formValues, type ActionState, type InlineResult } from '@/lib/action-state';
import { audit, authorize } from '../auth';
import { db } from '../db';
import { toUserMessage } from '../errors';
import {
  activityFormSchema,
  checkCopySchema,
  checkFormSchema,
  checkMoveSchema,
  fieldErrors,
  firstIssue,
  idSchema,
  versionSchema,
} from '../schemas';

const PLANIFICACION = '/operacion/planificacion';
const EJECUCION = '/operacion/ejecucion';

/** Vuelve a la pestaña de evento desde la que se abrió el formulario. */
function backTo(path: string, values: Record<string, string>, params: Record<string, string> = {}): string {
  const query = new URLSearchParams(params);
  const event = values['returnEvent'];
  if (event && /^[0-9a-f-]{36}$/i.test(event)) query.set('evento', event);
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

function readTarget(input: unknown): { id: string; version: number } | null {
  const candidate = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const id = idSchema('Registro').safeParse(candidate['id']);
  const version = versionSchema.safeParse(candidate['version']);
  return id.success && version.success ? { id: id.data, version: version.data } : null;
}

/** Crea o edita una actividad (con `id` y `version`, edita). */
export async function saveActivity(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const parsed = activityFormSchema.safeParse(values);
  if (!parsed.success) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrors(parsed.error), values };
  const { projectId, input } = parsed.data;
  const editing = values['id'] ? idSchema('Actividad').safeParse(values['id']) : null;
  if (editing && !editing.success) return { status: 'error', message: 'Actividad no válida.', values };

  try {
    // Al editar, el proyecto se toma de la actividad guardada, no del formulario.
    const actualProject = editing ? await getActivityProjectId(db(), editing.data) : projectId;
    if (actualProject === null) return { status: 'error', message: 'La actividad ya no existe. Recarga la página.', values };
    const auth = await authorize('schedule.write', { projectId: actualProject });
    if (!auth.ok) return { status: 'error', message: auth.message, values };
    await withTransaction(db(), async (tx) => {
      if (editing) {
        await updateActivityDetails(tx, editing.data, versionSchema.parse(values['version']), input);
        await audit(tx, auth.user, 'activity.update', 'activities', editing.data, input);
      } else {
        const id = await createActivity(tx, actualProject, input);
        await audit(tx, auth.user, 'activity.create', 'activities', id, input);
      }
    });
  } catch (error) {
    return { status: 'error', message: toUserMessage(error), values };
  }
  revalidatePath('/operacion', 'layout');
  redirect(backTo(PLANIFICACION, values, { vista: 'actividades' }));
}

/** Elimina una actividad (la pantalla pide confirmación antes). */
export async function removeActivity(input: unknown): Promise<InlineResult> {
  const target = readTarget(input);
  if (!target) return { ok: false, message: 'Actividad no válida.' };
  try {
    const projectId = await getActivityProjectId(db(), target.id);
    if (projectId === null) return { ok: false, message: 'La actividad ya no existe. Recarga la página.' };
    const auth = await authorize('schedule.write', { projectId });
    if (!auth.ok) return auth;
    await withTransaction(db(), async (tx) => {
      const deleted = await deleteActivity(tx, target.id, target.version);
      await audit(tx, auth.user, 'activity.delete', 'activities', target.id, { deleted });
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}

/**
 * Crea un control (alta rápida al pie del checklist: vuelve a la misma pantalla) o lo edita
 * (con `id` y `version`: vuelve a Ejecución).
 */
export async function saveCheck(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const parsed = checkFormSchema.safeParse(values);
  if (!parsed.success) return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: fieldErrors(parsed.error), values };
  const { projectId, ...input } = parsed.data;
  const editing = values['id'] ? idSchema('Control').safeParse(values['id']) : null;
  if (editing && !editing.success) return { status: 'error', message: 'Control no válido.', values };

  try {
    const actualProject = editing ? await getPreEventCheckProjectId(db(), editing.data) : projectId;
    if (actualProject === null) return { status: 'error', message: 'El control ya no existe. Recarga la página.', values };
    const auth = await authorize('checks.manage', { projectId: actualProject });
    if (!auth.ok) return { status: 'error', message: auth.message, values };
    await withTransaction(db(), async (tx) => {
      if (editing) {
        await updatePreEventCheck(tx, editing.data, versionSchema.parse(values['version']), input);
        await audit(tx, auth.user, 'pre_event_check.update', 'pre_event_checks', editing.data, input);
      } else {
        const id = await createPreEventCheck(tx, actualProject, input);
        await audit(tx, auth.user, 'pre_event_check.create', 'pre_event_checks', id, input);
      }
    });
  } catch (error) {
    return { status: 'error', message: toUserMessage(error), values };
  }
  revalidatePath('/operacion', 'layout');
  if (editing) redirect(backTo(EJECUCION, values));
  return { status: 'ok', message: 'Control agregado.' };
}

/** Elimina un control del checklist previo (la pantalla pide confirmación antes). */
export async function removeCheck(input: unknown): Promise<InlineResult> {
  const target = readTarget(input);
  if (!target) return { ok: false, message: 'Control no válido.' };
  try {
    const projectId = await getPreEventCheckProjectId(db(), target.id);
    if (projectId === null) return { ok: false, message: 'El control ya no existe. Recarga la página.' };
    const auth = await authorize('checks.manage', { projectId });
    if (!auth.ok) return auth;
    await withTransaction(db(), async (tx) => {
      const deleted = await deletePreEventCheck(tx, target.id, target.version);
      await audit(tx, auth.user, 'pre_event_check.delete', 'pre_event_checks', target.id, { deleted });
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}

/** Sube o baja un control dentro de su lista (mismo evento). */
export async function moveCheck(input: unknown): Promise<InlineResult> {
  const parsed = checkMoveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };
  try {
    const projectId = await getPreEventCheckProjectId(db(), parsed.data.id);
    if (projectId === null) return { ok: false, message: 'El control ya no existe. Recarga la página.' };
    const auth = await authorize('checks.manage', { projectId });
    if (!auth.ok) return auth;
    await withTransaction(db(), async (tx) => {
      await movePreEventCheck(tx, parsed.data.id, parsed.data.direction);
      await audit(tx, auth.user, 'pre_event_check.move', 'pre_event_checks', parsed.data.id, { direction: parsed.data.direction });
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}

/** Copia los controles de otro evento (o los de todo el proyecto) al evento actual. */
export async function copyChecks(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const parsed = checkCopySchema.safeParse(values);
  if (!parsed.success) return { status: 'error', message: firstIssue(parsed.error), values };
  const { projectId, fromEventId, toEventId } = parsed.data;
  const auth = await authorize('checks.manage', { projectId });
  if (!auth.ok) return { status: 'error', message: auth.message, values };
  let copied = 0;
  try {
    await withTransaction(db(), async (tx) => {
      copied = await copyPreEventChecks(tx, projectId, fromEventId, toEventId);
      await audit(tx, auth.user, 'pre_event_check.copy', 'projects', projectId, { fromEventId, toEventId, copied });
    });
  } catch (error) {
    return { status: 'error', message: toUserMessage(error), values };
  }
  revalidatePath('/operacion', 'layout');
  return {
    status: 'ok',
    message: copied === 0 ? 'Ese evento no tiene controles para copiar.' : `Se copiaron ${copied} ${copied === 1 ? 'control' : 'controles'}.`,
  };
}
