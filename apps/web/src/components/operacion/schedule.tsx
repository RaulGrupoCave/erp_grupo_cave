'use client';

/**
 * Formularios del cronograma y del checklist previo (PLAN.md, parte O1): actividad con sus ítems,
 * alta rápida y edición de controles, orden, baja y copia entre eventos. Solo superusuario; el
 * servidor vuelve a comprobar permiso, reglas y versión.
 */
import Link from 'next/link';
import { useActionState, useEffect, useMemo, useRef, useState } from 'react';
import { FormMessage } from '@/components/ui';
import { Field, fieldProps } from '@/components/forms/fields';
import { IDLE } from '@/lib/action-state';
import { copyChecks, moveCheck, removeActivity, removeCheck, saveActivity, saveCheck } from '@/server/actions/schedule';
import { InlineError, useInlineSave, withCurrent, type Option } from './inline';

/** Mismo valor que WHOLE_TEAM en server/schemas.ts. */
const WHOLE_TEAM = 'equipo';
const MAX_SHOWN = 100;

export interface ItemOption {
  id: string;
  code: string;
  /** Subproducto o producto (lo que se muestra como nombre). */
  name: string;
  /** Producto al que pertenece (para buscar y agregar uno completo). */
  producto: string;
  eventId: string | null;
  eventName: string | null;
}

function ItemPicker({ items, eventId, selected, onChange }: { items: ItemOption[]; eventId: string; selected: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState('');
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const chosen = new Set(selected);
  const term = query.trim().toLocaleLowerCase('es');
  const available = items.filter(
    (item) =>
      !chosen.has(item.id) &&
      (eventId === '' || item.eventId === eventId) &&
      (term === '' || `${item.code} ${item.name} ${item.producto}`.toLocaleLowerCase('es').includes(term)),
  );
  const shown = available.slice(0, MAX_SHOWN);
  const label = (item: ItemOption) => `${item.code} · ${item.name}${eventId === '' && item.eventName ? ` (${item.eventName})` : ''}`;

  return (
    <div className="grid gap-3">
      {selected.length > 0 ? (
        <ul className="flex flex-wrap gap-1.5">
          {selected.map((id) => {
            const item = byId.get(id);
            return (
              <li key={id} className="inline-flex items-center gap-1 rounded-full border border-line bg-bg px-2.5 py-0.5 text-[0.75rem]">
                {item ? label(item) : 'Ítem'}
                <button
                  type="button"
                  className="text-mut2 hover:text-ba"
                  aria-label={`Quitar ${item ? label(item) : 'ítem'}`}
                  onClick={() => onChange(selected.filter((other) => other !== id))}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-[0.75rem] text-mut2">Sin ítems vinculados.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          className="field max-w-80"
          placeholder="Buscar por código, subproducto o producto"
          aria-label="Buscar ítems"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {term !== '' && available.length > 0 ? (
          <button type="button" className="btn" onClick={() => onChange([...selected, ...available.map((item) => item.id)])}>
            + Agregar los {available.length} encontrados
          </button>
        ) : null}
      </div>
      <ul className="max-h-64 overflow-y-auto rounded-md border border-line">
        {shown.map((item) => (
          <li key={item.id} className="flex items-center gap-2 border-b border-line px-3 py-1.5 text-[0.78125rem] last:border-b-0">
            <button type="button" className="btn px-2! py-0.5!" onClick={() => onChange([...selected, item.id])} aria-label={`Agregar ${label(item)}`}>
              +
            </button>
            <span className="min-w-0 flex-1">
              {label(item)}
              {item.producto !== item.name ? <small className="block text-mut2">{item.producto}</small> : null}
            </span>
          </li>
        ))}
        {available.length === 0 ? <li className="px-3 py-2 text-[0.75rem] text-mut2">No hay ítems que coincidan.</li> : null}
        {available.length > MAX_SHOWN ? (
          <li className="px-3 py-2 text-[0.75rem] text-mut2">
            Se muestran {MAX_SHOWN} de {available.length}. Escribe en el buscador para encontrar el resto.
          </li>
        ) : null}
      </ul>
    </div>
  );
}

export function ActivityForm({
  projectId,
  events,
  workers,
  activities,
  items,
  initial,
  returnEvent,
}: {
  projectId: string;
  events: Option[];
  workers: Option[];
  /** Actividades de las que puede depender (sin la que se edita). */
  activities: Option[];
  items: ItemOption[];
  initial: Record<string, string>;
  returnEvent: string | null;
}) {
  const [state, action, pending] = useActionState(saveActivity, IDLE);
  const values = state.values ?? initial;
  const errors = state.fieldErrors;
  const editing = Boolean(initial['id']);
  const [eventId, setEventId] = useState(values['eventId'] ?? '');
  const [milestone, setMilestone] = useState(values['isMilestone'] === 'on' || values['isMilestone'] === 'true');
  const [selected, setSelected] = useState<string[]>((values['itemIds'] ?? '').split(',').filter(Boolean));
  const eventOf = useMemo(() => new Map(items.map((item) => [item.id, item.eventId])), [items]);

  return (
    <form action={action} className="grid gap-4 p-4 md:grid-cols-2" noValidate>
      <input type="hidden" name="projectId" value={projectId} />
      {returnEvent ? <input type="hidden" name="returnEvent" value={returnEvent} /> : null}
      {editing ? (
        <>
          <input type="hidden" name="id" value={initial['id']} />
          <input type="hidden" name="version" value={initial['version']} />
        </>
      ) : null}
      <Field name="name" label="Actividad" errors={errors} className="md:col-span-2">
        <input {...fieldProps('name', values, errors)} maxLength={200} required autoFocus={!editing} autoComplete="off" />
      </Field>
      {events.length > 0 ? (
        <Field name="eventId" label="Evento" errors={errors}>
          <select
            id="eventId"
            name="eventId"
            className="field"
            value={eventId}
            onChange={(event) => {
              const next = event.target.value;
              setEventId(next);
              // Los ítems de otro evento no caben en una actividad de este evento.
              if (next !== '') setSelected((ids) => ids.filter((id) => eventOf.get(id) === next));
            }}
          >
            <option value="">Todo el proyecto</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field name="responsible" label="Responsable" errors={errors}>
        <select {...fieldProps('responsible', values, errors)}>
          <option value="">Sin asignar</option>
          <option value={WHOLE_TEAM}>Equipo completo</option>
          {withCurrent(workers, initial['workerId'] || null, initial['workerName'] || null, 'inactivo').map((worker) => (
            <option key={worker.id} value={worker.id}>
              {worker.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="startDate" label={milestone ? 'Fecha' : 'Inicio'} errors={errors}>
        <input type="date" {...fieldProps('startDate', values, errors)} required />
      </Field>
      {milestone ? null : (
        <Field name="endDate" label="Fin" errors={errors}>
          <input type="date" {...fieldProps('endDate', values, errors)} required />
        </Field>
      )}
      <label className="flex items-center gap-2 self-end text-[0.78125rem]">
        <input type="checkbox" name="isMilestone" checked={milestone} onChange={(event) => setMilestone(event.target.checked)} />
        Hito (un solo día, por ejemplo la ceremonia)
      </label>
      <Field name="dependsOnId" label="Depende de (opcional)" errors={errors}>
        <select {...fieldProps('dependsOnId', values, errors)}>
          <option value="">Ninguna</option>
          {activities.map((activity) => (
            <option key={activity.id} value={activity.id}>
              {activity.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="notes" label="Notas (opcional)" errors={errors} className="md:col-span-2">
        <textarea {...fieldProps('notes', values, errors)} rows={2} maxLength={1000} />
      </Field>
      <div className="md:col-span-2">
        <p className="label">Ítems vinculados (opcional)</p>
        <input type="hidden" name="itemIds" value={selected.join(',')} />
        <ItemPicker items={items} eventId={eventId} selected={selected} onChange={setSelected} />
        {errors?.['itemIds'] ? <p className="mt-1 text-[0.6875rem] text-ba">{errors['itemIds'][0]}</p> : null}
      </div>
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-p" disabled={pending}>
          {pending ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear actividad'}
        </button>
        <Link href={`/operacion/planificacion?vista=actividades${returnEvent ? `&evento=${returnEvent}` : ''}`} className="btn">
          Cancelar
        </Link>
        <FormMessage status={state.status} message={state.message} />
      </div>
    </form>
  );
}

export function DeleteActivityButton({ id, version, name }: { id: string; version: number; name: string }) {
  const { pending, error, save } = useInlineSave<'delete'>();
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={pending}
        aria-label={`Eliminar la actividad ${name}`}
        onClick={() => {
          if (window.confirm(`¿Eliminar la actividad «${name}»? Queda en el historial, pero no se puede deshacer desde la pantalla.`)) {
            save('delete', () => removeActivity({ id, version }));
          }
        }}
      >
        {pending ? '…' : '✕'}
      </button>
      <InlineError message={error?.message} />
    </>
  );
}

/** Campos comunes del control: descripción, responsable y fecha límite. */
function CheckFields({ values, errors, workers, compact }: { values: Record<string, string>; errors: Record<string, string[] | undefined> | undefined; workers: Option[]; compact: boolean }) {
  return (
    <>
      <Field name="description" label="Control" errors={errors} className={compact ? 'min-w-60 flex-[2]' : 'md:col-span-2'}>
        <input {...fieldProps('description', values, errors)} maxLength={300} required autoComplete="off" placeholder="Por ejemplo: prueba de sonido" />
      </Field>
      <Field name="workerId" label="Responsable" errors={errors} className={compact ? 'min-w-45 flex-1' : ''}>
        <select {...fieldProps('workerId', values, errors)}>
          <option value="">Sin asignar</option>
          {withCurrent(workers, values['currentWorkerId'] || null, values['currentWorkerName'] || null, 'inactivo').map((worker) => (
            <option key={worker.id} value={worker.id}>
              {worker.name}
            </option>
          ))}
        </select>
      </Field>
      <Field name="dueAt" label="Fecha límite (opcional)" errors={errors} className={compact ? 'min-w-45 flex-1' : ''}>
        <input type="datetime-local" {...fieldProps('dueAt', values, errors)} />
      </Field>
    </>
  );
}

/** Alta rápida al pie del checklist previo: el control nuevo va al evento que se está viendo. */
export function CheckQuickAdd({ projectId, eventId, workers }: { projectId: string; eventId: string | null; workers: Option[] }) {
  const [state, action, pending] = useActionState(saveCheck, IDLE);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.status === 'ok') form.current?.reset();
  }, [state]);
  const values = state.status === 'error' ? (state.values ?? {}) : {};
  return (
    <form ref={form} action={action} className="flex flex-wrap items-end gap-3 border-t border-line px-4 py-3" noValidate>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="eventId" value={eventId ?? ''} />
      <CheckFields values={values} errors={state.fieldErrors} workers={workers} compact />
      <div className="flex items-center gap-3">
        <button type="submit" className="btn btn-p" disabled={pending}>
          {pending ? 'Agregando…' : '+ Agregar control'}
        </button>
        <FormMessage status={state.status} message={state.message} />
      </div>
    </form>
  );
}

export function CheckEditForm({ projectId, events, workers, initial, returnEvent }: { projectId: string; events: Option[]; workers: Option[]; initial: Record<string, string>; returnEvent: string | null }) {
  const [state, action, pending] = useActionState(saveCheck, IDLE);
  const values = { ...initial, ...(state.values ?? {}) };
  const errors = state.fieldErrors;
  return (
    <form action={action} className="grid gap-4 p-4 md:grid-cols-2" noValidate>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="id" value={initial['id']} />
      <input type="hidden" name="version" value={initial['version']} />
      {returnEvent ? <input type="hidden" name="returnEvent" value={returnEvent} /> : null}
      <CheckFields values={values} errors={errors} workers={workers} compact={false} />
      {events.length > 0 ? (
        <Field name="eventId" label="Evento" errors={errors}>
          <select {...fieldProps('eventId', values, errors)}>
            <option value="">Todo el proyecto</option>
            {events.map((event) => (
              <option key={event.id} value={event.id}>
                {event.name}
              </option>
            ))}
          </select>
        </Field>
      ) : (
        <input type="hidden" name="eventId" value="" />
      )}
      <div className="flex flex-wrap items-center gap-3 md:col-span-2">
        <button type="submit" className="btn btn-p" disabled={pending}>
          {pending ? 'Guardando…' : 'Guardar cambios'}
        </button>
        <Link href={`/operacion/ejecucion${returnEvent ? `?evento=${returnEvent}` : ''}`} className="btn">
          Cancelar
        </Link>
        <FormMessage status={state.status} message={state.message} />
      </div>
    </form>
  );
}

/** ✎ ↑ ↓ ✕ de un control del checklist previo. */
export function CheckRowActions({
  id,
  version,
  description,
  editHref,
  first,
  last,
}: {
  id: string;
  version: number;
  description: string;
  editHref: string;
  first: boolean;
  last: boolean;
}) {
  const { pending, error, save } = useInlineSave<'move' | 'delete'>();
  return (
    <div className="flex flex-none items-center gap-1">
      <Link href={editHref} className="btn px-2! py-0.5!" aria-label={`Editar el control ${description}`}>
        ✎
      </Link>
      <button type="button" className="btn px-2! py-0.5!" disabled={pending || first} aria-label={`Subir el control ${description}`} onClick={() => save('move', () => moveCheck({ id, direction: 'up' }))}>
        ↑
      </button>
      <button type="button" className="btn px-2! py-0.5!" disabled={pending || last} aria-label={`Bajar el control ${description}`} onClick={() => save('move', () => moveCheck({ id, direction: 'down' }))}>
        ↓
      </button>
      <button
        type="button"
        className="btn px-2! py-0.5!"
        disabled={pending}
        aria-label={`Eliminar el control ${description}`}
        onClick={() => {
          if (window.confirm(`¿Eliminar el control «${description}»?`)) save('delete', () => removeCheck({ id, version }));
        }}
      >
        ✕
      </button>
      <InlineError message={error?.message} />
    </div>
  );
}

/** Copia al evento actual los controles de otro evento (o los de todo el proyecto). */
export function CopyChecksForm({ projectId, toEventId, sources }: { projectId: string; toEventId: string; sources: Option[] }) {
  const [state, action, pending] = useActionState(copyChecks, IDLE);
  if (sources.length === 0) return null;
  return (
    <form action={action} className="flex flex-wrap items-end gap-3 border-t border-line px-4 py-3" noValidate>
      <input type="hidden" name="projectId" value={projectId} />
      <input type="hidden" name="toEventId" value={toEventId} />
      <div>
        <label className="label" htmlFor="fromEventId">
          Copiar controles de
        </label>
        <select id="fromEventId" name="fromEventId" className="field" defaultValue={sources[0]?.id}>
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn" disabled={pending}>
        {pending ? 'Copiando…' : 'Copiar a este evento'}
      </button>
      <FormMessage status={state.status} message={state.message} />
    </form>
  );
}
