'use server';

import { revalidatePath } from 'next/cache';
import { deletePaymentReceipt, getItemProjectId, getPaymentReceiptFile, withTransaction } from '@erp/db';
import type { InlineResult } from '@/lib/action-state';
import { IMAGE_ERROR_MESSAGES, IMAGE_TYPES, type ImageMime } from '@/lib/image';
import { audit, authorize } from '../auth';
import { db } from '../db';
import { toUserMessage } from '../errors';
import { idSchema } from '../schemas';
import { newEvidenceKey } from '../services/evidence-upload';
import { RECEIPT_FOLDER } from '../services/receipts';
import { fileStorage, maxEvidenceBytes } from '../storage';
import type { EvidenceUploadTarget } from './evidences';

const GONE = 'El comprobante ya no existe. Recarga la página.';

/**
 * Elimina el comprobante de pago de un ítem (la pantalla pide confirmación antes). Solo quien
 * edita Abastecimiento. El archivo se borra dentro de la transacción: si falla, el registro se
 * conserva.
 */
export async function removePaymentReceipt(input: unknown): Promise<InlineResult> {
  const id = idSchema('Comprobante').safeParse(input);
  if (!id.success) return { ok: false, message: 'Comprobante no válido.' };
  try {
    const receipt = await getPaymentReceiptFile(db(), id.data);
    if (!receipt) return { ok: false, message: GONE };
    const auth = await authorize('procurement.write', { itemId: receipt.itemId });
    if (!auth.ok) return auth;

    const deleted = await withTransaction(db(), async (tx) => {
      const file = await deletePaymentReceipt(tx, id.data);
      if (!file) return false;
      await audit(tx, auth.user, 'payment_receipt.delete', 'item_payment_receipts', id.data, {
        itemId: receipt.itemId,
        filename: receipt.originalFilename,
      });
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
 * Prepara la subida de un comprobante, igual que `prepareEvidenceUpload`: con almacenamiento
 * remoto, un permiso de un solo uso para enviarlo directo; con almacenamiento local, por el servidor.
 */
export async function preparePaymentReceiptUpload(input: { itemId: string; size: number; type: string }): Promise<EvidenceUploadTarget> {
  const itemId = idSchema('Ítem').safeParse(input?.itemId);
  if (!itemId.success) return { ok: false, message: 'Ítem no válido.' };
  const auth = await authorize('procurement.write', { itemId: itemId.data });
  if (!auth.ok) return auth;
  const maxBytes = maxEvidenceBytes();
  if (!Number.isFinite(input.size) || input.size <= 0) return { ok: false, message: IMAGE_ERROR_MESSAGES.empty(maxBytes) };
  if (input.size > maxBytes) return { ok: false, message: IMAGE_ERROR_MESSAGES.too_large(maxBytes) };
  try {
    const storage = fileStorage();
    if (!storage.signedUpload) return { ok: true, mode: 'server' };
    const projectId = await getItemProjectId(db(), itemId.data);
    if (!projectId) return { ok: false, message: 'Ítem no encontrado.' };
    const extension = IMAGE_TYPES[input.type as ImageMime] ?? 'jpg';
    const key = newEvidenceKey(projectId, itemId.data, extension, RECEIPT_FOLDER);
    const upload = await storage.signedUpload(key);
    return { ok: true, mode: 'direct', url: upload.url, key };
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
}
