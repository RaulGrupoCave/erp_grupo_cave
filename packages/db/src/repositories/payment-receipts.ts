import type { EvidenceMimeType } from '../domain.ts';
import type { StorageProvider } from './documents.ts';
import type { EvidenceInput } from './evidences.ts';
import type { Queryable } from './shared.ts';

/**
 * Fotografía del comprobante de pago de un ítem (Abastecimiento). Se guarda aparte de las
 * fotografías de cumplimiento (`item_evidences`) porque es un dato financiero.
 */
export interface PaymentReceipt {
  id: string;
  itemId: string;
  originalFilename: string;
  mimeType: EvidenceMimeType;
  sizeBytes: number;
  uploadedAt: Date;
  uploadedBy: string | null;
  uploadedByName: string | null;
}

/** Referencia completa al archivo, solo para el servidor. */
export interface PaymentReceiptFile extends PaymentReceipt {
  storageProvider: StorageProvider;
  storageKey: string;
}

/** Mismos datos que una fotografía de evidencia, sin descripción. */
export type PaymentReceiptInput = Omit<EvidenceInput, 'description'>;

const COLUMNS = `r.id, r.tdr_item_id AS "itemId", r.original_filename AS "originalFilename", r.mime_type AS "mimeType",
  r.size_bytes::float8 AS "sizeBytes", r.uploaded_at AS "uploadedAt", r.uploaded_by AS "uploadedBy", u.full_name AS "uploadedByName"`;
const FROM = `item_payment_receipts r LEFT JOIN app_users u ON u.id = r.uploaded_by`;

/** Comprobantes de los ítems de un proyecto, del más antiguo al más reciente. */
export async function listProjectPaymentReceipts(db: Queryable, projectId: string): Promise<PaymentReceipt[]> {
  const { rows } = await db.query<PaymentReceipt>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE tdr_item_project_id(r.tdr_item_id) = $1 ORDER BY r.uploaded_at, r.id`,
    [projectId],
  );
  return rows;
}

/** Comprobantes de un ítem, del más antiguo al más reciente. */
export async function listItemPaymentReceipts(db: Queryable, itemId: string): Promise<PaymentReceipt[]> {
  const { rows } = await db.query<PaymentReceipt>(`SELECT ${COLUMNS} FROM ${FROM} WHERE r.tdr_item_id = $1 ORDER BY r.uploaded_at, r.id`, [itemId]);
  return rows;
}

export async function getPaymentReceiptFile(db: Queryable, id: string): Promise<PaymentReceiptFile | null> {
  const { rows } = await db.query<PaymentReceiptFile>(
    `SELECT ${COLUMNS}, r.storage_provider AS "storageProvider", r.storage_key AS "storageKey" FROM ${FROM} WHERE r.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Busca el mismo comprobante (mismo hash) ya cargado en el ítem. */
export async function findPaymentReceiptByHash(
  db: Queryable,
  itemId: string,
  sha256: string,
): Promise<{ id: string; originalFilename: string } | null> {
  const { rows } = await db.query<{ id: string; originalFilename: string }>(
    `SELECT id, original_filename AS "originalFilename" FROM item_payment_receipts WHERE tdr_item_id = $1 AND sha256 = $2`,
    [itemId, sha256],
  );
  return rows[0] ?? null;
}

/** Registra un comprobante. La base solo lo admite sobre ítems de una matriz confirmada. */
export async function createPaymentReceipt(db: Queryable, input: PaymentReceiptInput): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO item_payment_receipts (tdr_item_id, storage_provider, storage_key, original_filename, mime_type, size_bytes, sha256, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [input.itemId, input.storageProvider, input.storageKey, input.originalFilename, input.mimeType, input.sizeBytes, input.sha256, input.uploadedBy],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('INSERT de comprobante sin resultado');
  return id;
}

/** Elimina el registro de un comprobante; devuelve la referencia del archivo o null si ya no existía. */
export async function deletePaymentReceipt(
  db: Queryable,
  id: string,
): Promise<Pick<PaymentReceiptFile, 'storageProvider' | 'storageKey'> | null> {
  const { rows } = await db.query<Pick<PaymentReceiptFile, 'storageProvider' | 'storageKey'>>(
    `DELETE FROM item_payment_receipts WHERE id = $1 RETURNING storage_provider AS "storageProvider", storage_key AS "storageKey"`,
    [id],
  );
  return rows[0] ?? null;
}
