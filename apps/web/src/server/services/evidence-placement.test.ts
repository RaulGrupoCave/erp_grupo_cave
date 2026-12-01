/**
 * Ubicación de fotos con un adaptador simulado (PLAN.md, parte IA2): sin llamadas reales ni
 * coste. Fotos e ítems son sintéticos.
 */
import { describe, expect, it, vi } from 'vitest';
import { AiProviderError, type AiCapabilities, type AiProviderAdapter, type ImagePlacementRequest } from '@/integrations/ai/types';
import { CURRENT_PLACEMENT_PROMPT } from '@/prompts/evidencias-ubicacion';
import { runPlacement, type PlacementDeps } from './evidence-placement';

const CAPS: AiCapabilities = { pdfInput: true, structuredOutput: true, maxPdfBytes: null, imageInput: true };

const ITEMS = [
  { itemId: 'item-tarima', code: '1.1', rubro: 'Escenario', producto: 'Tarima', subproducto: null, descripcion: 'Tarima de 6 × 4 m' },
  { itemId: 'item-led', code: '2.1', rubro: 'Audio, luces y video', producto: 'Pantalla LED', subproducto: 'Video', descripcion: 'P3 6 × 3 m' },
];

/** Responde ubicando cada foto en I1 salvo la última de cada tanda, que queda sin ubicar. */
const answerAll = (request: ImagePlacementRequest) => ({
  fotos: request.images.map((image, index) => ({
    foto: image.ref,
    item: index === request.images.length - 1 ? null : 'I1',
    confianza: index === request.images.length - 1 ? 'baja' : 'alta',
    motivo: 'Se ve la tarima',
  })),
});

function setup(answer: (request: ImagePlacementRequest) => Promise<unknown> | unknown, overrides: Partial<PlacementDeps> = {}, photoCount = 3) {
  const placeImages = vi.fn(async (request: ImagePlacementRequest) => ({
    output: await answer(request),
    providerRequestId: 'req-1',
    providerResponseId: 'resp-1',
    usage: { inputTokens: 100, outputTokens: 10, totalTokens: 110 },
  }));
  const adapter: AiProviderAdapter = {
    id: 'simulado',
    capabilities: () => CAPS,
    extract: async () => ({ output: {}, providerRequestId: null, providerResponseId: null, usage: null }),
    placeImages,
  };
  const deps: PlacementDeps = {
    adapter,
    model: 'modelo-simulado',
    prompt: CURRENT_PLACEMENT_PROMPT,
    timeoutMs: 5_000,
    maxRetries: 2,
    eventName: 'Quito',
    instructions: 'Montaje del auditorio',
    photos: Array.from({ length: photoCount }, (_, index) => ({ inboxId: `foto-${index + 1}` })),
    candidates: ITEMS,
    claim: vi.fn(async () => true),
    readImage: vi.fn(async () => new Uint8Array([0xff, 0xd8, 0xff])),
    complete: vi.fn(async () => true),
    fail: vi.fn(async () => true),
    sleep: vi.fn(async () => undefined),
    ...overrides,
  };
  return { deps, placeImages };
}

describe('ubicación de fotos con IA', () => {
  it('envía tandas con la lista de ítems y guarda la propuesta traducida a ids internos', async () => {
    const { deps, placeImages } = setup(answerAll, { photosPerCall: 2 });
    const outcome = await runPlacement(deps, 'lote-1');

    expect(outcome).toEqual({ status: 'processed', placed: 1, total: 3 });
    expect(placeImages).toHaveBeenCalledTimes(2);
    const first = placeImages.mock.calls[0]![0];
    expect(first.images.map((image) => image.ref)).toEqual(['F1', 'F2']);
    expect(first.user).toContain('I2 (ítem 2.1)');
    expect(first.user).toContain('Montaje del auditorio');
    expect(first.user).not.toContain('item-led');
    expect(placeImages.mock.calls[1]![0].images.map((image) => image.ref)).toEqual(['F3']);

    const [, raw, results, meta] = vi.mocked(deps.complete).mock.calls[0]!;
    expect(results).toEqual([
      { inboxId: 'foto-1', itemId: 'item-tarima', confidence: 'alta', reason: 'Se ve la tarima' },
      { inboxId: 'foto-2', itemId: null, confidence: 'baja', reason: 'Se ve la tarima' },
      { inboxId: 'foto-3', itemId: null, confidence: 'baja', reason: 'Se ve la tarima' },
    ]);
    expect(raw).toMatchObject({ schema_version: 'evidence-placement-v1', fotos: { F1: 'foto-1' }, items: { I2: 'item-led' } });
    expect(meta.totalTokens).toBe(220);
    expect(deps.fail).not.toHaveBeenCalled();
  });

  it('no repite un pedido que otro proceso ya tomó (doble clic)', async () => {
    const { deps, placeImages } = setup(answerAll, { claim: vi.fn(async () => false) });
    expect(await runPlacement(deps, 'lote-1')).toEqual({ status: 'skipped' });
    expect(placeImages).not.toHaveBeenCalled();
  });

  it('sin placeImages o sin imágenes en el modelo falla como no admitido', async () => {
    const { deps } = setup(answerAll);
    const withoutPlacement: AiProviderAdapter = { ...deps.adapter };
    delete withoutPlacement.placeImages;
    expect(await runPlacement({ ...deps, adapter: withoutPlacement }, 'lote-1')).toEqual({ status: 'failed', code: 'unsupported' });

    const noImages = setup(answerAll);
    noImages.deps.adapter.capabilities = () => ({ ...CAPS, imageInput: false });
    expect(await runPlacement(noImages.deps, 'lote-2')).toEqual({ status: 'failed', code: 'unsupported' });
    expect(noImages.placeImages).not.toHaveBeenCalled();
  });

  it('una respuesta que omite fotos o inventa ítems no se guarda', async () => {
    const { deps } = setup((request) => ({ fotos: [{ foto: request.images[0]!.ref, item: 'I7', confianza: 'alta', motivo: '' }] }));
    expect(await runPlacement(deps, 'lote-1')).toEqual({ status: 'failed', code: 'schema_mismatch' });
    expect(deps.complete).not.toHaveBeenCalled();
    const error = vi.mocked(deps.fail).mock.calls[0]![1];
    expect(JSON.stringify(error.rawResponse)).toContain('Ítem inexistente para F1: I7');
  });

  it('si falla la segunda tanda no guarda la primera (sin resultados parciales)', async () => {
    let call = 0;
    const { deps } = setup(
      (request) => {
        call += 1;
        if (call === 2) throw new AiProviderError('refusal', 'no');
        return answerAll(request);
      },
      { photosPerCall: 2 },
    );
    expect(await runPlacement(deps, 'lote-1')).toEqual({ status: 'failed', code: 'refusal' });
    expect(deps.complete).not.toHaveBeenCalled();
  });

  it('reintenta errores transitorios y no los permanentes', async () => {
    let attempts = 0;
    const transient = setup((request) => {
      attempts += 1;
      if (attempts < 3) throw new AiProviderError('transient', 'sobrecarga', { retryAfterMs: 10 });
      return answerAll(request);
    });
    expect((await runPlacement(transient.deps, 'lote-1')).status).toBe('processed');
    expect(transient.placeImages).toHaveBeenCalledTimes(3);

    const permanent = setup(() => {
      throw new AiProviderError('permanent', 'clave inválida');
    });
    expect(await runPlacement(permanent.deps, 'lote-2')).toEqual({ status: 'failed', code: 'permanent' });
    expect(permanent.placeImages).toHaveBeenCalledTimes(1);
  });

  it('se rinde al agotar el tiempo', async () => {
    const { deps } = setup(
      (request) =>
        new Promise((_resolve, reject) => {
          request.signal.addEventListener('abort', () => reject(new AiProviderError('transient', 'abortado')));
        }),
      { timeoutMs: 20 },
    );
    expect(await runPlacement(deps, 'lote-1')).toEqual({ status: 'failed', code: 'timeout' });
  });

  it('una foto que no se puede leer falla sin llamar a la IA', async () => {
    const { deps, placeImages } = setup(answerAll, { readImage: vi.fn(async () => Promise.reject(new Error('no está'))) });
    expect(await runPlacement(deps, 'lote-1')).toEqual({ status: 'failed', code: 'storage' });
    expect(placeImages).not.toHaveBeenCalled();
  });
});
