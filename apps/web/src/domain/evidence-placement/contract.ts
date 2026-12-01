/**
 * Contrato de salida de la ubicación de fotos con IA (PLAN.md, parte IA2), independiente del
 * proveedor. Cada foto y cada ítem viajan con una referencia corta (F1, F2…; I1, I2…) que el
 * servidor traduce; la IA nunca ve identificadores internos.
 *
 * - `placementOutputSchema` (zod) valida la forma; `validatePlacementOutput` además exige que
 *   cada foto enviada aparezca una sola vez y que cada ítem sea uno de la lista enviada.
 * - `PLACEMENT_JSON_SCHEMA`: el mismo contrato en JSON Schema para la salida estructurada.
 *
 * Cualquier cambio de campos exige subir PLACEMENT_SCHEMA_VERSION.
 */
import { z } from 'zod';

export const PLACEMENT_SCHEMA_VERSION = 'evidence-placement-v1';

export const CONFIDENCES = ['alta', 'media', 'baja'] as const;
export type Confidence = (typeof CONFIDENCES)[number];

/** Límite del motivo que se guarda y se muestra. */
export const MAX_REASON = 300;

export const placementOutputSchema = z
  .object({
    fotos: z.array(
      z
        .object({
          foto: z.string(),
          item: z.string().nullable(),
          confianza: z.enum(CONFIDENCES),
          motivo: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export type PlacementOutput = z.infer<typeof placementOutputSchema>;

export interface PhotoPlacement {
  photoRef: string;
  /** Referencia del ítem (I1…), o null si la IA no la ubicó. */
  itemRef: string | null;
  confidence: Confidence;
  reason: string;
}

export type PlacementValidation = { ok: true; placements: PhotoPlacement[] } | { ok: false; issues: string[] };

/** Referencia corta de la foto n (desde 0). */
export const photoRef = (index: number) => `F${index + 1}`;
/** Referencia corta del ítem n (desde 0). */
export const itemRef = (index: number) => `I${index + 1}`;

/**
 * Valida la respuesta de una tanda: forma, una entrada por cada foto enviada (ni más ni menos) e
 * ítems de la lista. Un resultado parcial no se da por bueno (AGENTS.md §8).
 */
export function validatePlacementOutput(
  value: unknown,
  sent: { photoRefs: readonly string[]; itemRefs: ReadonlySet<string> },
): PlacementValidation {
  const parsed = placementOutputSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.slice(0, 20).map((issue) => `${issue.path.join('.') || '(raíz)'}: ${issue.message}`) };
  }
  const issues: string[] = [];
  const expected = new Set(sent.photoRefs);
  const seen = new Set<string>();
  const placements: PhotoPlacement[] = [];
  for (const entry of parsed.data.fotos) {
    if (!expected.has(entry.foto)) {
      issues.push(`Foto desconocida: ${entry.foto}`);
      continue;
    }
    if (seen.has(entry.foto)) {
      issues.push(`Foto repetida: ${entry.foto}`);
      continue;
    }
    seen.add(entry.foto);
    if (entry.item !== null && !sent.itemRefs.has(entry.item)) {
      issues.push(`Ítem inexistente para ${entry.foto}: ${entry.item}`);
      continue;
    }
    placements.push({
      photoRef: entry.foto,
      itemRef: entry.item,
      confidence: entry.confianza,
      reason: entry.motivo.trim().slice(0, MAX_REASON),
    });
  }
  const missing = sent.photoRefs.filter((ref) => !seen.has(ref));
  if (missing.length > 0) issues.push(`Faltan fotos en la respuesta: ${missing.join(', ')}`);
  return issues.length > 0 ? { ok: false, issues } : { ok: true, placements };
}

export const PLACEMENT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    fotos: {
      type: 'array',
      description: 'Una entrada por cada foto recibida, en el mismo orden.',
      items: {
        type: 'object',
        properties: {
          foto: { type: 'string', description: 'Referencia de la foto (F1, F2…).' },
          item: { type: ['string', 'null'], description: 'Referencia del ítem de la lista (I1, I2…) o null si no se puede ubicar con seguridad.' },
          confianza: { type: 'string', enum: [...CONFIDENCES], description: 'Qué tan segura es la ubicación.' },
          motivo: { type: 'string', description: 'Motivo breve: qué se ve en la foto que la relaciona con el ítem.' },
        },
        required: ['foto', 'item', 'confianza', 'motivo'],
        additionalProperties: false,
      },
    },
  },
  required: ['fotos'],
  additionalProperties: false,
} as const;
