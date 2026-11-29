import { describe, expect, it } from 'vitest';
import type { MatrixView } from '../matrix';
import { buildMatrixPdf, type MatrixPdfInput, type MatrixPdfRow } from './matrix-pdf';
import { matrixPdfFilename, matrixPdfInput } from './matrix-pdf-data';

const pageCount = (pdf: Buffer): number => (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;

function row(index: number, extra: Partial<MatrixPdfRow> = {}): MatrixPdfRow {
  return {
    code: `1.${index}`,
    title: `Requerimiento sintético ${index} — señalética «ñandú»`,
    categoria: 'Montaje',
    descripcion: 'Descripción de prueba con tildes: área, ceremonia, iluminación. '.repeat(3),
    observacion: index % 3 === 0 ? 'Observación de prueba.\nSegunda línea.' : null,
    supplier: index % 2 === 0 ? 'Proveedor de ejemplo' : null,
    dias: '2',
    cant: '1.200',
    unitPrice: '$15,50',
    subtotal: '$18.600',
    responsible: index % 4 === 0 ? null : 'Trabajador de ejemplo',
    ...extra,
  };
}

function input(rows: number, extra: Partial<MatrixPdfInput> = {}): MatrixPdfInput {
  return {
    projectName: 'Proyecto sintético',
    clientName: 'Contratante de ejemplo',
    processCode: 'PROC-001',
    eventName: 'Sede A',
    eventSchedule: '10 y 11 de diciembre',
    scopeLabel: 'Todos los ítems',
    generatedAt: '29 nov 2026, 10:00',
    generatedBy: 'Usuario de ejemplo',
    demo: false,
    showCosts: true,
    groups: [
      { tdrRef: '1', producto: 'Producto uno', productoCodigo: 'P-1', rows: Array.from({ length: rows }, (_, i) => row(i + 1)) },
    ],
    itemCount: rows,
    totalSubtotal: '$1.000',
    ...extra,
  };
}

describe('buildMatrixPdf', () => {
  it('genera un PDF válido de una página con pocas filas', async () => {
    const pdf = await buildMatrixPdf(input(3));
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.toString('latin1').trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pageCount(pdf)).toBe(1);
  });

  it('pasa a varias páginas con muchas filas', async () => {
    expect(pageCount(await buildMatrixPdf(input(120)))).toBeGreaterThan(3);
  });

  it('admite una matriz vacía y sin costos', async () => {
    const pdf = await buildMatrixPdf(input(0, { groups: [], itemCount: 0, showCosts: false, totalSubtotal: null }));
    expect(pageCount(pdf)).toBe(1);
  });
});

describe('matrixPdfInput', () => {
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
    unitPrice: '10.00',
    plannedCost: '20.00',
    workerName: 'Ana',
  };
  const view = {
    items: [item],
    totals: { plannedCost: '20.00' },
    scoped: true,
    demo: false,
    event: { id: 'e1', name: 'Quito', scheduleText: null },
  } as unknown as MatrixView;
  const project = { name: 'Proyecto', clientName: 'Cliente', processCode: null, currency: 'USD' };

  it('rotula el alcance del empleado de campo y agrupa por producto', () => {
    const data = matrixPdfInput(view, project, { fullName: 'Ana' }, { showCosts: true });
    expect(data.scopeLabel).toBe('Ítems asignados a Ana');
    expect(data.groups).toHaveLength(1);
    expect(data.groups[0]?.rows[0]).toMatchObject({
      code: '3.1',
      title: 'Micrófono',
      supplier: 'Proveedor asignado',
      cant: '2',
      unitPrice: '$10',
      subtotal: '$20',
    });
    expect(data.totalSubtotal).toBe('$20');
  });

  it('sin permiso de costos no lleva precios ni subtotal, pero sí el proveedor', () => {
    const data = matrixPdfInput(view, project, { fullName: 'Ana' }, { showCosts: false });
    expect(data.groups[0]?.rows[0]?.unitPrice).toBe('');
    expect(data.groups[0]?.rows[0]?.supplier).toBe('Proveedor asignado');
    expect(data.totalSubtotal).toBeNull();
  });

  it('arma un nombre de archivo seguro', () => {
    expect(matrixPdfFilename('Graduaciones / UNEMI', 'Quito')).toBe('Matriz - Graduaciones UNEMI - Quito.pdf');
  });
});
