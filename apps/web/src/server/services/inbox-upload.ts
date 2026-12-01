/**
 * Carga de fotos a la bandeja de un evento (PLAN.md, parte IA2). Mismas garantías que las
 * fotografías de un ítem (`evidence-upload.ts`): tipo por contenido, hash contra repetidas,
 * clave opaca y sin archivos huérfanos si el registro falla.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { InboxPhotoInput } from '@erp/db';
import type { FileStorage } from '@/integrations/storage/types';
import { IMAGE_ERROR_MESSAGES, IMAGE_TYPES, sanitizeImageFilename, validateImage, type ImageValidationError } from '@/lib/image';

export interface InboxUploadDeps {
  storage: FileStorage;
  maxBytes: number;
  findByHash(projectId: string, sha256: string): Promise<{ id: string; originalFilename: string } | null>;
  create(input: InboxPhotoInput): Promise<string>;
  isUniqueViolation(error: unknown): boolean;
}

export type InboxUploadResult =
  | { ok: true; inboxId: string; filename: string }
  | { ok: false; code: ImageValidationError | 'duplicate' | 'missing' | 'invalid_key'; message: string };

const UUID_PART = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const EXTENSIONS = [...new Set(Object.values(IMAGE_TYPES))].join('|');

const duplicate = (filename: string): InboxUploadResult => ({
  ok: false,
  code: 'duplicate',
  message: `Esta foto ya está en la bandeja como «${filename}».`,
});

/** Clave opaca de una foto de la bandeja (bucket privado de evidencias, carpeta `bandeja/`). */
export function newInboxKey(projectId: string, extension: string): string {
  return `evidencias/bandeja/${projectId}/${randomUUID()}.${extension}`;
}

/** ¿La clave es la de una foto nueva de la bandeja de ese proyecto? Impide registrar archivos ajenos. */
export function isInboxKeyFor(key: string, projectId: string): boolean {
  return new RegExp(`^evidencias/bandeja/${projectId}/${UUID_PART}\\.(${EXTENSIONS})$`).test(key);
}

interface Target {
  projectId: string;
  eventId: string | null;
  name: string;
  uploadedBy: string;
}

async function register(deps: InboxUploadDeps, target: Target, key: string, bytes: Uint8Array, discard: () => Promise<void>): Promise<InboxUploadResult> {
  const checked = validateImage(bytes, deps.maxBytes);
  if (!checked.ok) {
    await discard();
    return { ok: false, code: checked.error, message: IMAGE_ERROR_MESSAGES[checked.error](deps.maxBytes) };
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const filename = sanitizeImageFilename(target.name, checked.mime);
  const existing = await deps.findByHash(target.projectId, sha256);
  if (existing) {
    await discard();
    return duplicate(existing.originalFilename);
  }
  try {
    const inboxId = await deps.create({
      projectId: target.projectId,
      eventId: target.eventId,
      storageProvider: deps.storage.provider,
      storageKey: key,
      originalFilename: filename,
      mimeType: checked.mime,
      sizeBytes: bytes.length,
      sha256,
      uploadedBy: target.uploadedBy,
    });
    return { ok: true, inboxId, filename };
  } catch (error) {
    await discard();
    // Carga simultánea de la misma foto: la restricción única de la base lo detecta.
    if (deps.isUniqueViolation(error)) return duplicate(filename);
    throw error;
  }
}

/** Valida la foto enviada al servidor, la guarda en el almacenamiento privado y la registra. */
export async function uploadInboxPhoto(deps: InboxUploadDeps, input: Target & { bytes: Uint8Array }): Promise<InboxUploadResult> {
  const checked = validateImage(input.bytes, deps.maxBytes);
  if (!checked.ok) return { ok: false, code: checked.error, message: IMAGE_ERROR_MESSAGES[checked.error](deps.maxBytes) };
  const key = newInboxKey(input.projectId, IMAGE_TYPES[checked.mime]);
  await deps.storage.put(key, input.bytes);
  return register(deps, input, key, input.bytes, () => deps.storage.remove(key).catch(() => undefined));
}

/** Registra una foto que el navegador ya subió directamente al almacenamiento (subida firmada). */
export async function registerStoredInboxPhoto(deps: InboxUploadDeps, input: Target & { key: string }): Promise<InboxUploadResult> {
  if (!isInboxKeyFor(input.key, input.projectId)) return { ok: false, code: 'invalid_key', message: 'La foto no corresponde a este proyecto.' };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await deps.storage.read(input.key));
  } catch {
    return { ok: false, code: 'missing', message: 'La foto no llegó al almacenamiento. Vuelve a intentarlo.' };
  }
  return register(deps, input, input.key, bytes, () => deps.storage.remove(input.key).catch(() => undefined));
}
