/**
 * Alta, edición y baja de actividades (cronograma) y de controles del checklist previo
 * (PLAN.md, parte O1). Las reglas que la base no puede expresar se comprueban aquí y se informan
 * con ScheduleRuleError; el resto lo rechazan las restricciones y triggers de 0007 y 0016.
 * Todas las funciones esperan ejecutarse dentro de una transacción (withTransaction).
 */
import { VersionConflictError, type Queryable } from './shared.ts';

export type ScheduleRuleCode =
  | 'event_not_in_project'
  | 'worker_inactive'
  | 'team_with_worker'
  | 'dates_order'
  | 'milestone_one_day'
  | 'dependency_not_found'
  | 'dependency_cycle'
  | 'item_not_in_matrix'
  | 'item_other_event'
  | 'activity_has_dependents'
  | 'same_event';

export class ScheduleRuleError extends Error {
  override name = 'ScheduleRuleError';
  readonly code: ScheduleRuleCode;
  constructor(code: ScheduleRuleCode) {
    super(`Regla del cronograma: ${code}`);
    this.code = code;
  }
}

export interface ActivityInput {
  name: string;
  /** null = de todo el proyecto. */
  eventId: string | null;
  /** AAAA-MM-DD. */
  startDate: string;
  endDate: string;
  isMilestone: boolean;
  workerId: string | null;
  wholeTeam: boolean;
  dependsOnId: string | null;
  notes: string | null;
  /** Ítems de la matriz confirmada del proyecto (y del evento, si la actividad tiene evento). */
  itemIds: string[];
}

export interface ActivityDetail extends ActivityInput {
  id: string;
  projectId: string;
  version: number;
}

export interface PreEventCheckInput {
  description: string;
  eventId: string | null;
  workerId: string | null;
  dueAt: Date | null;
}

export interface PreEventCheckDetail extends PreEventCheckInput {
  id: string;
  projectId: string;
  version: number;
}

async function requireEventInProject(db: Queryable, projectId: string, eventId: string | null): Promise<void> {
  if (eventId === null) return;
  const { rowCount } = await db.query(`SELECT 1 FROM project_events WHERE id = $1 AND project_id = $2`, [eventId, projectId]);
  if (rowCount !== 1) throw new ScheduleRuleError('event_not_in_project');
}

/** Un responsable nuevo debe estar activo; uno que ya tenía el registro se puede conservar. */
async function requireActiveWorker(db: Queryable, workerId: string | null, current: string | null = null): Promise<void> {
  if (workerId === null || workerId === current) return;
  const { rowCount } = await db.query(`SELECT 1 FROM workers WHERE id = $1 AND active`, [workerId]);
  if (rowCount !== 1) throw new ScheduleRuleError('worker_inactive');
}

function checkActivityShape(input: ActivityInput): void {
  if (input.wholeTeam && input.workerId !== null) throw new ScheduleRuleError('team_with_worker');
  if (input.endDate < input.startDate) throw new ScheduleRuleError('dates_order');
  if (input.isMilestone && input.endDate !== input.startDate) throw new ScheduleRuleError('milestone_one_day');
}

/** La actividad de la que depende es del mismo proyecto y no se forma un ciclo. */
async function checkDependency(db: Queryable, projectId: string, activityId: string | null, dependsOnId: string | null): Promise<void> {
  if (dependsOnId === null) return;
  const { rows } = await db.query<{ id: string; depends_on: string | null }>(
    `SELECT id, depends_on_activity_id AS depends_on FROM activities WHERE project_id = $1`,
    [projectId],
  );
  const parent = new Map(rows.map((row) => [row.id, row.depends_on]));
  if (!parent.has(dependsOnId)) throw new ScheduleRuleError('dependency_not_found');
  if (activityId === null) return;
  const seen = new Set<string>();
  for (let current: string | null | undefined = dependsOnId; current; current = parent.get(current)) {
    if (current === activityId || seen.has(current)) throw new ScheduleRuleError('dependency_cycle');
    seen.add(current);
  }
}

async function checkItems(db: Queryable, projectId: string, eventId: string | null, itemIds: readonly string[]): Promise<string[]> {
  const unique = [...new Set(itemIds)];
  if (unique.length === 0) return unique;
  const { rows } = await db.query<{ id: string; event_id: string | null }>(
    `SELECT i.id, i.event_id
       FROM tdr_items i
       JOIN tdr_extractions x ON x.id = i.extraction_id AND x.status = 'confirmed'
       JOIN tdr_documents d ON d.id = x.tdr_document_id
      WHERE d.project_id = $1 AND i.id = ANY($2::uuid[])`,
    [projectId, unique],
  );
  if (rows.length !== unique.length) throw new ScheduleRuleError('item_not_in_matrix');
  if (eventId !== null && rows.some((row) => row.event_id !== eventId)) throw new ScheduleRuleError('item_other_event');
  return unique;
}

async function replaceActivityItems(db: Queryable, activityId: string, itemIds: readonly string[]): Promise<void> {
  await db.query(`DELETE FROM activity_items WHERE activity_id = $1`, [activityId]);
  if (itemIds.length > 0) {
    await db.query(`INSERT INTO activity_items (activity_id, tdr_item_id) SELECT $1, unnest($2::uuid[])`, [activityId, itemIds]);
  }
}

function cleanText(value: string | null): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

export async function getActivity(db: Queryable, id: string): Promise<ActivityDetail | null> {
  const { rows } = await db.query<ActivityDetail>(
    `SELECT a.id, a.project_id AS "projectId", a.name, a.event_id AS "eventId", a.start_date AS "startDate", a.end_date AS "endDate",
            a.is_milestone AS "isMilestone", a.worker_id AS "workerId", a.whole_team AS "wholeTeam",
            a.depends_on_activity_id AS "dependsOnId", a.notes, a.version,
            COALESCE((SELECT array_agg(ai.tdr_item_id ORDER BY i.item_number)
                        FROM activity_items ai JOIN tdr_items i ON i.id = ai.tdr_item_id
                       WHERE ai.activity_id = a.id), '{}') AS "itemIds"
       FROM activities a WHERE a.id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function createActivity(db: Queryable, projectId: string, input: ActivityInput): Promise<string> {
  checkActivityShape(input);
  await requireEventInProject(db, projectId, input.eventId);
  await requireActiveWorker(db, input.workerId);
  await checkDependency(db, projectId, null, input.dependsOnId);
  const itemIds = await checkItems(db, projectId, input.eventId, input.itemIds);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO activities (project_id, event_id, name, worker_id, whole_team, start_date, end_date, is_milestone,
                             depends_on_activity_id, notes, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
             (SELECT COALESCE(max(sort_order), 0) + 1 FROM activities WHERE project_id = $1))
     RETURNING id`,
    [
      projectId,
      input.eventId,
      input.name.trim(),
      input.workerId,
      input.wholeTeam,
      input.startDate,
      input.endDate,
      input.isMilestone,
      input.dependsOnId,
      cleanText(input.notes),
    ],
  );
  const id = rows[0]!.id;
  await replaceActivityItems(db, id, itemIds);
  return id;
}

export async function updateActivityDetails(db: Queryable, id: string, expectedVersion: number, input: ActivityInput): Promise<void> {
  const current = await getActivity(db, id);
  if (!current || current.version !== expectedVersion) throw new VersionConflictError('activities', id);
  checkActivityShape(input);
  await requireEventInProject(db, current.projectId, input.eventId);
  await requireActiveWorker(db, input.workerId, current.workerId);
  await checkDependency(db, current.projectId, id, input.dependsOnId);
  const itemIds = await checkItems(db, current.projectId, input.eventId, input.itemIds);
  const { rowCount } = await db.query(
    `UPDATE activities
        SET event_id = $3, name = $4, worker_id = $5, whole_team = $6, start_date = $7, end_date = $8, is_milestone = $9,
            depends_on_activity_id = $10, notes = $11
      WHERE id = $1 AND version = $2`,
    [
      id,
      expectedVersion,
      input.eventId,
      input.name.trim(),
      input.workerId,
      input.wholeTeam,
      input.startDate,
      input.endDate,
      input.isMilestone,
      input.dependsOnId,
      cleanText(input.notes),
    ],
  );
  if (rowCount !== 1) throw new VersionConflictError('activities', id);
  await replaceActivityItems(db, id, itemIds);
}

/** Borra la actividad y sus vínculos con ítems. Devuelve lo borrado (para el historial). */
export async function deleteActivity(db: Queryable, id: string, expectedVersion: number): Promise<ActivityDetail> {
  const current = await getActivity(db, id);
  if (!current || current.version !== expectedVersion) throw new VersionConflictError('activities', id);
  const { rowCount: dependents } = await db.query(`SELECT 1 FROM activities WHERE depends_on_activity_id = $1 LIMIT 1`, [id]);
  if (dependents) throw new ScheduleRuleError('activity_has_dependents');
  await db.query(`DELETE FROM activity_items WHERE activity_id = $1`, [id]);
  const { rowCount } = await db.query(`DELETE FROM activities WHERE id = $1 AND version = $2`, [id, expectedVersion]);
  if (rowCount !== 1) throw new VersionConflictError('activities', id);
  return current;
}

export async function getPreEventCheck(db: Queryable, id: string): Promise<PreEventCheckDetail | null> {
  const { rows } = await db.query<PreEventCheckDetail>(
    `SELECT id, project_id AS "projectId", description, event_id AS "eventId", worker_id AS "workerId", due_at AS "dueAt", version
       FROM pre_event_checks WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

/** Proyecto de un control previo (para autorizar); null si no existe. */
export async function getPreEventCheckProjectId(db: Queryable, id: string): Promise<string | null> {
  const { rows } = await db.query<{ project_id: string }>(`SELECT project_id FROM pre_event_checks WHERE id = $1`, [id]);
  return rows[0]?.project_id ?? null;
}

/** Proyecto de una actividad (para autorizar); null si no existe. */
export async function getActivityProjectId(db: Queryable, id: string): Promise<string | null> {
  const { rows } = await db.query<{ project_id: string }>(`SELECT project_id FROM activities WHERE id = $1`, [id]);
  return rows[0]?.project_id ?? null;
}

/** Crea un control al final del checklist del proyecto. */
export async function createPreEventCheck(db: Queryable, projectId: string, input: PreEventCheckInput): Promise<string> {
  await requireEventInProject(db, projectId, input.eventId);
  await requireActiveWorker(db, input.workerId);
  const { rows } = await db.query<{ id: string }>(
    `INSERT INTO pre_event_checks (project_id, event_id, description, worker_id, due_at, sort_order)
     VALUES ($1, $2, $3, $4, $5, (SELECT COALESCE(max(sort_order), 0) + 1 FROM pre_event_checks WHERE project_id = $1))
     RETURNING id`,
    [projectId, input.eventId, input.description.trim(), input.workerId, input.dueAt],
  );
  return rows[0]!.id;
}

export async function updatePreEventCheck(db: Queryable, id: string, expectedVersion: number, input: PreEventCheckInput): Promise<void> {
  const current = await getPreEventCheck(db, id);
  if (!current || current.version !== expectedVersion) throw new VersionConflictError('pre_event_checks', id);
  await requireEventInProject(db, current.projectId, input.eventId);
  await requireActiveWorker(db, input.workerId, current.workerId);
  const { rowCount } = await db.query(
    `UPDATE pre_event_checks SET description = $3, event_id = $4, worker_id = $5, due_at = $6 WHERE id = $1 AND version = $2`,
    [id, expectedVersion, input.description.trim(), input.eventId, input.workerId, input.dueAt],
  );
  if (rowCount !== 1) throw new VersionConflictError('pre_event_checks', id);
}

export async function deletePreEventCheck(db: Queryable, id: string, expectedVersion: number): Promise<PreEventCheckDetail> {
  const current = await getPreEventCheck(db, id);
  if (!current || current.version !== expectedVersion) throw new VersionConflictError('pre_event_checks', id);
  const { rowCount } = await db.query(`DELETE FROM pre_event_checks WHERE id = $1 AND version = $2`, [id, expectedVersion]);
  if (rowCount !== 1) throw new VersionConflictError('pre_event_checks', id);
  return current;
}

/**
 * Sube o baja un control dentro de su lista (mismo proyecto y mismo evento). Renumera esa lista
 * de 1 en 1 para que el orden quede estable aunque hubiera órdenes repetidos.
 */
export async function movePreEventCheck(db: Queryable, id: string, direction: 'up' | 'down'): Promise<void> {
  const current = await getPreEventCheck(db, id);
  if (!current) throw new VersionConflictError('pre_event_checks', id);
  const { rows } = await db.query<{ id: string }>(
    `SELECT id FROM pre_event_checks
      WHERE project_id = $1 AND event_id IS NOT DISTINCT FROM $2
      ORDER BY sort_order, created_at, id
      FOR UPDATE`,
    [current.projectId, current.eventId],
  );
  const order = rows.map((row) => row.id);
  const index = order.indexOf(id);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= order.length) return;
  [order[index], order[target]] = [order[target]!, order[index]!];
  await db.query(
    `UPDATE pre_event_checks c SET sort_order = o.position
       FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, position)
      WHERE c.id = o.id AND c.sort_order IS DISTINCT FROM o.position`,
    [order],
  );
}

/**
 * Copia los controles de un evento (o los de todo el proyecto, con null) a otro evento del mismo
 * proyecto, al final de su lista: misma descripción, responsable (si sigue activo) y orden; el
 * resultado vuelve a «pendiente» y la fecha límite queda vacía. Devuelve cuántos copió.
 */
export async function copyPreEventChecks(
  db: Queryable,
  projectId: string,
  fromEventId: string | null,
  toEventId: string | null,
): Promise<number> {
  if (fromEventId === toEventId) throw new ScheduleRuleError('same_event');
  await requireEventInProject(db, projectId, fromEventId);
  await requireEventInProject(db, projectId, toEventId);
  const { rowCount } = await db.query(
    `INSERT INTO pre_event_checks (project_id, event_id, description, worker_id, sort_order)
     SELECT c.project_id, $3, c.description,
            CASE WHEN w.active THEN c.worker_id END,
            (SELECT COALESCE(max(sort_order), 0) FROM pre_event_checks WHERE project_id = $1)
              + row_number() OVER (ORDER BY c.sort_order, c.created_at, c.id)
       FROM pre_event_checks c
       LEFT JOIN workers w ON w.id = c.worker_id
      WHERE c.project_id = $1 AND c.event_id IS NOT DISTINCT FROM $2`,
    [projectId, fromEventId, toEventId],
  );
  return rowCount ?? 0;
}
