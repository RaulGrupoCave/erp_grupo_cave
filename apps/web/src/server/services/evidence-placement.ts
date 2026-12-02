/**
 * Ubicación de fotos de la bandeja con IA (PLAN.md, parte IA2), independiente del proveedor y de
 * la base: todo lo externo llega por `PlacementDeps`, lo que permite probarlo con un adaptador
 * simulado y sin coste. El resultado es solo una propuesta: nada se guarda en un ítem aquí.
 */
import {
  itemRef,
  photoRef,
  PLACEMENT_JSON_SCHEMA,
  PLACEMENT_SCHEMA_VERSION,
  validatePlacementOutput,
  type Confidence,
} from '@/domain/evidence-placement/contract';
import { AiProviderError, type AiErrorKind, type AiProviderAdapter, type ExtractionResponse } from '@/integrations/ai/types';
import { buildPlacementMessage, type PlacementCandidate, type PlacementPrompt } from '@/prompts/evidencias-ubicacion';
import { backoffMs } from './tdr-extraction';

export type PlacementErrorCode = AiErrorKind | 'storage' | 'schema_mismatch' | 'interrupted' | 'internal';

/** Mensajes seguros para el usuario: sin detalles internos del proveedor. */
export const PLACEMENT_ERROR_MESSAGES: Record<PlacementErrorCode, string> = {
  transient: 'El proveedor de IA no respondió correctamente después de varios intentos. Inténtalo más tarde.',
  permanent: 'El proveedor de IA rechazó la solicitud. Revisa la clave, el modelo y el saldo de la cuenta del proveedor.',
  refusal: 'El modelo se negó a revisar las fotos.',
  incomplete: 'La respuesta del modelo quedó incompleta. Prueba con menos fotos.',
  context_limit: 'Las fotos o la lista de ítems superan el límite del modelo. Prueba con menos fotos.',
  invalid_output: 'La respuesta del modelo no es un JSON válido. Se guardó para revisar el prompt.',
  timeout: 'Se agotó el tiempo máximo. Prueba con menos fotos.',
  unsupported: 'El proveedor o el modelo configurados no admiten fotos.',
  storage: 'No se pudo leer alguna de las fotos de la bandeja.',
  schema_mismatch: 'La respuesta no ubicó bien todas las fotos (faltan, se repiten o señalan ítems inexistentes). Se guardó para revisar el prompt.',
  interrupted: 'La ubicación se interrumpió (por ejemplo, al reiniciar el servidor). Vuelve a pedirla.',
  internal: 'Error interno al ubicar las fotos.',
};

/** Fotos por llamada a la IA (IA2-D3): la lista de ítems viaja en cada tanda. */
export const PHOTOS_PER_CALL = 15;
/** Límite de texto inválido que se conserva para diagnóstico. */
const MAX_RAW_TEXT = 100_000;

export interface PlacementPhoto {
  inboxId: string;
}

export interface PlacementItem extends Omit<PlacementCandidate, 'ref'> {
  itemId: string;
}

export interface PlacementResult {
  inboxId: string;
  itemId: string | null;
  confidence: Confidence;
  reason: string;
}

export interface PlacementMeta {
  providerRequestId?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
  durationMs?: number | null;
}

export interface PlacementDeps {
  adapter: AiProviderAdapter;
  model: string;
  prompt: PlacementPrompt;
  timeoutMs: number;
  maxRetries: number;
  eventName: string | null;
  instructions: string | null;
  photos: readonly PlacementPhoto[];
  candidates: readonly PlacementItem[];
  claim(id: string): Promise<boolean>;
  /** Lee la foto y la devuelve reducida en JPEG. */
  readImage(inboxId: string): Promise<Uint8Array>;
  complete(id: string, raw: Record<string, unknown>, results: PlacementResult[], meta: PlacementMeta): Promise<boolean>;
  fail(id: string, error: { code: PlacementErrorCode; message: string; rawResponse?: Record<string, unknown> }, meta: PlacementMeta): Promise<boolean>;
  photosPerCall?: number;
  sleep?(ms: number, signal: AbortSignal): Promise<void>;
  now?(): number;
  log?(event: string, data: Record<string, unknown>): void;
}

export type PlacementOutcome = { status: 'processed'; placed: number; total: number } | { status: 'failed'; code: PlacementErrorCode } | { status: 'skipped' };

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });

const sum = (a: number | null | undefined, b: number | null | undefined) => (a == null && b == null ? null : (a ?? 0) + (b ?? 0));

class PlacementFailure extends Error {
  readonly code: PlacementErrorCode;
  readonly rawResponse: Record<string, unknown> | undefined;
  constructor(code: PlacementErrorCode, rawResponse?: Record<string, unknown>) {
    super(code);
    this.code = code;
    this.rawResponse = rawResponse;
  }
}

/**
 * Ejecuta un pedido: lo toma (`pending` → `processing`), envía las fotos por tandas con la lista
 * de ítems, reintenta solo errores transitorios dentro del tiempo máximo total, valida cada
 * respuesta contra el contrato y guarda la propuesta, o registra `failed` con un mensaje seguro.
 * Un resultado parcial no se guarda: si una tanda falla, falla el pedido.
 */
export async function runPlacement(deps: PlacementDeps, batchId: string): Promise<PlacementOutcome> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  const log = deps.log ?? (() => undefined);
  if (!(await deps.claim(batchId))) return { status: 'skipped' };

  const started = now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs);
  const meta: PlacementMeta = {};
  const elapsed = () => now() - started;

  const fail = async (code: PlacementErrorCode, rawResponse?: Record<string, unknown>): Promise<PlacementOutcome> => {
    await deps.fail(batchId, { code, message: PLACEMENT_ERROR_MESSAGES[code], ...(rawResponse ? { rawResponse } : {}) }, { ...meta, durationMs: elapsed() });
    log('ubicacion_fallida', { batchId, code, durationMs: elapsed() });
    return { status: 'failed', code };
  };

  async function call(request: Parameters<NonNullable<AiProviderAdapter['placeImages']>>[0]): Promise<ExtractionResponse> {
    const placeImages = deps.adapter.placeImages!.bind(deps.adapter);
    for (let attempt = 0; ; attempt++) {
      try {
        return await placeImages(request);
      } catch (error) {
        if (controller.signal.aborted) throw new PlacementFailure('timeout');
        if (!(error instanceof AiProviderError)) {
          log('ubicacion_error_inesperado', { batchId, name: error instanceof Error ? error.name : typeof error });
          throw new PlacementFailure('internal');
        }
        if (error.providerRequestId) meta.providerRequestId = error.providerRequestId;
        if (error.kind === 'transient' && attempt < deps.maxRetries) {
          log('ubicacion_reintento', { batchId, attempt: attempt + 1 });
          await sleep(backoffMs(attempt, error.retryAfterMs), controller.signal);
          if (controller.signal.aborted) throw new PlacementFailure('timeout');
          continue;
        }
        if (error.kind === 'invalid_output' && error.rawText !== undefined) {
          throw new PlacementFailure('invalid_output', { texto_no_json: error.rawText.slice(0, MAX_RAW_TEXT) });
        }
        throw new PlacementFailure(error.kind);
      }
    }
  }

  try {
    if (typeof deps.adapter.placeImages !== 'function' || !deps.adapter.capabilities(deps.model).imageInput) return await fail('unsupported');

    const candidates = deps.candidates.map((item, index) => ({ ...item, ref: itemRef(index) }));
    const itemByRef = new Map(candidates.map((item) => [item.ref, item.itemId]));
    const itemRefs = new Set(itemByRef.keys());
    const photos = deps.photos.map((photo, index) => ({ ...photo, ref: photoRef(index) }));
    const inboxByRef = new Map(photos.map((photo) => [photo.ref, photo.inboxId]));
    const size = Math.max(1, deps.photosPerCall ?? PHOTOS_PER_CALL);

    const results: PlacementResult[] = [];
    const tandas: Record<string, unknown>[] = [];
    for (let start = 0; start < photos.length; start += size) {
      const chunk = photos.slice(start, start + size);
      const images: { ref: string; bytes: Uint8Array; mimeType: 'image/jpeg' }[] = [];
      for (const photo of chunk) {
        try {
          images.push({ ref: photo.ref, bytes: await deps.readImage(photo.inboxId), mimeType: 'image/jpeg' });
        } catch {
          return await fail('storage');
        }
      }
      const photoRefs = chunk.map((photo) => photo.ref);
      const response = await call({
        model: deps.model,
        system: deps.prompt.system,
        user: buildPlacementMessage({ eventName: deps.eventName, instructions: deps.instructions, candidates, photoRefs }),
        images,
        schema: { name: 'ubicacion_fotos', version: PLACEMENT_SCHEMA_VERSION, jsonSchema: PLACEMENT_JSON_SCHEMA },
        signal: controller.signal,
      });
      meta.providerRequestId = response.providerRequestId ?? meta.providerRequestId ?? null;
      meta.inputTokens = sum(meta.inputTokens, response.usage?.inputTokens);
      meta.outputTokens = sum(meta.outputTokens, response.usage?.outputTokens);
      meta.totalTokens = sum(meta.totalTokens, response.usage?.totalTokens);

      const validation = validatePlacementOutput(response.output, { photoRefs, itemRefs });
      if (!validation.ok) {
        return await fail('schema_mismatch', { tandas, tanda_invalida: { fotos: photoRefs, salida_recibida: response.output, problemas: validation.issues } });
      }
      // Se conserva lo que devolvió el modelo (ya validado) junto con la correspondencia de referencias.
      tandas.push({ fotos: photoRefs, salida: response.output });
      for (const placement of validation.placements) {
        results.push({
          inboxId: inboxByRef.get(placement.photoRef)!,
          itemId: placement.itemRef ? (itemByRef.get(placement.itemRef) ?? null) : null,
          confidence: placement.confidence,
          reason: placement.reason,
        });
      }
    }

    const raw = {
      schema_version: PLACEMENT_SCHEMA_VERSION,
      fotos: Object.fromEntries(inboxByRef),
      items: Object.fromEntries(itemByRef),
      tandas,
    };
    await deps.complete(batchId, raw, results, { ...meta, durationMs: elapsed() });
    const placed = results.filter((result) => result.itemId !== null).length;
    log('ubicacion_procesada', { batchId, fotos: results.length, ubicadas: placed, durationMs: elapsed(), totalTokens: meta.totalTokens });
    return { status: 'processed', placed, total: results.length };
  } catch (error) {
    if (error instanceof PlacementFailure) return fail(error.code, error.rawResponse);
    log('ubicacion_error_interno', { batchId, name: error instanceof Error ? error.name : typeof error });
    return fail('internal').catch(() => ({ status: 'failed', code: 'internal' }) as const);
  } finally {
    clearTimeout(timer);
  }
}
