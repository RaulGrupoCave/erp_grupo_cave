import { revalidatePath } from 'next/cache';
import { createPaymentReceipt, findPaymentReceiptByHash, getItemProjectId, getPgErrorCode, PgErrorCode, withTransaction, type EvidenceInput } from '@erp/db';
import { IMAGE_ERROR_MESSAGES } from '@/lib/image';
import { audit, authorize } from '@/server/auth';
import { db } from '@/server/db';
import { toUserMessage } from '@/server/errors';
import { isSameOrigin, jsonError, UUID } from '@/server/http';
import { registerStoredEvidence, uploadEvidence } from '@/server/services/evidence-upload';
import { fileStorage, maxEvidenceBytes } from '@/server/storage';

import { RECEIPT_FOLDER } from '@/server/services/receipts';

/** Margen para las cabeceras multipart sobre el tamaño del archivo. */
const MULTIPART_OVERHEAD = 64 * 1024;

/**
 * Carga la fotografía del comprobante de pago de un ítem (multipart/form-data, campo "foto"), o
 * registra una ya subida directo al almacenamiento (JSON). Parte AB1: solo quien edita
 * Abastecimiento; se guarda aparte de las fotografías de Ejecución.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!isSameOrigin(request)) return jsonError(403, 'Origen no permitido.');
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, 'Ítem no encontrado.');
  const auth = await authorize('procurement.write', { itemId: id });
  if (!auth.ok) return jsonError(auth.status, auth.message);

  const maxBytes = maxEvidenceBytes();
  const tooLarge = () => jsonError(413, IMAGE_ERROR_MESSAGES.too_large(maxBytes));
  const length = Number(request.headers.get('content-length'));
  if (Number.isFinite(length) && length > maxBytes + MULTIPART_OVERHEAD) return tooLarge();
  const contentType = request.headers.get('content-type') ?? '';
  const direct = contentType.startsWith('application/json');
  if (!direct && !contentType.startsWith('multipart/form-data')) {
    return jsonError(400, 'Envía el comprobante como formulario.');
  }

  try {
    const projectId = await getItemProjectId(db(), id);
    if (!projectId) return jsonError(404, 'Ítem no encontrado.');

    const deps = {
      storage: fileStorage(),
      maxBytes,
      keyFolder: RECEIPT_FOLDER,
      receipt: true,
      findByHash: (itemId: string, sha256: string) => findPaymentReceiptByHash(db(), itemId, sha256),
      // Un comprobante no lleva descripción: createPaymentReceipt no la guarda.
      create: (input: EvidenceInput) =>
        withTransaction(db(), async (tx) => {
          const receiptId = await createPaymentReceipt(tx, input);
          await audit(tx, auth.user, 'payment_receipt.upload', 'item_payment_receipts', receiptId, { itemId: id, filename: input.originalFilename });
          return receiptId;
        }),
      isUniqueViolation: (error: unknown) => getPgErrorCode(error) === PgErrorCode.uniqueViolation,
    };
    const respond = (result: Awaited<ReturnType<typeof uploadEvidence>>) => {
      if (!result.ok) {
        const status = result.code === 'too_large' ? 413 : result.code === 'duplicate' ? 409 : result.code === 'invalid_key' ? 403 : 400;
        return jsonError(status, result.message);
      }
      revalidatePath('/operacion', 'layout');
      return Response.json({ ok: true, receiptId: result.evidenceId, filename: result.filename }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
    };

    // Comprobante que el navegador ya subió directo al almacenamiento (subida firmada).
    if (direct) {
      const body = (await request.json().catch(() => null)) as { key?: unknown; filename?: unknown } | null;
      if (!body || typeof body.key !== 'string' || typeof body.filename !== 'string') return jsonError(400, 'Datos del comprobante incompletos.');
      return respond(
        await registerStoredEvidence(deps, { projectId, itemId: id, key: body.key, name: body.filename, description: null, uploadedBy: auth.user.id }),
      );
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return jsonError(400, 'No se pudo leer el archivo enviado.');
    }
    const file = form.get('foto');
    if (!(file instanceof File)) return jsonError(400, 'Selecciona la fotografía del comprobante.');
    if (file.size > maxBytes) return tooLarge();

    return respond(
      await uploadEvidence(deps, {
        projectId,
        itemId: id,
        name: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        description: null,
        uploadedBy: auth.user.id,
      }),
    );
  } catch (error) {
    // La base solo admite comprobantes sobre ítems de una matriz confirmada.
    if (getPgErrorCode(error) === PgErrorCode.checkViolation) {
      return jsonError(409, 'Solo se pueden cargar comprobantes en ítems de una matriz confirmada.');
    }
    return jsonError(500, toUserMessage(error));
  }
}
