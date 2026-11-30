/**
 * Utilidades de los respaldos (PLAN.md, parte S8): carpetas, retención, herramientas de
 * PostgreSQL (pg_dump / pg_restore) y sha256. Nunca registra ni devuelve contraseñas.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DbConfig } from '../../src/index.ts';

/** Nombre de la carpeta de una copia: AAAA-MM-DD_HHmm (hora de Guayaquil). */
export const COPY_NAME = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})$/;
export const INCOMPLETE_SUFFIX = '.incompleto';
export const MANIFEST_FILE = 'manifiesto.json';
export const DUMP_FILE = 'erp.dump';
export const AUTH_USERS_FILE = 'usuarios-auth.json';

export function copyName(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}_${get('hour')}${get('minute')}`;
}

export interface RetentionPolicy {
  /** Copias más recientes que se conservan siempre. */
  readonly weekly: number;
  /** Meses (los más recientes con copias) de los que se conserva la primera copia del mes. */
  readonly monthly: number;
}

export const DEFAULT_RETENTION: RetentionPolicy = { weekly: 8, monthly: 12 };

/**
 * Decide qué copias se conservan. Solo considera nombres con el formato de COPY_NAME; el resto
 * (copias incompletas, carpetas ajenas) no se toca. Devuelve los nombres a borrar.
 */
export function selectExpired(names: readonly string[], policy: RetentionPolicy = DEFAULT_RETENTION): string[] {
  const copies = names.filter((name) => COPY_NAME.test(name)).sort();
  const keep = new Set(copies.slice(-Math.max(policy.weekly, 1)));
  const firstOfMonth = new Map<string, string>();
  for (const name of copies) {
    const month = name.slice(0, 7);
    if (!firstOfMonth.has(month)) firstOfMonth.set(month, name);
  }
  const months = [...firstOfMonth.keys()].sort().slice(-Math.max(policy.monthly, 0));
  for (const month of months) keep.add(firstOfMonth.get(month)!);
  return copies.filter((name) => !keep.has(name));
}

export function readRetention(env: NodeJS.ProcessEnv = process.env): RetentionPolicy {
  const read = (name: string, fallback: number) => {
    const raw = env[name]?.trim();
    if (!raw) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || value > 1000) throw new Error(`${name} debe ser un entero entre 1 y 1000.`);
    return value;
  };
  return { weekly: read('BACKUP_KEEP_WEEKLY', DEFAULT_RETENTION.weekly), monthly: read('BACKUP_KEEP_MONTHLY', DEFAULT_RETENTION.monthly) };
}

/** Ruta local segura para un objeto de Storage: rechaza rutas absolutas, «..» y caracteres no válidos en Windows. */
export function safeObjectPath(root: string, bucket: string, name: string): string {
  const segments = [bucket, ...name.split('/')];
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || /[<>:"|?*\\\u0000-\u001f]/.test(segment)) {
      throw new Error(`Nombre de archivo no admitido: ${bucket}/${name}`);
    }
  }
  return path.join(root, ...segments);
}

export async function sha256File(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/** Carpeta de pg_dump/pg_restore: PG_BIN_DIR, la instalación habitual de PostgreSQL 18 o el PATH. */
export function pgBin(tool: 'pg_dump' | 'pg_restore'): string {
  const exe = process.platform === 'win32' ? `${tool}.exe` : tool;
  const configured = process.env['PG_BIN_DIR']?.trim();
  if (configured) return path.join(configured, exe);
  const usual = 'C:/Program Files/PostgreSQL/18/bin';
  if (process.platform === 'win32' && existsSync(path.join(usual, exe))) return path.join(usual, exe);
  return tool;
}

export interface PgConnection {
  readonly env: NodeJS.ProcessEnv;
  cleanup(): Promise<void>;
}

/**
 * Variables PG* para las herramientas de PostgreSQL. La contraseña va en PGPASSWORD (nunca en
 * la línea de comandos) y una base remota se verifica con la CA (sslmode=verify-full).
 */
export async function pgConnection(config: DbConfig, database?: string): Promise<PgConnection> {
  const url = new URL(config.connectionString);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: database ?? decodeURIComponent(url.pathname.replace(/^\//, '')),
    PGAPPNAME: 'erp_v1_respaldo',
    PGCONNECT_TIMEOUT: '20',
  };
  let tempDir: string | null = null;
  if (config.sslCa) {
    const file = process.env['DATABASE_SSL_CA_FILE']?.trim();
    if (file && !process.env['DATABASE_SSL_CA']?.trim()) {
      env['PGSSLROOTCERT'] = file;
    } else {
      tempDir = await mkdtemp(path.join(tmpdir(), 'erp-ca-'));
      env['PGSSLROOTCERT'] = path.join(tempDir, 'ca.crt');
      await writeFile(env['PGSSLROOTCERT'], config.sslCa, { mode: 0o600 });
    }
    env['PGSSLMODE'] = 'verify-full';
  } else {
    env['PGSSLMODE'] = 'disable';
  }
  return {
    env,
    cleanup: async () => {
      if (tempDir) await rm(tempDir, { recursive: true, force: true });
    },
  };
}

/** Ejecuta una herramienta y devuelve su salida; falla con su mensaje de error (sin variables de entorno). */
export function runTool(bin: string, args: readonly string[], env: NodeJS.ProcessEnv): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('error', (error) => reject(new Error(`No se pudo ejecutar ${path.basename(bin)}: ${error.message}. Indique su carpeta en PG_BIN_DIR.`)));
    child.on('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(`${path.basename(bin)} terminó con código ${code}: ${stderr.trim().slice(0, 2000)}`));
    });
  });
}

/** Versión principal de una herramienta de PostgreSQL («pg_dump (PostgreSQL) 18.4» → 18). */
export async function toolMajorVersion(bin: string): Promise<number> {
  const output = await runTool(bin, ['--version'], process.env);
  const match = /(\d+)(?:\.\d+)?/.exec(output);
  if (!match) throw new Error(`No se reconoce la versión de ${path.basename(bin)}.`);
  return Number(match[1]);
}

/** Carpeta indicada con --dir o BACKUP_DIR, relativa a donde se ejecutó el comando. */
export function resolveBackupDir(option: string | undefined, env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = option?.trim() || env['BACKUP_DIR']?.trim();
  if (!raw) return null;
  return path.resolve(env['INIT_CWD'] ?? process.cwd(), raw);
}

/** Quita del listado de pg_restore las políticas de un rol que no existe en la base de destino. */
export function filterRestoreList(list: string, missingRoles: readonly string[]): { list: string; skipped: string[] } {
  const skipped: string[] = [];
  const lines = list.split(/\r?\n/).map((line) => {
    if (line.startsWith(';') || !/\bPOLICY\b/.test(line)) return line;
    if (missingRoles.some((role) => line.includes(role))) {
      skipped.push(line.trim());
      return `;${line}`;
    }
    return line;
  });
  return { list: lines.join('\n'), skipped };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
