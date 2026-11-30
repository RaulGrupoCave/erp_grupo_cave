import {
  DEMO_PROVIDER,
  getConfirmedMatrix,
  getMatrixTotals,
  listMatrixItems,
  listProjectEvents,
  type ConfirmedMatrix,
  type MatrixItem,
  type MatrixTotals,
  type ProjectEvent,
} from '@erp/db';
import { scopeOf } from '@/domain/access/permissions';
import { ALL_EVENTS, pickEvent } from '@/lib/events';
import { subtractAmounts } from '@/lib/money';
import { matrixCodes } from '@/lib/numbering';
import type { SessionUser } from './auth';
import { db } from './db';

export { ALL_EVENTS };

/** Ítem de la matriz con su numeración de pantalla (1.1, 1.2…). */
export type MatrixRow = MatrixItem & { code: string };

export interface MatrixView {
  matrix: ConfirmedMatrix;
  items: MatrixRow[];
  /** id del ítem → código de pantalla. */
  codes: ReadonlyMap<string, string>;
  totals: MatrixTotals;
  /** Datos de demostración (AGENTS.md §2): se rotulan como tales en pantalla. */
  demo: boolean;
  /** Solo los ítems del responsable (empleado de campo): ítems e indicadores van filtrados. */
  scoped: boolean;
  /** Eventos del proyecto (vacío si no distingue eventos). */
  events: ProjectEvent[];
  /** Evento que se está viendo: ítems e indicadores son solo los suyos. null = todos. */
  event: ProjectEvent | null;
}

/** Ítem de la matriz tal como lo ofrece el registro de un pago (parte AB2). Importes en texto decimal exacto. */
export interface PayableItem {
  itemId: string;
  code: string;
  producto: string;
  /** Texto secundario (el producto, cuando el nombre es el subproducto). */
  detail: string | null;
  eventName: string | null;
  /** Costo: el subtotal de Requerimiento o, sin él, el que ya tiene en su orden. null: no se puede pagar. */
  cost: string | null;
  /** Lo que ya le pagaron los demás pagos (sin contar el que se edita). */
  paidByOthers: string;
  /** Orden en la que ya está el ítem (por un pago anterior); null si no tiene. */
  orderId: string | null;
  orderCode: string | null;
}

/**
 * Todos los ítems de la matriz para el registro de un pago: los que tienen saldo se pueden pagar
 * (también los que ya recibieron un anticipo). `view` debe cargarse con todos los eventos
 * (`ALL_EVENTS`); `own` es lo que el pago que se edita reparte a cada ítem.
 */
export function payableItems(view: MatrixView | null, own: ReadonlyMap<string, string> = new Map()): PayableItem[] {
  if (!view) return [];
  const eventNames = new Map(view.events.map((event) => [event.id, event.name]));
  return view.items.map((item) => ({
    itemId: item.id,
    code: item.code,
    producto: item.eventId ? (item.subproducto ?? item.producto) : item.producto,
    detail: item.eventId && item.subproducto ? item.producto : null,
    eventName: item.eventId ? (eventNames.get(item.eventId) ?? null) : null,
    cost: item.plannedCost ?? item.orderAmount,
    paidByOthers: subtractAmounts(item.paidAmount ?? '0', own.get(item.id) ?? '0'),
    orderId: item.orderId,
    orderCode: item.orderCode,
  }));
}

/**
 * Matriz confirmada vigente del proyecto, de la que cuelgan Planificación, Abastecimiento y
 * Ejecución. Devuelve null si el proyecto todavía no tiene una matriz confirmada.
 *
 * Con `user`, aplica su alcance: un empleado de campo recibe solo sus ítems y los indicadores
 * de esos ítems. La numeración (1.1, 2.3…) se calcula siempre sobre la matriz completa, para
 * que un ítem tenga el mismo código para todos.
 *
 * En un proyecto con eventos, `evento` (el valor de `?evento=`) elige cuál se muestra: sin
 * valor, el primero; `ALL_EVENTS`, todos a la vez.
 */
export async function loadMatrixView(projectId: string, user?: SessionUser, evento?: string | string[]): Promise<MatrixView | null> {
  const matrix = await getConfirmedMatrix(db(), projectId);
  if (!matrix) return null;
  const events = await listProjectEvents(db(), projectId);
  const scope = user ? scopeOf(user) : ({ kind: 'all' } as const);
  const workerId = scope.kind === 'worker' ? scope.workerId : null;
  const rows = await listMatrixItems(db(), matrix.extractionId);
  // Sin evento pedido, el empleado de campo empieza en el primer evento donde tiene ítems.
  const requested = Array.isArray(evento) ? evento[0] : evento;
  const isMine = (row: { workers: { id: string }[] }) => row.workers.some((worker) => worker.id === workerId);
  const own = workerId && !requested ? new Set(rows.filter(isMine).map((row) => row.eventId)) : null;
  const event = pickEvent(own ? [...events.filter((candidate) => own.has(candidate.id)), ...events] : events, evento);
  const totals = await getMatrixTotals(db(), matrix.extractionId, { workerId, eventId: event?.id ?? null });
  const numbering = matrixCodes(rows);
  const all = rows.map((row, index) => ({ ...row, code: numbering[index] ?? String(row.itemNumber) }));
  const inEvent = event ? all.filter((item) => item.eventId === event.id) : all;
  const items = scope.kind === 'all' ? inEvent : inEvent.filter((item) => scope.kind === 'worker' && isMine(item));
  return {
    matrix,
    items,
    codes: new Map(all.map((item) => [item.id, item.code])),
    totals,
    demo: matrix.provider === DEMO_PROVIDER,
    scoped: scope.kind !== 'all',
    events,
    event,
  };
}
