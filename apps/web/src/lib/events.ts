/** Valor de `?evento=` que pide ver todos los eventos a la vez. */
export const ALL_EVENTS = 'todos';

/**
 * Evento que corresponde mostrar en un proyecto con eventos (migración 0011): el pedido si
 * existe, todos (null) si se pide `ALL_EVENTS` y, si no se pide ninguno o no existe, el
 * primero del proyecto. Un proyecto sin eventos devuelve null.
 */
export function pickEvent<T extends { id: string }>(events: readonly T[], requested: string | string[] | undefined): T | null {
  const value = Array.isArray(requested) ? requested[0] : requested;
  if (events.length === 0 || value === ALL_EVENTS) return null;
  return events.find((event) => event.id === value) ?? events[0] ?? null;
}

/** Cookie con el último evento abierto en Operación (lo escribe `proxy.ts`). */
export const EVENT_COOKIE = 'erp_evento';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Valor de `?evento=` que vale la pena recordar: un identificador de evento o `ALL_EVENTS`. */
export function isEventValue(value: string | null | undefined): value is string {
  return !!value && (value === ALL_EVENTS || UUID.test(value));
}
