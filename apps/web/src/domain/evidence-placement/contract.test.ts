import { describe, expect, it } from 'vitest';
import { itemRef, MAX_REASON, photoRef, validatePlacementOutput } from './contract';

const sent = { photoRefs: ['F1', 'F2'], itemRefs: new Set(['I1', 'I2']) };

describe('contrato de ubicación de fotos', () => {
  it('numera fotos e ítems desde 1', () => {
    expect([photoRef(0), photoRef(14)]).toEqual(['F1', 'F15']);
    expect(itemRef(2)).toBe('I3');
  });

  it('acepta una entrada por foto, con ítem de la lista o sin ubicar', () => {
    const result = validatePlacementOutput(
      {
        fotos: [
          { foto: 'F1', item: 'I2', confianza: 'alta', motivo: '  Pantalla LED encendida  ' },
          { foto: 'F2', item: null, confianza: 'baja', motivo: 'Foto borrosa' },
        ],
      },
      sent,
    );
    expect(result).toEqual({
      ok: true,
      placements: [
        { photoRef: 'F1', itemRef: 'I2', confidence: 'alta', reason: 'Pantalla LED encendida' },
        { photoRef: 'F2', itemRef: null, confidence: 'baja', reason: 'Foto borrosa' },
      ],
    });
  });

  it('acorta el motivo', () => {
    const result = validatePlacementOutput(
      {
        fotos: [
          { foto: 'F1', item: 'I1', confianza: 'media', motivo: 'x'.repeat(MAX_REASON + 50) },
          { foto: 'F2', item: 'I1', confianza: 'media', motivo: '' },
        ],
      },
      sent,
    );
    expect(result.ok && result.placements[0]?.reason.length).toBe(MAX_REASON);
  });

  it('rechaza ítems inventados, fotos desconocidas, repetidas u omitidas', () => {
    const result = validatePlacementOutput(
      {
        fotos: [
          { foto: 'F1', item: 'I9', confianza: 'alta', motivo: '' },
          { foto: 'F1', item: 'I1', confianza: 'alta', motivo: '' },
          { foto: 'F7', item: 'I1', confianza: 'alta', motivo: '' },
        ],
      },
      sent,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues).toEqual([
        'Ítem inexistente para F1: I9',
        'Foto repetida: F1',
        'Foto desconocida: F7',
        'Faltan fotos en la respuesta: F2',
      ]);
    }
  });

  it('rechaza una forma distinta del esquema', () => {
    expect(validatePlacementOutput({ fotos: [{ foto: 'F1', item: 'I1', confianza: 'segura', motivo: '' }] }, sent).ok).toBe(false);
    expect(validatePlacementOutput({ fotos: [], extra: 1 }, sent).ok).toBe(false);
    expect(validatePlacementOutput('texto', sent).ok).toBe(false);
  });
});
