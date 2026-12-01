import { revalidatePath } from 'next/cache';
import { createInboxPhoto, findInboxPhotoByHash, getPgErrorCode, listProjectEvents, PgErrorCode, withTransaction } from '@erp/db';
import { IMAGE_ERROR_MESSAGES } from '@/lib/image';
import { audit, authorize } from '@/server/auth';
import { db } from '@/server/db';
import { toUserMessage } from '@/server/errors';
import { isSameOrigin, jsonError, UUID } from '@/server/http';
import { isInboxKeyFor, registerStoredInboxPhoto, uploadInboxPhoto, type InboxUploadResult } from '@/server/services/inbox-upload';
import { fileStorage, maxEvidenceBytes } from '@/server/storage';

/** Margen para las cabeceras multipart sobre el tamaño del archivo. */
const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * Sube una foto a la bandeja de un evento del proyecto (PLAN.md, parte IA2): multipart con los
 * campos «foto» y «evento», o JSON con la clave de una foto ya subida directamente al
 * almacenamiento (`key`, `filename`, `evento`).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Origen no permitido.');
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, 'Proyecto no encontrado.');
  const auth = await authorize('evidence.batch', { projectId: id });
  if (!auth.ok) return jsonError(auth.status, auth.message);

  const maxBytes = maxEvidenceBytes();
  const length = Number(request.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes + MULTIPART_OVERHEAD) return jsonError(413, IMAGE_ERROR_MESSAGES.too_large(maxBytes));
  const contentType = request.headers.get('content-type') ?? '';
  const direct = contentType.startsWith('application/json');
  if (!direct && !contentType.startsWith('multipart/form-data')) return jsonError(400, 'Envía la foto como formulario.');

  try {
    const events = await listProjectEvents(db(), id);
    // Evento de la bandeja: uno del proyecto o, si el proyecto no tiene eventos, ninguno (null).
    const checkEvent = (value: unknown): string | null | undefined => {
      if (events.length === 0) return value == null || value === '' ? null : undefined;
      return events.find((event) => event.id === value)?.id;
    };
    const deps = {
      storage: fileStorage(),
      maxBytes,
      findByHash: (projectId: string, sha256: string) => findInboxPhotoByHash(db(), projectId, sha256),
      create: (input: Parameters<typeof createInboxPhoto>[1]) =>
        withTransaction(db(), async (tx) => {
          const inboxId = await createInboxPhoto(tx, input);
          await audit(tx, auth.user, 'photo_inbox.upload', 'photo_inbox', inboxId, { projectId: id, eventId: input.eventId, filename: input.originalFilename });
          return inboxId;
        }),
      isUniqueViolation: (error: unknown) => getPgErrorCode(error) === PgErrorCode.uniqueViolation,
    };
    const respond = (result: InboxUploadResult) => {
      if (!result.ok) {
        const status = result.code === 'too_large' ? 413 : result.code === 'duplicate' ? 409 : result.code === 'invalid_key' ? 403 : 400;
        return jsonError(status, result.message);
      }
      revalidatePath('/operacion/ejecucion', 'layout');
      return Response.json({ ok: true, inboxId: result.inboxId, filename: result.filename }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    };

    if (direct) {
      const body = (await request.json().catch(() => null)) as { key?: unknown; filename?: unknown; evento?: unknown } | null;
      if (!body || typeof body.key !== 'string' || typeof body.filename !== 'string') return jsonError(400, 'Datos de la foto incompletos.');
      const eventId = checkEvent(body.evento);
      if (eventId === undefined) {
        // No dejar huérfana la foto ya subida (solo si la clave es de la bandeja de este proyecto).
        if (isInboxKeyFor(body.key, id)) await deps.storage.remove(body.key).catch(() => undefined);
        return jsonError(400, 'Evento no válido.');
      }
      return respond(await registerStoredInboxPhoto(deps, { projectId: id, eventId, key: body.key, name: body.filename, uploadedBy: auth.user.id }));
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonError(400, 'No se pudo leer el archivo enviado.');
    }
    const file = form.get('foto');
    if (!(file instanceof File)) return jsonError(400, 'Selecciona una foto.');
    if (file.size > maxBytes) return jsonError(413, IMAGE_ERROR_MESSAGES.too_large(maxBytes));
    const eventId = checkEvent(form.get('evento'));
    if (eventId === undefined) return jsonError(400, 'Evento no válido.');
    return respond(
      await uploadInboxPhoto(deps, { projectId: id, eventId, name: file.name, bytes: new Uint8Array(await file.arrayBuffer()), uploadedBy: auth.user.id }),
    );
  } catch (error) {
    return jsonError(500, toUserMessage(error));
  }
}
