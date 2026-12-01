/**
 * Bandeja de fotos por evento y pedidos de ubicación con IA (PLAN.md, parte IA2; migración 0017).
 * La IA solo deja una propuesta en la bandeja; guardar una foto en su ítem es siempre una acción
 * del usuario (`placeInboxPhoto`).
 */
import type { EvidenceMimeType } from '../domain.ts';
import type { StorageProvider } from './documents.ts';
import type { Queryable } from './shared.ts';

export const PLACEMENT_CONFIDENCES = ['alta', 'media', 'baja'] as const;
export type PlacementConfidence = (typeof PLACEMENT_CONFIDENCES)[number];

export const PHOTO_BATCH_STATUSES = ['pending', 'processing', 'processed', 'failed'] as const;
export type PhotoBatchStatus = (typeof PHOTO_BATCH_STATUSES)[number];

/** Foto de la bandeja (sin la referencia interna al archivo). */
export interface InboxPhoto {
  id: string;
  projectId: string;
  eventId: string | null;
  originalFilename: string;
  mimeType: EvidenceMimeType;
  sizeBytes: number;
  uploadedBy: string;
  uploadedByName: string | null;
  uploadedAt: Date;
  batchId: string | null;
  proposedItemId: string | null;
  proposedConfidence: PlacementConfidence | null;
  proposedReason: string | null;
  version: number;
}

export interface InboxPhotoFile extends InboxPhoto {
  storageProvider: StorageProvider;
  storageKey: string;
  sha256: string;
}

export interface InboxPhotoInput {
  projectId: string;
  eventId: string | null;
  storageProvider: StorageProvider;
  storageKey: string;
  originalFilename: string;
  mimeType: EvidenceMimeType;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
}

/** Qué parte de la bandeja se ve: un proyecto, un evento (null = sin eventos) y, para el campo, solo lo propio. */
export interface InboxFilter {
  projectId: string;
  eventId: string | null;
  /** Solo las fotos que subió este usuario; null = todas. */
  uploadedBy: string | null;
}

const COLUMNS = `p.id, p.project_id AS "projectId", p.event_id AS "eventId", p.original_filename AS "originalFilename",
  p.mime_type AS "mimeType", p.size_bytes::float8 AS "sizeBytes", p.uploaded_by AS "uploadedBy", u.full_name AS "uploadedByName",
  p.uploaded_at AS "uploadedAt", p.batch_id AS "batchId", p.proposed_item_id AS "proposedItemId",
  p.proposed_confidence AS "proposedConfidence", p.proposed_reason AS "proposedReason", p.version`;
const FILE_COLUMNS = `${COLUMNS}, p.storage_provider AS "storageProvider", p.storage_key AS "storageKey", p.sha256`;
const FROM = `photo_inbox p LEFT JOIN app_users u ON u.id = p.uploaded_by`;
const WHERE_FILTER = `p.project_id = $1 AND p.event_id IS NOT DISTINCT FROM $2 AND ($3::uuid IS NULL OR p.uploaded_by = $3)`;

const filterParams = (filter: InboxFilter) => [filter.projectId, filter.eventId, filter.uploadedBy];

export async function listInboxPhotos(db: Queryable, filter: InboxFilter): Promise<InboxPhoto[]> {
  const { rows } = await db.query<InboxPhoto>(
    `SELECT ${COLUMNS} FROM ${FROM} WHERE ${WHERE_FILTER} ORDER BY p.uploaded_at, p.id`,
    filterParams(filter),
  );
  return rows;
}

/** Fotos de la bandeja con la referencia a su archivo (solo servidor), en el orden de carga. */
export async function listInboxPhotoFiles(db: Queryable, ids: readonly string[]): Promise<InboxPhotoFile[]> {
  if (ids.length === 0) return [];
  const { rows } = await db.query<InboxPhotoFile>(
    `SELECT ${FILE_COLUMNS} FROM ${FROM} WHERE p.id = ANY($1::uuid[]) ORDER BY p.uploaded_at, p.id`,
    [ids],
  );
  return rows;
}

export async function countInboxPhotos(db: Queryable, filter: InboxFilter): Promise<number> {
  const { rows } = await db.query<{ count: number }>(`SELECT count(*)::int AS count FROM photo_inbox p WHERE ${WHERE_FILTER}`, filterParams(filter));
  return rows[0]?.count ?? 0;
}

export async function getInboxPhotoFile(db: Queryable, id: string): Promise<InboxPhotoFile | null> {
  const { rows } = await db.query<InboxPhotoFile>(`SELECT ${FILE_COLUMNS} FROM ${FROM} WHERE p.id = $1`, [id]);
  return rows[0] ?? null;
}

/** Busca la misma foto (mismo hash) ya subida a la bandeja del proyecto. */
export async function findInboxPhotoByHash(
  db: Queryable,
  projectId: string,
  sha256: string,
): Promise<{ id: string; originalFilename: string } | null> {
  const { rows } = await db.query<{ id: string; originalFilename: string }>(
    `SELECT id, original_filename AS "originalFilename" FROM photo_inbox WHERE project_id = $1 AND sha256 = $2`,
    [projectId, sha256],
  );
  return rows[0] ?? null;
}

export async function createInboxPhoto(db: Queryable, input: InboxPhotoInput): Promise<string> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO photo_inbox (project_id, event_id, storage_provider, storage_key, original_filename, mime_type, size_bytes, sha256, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      input.projectId,
      input.eventId,
      input.storageProvider,
      input.storageKey,
      input.originalFilename,
      input.mimeType,
      input.sizeBytes,
      input.sha256,
      input.uploadedBy,
    ],
  );
  const id = rows[0]?.id;
  if (!id) throw new Error('INSERT de foto de bandeja sin resultado');
  return id;
}

/** Quita la foto de la bandeja. Devuelve la referencia del archivo para borrarlo, o null si ya no estaba. */
export async function deleteInboxPhoto(
  db: Queryable,
  id: string,
): Promise<Pick<InboxPhotoFile, 'storageProvider' | 'storageKey'> | null> {
  const { rows } = await db.query<Pick<InboxPhotoFile, 'storageProvider' | 'storageKey'>>(
    `DELETE FROM photo_inbox WHERE id = $1 RETURNING storage_provider AS "storageProvider", storage_key AS "storageKey"`,
    [id],
  );
  return rows[0] ?? null;
}

export type PlaceRuleCode = 'gone' | 'other_event' | 'duplicate';

export class PlaceRuleError extends Error {
  override name = 'PlaceRuleError';
  readonly code: PlaceRuleCode;
  readonly filename: string | null;
  constructor(code: PlaceRuleCode, filename: string | null = null) {
    super(`No se pudo guardar la foto en el ítem (${code}).`);
    this.code = code;
    this.filename = filename;
  }
}

/**
 * Guarda una foto de la bandeja en un ítem: la quita de la bandeja y la registra como fotografía
 * del ítem con el mismo archivo (no se copia). Conserva quién la subió, para que el empleado de
 * campo pueda seguir eliminando las suyas. Debe llamarse dentro de una transacción.
 */
export async function placeInboxPhoto(
  db: Queryable,
  input: { inboxId: string; itemId: string; description: string | null },
): Promise<{ evidenceId: string; filename: string }> {
  const { rows } = await db.query<InboxPhotoFile & { itemProjectId: string | null; itemEventId: string | null }>(
    `SELECT ${FILE_COLUMNS}, tdr_item_project_id(i.id) AS "itemProjectId", i.event_id AS "itemEventId"
       FROM ${FROM} LEFT JOIN tdr_items i ON i.id = $2
      WHERE p.id = $1
        FOR UPDATE OF p`,
    [input.inboxId, input.itemId],
  );
  const photo = rows[0];
  if (!photo) throw new PlaceRuleError('gone');
  if (photo.itemProjectId !== photo.projectId || photo.itemEventId !== photo.eventId) throw new PlaceRuleError('other_event');
  const duplicate = await db.query<{ originalFilename: string }>(
    `SELECT original_filename AS "originalFilename" FROM item_evidences WHERE tdr_item_id = $1 AND sha256 = $2`,
    [input.itemId, photo.sha256],
  );
  if (duplicate.rows[0]) throw new PlaceRuleError('duplicate', duplicate.rows[0].originalFilename);
  await db.query(`DELETE FROM photo_inbox WHERE id = $1`, [photo.id]);
  const inserted = await db.query<{ id: string }>(
    `INSERT INTO item_evidences (tdr_item_id, storage_provider, storage_key, original_filename, mime_type, size_bytes, sha256, description, uploaded_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [
      input.itemId,
      photo.storageProvider,
      photo.storageKey,
      photo.originalFilename,
      photo.mimeType,
      photo.sizeBytes,
      photo.sha256,
      input.description,
      photo.uploadedBy,
    ],
  );
  const evidenceId = inserted.rows[0]?.id;
  if (!evidenceId) throw new Error('INSERT de fotografía sin resultado');
  return { evidenceId, filename: photo.originalFilename };
}

// ---------------------------------------------------------------------------------------------
// Pedidos de ubicación con IA
// ---------------------------------------------------------------------------------------------

export interface PhotoBatchInput {
  projectId: string;
  eventId: string | null;
  idempotencyKey: string;
  instructions: string | null;
  inboxIds: readonly string[];
  candidateItemIds: readonly string[];
  provider: string;
  model: string;
  promptVersion: string;
  schemaVersion: string;
  createdBy: string;
}

export interface PhotoBatch {
  id: string;
  projectId: string;
  eventId: string | null;
  status: PhotoBatchStatus;
  instructions: string | null;
  inboxIds: string[];
  candidateItemIds: string[];
  provider: string;
  model: string;
  promptVersion: string;
  errorCode: string | null;
  errorMessage: string | null;
  totalTokens: number | null;
  durationMs: number | null;
  createdBy: string;
  createdAt: Date;
  finishedAt: Date | null;
}

const BATCH_SELECT = `
  SELECT id, project_id AS "projectId", event_id AS "eventId", status, instructions, inbox_ids AS "inboxIds",
         candidate_item_ids AS "candidateItemIds", provider, model, prompt_version AS "promptVersion",
         error_code AS "errorCode", error_message AS "errorMessage", total_tokens AS "totalTokens",
         duration_ms AS "durationMs", created_by AS "createdBy", created_at AS "createdAt", finished_at AS "finishedAt"
    FROM photo_batches`;

/**
 * Crea un pedido `pending`. Con la misma clave de idempotencia (doble clic o reintento) devuelve
 * el existente. Si el usuario ya tiene uno en curso en ese evento, PostgreSQL rechaza la
 * inserción (photo_batches_one_active).
 */
export async function createPhotoBatch(db: Queryable, input: PhotoBatchInput): Promise<{ id: string; created: boolean; createdBy: string }> {
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO photo_batches (project_id, event_id, idempotency_key, instructions, inbox_ids, candidate_item_ids,
                                provider, model, prompt_version, schema_version, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [
      input.projectId,
      input.eventId,
      input.idempotencyKey,
      input.instructions,
      input.inboxIds,
      input.candidateItemIds,
      input.provider,
      input.model,
      input.promptVersion,
      input.schemaVersion,
      input.createdBy,
    ],
  );
  if (rows[0]) return { id: rows[0].id, created: true, createdBy: input.createdBy };
  const existing = await db.query<{ id: string; createdBy: string }>(
    `SELECT id, created_by AS "createdBy" FROM photo_batches WHERE idempotency_key = $1`,
    [input.idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row) throw new Error('Pedido no encontrado tras conflicto de idempotencia');
  return { ...row, created: false };
}

export async function getPhotoBatch(db: Queryable, id: string): Promise<PhotoBatch | null> {
  const { rows } = await db.query<PhotoBatch>(`${BATCH_SELECT} WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/** Último pedido del usuario en ese proyecto y evento. */
export async function getLatestPhotoBatch(
  db: Queryable,
  filter: { projectId: string; eventId: string | null; createdBy: string },
): Promise<PhotoBatch | null> {
  const { rows } = await db.query<PhotoBatch>(
    `${BATCH_SELECT} WHERE project_id = $1 AND event_id IS NOT DISTINCT FROM $2 AND created_by = $3
      ORDER BY created_at DESC, id DESC LIMIT 1`,
    [filter.projectId, filter.eventId, filter.createdBy],
  );
  return rows[0] ?? null;
}

/** Pasa de `pending` a `processing`. Devuelve false si otro proceso ya lo tomó. */
export async function claimPhotoBatch(db: Queryable, id: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE photo_batches SET status = 'processing', started_at = now() WHERE id = $1 AND status = 'pending'`,
    [id],
  );
  return rowCount === 1;
}

export interface PhotoBatchMeta {
  providerRequestId?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  durationMs?: number | null;
}

export interface PlacementProposal {
  inboxId: string;
  itemId: string | null;
  confidence: PlacementConfidence;
  reason: string;
}

const count = (value: number | null | undefined) => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null);

/**
 * Guarda la respuesta original (validada) y deja la propuesta en las fotos que siguen en la
 * bandeja. Solo acepta ítems candidatos del pedido. Debe llamarse dentro de una transacción.
 */
export async function completePhotoBatch(
  db: Queryable,
  id: string,
  rawResponse: Record<string, unknown>,
  proposals: readonly PlacementProposal[],
  meta: PhotoBatchMeta,
): Promise<boolean> {
  const { rows } = await db.query<{ inboxIds: string[]; candidateItemIds: string[] }>(
    `UPDATE photo_batches
        SET status = 'processed', raw_response = $2, provider_request_id = $3, input_tokens = $4, output_tokens = $5,
            total_tokens = $6, duration_ms = $7, finished_at = now()
      WHERE id = $1 AND status = 'processing'
      RETURNING inbox_ids AS "inboxIds", candidate_item_ids AS "candidateItemIds"`,
    [
      id,
      JSON.stringify(rawResponse),
      meta.providerRequestId ?? null,
      count(meta.inputTokens),
      count(meta.outputTokens),
      count(meta.totalTokens),
      count(meta.durationMs),
    ],
  );
  const batch = rows[0];
  if (!batch) return false;
  const inboxIds = new Set(batch.inboxIds);
  const candidates = new Set(batch.candidateItemIds);
  for (const proposal of proposals) {
    if (!inboxIds.has(proposal.inboxId)) continue;
    const itemId = proposal.itemId && candidates.has(proposal.itemId) ? proposal.itemId : null;
    await db.query(
      `UPDATE photo_inbox SET batch_id = $2, proposed_item_id = $3, proposed_confidence = $4, proposed_reason = $5 WHERE id = $1`,
      [proposal.inboxId, id, itemId, proposal.confidence, proposal.reason.slice(0, 500) || null],
    );
  }
  return true;
}

/** Marca el pedido como `failed` con un código y un mensaje seguro. */
export async function failPhotoBatch(
  db: Queryable,
  id: string,
  error: { code: string; message: string; rawResponse?: Record<string, unknown> | null },
  meta: PhotoBatchMeta = {},
): Promise<boolean> {
  const { rowCount } = await db.query(
    `UPDATE photo_batches
        SET status = 'failed', error_code = $2, error_message = $3, raw_response = COALESCE(raw_response, $4),
            provider_request_id = COALESCE($5, provider_request_id), input_tokens = $6, output_tokens = $7,
            total_tokens = $8, duration_ms = $9, finished_at = now()
      WHERE id = $1 AND status IN ('pending', 'processing')`,
    [
      id,
      error.code,
      error.message,
      error.rawResponse ? JSON.stringify(error.rawResponse) : null,
      meta.providerRequestId ?? null,
      count(meta.inputTokens),
      count(meta.outputTokens),
      count(meta.totalTokens),
      count(meta.durationMs),
    ],
  );
  return rowCount === 1;
}

/** Marca como interrumpidos los pedidos activos antiguos que no corren en este proceso. */
export async function failStalePhotoBatches(
  db: Queryable,
  options: { olderThanSeconds: number; runningIds: string[]; message: string },
): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `UPDATE photo_batches
        SET status = 'failed', error_code = 'interrupted', error_message = $3, finished_at = now()
      WHERE status IN ('pending', 'processing')
        AND COALESCE(started_at, created_at) < now() - make_interval(secs => $1)
        AND NOT (id = ANY($2::uuid[]))
      RETURNING id`,
    [options.olderThanSeconds, options.runningIds, options.message],
  );
  return rows.map((row) => row.id);
}
