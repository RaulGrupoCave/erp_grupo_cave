'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { Pill } from '@/components/ui';
import { formatBytes } from '@/lib/format';
import { MAX_PHOTOS_PER_BATCH, photosToPlace, placementTandas } from '@/lib/photo-batch';
import { discardInboxPhoto, placeInboxPhotos, requestPhotoPlacement } from '@/server/actions/photo-inbox';

export interface InboxPhotoView {
  id: string;
  filename: string;
  sizeBytes: number;
  uploadedByName: string | null;
  batchId: string | null;
  proposedItemId: string | null;
  proposedConfidence: 'alta' | 'media' | 'baja' | null;
  proposedReason: string | null;
}

export interface InboxItemOption {
  id: string;
  label: string;
}

const CONFIDENCE_LABEL = { alta: 'confianza alta', media: 'confianza media', baja: 'confianza baja' } as const;

/** Elección del usuario para una foto; se descarta si llega una propuesta nueva de la IA. */
interface Choice {
  batchId: string | null;
  itemId: string;
  checked: boolean;
}

/**
 * Bandeja de un evento (PLAN.md, parte IA2): cada foto con la propuesta de la IA en violeta
 * («Propuesta IA») o sin ubicar, una lista para elegir o cambiar el ítem y una casilla. Las de
 * confianza alta llegan marcadas (IA2-D1); nada se guarda en un ítem hasta «Guardar en sus ítems».
 */
export function InboxBoard({ photos, items }: { photos: readonly InboxPhotoView[]; items: readonly InboxItemOption[] }) {
  const router = useRouter();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [description, setDescription] = useState('');
  const [pending, startTransition] = useTransition();
  const known = new Set(items.map((item) => item.id));

  const choiceOf = (photo: InboxPhotoView): Choice => {
    const saved = choices[photo.id];
    if (saved && saved.batchId === photo.batchId) return saved;
    const proposed = photo.proposedItemId && known.has(photo.proposedItemId) ? photo.proposedItemId : '';
    return { batchId: photo.batchId, itemId: proposed, checked: proposed !== '' && photo.proposedConfidence === 'alta' };
  };
  const update = (photo: InboxPhotoView, change: Partial<Choice>) =>
    setChoices((current) => ({ ...current, [photo.id]: { ...choiceOf(photo), ...change } }));

  const selected = photos.filter((photo) => {
    const choice = choiceOf(photo);
    return choice.checked && choice.itemId !== '';
  });

  function save() {
    setNotice(null);
    startTransition(async () => {
      const result = await placeInboxPhotos({
        placements: selected.map((photo) => ({ inboxId: photo.id, itemId: choiceOf(photo).itemId })),
        description,
      });
      if (!result.ok) {
        setNotice({ tone: 'error', text: result.message });
        return;
      }
      setErrors(Object.fromEntries(result.failures.map((failure) => [failure.inboxId, failure.message])));
      const failed = result.failures.length;
      setNotice(
        failed === 0
          ? { tone: 'ok', text: result.placed === 1 ? 'Se guardó 1 foto en su ítem.' : `Se guardaron ${result.placed} fotos en sus ítems.` }
          : { tone: 'error', text: `Se guardaron ${result.placed}; ${failed} ${failed === 1 ? 'quedó' : 'quedaron'} en la bandeja (revisa el motivo en cada una).` },
      );
      if (failed === 0) setDescription('');
      router.refresh();
    });
  }

  function discard(photo: InboxPhotoView) {
    if (!window.confirm(`¿Descartar la foto «${photo.filename}»? Se borrará el archivo y no se puede deshacer.`)) return;
    startTransition(async () => {
      const result = await discardInboxPhoto(photo.id);
      if (!result.ok) setErrors((current) => ({ ...current, [photo.id]: result.message }));
      router.refresh();
    });
  }

  if (photos.length === 0) {
    return <p className="p-4 text-xs text-mut">La bandeja está vacía. Sube fotos arriba para ubicarlas en sus ítems.</p>;
  }

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() => photos.forEach((photo) => choiceOf(photo).itemId !== '' && update(photo, { checked: true }))}
        >
          Marcar las que tienen ítem
        </button>
        <button type="button" className="btn" disabled={pending} onClick={() => photos.forEach((photo) => update(photo, { checked: false }))}>
          Desmarcar todas
        </button>
      </div>

      <ul className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-3">
        {photos.map((photo) => {
          const choice = choiceOf(photo);
          const proposed = photo.batchId !== null;
          const isProposal = proposed && choice.itemId !== '' && choice.itemId === photo.proposedItemId;
          return (
            <li key={photo.id} className={`overflow-hidden rounded-md border bg-card ${choice.checked ? 'border-bl' : 'border-line'}`}>
              <a href={`/api/bandeja/${photo.id}`} target="_blank" rel="noopener" title="Ver en tamaño completo">
                {/* Foto privada servida por la aplicación tras comprobar el permiso. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/bandeja/${photo.id}`} alt={photo.filename} loading="lazy" className="aspect-[4/3] w-full bg-line object-cover" />
              </a>
              <div className="space-y-1.5 px-2.5 py-2">
                <p className="text-[0.71875rem] font-medium break-all">{photo.filename}</p>
                <p className="text-[0.6875rem] text-mut2">
                  {formatBytes(photo.sizeBytes)}
                  {photo.uploadedByName ? ` · ${photo.uploadedByName}` : ''}
                </p>
                {proposed ? (
                  photo.proposedItemId ? (
                    <div className="text-[0.6875rem] leading-snug text-vi">
                      <Pill tone="vi">◆ Propuesta IA · {photo.proposedConfidence ? CONFIDENCE_LABEL[photo.proposedConfidence] : ''}</Pill>
                      {photo.proposedReason ? <p className="mt-1">{photo.proposedReason}</p> : null}
                    </div>
                  ) : (
                    <div className="text-[0.6875rem] leading-snug text-mut">
                      <Pill>IA: sin ubicar</Pill>
                      {photo.proposedReason ? <p className="mt-1">{photo.proposedReason}</p> : null}
                    </div>
                  )
                ) : null}
                <label className="sr-only" htmlFor={`item-${photo.id}`}>
                  Ítem de {photo.filename}
                </label>
                <select
                  id={`item-${photo.id}`}
                  className={`field !py-1.5 text-xs ${isProposal ? 'text-vi' : ''}`}
                  value={choice.itemId}
                  disabled={pending}
                  onChange={(event) => update(photo, { itemId: event.currentTarget.value, checked: event.currentTarget.value !== '' })}
                >
                  <option value="">— Elegir ítem —</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[0.71875rem]">
                    <input
                      type="checkbox"
                      checked={choice.checked}
                      disabled={pending || choice.itemId === ''}
                      onChange={(event) => update(photo, { checked: event.currentTarget.checked })}
                    />
                    Guardar
                  </label>
                  <button
                    type="button"
                    className="text-[0.6875rem] font-semibold text-ba hover:underline disabled:opacity-50"
                    disabled={pending}
                    onClick={() => discard(photo)}
                  >
                    Descartar
                  </button>
                </div>
                {errors[photo.id] ? (
                  <p role="alert" className="text-[0.6875rem] leading-snug text-ba">
                    {errors[photo.id]}
                  </p>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>

      <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-line pt-3">
        <div className="min-w-55 flex-1">
          <label className="label" htmlFor="bandeja-descripcion">
            Descripción (opcional, se aplica a las fotos que guardes ahora)
          </label>
          <input
            id="bandeja-descripcion"
            className="field"
            maxLength={300}
            autoComplete="off"
            value={description}
            disabled={pending}
            onChange={(event) => setDescription(event.currentTarget.value)}
          />
        </div>
        <button type="button" className="btn btn-p" disabled={pending || selected.length === 0} onClick={save}>
          {pending ? 'Guardando…' : `Guardar en sus ítems (${selected.length})`}
        </button>
      </div>
      {notice ? (
        <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`mt-2.5 text-xs ${notice.tone === 'error' ? 'text-ba' : 'text-ok'}`}>
          {notice.text}
        </p>
      ) : null}
    </div>
  );
}

/**
 * «Ubicar con IA»: indicaciones libres y el botón (PLAN.md, parte IA3). Un clic toma hasta 60 fotos
 * (primero las que aún no tienen propuesta), las divide en tandas de 15 y las envía una tras otra
 * sin que el usuario haga nada más; cada tanda se procesa en el servidor y su propuesta aparece al
 * terminar. Cada tanda lleva su clave de operación (evita repetidos por doble clic o reintento).
 * Sin IA lista, el botón queda desactivado y se explica qué falta.
 */
export function PlacementPanel({
  projectId,
  eventId,
  photos,
  ready,
  problems,
  running,
}: {
  projectId: string;
  eventId: string | null;
  photos: readonly { id: string; proposed: boolean }[];
  ready: boolean;
  problems: readonly string[];
  running: boolean;
}) {
  const router = useRouter();
  const [instructions, setInstructions] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const busy = progress !== null;
  const disabled = !ready || running || busy || photos.length === 0;

  // Avisa antes de cerrar o recargar la pestaña mientras quedan tandas por enviar.
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);

  async function placeAll() {
    const tandas = placementTandas(photosToPlace(photos));
    if (tandas.length === 0) return;
    const keys = tandas.map(() => crypto.randomUUID());
    const total = tandas.reduce((sum, tanda) => sum + tanda.length, 0);
    let done = 0;
    let placed = 0;
    let reviewed = 0;
    setMessage(null);
    setProgress({ done, total });
    try {
      for (const [index, tanda] of tandas.entries()) {
        const result = await requestPhotoPlacement({ projectId, eventId, instructions, inboxIds: tanda, idempotencyKey: keys[index]! }).catch(() => ({
          ok: false as const,
          message: 'Se perdió la conexión con el servidor.',
        }));
        if (!result.ok) {
          const before = done > 0 ? ` Las ${done} fotos anteriores ya tienen su propuesta; vuelve a pulsar «Ubicar con IA» para seguir con las que faltan.` : '';
          setMessage({ ok: false, text: `${result.message}${before}` });
          return;
        }
        done += tanda.length;
        placed += result.placed;
        reviewed += result.total;
        setProgress({ done, total });
        router.refresh();
      }
      setMessage({
        ok: true,
        text: `La IA revisó ${reviewed === 1 ? '1 foto' : `${reviewed} fotos`} y propuso ítem para ${placed}. Revisa la bandeja y pulsa «Guardar en sus ítems».`,
      });
    } finally {
      setProgress(null);
      router.refresh();
    }
  }

  const pendingCount = photosToPlace(photos).length;
  const rest = photos.filter((photo) => !photo.proposed).length - MAX_PHOTOS_PER_BATCH;

  return (
    <div className="p-4">
      <label className="label" htmlFor="bandeja-indicaciones">
        Indicaciones para la IA (opcional)
      </label>
      <textarea
        id="bandeja-indicaciones"
        className="field min-h-20"
        maxLength={2000}
        value={instructions}
        disabled={busy || running}
        placeholder="Por ejemplo: fotos del montaje del auditorio; las de pantallas LED van a video y las de sillas a mobiliario."
        onChange={(event) => setInstructions(event.currentTarget.value)}
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          className="btn btn-g"
          disabled={disabled}
          title={!ready ? problems.join(' ') : photos.length === 0 ? 'Sube fotos a la bandeja primero.' : undefined}
          onClick={() => void placeAll()}
        >
          {busy ? `Ubicando ${progress.done} de ${progress.total}…` : running ? 'La IA está revisando…' : `◆ Ubicar con IA (${pendingCount})`}
        </button>
        {busy ? (
          <span role="status" className="text-xs text-mut">
            No cierres esta página hasta que termine.
          </span>
        ) : message ? (
          <span role={message.ok ? 'status' : 'alert'} className={`text-xs ${message.ok ? 'text-ok' : 'text-ba'}`}>
            {message.text}
          </span>
        ) : null}
      </div>
      {!ready ? (
        <p className="mt-2.5 text-[0.71875rem] text-mut">
          <b>La IA todavía no está conectada:</b> {problems.join(' ')} Mientras tanto, elige el ítem de cada foto en la bandeja.
        </p>
      ) : (
        <p className="mt-2.5 text-[0.71875rem] text-mut">
          Un clic revisa hasta {MAX_PHOTOS_PER_BATCH} fotos, primero las que aún no tienen propuesta
          {rest > 0 ? ` (las otras ${rest} quedan para el siguiente clic)` : ''}. La IA solo propone: las de confianza alta llegan marcadas y nada se
          guarda en un ítem hasta que pulses «Guardar en sus ítems». Las fotos se envían reducidas al proveedor de IA configurado.
        </p>
      )}
    </div>
  );
}
