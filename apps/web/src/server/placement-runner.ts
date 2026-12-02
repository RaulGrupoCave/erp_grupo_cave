/**
 * Orquestación de la ubicación de fotos con IA (PLAN.md, partes IA2 e IA3). Cada pedido es UNA
 * tanda (hasta PHOTOS_PER_REQUEST fotos, una llamada a la IA) y se procesa completo antes de
 * responder, con un tiempo máximo que cabe en una función de Netlify (60 s, no configurable).
 * El navegador envía las tandas una tras otra; nada sigue corriendo después de responder.
 */
import sharp from 'sharp';
import {
  claimPhotoBatch,
  completePhotoBatch,
  createPhotoBatch,
  failPhotoBatch,
  failStalePhotoBatches,
  getPgErrorCode,
  listInboxPhotoFiles,
  PgErrorCode,
  withTransaction,
} from '@erp/db';
import { readAiConfig, toPlacementStatus, type AiConfig, type PublicAiStatus } from '@/integrations/ai/config';
import { getAdapterFactory } from '@/integrations/ai/registry';
import { PLACEMENT_SCHEMA_VERSION } from '@/domain/evidence-placement/contract';
import { CURRENT_PLACEMENT_PROMPT } from '@/prompts/evidencias-ubicacion';
import { db } from './db';
import { PLACEMENT_ERROR_MESSAGES, runPlacement, type PlacementItem } from './services/evidence-placement';
import { fileStorage } from './storage';
import { MAX_PHOTOS_PER_BATCH, PHOTOS_PER_REQUEST } from '@/lib/photo-batch';

export { MAX_PHOTOS_PER_BATCH, PHOTOS_PER_REQUEST };

interface RunnerState {
  active: Set<string>;
}

// En globalThis para sobrevivir a la recarga de módulos en desarrollo.
const store = globalThis as typeof globalThis & { __erpPlacementRunner?: RunnerState };
const state = (store.__erpPlacementRunner ??= { active: new Set() });

/**
 * Un pedido activo que no está en este proceso y lleva más de esto se da por interrumpido (por
 * ejemplo, si Netlify cortó la función). Debe superar con margen TANDA_TIMEOUT_MS.
 */
const STALE_SECONDS = 120;
/** Tiempo máximo de una tanda, reintentos incluidos: por debajo de los 60 s de Netlify. */
const TANDA_TIMEOUT_MS = 50_000;
/** Lado mayor de la foto que se envía a la IA (IA2-D3); el original no cambia. */
export const AI_IMAGE_MAX_SIDE = 1280;

export function placementStatus(): PublicAiStatus {
  return toPlacementStatus(readAiConfig(process.env, getAdapterFactory));
}

export async function sweepInterruptedPlacements(): Promise<void> {
  await failStalePhotoBatches(db(), {
    olderThanSeconds: STALE_SECONDS,
    runningIds: [...state.active],
    message: PLACEMENT_ERROR_MESSAGES.interrupted,
  });
}

/** Reduce la foto para la IA: respeta la orientación y descarta metadatos (incluida la ubicación). */
export async function prepareAiImage(bytes: Buffer): Promise<Uint8Array> {
  const data = await sharp(bytes, { failOn: 'error' })
    .rotate()
    .resize({ width: AI_IMAGE_MAX_SIDE, height: AI_IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .jpeg({ quality: 80, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(data);
}

function log(event: string, data: Record<string, unknown>): void {
  // Solo metadatos: nunca las fotos, las indicaciones ni credenciales.
  console.info(`[erp][ia] ${event}`, data);
}

export type PlacementTandaResult =
  | { ok: true; placed: number; total: number; repeated: boolean }
  | { ok: false; message: string };

/**
 * Crea (o recupera, por idempotencia) el pedido de una tanda y lo procesa antes de responder.
 * Un reintento con la misma clave no vuelve a llamar a la IA.
 */
export async function placeTanda(input: {
  projectId: string;
  eventId: string | null;
  eventName: string | null;
  idempotencyKey: string;
  instructions: string | null;
  inboxIds: readonly string[];
  candidates: readonly PlacementItem[];
  createdBy: string;
}): Promise<PlacementTandaResult> {
  const result = readAiConfig(process.env, getAdapterFactory);
  const status = toPlacementStatus(result);
  if (!result.ready || !status.ready) return { ok: false, message: `La IA no está lista para ubicar fotos. ${status.problems.join(' ')}` };
  const config: AiConfig = result.config;
  if (input.inboxIds.length === 0 || input.inboxIds.length > PHOTOS_PER_REQUEST) return { ok: false, message: 'Solicitud no válida.' };

  await sweepInterruptedPlacements();
  let created: { id: string; created: boolean; createdBy: string };
  try {
    created = await createPhotoBatch(db(), {
      projectId: input.projectId,
      eventId: input.eventId,
      idempotencyKey: input.idempotencyKey,
      instructions: input.instructions,
      inboxIds: input.inboxIds,
      candidateItemIds: input.candidates.map((item) => item.itemId),
      provider: config.provider,
      model: config.model,
      promptVersion: CURRENT_PLACEMENT_PROMPT.version,
      schemaVersion: PLACEMENT_SCHEMA_VERSION,
      createdBy: input.createdBy,
    });
  } catch (error) {
    if (getPgErrorCode(error) === PgErrorCode.uniqueViolation) return { ok: false, message: 'Ya tienes una ubicación en curso en este evento. Espera a que termine.' };
    throw error;
  }
  if (created.createdBy !== input.createdBy) return { ok: false, message: 'Operación no válida.' };
  if (!created.created) return { ok: true, placed: 0, total: 0, repeated: true };

  const batchId = created.id;
  log('ubicacion_creada', { batchId, provider: config.provider, model: config.model, prompt: CURRENT_PLACEMENT_PROMPT.version, fotos: input.inboxIds.length });
  state.active.add(batchId);
  try {
    // Fotos que siguen en la bandeja (pudieron descartarse o guardarse entretanto).
    const files = await listInboxPhotoFiles(db(), input.inboxIds);
    const byId = new Map(files.map((file) => [file.id, file]));
    const storage = fileStorage();
    const outcome = await runPlacement(
      {
        adapter: config.factory({ apiKey: config.apiKey }),
        model: config.model,
        prompt: CURRENT_PLACEMENT_PROMPT,
        timeoutMs: Math.min(config.timeoutMs, TANDA_TIMEOUT_MS),
        maxRetries: config.maxRetries,
        eventName: input.eventName,
        instructions: input.instructions,
        photos: files.map((file) => ({ inboxId: file.id })),
        candidates: input.candidates,
        photosPerCall: PHOTOS_PER_REQUEST,
        claim: (id) => claimPhotoBatch(db(), id),
        readImage: async (inboxId) => {
          const file = byId.get(inboxId);
          if (!file || file.storageProvider !== storage.provider) throw new Error('Foto no disponible');
          return prepareAiImage(await storage.read(file.storageKey));
        },
        complete: (id, raw, results, meta) => withTransaction(db(), (tx) => completePhotoBatch(tx, id, raw, results, meta)),
        fail: (id, error, meta) => failPhotoBatch(db(), id, { code: error.code, message: error.message, rawResponse: error.rawResponse ?? null }, meta),
        log,
      },
      batchId,
    );
    if (outcome.status === 'processed') return { ok: true, placed: outcome.placed, total: outcome.total, repeated: false };
    if (outcome.status === 'skipped') return { ok: true, placed: 0, total: 0, repeated: true };
    return { ok: false, message: PLACEMENT_ERROR_MESSAGES[outcome.code] };
  } catch (error) {
    log('ubicacion_no_iniciada', { batchId, name: error instanceof Error ? error.name : typeof error });
    await failPhotoBatch(db(), batchId, { code: 'internal', message: PLACEMENT_ERROR_MESSAGES.internal }).catch(() => false);
    return { ok: false, message: PLACEMENT_ERROR_MESSAGES.internal };
  } finally {
    state.active.delete(batchId);
  }
}
