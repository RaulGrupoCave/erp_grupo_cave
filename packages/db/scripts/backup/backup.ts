/**
 * Respaldo semanal de producción (PLAN.md, parte S8): base (esquema erp) y archivos de Storage.
 *
 *   pnpm backup --dir="D:/OneDrive/Respaldos CAVE ERP"     (o BACKUP_DIR en .env)
 *   pnpm backup --dir=... --solo-base                       (sin archivos)
 *   pnpm backup --dir=... --target=dev                      (base local, para ensayar)
 *
 * Estructura de la carpeta:
 *   copias/AAAA-MM-DD_HHmm/   erp.dump, manifiesto.json, usuarios-auth.json  (con retención)
 *   archivos/<bucket>/…        copia incremental de Storage (nunca se borra)
 *   registro.log               una línea por ejecución
 *
 * Solo lee de Supabase. Código de salida: 0 bien, 1 falló, 2 copia hecha con avisos.
 */
import { appendFile, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadDbConfig } from '../../src/index.ts';
import { backupDatabase } from './database.ts';
import { backupFiles, readStorageCredentials, type FilesBackup } from './files.ts';
import { COPY_NAME, copyName, formatBytes, INCOMPLETE_SUFFIX, MANIFEST_FILE, readRetention, resolveBackupDir, selectExpired } from './lib.ts';

const MANIFEST_FORMAT = 1;

async function log(root: string, line: string): Promise<void> {
  console.log(line);
  await appendFile(path.join(root, 'registro.log'), `${new Date().toISOString()}  ${line}\n`, 'utf8').catch(() => undefined);
}

async function applyRetention(copies: string): Promise<string[]> {
  const entries = await readdir(copies, { withFileTypes: true });
  const complete: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory() || !COPY_NAME.test(entry.name)) continue;
    // Solo copias creadas por este script (con manifiesto).
    if (await stat(path.join(copies, entry.name, MANIFEST_FILE)).then(() => true, () => false)) complete.push(entry.name);
  }
  const expired = selectExpired(complete, readRetention());
  for (const name of expired) await rm(path.join(copies, name), { recursive: true, force: true });
  return expired;
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      dir: { type: 'string' },
      target: { type: 'string', default: 'supabase' },
      'solo-base': { type: 'boolean', default: false },
    },
  });
  if (values.target !== 'supabase' && values.target !== 'dev') throw new Error('Use --target=supabase (por omisión) o --target=dev.');
  const root = resolveBackupDir(values.dir);
  if (!root) {
    throw new Error('Indique la carpeta de respaldos: pnpm backup --dir="RUTA" o BACKUP_DIR=RUTA en .env.');
  }
  if (!(await stat(root).then((info) => info.isDirectory(), () => false))) {
    throw new Error(`La carpeta de respaldos no existe o no está disponible: ${root}. Créela (o conecte la unidad) y vuelva a intentarlo.`);
  }

  const config = loadDbConfig(values.target);
  const withFiles = values.target === 'supabase' && !values['solo-base'];
  const credentials = withFiles ? readStorageCredentials() : null;
  const started = Date.now();
  const name = copyName(new Date());
  const copies = path.join(root, 'copias');
  const final = path.join(copies, name);
  const working = `${final}${INCOMPLETE_SUFFIX}`;
  if (await stat(final).then(() => true, () => false)) throw new Error(`Ya existe la copia ${name}; espere un minuto y vuelva a intentarlo.`);
  await mkdir(working, { recursive: true });

  try {
    console.log(`Respaldo ${name} (${values.target}) en ${root}`);
    const database = await backupDatabase(config, working);
    console.log(`  Base: ${formatBytes(database.dump.bytes)}, ${Object.keys(database.tables).length} tablas, ${database.migrations.length} migraciones.`);

    let files: FilesBackup | null = null;
    if (credentials) {
      files = await backupFiles(config, credentials, path.join(root, 'archivos'));
      console.log(`  Archivos: ${files.total} (${formatBytes(files.bytes)}), ${files.downloaded} nuevos, ${files.verified} verificados con sha256.`);
    }

    const warnings = [
      ...(files?.errors.map((error) => `Archivo no copiado: ${error}`) ?? []),
      ...(files?.mismatched.map((key) => `Archivo distinto de su registro (sha256 o tamaño): ${key}`) ?? []),
      ...(files?.missing.map((key) => `Registro sin archivo en Storage: ${key}`) ?? []),
    ];
    const manifest = {
      formato: MANIFEST_FORMAT,
      creado: new Date().toISOString(),
      duracionSegundos: Math.round((Date.now() - started) / 1000),
      origen: { destino: values.target, host: database.host, base: database.database, servidor: database.serverVersion, pgDump: database.pgDumpVersion },
      esquema: database.schema,
      migraciones: database.migrations,
      tablas: database.tables,
      volcado: database.dump,
      usuariosAuth: database.authUsers,
      archivos: files && {
        carpeta: '../../archivos',
        total: files.total,
        bytes: files.bytes,
        descargados: files.downloaded,
        verificados: files.verified,
        sinRegistro: files.withoutRecord,
        faltantes: files.missing,
        distintos: files.mismatched,
        errores: files.errors,
      },
      avisos: warnings,
    };
    await writeFile(path.join(working, MANIFEST_FILE), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    await rename(working, final);

    const expired = await applyRetention(copies);
    const summary =
      `OK ${name}: base ${formatBytes(database.dump.bytes)}` +
      (files ? `, archivos ${files.total} (${files.downloaded} nuevos)` : '') +
      (expired.length ? `, retención: borradas ${expired.join(', ')}` : '') +
      (warnings.length ? `, ${warnings.length} aviso(s)` : '');
    await log(root, summary);
    for (const warning of warnings) await log(root, `  AVISO ${warning}`);
    return warnings.length ? 2 : 0;
  } catch (error) {
    await rm(working, { recursive: true, force: true }).catch(() => undefined);
    await log(root, `ERROR ${name}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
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
