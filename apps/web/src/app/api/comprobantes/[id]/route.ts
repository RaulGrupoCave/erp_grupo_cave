import { getPaymentReceiptFile } from '@erp/db';
import { authorize } from '@/server/auth';
import { db } from '@/server/db';
import { toUserMessage } from '@/server/errors';
import { contentDisposition, jsonError, UUID } from '@/server/http';
import { fileStorage, SIGNED_URL_SECONDS } from '@/server/storage';

/** Muestra la fotografía de un comprobante de pago a quien ve Abastecimiento (sin enlaces públicos; parte AB1). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, 'Comprobante no encontrado.');
  try {
    const receipt = await getPaymentReceiptFile(db(), id);
    // Sin permiso sobre el ítem se responde igual que si no existiera.
    const auth = await authorize('procurement.read', receipt ? { itemId: receipt.itemId } : {});
    if (!auth.ok) return jsonError(auth.status === 401 ? 401 : 404, auth.status === 401 ? auth.message : 'Comprobante no encontrado.');
    const storage = fileStorage();
    if (!receipt || receipt.storageProvider !== storage.provider) return jsonError(404, 'Comprobante no encontrado.');
    // Almacenamiento remoto: enlace temporal, sin que el archivo pase por este servidor.
    if (storage.signedReadUrl) {
      try {
        const url = await storage.signedReadUrl(receipt.storageKey, SIGNED_URL_SECONDS);
        return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'private, no-store' } });
      } catch {
        console.error('[erp] No se pudo crear el enlace temporal', { id: receipt.id });
        return jsonError(404, 'El archivo no está disponible.');
      }
    }
    let bytes: Buffer;
    try {
      bytes = await storage.read(receipt.storageKey);
    } catch {
      console.error('[erp] Comprobante no encontrado en el almacenamiento', { receiptId: receipt.id });
      return jsonError(404, 'El archivo del comprobante no está disponible.');
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        // Tipo detectado por contenido al cargar; nunca el que declaró el navegador.
        'Content-Type': receipt.mimeType,
        'Content-Length': String(bytes.length),
        'Content-Disposition': contentDisposition('inline', receipt.originalFilename),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return jsonError(500, toUserMessage(error));
  }
}
