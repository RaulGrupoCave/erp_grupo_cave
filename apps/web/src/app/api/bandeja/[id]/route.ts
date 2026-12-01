import { getInboxPhotoFile } from '@erp/db';
import { scopeOf } from '@/domain/access/permissions';
import { authorize } from '@/server/auth';
import { db } from '@/server/db';
import { toUserMessage } from '@/server/errors';
import { contentDisposition, jsonError, UUID } from '@/server/http';
import { fileStorage, SIGNED_URL_SECONDS } from '@/server/storage';

const NOT_FOUND = 'Foto no encontrada.';

/** Muestra una foto de la bandeja a quien la subió o a quien ve toda la bandeja (sin enlaces públicos). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params;
  if (!UUID.test(id)) return jsonError(404, NOT_FOUND);
  try {
    const photo = await getInboxPhotoFile(db(), id);
    // Sin permiso se responde igual que si no existiera.
    const auth = await authorize('evidence.batch', photo ? { projectId: photo.projectId } : {});
    if (!auth.ok) return jsonError(auth.status === 401 ? 401 : 404, auth.status === 401 ? auth.message : NOT_FOUND);
    const storage = fileStorage();
    if (!photo || photo.storageProvider !== storage.provider) return jsonError(404, NOT_FOUND);
    if (scopeOf(auth.user).kind !== 'all' && photo.uploadedBy !== auth.user.id) return jsonError(404, NOT_FOUND);
    // Almacenamiento remoto: enlace temporal, sin que el archivo pase por este servidor.
    if (storage.signedReadUrl) {
      try {
        const url = await storage.signedReadUrl(photo.storageKey, SIGNED_URL_SECONDS);
        return new Response(null, { status: 302, headers: { Location: url, 'Cache-Control': 'private, no-store' } });
      } catch {
        console.error('[erp] No se pudo crear el enlace temporal', { inboxId: photo.id });
        return jsonError(404, 'El archivo no está disponible.');
      }
    }
    let bytes: Buffer;
    try {
      bytes = await storage.read(photo.storageKey);
    } catch {
      console.error('[erp] Foto de bandeja no encontrada en el almacenamiento', { inboxId: photo.id });
      return jsonError(404, 'El archivo de la foto no está disponible.');
    }
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': photo.mimeType,
        'Content-Length': String(bytes.length),
        'Content-Disposition': contentDisposition('inline', photo.originalFilename),
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
      },
    });
  } catch (error) {
    return jsonError(500, toUserMessage(error));
  }
}
