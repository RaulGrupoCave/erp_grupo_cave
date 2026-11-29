import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import type { MatrixView } from '../matrix';
import { buildExecutionReportPdf, type ExecutionReportInput, type ExecutionReportPhoto, type ExecutionReportRow } from './execution-report';
import { executionReportFilename, executionReportInput, photoCaption } from './execution-report-data';
import { loadReportPhotos, prepareReportImage, REPORT_IMAGE_MAX_SIDE } from './report-images';

const pageCount = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
const imageCount = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Subtype \/Image\b/g) ?? []).length;

/** Imagen sintética de un color, en el formato pedido. */
function syntheticImage(format: 'jpeg' | 'png' | 'webp', width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 31, g: 95, b: 204 } } })
    .toFormat(format)
    .toBuffer();
}

let landscape: ExecutionReportPhoto['image'];
let portrait: ExecutionReportPhoto['image'];

beforeAll(async () => {
  landscape = await prepareReportImage(await syntheticImage('jpeg', 1600, 1200));
  portrait = await prepareReportImage(await syntheticImage('png', 900, 1600));
});

function row(index: number, photos: ExecutionReportPhoto[]): ExecutionReportRow {
  return {
    code: `1.${index}`,
    title: `Requerimiento sintético ${index} — «ñandú»`,
    categoria: 'Montaje',
    descripcion: 'Descripción de prueba con tildes: área, ceremonia, iluminación.',
    observacion: null,
    dias: '2',
    cant: '1',
    responsible: index % 2 === 0 ? null : 'Trabajador de ejemplo',
    paymentStatus: index % 2 === 0 ? 'Anticipo' : 'Pagado',
    photos,
  };
}

function input(rows: ExecutionReportRow[]): ExecutionReportInput {
  return {
    projectName: 'Proyecto sintético',
    clientName: 'Contratante de ejemplo',
    processCode: 'PROC-001',
    eventName: 'Sede A',
    eventSchedule: null,
    scopeLabel: 'Todos los ítems',
    generatedAt: '29 nov 2026, 10:00',
    generatedBy: 'Usuario de ejemplo',
    demo: false,
    showPayments: true,
    groups: [{ tdrRef: '1', producto: 'Producto uno', productoCodigo: null, rows }],
    itemCount: rows.length,
    itemsWithPhotos: rows.filter((r) => r.photos.length > 0).length,
    photoCount: rows.reduce((sum, r) => sum + r.photos.length, 0),
  };
}

describe('prepareReportImage', () => {
  it('convierte WebP a JPEG y reduce el lado mayor', async () => {
    const image = await prepareReportImage(await syntheticImage('webp', 3000, 2000));
    expect(image.data.subarray(0, 2).toString('hex')).toBe('ffd8');
    expect(image.width).toBe(REPORT_IMAGE_MAX_SIDE);
    expect(image.height).toBe(800);
  });

  it('rechaza un archivo que no es imagen', async () => {
    await expect(prepareReportImage(Buffer.from('no es una imagen'))).rejects.toThrow();
  });
});

describe('loadReportPhotos', () => {
  it('conserva el orden y marca como no disponible lo que falla', async () => {
    const good = await syntheticImage('jpeg', 40, 30);
    const photos = await loadReportPhotos([
      { id: '1', caption: 'a', read: async () => good },
      { id: '2', caption: 'b', read: async () => null },
      { id: '3', caption: 'c', read: () => Promise.reject(new Error('sin archivo')) },
      { id: '4', caption: 'd', read: async () => Buffer.from('basura') },
      { id: '5', caption: 'e', read: async () => good },
    ]);
    expect(photos.map((p) => p.caption)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(photos.map((p) => p.image !== null)).toEqual([true, false, false, false, true]);
  });
});

describe('buildExecutionReportPdf', () => {
  it('incrusta las fotografías de cada ítem', async () => {
    const pdf = await buildExecutionReportPdf(
      input([row(1, [{ image: landscape, caption: 'Foto 1' }, { image: portrait, caption: 'Foto 2' }]), row(2, [])]),
    );
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
    expect(imageCount(pdf)).toBe(2);
    expect(pageCount(pdf)).toBe(1);
  });

  it('una fila con muchas fotografías sigue en las páginas siguientes', async () => {
    const photos = Array.from({ length: 8 }, (_, i) => ({ image: landscape, caption: `Foto ${i + 1}` }));
    expect(pageCount(await buildExecutionReportPdf(input([row(1, photos)])))).toBeGreaterThanOrEqual(3);
  });

  it('admite fotografías no disponibles y un evento sin ítems', async () => {
    const pdf = await buildExecutionReportPdf(input([row(1, [{ image: null, caption: 'Foto 1' }])]));
    expect(imageCount(pdf)).toBe(0);
    const empty = await buildExecutionReportPdf({ ...input([]), groups: [], showPayments: false });
    expect(pageCount(empty)).toBe(1);
  });
});

describe('executionReportInput', () => {
  const item = {
    id: 'a',
    code: '3.1',
    eventId: 'e1',
    tdrRef: '3',
    rubro: 'Sonido',
    producto: 'Sonido',
    productoCodigo: null,
    productoDescripcion: null,
    subproducto: 'Micrófono',
    categoria: null,
    descripcion: '',
    observacion: null,
    supplierName: 'Proveedor asignado',
    dias: '1.0000',
    cant: '2.0000',
    workerName: 'Ana',
    paymentStatus: 'partial',
  };
  const view = {
    items: [item, { ...item, id: 'b', code: '3.2', subproducto: null }],
    scoped: true,
    demo: false,
    event: { id: 'e1', name: 'Quito', scheduleText: null },
  } as unknown as MatrixView;
  const project = { name: 'Proyecto', clientName: 'Cliente', processCode: null };

  it('agrupa por producto, sin proveedor ni costos, con las fotos de cada ítem', () => {
    const photos = new Map([['a', [{ image: null, caption: 'Foto 1' }]]]);
    const data = executionReportInput(view, project, { fullName: 'Ana' }, photos, { showPayments: true });
    expect(data.scopeLabel).toBe('Ítems asignados a Ana');
    expect(data.groups).toHaveLength(1);
    const [first, second] = data.groups[0]?.rows ?? [];
    expect(first).toMatchObject({ code: '3.1', title: 'Micrófono', cant: '2', responsible: 'Ana', paymentStatus: 'Anticipo' });
    expect(first).not.toHaveProperty('supplier');
    expect(first?.photos).toHaveLength(1);
    expect(second).toMatchObject({ title: 'Sonido', photos: [] });
    expect(data).toMatchObject({ itemCount: 2, itemsWithPhotos: 1, photoCount: 1 });
  });

  it('sin acceso a pagos no lleva el estado de pago', () => {
    const data = executionReportInput(view, project, { fullName: 'Ana' }, new Map(), { showPayments: false });
    expect(data.showPayments).toBe(false);
    expect(data.groups[0]?.rows[0]?.paymentStatus).toBeNull();
  });

  it('arma el pie de foto y un nombre de archivo seguro', () => {
    const caption = photoCaption({ description: 'Tarima', uploadedAt: new Date('2026-11-29T15:00:00Z'), uploadedByName: 'Ana' }, 0);
    expect(caption).toMatch(/^Foto 1 · Tarima · .+ · por Ana$/);
    expect(executionReportFilename('Graduaciones / UNEMI', 'Quito')).toBe('Informe de ejecución - Graduaciones UNEMI - Quito.pdf');
  });
});
