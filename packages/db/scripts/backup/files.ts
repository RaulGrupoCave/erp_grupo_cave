/**
 * Copia incremental de los archivos de Supabase Storage (fotos, comprobantes y PDF de TDR) a
 * <carpeta>/archivos/<bucket>/<ruta>. Lista los objetos con SQL (storage.objects) y los descarga
 * con la API de Storage y la clave secreta. Nunca borra nada: ni en Supabase ni en la copia (un
 * archivo eliminado en Supabase se conserva aquí). Cada archivo se comprueba con el sha256 que
 * guarda la base (tdr_documents, item_evidences, item_payment_receipts).
 */
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createPool, type DbConfig } from '../../src/index.ts';
import { safeObjectPath, sha256File } from './lib.ts';

const RECORD_TABLES = ['tdr_documents', 'item_evidences', 'item_payment_receipts'] as const;
const CONCURRENCY = 4;

export interface FilesBackup {
  readonly total: number;
  readonly bytes: number;
  readonly downloaded: number;
  readonly verified: number;
  /** Archivos en Storage sin registro en la base (se copian igual). */
  readonly withoutRecord: string[];
  /** Registros de la base cuyo archivo no está en Storage. */
  readonly missing: string[];
  /** Archivos cuyo contenido no coincide con el sha256 o el tamaño registrados. */
  readonly mismatched: string[];
  readonly errors: string[];
}

interface StorageObject {
  readonly bucket: string;
  readonly name: string;
  readonly size: number;
}

export interface StorageCredentials {
  readonly url: string;
  readonly secretKey: string;
}

export function readStorageCredentials(env: NodeJS.ProcessEnv = process.env): StorageCredentials {
  const url = env['SUPABASE_URL']?.trim();
  const secretKey = env['SUPABASE_SERVICE_ROLE_KEY']?.trim();
  if (!url || !secretKey) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env para copiar los archivos.');
  return { url: url.replace(/\/+$/, ''), secretKey };
}

async function download(credentials: StorageCredentials, object: StorageObject, destination: string): Promise<void> {
  const encoded = object.name.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(`${credentials.url}/storage/v1/object/${encodeURIComponent(object.bucket)}/${encoded}`, {
    headers: { Authorization: `Bearer ${credentials.secretKey}`, apikey: credentials.secretKey },
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const partial = `${destination}.partial`;
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(partial, Buffer.from(await response.arrayBuffer()));
  await rename(partial, destination);
}

async function sizeOf(file: string): Promise<number | null> {
  try {
    return (await stat(file)).size;
  } catch {
    return null;
  }
}

export async function backupFiles(config: DbConfig, credentials: StorageCredentials, root: string): Promise<FilesBackup> {
  const pool = createPool(config, { max: 1 });
  let objects: StorageObject[];
  const records = new Map<string, { sha256: string; size: number }>();
  try {
    objects = (
      await pool.query<{ bucket: string; name: string; size: string | null }>(
        `SELECT bucket_id AS bucket, name, (metadata->>'size') AS size FROM storage.objects ORDER BY bucket_id, name`,
      )
    ).rows.map((row) => ({ bucket: row.bucket, name: row.name, size: Number(row.size ?? -1) }));
    for (const table of RECORD_TABLES) {
      const { rows } = await pool.query<{ key: string; sha256: string; size: string }>(
        `SELECT storage_key AS key, sha256, size_bytes::text AS size FROM "${config.schema}".${table} WHERE storage_provider = 'supabase'`,
      );
      for (const row of rows) records.set(row.key, { sha256: row.sha256, size: Number(row.size) });
    }
  } finally {
    await pool.end();
  }

  const result = {
    total: objects.length,
    bytes: 0,
    downloaded: 0,
    verified: 0,
    withoutRecord: [] as string[],
    missing: [] as string[],
    mismatched: [] as string[],
    errors: [] as string[],
  };
  const present = new Set(objects.map((object) => `${object.bucket}/${object.name}`));
  result.missing = [...records.keys()].filter((key) => !present.has(key)).sort();

  const queue = [...objects];
  const worker = async () => {
    for (let object = queue.shift(); object; object = queue.shift()) {
      const key = `${object.bucket}/${object.name}`;
      let destination: string | null = null;
      try {
        destination = safeObjectPath(root, object.bucket, object.name);
        const record = records.get(key);
        if (!record) result.withoutRecord.push(key);
        const expectedSize = record?.size ?? object.size;
        let localSize = await sizeOf(destination);
        let hash = localSize === expectedSize ? await sha256File(destination) : null;
        const matches = () => (record ? hash === record.sha256 : localSize === expectedSize);
        if (!matches()) {
          await download(credentials, object, destination);
          result.downloaded += 1;
          localSize = await sizeOf(destination);
          hash = await sha256File(destination);
        }
        result.bytes += localSize ?? 0;
        if (matches()) {
          if (record) result.verified += 1;
        } else {
          result.mismatched.push(key);
        }
      } catch (error) {
        if (destination) await rm(`${destination}.partial`, { force: true }).catch(() => undefined);
        result.errors.push(`${key}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  result.withoutRecord.sort();
  result.mismatched.sort();
  return result;
}
