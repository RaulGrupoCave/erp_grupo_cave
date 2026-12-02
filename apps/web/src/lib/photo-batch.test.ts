import { describe, expect, it } from 'vitest';
import { MAX_PHOTOS_PER_BATCH, PHOTOS_PER_REQUEST, photosToPlace, placementTandas } from './photo-batch';

const photos = (n: number, proposed: (i: number) => boolean = () => false) =>
  Array.from({ length: n }, (_, i) => ({ id: `f${i + 1}`, proposed: proposed(i) }));

describe('tandas de la bandeja (IA3)', () => {
  it('60 fotos salen en 4 tandas de 15', () => {
    const tandas = placementTandas(photosToPlace(photos(60)));
    expect(tandas.map((t) => t.length)).toEqual([15, 15, 15, 15]);
    expect(PHOTOS_PER_REQUEST * 4).toBe(MAX_PHOTOS_PER_BATCH);
  });

  it('nunca envía más de 60 por clic y la última tanda puede ser menor', () => {
    expect(placementTandas(photosToPlace(photos(100))).flat()).toHaveLength(60);
    expect(placementTandas(photosToPlace(photos(17))).map((t) => t.length)).toEqual([15, 2]);
    expect(placementTandas([])).toEqual([]);
  });

  it('retoma primero las fotos sin propuesta', () => {
    expect(photosToPlace(photos(5, (i) => i < 3))).toEqual(['f4', 'f5']);
  });

  it('si todas tienen propuesta, vuelve a enviarlas todas', () => {
    expect(photosToPlace(photos(3, () => true))).toEqual(['f1', 'f2', 'f3']);
  });
});
