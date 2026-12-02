'use server';

/**
 * Bandeja de fotos por evento en Ejecución (PLAN.md, parte IA2): subir en lote, pedir la
 * ubicación con IA, guardar en sus ítems y descartar. La IA solo propone; guardar en un ítem es
 * siempre una acción del usuario, con su permiso sobre ese ítem y con historial.
 */
import { revalidatePath } from 'next/cache';
import {
  deleteInboxPhoto,
  getInboxPhotoFile,
  getPgErrorCode,
  listInboxPhotos,
  listProjectEvents,
  PgErrorCode,
  placeInboxPhoto,
  PlaceRuleError,
  withTransaction,
  type InboxPhotoFile,
  type ProjectEvent,
} from '@erp/db';
import { scopeOf } from '@/domain/access/permissions';
import { IMAGE_ERROR_MESSAGES, IMAGE_TYPES, type ImageMime } from '@/lib/image';
import type { InlineResult } from '@/lib/action-state';
import { audit, authorize, FORBIDDEN, type SessionUser } from '../auth';
import { db } from '../db';
import { toUserMessage } from '../errors';
import { loadMatrixView } from '../matrix';
import { MAX_PHOTOS_PER_BATCH, PHOTOS_PER_REQUEST } from '@/lib/photo-batch';
import { placeTanda } from '../placement-runner';
import { idSchema } from '../schemas';
import { newInboxKey } from '../services/inbox-upload';
import { fileStorage, maxEvidenceBytes } from '../storage';

const MAX_INSTRUCTIONS = 2000;
const MAX_DESCRIPTION = 300;
const GONE = 'La foto ya no está en la bandeja. Recarga la página.';

type EventCheck = { ok: true; event: ProjectEvent | null } | { ok: false; message: string };

/** El evento debe ser del proyecto; un proyecto sin eventos usa una sola bandeja (evento null). */
async function checkEvent(projectId: string, eventId: unknown): Promise<EventCheck> {
  const events = await listProjectEvents(db(), projectId);
  if (events.length === 0) return eventId == null ? { ok: true, event: null } : { ok: false, message: 'Evento no válido.' };
  const event = events.find((candidate) => candidate.id === eventId);
  return event ? { ok: true, event } : { ok: false, message: 'Elige un evento.' };
}

/** El empleado de campo solo maneja las fotos que él subió; el superusuario, todas. */
function ownsPhoto(user: SessionUser, photo: Pick<InboxPhotoFile, 'uploadedBy'>): boolean {
  return scopeOf(user).kind === 'all' || photo.uploadedBy === user.id;
}

export type InboxUploadTarget =
  | { ok: true; mode: 'server' }
  | { ok: true; mode: 'direct'; url: string; key: string }
  | { ok: false; message: string };

/**
 * Prepara la subida de una foto a la bandeja: con almacenamiento remoto, un permiso de un solo
 * uso para subirla directo (luego se registra con la ruta de la bandeja, que la valida); con
 * almacenamiento local, la foto se envía a esa ruta.
 */
export async function prepareInboxUpload(input: { projectId: string; eventId: string | null; size: number; type: string }): Promise<InboxUploadTarget> {
  const projectId = idSchema('Proyecto').safeParse(input?.projectId);
  if (!projectId.success) return { ok: false, message: 'Proyecto no válido.' };
  const auth = await authorize('evidence.batch', { projectId: projectId.data });
  if (!auth.ok) return auth;
  const maxBytes = maxEvidenceBytes();
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, message: IMAGE_ERROR_MESSAGES.empty(maxBytes) };
  if (input.size > maxBytes) return { ok: false, message: IMAGE_ERROR_MESSAGES.too_large(maxBytes) };
  try {
    const event = await checkEvent(projectId.data, input.eventId);
    if (!event.ok) return event;
    const storage = fileStorage();
    if (!storage.signedUpload) return { ok: true, mode: 'server' };
    // La extensión es orientativa: el tipo real se comprueba por el contenido al registrarla.
    const key = newInboxKey(projectId.data, IMAGE_TYPES[input.type as ImageMime] ?? 'jpg');
    const upload = await storage.signedUpload(key);
    return { ok: true, mode: 'direct', url: upload.url, key };
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
}

export type PlaceResult =
  | { ok: true; placed: number; failures: { inboxId: string; message: string }[] }
  | { ok: false; message: string };

/**
 * «Guardar en sus ítems»: guarda cada foto elegida en el ítem indicado. Cada una se comprueba y
 * se guarda por separado (en su propia transacción, con historial); las que no se pueden guardar
 * se quedan en la bandeja con su motivo.
 */
export async function placeInboxPhotos(input: {
  placements: readonly { inboxId: string; itemId: string }[];
  description?: string | null;
}): Promise<PlaceResult> {
  const placements = Array.isArray(input?.placements) ? input.placements : [];
  if (placements.length === 0) return { ok: false, message: 'Elige al menos una foto con su ítem.' };
  if (placements.length > MAX_PHOTOS_PER_BATCH) return { ok: false, message: `Guarda como máximo ${MAX_PHOTOS_PER_BATCH} fotos a la vez.` };
  const description = typeof input.description === 'string' && input.description.trim() !== '' ? input.description.trim() : null;
  if (description !== null && description.length > MAX_DESCRIPTION) return { ok: false, message: `Descripción: máximo ${MAX_DESCRIPTION} caracteres.` };

  const failures: { inboxId: string; message: string }[] = [];
  let placed = 0;
  for (const entry of placements) {
    const inboxId = idSchema('Foto').safeParse(entry?.inboxId);
    const itemId = idSchema('Ítem').safeParse(entry?.itemId);
    if (!inboxId.success || !itemId.success) return { ok: false, message: 'Solicitud no válida.' };
    const fail = (message: string) => failures.push({ inboxId: inboxId.data, message });
    try {
      const photo = await getInboxPhotoFile(db(), inboxId.data);
      if (!photo) {
        fail(GONE);
        continue;
      }
      const batch = await authorize('evidence.batch', { projectId: photo.projectId });
      if (!batch.ok) return batch;
      // Permiso sobre el ítem de destino: el empleado de campo solo en los suyos.
      const auth = await authorize('evidence.upload', { itemId: itemId.data });
      if (!auth.ok || !ownsPhoto(auth.user, photo)) {
        fail(FORBIDDEN);
        continue;
      }
      await withTransaction(db(), async (tx) => {
        const result = await placeInboxPhoto(tx, { inboxId: photo.id, itemId: itemId.data, description });
        await audit(tx, auth.user, 'evidence.place', 'item_evidences', result.evidenceId, {
          itemId: itemId.data,
          inboxId: photo.id,
          filename: result.filename,
          proposedItemId: photo.proposedItemId,
          batchId: photo.batchId,
        });
      });
      placed += 1;
    } catch (error) {
      if (error instanceof PlaceRuleError) {
        fail(
          error.code === 'gone'
            ? GONE
            : error.code === 'other_event'
              ? 'El ítem no es de este evento.'
              : `Esta fotografía ya está cargada en el ítem como «${error.filename ?? ''}».`,
        );
      } else if (getPgErrorCode(error) === PgErrorCode.uniqueViolation) {
        fail('Esta fotografía ya está cargada en el ítem.');
      } else if (getPgErrorCode(error) === PgErrorCode.checkViolation) {
        fail('Solo se pueden cargar fotografías en ítems de una matriz confirmada.');
      } else {
        fail(toUserMessage(error));
      }
    }
  }
  if (placed > 0) revalidatePath('/operacion', 'layout');
  return { ok: true, placed, failures };
}

/** Descarta una foto de la bandeja: se borra el archivo (la pantalla pide confirmación antes). */
export async function discardInboxPhoto(input: unknown): Promise<InlineResult> {
  const id = idSchema('Foto').safeParse(input);
  if (!id.success) return { ok: false, message: 'Foto no válida.' };
  try {
    const photo = await getInboxPhotoFile(db(), id.data);
    if (!photo) return { ok: false, message: GONE };
    const auth = await authorize('evidence.batch', { projectId: photo.projectId });
    if (!auth.ok) return auth;
    if (!ownsPhoto(auth.user, photo)) return { ok: false, message: FORBIDDEN };
    const deleted = await withTransaction(db(), async (tx) => {
      const file = await deleteInboxPhoto(tx, id.data);
      if (!file) return false;
      await audit(tx, auth.user, 'photo_inbox.discard', 'photo_inbox', id.data, { projectId: photo.projectId, filename: photo.originalFilename });
      const storage = fileStorage();
      if (file.storageProvider !== storage.provider) throw new Error('Proveedor de almacenamiento distinto');
      await storage.remove(file.storageKey);
      return true;
    });
    revalidatePath('/operacion', 'layout');
    return deleted ? { ok: true } : { ok: false, message: GONE };
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
}

/**
 * «Ubicar con IA», una tanda (PLAN.md, parte IA3). El navegador divide en tandas de hasta
 * PHOTOS_PER_REQUEST las fotos elegidas (como máximo MAX_PHOTOS_PER_BATCH por clic) y las envía una
 * tras otra, cada una con su clave de operación; el servidor procesa la tanda antes de responder.
 * Solo se aceptan fotos de la bandeja del evento que el usuario ve (las propias, para el empleado
 * de campo) y se ofrecen los ítems que ve en ese evento.
 */
export async function requestPhotoPlacement(input: {
  projectId: string;
  eventId: string | null;
  instructions: string;
  inboxIds: readonly string[];
  idempotencyKey: string;
}): Promise<{ ok: true; placed: number; total: number } | { ok: false; message: string }> {
  const projectId = idSchema('Proyecto').safeParse(input?.projectId);
  const key = idSchema('Operación').safeParse(input?.idempotencyKey);
  const ids = Array.isArray(input?.inboxIds) ? input.inboxIds.map((id) => idSchema('Foto').safeParse(id)) : [];
  if (!projectId.success || !key.success || ids.length === 0 || ids.length > PHOTOS_PER_REQUEST || ids.some((id) => !id.success)) {
    return { ok: false, message: 'Solicitud no válida.' };
  }
  const requested = new Set(ids.map((id) => id.data as string));
  const auth = await authorize('evidence.batch', { projectId: projectId.data });
  if (!auth.ok) return auth;
  const instructions = typeof input.instructions === 'string' && input.instructions.trim() !== '' ? input.instructions.trim() : null;
  if (instructions !== null && instructions.length > MAX_INSTRUCTIONS) return { ok: false, message: `Indicaciones: máximo ${MAX_INSTRUCTIONS} caracteres.` };
  try {
    const event = await checkEvent(projectId.data, input.eventId);
    if (!event.ok) return event;
    const eventId = event.event?.id ?? null;
    const photos = await listInboxPhotos(db(), {
      projectId: projectId.data,
      eventId,
      uploadedBy: scopeOf(auth.user).kind === 'all' ? null : auth.user.id,
    });
    const sent = photos.filter((photo) => requested.has(photo.id));
    if (sent.length === 0) return { ok: false, message: 'Esas fotos ya no están en la bandeja. Recarga la página.' };
    const view = await loadMatrixView(projectId.data, auth.user, eventId ?? undefined);
    const items = view && (view.event?.id ?? null) === eventId ? view.items : [];
    if (items.length === 0) return { ok: false, message: 'No hay ítems tuyos en este evento donde ubicar las fotos.' };

    const result = await placeTanda({
      projectId: projectId.data,
      eventId,
      eventName: event.event?.name ?? null,
      idempotencyKey: key.data,
      instructions,
      inboxIds: sent.map((photo) => photo.id),
      candidates: items.map((item) => ({
        itemId: item.id,
        code: item.code,
        rubro: item.rubro,
        producto: item.producto,
        subproducto: item.subproducto,
        descripcion: item.descripcion,
      })),
      createdBy: auth.user.id,
    });
    if (!result.ok) return result;
    revalidatePath('/operacion/ejecucion/bandeja');
    return { ok: true, placed: result.placed, total: result.total };
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
}
