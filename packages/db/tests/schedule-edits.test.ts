/**
 * Alta, edición y baja de actividades y controles previos (PLAN.md, parte O1), contra erp_test
 * y en transacciones revertidas. Datos sintéticos.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  copyPreEventChecks,
  createActivity,
  createPreEventCheck,
  createPool,
  deleteActivity,
  deletePreEventCheck,
  getActivity,
  getPgErrorCode,
  listActivities,
  listPreEventChecks,
  loadDbConfig,
  movePreEventCheck,
  PgErrorCode,
  ScheduleRuleError,
  setPreEventCheckResult,
  updateActivityDetails,
  updatePreEventCheck,
  VersionConflictError,
  type ActivityInput,
} from '../src/index.ts';

const config = loadDbConfig('test');
let pool: pg.Pool;
let client: pg.PoolClient;

beforeAll(() => {
  if (!config.schema.endsWith('_test')) throw new Error('Las pruebas solo pueden ejecutarse sobre un esquema *_test.');
  pool = createPool(config, { max: 2 });
});
afterAll(async () => {
  await pool?.end();
});
beforeEach(async () => {
  client = await pool.connect();
  await client.query('BEGIN');
});
afterEach(async () => {
  await client.query('ROLLBACK');
  client.release();
});

async function id(sql: string, params: unknown[] = []): Promise<string> {
  const { rows } = await client.query<{ id: string }>(sql, params);
  return rows[0]!.id;
}

async function failure(work: () => Promise<unknown>): Promise<unknown> {
  await client.query('SAVEPOINT intento');
  try {
    await work();
  } catch (error) {
    await client.query('ROLLBACK TO SAVEPOINT intento');
    return error;
  }
  await client.query('RELEASE SAVEPOINT intento');
  return undefined;
}

const ruleOf = (error: unknown) => (error instanceof ScheduleRuleError ? error.code : error);

/** Proyecto con dos eventos y un ítem confirmado en cada uno. */
async function seed() {
  const clientId = await id(`INSERT INTO clients (name) VALUES ('Contratante sintético') RETURNING id`);
  const projectId = await id(`INSERT INTO projects (client_id, name) VALUES ($1, 'Proyecto sintético') RETURNING id`, [clientId]);
  const quito = await id(`INSERT INTO project_events (project_id, name) VALUES ($1, 'Quito') RETURNING id`, [projectId]);
  const cuenca = await id(`INSERT INTO project_events (project_id, name) VALUES ($1, 'Cuenca') RETURNING id`, [projectId]);
  const documentId = await id(
    `INSERT INTO tdr_documents (project_id, storage_provider, storage_key, original_filename, mime_type, size_bytes, sha256)
     VALUES ($1, 'local', $2, 'tdr.pdf', 'application/pdf', 10, $3) RETURNING id`,
    [projectId, `tdr/${randomUUID()}.pdf`, 'b'.repeat(64)],
  );
  const extractionId = await id(
    `INSERT INTO tdr_extractions (tdr_document_id, idempotency_key, provider, model, prompt_version, schema_version, status, raw_response)
     VALUES ($1, $2, 'prueba', 'modelo', 'v1', 'v1', 'processed', '{"items":[]}') RETURNING id`,
    [documentId, randomUUID()],
  );
  const item = (number: number, eventId: string) =>
    id(
      `INSERT INTO tdr_items (extraction_id, item_number, rubro, producto, descripcion, source, event_id)
       VALUES ($1, $2, 'Rubro', 'Producto', 'Descripción', 'manual', $3) RETURNING id`,
      [extractionId, number, eventId],
    );
  const quitoItem = await item(1, quito);
  const cuencaItem = await item(2, cuenca);
  await client.query(`UPDATE tdr_extractions SET status = 'confirmed', confirmed_at = now() WHERE id = $1`, [extractionId]);
  const worker = await id(`INSERT INTO workers (full_name) VALUES ('Persona activa') RETURNING id`);
  const inactive = await id(`INSERT INTO workers (full_name, active) VALUES ('Persona inactiva', false) RETURNING id`);
  return { projectId, quito, cuenca, quitoItem, cuencaItem, worker, inactive };
}

function activity(overrides: Partial<ActivityInput> = {}): ActivityInput {
  return {
    name: 'Montaje de tarima',
    eventId: null,
    startDate: '2026-12-10',
    endDate: '2026-12-11',
    isMilestone: false,
    workerId: null,
    wholeTeam: false,
    dependsOnId: null,
    notes: null,
    itemIds: [],
    ...overrides,
  };
}

describe('actividades', () => {
  it('crea, lista por evento, edita y borra', async () => {
    const s = await seed();
    const id1 = await createActivity(client, s.projectId, activity({ eventId: s.quito, workerId: s.worker, itemIds: [s.quitoItem], notes: '  nota  ' }));
    const id2 = await createActivity(client, s.projectId, activity({ name: 'Ceremonia', wholeTeam: true, isMilestone: true, endDate: '2026-12-10' }));

    expect((await listActivities(client, s.projectId)).map((a) => a.name)).toEqual(['Montaje de tarima', 'Ceremonia']);
    expect((await listActivities(client, s.projectId, s.quito)).map((a) => a.id)).toEqual([id1, id2]);
    // En Cuenca solo se ve la de todo el proyecto.
    expect((await listActivities(client, s.projectId, s.cuenca)).map((a) => a.id)).toEqual([id2]);
    expect(await getActivity(client, id1)).toMatchObject({ eventId: s.quito, itemIds: [s.quitoItem], notes: 'nota', version: 1 });

    await updateActivityDetails(client, id1, 1, activity({ name: 'Montaje y prueba', eventId: s.cuenca, itemIds: [s.cuencaItem], dependsOnId: id2 }));
    expect(await getActivity(client, id1)).toMatchObject({ name: 'Montaje y prueba', eventId: s.cuenca, itemIds: [s.cuencaItem], dependsOnId: id2, version: 2 });
    expect(await failure(() => updateActivityDetails(client, id1, 1, activity()))).toBeInstanceOf(VersionConflictError);

    // No se borra una actividad de la que depende otra.
    expect(ruleOf(await failure(() => deleteActivity(client, id2, 1)))).toBe('activity_has_dependents');
    const deleted = await deleteActivity(client, id1, 2);
    expect(deleted).toMatchObject({ name: 'Montaje y prueba', itemIds: [s.cuencaItem] });
    await deleteActivity(client, id2, 1);
    expect(await listActivities(client, s.projectId)).toEqual([]);
  });

  it('rechaza datos que no cumplen las reglas', async () => {
    const s = await seed();
    const other = await seed();
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ wholeTeam: true, workerId: s.worker }))))).toBe('team_with_worker');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ endDate: '2026-12-01' }))))).toBe('dates_order');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ isMilestone: true }))))).toBe('milestone_one_day');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ workerId: s.inactive }))))).toBe('worker_inactive');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ eventId: other.quito }))))).toBe('event_not_in_project');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ itemIds: [other.quitoItem] }))))).toBe('item_not_in_matrix');
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ eventId: s.quito, itemIds: [s.cuencaItem] }))))).toBe(
      'item_other_event',
    );
    const foreign = await createActivity(client, other.projectId, activity());
    expect(ruleOf(await failure(() => createActivity(client, s.projectId, activity({ dependsOnId: foreign }))))).toBe('dependency_not_found');
  });

  it('impide dependencias en ciclo', async () => {
    const s = await seed();
    const a = await createActivity(client, s.projectId, activity({ name: 'A' }));
    const b = await createActivity(client, s.projectId, activity({ name: 'B', dependsOnId: a }));
    const c = await createActivity(client, s.projectId, activity({ name: 'C', dependsOnId: b }));
    expect(ruleOf(await failure(() => updateActivityDetails(client, a, 1, activity({ name: 'A', dependsOnId: c }))))).toBe('dependency_cycle');
    expect(ruleOf(await failure(() => updateActivityDetails(client, a, 1, activity({ name: 'A', dependsOnId: a }))))).toBe('dependency_cycle');
  });

  it('conserva un responsable que se desactivó después', async () => {
    const s = await seed();
    const activityId = await createActivity(client, s.projectId, activity({ workerId: s.worker }));
    await client.query(`UPDATE workers SET active = false WHERE id = $1`, [s.worker]);
    await updateActivityDetails(client, activityId, 1, activity({ name: 'Otro nombre', workerId: s.worker }));
    expect((await getActivity(client, activityId))?.name).toBe('Otro nombre');
  });
});

describe('controles previos', () => {
  it('crea, filtra por evento, edita, ordena y borra', async () => {
    const s = await seed();
    const a = await createPreEventCheck(client, s.projectId, { description: 'Energía', eventId: s.quito, workerId: s.worker, dueAt: null });
    const b = await createPreEventCheck(client, s.projectId, { description: 'Sonido', eventId: s.quito, workerId: null, dueAt: new Date('2026-12-10T15:00:00Z') });
    const general = await createPreEventCheck(client, s.projectId, { description: 'Seguro', eventId: null, workerId: null, dueAt: null });

    expect((await listPreEventChecks(client, s.projectId, s.quito)).map((c) => c.id)).toEqual([general, a, b]);
    expect((await listPreEventChecks(client, s.projectId, s.cuenca)).map((c) => c.id)).toEqual([general]);

    await movePreEventCheck(client, b, 'up');
    expect((await listPreEventChecks(client, s.projectId, s.quito)).map((c) => c.id)).toEqual([general, b, a]);
    // En el borde no hace nada.
    await movePreEventCheck(client, b, 'up');
    expect((await listPreEventChecks(client, s.projectId, s.quito)).map((c) => c.id)).toEqual([general, b, a]);

    // Reordenar cambia la versión de las filas movidas (set_row_metadata).
    const version = (await listPreEventChecks(client, s.projectId, s.quito)).find((c) => c.id === a)!.version;
    await updatePreEventCheck(client, a, version, { description: 'Energía y tierra', eventId: s.quito, workerId: null, dueAt: null });
    expect(
      await failure(() => updatePreEventCheck(client, a, version, { description: 'x', eventId: null, workerId: null, dueAt: null })),
    ).toBeInstanceOf(VersionConflictError);
    expect(await deletePreEventCheck(client, a, version + 1)).toMatchObject({ description: 'Energía y tierra' });
    expect((await listPreEventChecks(client, s.projectId, s.quito)).map((c) => c.id)).toEqual([general, b]);
  });

  it('copia los controles de un evento a otro, pendientes y sin fecha', async () => {
    const s = await seed();
    const a = await createPreEventCheck(client, s.projectId, { description: 'Energía', eventId: s.quito, workerId: s.worker, dueAt: new Date() });
    await createPreEventCheck(client, s.projectId, { description: 'Sonido', eventId: s.quito, workerId: null, dueAt: null });
    await setPreEventCheckResult(client, a, 1, 'pass');

    expect(await copyPreEventChecks(client, s.projectId, s.quito, s.cuenca)).toBe(2);
    const copied = await listPreEventChecks(client, s.projectId, s.cuenca);
    expect(copied.map((c) => [c.description, c.result, c.dueAt, c.workerId, c.eventId])).toEqual([
      ['Energía', 'pending', null, s.worker, s.cuenca],
      ['Sonido', 'pending', null, null, s.cuenca],
    ]);
    expect(ruleOf(await failure(() => copyPreEventChecks(client, s.projectId, s.quito, s.quito)))).toBe('same_event');
  });

  it('la base rechaza un evento de otro proyecto', async () => {
    const s = await seed();
    const other = await seed();
    const error = await failure(() =>
      client.query(`INSERT INTO pre_event_checks (project_id, event_id, description) VALUES ($1, $2, 'x')`, [s.projectId, other.quito]),
    );
    expect(getPgErrorCode(error)).toBe(PgErrorCode.checkViolation);
    expect((error as { constraint?: string }).constraint).toBe('pre_event_checks_event_same_project');
    expect(ruleOf(await failure(() => createPreEventCheck(client, s.projectId, { description: 'x', eventId: other.quito, workerId: null, dueAt: null })))).toBe(
      'event_not_in_project',
    );
  });
});
