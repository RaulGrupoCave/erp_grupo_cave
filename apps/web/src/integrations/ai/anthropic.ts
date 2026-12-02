/**
 * Adaptador de Anthropic (Claude) para la interfaz común de IA (AGENTS.md §8; PLAN.md, etapa C).
 *
 * - El PDF va como bloque `document` en base64 y las fotos como bloques `image`, cada una
 *   precedida de su referencia (F1, F2…).
 * - La forma de la respuesta se pide con salida estructurada (`output_config.format`) y el
 *   backend la vuelve a validar con zod (eso lo hace el servicio, no este adaptador).
 * - Se usa streaming porque las matrices largas necesitan mucha salida y así no se corta la
 *   conexión HTTP; `finalMessage()` devuelve el mensaje completo.
 * - Los reintentos del SDK están desactivados: los controla el orquestador (backoff acotado y
 *   solo para errores transitorios), igual que el tiempo máximo (`signal`).
 * - Sin respaldo automático a otro modelo: un rechazo se informa como error controlado y el
 *   modelo registrado en el intento es siempre el que respondió.
 */
import Anthropic from '@anthropic-ai/sdk';
import {
  AiProviderError,
  type AdapterFactory,
  type AiCapabilities,
  type AiProviderAdapter,
  type ExtractionResponse,
  type TokenUsage,
} from './types';

/** Límite de la petición de la API: 32 MB. El PDF crece un tercio en base64, más el prompt. */
const MAX_PDF_BYTES = 22 * 1024 * 1024;
/** Salida máxima para la ficha y la matriz (los modelos actuales admiten 128 000 con streaming). */
const EXTRACTION_MAX_TOKENS = 128_000;
/** Salida máxima para ubicar una tanda de fotos (una línea corta por foto). */
const PLACEMENT_MAX_TOKENS = 32_000;
/** El tiempo máximo lo impone el orquestador con `signal`; el del SDK solo es un tope alto. */
const SDK_TIMEOUT_MS = 60 * 60 * 1000;

type MessageStreamParams = Anthropic.MessageStreamParams;

/** Lo único que el adaptador usa del cliente; permite probarlo con un cliente simulado. */
export interface AnthropicMessagesClient {
  messages: {
    stream(
      params: MessageStreamParams,
      options?: { signal?: AbortSignal },
    ): { finalMessage(): Promise<Anthropic.Message>; readonly request_id?: string | null | undefined };
  };
}

const toBase64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

function retryAfterMs(headers: Headers | undefined): number | undefined {
  const value = headers?.get('retry-after');
  if (!value) return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** Traduce los errores del SDK a la clasificación común, por tipo y estado (nunca por texto). */
export function classifyAnthropicError(error: unknown, signal: AbortSignal): AiProviderError {
  if (error instanceof AiProviderError) return error;
  if (signal.aborted || error instanceof Anthropic.APIUserAbortError) {
    return new AiProviderError('timeout', 'Se canceló la llamada a Anthropic por tiempo máximo.', { cause: error });
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return new AiProviderError('transient', 'Sin conexión con Anthropic.', { cause: error });
  }
  if (error instanceof Anthropic.APIError) {
    const options = { cause: error, ...(error.requestID ? { providerRequestId: error.requestID } : {}) };
    const status = error.status;
    if (error.type === 'billing_error' || status === 402) {
      return new AiProviderError('permanent', 'La cuenta de Anthropic no tiene saldo suficiente.', options);
    }
    if (status === 413) return new AiProviderError('context_limit', 'El archivo supera el tamaño que acepta Anthropic.', options);
    if (status === 408 || status === 409 || status === 429 || (status !== undefined && status >= 500)) {
      const wait = retryAfterMs(error.headers);
      return new AiProviderError('transient', `Anthropic respondió ${status}.`, { ...options, ...(wait !== undefined ? { retryAfterMs: wait } : {}) });
    }
    return new AiProviderError('permanent', `Anthropic rechazó la solicitud (${status ?? 'sin estado'}).`, options);
  }
  return new AiProviderError('transient', 'Error inesperado al llamar a Anthropic.', { cause: error });
}

function usageOf(message: Anthropic.Message): TokenUsage {
  const input =
    message.usage.input_tokens + (message.usage.cache_creation_input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0);
  const output = message.usage.output_tokens;
  return { inputTokens: input, outputTokens: output, totalTokens: input + output };
}

/** Lee el JSON de la respuesta, o da el error controlado según el motivo de parada. */
function parseOutput(message: Anthropic.Message, requestId: string | null): ExtractionResponse {
  const ids = requestId ? { providerRequestId: requestId } : {};
  switch (message.stop_reason) {
    case 'refusal':
      throw new AiProviderError('refusal', 'El modelo se negó a responder.', ids);
    case 'max_tokens':
      throw new AiProviderError('incomplete', 'La respuesta superó el límite de salida.', ids);
    case 'model_context_window_exceeded':
      throw new AiProviderError('context_limit', 'El documento no cabe en el contexto del modelo.', ids);
    case 'end_turn':
    case 'stop_sequence':
      break;
    default:
      throw new AiProviderError('incomplete', `La respuesta terminó de forma inesperada (${message.stop_reason ?? 'sin motivo'}).`, ids);
  }
  const text = message.content
    .filter((block): block is Anthropic.TextBlock => block.type === 'text')
    .map((block) => block.text)
    .join('');
  let output: unknown;
  try {
    output = JSON.parse(text);
  } catch {
    throw new AiProviderError('invalid_output', 'La respuesta no es JSON.', { ...ids, rawText: text });
  }
  return { output, providerRequestId: requestId, providerResponseId: message.id, usage: usageOf(message) };
}

async function run(client: AnthropicMessagesClient, params: MessageStreamParams, signal: AbortSignal): Promise<ExtractionResponse> {
  let requestId: string | null = null;
  try {
    const stream = client.messages.stream(params, { signal });
    const message = await stream.finalMessage();
    requestId = stream.request_id ?? null;
    return parseOutput(message, requestId);
  } catch (error) {
    throw classifyAnthropicError(error, signal);
  }
}

const CAPABILITIES: AiCapabilities = { pdfInput: true, structuredOutput: true, maxPdfBytes: MAX_PDF_BYTES, imageInput: true };

export function createAnthropicAdapterWithClient(client: AnthropicMessagesClient): AiProviderAdapter {
  return {
    id: 'anthropic',
    // Todos los modelos actuales de Claude leen PDF e imágenes y admiten salida estructurada;
    // un modelo que no los admita devuelve un 400 que llega como error `permanent`.
    capabilities: () => CAPABILITIES,

    extract: (request) =>
      run(
        client,
        {
          model: request.model,
          max_tokens: EXTRACTION_MAX_TOKENS,
          system: request.prompt.system,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'document',
                  title: request.pdf.filename,
                  source: { type: 'base64', media_type: 'application/pdf', data: toBase64(request.pdf.bytes) },
                },
                { type: 'text', text: request.prompt.user },
              ],
            },
          ],
          output_config: { format: { type: 'json_schema', schema: request.schema.jsonSchema } },
        },
        request.signal,
      ),

    placeImages: (request) => {
      const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: request.user }];
      for (const image of request.images) {
        content.push({ type: 'text', text: `Foto ${image.ref}:` });
        content.push({ type: 'image', source: { type: 'base64', media_type: image.mimeType, data: toBase64(image.bytes) } });
      }
      return run(
        client,
        {
          model: request.model,
          max_tokens: PLACEMENT_MAX_TOKENS,
          system: request.system,
          messages: [{ role: 'user', content }],
          output_config: { format: { type: 'json_schema', schema: request.schema.jsonSchema } },
        },
        request.signal,
      );
    },
  };
}

export const createAnthropicAdapter: AdapterFactory = ({ apiKey }) =>
  createAnthropicAdapterWithClient(new Anthropic({ apiKey, maxRetries: 0, timeout: SDK_TIMEOUT_MS }));
