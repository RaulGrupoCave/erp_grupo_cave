/**
 * Consultas de lectura de Planificación, Abastecimiento, Ejecución y cotizaciones
 * (tablas de la migración 0007). `date` y `numeric` llegan como texto exacto.
 */
import type {
  ActivityStatus,
  CheckResult,
  PaymentMethod,
  PaymentSupport,
  QuoteStatus,
  SupplierKind,
} from '../domain.ts';
import type { Queryable } from './shared.ts';

export interface Activity {
  id: string;
  name: string;
  workerId: string | null;
  workerName: string | null;
  wholeTeam: boolean;
  startDate: string;
  endDate: string;
  isMilestone: boolean;
  status: ActivityStatus | null;
  dependsOnId: string | null;
  dependsOnName: string | null;
  /** Ítems vinculados, en el orden de la matriz. */
  itemIds: string[];
  /** Evento de la actividad; null = de todo el proyecto (migración 0016). */
  eventId: string | null;
  eventName: string | null;
  notes: string | null;
  version: number;
}

/**
 * Actividades del proyecto. Con `eventId` solo las de ese evento y las de todo el proyecto; sin
 * él, todas.
 */
export async function listActivities(db: Queryable, projectId: string, eventId?: string): Promise<Activity[]> {
  const { rows } = await db.query<Activity>(
    `SELECT a.id, a.name, a.worker_id AS "workerId", w.full_name AS "workerName", a.whole_team AS "wholeTeam",
            a.start_date AS "startDate", a.end_date AS "endDate", a.is_milestone AS "isMilestone", a.status,
            a.depends_on_activity_id AS "dependsOnId", dep.name AS "dependsOnName",
            COALESCE((SELECT array_agg(ai.tdr_item_id ORDER BY i.item_number)
                        FROM activity_items ai
                        JOIN tdr_items i ON i.id = ai.tdr_item_id
                       WHERE ai.activity_id = a.id), '{}') AS "itemIds",
            a.event_id AS "eventId", e.name AS "eventName", a.notes, a.version
       FROM activities a
       LEFT JOIN workers w ON w.id = a.worker_id
       LEFT JOIN activities dep ON dep.id = a.depends_on_activity_id
       LEFT JOIN project_events e ON e.id = a.event_id
      WHERE a.project_id = $1 AND ($2::uuid IS NULL OR a.event_id IS NULL OR a.event_id = $2::uuid)
      ORDER BY a.start_date, a.sort_order, a.id`,
    [projectId, eventId ?? null],
  );
  return rows;
}

export interface Payment {
  id: string;
  orderId: string;
  orderCode: string;
  paidOn: string;
  concept: string;
  method: PaymentMethod;
  amount: string;
  support: PaymentSupport;
  version: number;
  /** Parte del pago repartida entre ítems de su orden. */
  allocatedAmount: string;
  /** Parte todavía sin repartir (cero si está repartido por completo). */
  unallocatedAmount: string;
  /** Ítems que reciben el pago, en el orden de la matriz. */
  itemIds: string[];
}

export async function listPayments(db: Queryable, projectId: string): Promise<Payment[]> {
  const { rows } = await db.query<Payment>(
    `SELECT p.id, o.id AS "orderId", o.code AS "orderCode", p.paid_on AS "paidOn", p.concept, p.method, p.amount, p.support, p.version,
            COALESCE(a.total, 0)::numeric(14,2) AS "allocatedAmount",
            (p.amount - COALESCE(a.total, 0))::numeric(14,2) AS "unallocatedAmount",
            COALESCE(a.item_ids, '{}') AS "itemIds"
       FROM payments p
       JOIN purchase_orders o ON o.id = p.purchase_order_id
       LEFT JOIN LATERAL (
         SELECT sum(pa.amount) AS total, array_agg(l.tdr_item_id ORDER BY i.item_number, i.id) AS item_ids
           FROM payment_allocations pa
           JOIN purchase_order_lines l ON l.id = pa.purchase_order_line_id
           JOIN tdr_items i ON i.id = l.tdr_item_id
          WHERE pa.payment_id = p.id
       ) a ON true
      WHERE o.project_id = $1
      ORDER BY p.paid_on, o.code, p.id`,
    [projectId],
  );
  return rows;
}

export interface PreEventCheck {
  id: string;
  description: string;
  workerId: string | null;
  workerName: string | null;
  dueAt: Date | null;
  result: CheckResult;
  /** Evento del control; null = de todo el proyecto (migración 0016). */
  eventId: string | null;
  eventName: string | null;
  version: number;
}

/** Controles previos del proyecto. Con `eventId`, solo los de ese evento y los de todo el proyecto. */
export async function listPreEventChecks(db: Queryable, projectId: string, eventId?: string): Promise<PreEventCheck[]> {
  const { rows } = await db.query<PreEventCheck>(
    `SELECT c.id, c.description, c.worker_id AS "workerId", w.full_name AS "workerName", c.due_at AS "dueAt", c.result,
            c.event_id AS "eventId", e.name AS "eventName", c.version
       FROM pre_event_checks c
       LEFT JOIN workers w ON w.id = c.worker_id
       LEFT JOIN project_events e ON e.id = c.event_id
      WHERE c.project_id = $1 AND ($2::uuid IS NULL OR c.event_id IS NULL OR c.event_id = $2::uuid)
      ORDER BY (c.event_id IS NOT NULL), c.sort_order, c.created_at, c.id`,
    [projectId, eventId ?? null],
  );
  return rows;
}

/** Posición del rubro de la solicitud en la matriz confirmada del proyecto (orden del documento). */
const RUBRO_ORDER = `(
  SELECT min(i.item_number)
    FROM tdr_items i
    JOIN tdr_extractions x ON x.id = i.extraction_id
    JOIN tdr_documents d ON d.id = x.tdr_document_id
   WHERE d.project_id = q.project_id AND x.status = 'confirmed'
     AND lower(btrim(i.rubro)) = lower(btrim(q.rubro)))`;

export interface QuoteRequest {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierKind: SupplierKind;
  rubro: string;
  sentOn: string | null;
  status: QuoteStatus;
  /** Ítems con valor cotizado en esta solicitud. */
  lineCount: number;
}

export async function listQuoteRequests(db: Queryable, projectId: string): Promise<QuoteRequest[]> {
  const { rows } = await db.query<QuoteRequest>(
    `SELECT q.id, s.id AS "supplierId", s.name AS "supplierName", s.kind AS "supplierKind", q.rubro,
            q.sent_on AS "sentOn", q.status,
            (SELECT count(*)::int FROM quote_lines l WHERE l.quote_request_id = q.id) AS "lineCount"
       FROM quote_requests q
       JOIN suppliers s ON s.id = q.supplier_id
      WHERE q.project_id = $1
      ORDER BY ${RUBRO_ORDER} NULLS LAST, lower(s.name), q.id`,
    [projectId],
  );
  return rows;
}

/** Valor cotizado por un proveedor para un ítem (comparativo). */
export interface QuoteLine {
  requestId: string;
  supplierId: string;
  supplierName: string;
  rubro: string;
  itemId: string;
  itemNumber: number;
  producto: string;
  amount: string;
  awarded: boolean;
}

export async function listQuoteLines(db: Queryable, projectId: string): Promise<QuoteLine[]> {
  const { rows } = await db.query<QuoteLine>(
    `SELECT q.id AS "requestId", s.id AS "supplierId", s.name AS "supplierName", q.rubro,
            i.id AS "itemId", i.item_number AS "itemNumber", i.producto, l.amount, l.awarded
       FROM quote_lines l
       JOIN quote_requests q ON q.id = l.quote_request_id
       JOIN suppliers s ON s.id = q.supplier_id
       JOIN tdr_items i ON i.id = l.tdr_item_id
      WHERE q.project_id = $1
      ORDER BY i.item_number, lower(s.name), q.id`,
    [projectId],
  );
  return rows;
}
