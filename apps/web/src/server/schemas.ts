/**
 * Validación de formularios en el servidor (zod). Convierte los campos de FormData en
 * datos listos para los repositorios y devuelve errores por campo en español.
 */
import { z } from 'zod';
import {
  ACTIVITY_STATUSES,
  CHECK_RESULTS,
  CONTRACT_STATUSES,
  MOUNT_STATUSES,
  OPERATIONAL_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_SUPPORTS,
  SUPPLIER_KINDS,
  USER_ROLES,
} from '@erp/db';
import { ALLOCATION_PREFIX, NEW_CLIENT, NEW_ORDER } from '@/lib/constants';
import { compareAmounts, sumAmounts } from '@/lib/money';
import { longTextOrNull, parseDecimal, parseList, textOrNull } from '@/lib/parse';

export { NEW_CLIENT };

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TAX_ID = /^[0-9A-Za-z-]{5,20}$/;

/** Campo de formulario: texto; ausente equivale a vacío (p. ej. una casilla sin marcar). */
const field = () => z.string().default('');

const optionalText = (max: number, label: string) =>
  field()
    .transform(textOrNull)
    .refine((v) => v === null || v.length <= max, `${label}: máximo ${max} caracteres.`);

const optionalLongText = (max: number, label: string) =>
  field()
    .transform(longTextOrNull)
    .refine((v) => v === null || v.length <= max, `${label}: máximo ${max} caracteres.`);

const requiredText = (max: number, label: string) =>
  field()
    .transform(textOrNull)
    .refine((v): v is string => v !== null, `${label} es obligatorio.`)
    .refine((v) => v === null || v.length <= max, `${label}: máximo ${max} caracteres.`)
    .transform((v) => v as string);

const optionalDate = (label: string) =>
  field()
    .transform(textOrNull)
    .refine((v) => v === null || (DATE.test(v) && !Number.isNaN(Date.parse(v))), `${label}: fecha no válida.`);

const version = z.coerce.number().int().min(1, 'Versión no válida.');

const uuid = (label: string) => z.string().uuid(`${label} no válido.`);

/** Fechas en orden: ambas cadenas AAAA-MM-DD se comparan lexicográficamente. */
function datesInOrder(value: { startDate: string | null; endDate: string | null }): boolean {
  return value.startDate === null || value.endDate === null || value.endDate >= value.startDate;
}
const DATES_ORDER_ERROR = { message: 'La fecha de fin no puede ser anterior a la de inicio.', path: ['endDate'] };

const clientFields = {
  clientId: z.string().min(1, 'Selecciona un contratante.'),
  newClientName: optionalText(200, 'Nombre del contratante'),
  newClientTaxId: optionalText(20, 'RUC'),
};

/** El contratante es uno existente (uuid) o uno nuevo con nombre obligatorio. */
function checkClientChoice(
  value: { clientId: string; newClientName: string | null; newClientTaxId: string | null },
  ctx: z.RefinementCtx,
): void {
  if (value.clientId === NEW_CLIENT) {
    if (value.newClientName === null) {
      ctx.addIssue({ code: 'custom', message: 'Escribe el nombre del contratante.', path: ['newClientName'] });
    }
    if (value.newClientTaxId !== null && !TAX_ID.test(value.newClientTaxId)) {
      ctx.addIssue({ code: 'custom', message: 'RUC o cédula: solo letras, dígitos o guion (5 a 20).', path: ['newClientTaxId'] });
    }
  } else if (!z.string().uuid().safeParse(value.clientId).success) {
    ctx.addIssue({ code: 'custom', message: 'Contratante no válido.', path: ['clientId'] });
  }
}

/**
 * Valor del proyecto (monto del contrato o presupuesto referencial, moneda e IVA).
 * Un solo conjunto de campos para todos los formularios que lo incluyan: alta y edición del
 * proyecto, carga del TDR y ficha. Nombres de campo: contractAmount, currency, amountIncludesVat.
 */
const projectValueFields = {
  contractAmount: field()
    .transform(parseDecimal)
    .refine((v) => v !== undefined, 'Valor: escribe un número, por ejemplo 286.400,50.')
    .refine((v) => v == null || !/\.\d{3,}$/.test(v), 'Valor: máximo dos decimales.')
    .refine((v) => v == null || v.split('.')[0]!.length <= 12, 'Valor demasiado grande.')
    .transform((v) => v ?? null),
  currency: field()
    .transform((v) => textOrNull(v)?.toUpperCase() ?? null)
    .refine((v) => v === null || /^[A-Z]{3}$/.test(v), 'Moneda: código de tres letras, por ejemplo USD.'),
  amountIncludesVat: z
    .enum(['', 'si', 'no'])
    .catch('')
    .transform((v) => (v === '' ? null : v === 'si')),
};

function amountHasCurrency(value: { contractAmount: string | null; currency: string | null }): boolean {
  return value.contractAmount === null || value.currency !== null;
}
const AMOUNT_CURRENCY_ERROR = { message: 'Indica la moneda del valor.', path: ['currency'] };

/** Formulario independiente del valor del proyecto (por ejemplo, junto a la carga del TDR). */
export const projectValueSchema = z
  .object({ ...projectValueFields, version })
  .refine(amountHasCurrency, AMOUNT_CURRENCY_ERROR);

/** Alta y edición básica de un proyecto (pestaña Proyectos). */
export const projectFormSchema = z
  .object({
    name: requiredText(200, 'El nombre del proyecto'),
    startDate: optionalDate('Fecha de inicio'),
    endDate: optionalDate('Fecha de fin'),
    venues: field().transform(parseList),
    notes: optionalLongText(2000, 'Notas'),
    ...projectValueFields,
    ...clientFields,
  })
  .superRefine(checkClientChoice)
  .refine(datesInOrder, DATES_ORDER_ERROR)
  .refine(amountHasCurrency, AMOUNT_CURRENCY_ERROR);

/** Ficha del proyecto (pestaña Requerimiento). */
export const fichaFormSchema = z
  .object({
    processCode: optionalText(120, 'Código del proceso'),
    purpose: optionalLongText(2000, 'Objeto'),
    ...projectValueFields,
    venues: field().transform(parseList),
    termText: optionalText(500, 'Plazo'),
    startDate: optionalDate('Fecha de inicio'),
    endDate: optionalDate('Fecha de fin'),
    contractAdministrator: optionalText(200, 'Administrador del contrato'),
    version,
    ...clientFields,
  })
  .superRefine(checkClientChoice)
  .refine(datesInOrder, DATES_ORDER_ERROR)
  .refine(amountHasCurrency, AMOUNT_CURRENCY_ERROR);

export const workerFormSchema = z.object({
  fullName: requiredText(200, 'El nombre completo'),
  jobTitle: optionalText(120, 'Cargo'),
  phone: optionalText(40, 'Teléfono'),
  email: optionalText(200, 'Correo').refine(
    (v) => v === null || z.string().email().safeParse(v).success,
    'Correo no válido.',
  ),
  notes: optionalLongText(2000, 'Notas'),
  active: field().transform((v) => v === 'on' || v === 'true'),
});

/** Importe opcional con dos decimales como máximo, en texto decimal exacto (o null). */
const optionalAmount = (label: string, decimals: 2 | 4 = 2) =>
  field()
    .transform(parseDecimal)
    .refine((v) => v !== undefined, `${label}: escribe un número, por ejemplo 8.400,50.`)
    .refine((v) => v == null || !new RegExp(`\\.\\d{${decimals + 1},}$`).test(v), `${label}: máximo ${decimals === 2 ? 'dos' : 'cuatro'} decimales.`)
    .refine((v) => v == null || v.split('.')[0]!.length <= 12, `${label} demasiado grande.`)
    .transform((v) => v ?? null);

/** Lista desplegable opcional de registros: vacío equivale a «ninguno». */
const optionalId = (label: string) =>
  field()
    .transform((v) => (v.trim() === '' ? null : v.trim()))
    .refine((v) => v === null || z.string().uuid().safeParse(v).success, `${label} no válido.`);

/** Alta y edición de un proveedor (pestaña Proveedores). */
export const supplierFormSchema = z.object({
  name: requiredText(200, 'El nombre del proveedor'),
  kind: z.enum(SUPPLIER_KINDS, 'Selecciona el tipo de proveedor.'),
  taxId: optionalText(20, 'RUC').refine((v) => v === null || TAX_ID.test(v), 'RUC o cédula: solo letras, dígitos o guion (5 a 20).'),
  notes: optionalLongText(2000, 'Notas'),
  active: field().transform((v) => v === 'on' || v === 'true'),
});

/**
 * Alta o edición de un usuario (Administración › Usuarios). El campo exige trabajador; el
 * proveedor exige proveedor; los demás vínculos se vacían según el rol (la base lo vuelve a
 * comprobar).
 */
export const userFormSchema = z
  .object({
    fullName: requiredText(200, 'El nombre'),
    email: optionalText(200, 'Correo')
      .refine((v) => v === null || z.string().email().safeParse(v).success, 'Correo no válido.')
      .transform((v) => (v === null ? null : v.toLowerCase())),
    role: z.enum(USER_ROLES, 'Selecciona el tipo de usuario.'),
    workerId: optionalId('Trabajador'),
    supplierId: optionalId('Proveedor'),
    active: field().transform((v) => v === 'on' || v === 'true'),
  })
  // Sin vínculo, el alta crea el trabajador o el proveedor con el mismo nombre (trigger de la
  // migración 0013); al editar, la acción exige el vínculo que el rol necesita.
  .transform((value) => ({
    ...value,
    workerId: value.role === 'supplier' ? null : value.workerId,
    supplierId: value.role === 'supplier' ? value.supplierId : null,
  }));

/** Añadir (`assigned: true`) o quitar un responsable de un ítem; un ítem admite varios. */
export const responsibleChangeSchema = z.object({
  itemId: uuid('Ítem'),
  workerId: uuid('Responsable'),
  assigned: z.boolean(),
});

/** Un campo de la planificación de un ítem; `version` vacía significa que aún no tiene plan. */
const planTarget = {
  itemId: uuid('Ítem'),
  version: field().transform((v, ctx) => {
    if (v.trim() === '') return null;
    const parsed = version.safeParse(v);
    if (!parsed.success) {
      ctx.addIssue({ code: 'custom', message: 'Versión no válida.' });
      return z.NEVER;
    }
    return parsed.data;
  }),
};
export const planChangeSchema = z.discriminatedUnion('field', [
  z.object({ ...planTarget, field: z.literal('supplierId'), value: optionalId('Proveedor') }),
  z.object({ ...planTarget, field: z.literal('plannedCost'), value: optionalAmount('Costo') }),
  // Precio unitario (PLAN.md, parte R3): hasta 4 decimales, como la columna item_plans.unit_price.
  z.object({ ...planTarget, field: z.literal('unitPrice'), value: optionalAmount('Precio unitario', 4) }),
  z.object({ ...planTarget, field: z.literal('contractStatus'), value: z.enum(CONTRACT_STATUSES, 'Estado de contrato no válido.') }),
]);

/** Estado (vacío = sin registrar) o responsable (vacío = sin responsable) de una actividad. */
export const activityChangeSchema = z.discriminatedUnion('field', [
  z.object({
    id: uuid('Actividad'),
    version,
    field: z.literal('status'),
    value: z.enum(['', ...ACTIVITY_STATUSES], 'Estado no válido.').transform((v) => (v === '' ? null : v)),
  }),
  z.object({ id: uuid('Actividad'), version, field: z.literal('workerId'), value: optionalId('Responsable') }),
]);

/** Estado de montaje de un ítem; `version` vacía significa que aún no tiene registro de ejecución. */
export const mountChangeSchema = z.object({
  itemId: planTarget.itemId,
  version: planTarget.version,
  value: z.enum(MOUNT_STATUSES, 'Estado de montaje no válido.'),
});

/** Estado operativo de un ítem; `version` vacía significa que aún no tiene registro de ejecución. */
export const operationalChangeSchema = z.object({
  itemId: planTarget.itemId,
  version: planTarget.version,
  value: z.enum(OPERATIONAL_STATUSES, 'Estado operativo no válido.'),
});

/** Responsable en bloque: los ítems de un evento del proyecto, o de uno de sus productos. */
export const bulkResponsibleSchema = z.object({
  projectId: uuid('Proyecto'),
  eventId: uuid('Evento'),
  rubro: optionalText(500, 'Producto'),
  workerId: uuid('Responsable'),
  onlyUnassigned: z.boolean(),
});

/** Responsable de una actividad en el formulario: nadie, el equipo completo o un trabajador. */
export const WHOLE_TEAM = 'equipo';

const requiredDate = (label: string) =>
  field()
    .transform(textOrNull)
    .refine((v): v is string => v !== null, `${label} es obligatoria.`)
    .refine((v) => v === null || (DATE.test(v) && !Number.isNaN(Date.parse(v))), `${label}: fecha no válida.`)
    .transform((v) => v as string);

/**
 * Alta y edición de una actividad (PLAN.md, parte O1). Un hito dura un día: su fin es su inicio.
 * `itemIds` llega como lista separada por comas (campo oculto del selector de ítems).
 */
export const activityFormSchema = z
  .object({
    projectId: uuid('Proyecto'),
    name: requiredText(200, 'El nombre'),
    eventId: optionalId('Evento'),
    startDate: requiredDate('La fecha de inicio'),
    endDate: optionalDate('Fecha de fin'),
    isMilestone: field().transform((v) => v === 'on' || v === 'true'),
    responsible: field().refine((v) => v === '' || v === WHOLE_TEAM || z.string().uuid().safeParse(v).success, 'Responsable no válido.'),
    dependsOnId: optionalId('Actividad previa'),
    notes: optionalLongText(1000, 'Notas'),
    itemIds: field()
      .transform((v) => v.split(',').map((part) => part.trim()).filter(Boolean))
      .refine((ids) => ids.every((id) => z.string().uuid().safeParse(id).success), 'Ítems no válidos.')
      .refine((ids) => ids.length <= 1000, 'Demasiados ítems.'),
  })
  .refine((v) => v.isMilestone || v.endDate !== null, { message: 'La fecha de fin es obligatoria.', path: ['endDate'] })
  .transform((v) => ({
    projectId: v.projectId,
    input: {
      name: v.name,
      eventId: v.eventId,
      startDate: v.startDate,
      endDate: v.isMilestone ? v.startDate : (v.endDate as string),
      isMilestone: v.isMilestone,
      workerId: v.responsible === '' || v.responsible === WHOLE_TEAM ? null : v.responsible,
      wholeTeam: v.responsible === WHOLE_TEAM,
      dependsOnId: v.dependsOnId,
      notes: v.notes,
      itemIds: v.itemIds,
    },
  }))
  .refine((v) => v.input.endDate >= v.input.startDate, DATES_ORDER_ERROR);

/** «AAAA-MM-DDTHH:mm» de un campo datetime-local, en hora de Guayaquil (UTC−5, sin horario de verano). */
const optionalGuayaquilDateTime = (label: string) =>
  field()
    .transform(textOrNull)
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v), `${label}: fecha no válida.`)
    .transform((v) => (v === null ? null : new Date(`${v.length === 10 ? `${v}T00:00` : v}:00-05:00`)))
    .refine((v) => v === null || !Number.isNaN(v.getTime()), `${label}: fecha no válida.`);

/** Alta y edición de un control del checklist previo (PLAN.md, parte O1). */
export const checkFormSchema = z.object({
  projectId: uuid('Proyecto'),
  description: requiredText(300, 'La descripción'),
  eventId: optionalId('Evento'),
  workerId: optionalId('Responsable'),
  dueAt: optionalGuayaquilDateTime('Fecha límite'),
});

/** Subir o bajar un control dentro de su lista. */
export const checkMoveSchema = z.object({ id: uuid('Control'), direction: z.enum(['up', 'down'], 'Dirección no válida.') });

/** Copiar los controles de un evento (vacío = los de todo el proyecto) a otro. */
export const checkCopySchema = z
  .object({ projectId: uuid('Proyecto'), fromEventId: optionalId('Evento de origen'), toEventId: optionalId('Evento de destino') })
  .refine((v) => v.fromEventId !== v.toEventId, { message: 'Elige un evento de origen distinto.', path: ['fromEventId'] });

/** Resultado de un control del checklist previo. */
export const checkChangeSchema = z.object({
  id: uuid('Control'),
  version,
  value: z.enum(CHECK_RESULTS, 'Resultado no válido.'),
});

/**
 * Alta y edición de un pago (parte AB2). La orden es una existente o una nueva (`NEW_ORDER` con
 * su código), que se crea al guardar. El monto no se escribe: es la suma de lo que se paga a
 * cada ítem. El concepto es opcional (vacío, el servidor lo arma con los ítems).
 */
export const paymentFormSchema = z
  .object({
    projectId: uuid('Proyecto'),
    orderId: z
      .string({ error: 'Selecciona la orden.' })
      .refine((v) => v === NEW_ORDER || z.string().uuid().safeParse(v).success, 'Selecciona la orden.'),
    orderCode: optionalText(40, 'El código de la orden'),
    paidOn: field()
      .transform(textOrNull)
      .refine((v): v is string => v !== null, 'La fecha es obligatoria.')
      .refine((v) => v === null || (DATE.test(v) && !Number.isNaN(Date.parse(v))), 'Fecha no válida.')
      .transform((v) => v as string),
    concept: optionalText(200, 'Concepto'),
    method: z.enum(PAYMENT_METHODS, 'Selecciona la forma de pago.'),
    support: z.enum(PAYMENT_SUPPORTS, 'Selecciona el respaldo.'),
  })
  .refine((v) => v.orderId !== NEW_ORDER || v.orderCode !== null, {
    message: 'Escribe el código de la nueva orden.',
    path: ['orderCode'],
  });

export interface PaymentAllocationsResult {
  /** Ítems con importe mayor que cero, en el orden en que llegaron. */
  allocations: { itemId: string; amount: string }[];
  /** Errores por campo (`reparto:<ítem>`). */
  fieldErrors: FieldErrors;
  /** Error del reparto en conjunto: suma mayor que el monto del pago. */
  message: string | null;
}

/**
 * Reparto de un pago entre ítems: campos `reparto:<id del ítem>` del formulario. Vacío o cero
 * significa que ese ítem no recibe nada; el reparto puede sumar menos que el monto del pago
 * (queda «sin repartir»), pero nunca más. `paymentAmount` es el monto ya validado, o null.
 */
export function parsePaymentAllocations(values: Record<string, string>, paymentAmount: string | null): PaymentAllocationsResult {
  const allocations: PaymentAllocationsResult['allocations'] = [];
  const errors: FieldErrors = {};
  const amountSchema = optionalAmount('Importe');
  for (const [key, raw] of Object.entries(values)) {
    if (!key.startsWith(ALLOCATION_PREFIX)) continue;
    const itemId = key.slice(ALLOCATION_PREFIX.length);
    if (!z.string().uuid().safeParse(itemId).success) {
      errors[key] = ['Ítem no válido.'];
      continue;
    }
    const parsed = amountSchema.safeParse(raw);
    if (!parsed.success) {
      errors[key] = [firstIssue(parsed.error)];
      continue;
    }
    if (parsed.data !== null && compareAmounts(parsed.data, '0') > 0) allocations.push({ itemId, amount: parsed.data });
  }
  const total = sumAmounts(allocations.map((allocation) => allocation.amount));
  const exceeds = Object.keys(errors).length === 0 && paymentAmount !== null && compareAmounts(total, paymentAmount) > 0;
  return {
    allocations,
    fieldErrors: errors,
    message: exceeds ? 'El reparto entre los ítems suma más que el monto del pago. Baja algún importe o sube el monto.' : null,
  };
}

/** Primer mensaje de error de un resultado fallido de zod, para ediciones de un solo campo. */
// Etapa D: matriz editable -------------------------------------------------------------

/** Número decimal opcional ≥ 0, con un máximo de decimales y de dígitos enteros (cant. y días). */
const optionalQuantity = (label: string, decimals: number, integerDigits: number) =>
  field()
    .transform(parseDecimal)
    .refine((v) => v !== undefined, `${label}: escribe un número (por ejemplo 2 o 1,5) o déjalo vacío si no se conoce.`)
    .refine((v) => v == null || (v.split('.')[1] ?? '').length <= decimals, `${label}: máximo ${decimals} decimales.`)
    .refine((v) => v == null || v.split('.')[0]!.length <= integerDigits, `${label} demasiado grande.`)
    .transform((v) => v ?? null);

/** Campos de una fila de la matriz con sus reglas (las mismas de la base). */
export const matrixItemFields = {
  rubro: requiredText(200, 'El rubro'),
  producto: requiredText(300, 'El producto'),
  subproducto: optionalText(200, 'Subproducto'),
  descripcion: field()
    .transform((v) => longTextOrNull(v) ?? '')
    .refine((v) => v.length <= 4000, 'Descripción: máximo 4000 caracteres.'),
  cant: optionalQuantity('Cantidad', 4, 10),
  unidad: optionalText(60, 'Unidad'),
  dias: optionalQuantity('Días', 2, 6),
  observacion: optionalLongText(4000, 'Observación'),
};

const matrixItemTarget = { itemId: uuid('Ítem'), version };

/** Cambio de un campo de una fila del borrador (se guarda al salir del campo). */
export const matrixItemChangeSchema = z.discriminatedUnion('field', [
  z.object({ ...matrixItemTarget, field: z.literal('rubro'), value: matrixItemFields.rubro }),
  z.object({ ...matrixItemTarget, field: z.literal('producto'), value: matrixItemFields.producto }),
  z.object({ ...matrixItemTarget, field: z.literal('subproducto'), value: matrixItemFields.subproducto }),
  z.object({ ...matrixItemTarget, field: z.literal('descripcion'), value: matrixItemFields.descripcion }),
  z.object({ ...matrixItemTarget, field: z.literal('cant'), value: matrixItemFields.cant }),
  z.object({ ...matrixItemTarget, field: z.literal('unidad'), value: matrixItemFields.unidad }),
  z.object({ ...matrixItemTarget, field: z.literal('dias'), value: matrixItemFields.dias }),
  z.object({ ...matrixItemTarget, field: z.literal('observacion'), value: matrixItemFields.observacion }),
]);

/** Alta de una fila manual: rubro y producto obligatorios; el resto se completa en la tabla. */
export const matrixItemFormSchema = z.object({
  extractionId: uuid('Matriz'),
  rubro: matrixItemFields.rubro,
  producto: matrixItemFields.producto,
  descripcion: matrixItemFields.descripcion,
});

export const matrixItemMoveSchema = z.object({
  ...matrixItemTarget,
  direction: z.enum(['up', 'down'], 'Dirección no válida.'),
});

export const matrixItemTargetSchema = z.object(matrixItemTarget);

export const matrixConfirmSchema = z.object({ extractionId: uuid('Matriz'), version });

/** Campos de la ficha propuesta que se pueden aplicar al proyecto (D-6). */
export const FICHA_FIELDS = [
  'codigo_proceso',
  'objeto',
  'monto',
  'sedes',
  'fecha_inicio',
  'fecha_fin',
  'plazo',
  'administrador_contrato',
] as const;
export type FichaField = (typeof FICHA_FIELDS)[number];

/**
 * Aplicar la ficha propuesta: qué campos (o todos) y, si se elige, el contratante (uno
 * existente o `nuevo`, creado con el nombre y RUC propuestos). Los valores se leen del JSON
 * guardado en el servidor, nunca del navegador.
 */
export const fichaApplySchema = z.object({
  projectId: uuid('Proyecto'),
  version,
  extractionId: uuid('Propuesta'),
  fields: z.array(z.enum(FICHA_FIELDS, 'Campo de la ficha no válido.')).max(FICHA_FIELDS.length),
  client: z.union([z.literal(''), z.literal('nuevo'), uuid('Contratante')]),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? 'Dato no válido.';
}

export const idSchema = (label: string) => uuid(label);
export const versionSchema = version;

export type FieldErrors = Record<string, string[] | undefined>;

/** Errores por campo a partir de un resultado fallido de zod. */
export function fieldErrors(error: z.ZodError): FieldErrors {
  return z.flattenError(error).fieldErrors as FieldErrors;
}
