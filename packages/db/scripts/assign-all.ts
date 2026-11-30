/**
 * Asigna todos los ítems a todos (pedido del usuario, 2026-11-30, en etapa de pruebas): cada
 * ítem de una matriz confirmada recibe como responsables a todos los trabajadores activos que
 * tienen un usuario activo. Necesita la migración 0015 (varios responsables por ítem).
 * Idempotente: solo añade las asignaciones que faltan; no quita ninguna.
 *
 *   pnpm db:assign:all                              (simulación, base local)
 *   pnpm db:assign:all --apply                      (escribe en la base local)
 *   pnpm db:assign:all --target=supabase [--apply]  (base de Supabase)
 */
import { parseArgs } from 'node:util';
import { createPool, loadDbConfig, recordAudit, withTransaction } from '../src/index.ts';

const { values } = parseArgs({
  options: {
    target: { type: 'string', default: 'dev' },
    apply: { type: 'boolean', default: false },
  },
});

const MISSING = `
  FROM tdr_items i
  JOIN tdr_extractions x ON x.id = i.extraction_id AND x.status = 'confirmed'
  CROSS JOIN (
    SELECT DISTINCT w.id
      FROM workers w
      JOIN app_users u ON u.worker_id = w.id AND u.active
     WHERE w.active
  ) w
 WHERE NOT EXISTS (SELECT 1 FROM tdr_item_assignments a WHERE a.tdr_item_id = i.id AND a.worker_id = w.id)`;

async function main(): Promise<void> {
  if (values.target !== 'dev' && values.target !== 'supabase') throw new Error('--target debe ser dev o supabase.');
  const config = loadDbConfig(values.target);
  const pool = createPool(config, { max: 1 });
  try {
    const { rows: workers } = await pool.query<{ id: string; fullName: string; role: string }>(
      `SELECT w.id, w.full_name AS "fullName", u.role
         FROM workers w
         JOIN app_users u ON u.worker_id = w.id AND u.active
        WHERE w.active
        ORDER BY w.full_name`,
    );
    const { rows: projects } = await pool.query<{ name: string; items: number }>(
      `SELECT p.name, count(*)::int AS items
         FROM tdr_items i
         JOIN tdr_extractions x ON x.id = i.extraction_id AND x.status = 'confirmed'
         JOIN tdr_documents d ON d.id = x.tdr_document_id
         JOIN projects p ON p.id = d.project_id
        GROUP BY p.id, p.name
        ORDER BY p.name`,
    );
    const { rows: counts } = await pool.query<{ existing: number; missing: number }>(
      `SELECT (SELECT count(*)::int FROM tdr_item_assignments) AS existing, (SELECT count(*)::int ${MISSING}) AS missing`,
    );
    const { existing = 0, missing = 0 } = counts[0] ?? {};

    console.log(`Destino: ${config.target}, esquema "${config.schema}".`);
    console.log(`Trabajadores activos con usuario activo: ${workers.length}`);
    for (const worker of workers) console.log(`  ${worker.fullName} (${worker.role})`);
    console.log(`Matrices confirmadas: ${projects.length}`);
    for (const project of projects) console.log(`  ${project.name}: ${project.items} ítems`);
    console.log(`Asignaciones existentes: ${existing}. Por añadir: ${missing}.`);
    if (missing === 0) {
      console.log('Nada que añadir.');
      return;
    }
    if (!values.apply) {
      console.log('\nSimulación: no se escribió nada. Repita con --apply para asignar.');
      return;
    }

    await withTransaction(pool, async (tx) => {
      const { rowCount } = await tx.query(`INSERT INTO tdr_item_assignments (tdr_item_id, worker_id) SELECT i.id, w.id ${MISSING}`);
      // La auditoría necesita un autor: el primer superusuario activo.
      const { rows: admins } = await tx.query<{ id: string }>(
        `SELECT id FROM app_users WHERE role = 'admin' AND active ORDER BY created_at LIMIT 1`,
      );
      const author = admins[0]?.id;
      if (!author) throw new Error('Sin superusuario activo para registrar el historial.');
      await recordAudit(tx, {
        userId: author,
        action: 'item.assign_all',
        entity: 'tdr_item_assignments',
        entityId: null,
        details: { script: 'assign-all', workers: workers.map((worker) => worker.id), added: rowCount },
      });
      console.log(`\nAñadidas ${rowCount} asignaciones.`);
    });
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
