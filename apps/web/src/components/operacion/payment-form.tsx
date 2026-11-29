'use client';

import Link from 'next/link';
import { useActionState, useState } from 'react';
import { Field, fieldProps } from '@/components/forms/fields';
import { FieldError, FormMessage } from '@/components/ui';
import { IDLE } from '@/lib/action-state';
import { ALLOCATION_PREFIX, NEW_ORDER } from '@/lib/constants';
import { formatAmount } from '@/lib/format';
import { PAYMENT_METHOD, PAYMENT_SUPPORT } from '@/lib/labels';
import { compareAmounts, subtractAmounts, sumAmounts } from '@/lib/money';
import { parseDecimal } from '@/lib/parse';
import { savePayment } from '@/server/actions/procurement';
import type { PayableItem } from '@/server/matrix';
import { amountText, type Option } from './inline';

/** Máximo de filas que se dibujan en «Productos por pagar»; con más, se pide afinar la búsqueda. */
const LIST_LIMIT = 100;

/** Importe escrito: texto decimal exacto, null si está vacío o undefined si no es válido. */
function readAmount(text: string): string | null | undefined {
  const value = parseDecimal(text);
  return typeof value === 'string' && /\.\d{3,}$/.test(value) ? undefined : value;
}

/** Lo que el pago que se edita le paga a cada ítem: id del ítem → importe escrito. */
function savedAllocations(initial: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(
    Object.entries(initial ?? {})
      .filter(([key]) => key.startsWith(ALLOCATION_PREFIX))
      .map(([key, value]) => [key.slice(ALLOCATION_PREFIX.length), value]),
  );
}

/** Saldo del ítem antes de este pago; null si no tiene costo. */
const balanceOf = (item: PayableItem) => (item.cost === null ? null : subtractAmounts(item.cost, item.paidByOthers));

/**
 * Alta y edición de un pago en un solo paso (parte AB2): orden (existente o nueva), fecha, forma
 * de pago y respaldo; debajo, la lista de productos con saldo, siempre visible, de la que se
 * agrega lo que se paga. No se escribe el monto del pago (es la suma de «A pagar») ni el costo
 * (es el subtotal de Requerimiento). Un ítem con anticipo sigue en la lista hasta quedar pagado.
 * El servidor vuelve a validar todo.
 */
export function PaymentForm({
  projectId,
  orders,
  items,
  currency,
  initial,
}: {
  projectId: string;
  orders: Option[];
  /** Todos los ítems de la matriz, en su orden. */
  items: PayableItem[];
  currency: string | null;
  initial?: Record<string, string>;
}) {
  const [state, action, pending] = useActionState(savePayment, IDLE);
  const values = state.values ?? initial ?? { method: 'transfer', support: 'invoice_and_receipt' };
  const errors = state.fieldErrors;
  const editing = Boolean(initial?.['id']);
  const saved = savedAllocations(initial);
  const savedOrderId = initial?.['orderId'] ?? '';

  const [orderChoice, setOrderChoice] = useState(savedOrderId || (orders.length === 0 ? NEW_ORDER : ''));
  const [picked, setPicked] = useState<string[]>(Object.keys(saved));
  const [pay, setPay] = useState<Record<string, string>>(saved);
  const [search, setSearch] = useState('');
  const [eventFilter, setEventFilter] = useState('');

  const money = (amount: string | null) => formatAmount(amount, currency);
  const symbol = currency === null || currency === 'USD' ? '$' : currency;
  const byId = new Map(items.map((item) => [item.itemId, item]));
  const pickedItems = picked.map((id) => byId.get(id)).filter((item): item is PayableItem => item !== undefined);

  // Un ítem pertenece a una sola orden: si alguno de los elegidos ya tiene pagos en una, el pago
  // va a esa orden. Un pago guardado con ítems tampoco cambia de orden.
  const anchor = pickedItems.find((item) => item.orderId !== null) ?? null;
  const forcedOrderId = editing && Object.keys(saved).length > 0 ? savedOrderId : (anchor?.orderId ?? null);
  const orderId = forcedOrderId ?? orderChoice;
  const forcedOrderCode = forcedOrderId === null ? null : (orders.find((order) => order.id === forcedOrderId)?.name ?? anchor?.orderCode ?? '');

  // Productos por pagar: con saldo, sin agregar todavía y que no estén en otra orden que la del pago.
  const payable = items.filter((item) => {
    if (picked.includes(item.itemId)) return false;
    if (forcedOrderId !== null && item.orderId !== null && item.orderId !== forcedOrderId) return false;
    const balance = balanceOf(item);
    return balance === null || compareAmounts(balance, '0') > 0;
  });
  const eventNames = [...new Set(items.map((item) => item.eventName).filter((name): name is string => name !== null))];
  const needle = search.trim().toLocaleLowerCase('es');
  const filtered = payable.filter(
    (item) =>
      (eventFilter === '' || item.eventName === eventFilter) &&
      (needle === '' || `${item.code} ${item.producto} ${item.detail ?? ''}`.toLocaleLowerCase('es').includes(needle)),
  );
  const hiddenByOrder = forcedOrderId === null ? 0 : items.filter((item) => item.orderId !== null && item.orderId !== forcedOrderId).length;

  const rows = pickedItems.map((item) => {
    const text = pay[item.itemId] ?? '';
    const part = readAmount(text);
    const balance = balanceOf(item);
    const after = balance === null ? null : subtractAmounts(balance, typeof part === 'string' ? part : '0');
    return {
      item,
      text,
      part,
      after,
      invalid: part === undefined,
      over: after !== null && compareAmounts(after, '0') < 0,
    };
  });
  const total = sumAmounts(rows.map((row) => (typeof row.part === 'string' ? row.part : null)));
  const blocked = rows.some((row) => row.invalid || row.over || row.item.cost === null) || compareAmounts(total, '0') <= 0;
  // Un pago anterior a la parte AB2 puede tener una parte que no se repartió a ningún ítem.
  const unallocated =
    editing && initial?.['amount'] !== undefined ? subtractAmounts(initial['amount'], sumAmounts(Object.values(saved).map((text) => readAmount(text) ?? null))) : '0';

  // Tras cada envío React restablece el formulario a sus valores por defecto, y una lista solo fija
  // su opción por defecto al montarse: la clave la vuelve a montar con lo que se envió.
  const selectKey = (name: string) => `${name}:${values[name] ?? ''}`;

  const add = (item: PayableItem) => {
    const balance = balanceOf(item);
    setPicked((current) => (current.includes(item.itemId) ? current : [...current, item.itemId]));
    setPay((current) => ({ ...current, [item.itemId]: balance === null ? '' : amountText(balance) }));
  };
  const remove = (itemId: string) => {
    setPicked((current) => current.filter((id) => id !== itemId));
    setPay((current) => Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId)));
  };

  return (
    <form action={action} className="grid gap-4 p-4 md:grid-cols-2" noValidate>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="orderId" value={orderId} />
      {editing ? (
        <>
          <input type="hidden" name="id" value={initial?.['id']} />
          <input type="hidden" name="version" value={initial?.['version']} />
        </>
      ) : null}

      <div>
        <label className="label" htmlFor="pago-orden">
          Orden de pago
        </label>
        {forcedOrderId !== null ? (
          <>
            <input id="pago-orden" className="field" value={forcedOrderCode ?? ''} readOnly />
            <p className="mt-1 text-[0.6875rem] text-mut2">
              {anchor
                ? `El ítem ${anchor.code} ya tiene pagos en esta orden: su siguiente pago va en la misma.`
                : 'Un pago con ítems no cambia de orden.'}
            </p>
          </>
        ) : (
          <select
            id="pago-orden"
            className="field"
            value={orderChoice}
            aria-invalid={errors?.['orderId'] ? true : undefined}
            onChange={(event) => setOrderChoice(event.target.value)}
          >
            <option value="">Selecciona…</option>
            <option value={NEW_ORDER}>＋ Nueva orden…</option>
            {orders.map((order) => (
              <option key={order.id} value={order.id}>
                {order.name}
              </option>
            ))}
          </select>
        )}
        <FieldError errors={errors?.['orderId']} />
      </div>
      {orderId === NEW_ORDER ? (
        <Field name="orderCode" label="Código de la nueva orden" errors={errors} hint="Se crea al registrar el pago.">
          <input {...fieldProps('orderCode', values, errors)} maxLength={40} autoComplete="off" placeholder="Por ejemplo OC-019" />
        </Field>
      ) : (
        <div className="hidden md:block" />
      )}
      <Field name="paidOn" label="Fecha del pago" errors={errors}>
        <input type="date" {...fieldProps('paidOn', values, errors)} />
      </Field>
      <Field name="method" label="Forma de pago" errors={errors}>
        <select key={selectKey('method')} {...fieldProps('method', values, errors)}>
          {Object.entries(PAYMENT_METHOD).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="support" label="Respaldo" errors={errors}>
        <select key={selectKey('support')} {...fieldProps('support', values, errors)}>
          {Object.entries(PAYMENT_SUPPORT).map(([value, [label]]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="concept" label="Concepto (opcional)" errors={errors} hint="Vacío, se guarda «Pago de» y los ítems.">
        <input {...fieldProps('concept', values, errors)} maxLength={200} autoComplete="off" placeholder="Por ejemplo: Anticipo 50 %" />
      </Field>

      <fieldset className="min-w-0 md:col-span-2">
        <legend className="label">Ítems de este pago</legend>
        {rows.length === 0 ? (
          <p className="rounded-md border border-dashed border-line2 px-3.25 py-3 text-xs text-mut">
            Todavía no hay ítems. Agrega abajo, en «Productos por pagar», lo que se paga con este pago.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-md border border-line">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Ítem</th>
                  <th scope="col">Producto</th>
                  <th scope="col" className="num">
                    Costo
                  </th>
                  <th scope="col" className="num">
                    A pagar
                  </th>
                  <th scope="col" className="num">
                    Ya pagado
                  </th>
                  <th scope="col" className="num">
                    Saldo
                  </th>
                  <th scope="col">
                    <span className="sr-only">Quitar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ item, text, after, invalid, over }) => {
                  const name = `${ALLOCATION_PREFIX}${item.itemId}`;
                  return (
                    <tr key={item.itemId}>
                      <td>
                        <b className="font-semibold tabular-nums">{item.code}</b>
                      </td>
                      <td>
                        {item.producto}
                        {item.detail || item.eventName ? <small>{[item.detail, item.eventName].filter(Boolean).join(' · ')}</small> : null}
                      </td>
                      <td className="num">{item.cost === null ? <span className="text-ba">Sin subtotal</span> : money(item.cost)}</td>
                      <td className="num">
                        <span className="inline-flex items-center gap-1">
                          <span className="text-mut" aria-hidden>
                            {symbol}
                          </span>
                          <input
                            name={name}
                            className="field !w-28 !py-1.25 text-right tabular-nums"
                            aria-label={`A pagar al ítem ${item.code}`}
                            inputMode="decimal"
                            autoComplete="off"
                            value={text}
                            aria-invalid={invalid || over || errors?.[name] ? true : undefined}
                            onChange={(event) => setPay({ ...pay, [item.itemId]: event.target.value })}
                          />
                        </span>
                        {over ? (
                          <p role="alert" className="mt-1 ml-auto max-w-60 text-[0.6875rem] leading-snug whitespace-normal text-ba">
                            Supera el saldo del ítem ({money(balanceOf(item))}).
                          </p>
                        ) : invalid ? (
                          <p role="alert" className="mt-1 text-[0.6875rem] text-ba">
                            Escribe un número, por ejemplo 8.400,50.
                          </p>
                        ) : (
                          <FieldError errors={errors?.[name]} />
                        )}
                      </td>
                      <td className="num">{money(item.paidByOthers)}</td>
                      <td className="num">{after === null ? <span className="text-mut">—</span> : money(after)}</td>
                      <td className="text-right">
                        <button type="button" className="font-semibold text-bl hover:underline" onClick={() => remove(item.itemId)}>
                          Quitar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-bg font-semibold">
                  <td className="border-t border-line2" colSpan={3}>
                    Monto del pago
                  </td>
                  <td className="num border-t border-line2">{money(total)}</td>
                  <td className="border-t border-line2" colSpan={3} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {compareAmounts(unallocated, '0') > 0 ? (
          <p role="alert" className="mt-2 rounded-md bg-wab px-3.25 py-2.75 text-xs leading-[1.6] text-ink2">
            Este pago se registró por {money(initial?.['amount'] ?? null)} y {money(unallocated)} no estaban asignados a ningún ítem. Al
            guardar, su monto pasa a ser la suma de «A pagar».
          </p>
        ) : null}
      </fieldset>

      <fieldset className="min-w-0 md:col-span-2">
        <legend className="label">Productos por pagar</legend>
        <div className="mb-2 flex flex-wrap gap-2">
          <input
            type="search"
            className="field min-w-0 flex-1 md:max-w-90"
            aria-label="Buscar un producto por pagar"
            placeholder="Buscar por ítem o producto…"
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            // Enter en el buscador no debe registrar el pago.
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
          />
          {eventNames.length > 0 ? (
            <select
              className="field !w-auto"
              aria-label="Evento de los productos por pagar"
              value={eventFilter}
              onChange={(event) => setEventFilter(event.target.value)}
            >
              <option value="">Todos los eventos</option>
              {eventNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {filtered.length === 0 ? (
          <p className="text-xs text-mut">
            {payable.length === 0 ? 'No quedan productos con saldo por pagar.' : 'Ningún producto coincide con la búsqueda.'}
          </p>
        ) : (
          <div className="max-h-96 overflow-auto rounded-md border border-line">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Agregar</span>
                  </th>
                  <th scope="col">Ítem</th>
                  <th scope="col">Producto</th>
                  <th scope="col" className="num">
                    Costo
                  </th>
                  <th scope="col" className="num">
                    Ya pagado
                  </th>
                  <th scope="col" className="num">
                    Saldo
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, LIST_LIMIT).map((item) => (
                  <tr key={item.itemId}>
                    <td>
                      <button
                        type="button"
                        className="btn !px-2.5 !py-1 whitespace-nowrap"
                        disabled={item.cost === null}
                        title={item.cost === null ? 'Ponle primero su precio en Requerimiento' : undefined}
                        aria-label={`Agregar el ítem ${item.code} a este pago`}
                        onClick={() => add(item)}
                      >
                        + Agregar
                      </button>
                    </td>
                    <td>
                      <b className="font-semibold tabular-nums">{item.code}</b>
                    </td>
                    <td>
                      {item.producto}
                      {item.detail || item.eventName || item.orderCode ? (
                        <small>{[item.detail, item.eventName, item.orderCode ? `con anticipo en ${item.orderCode}` : null].filter(Boolean).join(' · ')}</small>
                      ) : null}
                    </td>
                    <td className="num">{item.cost === null ? <span className="text-mut">Sin subtotal</span> : money(item.cost)}</td>
                    <td className="num">{money(item.paidByOthers)}</td>
                    <td className="num">{item.cost === null ? <span className="text-mut">—</span> : money(balanceOf(item))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-1.5 text-[0.6875rem] text-mut2">
          {filtered.length > LIST_LIMIT
            ? `Se muestran ${LIST_LIMIT} de ${filtered.length} productos: usa el buscador o el evento para encontrar los demás. `
            : null}
          {hiddenByOrder > 0 ? `No se muestran ${hiddenByOrder} productos que ya tienen pagos en otra orden. ` : null}
          Un producto con anticipo sigue aquí hasta quedar pagado por completo.
        </p>
      </fieldset>

      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-p" disabled={pending || blocked}>
          {pending ? 'Guardando…' : editing ? 'Guardar cambios' : `Registrar pago${compareAmounts(total, '0') > 0 ? ` de ${money(total)}` : ''}`}
        </button>
        <Link href="/operacion/abastecimiento" className="btn">
          Cancelar
        </Link>
        <FormMessage status={state.status} message={state.message} />
      </div>
      <p className="text-[0.71875rem] text-mut md:col-span-2">
        El costo es el subtotal del ítem en Requerimiento y no se cambia aquí. «A pagar» se propone con el saldo: bájalo para registrar un
        anticipo y registra el resto en otro pago. El monto del pago es la suma de «A pagar»; «Saldo» es lo que le queda al ítem después de
        este pago.
      </p>
    </form>
  );
}
