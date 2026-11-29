import sharp from 'sharp';
import type { ExecutionReportPhoto } from './execution-report';

/** Lado mayor de una fotografía en el informe: suficiente para imprimir la columna. */
export const REPORT_IMAGE_MAX_SIDE = 1200;
const JPEG_QUALITY = 75;
/** Fotografías que se leen y reducen a la vez (memoria y CPU acotadas). */
const CONCURRENCY = 4;

/**
 * Reduce una fotografía a JPEG para el PDF (PLAN.md, parte E1, decisión E1-D1): pdfkit no admite
 * WebP y las fotos del celular pesan varios MB. Respeta la orientación de la cámara y descarta
 * los metadatos (incluida la ubicación).
 */
export async function prepareReportImage(bytes: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(bytes, { failOn: 'error' })
    .rotate()
    .resize({ width: REPORT_IMAGE_MAX_SIDE, height: REPORT_IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#FFFFFF' })
    .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

export interface ReportPhotoSource {
  id: string;
  caption: string;
  /** Lee el archivo; null si no está en el almacenamiento actual. */
  read: () => Promise<Buffer | null>;
}

/**
 * Lee y reduce las fotografías con concurrencia acotada, conservando el orden. Una fotografía
 * que no se puede leer o procesar queda como «no disponible» y no detiene el informe.
 */
export async function loadReportPhotos(
  sources: readonly ReportPhotoSource[],
  prepare: (bytes: Buffer) => Promise<ExecutionReportPhoto['image']> = prepareReportImage,
): Promise<ExecutionReportPhoto[]> {
  const result: ExecutionReportPhoto[] = new Array(sources.length);
  let next = 0;
  async function worker() {
    while (next < sources.length) {
      const index = next;
      next += 1;
      const source = sources[index];
      if (!source) continue;
      let image: ExecutionReportPhoto['image'] = null;
      try {
        const bytes = await source.read();
        image = bytes ? await prepare(bytes) : null;
      } catch {
        console.error('[erp] Fotografía omitida en el informe de ejecución', { evidenceId: source.id });
      }
      result[index] = { image, caption: source.caption };
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, sources.length) }, worker));
  return result;
}
