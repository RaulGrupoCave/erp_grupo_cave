/**
 * Orquestación de la ubicación de fotos con IA (PLAN.md, parte IA2), con el mismo patrón que la
 * extracción del TDR (R-D7): crea el pedido, lo encola con un límite de concurrencia y lo procesa
 * en segundo plano en el proceso del servidor; la pantalla consulta el estado. Antes de usarlo
 * publicado hay que revisar los límites de duración del hosting.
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

interface RunnerState {
  active: Set<string>;
  running: number;
  queue: (() => Promise<void>)[];
}

// En globalThis para sobrevivir a la recarga de módulos en desarrollo.
const store = globalThis as typeof globalThis & { __erpPlacementRunner?: RunnerState };
const state = (store.__erpPlacementRunner ??= { active: new Set(), running: 0, queue: [] });

/** Un pedido activo que no está en este proceso y lleva más de esto se da por interrumpido. */
const STALE_SECONDS = 120;
/** Fotos por pedido (IA2-D3). */
export const MAX_PHOTOS_PER_BATCH = 60;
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

function pump(maxConcurrency: number): void {
  while (state.running < maxConcurrency && state.queue.length > 0) {
    const job = state.queue.shift()!;
    state.running++;
    void job().finally(() => {
      state.running--;
      pump(maxConcurrency);
    });
  }
}

function log(event: string, data: Record<string, unknown>): void {
  // Solo metadatos: nunca las fotos, las indicaciones ni credenciales.
  console.info(`[erp][ia] ${event}`, data);
}

interface Job {
  batchId: string;
  inboxIds: readonly string[];
  candidates: readonly PlacementItem[];
  eventName: string | null;
  instructions: string | null;
}

function enqueue(config: AiConfig, job: Job): void {
  state.active.add(job.batchId);
  state.queue.push(async () => {
    try {
      // Fotos que siguen en la bandeja (pudieron descartarse o guardarse mientras esperaba).
      const files = await listInboxPhotoFiles(db(), job.inboxIds);
      const byId = new Map(files.map((file) => [file.id, file]));
      const storage = fileStorage();
      await runPlacement(
        {
          adapter: config.factory({ apiKey: config.apiKey }),
          model: config.model,
          prompt: CURRENT_PLACEMENT_PROMPT,
          timeoutMs: config.timeoutMs,
          maxRetries: config.maxRetries,
          eventName: job.eventName,
          instructions: job.instructions,
          photos: files.map((file) => ({ inboxId: file.id })),
          candidates: job.candidates,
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
        job.batchId,
      );
    } catch (error) {
      log('ubicacion_no_iniciada', { batchId: job.batchId, name: error instanceof Error ? error.name : typeof error });
      await failPhotoBatch(db(), job.batchId, { code: 'internal', message: PLACEMENT_ERROR_MESSAGES.internal }).catch(() => false);
    } finally {
      state.active.delete(job.batchId);
    }
  });
  pump(config.maxConcurrency);
}

export type StartPlacementResult = { ok: true; batchId: string } | { ok: false; message: string };

/** Crea (o recupera, por idempotencia) un pedido de ubicación y lo encola. */
export async function startPlacement(input: {
  projectId: string;
  eventId: string | null;
  eventName: string | null;
  idempotencyKey: string;
  instructions: string | null;
  inboxIds: readonly string[];
  candidates: readonly PlacementItem[];
  createdBy: string;
}): Promise<StartPlacementResult> {
  const result = readAiConfig(process.env, getAdapterFactory);
  const status = toPlacementStatus(result);
  if (!result.ready || !status.ready) return { ok: false, message: `La IA no está lista para ubicar fotos. ${status.problems.join(' ')}` };
  const config = result.config;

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
  if (created.created) {
    log('ubicacion_creada', { batchId: created.id, provider: config.provider, model: config.model, prompt: CURRENT_PLACEMENT_PROMPT.version, fotos: input.inboxIds.length });
    enqueue(config, { batchId: created.id, inboxIds: input.inboxIds, candidates: input.candidates, eventName: input.eventName, instructions: input.instructions });
  }
  return { ok: true, batchId: created.id };
}
