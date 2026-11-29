/** Valor del selector de contratante que indica «crear uno nuevo». */
export const NEW_CLIENT = '__nuevo__';

/** id del campo de archivo del TDR: el botón «Cargar TDR» del encabezado es un <label> que lo abre. */
export const TDR_INPUT_ID = 'tdr-archivo';

/** Prefijo de los campos del formulario de pago con el importe repartido a cada ítem (`reparto:<id del ítem>`). */
export const ALLOCATION_PREFIX = 'reparto:';

/** Prefijo de los campos del formulario de pago con el costo del ítem en la orden (`costo:<id del ítem>`; parte AB1). */
export const LINE_COST_PREFIX = 'costo:';

/** Aviso de la decisión R-3: a un ítem no se le paga más que su costo; primero se sube el costo. */
export const RAISE_COST_FIRST = 'Primero sube su «Costo en la orden» en el registro del pago.';
