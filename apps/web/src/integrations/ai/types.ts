/**
 * Interfaz común de proveedores de IA (AGENTS.md §8). El dominio, la validación y la
 * persistencia solo conocen estos tipos; cada compañía se integra con un adaptador propio
 * que usa su SDK oficial y traduce esta interfaz a su API.
 */
import type { ExtractionPrompt } from '@/prompts/tdr-extraccion';

/** Clasificación de errores; determina si se reintenta y qué mensaje ve el usuario. */
export type AiErrorKind =
  /** Red, sobrecarga, límite de peticiones o error 5xx: se reintenta con espera. */
  | 'transient'
  /** Credenciales, modelo inexistente, petición inválida: no se reintenta. */
  | 'permanent'
  /** El modelo se negó a responder. */
  | 'refusal'
  /** La respuesta se cortó (límite de salida u otra causa). */
  | 'incomplete'
  /** El documento no cabe en el contexto del modelo o supera el tamaño de archivo. */
  | 'context_limit'
  /** La respuesta no es JSON. */
  | 'invalid_output'
  /** Se agotó el tiempo máximo. */
  | 'timeout'
  /** El modelo o el adaptador no admiten lo necesario (PDF, salida estructurada). */
  | 'unsupported';

export class AiProviderError extends Error {
  override name = 'AiProviderError';
  readonly kind: AiErrorKind;
  /** Espera sugerida por el proveedor antes de reintentar. */
  readonly retryAfterMs: number | undefined;
  readonly providerRequestId: string | undefined;
  /** Texto devuelto por el modelo cuando no se pudo interpretar (para ajustar el prompt). */
  readonly rawText: string | undefined;

  constructor(
    kind: AiErrorKind,
    message: string,
    options: { retryAfterMs?: number; providerRequestId?: string; rawText?: string; cause?: unknown } = {},
  ) {
    super(message, { cause: options.cause });
    this.kind = kind;
    this.retryAfterMs = options.retryAfterMs;
    this.providerRequestId = options.providerRequestId;
    this.rawText = options.rawText;
  }
}

/** Capacidades declaradas por el adaptador para un modelo. */
export interface AiCapabilities {
  /** Acepta el PDF como documento (texto e imágenes de páginas). */
  pdfInput: boolean;
  /** Admite salida estructurada con JSON Schema. */
  structuredOutput: boolean;
  /** Tamaño máximo de PDF que acepta, si se conoce. */
  maxPdfBytes: number | null;
  /** Acepta imágenes (fotos de evidencia, parte IA2). Sin declarar = no. */
  imageInput?: boolean;
}

export interface ExtractionRequest {
  model: string;
  pdf: { bytes: Uint8Array; filename: string };
  prompt: ExtractionPrompt;
  schema: { name: string; version: string; jsonSchema: Record<string, unknown> };
  /** Se aborta al superar el tiempo máximo. */
  signal: AbortSignal;
}

export interface TokenUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
}

/** Resultado normalizado: el JSON ya convertido (sin validar) y metadatos del proveedor. */
export interface ExtractionResponse {
  output: unknown;
  providerRequestId: string | null;
  providerResponseId: string | null;
  usage: TokenUsage | null;
}

/**
 * Ubicación de fotos de evidencia (PLAN.md, parte IA2). Las imágenes ya llegan reducidas y en
 * JPEG; cada una va precedida de su referencia (F1, F2…) en el orden de `images`.
 */
export interface ImagePlacementRequest {
  model: string;
  /** Instrucciones de sistema (prompt versionado). */
  system: string;
  /** Mensaje del usuario: indicaciones, lista de ítems y referencias de las fotos. */
  user: string;
  images: readonly { ref: string; bytes: Uint8Array; mimeType: 'image/jpeg' }[];
  schema: { name: string; version: string; jsonSchema: Record<string, unknown> };
  signal: AbortSignal;
}

export interface AiProviderAdapter {
  /** Identificador en minúsculas, igual a AI_PROVIDER y a tdr_extractions.provider. */
  readonly id: string;
  capabilities(model: string): AiCapabilities;
  extract(request: ExtractionRequest): Promise<ExtractionResponse>;
  /**
   * Propone el ítem de cada foto (parte IA2). Opcional: un adaptador que no lo implemente, o un
   * modelo sin `imageInput`, da un error controlado `unsupported`. Devuelve el JSON sin validar.
   */
  placeImages?(request: ImagePlacementRequest): Promise<ExtractionResponse>;
}

/** Crea el adaptador con la clave leída de .env (solo en el servidor). */
export type AdapterFactory = (options: { apiKey: string }) => AiProviderAdapter;
