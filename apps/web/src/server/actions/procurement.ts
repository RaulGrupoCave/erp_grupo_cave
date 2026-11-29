'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  BusinessRuleError,
  createPayment,
  createPurchaseOrder,
  deletePayment,
  getProject,
  getPurchaseOrderProjectId,
  plannedLineCosts,
  updatePayment,
  withTransaction,
} from '@erp/db';
import { formValues, type ActionState, type InlineResult } from '@/lib/action-state';
import { ALLOCATION_PREFIX, NEW_ORDER, RAISE_COST_FIRST } from '@/lib/constants';
import { sumAmounts } from '@/lib/money';
import { compactCodes } from '@/lib/numbering';
import { audit, authorize } from '../auth';
import { db } from '../db';
import { toUserMessage } from '../errors';
import { loadMatrixView } from '../matrix';
import { fieldErrors, idSchema, parsePaymentAllocations, paymentFormSchema, versionSchema } from '../schemas';

const ABASTECIMIENTO = '/operacion/abastecimiento';

/**
 * Registra un pago o corrige uno existente (parte AB2). El formulario trae la orden (una
 * existente o el código de una nueva, que se crea aquí), fecha, forma de pago, respaldo y lo que
 * se paga a cada ítem. El monto del pago es la suma de esos importes y el costo de cada ítem en
 * la orden es su subtotal de Requerimiento: ninguno de los dos se escribe. Todo va en una
 * transacción; lo pagado de cada ítem lo recalcula la base.
 */
export async function savePayment(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const values = formValues(formData);
  const auth = await authorize('procurement.write');
  if (!auth.ok) return { status: 'error', message: auth.message, values };
  const parsed = paymentFormSchema.safeParse(values);
  const split = parsePaymentAllocations(values, null);
  const invalid = { ...(parsed.success ? {} : fieldErrors(parsed.error)), ...split.fieldErrors };
  if (!parsed.success || Object.keys(invalid).length > 0) {
    return { status: 'error', message: 'Revisa los campos marcados.', fieldErrors: invalid, values };
  }
  if (split.allocations.length === 0) {
    return { status: 'error', message: 'Agrega al menos un producto y escribe cuánto se le paga.', values };
  }
  const { allocations } = split;
  const amount = sumAmounts(allocations.map((allocation) => allocation.amount));
  const newOrder = parsed.data.orderId === NEW_ORDER;

  let codes: ReadonlyMap<string, string> | undefined;
  try {
    const projectId = newOrder
      ? ((await getProject(db(), parsed.data.projectId))?.id ?? null)
      : await getPurchaseOrderProjectId(db(), parsed.data.orderId);
    if (projectId === null) {
      return { status: 'error', message: newOrder ? 'El proyecto ya no existe.' : 'La orden ya no existe. Recarga la página.', values };
    }
    codes = (await loadMatrixView(projectId))?.codes;
    // Sin concepto escrito: «Pago de 1.1, 1.2…», con los ítems en el orden de la matriz.
    const paidIds = new Set(allocations.map((allocation) => allocation.itemId));
    const paidCodes = [...(codes ?? [])].filter(([id]) => paidIds.has(id)).map(([, code]) => code);
    const concept = parsed.data.concept ?? `Pago de ${compactCodes(paidCodes) || 'ítems'}`.slice(0, 200);

    await withTransaction(db(), async (tx) => {
      let orderId = parsed.data.orderId;
      if (newOrder) {
        const code = parsed.data.orderCode as string;
        orderId = await createPurchaseOrder(tx, projectId, code);
        await audit(tx, auth.user, 'purchase_order.create', 'purchase_orders', orderId, { code });
      }
      const lineCosts = await plannedLineCosts(
        tx,
        allocations.map((allocation) => allocation.itemId),
      );
      const input = {
        orderId,
        paidOn: parsed.data.paidOn,
        concept,
        method: parsed.data.method,
        amount,
        support: parsed.data.support,
        allocations,
        lineCosts,
      };
      const details = { orderId, amount, allocations, lineCosts };
      if (values['id']) {
        const id = idSchema('Pago').parse(values['id']);
        await updatePayment(tx, id, versionSchema.parse(values['version']), input);
        await audit(tx, auth.user, 'payment.update', 'payments', id, details);
      } else {
        const id = await createPayment(tx, input);
        await audit(tx, auth.user, 'payment.create', 'payments', id, details);
      }
    });
  } catch (error) {
    if (error instanceof BusinessRuleError && error.itemId) {
      const code = codes?.get(error.itemId);
      const item = code ? `el ítem ${code}` : 'un ítem';
      const field = `${ALLOCATION_PREFIX}${error.itemId}`;
      const reject = (message: string, hint: string): ActionState => ({ status: 'error', message, fieldErrors: { [field]: [hint] }, values });
      switch (error.rule) {
        case 'allocation_exceeds_balance':
          return reject(`No se guardó el pago: ${item} recibiría más que su costo. ${RAISE_COST_FIRST}`, 'Supera el saldo del ítem.');
        case 'paid_exceeds_amount':
          return reject(
            `No se guardó el pago: el subtotal de ${item} en Requerimiento es menor que lo que ya se le pagó. Corrígelo en Requerimiento.`,
            'Su subtotal es menor que lo ya pagado.',
          );
        case 'allocation_other_order':
          return reject(`No se guardó el pago: ${item} ya tiene pagos en otra orden. Regístralo en un pago de esa orden.`, 'Está en otra orden.');
        case 'item_without_cost':
          return reject(`No se guardó el pago: ${item} no tiene subtotal. Ponle su precio en Requerimiento.`, 'Sin subtotal.');
        default:
      }
    }
    return { status: 'error', message: toUserMessage(error), values };
  }
  revalidatePath('/operacion', 'layout');
  redirect(ABASTECIMIENTO);
}

/** Elimina un pago registrado (la pantalla pide confirmación antes). */
export async function removePayment(input: unknown): Promise<InlineResult> {
  const candidate = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const id = idSchema('Pago').safeParse(candidate['id']);
  const version = versionSchema.safeParse(candidate['version']);
  if (!id.success || !version.success) return { ok: false, message: 'Pago no válido.' };
  const auth = await authorize('procurement.write');
  if (!auth.ok) return auth;
  try {
    // Borra también su reparto: lo pagado de sus ítems baja en la misma transacción.
    await withTransaction(db(), async (tx) => {
      await deletePayment(tx, id.data, version.data);
      await audit(tx, auth.user, 'payment.delete', 'payments', id.data);
    });
  } catch (error) {
    return { ok: false, message: toUserMessage(error) };
  }
  revalidatePath('/operacion', 'layout');
  return { ok: true };
}
