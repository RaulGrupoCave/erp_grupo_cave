/**
 * PDF «Informe de ejecución» de un evento (PLAN.md, parte E1): la tabla de la matriz como en
 * Requerimiento, sin Proveedor ni costos, y una columna final «Fotografías» donde las imágenes
 * de cada ítem van una debajo de otra. Recibe solo los ítems que el usuario puede ver y las
 * fotografías ya reducidas a JPEG (`report-images.ts`).
 *
 * Una fila con más fotografías de las que caben en una página sigue en la siguiente, con
 * «(continúa)» en la columna del ítem.
 */
import PDFDocument from 'pdfkit';

export interface ExecutionReportPhoto {
  /** JPEG o PNG listo para incrustar; null si el archivo no se pudo leer. */
  image: { data: Buffer; width: number; height: number } | null;
  caption: string;
}

export interface ExecutionReportRow {
  code: string;
  title: string;
  categoria: string | null;
  descripcion: string | null;
  observacion: string | null;
  dias: string;
  cant: string;
  responsible: string | null;
  /** Estado de pago de Abastecimiento («Pagado», «Anticipo»…); null si no se muestran pagos. */
  paymentStatus: string | null;
  photos: ExecutionReportPhoto[];
}

export interface ExecutionReportGroup {
  tdrRef: string | null;
  producto: string;
  productoCodigo: string | null;
  rows: ExecutionReportRow[];
}

export interface ExecutionReportInput {
  projectName: string;
  clientName: string;
  processCode: string | null;
  eventName: string | null;
  eventSchedule: string | null;
  scopeLabel: string;
  generatedAt: string;
  generatedBy: string;
  demo: boolean;
  /** Columna «Estado de pago»: solo para quien lee Abastecimiento. */
  showPayments: boolean;
  groups: ExecutionReportGroup[];
  itemCount: number;
  itemsWithPhotos: number;
  photoCount: number;
}

const PAGE = { width: 841.89, height: 595.28 };
const MARGIN = 30;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const FOOTER_HEIGHT = 22;
const BOTTOM = PAGE.height - MARGIN - FOOTER_HEIGHT;
const PAD = 4;
const RESPONSIBLE_INDENT = 8;
/** Alto máximo de una fotografía en la columna (las verticales se centran más angostas). */
const PHOTO_MAX_HEIGHT = 165;
const PHOTO_GAP = 6;
const CAPTION_SIZE = 6;
const MISSING_HEIGHT = 34;

const COLOR = { ink: '#0F1A2A', ink2: '#3A4A60', mut: '#6B7A90', line: '#E4E9F0', bg: '#F5F7FA', nav: '#0E1D33', warn: '#9A6400' };

type ColumnKey = 'code' | 'title' | 'dias' | 'cant' | 'responsible' | 'payment' | 'photos';
interface Column {
  key: ColumnKey;
  label: string;
  width: number;
  num?: boolean;
}

const PHOTOS_COLUMN_WIDTH = 230;
const PHOTO_WIDTH = PHOTOS_COLUMN_WIDTH - PAD * 2;

function columns(showPayments: boolean): Column[] {
  const fixed: Column[] = [
    { key: 'code', label: 'Ítem', width: 44 },
    { key: 'title', label: 'Subproducto / requerimiento', width: 0 },
    { key: 'dias', label: 'Días', width: 36, num: true },
    { key: 'cant', label: 'Cant.', width: 42, num: true },
    { key: 'responsible', label: 'Responsable', width: 120 },
    ...(showPayments ? ([{ key: 'payment', label: 'Estado de pago', width: 86 }] satisfies Column[]) : []),
    { key: 'photos', label: 'Fotografías', width: PHOTOS_COLUMN_WIDTH },
  ];
  const used = fixed.reduce((sum, column) => sum + column.width, 0);
  return fixed.map((column) => (column.key === 'title' ? { ...column, width: CONTENT_WIDTH - used } : column));
}

/** Colores de los estados de pago, como las etiquetas de Abastecimiento. */
const PAYMENT_COLOR: Readonly<Record<string, string>> = { Pagado: '#0E7A52', Anticipo: '#9A6400', 'Sin pagar': '#B4302A' };

export function buildExecutionReportPdf(input: ExecutionReportInput): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: MARGIN, bottom: MARGIN, left: MARGIN, right: MARGIN },
    bufferPages: true,
    info: {
      Title: `Informe de ejecución · ${input.projectName}${input.eventName ? ` · ${input.eventName}` : ''}`,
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

  const COLUMNS = columns(input.showPayments);
  const columnX = (key: ColumnKey): number => {
    let x = MARGIN;
    for (const column of COLUMNS) {
      if (column.key === key) return x;
      x += column.width;
    }
    return x;
  };
  const columnWidth = (key: ColumnKey): number => COLUMNS.find((column) => column.key === key)?.width ?? 0;
  const titleWidth = columnWidth('title') - PAD * 2;
  let y = MARGIN;
  /** Primera línea útil de la página actual, bajo el encabezado de la tabla. */
  let pageTop = MARGIN;

  const text = (value: string, x: number, top: number, width: number, options: PDFKit.Mixins.TextOptions = {}) =>
    doc.text(value, x, top, { width, lineBreak: true, ...options });

  function drawTableHeader() {
    const height = 18;
    doc.rect(MARGIN, y, CONTENT_WIDTH, height).fill(COLOR.nav);
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#FFFFFF');
    for (const column of COLUMNS) {
      const indent = column.key === 'responsible' ? RESPONSIBLE_INDENT : 0;
      text(column.label.toUpperCase(), columnX(column.key) + PAD + indent, y + 6, column.width - PAD * 2 - indent, {
        align: column.num ? 'right' : 'left',
        characterSpacing: 0.4,
        lineBreak: false,
      });
    }
    y += height;
    pageTop = y;
  }

  function drawPageHeader(first: boolean) {
    y = MARGIN;
    doc.font('Helvetica-Bold').fontSize(first ? 13 : 9).fillColor(COLOR.ink);
    text(`INFORME DE EJECUCIÓN${input.eventName ? ` · ${input.eventName.toUpperCase()}` : ''}`, MARGIN, y, CONTENT_WIDTH, {
      characterSpacing: 0.6,
    });
    y = doc.y + 2;
    doc.font('Helvetica').fontSize(first ? 8.5 : 7.5).fillColor(COLOR.ink2);
    text([input.projectName, input.clientName, input.processCode].filter(Boolean).join(' · '), MARGIN, y, CONTENT_WIDTH);
    y = doc.y + 1;
    if (first) {
      doc.fillColor(COLOR.mut);
      text([input.eventSchedule, input.scopeLabel].filter(Boolean).join(' · '), MARGIN, y, CONTENT_WIDTH);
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

  function titleParts(row: ExecutionReportRow) {
    return [
      { value: row.title, font: 'Helvetica-Bold', size: 8, color: COLOR.ink, gap: 0 },
      ...(row.categoria ? [{ value: row.categoria, font: 'Helvetica', size: 6.5, color: COLOR.mut, gap: 1 }] : []),
      ...(row.descripcion ? [{ value: row.descripcion, font: 'Helvetica', size: 7, color: COLOR.ink2, gap: 2 }] : []),
      ...(row.observacion ? [{ value: row.observacion, font: 'Helvetica', size: 6.5, color: COLOR.mut, gap: 2 }] : []),
    ];
  }

  const responsibleText = (row: ExecutionReportRow) => row.responsible ?? 'Sin responsable';

  function textHeight(row: ExecutionReportRow): number {
    let height = 0;
    for (const part of titleParts(row)) {
      doc.font(part.font).fontSize(part.size);
      height += part.gap + doc.heightOfString(part.value, { width: titleWidth });
    }
    doc.font('Helvetica').fontSize(7.5);
    height = Math.max(height, doc.heightOfString(responsibleText(row), { width: columnWidth('responsible') - PAD * 2 - RESPONSIBLE_INDENT }));
    return height + PAD * 2;
  }

  /** Tamaño en el PDF de una fotografía: todo el ancho de la columna, con alto máximo. */
  function photoBox(photo: ExecutionReportPhoto): { width: number; height: number } {
    if (!photo.image) return { width: PHOTO_WIDTH, height: MISSING_HEIGHT };
    const ratio = photo.image.height / Math.max(1, photo.image.width);
    const height = Math.min(PHOTO_MAX_HEIGHT, PHOTO_WIDTH * ratio);
    return { width: height / ratio, height };
  }

  function captionHeight(photo: ExecutionReportPhoto): number {
    doc.font('Helvetica').fontSize(CAPTION_SIZE);
    return doc.heightOfString(photo.caption, { width: PHOTO_WIDTH }) + 2;
  }

  const photoBlockHeight = (photo: ExecutionReportPhoto) => photoBox(photo).height + captionHeight(photo) + PHOTO_GAP;

  function drawPhoto(photo: ExecutionReportPhoto, top: number): number {
    const box = photoBox(photo);
    const x = columnX('photos') + PAD;
    if (photo.image) {
      doc.image(photo.image.data, x + (PHOTO_WIDTH - box.width) / 2, top, { width: box.width, height: box.height });
    } else {
      doc.rect(x, top, PHOTO_WIDTH, box.height).fill(COLOR.bg);
      doc.font('Helvetica').fontSize(7).fillColor(COLOR.mut);
      text('Fotografía no disponible', x, top + box.height / 2 - 4, PHOTO_WIDTH, { align: 'center', lineBreak: false });
    }
    doc.font('Helvetica').fontSize(CAPTION_SIZE).fillColor(COLOR.mut);
    text(photo.caption, x, top + box.height + 2, PHOTO_WIDTH);
    return box.height + captionHeight(photo) + PHOTO_GAP;
  }

  function drawTextCells(row: ExecutionReportRow) {
    let top = y + PAD;
    for (const part of titleParts(row)) {
      doc.font(part.font).fontSize(part.size).fillColor(part.color);
      top += part.gap;
      text(part.value, columnX('title') + PAD, top, titleWidth);
      top = doc.y;
    }
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLOR.ink);
    text(row.code, columnX('code') + PAD, y + PAD, columnWidth('code') - PAD * 2);
    doc.font('Helvetica').fillColor(COLOR.ink);
    text(row.dias, columnX('dias') + PAD, y + PAD, columnWidth('dias') - PAD * 2, { align: 'right' });
    text(row.cant, columnX('cant') + PAD, y + PAD, columnWidth('cant') - PAD * 2, { align: 'right' });
    doc.fillColor(row.responsible ? COLOR.ink : COLOR.mut);
    text(responsibleText(row), columnX('responsible') + PAD + RESPONSIBLE_INDENT, y + PAD, columnWidth('responsible') - PAD * 2 - RESPONSIBLE_INDENT);
    if (input.showPayments && row.paymentStatus) {
      doc.font('Helvetica-Bold').fillColor(PAYMENT_COLOR[row.paymentStatus] ?? COLOR.mut);
      text(row.paymentStatus, columnX('payment') + PAD, y + PAD, columnWidth('payment') - PAD * 2);
    }
  }

  function rowLine() {
    doc.moveTo(MARGIN, y).lineTo(MARGIN + CONTENT_WIDTH, y).lineWidth(0.5).strokeColor(COLOR.line).stroke();
  }

  function drawRow(row: ExecutionReportRow) {
    const textH = textHeight(row);
    const blocks = row.photos.map(photoBlockHeight);
    const photosH = row.photos.length === 0 ? 16 : blocks.reduce((sum, h) => sum + h, 0) + PAD * 2 - PHOTO_GAP;
    // Si la fila no cabe en lo que queda de la página, empieza en una nueva.
    if (y + Math.max(textH, photosH) > BOTTOM && y > pageTop) newPage();

    let index = 0;
    let first = true;
    for (;;) {
      // Fotografías que caben en lo que queda de esta página (al menos una).
      const available = BOTTOM - y - PAD * 2;
      let end = index;
      let used = 0;
      while (end < blocks.length && (end === index || used + (blocks[end] ?? 0) - PHOTO_GAP <= available)) {
        used += blocks[end] ?? 0;
        end += 1;
      }
      if (first) drawTextCells(row);
      else {
        doc.font('Helvetica-Bold').fontSize(7.5).fillColor(COLOR.ink);
        text(row.code, columnX('code') + PAD, y + PAD, columnWidth('code') - PAD * 2);
        doc.font('Helvetica').fontSize(7).fillColor(COLOR.mut);
        text(`${row.title} (continúa)`, columnX('title') + PAD, y + PAD, titleWidth);
      }
      let top = y + PAD;
      if (row.photos.length === 0) {
        doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.mut);
        text('Sin fotografías', columnX('photos') + PAD, top, PHOTO_WIDTH);
        top += 8;
      }
      for (let i = index; i < end; i += 1) {
        const photo = row.photos[i];
        if (photo) top += drawPhoto(photo, top);
      }
      const segment = Math.max(first ? textH : 18, top - y - (end > index ? PHOTO_GAP : 0) + PAD);
      y += segment;
      rowLine();
      index = end;
      first = false;
      if (index >= row.photos.length) break;
      newPage();
    }
  }

  function drawGroupHeader(group: ExecutionReportGroup) {
    const label = [group.tdrRef, group.producto.toUpperCase(), group.productoCodigo].filter(Boolean).join('  ·  ');
    const count = `${group.rows.length} ${group.rows.length === 1 ? 'requerimiento' : 'requerimientos'}`;
    doc.font('Helvetica-Bold').fontSize(7.5);
    const height = doc.heightOfString(label, { width: CONTENT_WIDTH - 110 }) + PAD * 2 + 2;
    // El encabezado del producto no queda solo al pie de una página.
    if (y + height + 60 > BOTTOM && y > pageTop) newPage();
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
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const summary = [
    plural(input.itemCount, 'ítem', 'ítems'),
    plural(input.groups.length, 'producto', 'productos'),
    `${input.itemsWithPhotos} con fotografía`,
  ].join(' · ');
  if (y + 20 > BOTTOM) newPage();
  doc.rect(MARGIN, y, CONTENT_WIDTH, 18).fill(COLOR.bg);
  doc.font('Helvetica').fontSize(7.5).fillColor(COLOR.ink2);
  text(summary, MARGIN + PAD, y + 5.5, CONTENT_WIDTH / 2, { lineBreak: false });
  doc.font('Helvetica-Bold').fillColor(COLOR.ink);
  text(plural(input.photoCount, 'fotografía', 'fotografías'), MARGIN + CONTENT_WIDTH / 2, y + 5.5, CONTENT_WIDTH / 2 - PAD, {
    align: 'right',
    lineBreak: false,
  });

  // Pie de cada página.
  const range = doc.bufferedPageRange();
  for (let index = 0; index < range.count; index += 1) {
    doc.switchToPage(range.start + index);
    const footerY = PAGE.height - MARGIN - 9;
    doc.font('Helvetica').fontSize(6.5).fillColor(COLOR.mut);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    text(`Generado el ${input.generatedAt} por ${input.generatedBy} · CAVE ERP`, MARGIN, footerY, CONTENT_WIDTH / 2, { lineBreak: false });
    text(`Página ${index + 1} de ${range.count}`, MARGIN + CONTENT_WIDTH / 2, footerY, CONTENT_WIDTH / 2, { align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }

  doc.end();
  return done;
}
