/**
 * PDF de la matriz de entregables de un evento (PLAN.md, parte R): las mismas columnas que la
 * tabla de Requerimiento (Ítem, Subproducto / requerimiento, Proveedor, Días, Cant., P. unit,
 * Subtotal y Responsable), agrupadas por producto. Recibe solo las filas que el usuario puede
 * ver: el alcance se aplica antes, en el servidor (`loadMatrixView`).
 *
 * Fuentes estándar del PDF (Helvetica, WinAnsi): admiten tildes, ñ, «», — y ×.
 */
import PDFDocument from 'pdfkit';

export interface MatrixPdfRow {
  code: string;
  title: string;
  categoria: string | null;
  descripcion: string | null;
  observacion: string | null;
  supplier: string | null;
  dias: string;
  cant: string;
  unitPrice: string;
  subtotal: string;
  responsible: string | null;
}

export interface MatrixPdfGroup {
  tdrRef: string | null;
  producto: string;
  productoCodigo: string | null;
  rows: MatrixPdfRow[];
}

export interface MatrixPdfInput {
  projectName: string;
  clientName: string;
  processCode: string | null;
  eventName: string | null;
  eventSchedule: string | null;
  /** «Todos los ítems» o «Ítems asignados a …». */
  scopeLabel: string;
  generatedAt: string;
  generatedBy: string;
  demo: boolean;
  showCosts: boolean;
  groups: MatrixPdfGroup[];
  itemCount: number;
  /** Subtotal de las filas incluidas, ya formateado; null si no se muestran costos. */
  totalSubtotal: string | null;
}

const PAGE = { width: 841.89, height: 595.28 };
const MARGIN = 30;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const FOOTER_HEIGHT = 22;
const BOTTOM = PAGE.height - MARGIN - FOOTER_HEIGHT;
const PAD = 4;
/** Separación extra entre Subtotal (alineado a la derecha) y Responsable. */
const RESPONSIBLE_INDENT = 8;

const COLOR = { ink: '#0F1A2A', ink2: '#3A4A60', mut: '#6B7A90', line: '#E4E9F0', bg: '#F5F7FA', nav: '#0E1D33', warn: '#9A6400' };

type ColumnKey = 'code' | 'title' | 'supplier' | 'dias' | 'cant' | 'unitPrice' | 'subtotal' | 'responsible';
interface Column {
  key: ColumnKey;
  label: string;
  width: number;
  num?: boolean;
}

function columns(showCosts: boolean): Column[] {
  const fixed: Column[] = [
    { key: 'code', label: 'Ítem', width: 40 },
    { key: 'title', label: 'Subproducto / requerimiento', width: 0 },
    { key: 'supplier', label: 'Proveedor', width: 105 },
    { key: 'dias', label: 'Días', width: 36, num: true },
    { key: 'cant', label: 'Cant.', width: 42, num: true },
    ...(showCosts
      ? ([
          { key: 'unitPrice', label: 'P. unit', width: 66, num: true },
          { key: 'subtotal', label: 'Subtotal', width: 72, num: true },
        ] satisfies Column[])
      : []),
    { key: 'responsible', label: 'Responsable', width: 125 },
  ];
  const used = fixed.reduce((sum, column) => sum + column.width, 0);
  return fixed.map((column) => (column.key === 'title' ? { ...column, width: CONTENT_WIDTH - used } : column));
}

export function buildMatrixPdf(input: MatrixPdfInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: {
      Title: `Matriz de entregables · ${input.projectName}${input.eventName ? ` · ${input.eventName}` : ''}`,
      Author: 'CAVE ERP',
      Subject: input.scopeLabel,
    },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const cols = columns(input.showCosts);
  const titleWidth = (cols.find((column) => column.key === 'title')?.width ?? 200) - PAD * 2;
  let y = MARGIN;

  const text = (value: string, x: number, top: number, width: number, options: PDFKit.Mixins.TextOptions = {}) =>
    doc.text(value, x, top, { width, lineBreak: true, ...options });

  function drawTableHeader() {
    const height = 18;
    doc.rect(MARGIN, y, CONTENT_WIDTH, height).fill(COLOR.nav);
    let x = MARGIN;
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#FFFFFF');
    for (const column of cols) {
      const indent = column.key === 'responsible' ? RESPONSIBLE_INDENT : 0;
      text(column.label.toUpperCase(), x + PAD + indent, y + 6, column.width - PAD * 2 - indent, {
        align: column.num ? 'right' : 'left',
        characterSpacing: 0.4,
        lineBreak: false,
      });
      x += column.width;
    }
    y += height;
  }

  function drawPageHeader(first: boolean) {
    y = MARGIN;
    doc.font('Helvetica-Bold').fontSize(first ? 13 : 9).fillColor(COLOR.ink);
    text(`MATRIZ DE ENTREGABLES${input.eventName ? ` · ${input.eventName.toUpperCase()}` : ''}`, MARGIN, y, CONTENT_WIDTH, {
      characterSpacing: 0.6,
    });
    y = doc.y + 2;
    doc.font('Helvetica').fontSize(first ? 8.5 : 7.5).fillColor(COLOR.ink2);
    const project = [input.projectName, input.clientName, input.processCode].filter(Boolean).join(' · ');
    text(project, MARGIN, y, CONTENT_WIDTH);
    y = doc.y + 1;
    if (first) {
      doc.fillColor(COLOR.mut);
      const details = [input.eventSchedule, input.scopeLabel].filter(Boolean).join(' · ');
      text(details, MARGIN, y, CONTENT_WIDTH);
      y = doc.y + 1;
      if (input.demo) {
        doc.font('Helvetica-Bold').fillColor(COLOR.warn);
        text('Datos de demostración (ilustrativos): no provienen de un TDR real.', MARGIN, y, CONTENT_WIDTH);
        y = doc.y + 1;
      }
    }
    y += 6;
    drawTableHeader();
  }

  function newPage() {
    doc.addPage();
    drawPageHeader(false);
  }

  /** Celda de subproducto: nombre, categoría, descripción y observaciones, como en pantalla. */
  function titleParts(row: MatrixPdfRow): { value: string; font: string; size: number; color: string; gap: number }[] {
    return [
      { value: row.title, font: 'Helvetica-Bold', size: 8, color: COLOR.ink, gap: 0 },
      ...(row.categoria ? [{ value: row.categoria, font: 'Helvetica', size: 6.5, color: COLOR.mut, gap: 1 }] : []),
      ...(row.descripcion ? [{ value: row.descripcion, font: 'Helvetica', size: 7, color: COLOR.ink2, gap: 2 }] : []),
      ...(row.observacion ? [{ value: row.observacion, font: 'Helvetica', size: 6.5, color: COLOR.mut, gap: 2 }] : []),
    ];
  }

  function cellValue(row: MatrixPdfRow, key: ColumnKey): string {
    switch (key) {
      case 'code':
        return row.code;
      case 'supplier':
        return row.supplier ?? '—';
      case 'responsible':
        return row.responsible ?? 'Sin responsable';
      case 'title':
        return row.title;
      default:
        return row[key];
    }
  }

  function rowHeight(row: MatrixPdfRow): number {
    let height = 0;
    for (const part of titleParts(row)) {
      doc.font(part.font).fontSize(part.size);
      height += part.gap + doc.heightOfString(part.value, { width: titleWidth });
    }
    doc.font('Helvetica').fontSize(7.5);
    for (const column of cols) {
      if (column.key === 'title') continue;
      const indent = column.key === 'responsible' ? RESPONSIBLE_INDENT : 0;
      height = Math.max(height, doc.heightOfString(cellValue(row, column.key), { width: column.width - PAD * 2 - indent }));
    }
    return height + PAD * 2;
  }

  function drawRow(row: MatrixPdfRow) {
    const height = rowHeight(row);
    // Una fila más alta que una página entera se dibuja igual en una página nueva (se recorta).
    if (y + height > BOTTOM && y > MARGIN + 60) newPage();
    let x = MARGIN;
    for (const column of cols) {
      const width = column.width - PAD * 2;
      if (column.key === 'title') {
        let top = y + PAD;
        for (const part of titleParts(row)) {
          doc.font(part.font).fontSize(part.size).fillColor(part.color);
          top += part.gap;
          text(part.value, x + PAD, top, width);
          top = doc.y;
        }
      } else {
        const bold = column.key === 'code';
        const missing = (column.key === 'responsible' && !row.responsible) || (column.key === 'supplier' && !row.supplier);
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(7.5)
          .fillColor(missing ? COLOR.mut : COLOR.ink);
        const indent = column.key === 'responsible' ? RESPONSIBLE_INDENT : 0;
        text(cellValue(row, column.key), x + PAD + indent, y + PAD, width - indent, { align: column.num ? 'right' : 'left' });
      }
      x += column.width;
    }
    y += height;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT_WIDTH, y).lineWidth(0.5).strokeColor(COLOR.line).stroke();
  }

  function drawGroupHeader(group: MatrixPdfGroup) {
    const label = [group.tdrRef, group.producto.toUpperCase(), group.productoCodigo].filter(Boolean).join('  ·  ');
    const count = `${group.rows.length} ${group.rows.length === 1 ? 'requerimiento' : 'requerimientos'}`;
    doc.font('Helvetica-Bold').fontSize(7.5);
    const height = doc.heightOfString(label, { width: CONTENT_WIDTH - 110 }) + PAD * 2 + 2;
    // El encabezado del producto no queda solo al pie de una página.
    const firstRow = group.rows[0];
    const next = firstRow ? rowHeight(firstRow) : 0;
    if (y + height + Math.min(next, 80) > BOTTOM) newPage();
    doc.rect(MARGIN, y, CONTENT_WIDTH, height).fill(COLOR.bg);
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLOR.ink);
    text(label, MARGIN + PAD, y + PAD + 1, CONTENT_WIDTH - 110);
    doc.font('Helvetica').fontSize(6.5).fillColor(COLOR.mut);
    text(count, MARGIN + CONTENT_WIDTH - 104, y + PAD + 1.5, 100, { align: 'right', lineBreak: false });
    y += height;
  }

  drawPageHeader(true);
  if (input.groups.length === 0) {
    doc.font('Helvetica').fontSize(9).fillColor(COLOR.mut);
    text('Sin ítems para mostrar en este evento.', MARGIN, y + 14, CONTENT_WIDTH, { align: 'center' });
    y = doc.y + 14;
  }
  for (const group of input.groups) {
    drawGroupHeader(group);
    for (const row of group.rows) drawRow(row);
  }

  // Totales.
  const summary = `${input.itemCount} ${input.itemCount === 1 ? 'ítem' : 'ítems'} · ${input.groups.length} ${input.groups.length === 1 ? 'producto' : 'productos'}`;
  if (y + 20 > BOTTOM) newPage();
  doc.rect(MARGIN, y, CONTENT_WIDTH, 18).fill(COLOR.bg);
  doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.ink2);
  text(summary, MARGIN + PAD, y + 5.5, CONTENT_WIDTH / 2, { lineBreak: false });
  if (input.totalSubtotal !== null) {
    doc.font('Helvetica-Bold').fillColor(COLOR.ink);
    text(`Subtotal ${input.totalSubtotal}`, MARGIN + CONTENT_WIDTH / 2, y + 5.5, CONTENT_WIDTH / 2 - PAD, { align: 'right', lineBreak: false });
  }

  // Pie de cada página: quién y cuándo, y número de página.
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const footerY = PAGE.height - MARGIN - 9;
    doc.font('Helvetica').fontSize(6.5).fillColor(COLOR.mut);
    // Sin margen inferior mientras se escribe el pie, para que pdfkit no añada una página.
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    text(`Generado el ${input.generatedAt} por ${input.generatedBy} · CAVE ERP`, MARGIN, footerY, CONTENT_WIDTH / 2, { lineBreak: false });
    text(`Página ${index + 1} de ${range.count}`, MARGIN + CONTENT_WIDTH / 2, footerY, CONTENT_WIDTH / 2, { align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }

  doc.end();
  return done;
}
