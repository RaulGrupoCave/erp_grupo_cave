/**
 * Restauración de prueba (PLAN.md, S8-5): restaura una copia en una base LOCAL aparte y comprueba
 * que coincide con su manifiesto. Nunca toca la base de desarrollo ni Supabase.
 *
 *   pnpm db:restore:check --dir="RUTA"                 (la copia más reciente de RUTA/copias)
 *   pnpm db:restore:check --copia="RUTA/copias/2026-11-30_2300"
 *
 * Requisito, una sola vez (pgAdmin, como postgres):
 *   CREATE DATABASE erp_restauracion OWNER grupo_cave;
 *
 * Cada prueba reemplaza el esquema restaurado en erp_restauracion (y solo ahí).
 */
import { readdir, readFile, rm, stat, writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createPool, loadDbConfig, summarizeConnection } from '../../src/index.ts';
import { COPY_NAME, filterRestoreList, MANIFEST_FILE, pgBin, pgConnection, resolveBackupDir, runTool, safeObjectPath, sha256File } from './lib.ts';

const RESTORE_DB_PREFIX = 'erp_restauracion';
const PRODUCTION_ONLY_ROLES = ['erp_app'];
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

interface Manifest {
  esquema: string;
  tablas: Record<string, number>;
  volcado: { file: string; sha256: string };
}

async function latestCopy(root: string): Promise<string> {
  const copies = path.join(root, 'copias');
  const names = (await readdir(copies)).filter((name) => COPY_NAME.test(name)).sort();
  if (names.length === 0) throw new Error(`No hay copias en ${copies}.`);
  return path.join(copies, names.at(-1)!);
}

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { dir: { type: 'string' }, copia: { type: 'string' }, base: { type: 'string', default: RESTORE_DB_PREFIX } } });
  const database = values.base!;
  if (!database.startsWith(RESTORE_DB_PREFIX) || !/^[a-z0-9_]+$/.test(database)) {
    throw new Error(`La base de prueba debe llamarse ${RESTORE_DB_PREFIX}… (minúsculas, dígitos y «_»).`);
  }
  const copy = values.copia
    ? path.resolve(process.env['INIT_CWD'] ?? process.cwd(), values.copia)
    : await latestCopy(resolveBackupDir(values.dir) ?? (() => { throw new Error('Indique --dir="RUTA" o --copia="RUTA".'); })());
  const manifest = JSON.parse(await readFile(path.join(copy, MANIFEST_FILE), 'utf8')) as Manifest;
  const dumpPath = path.join(copy, manifest.volcado.file);
  console.log(`Copia: ${copy}`);

  const problems: string[] = [];
  const dumpHash = await sha256File(dumpPath);
  if (dumpHash !== manifest.volcado.sha256) throw new Error('El volcado no coincide con el sha256 del manifiesto: la copia está dañada.');
  console.log('  Volcado íntegro (sha256 igual al manifiesto).');

  const local = loadDbConfig('dev');
  if (!LOOPBACK.has(summarizeConnection(local.connectionString).host.toLowerCase())) {
    throw new Error('La restauración de prueba solo se hace en una base local (DATABASE_URL debe apuntar a este equipo).');
  }
  const target = { ...local, schema: manifest.esquema, connectionString: withDatabase(local.connectionString, database) };
  const pool = createPool(target, { max: 1 });
  const connection = await pgConnection(target, database);
  const tempDir = await mkdtemp(path.join(tmpdir(), 'erp-restore-'));
  try {
    try {
      await pool.query('SELECT 1');
    } catch {
      throw new Error(`No se pudo entrar a la base ${database}. Créela una vez en pgAdmin como postgres: CREATE DATABASE ${database} OWNER ${summarizeConnection(local.connectionString).user};`);
    }
    const { rows: roles } = await pool.query<{ rolname: string }>(`SELECT rolname FROM pg_roles WHERE rolname = ANY($1)`, [PRODUCTION_ONLY_ROLES]);
    const missing = PRODUCTION_ONLY_ROLES.filter((role) => !roles.some((row) => row.rolname === role));

    // Esquema validado por el patrón del manifiesto antes de usarlo en SQL.
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(manifest.esquema)) throw new Error('Esquema del manifiesto no válido.');
    await pool.query(`DROP SCHEMA IF EXISTS "${manifest.esquema}" CASCADE`);

    const restore = pgBin('pg_restore');
    const { list, skipped } = filterRestoreList(await runTool(restore, ['--list', dumpPath], process.env), missing);
    const listFile = path.join(tempDir, 'lista.txt');
    await writeFile(listFile, list, 'utf8');
    await runTool(restore, ['--no-owner', '--no-privileges', '--exit-on-error', '--no-password', `--use-list=${listFile}`, `--dbname=${database}`, dumpPath], connection.env);
    console.log(`  Restaurado en ${database}.${manifest.esquema}${skipped.length ? ` (omitidas ${skipped.length} políticas del rol ${missing.join(', ')}, que solo existe en Supabase)` : ''}.`);

    for (const [table, expected] of Object.entries(manifest.tablas)) {
      const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM "${manifest.esquema}"."${table.replace(/"/g, '""')}"`).catch(() => ({ rows: [{ n: '-1' }] }));
      const actual = Number(rows[0]!.n);
      if (actual !== expected) problems.push(`Tabla ${table}: ${actual} filas restauradas, el manifiesto dice ${expected}.`);
    }
    console.log(`  Filas: ${Object.keys(manifest.tablas).length} tablas comparadas con el manifiesto.`);

    const { rows: triggers } = await pool.query<{ n: string }>(
      `SELECT count(*) AS n FROM pg_trigger WHERE tgrelid = to_regclass($1) AND NOT tgisinternal`,
      [`"${manifest.esquema}".audit_log`],
    );
    if (Number(triggers[0]!.n) === 0) problems.push('audit_log quedó sin su trigger de solo agregar.');
    else console.log('  audit_log conserva su protección (trigger).');

    const filesRoot = path.join(copy, '..', '..', 'archivos');
    if (await stat(filesRoot).then(() => true, () => false)) {
      let checked = 0;
      for (const table of ['tdr_documents', 'item_evidences', 'item_payment_receipts']) {
        const { rows } = await pool.query<{ key: string; sha256: string }>(
          `SELECT storage_key AS key, sha256 FROM "${manifest.esquema}".${table} WHERE storage_provider = 'supabase'`,
        );
        for (const row of rows) {
          const [bucket, ...rest] = row.key.split('/');
          const file = safeObjectPath(filesRoot, bucket!, rest.join('/'));
          const hash = await sha256File(file).catch(() => null);
          if (hash !== row.sha256) problems.push(`Archivo ${row.key}: ${hash ? 'contenido distinto' : 'no está en la copia'}.`);
          checked += 1;
        }
      }
      console.log(`  Archivos: ${checked} comprobados con el sha256 de la base restaurada.`);
    } else {
      console.log('  Archivos: sin carpeta «archivos» junto a la copia (no se comprobaron).');
    }
  } finally {
    await pool.end();
    await connection.cleanup();
    await rm(tempDir, { recursive: true, force: true });
  }

  for (const problem of problems) console.log(`  PROBLEMA ${problem}`);
  console.log(problems.length ? `\nRestauración con ${problems.length} problema(s).` : '\nRestauración correcta.');
  return problems.length ? 1 : 0;
}

function withDatabase(connectionString: string, database: string): string {
  const url = new URL(connectionString);
  url.pathname = `/${database}`;
  return url.toString();
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(`\nError: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
