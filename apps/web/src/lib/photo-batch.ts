/**
 * Límites de la bandeja de fotos (PLAN.md, partes IA2 e IA3), compartidos por el navegador y el
 * servidor.
 */

/** Fotos que se suben, se ubican con IA o se guardan con un clic. */
export const MAX_PHOTOS_PER_BATCH = 60;
/** Fotos por pedido al servidor al ubicar con IA: una llamada a la IA dentro de los 60 s de Netlify. */
export const PHOTOS_PER_REQUEST = 15;

/** Divide en tandas de PHOTOS_PER_REQUEST, como máximo MAX_PHOTOS_PER_BATCH fotos. */
export function placementTandas<T>(items: readonly T[]): T[][] {
  const limited = items.slice(0, MAX_PHOTOS_PER_BATCH);
  const tandas: T[][] = [];
  for (let start = 0; start < limited.length; start += PHOTOS_PER_REQUEST) tandas.push(limited.slice(start, start + PHOTOS_PER_REQUEST));
  return tandas;
}

/**
 * Fotos que se envían a la IA con un clic: primero las que aún no tienen propuesta (para retomar
 * si se cerró la página a mitad); si todas la tienen, todas (para volver a ubicarlas).
 */
export function photosToPlace<T extends { id: string; proposed: boolean }>(photos: readonly T[]): string[] {
  const pending = photos.filter((photo) => !photo.proposed);
  return (pending.length > 0 ? pending : photos).slice(0, MAX_PHOTOS_PER_BATCH).map((photo) => photo.id);
}
