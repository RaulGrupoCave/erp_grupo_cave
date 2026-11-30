/**
 * Volcado del esquema de la aplicación con pg_dump (formato custom) y su resumen para el
 * manifiesto: filas por tabla, migraciones y usuarios de Auth, todo tomado de la MISMA instantánea
 * que el volcado (transacción REPEATABLE READ exportada con pg_export_snapshot).
 */
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createPool, summarizeConnection, type DbConfig } from '../../src/index.ts';
import { AUTH_USERS_FILE, DUMP_FILE, pgBin, pgConnection, runTool, sha256File, toolMajorVersion } from './lib.ts';

export interface DatabaseBackup {
  readonly host: string;
  readonly database: string;
  readonly schema: string;
  readonly serverVersion: string;
  readonly pgDumpVersion: number;
  readonly migrations: string[];
  readonly tables: Record<string, number>;
  readonly dump: { readonly file: string; readonly bytes: number; readonly sha256: string };
  /** Usuarios de Supabase Auth (id y correo, sin contraseñas); null fuera de Supabase. */
  readonly authUsers: { readonly file: string; readonly count: number } | null;
}

export async function backupDatabase(config: DbConfig, folder: string): Promise<DatabaseBackup> {
  const bin = pgBin('pg_dump');
  const pool = createPool(config, { max: 1 });
  const connection = await pgConnection(config);
  const client = await pool.connect();
  try {
    const { rows: version } = await client.query<{ server_version_num: string; server_version: string }>(
      `SELECT current_setting('server_version_num') AS server_version_num, current_setting('server_version') AS server_version`,
    );
    const serverMajor = Math.floor(Number(version[0]!.server_version_num) / 10000);
    const toolMajor = await toolMajorVersion(bin);
    if (toolMajor < serverMajor) {
      throw new Error(`pg_dump ${toolMajor} es anterior al servidor (${serverMajor}): instale una versión igual o más nueva.`);
    }

    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: snapshot } = await client.query<{ id: string }>('SELECT pg_export_snapshot() AS id');

    // Esquema validado por loadDbConfig ([a-z0-9_]).
    const { rows: tableRows } = await client.query<{ name: string }>(
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = $1 AND c.relkind IN ('r', 'p') ORDER BY 1`,
      [config.schema],
    );
    const tables: Record<string, number> = {};
    for (const { name } of tableRows) {
      const { rows } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM "${config.schema}"."${name.replace(/"/g, '""')}"`);
      tables[name] = Number(rows[0]!.n);
    }
    const migrations = tableRows.some((row) => row.name === 'pgmigrations')
      ? (await client.query<{ name: string }>(`SELECT name FROM "${config.schema}".pgmigrations ORDER BY run_on, id`)).rows.map((row) => row.name)
      : [];

    let authUsers: DatabaseBackup['authUsers'] = null;
    if (config.target === 'supabase') {
      const { rows: users } = await client.query(
        `SELECT id, email, created_at, last_sign_in_at, banned_until, deleted_at FROM auth.users ORDER BY created_at`,
      );
      await writeFile(path.join(folder, AUTH_USERS_FILE), `${JSON.stringify(users, null, 2)}\n`, 'utf8');
      authUsers = { file: AUTH_USERS_FILE, count: users.length };
    }

    const dumpPath = path.join(folder, DUMP_FILE);
    await runTool(
      bin,
      ['--format=custom', `--schema=${config.schema}`, '--no-owner', '--no-privileges', `--snapshot=${snapshot[0]!.id}`, '--no-password', `--file=${dumpPath}`],
      connection.env,
    );
    await client.query('COMMIT');

    const { host, database } = summarizeConnection(config.connectionString);
    return {
      host,
      database,
      schema: config.schema,
      serverVersion: version[0]!.server_version,
      pgDumpVersion: toolMajor,
      migrations,
      tables,
      dump: { file: DUMP_FILE, bytes: (await stat(dumpPath)).size, sha256: await sha256File(dumpPath) },
      authUsers,
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
    await connection.cleanup();
  }
}
