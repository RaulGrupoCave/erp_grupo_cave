/**
 * Bandeja de fotos y pedidos de ubicación con IA (PLAN.md, parte IA2; migración 0017), contra
 * erp_test y en transacciones revertidas. Datos sintéticos.
 */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  claimPhotoBatch,
  completePhotoBatch,
  countInboxPhotos,
  createInboxPhoto,
  createPhotoBatch,
  createPool,
  deleteInboxPhoto,
  failPhotoBatch,
  getLatestPhotoBatch,
  getPgErrorCode,
  listInboxPhotos,
  listItemEvidences,
  loadDbConfig,
  PgErrorCode,
  placeInboxPhoto,
  PlaceRuleError,
  type InboxPhotoInput,
  type PhotoBatchInput,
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

/** Proyecto con dos eventos, un ítem confirmado en cada uno y dos usuarios. */
async function seed() {
  const clientId = await id(`INSERT INTO clients (name) VALUES ('Contratante sintético') RETURNING id`);
  const projectId = await id(`INSERT INTO projects (client_id, name) VALUES ($1, 'Proyecto sintético') RETURNING id`, [clientId]);
  const otherProject = await id(`INSERT INTO projects (client_id, name) VALUES ($1, 'Otro proyecto') RETURNING id`, [clientId]);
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
  const admin = await id(`INSERT INTO app_users (full_name, role) VALUES ('Admin sintético', 'admin') RETURNING id`);
  const other = await id(`INSERT INTO app_users (full_name, role) VALUES ('Otro admin', 'admin') RETURNING id`);
  return { projectId, otherProject, quito, cuenca, quitoItem, cuencaItem, admin, other };
}

const sha = (char: string) => char.repeat(64);

function photo(s: Awaited<ReturnType<typeof seed>>, overrides: Partial<InboxPhotoInput> = {}): InboxPhotoInput {
  return {
    projectId: s.projectId,
    eventId: s.quito,
    storageProvider: 'local',
    storageKey: `evidencias/bandeja/${s.projectId}/${randomUUID()}.jpg`,
    originalFilename: 'tarima.jpg',
    mimeType: 'image/jpeg',
    sizeBytes: 1234,
    sha256: sha('a'),
    uploadedBy: s.admin,
    ...overrides,
  };
}

function batch(s: Awaited<ReturnType<typeof seed>>, overrides: Partial<PhotoBatchInput> = {}): PhotoBatchInput {
  return {
    projectId: s.projectId,
    eventId: s.quito,
    idempotencyKey: randomUUID(),
    instructions: 'Montaje de Quito',
    inboxIds: [],
    candidateItemIds: [s.quitoItem],
    provider: 'prueba',
    model: 'modelo',
    promptVersion: 'evidencias-ubicacion-v1',
    schemaVersion: 'evidence-placement-v1',
    createdBy: s.admin,
    ...overrides,
  };
}

describe('bandeja de fotos', () => {
  it('lista por evento y por quien subió, y rechaza la misma foto dos veces', async () => {
    const s = await seed();
    const a = await createInboxPhoto(client, photo(s));
    await createInboxPhoto(client, photo(s, { sha256: sha('b'), uploadedBy: s.other }));
    await createInboxPhoto(client, photo(s, { sha256: sha('c'), eventId: s.cuenca }));

    expect(await countInboxPhotos(client, { projectId: s.projectId, eventId: s.quito, uploadedBy: null })).toBe(2);
    expect((await listInboxPhotos(client, { projectId: s.projectId, eventId: s.quito, uploadedBy: s.admin })).map((p) => p.id)).toEqual([a]);
    expect(await countInboxPhotos(client, { projectId: s.projectId, eventId: s.cuenca, uploadedBy: null })).toBe(1);

    const duplicate = await failure(() => createInboxPhoto(client, photo(s)));
    expect(getPgErrorCode(duplicate)).toBe(PgErrorCode.uniqueViolation);
    // Un evento de otro proyecto no se admite.
    const foreign = await failure(() => createInboxPhoto(client, photo(s, { projectId: s.otherProject, sha256: sha('d') })));
    expect(getPgErrorCode(foreign)).toBe(PgErrorCode.checkViolation);

    expect(await deleteInboxPhoto(client, a)).toMatchObject({ storageProvider: 'local' });
    expect(await deleteInboxPhoto(client, a)).toBeNull();
  });

  it('guarda la foto en un ítem del mismo evento con el mismo archivo', async () => {
    const s = await seed();
    const input = photo(s);
    const inboxId = await createInboxPhoto(client, input);

    const wrong = await failure(() => placeInboxPhoto(client, { inboxId, itemId: s.cuencaItem, description: null }));
    expect(wrong).toBeInstanceOf(PlaceRuleError);
    expect((wrong as PlaceRuleError).code).toBe('other_event');

    const placed = await placeInboxPhoto(client, { inboxId, itemId: s.quitoItem, description: 'Vista frontal' });
    expect(placed.filename).toBe('tarima.jpg');
    const evidences = await listItemEvidences(client, s.quitoItem);
    expect(evidences).toHaveLength(1);
    expect(evidences[0]).toMatchObject({ id: placed.evidenceId, description: 'Vista frontal', uploadedBy: s.admin });
    expect(await countInboxPhotos(client, { projectId: s.projectId, eventId: s.quito, uploadedBy: null })).toBe(0);

    const gone = await failure(() => placeInboxPhoto(client, { inboxId, itemId: s.quitoItem, description: null }));
    expect((gone as PlaceRuleError).code).toBe('gone');

    // La misma foto subida otra vez no entra dos veces al mismo ítem.
    const again = await createInboxPhoto(client, photo(s));
    const duplicate = await failure(() => placeInboxPhoto(client, { inboxId: again, itemId: s.quitoItem, description: null }));
    expect(duplicate).toMatchObject({ code: 'duplicate', filename: 'tarima.jpg' });
  });
});

describe('pedidos de ubicación', () => {
  it('es idempotente, admite uno en curso por usuario y deja la propuesta solo en candidatos', async () => {
    const s = await seed();
    const p1 = await createInboxPhoto(client, photo(s));
    const p2 = await createInboxPhoto(client, photo(s, { sha256: sha('b') }));
    const input = batch(s, { inboxIds: [p1, p2] });

    const created = await createPhotoBatch(client, input);
    expect(created.created).toBe(true);
    expect(await createPhotoBatch(client, input)).toMatchObject({ id: created.id, created: false });
    const second = await failure(() => createPhotoBatch(client, { ...input, idempotencyKey: randomUUID() }));
    expect(getPgErrorCode(second)).toBe(PgErrorCode.uniqueViolation);

    expect(await claimPhotoBatch(client, created.id)).toBe(true);
    expect(await claimPhotoBatch(client, created.id)).toBe(false);
    const done = await completePhotoBatch(
      client,
      created.id,
      { tandas: [] },
      [
        { inboxId: p1, itemId: s.quitoItem, confidence: 'alta', reason: 'Se ve la tarima' },
        // Un ítem que no es candidato queda sin ubicar.
        { inboxId: p2, itemId: s.cuencaItem, confidence: 'media', reason: 'Dudosa' },
      ],
      { totalTokens: 1000, durationMs: 50 },
    );
    expect(done).toBe(true);

    const rows = await listInboxPhotos(client, { projectId: s.projectId, eventId: s.quito, uploadedBy: null });
    expect(rows.find((row) => row.id === p1)).toMatchObject({ batchId: created.id, proposedItemId: s.quitoItem, proposedConfidence: 'alta' });
    expect(rows.find((row) => row.id === p2)).toMatchObject({ batchId: created.id, proposedItemId: null, proposedConfidence: 'media' });
    expect(await getLatestPhotoBatch(client, { projectId: s.projectId, eventId: s.quito, createdBy: s.admin })).toMatchObject({
      id: created.id,
      status: 'processed',
      totalTokens: 1000,
    });

    // Terminado, se puede pedir otro.
    const next = await createPhotoBatch(client, { ...input, idempotencyKey: randomUUID() });
    expect(await failPhotoBatch(client, next.id, { code: 'timeout', message: 'Se agotó el tiempo.' })).toBe(true);
    expect(await failPhotoBatch(client, next.id, { code: 'timeout', message: 'Otra vez' })).toBe(false);
  });
});
