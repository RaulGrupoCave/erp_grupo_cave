'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { checkImageSize, IMAGE_ACCEPT, IMAGE_ERROR_MESSAGES } from '@/lib/image';
import { preparePaymentReceiptUpload, removePaymentReceipt } from '@/server/actions/payment-receipts';
import { InlineError } from './inline';

/** Comprobante ya guardado, tal como lo muestra la celda. */
export interface ReceiptLink {
  id: string;
  filename: string;
}

/**
 * Celda «Comprobante» de un ítem en Abastecimiento (parte AB1): enlaces a las fotografías de
 * los comprobantes de pago del ítem y, para quien edita, un botón para subir otra (en un celular
 * abre la cámara o la galería) y otro para quitar cada una. El servidor valida tamaño y contenido.
 */
export function PaymentReceiptCell({
  itemId,
  itemLabel,
  receipts,
  maxBytes,
  canEdit,
}: {
  itemId: string;
  itemLabel: string;
  receipts: ReceiptLink[];
  maxBytes: number;
  canEdit: boolean;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function upload(file: File) {
    const invalid = checkImageSize(file.size, maxBytes);
    if (invalid) {
      setError(IMAGE_ERROR_MESSAGES[invalid](maxBytes));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      const response = await sendReceipt(itemId, file);
      const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (response.status === 201 && payload.ok) router.refresh();
      else setError(payload.error ?? 'No se pudo guardar el comprobante.');
    } catch {
      setError('Se perdió la conexión con el servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(receipt: ReceiptLink) {
    if (!window.confirm(`¿Eliminar el comprobante «${receipt.filename}» del ítem ${itemLabel}? Se borrará el archivo y no se puede deshacer.`)) return;
    setBusy(true);
    setError(undefined);
    const result = await removePaymentReceipt(receipt.id).catch(() => ({ ok: false as const, message: 'Se perdió la conexión con el servidor.' }));
    setBusy(false);
    if (result.ok) router.refresh();
    else setError(result.message);
  }

  return (
    <div className="flex min-w-24 flex-col items-start gap-1">
      {receipts.map((receipt, index) => (
        <span key={receipt.id} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <a
            href={`/api/comprobantes/${receipt.id}`}
            target="_blank"
            rel="noopener"
            className="font-semibold text-bl hover:underline"
            title={receipt.filename}
          >
            ◫ Ver{receipts.length > 1 ? ` ${index + 1}` : ''}
          </a>
          {canEdit ? (
            <button
              type="button"
              className="text-mut2 hover:text-ba disabled:opacity-50"
              disabled={busy}
              aria-label={`Eliminar el comprobante ${receipt.filename} del ítem ${itemLabel}`}
              onClick={() => void remove(receipt)}
            >
              ✕
            </button>
          ) : null}
        </span>
      ))}
      {receipts.length === 0 && !canEdit ? <span className="text-mut">—</span> : null}
      {canEdit ? (
        <>
          <input
            ref={inputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            disabled={busy}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file) void upload(file);
            }}
          />
          <button
            type="button"
            className="btn !px-2 !py-1 text-[0.6875rem] whitespace-nowrap"
            disabled={busy}
            aria-label={`Subir la foto del comprobante del ítem ${itemLabel}`}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? 'Guardando…' : '+ Foto'}
          </button>
        </>
      ) : null}
      <InlineError message={error} />
    </div>
  );
}

/** Envía un comprobante: directo al almacenamiento remoto con permiso de un solo uso, o al servidor. */
async function sendReceipt(itemId: string, file: File): Promise<Response> {
  const target = await preparePaymentReceiptUpload({ itemId, size: file.size, type: file.type });
  if (!target.ok) return Response.json({ ok: false, error: target.message }, { status: 400 });
  if (target.mode === 'direct') {
    const uploaded = await fetch(target.url, {
      method: 'PUT',
      body: file,
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-upsert': 'false' },
    });
    if (!uploaded.ok) return Response.json({ ok: false, error: 'No se pudo subir el comprobante al almacenamiento.' }, { status: 502 });
    return fetch(`/api/items/${itemId}/comprobantes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: target.key, filename: file.name }),
    });
  }
  const body = new FormData();
  body.append('foto', file);
  return fetch(`/api/items/${itemId}/comprobantes`, { method: 'POST', body });
}
