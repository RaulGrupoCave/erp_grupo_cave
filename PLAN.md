# PLAN.md — erp_v1

## Índice de tareas

| Tarea | Estado |
| --- | --- |
| Varios responsables por ítem y «todo a todos» (parte M1) | **Completado en local (2026-11-30)**; pedido directo del usuario («cambia lo que tengas que cambiar»). `0015` en `erp`, `erp_test` y Supabase, y «todo a todos» aplicado en Supabase (2026-11-30: 2370 asignaciones añadidas). **Pendiente:** publicar el código nuevo (commit y despliegue). Resultado abajo |
| Proyecto «Graduaciones UNEMI» con tres eventos | **Completado en local (2026-11-27)**; pendiente la revisión del usuario (decisiones G-1…G-8). Resultado abajo |
| Adaptador de IA (etapa C, subfase 1.3) | **Pendiente:** falta que el usuario elija proveedor y tenga clave de API |
| Etapa D (subfase 1.4): matriz editable y confirmación | **Completado (2026-11-27)**; pendiente la revisión del usuario. Resultado abajo; retirar tras la revisión |
| Catálogos en Administración y alta automática de trabajador/proveedor (parte A) | **Completado en local (2026-11-28)**; probado por el usuario; `0013` aplicada en `erp`, `erp_test` y Supabase (2026-11-28). Resultado abajo |
| Ejecución: «Generar informe» en PDF con las fotografías de cada ítem (parte E1) | **Completado en local (2026-11-29)**; aprobado con E1-D1 = sharp, E1-D2 = todos los ítems, E1-D3 = por evento, E1-D4 = quien tiene `evidence.read`, E1-D5 = sin costos. Resultado abajo |
| Abastecimiento: pagos primero, orden e ítem desde el pago, foto del comprobante y link de pago (parte AB1) | **Completado en local (2026-11-29)**; aprobado con AB-D1 = todos los ítems, de solo lectura; AB-D2 = costo escrito en el pago (anticipos); AB-D3 = foto y link por ítem. `0014` en `erp`, `erp_test` y Supabase (2026-11-29). Resultado abajo |
| Abastecimiento: registro de pago en un paso, anticipos sucesivos y comprobante con el cargador de Ejecución (parte AB2) | **Completado en local (2026-11-29)**; aprobado con las recomendaciones AB2-D1…AB2-D4 (cada anticipo es un pago aparte, con su fila). Sin migración. Resultado abajo |
| Planificación: columna Días y sin Contrato (parte P1) | **Completado en local (2026-11-29)**; aprobado. Resultado abajo |
| Requerimiento: P. unit y Subtotal editables (parte R3) | **Completado en local (2026-11-29)**; R3-D1 = se recalcula, R3-D2 = contabilidad también cambia el proveedor. Resultado abajo |
| Requerimiento: proveedor elegible por ítem (parte R2) | **Completado en local (2026-11-29)**; aprobado por el usuario. Resultado abajo |
| Requerimiento: columnas de la matriz por evento y descarga en PDF (parte R) | **Completado en local (2026-11-29)**; aprobado con pdfkit. Pendiente la revisión del usuario; siguen más cambios a la pantalla. Resultado abajo |
| Subida a Supabase y uso desde celulares (parte S) | **En progreso.** Aprobado el 2026-11-27 con las recomendaciones S-D1…S-D8 (sin cargar usuarios: los crea el usuario). Hechos S0–S6; faltan primer superusuario (usuario), publicación (S7) y respaldos (S8) |

### Camino a las primeras pruebas (orden acordado, 2026-11-27)

Cada punto necesita su propio plan y aprobación.

1. ~~Etapa D (subfase 1.4)~~ — completada el 2026-11-27. Con la matriz manual ya se pueden preparar proyectos reales sin IA.
   - **Cambio de prioridad (2026-11-27):** «Graduaciones UNEMI» debe llegar a Supabase (local primero, producción después) para que los encargados suban fotografías desde el celular. Eso adelanta la parte S y la publicación (puntos 5 y 6) respecto de la IA, que queda pendiente. Falta la aprobación del plan S y sus decisiones S-D1…S-D8.
2. **IA (siguiente):** elegir proveedor, clave en `.env`, SDK y adaptador; autorizar el envío de TDR reales.
3. **Operación mínima en proyectos reales** (decisión pendiente): hoy actividades y controles previos solo se editan, no se crean; las cotizaciones son de solo lectura.
4. **Validación (subfase 1.5):** TDR reales de distinto formato y extensión; criterios de calidad acordados con la empresa.
5. **Parte S (Supabase):** base, archivos, ingreso con correo y contraseña, RLS, respaldos y usuarios reales.
6. **Publicación (S-D8):** hosting, HTTPS, secretos y procesamiento de IA en segundo plano; revisión en celular.
7. **Datos reales y piloto.**

Las tareas completadas (usuarios y permisos, control de campo en Ejecución, reparto de pagos, demostración y fotografías, etapas A–C de Requerimiento, subfase 1.1) se retiraron de este archivo. Sus decisiones vigentes están en `AGENTS.md`, su estado en `MEMORY.md` y su detalle en el historial de Git.

---

## Resultado: varios responsables por ítem (parte M1, 2026-11-30)

**Estado:** completado en local. Pedido del usuario en etapa de pruebas: poder poner más de un responsable en cada ítem y asignar todo a todos los usuarios.

- **Datos:** migración `0015_varios_responsables.sql`: la clave primaria de `tdr_item_assignments` pasa de (ítem) a (ítem, trabajador). No cambia datos. Revertirla exige dejar antes un responsable por ítem.
- **Repositorios (`@erp/db`):** `addItemResponsible` y `removeItemResponsible` sustituyen a `setItemResponsible` (repetir un cambio no hace nada, así que no hace falta control de versión); `MatrixItem` y `DraftItem` llevan `workers` (lista) y `workerName` (nombres separados por coma) en lugar de `workerId`; `getMatrixTotals` cuenta cada ítem una vez; `assignResponsibleBulk` añade sin reemplazar.
- **Pantallas:** `ResponsibleSelect` muestra cada responsable con ✕ y una lista «+ Añadir responsable» (Requerimiento, Planificación y matriz por evento); el responsable en bloque añade. PDF y Abastecimiento muestran los nombres separados por coma. Historial: `item.assign` / `item.unassign`.
- **Permisos:** sin cambios; el empleado de campo alcanza los ítems donde su trabajador está entre los responsables.
- **Todo a todos:** `pnpm db:assign:all [--target=supabase] [--apply]` (`packages/db/scripts/assign-all.ts`), idempotente y con simulación por omisión: todos los ítems de matrices confirmadas para todos los trabajadores activos con usuario activo; deja una fila en `audit_log`. Simulación en Supabase (2026-11-30): 4 trabajadores (Daya, Diego, July, prueba 4), 593 ítems, 2370 asignaciones por añadir.
- **Pruebas:** tipos, 124 pruebas de `@erp/db` y 175 de `apps/web`, lint de `src` y comprobación en el navegador local (añadir dos responsables a un ítem y quitarlos).
- **Riesgo:** en Supabase, la migración, el código nuevo y la asignación deben ir juntos: el código anterior mostraría un ítem repetido por cada responsable y su responsable en bloque fallaría.

---

## Tarea propuesta: «Generar informe» con fotografías en Ejecución (parte E1, 2026-11-29)

**Estado:** completado en local el 2026-11-29. Aprobado por el usuario con las recomendaciones E1-D1…E1-D4 y **E1-D5 = sin P. unit ni Subtotal**.

**Resultado:** `server/pdf/execution-report.ts` (tabla Ítem, Subproducto, Días, Cant., Responsable, Fotografías; fotos apiladas a 222 pt de ancho y 165 pt de alto máximo, fila que sigue en otra página con «(continúa)»), `report-images.ts` (`sharp` 0.35.5 como dependencia directa: JPEG ≤ 1200 px, calidad 75, orientación de la cámara, sin EXIF; 4 a la vez; foto ilegible = «Fotografía no disponible»), `execution-report-data.ts`, ruta `GET /api/proyectos/[id]/informe-ejecucion?evento=` (`evidence.read` con `projectId`), `listEvidenceFilesForItems` en `@erp/db`, botón «Generar informe» en el encabezado de Ejecución y `safePdfFilename` compartido con el PDF de la matriz. Pruebas: 175 de `web` (8 nuevas: WebP→JPEG, foto que falla, PDF con imágenes, continuación, ítem sin fotos, datos sin proveedor ni costos), typecheck, lint de `src` (2 avisos previos en `inline.tsx`) y build. En `web-verificacion`: el botón descarga `application/pdf` en «PRUEBA etapa D» (sin fotos) y en «Prueba 1» (1 foto PNG, 90 KB); un PDF de muestra con fotos sintéticas se revisó visualmente. No probado: un evento real con muchas fotos (tiempo y tamaño en Netlify) ni con Supabase Storage. `listEvidenceFilesForItems` no tiene prueba propia en `@erp/db`.

**E2 (pedido del usuario, 2026-11-29): estado de pago en Ejecución.** El checklist por evento muestra «Pago · …» con el mismo estado de Abastecimiento (`ITEM_PAYMENT_STATUS`: Pendiente = sin orden, Sin pagar, Anticipo, Pagado); la tabla sin eventos ya tenía la columna. El PDF añade la columna «Estado de pago» entre Responsable y Fotografías, con los colores de las etiquetas. Como en pantalla, solo la ven quienes leen Abastecimiento (`procurement.read`: superusuario y contabilidad); el empleado de campo no la ve (AGENTS.md §2). Pruebas: 176 de `web`, typecheck, lint y build; en `web-verificacion`, Quito de Graduaciones UNEMI muestra el estado en sus 187 ítems y su informe se genera en ~1 s (sin fotos todavía).

**Objetivo:** en Operación › Ejecución, un botón «Generar informe» que descarga un PDF con cada ítem del evento elegido y las fotografías que se le subieron. Es un documento interno (adelanto parcial de la Fase 7): no se publica al cliente ni tiene revisión o aprobación.

**Contenido propuesto del PDF** (corregido por el usuario el 2026-11-29: tabla como la de Requerimiento, sin Proveedor y con las fotos en una columna final, una debajo de otra):
- A4 horizontal, mismo estilo y encabezado que el PDF de Requerimiento: «INFORME DE EJECUCIÓN · EVENTO», proyecto, contratante, código de proceso, fechas del evento, alcance («Todos los ítems» o «Ítems asignados a …») y aviso de demostración si corresponde.
- Tabla agrupada por producto con las columnas de Requerimiento **sin Proveedor**: Ítem, Subproducto / requerimiento (con descripción y observaciones), Días, Cant., P. unit y Subtotal (según E1-D5), Responsable y, al final, **Fotografías**.
- En la columna Fotografías, las imágenes del ítem van **una debajo de otra**, a todo el ancho de la columna (~200 pt), cada una con su descripción, fecha y quién la subió en letra pequeña. La fila crece hasta la última foto; si no cabe en la página, la fila sigue en la siguiente con «(continúa)». Un ítem sin fotos dice «Sin fotografías».
- Pie con el total de ítems y de fotografías, fecha, usuario y número de página.

**Pasos:**
1. `apps/web/src/server/pdf/execution-report.ts` (dibujo con pdfkit) y `execution-report-data.ts` (datos a partir de `loadMatrixView` y `listItemEvidences`).
2. Lectura de cada archivo con `fileStorage().read(...)` (local y Supabase), con límite de concurrencia; una foto ilegible o ausente se marca «Fotografía no disponible» y no detiene el informe.
3. Ruta `GET /api/proyectos/[id]/informe-ejecucion?evento=` con `authorize('evidence.read', { projectId })`, alcance del usuario (el empleado de campo solo sus ítems) y `Cache-Control: private, no-store`. Es una lectura: no va a `audit_log`.
4. Botón «Generar informe» en el encabezado de Ejecución (descarga directa, como «Descargar PDF»), visible a quien tiene `evidence.read`.
5. Pruebas: datos del informe (agrupación, alcance, ítem sin fotos, foto faltante), PDF válido con imagen JPEG/PNG/WebP, cobertura de `authorize`. Typecheck, lint de `src`, build y prueba en `web-verificacion`.

**Decisiones pendientes:**
- **E1-D1 — fotografías WebP y tamaño (recomendado: `sharp`).** pdfkit solo acepta JPEG y PNG, y la app admite WebP. Además, las fotos del celular pesan 3–6 MB: sin reducirlas, un evento con cientos de fotos da un PDF de cientos de MB. Propuesta: añadir `sharp` como dependencia directa de `apps/web` (ya está instalado como dependencia opcional de Next 16, versión 0.35.5; mantenido, sin servicios externos) para convertir a JPEG de ~1200 px de lado y calidad 75 (~150–250 KB por foto) y respetar la orientación de la cámara. Alternativa sin dependencia: incrustar solo JPEG/PNG tal cual y marcar las WebP como «formato no incluido» (PDF muy pesado).
- **E1-D2 — ítems sin fotografía (recomendado: incluirlos).** Incluir todos los ítems del evento, con «Sin fotografías» cuando falten, para ver lo pendiente. Alternativa: solo los ítems con fotos.
- **E1-D3 — alcance (recomendado: un evento).** El informe es del evento elegido en las pestañas, igual que «Descargar PDF». Un informe de todo el proyecto (593 ítems) se deja para después.
- **E1-D4 — quién lo genera (recomendado: todos los que ven Ejecución con `evidence.read`).** Superusuario y contabilidad: todos los ítems; empleado de campo: los suyos.
- **E1-D5 — P. unit y Subtotal.** Mostrarlos como en Requerimiento (solo a quien puede ver costos, `canSeeItemCosts`) o quitarlos porque es un informe de cumplimiento.

**Riesgos:** tiempo y memoria al generar con muchas fotos (se lee y reduce una a una, con concurrencia acotada); en Netlify las funciones tienen límites de duración y de tamaño de respuesta (unos 6 MB sin streaming), así que un evento con muchas fotos podría no descargarse una vez publicado: se mide en local y, si hace falta, se propone después generar el PDF en segundo plano y guardarlo en el almacenamiento privado. Las fotos conservan su contenido; al reducirlas con `sharp` se descartan los metadatos EXIF (incluida la ubicación), lo que conviene para un documento que se comparte.

## Tarea propuesta: registro de pago en un paso (parte AB2, 2026-11-29)

**Estado:** completado en local el 2026-11-29. Aprobado por el usuario con las cuatro recomendaciones; sobre AB2-D1 precisó que lo importante es registrar dos o más anticipos sin modificar el anterior y que cada pago tenga su propia línea en «Pagos registrados». Sustituye AB-D2 de la parte AB1 (el costo deja de escribirse en el pago).

**Resultado:**

- Formulario de pago (`payment-form.tsx`): orden existente o «＋ Nueva orden…» (se crea en la transacción del pago), fecha, forma, respaldo y concepto opcional; «Ítems de este pago» con Costo (solo lectura), A pagar, Ya pagado y Saldo (lo que queda tras este pago); «Productos por pagar» siempre visible, con buscador, filtro por evento, «+ Agregar» en la primera columna y un máximo de 100 filas dibujadas. Un ítem con anticipo sigue en la lista hasta quedar pagado; al agregarlo, el pago toma su orden. Sin campo «Monto» ni botones de reparto.
- Servidor: `savePayment` calcula el monto (suma de «A pagar»), toma el costo con `plannedLineCosts` (subtotal de Requerimiento o, sin él, el costo que ya tiene en la orden; regla nueva `item_without_cost`), crea la orden si es nueva y arma el concepto «Pago de 1.1…» si llega vacío. Se quitaron la acción `createOrder`, `NewOrderForm`, `parseLineCosts`, `orderFormSchema` y `paymentCandidates` (ahora `payableItems`).
- Comprobante: `EvidenceUploader` recibe `kind` (`evidence` | `receipt`); página `abastecimiento/comprobantes/[itemId]` (`procurement.read`; sube y elimina quien tiene `procurement.write`), igual a la de fotografías de Ejecución; la celda «Comprobante» enlaza a ella con el número de fotos. `listItemPaymentReceipts` en `@erp/db`. Rutas y permisos de comprobantes sin cambios.
- Pruebas: `db` 124 (2 nuevas: costo desde el subtotal y dos anticipos + saldo como tres pagos sin tocar los anteriores), `web` 174, typecheck, lint de `src` (2 avisos previos en `inline.tsx`) y build. En `web-verificacion` («PRUEBA etapa D», costo de prueba 1.000 en el ítem 1.1): pago 1 con orden nueva y anticipo de 300; pago 2 de 300 (la orden se fija sola); pago 3 con el saldo propuesto de 400 → tres filas en «Pagos registrados», ítem «Pagado» y fuera de la lista; edición de un pago abre con su orden fija; comprobante subido y eliminado con el cargador a 375 px (sin desbordar el ancho). Se deshicieron los datos de prueba (pagos, comprobante, costos y la orden vacía; quedan sus entradas en `audit_log`). En Graduaciones UNEMI solo se abrió el formulario y se probó el buscador, sin guardar.
- No probado: «Tomar foto» con la cámara de un teléfono real, la subida de comprobantes contra Supabase Storage, ni la edición de un pago antiguo con parte «sin repartir» (solo existe en la demostración).

**Pedido del usuario:** (1) tras un pago parcial, el ítem debe poder elegirse de nuevo para el siguiente anticipo y solo desaparecer cuando esté pagado por completo; (2) el comprobante usa el mismo componente de fotografías de Ejecución (subir o tomar foto con el teléfono); (3) registrar un pago tiene demasiados pasos: en el mismo formulario se crea o elige la orden, la fecha, la forma de pago y el respaldo; la lista de productos está siempre a la vista y de ella se agrega lo que se paga, sin escribir antes un monto; columnas de los ítems, en este orden: **Costo** (no editable), **A pagar**, **Ya pagado**, **Saldo**.

**Hoy:** el selector «Producto que se paga» solo lista ítems sin orden (`paymentCandidates`), así que un ítem con anticipo desaparece de él; hay que escribir primero el monto del pago y el costo de cada ítem; la orden se crea en otra tarjeta; el comprobante es un botón «+ Foto» sin vista previa ni «Tomar foto».

**Pasos:**

1. **Formulario de pago** (`payment-form.tsx`, páginas `pagos/nuevo` y `pagos/[id]/editar`):
   - Cabecera: Orden (lista con las existentes y «＋ Nueva orden…», que abre el campo del código; se crea al guardar, en la misma transacción), Fecha, Forma de pago, Respaldo y Concepto (AB2-D3).
   - «Productos por pagar», siempre visible: todos los ítems con saldo (sin orden, o con anticipo), con buscador y filtro por evento, y un botón «Agregar» por fila. Un ítem pagado por completo no aparece.
   - «Ítems de este pago»: Ítem, Producto, Costo (solo lectura), A pagar (campo), Ya pagado, Saldo, y «Quitar». «A pagar» se propone con el saldo y se puede bajar (anticipo). Se quitan el campo «Monto» y los botones de reparto: el **monto del pago es la suma de «A pagar»**, calculada también en el servidor.
2. **Servidor** (`savePayment`, `schemas.ts`, `procurement-edits.ts`): sin `amount` ni `costo:<ítem>` en el formulario; el costo del ítem en la orden lo lee el servidor (AB2-D2); alta opcional de la orden dentro de la transacción del pago; siguen las reglas vigentes (no pagar más que el costo, control de versión, `authorize('procurement.write')` y `audit` en la misma transacción).
3. **Abastecimiento** (`page.tsx`): la tarjeta «Pagos registrados» pierde el formulario «Nueva orden» y «Registrar pago» se muestra aunque no haya órdenes.
4. **Comprobante** (AB2-D4): `EvidenceUploader` acepta el destino de la subida (evidencias o comprobantes) y se usa en una página por ítem, `abastecimiento/comprobantes/[itemId]`, igual a la de fotografías de Ejecución (elegir varias, «Tomar foto», vista previa, «Guardar», galería con eliminar). La celda «Comprobante» de la matriz enlaza a esa página con el número de fotos. Rutas y permisos de comprobantes no cambian.
5. Pruebas: repositorio (segundo anticipo del mismo ítem, pago que crea la orden, monto = suma, ítem sin costo rechazado), esquemas, cobertura de `authorize`; typecheck, lint de `src`, build; en `web-verificacion`: anticipo → segundo anticipo → pagado (sale de la lista), orden nueva desde el pago, comprobante con el cargador a 375 px; deshacer los datos de prueba. Actualizar AGENTS.md §2 y `MEMORY.md`.

**Datos e infraestructura:** sin dependencias nuevas. Sin migración, salvo que se elija la alternativa de AB2-D1.

**Decisiones:**

- **AB2-D1 — ítem con anticipo en otra orden.** Hoy un ítem pertenece a una sola orden (restricción de la base). Recomendado: mantenerlo; al agregar un ítem que ya tiene anticipo, el pago **toma la orden de ese ítem** (se indica en pantalla) y la lista deja de ofrecer ítems de otras órdenes. Alternativa: permitir que cada anticipo vaya en una orden distinta (migración `0015` y cambio del modelo de órdenes, que de todos modos se rediseña en la Fase 6).
- **AB2-D2 — qué es «Costo».** Recomendado: el **Subtotal del ítem en Requerimiento** (`planned_cost`); al guardar, el costo en la orden se iguala a ese subtotal. Un ítem sin subtotal no se puede pagar hasta ponérselo en Requerimiento, y si el subtotal baja por debajo de lo ya pagado el pago se rechaza con aviso.
- **AB2-D3 — Concepto.** El pedido no lo menciona y la base lo exige. Recomendado: campo opcional; vacío se guarda «Pago de 1.1, 1.2…» con los ítems. Alternativa: quitarlo de la pantalla.
- **AB2-D4 — dónde se sube el comprobante.** Recomendado: página por ítem desde la celda «Comprobante» (el comprobante sigue siendo por ítem, AB-D3). Alternativa: además, el cargador dentro del formulario de pago, que guarda la foto en cada ítem pagado.

**Riesgos:** un pago existente con parte «sin repartir» perderá esa parte al editarlo (su monto pasa a ser la suma de sus ítems); se avisa en el formulario. Con 593 ítems, la lista necesita buscador y filtro por evento para ser usable en el celular. Si el subtotal de Requerimiento cambia después de un pago, el costo en la orden se actualiza en el siguiente pago, no antes.

## Tarea propuesta: Abastecimiento con los pagos primero (parte AB1, 2026-11-29)

**Estado:** completado en local el 2026-11-29. Decisiones del usuario: **AB-D1** la matriz muestra todos los ítems, de solo lectura; **AB-D2** el costo del ítem en la orden lo escribe a mano quien registra el pago (los pagos pueden ser anticipos); **AB-D3** foto del comprobante y link de pago **por ítem**, en la matriz; **AB-D4** link de pago vacío, sin guardar nada.

**Resultado:**

- Pantalla: indicadores → «Pagos registrados» (botón «Registrar pago», «Crear orden» y órdenes sin ítems al pie) → «Órdenes por entregable» de solo lectura con columnas «Comprobante» (`PaymentReceiptCell`: ver, «+ Foto», ✕) y «Link de pago» («—»). Se quitaron la edición en línea de `OrderCells`, las acciones `changeItemOrder`/`updateOrderLineField` y sus esquemas.
- Pago: el formulario lista los ítems de la orden y un selector «Producto que se paga» con los ítems sin orden (agrupados por evento); cada fila tiene «Costo en la orden» (`costo:<ítem>`, obligatorio si recibe parte del pago). En la misma transacción, `applyLineCosts` crea la línea o cambia su costo (rechaza otra orden o un costo menor que lo pagado por otros pagos) y, al editar o eliminar un pago, `releaseUnpaidLines` saca de la orden los ítems que quedan sin pagos (la matriz solo refleja los pagos).
- Comprobantes: migración `0014` (`item_payment_receipts`, con RLS y `erp_app_all` si existe el rol), repositorio `payment-receipts.ts`, rutas `/api/items/[id]/comprobantes` (`procurement.write`) y `/api/comprobantes/[id]` (`procurement.read`), acciones `payment-receipts.ts`; reutilizan la validación y la subida firmada de las evidencias, en `evidencias/comprobantes/…` (mismo bucket privado).
- Pruebas: `db` 122 (pago que agrega ítems y anticipos, rechazos, liberación de ítems, comprobantes), `web` 167, typecheck, lint de `src` (sin errores; 2 advertencias previas en `inline.tsx`) y build. En `web-verificacion` (proyecto «PRUEBA etapa D»): orden de prueba, anticipo de $300 a un ítem con costo $1.000 → matriz con «Anticipo», subida y vista del comprobante; contabilidad lo ve sin botones y el servidor le responde 403 al subir. Se eliminaron comprobante, pago, línea y orden de prueba (quedan sus entradas en `audit_log`).
- **Supabase (aprobado por el usuario, 2026-11-29):** `0014` aplicada con `db:migrate:supabase` y `db:supabase:setup --grants`; comprobado RLS activo, política `erp_app_all` y permisos de `erp_app` en `item_payment_receipts` (0 filas). Sin cambios de buckets: los comprobantes van al bucket privado `evidencias`. No se probó una subida en `web-supabase`. «R. de pago» se muestra pero ya no se edita en pantalla.

**Objetivo (pedido del usuario):** en Operación › Abastecimiento, (1) la tarjeta «Pagos registrados» con «Registrar pago» va primero y «Crear orden» pasa a esa tarjeta; (2) en el registro del pago se elige la orden y el producto (ítem) que se paga, y la tabla «Órdenes por entregable» solo refleja lo registrado en los pagos; (3) dos columnas nuevas: foto del comprobante del pago y link de pago (vacío por ahora).

**Hoy:** el ítem se agrega a una orden desde la matriz (`OrderCells`: orden, responsable de pago y costo en la orden editables) y el formulario de pago solo reparte entre los ítems que ya están en la orden.

**Pasos:**

1. **Orden en pantalla** (`abastecimiento/page.tsx`): KPIs → «Pagos registrados» (con «Registrar pago» y el formulario «Crear orden» al pie) → «Órdenes por entregable». La lista de órdenes sin ítems pasa a la tarjeta de pagos.
2. **Orden e ítem desde el pago** (`payment-form.tsx`, `savePayment`, repositorio de pagos): al elegir la orden, el formulario lista **todos** los ítems del evento (no solo los de la orden) para elegir a cuál(es) se paga. Al guardar, en la misma transacción, el servidor agrega a la orden los ítems elegidos que aún no están (línea con costo = subtotal del ítem, AB-D2) y guarda el reparto. Siguen las reglas: no pagar más que el costo, un ítem en otra orden no se mueve, control de versión y `audit_log`.
3. **Matriz de solo lectura** (AB-D1): «Órdenes por entregable» deja de editar orden, costo y responsable de pago; muestra lo que resulta de los pagos.
4. **Foto del comprobante** (AB-D3): migración `0014` con `payment_receipts` (una foto por pago: referencia de almacenamiento, nombre, tipo, tamaño, sha256, quién y cuándo; sin binarios en la base), ruta de API para subir/ver/eliminar con `authorize('procurement.write' | 'procurement.read', { projectId })` y `audit`, mismo adaptador de almacenamiento y validación de imágenes que las fotografías de Ejecución (incluido «Tomar foto» en celular). Columna «Comprobante» en «Pagos registrados»: subir, ver, reemplazar o quitar (superusuario); contabilidad solo ver.
5. **Link de pago** (AB-D4): columna «Link de pago» en «Pagos registrados», vacía («—»), sin columna en la base hasta que exista el link.
6. Actualizar AGENTS.md §2 (vista previa: comprobante de pago) y §7 (`0014`), `MEMORY.md`.

**Datos e infraestructura:** migración nueva `0014` en `erp` y `erp_test` (no destructiva). En Supabase solo con aprobación aparte (migración, política `erp_app_all`, carpeta de archivos en el bucket privado). Sin dependencias nuevas.

**Decisiones:**

- **AB-D1** ¿La tabla «Órdenes por entregable» muestra todos los ítems del evento (los no pagados como «Sin orden»), o solo los ítems que aparecen en algún pago? Recomendado: todos, de solo lectura.
- **AB-D2** Costo del ítem en la orden: recomendado tomar el subtotal de Requerimiento (sin costo no se le puede pagar); el «responsable de pago» por ítem sale de la pantalla (el dato queda en la base).
- **AB-D3** Las dos columnas van en «Pagos registrados» (una foto por pago). Alternativa: por ítem en la matriz.
- **AB-D4** Link de pago: solo la columna vacía, sin guardar nada todavía.

**Pruebas:** repositorio (pago que agrega ítems a la orden, rechazo de ítem de otra orden o sin costo, comprobante), cobertura de `authorize`, typecheck, lint de `src`, tests `web` y `db`, build; en `web-verificacion`: registrar un pago eligiendo orden e ítem, ver el reflejo en la matriz, subir y ver un comprobante con superusuario y verlo con contabilidad; deshacer los datos de prueba.

**Riesgos:** el pago y el alta de la línea van juntos (si falla uno, no queda ninguno); un archivo subido cuyo registro falle se borra (compensación). Pagos existentes de la demostración no cambian.

---

## Tarea propuesta: Planificación con Días y sin Contrato (parte P1, 2026-11-29)

**Estado:** completado en local el 2026-11-29 (aprobado). Tests de `web` (168), typecheck, lint de `src` y build; en `web-verificacion`, la matriz de Cuenca de un empleado de campo muestra Ítem, Producto, Días, Cant., Responsable, Proveedor, Costo y Actividades, sin Contrato, y el total bajo Costo. No se volvió a probar el guardado (su código no cambió). `items.plan_contract`, la acción y `contract_status` siguen sin pantalla.

**Objetivo:** en Operación › Planificación (vista «Matriz»), mostrar la columna **Días** (solo lectura, como en Requerimiento, junto a Cant.) y quitar la columna **Contrato**.

**Cómo:**

- `planificacion/page.tsx`: encabezado «Días» antes de «Cant.» (mismo orden que Requerimiento), celda `formatQuantity(item.dias)`; quitar «Contrato»; ajustar el pie (`colSpan`) y la nota de abajo («Responsable, proveedor y costo se guardan al cambiarlos…»).
- `components/operacion/inline.tsx` (`PlanCells`): quitar la celda y el guardado del estado del contrato y su prop `contractStatus` (solo se usa aquí).
- **Se conserva** el dato: `item_plans.contract_status` sigue en la base, igual que la acción, el esquema y el permiso `items.plan_contract` (sin pantalla por ahora). Sin migración ni dependencias.

**Pruebas:** typecheck, lint de `src`, tests y build; en `web-verificacion`, ver la matriz de Planificación de Graduaciones UNEMI con superusuario y con un empleado de campo (Días visible, sin Contrato, el costo y el proveedor se siguen guardando).

---

## Tarea propuesta: P. unit y Subtotal editables en Requerimiento (parte R3, 2026-11-29)

**Estado:** completado en local el 2026-11-29. Decisiones del usuario: **R3-D1** el Subtotal se recalcula al cambiar el P. unit (y se puede escribir a mano); **R3-D2** contabilidad recibe `items.plan_cost` (precio, subtotal y también proveedor, en Requerimiento y Planificación) en vez de un permiso nuevo. AGENTS.md §2 actualizado.

**Resultado:** `saveItemPlan` guarda `unitPrice` y recalcula `planned_cost = round(P. unit × cant × días, 2)` en la misma sentencia (sin recalcular si falta cant. o días, si se envía el subtotal o si se quita el precio); esquema `unitPrice` con hasta 4 decimales; `PriceCells` en `inline.tsx`; `formatUnitPrice` para mostrar el precio (pantalla y PDF). Pruebas: `db` 118 (2 nuevas: recálculo y sin cant./días), `web` 168 (esquema, permisos de contabilidad y formato), typecheck, lint de `src` y build. En `web-verificacion`: superusuario cambió el ítem 1.2 de Quito (P. unit 60 → Subtotal 180; Subtotal a mano 175, visto en el PDF) y contabilidad (55 → 165); ambos se restauraron a 50 / 150 (quedan las entradas en `audit_log`). Bryan Oña (campo) ve en Cuenca solo su ítem, con los campos editables. El rechazo a un ítem ajeno lo hace `authorize(..., { itemId })`, ya cubierto; no se probó en el navegador.

**Propuesta original:**

**Objetivo:** en la matriz por evento, P. unit y Subtotal son campos de texto que se guardan al salir de la celda (Enter guarda, Escape cancela), como el costo de Planificación. Pueden editarlos el superusuario y contabilidad en todos los ítems, y el empleado de campo solo en los suyos.

**Pasos:**

- **Datos:** `item_plans.unit_price` ya existe (migración `0011`), pero no se puede guardar desde la app: añadir `unitPrice` a `ItemPlanInput`/`PLAN_COLUMNS` (`packages/db/.../item-edits.ts`, incluido el `INSERT` del primer guardado) y al esquema `planChangeSchema` (importe ≥ 0 con hasta 2 decimales, vacío = sin precio). Sin migración.
- **Cálculo (R3-D1):** en Quito, los 63 ítems con precio cumplen Subtotal = P. unit × Cant. × Días. Recomendado: al cambiar P. unit, el servidor recalcula el Subtotal con esa fórmula en SQL (decimal exacto, redondeo a centavos) en la misma transacción; el Subtotal también se puede escribir a mano (queda como lo escribió, sin tocar P. unit). Si falta Cant. o Días, el Subtotal no se recalcula.
- **Permisos (R3-D2):** hoy contabilidad solo lee (AGENTS.md §2). Recomendado: un permiso nuevo `items.price` (superusuario, contabilidad y campo con su alcance) solo para P. unit y Subtotal; así contabilidad no gana además cambiar proveedor ni contrato. La acción `updateItemPlan` exige `items.price` para esos dos campos y `authorize(..., { itemId })` mantiene el alcance del campo. Actualizar AGENTS.md §2 y las pruebas de permisos.
- **Pantalla:** componente `PriceCells` en `inline.tsx` (P. unit y Subtotal con un mismo guardado y versión, para que no choquen). Quien no tiene el permiso ve el texto como hoy. El pie y el PDF usan lo guardado (sin cambios).
- **Reglas que siguen:** control de versión (si otro lo cambió, aviso y recarga del valor) e historial en `audit_log`. Un subtotal menor que lo ya pagado por órdenes se rechaza con el mensaje de siempre («primero se sube el costo»).

**Pruebas:** esquema (importes válidos e inválidos), cálculo del subtotal, permisos (campo fuera de su alcance rechazado, contabilidad permitido, proveedor sigue siendo solo de `items.plan_cost`), typecheck, lint de `src`, tests de `web` y `db`, build; en `web-verificacion` editar con superusuario y contabilidad y ver el cambio en el PDF; luego restaurar los valores originales.

---

## Tarea propuesta: proveedor elegible por ítem en Requerimiento (parte R2, 2026-11-29)

**Estado:** completado en local el 2026-11-29 (aprobado; el usuario pidió asegurar que el PDF muestre el proveedor asignado).

**Resultado:** `SupplierSelect` en `components/operacion/inline.tsx`, usado por `EventMatrixTable`; la página carga los proveedores activos solo si el usuario tiene `items.plan_cost`. Tests (166, con el proveedor comprobado en los datos del PDF), typecheck, lint de `src` y build. En `web-verificacion`: el superusuario ve la lista en los 187 ítems de Quito; asignó «Audio Pro Guayaquil» al ítem 1.1, persistió, se vio en Planificación y en la columna Proveedor del PDF; luego se devolvió a «Sin proveedor» (queda la fila de `item_plans` sin proveedor y dos entradas en `audit_log`). Contabilidad lo ve como texto.

**Objetivo:** en la matriz por evento de Requerimiento (Graduaciones UNEMI), la columna Proveedor pasa a ser una lista desplegable, como la de Responsable, con los proveedores **activos** registrados en Administración › Proveedores. Se guarda al elegir; «Sin proveedor» lo quita.

**Cómo (sin cambios de base ni dependencias):**

- Reutilizar la acción existente `updateItemPlan` (campo `supplierId`): ya valida en el servidor, usa control de versión (`item_plans.version`) y deja el cambio en `audit_log`. Es la misma que usa Planificación.
- Nuevo componente `SupplierSelect` en `components/operacion/inline.tsx` (mismo estilo que `ResponsibleSelect`); `EventMatrixTable` lo usa en la columna Proveedor.
- `requerimiento/page.tsx` carga `listSuppliers(db(), { onlyActive: true })` con el mismo rótulo que Planificación («· holding» para los del holding). Si el ítem tiene un proveedor ya desactivado, aparece como «(inactivo)» para no perderlo.
- **Quién lo cambia:** las mismas reglas vigentes (permiso `items.plan_cost`): el superusuario en todos los ítems y el empleado de campo solo en los suyos. Contabilidad lo ve como texto. Si alguien lo cambia en Planificación a la vez, el control de versión rechaza el segundo cambio con un aviso.
- El PDF no cambia (ya muestra el nombre del proveedor).

**Pruebas:** typecheck, lint de `src`, tests y build; en `web-verificacion`, elegir y quitar un proveedor como superusuario (y ver el cambio en Planificación y en el PDF), y comprobar que contabilidad lo ve solo como texto. El cambio de prueba se deshace al terminar.

---

## Tarea propuesta: columnas de Requerimiento y descarga en PDF (parte R, 2026-11-29)

**Estado:** completado en local el 2026-11-29 (aprobado por el usuario con R-D1 = pdfkit). Es el primero de varios cambios a la pantalla.

### Resultado

- Tabla de eventos con Ítem, Subproducto / requerimiento, Proveedor, Días, Cant., P. unit, Subtotal y Responsable; el pie muestra solo el subtotal (precios y subtotal para quien tiene `items.plan_cost` o `procurement.read`, `lib/matrix-pdf.ts`). Se borró `formatSigned` (sin otro uso); `PhotosLink` y `OperationalSelect` siguen en Ejecución.
- «Descargar PDF» (solo en proyectos con eventos) → `GET /api/proyectos/[id]/matriz?evento=` (`authorize('matrix.read', { projectId })`, alcance con `loadMatrixView`). Generador `server/pdf/matrix-pdf.ts` (pdfkit 0.21, A4 horizontal, encabezado repetido, pie con página) y datos en `server/pdf/matrix-pdf-data.ts`. `next.config.ts`: `serverExternalPackages: ['pdfkit']`.
- Dependencias nuevas: `pdfkit` y `@types/pdfkit` (dev) en `apps/web`.
- Pruebas: 166 de `web` (6 nuevas del PDF), typecheck y build. Lint del código sin avisos; `pnpm lint` falla solo por `apps/web/.netlify/` (salida de una compilación de Netlify, ignorada por Git: conviene excluirla de ESLint o borrarla).
- Verificado en `web-verificacion`: superusuario y contabilidad descargan el evento Quito completo (187 ítems, 18 páginas, ~0,5 s); un empleado de campo con ítems recibe solo los suyos («Ítems asignados a …»); uno sin ítems en el proyecto recibe 403.
- Pendiente de comprobar en Netlify/Supabase (no publicado).

### Objetivo

1. En Operación › Requerimiento, la matriz de un proyecto con eventos muestra solo: **Ítem, Subproducto / requerimiento, Proveedor, Días, Cant., P. unit, Subtotal y Responsable**. Se quitan **Saldo, Estado operativo y Fotos** (siguen en Ejecución: checklist y página del ítem, sin cambios).
2. Botón **«Descargar PDF»** en la tarjeta «Matriz de entregables» (reemplaza el botón deshabilitado «Exportar Excel»): un PDF con esas mismas columnas, agrupado por producto como en pantalla, con los ítems **que el usuario puede ver**: superusuario y contabilidad, todos; empleado de campo, solo los suyos (`tdr_item_assignments`). El proveedor no entra a esta pantalla.

### Pasos

- **R1 · Tabla:** `components/operacion/events.tsx` (`EventMatrixTable`): quitar Saldo, Estado operativo y Fotos, y las props `showBalance` y `canUpload`. En `requerimiento/page.tsx`, el pie deja de mostrar anticipos y saldo; queda el subtotal del evento. `PhotosLink`, `OperationalSelect` y `formatSigned` se conservan si otra pantalla los usa; si no, se borran.
- **R2 · Datos del PDF:** reutilizar `loadMatrixView(projectId, user, evento)` (ya aplica el alcance del empleado de campo y la numeración común). El PDF nunca se arma en el navegador con datos que el usuario no ve: se genera en el servidor.
- **R3 · Ruta:** `GET /api/proyectos/[id]/matriz.pdf?evento=…` → `authorize('matrix.read', { projectId })`; el alcance se aplica con `scopeOf(user)` igual que en pantalla. Precio unitario y subtotal solo si el rol los ve en pantalla (`items.plan_cost` o `procurement.read`). `Content-Disposition: attachment`, `Cache-Control: private, no-store`. Es una lectura: no escribe en `audit_log` (como «Ver PDF» del TDR). Entra en la prueba de cobertura de `authorize`.
- **R4 · Generador:** `server/pdf/matrix-pdf.ts`: A4 horizontal, encabezado (proyecto, contratante, evento, fecha en `America/Guayaquil`, usuario y alcance: «Todos los ítems» / «Ítems asignados a …»), filas por producto, texto largo con salto de línea, saltos de página repitiendo el encabezado de columnas, número de página y pie con totales (ítems y subtotal). Formato de números `es-EC`. Datos de demostración rotulados como tales.
- **R5 · Pruebas:** unitarias del generador (PDF válido, varias páginas, tildes y ñ) y de la ruta (superusuario completo, campo solo sus ítems, campo sin ítems → PDF vacío o 404 controlado, sin sesión → 401, otro proyecto → rechazo). Typecheck, lint, test y build; comprobación en `web-verificacion` con superusuario y con un empleado de campo.

### Decisiones pendientes

- **R-D1 · Librería del PDF.** Recomendado: **`pdfkit`** (MIT, JS puro, solo en el servidor, maneja fuentes estándar, saltos de línea y páginas). Alternativas: ampliar `lib/simple-pdf.ts` sin dependencia (hay que medir el ancho de Helvetica a mano y cortar páginas; más código propio que mantener) o una vista imprimible con «Guardar como PDF» del navegador (sin dependencia, pero no es una descarga directa y en el celular es incómodo). Es una dependencia nueva: requiere aprobación.
  El usuario preguntó si la vista imprimible se puede guardar como PDF (respuesta del 2026-11-29: sí, con «Guardar como PDF» del diálogo de impresión en computadora y en Android, y con Compartir › Imprimir › Guardar en Archivos en iPhone). **Decidido (2026-11-29): pdfkit.**
- **R-D2 · Qué eventos incluye el PDF.** **Decidido (2026-11-29): el evento que se está viendo.**
- **R-D3 · Proyectos sin eventos.** **Decidido (2026-11-29):** los proyectos de prueba no se tienen en cuenta; el cambio y el PDF se enfocan en los proyectos con eventos (Graduaciones UNEMI). La tabla de los proyectos sin eventos no cambia y el botón no aparece en ellos.
- **R-D4 · Descripción y observaciones en el PDF.** **Decidido (2026-11-29): igual que en pantalla** (debajo del subproducto, en texto pequeño).

### Riesgos

- Graduaciones UNEMI tiene 593 ítems: el PDF por evento ronda las 200 filas (decenas de páginas); generarlo en memoria es aceptable, pero se medirá el tiempo en local.
- Netlify: la función debe responder dentro de su límite de tiempo; se comprobará con el evento más grande.

---

## Resultado: catálogos en Administración y alta automática (parte A, aprobada y completada el 2026-11-28)

**Objetivo (pedido del usuario):** mover Trabajadores y Proveedores de Operación a Administración, junto a Usuarios, y que al crear un usuario la base cree automáticamente su trabajador o su proveedor.

### Decisiones (aprobadas el 2026-11-28)

- **A-D1. Qué tipos de usuario crean trabajador.** Recomendado: superusuario, campo y contabilidad (todos son personal de la empresa y pueden ser responsables); el proveedor crea un proveedor. Alternativa: solo el empleado de campo.
- **A-D2. Cuándo crea.** Recomendado: solo si el usuario se guarda **sin** trabajador/proveedor elegido; el formulario conserva la lista con una primera opción «Crear uno nuevo con este nombre» (por omisión), para poder seguir vinculando a un trabajador o proveedor ya existente (por ejemplo, los responsables de Graduaciones UNEMI). Datos copiados: nombre (y correo en el trabajador); proveedor de tipo `external`.
- **A-D3. Contabilidad.** Decisión del usuario: no incluirla por ahora. Administración sigue siendo solo del superusuario (`users.manage`); contabilidad conserva `catalogs.read` pero ya no ve los catálogos en pantalla (queda para después).
- **A-D4. Solo al crear.** Recomendado: el trigger actúa solo en el alta; cambiar el nombre o desactivar el usuario no toca al trabajador/proveedor (se editan en su catálogo).

### Pasos

1. Mover `app/operacion/{trabajadores,proveedores}` a `app/administracion/` y actualizar enlaces (`navigation.ts`, formularios, acciones, Requerimiento). Las rutas antiguas redirigen a las nuevas.
2. ~~Cambiar el layout de Administración~~: no se cambia (A-D3); `adminTabs` devuelve vacío sin `users.manage`.
3. Migración `0013_alta_trabajador_proveedor.sql`: función y trigger `BEFORE INSERT ON app_users` que, si falta el vínculo, inserta el trabajador o proveedor y completa `worker_id`/`supplier_id` (los CHECK existentes se evalúan después del trigger). Sin tablas nuevas (RLS sin cambios). Down: quita trigger y función.
4. Formulario y acción de usuario: opción «Crear uno nuevo», el `audit_log` del alta registra el trabajador/proveedor creado.
5. Pruebas: repositorio de usuarios (alta con y sin vínculo, por tipo), navegación por rol y cobertura de `authorize`. Typecheck, lint, test y build; verificación en `web-verificacion`.
6. Aplicar `0013` en `erp` y `erp_test` (con respaldo previo de `erp`) y, con aprobación del usuario del 2026-11-28, en Supabase (más `db:supabase:setup --grants`; comprobado como `erp_app` en una transacción revertida).

### Resultado

- Páginas movidas a `apps/web/src/app/administracion/{trabajadores,proveedores}`; las rutas `/operacion/{trabajadores,proveedores}/*` redirigen (`next.config.ts`).
- `0013_alta_trabajador_proveedor.sql`: trigger `app_users_create_link` (`BEFORE INSERT`). Respaldo previo: `dumps/erp_antes_0013_2026-11-28.dump`.
- Formulario: «Crear un trabajador/proveedor nuevo con este nombre» por omisión en el alta; al editar, campo y proveedor siguen exigiendo vínculo. La auditoría `user.create` registra el vínculo creado (`linkCreated`).
- Pruebas: `pnpm test` (116 + 160), typecheck, lint y build sin errores; verificado en `web-verificacion` (redirección, pestañas y opciones del formulario). El alta real desde la pantalla no se probó en `erp` para no dejar un usuario de prueba (no se borran); la base se probó en `erp_test`.

### Corrección: entrar tras cambiar la contraseña temporal (pedido del usuario, 2026-11-28)

- Causa: `changePassword` actualizaba `must_change_password` en Supabase, pero el token de la cookie conservaba el valor anterior; `requirePageUser` volvía a mandar a `/cuenta/contrasena`.
- Arreglo: tras el cambio se renueva la sesión (`refreshSession`) y se entra a la página de inicio del rol. Si no se puede renovar, se cierra la sesión y `/entrar?contrasena=cambiada` pide entrar con la nueva.
- Pruebas: test, typecheck, lint y build sin errores. **Sin prueba de punta a punta:** necesita un usuario de Supabase con contraseña temporal (lo prueba el usuario).

### Corrección: uso desde el celular (pedido del usuario, 2026-11-28)

- **Causa del margen derecho y del menú corto:** la página era más ancha que la pantalla y el celular la alejaba entera. La ensanchaban la barra superior (selector de proyecto + «Cerrar sesión» + tema: 415 px en una pantalla de 375) y, en las tablas, los textos solo para lector de pantalla (`sr-only`, en posición absoluta, se salían del contenedor con desplazamiento: 712 px en Usuarios).
- **Arreglo** (`components/shell/AppShell.tsx`, `app/globals.css`): la barra superior se encoge (el selector de proyecto recorta el nombre; el rótulo «Proyecto» se oculta en pantallas angostas); `.tbl` es `position: relative`; el menú va de arriba abajo (`inset-y-0`, `dvh`) y bloquea el desplazamiento del fondo; al cambiar de módulo o pestaña con un enlace la página empieza arriba («Atrás» conserva su posición); la pestaña activa queda a la vista; en el celular los campos usan letra de 16 px para que iOS no acerque la página al tocarlos.
- **rem:** las medidas en píxeles de `globals.css` y de las clases (35 archivos) pasaron a rem o a la escala de espaciado de Tailwind, con el mismo tamaño resultante; quedan en px solo bordes y líneas de 1–3 px. El corte de la barra lateral es el punto `shell:` (`--breakpoint-shell`, 55,0625rem = 881 px).
- Pruebas: test (160), typecheck, lint y build sin errores; verificado en el navegador a 375 px (sin desborde en Requerimiento, Planificación, Abastecimiento, Ejecución, Proyectos, Usuarios, Trabajadores y alta de usuario) y en escritorio. **Sin probar en un teléfono real** (iOS/Android).

### Riesgos

- Un alta con vínculo vacío por error crea un trabajador duplicado; se mitiga con la opción explícita del formulario y desactivándolo después (los trabajadores no se borran).
- `db:users:example` pasa siempre el vínculo: no cambia. `db:supabase:admin` crea el primer superusuario sin trabajador: con A-D1 recomendado también se le crearía uno (se registra en su auditoría).

---

## Tarea urgente: proyecto «Graduaciones UNEMI» con tres eventos (2026-11-27)

| Campo | Valor |
| --- | --- |
| Estado | **Completado en local (2026-11-27).** Ejecución pedida directamente por el usuario («urgente»). Las decisiones G-1…G-8 las tomó el agente con el valor más conservador y **quedan pendientes de la revisión del usuario** |
| Origen | `MATRIZ_COSTOS_GRADUACIONES BORRADOR DILAN copy.xlsx` (hojas QUITO, CUENCA y GUAYAQUIL). El archivo no se versiona |
| Objetivo | Cargar el proyecto con sus tres eventos y que los encargados puedan subir fotografías por subproducto/requerimiento (también desde el celular), para generar el informe después |
| Fuera de alcance | IA (queda pendiente), informe fotográfico, subida a Supabase (parte S: primero local; producción necesita su aprobación y credenciales), edición de P. Unit y anticipos desde pantalla |

### Decisiones tomadas (revisar)

| ID | Decisión |
| --- | --- |
| G-1 | **Evento** como entidad propia: tabla `project_events` y `tdr_items.event_id`. Requerimiento, Planificación, Abastecimiento y Ejecución muestran pestañas de evento (`?evento=`); los indicadores se calculan del evento visible |
| G-2 | Niveles: `rubro` y `producto` = «Producto integral (TDR)»; `producto_codigo` = CPC; `tdr_ref` = «Ítem TDR»; `producto_descripcion` = «Descripción TDR»; `subproducto` = «Subproducto / requerimiento»; `descripcion` = «Especificación técnica»; `categoria` = «Cat.». La numeración en pantalla es `ítem TDR.posición` dentro de cada evento |
| G-3 | Cada fila del Excel con subproducto es un ítem (y admite fotografías, que ya existían por ítem). Las filas sin subproducto (renglones vacíos de «Adicionales», totales y resúmenes) no se cargan |
| G-4 | Costos: `item_plans.planned_cost` = subtotal del Excel; nuevas `unit_price`, `advance_1` y `advance_2`. **Saldo = subtotal − anticipos**, calculado, nunca guardado. Los anticipos del Excel no se cargan como pagos de órdenes (no tienen fecha ni respaldo, y algunos superan el subtotal) |
| G-5 | **Estado operativo** propio (`item_execution.operational_status`: pendiente, en proceso, listo), distinto del estado de montaje. Lo cambia quien tiene `mount.update` |
| G-6 | Proveedores: se crea en el catálogo cada nombre del Excel tal como está escrito, sin fusionar parecidos («monica» ≠ «MONICA ALBAN»). Los textos que no son un proveedor (PENDIENTE, NOMBRE, NO ES ENTREGABLE, NO CATERING) van a la observación |
| G-7 | La columna «Responsable» de Cuenca (6 filas) va a la observación: esas personas no están en el catálogo de trabajadores y no se crean personas a partir de nombres parciales |
| G-8 | La matriz entra como un intento con proveedor `excel`, ya confirmado, sobre un PDF generado que declara su origen (no es un TDR). Asignación de responsable **en bloque** por evento o por producto, para que los encargados alcancen sus ítems |

### Pasos

1. Migración `0011_eventos_costos` (respaldo previo `dumps/erp_antes_0011_2026-11-27.dump`) en `erp_test` y `erp`.
2. Repositorios: eventos, columnas nuevas en la matriz, estado operativo, asignación en bloque; pruebas.
3. Script `apps/web/scripts/import-graduaciones.ts` (idempotente, con `--dry-run`): lee un JSON extraído del Excel y crea proyecto, eventos, proveedores, matriz confirmada y costos.
4. Pantallas: pestañas de evento, matriz con todas las columnas, Ejecución usable en celular, estado operativo y responsable en bloque.
5. Verificación: pruebas, tipos, lint, build y recorrido en el navegador (también en tamaño de celular).

### Resultado

- **Base:** migración `0011_eventos_costos` en `erp_test` y `erp`. Repositorios `events.ts`, columnas nuevas en `matrix.ts` (indicadores por evento), `setItemOperationalStatus`, `assignResponsibleBulk` e `import/cost-matrix.ts`.
- **Datos (solo en `erp` local):** proyecto «Graduaciones UNEMI» (contratante EP UNEMI, empresa Grupo CAVE, proceso LICS-EPUNEMI-2026-002) con 3 eventos y 593 ítems: Quito 187 (subtotal 110.911,08; anticipos 2.250,00), Cuenca 219 (56.645,50; 21.940,91) y Guayaquil 187 (97.407,00; 0). Los subtotales coinciden al centavo con los totales del Excel. Se omitieron 11 filas sin subproducto. 16 proveedores creados tal como están escritos (revisar duplicados: «MONICA»/«MONICA ALBAN», «DIEGO»/«DIEGO CHILIQUINGA»). Sin responsables asignados.
- **Pantallas:** pestañas de evento en Requerimiento, Planificación, Abastecimiento y Ejecución; matriz por producto con subproducto, especificación, proveedor, días, cant., p. unit, subtotal, saldo, estado operativo, fotos y responsable; responsable en bloque; checklist de Ejecución para celular; botón «Tomar foto».
- **Verificación:** lint, tipos, 112 pruebas de base y 154 de web, build. En el navegador: los tres eventos y sus totales; como superusuario, responsable en bloque sobre un producto; como empleado de campo en tamaño de celular, entrada directa a su evento, cambio de estado operativo y subida y borrado de una fotografía sintética (201 y foto visible); el proyecto de demostración (sin eventos) se ve igual que antes. Los datos de la prueba se revirtieron (queda su rastro en `audit_log`).
- **No probado:** un celular real (el ingreso local solo acepta este equipo); varios usuarios a la vez; el rechazo del servidor a un empleado de campo sobre un ítem ajeno se apoya en `authorize` y en la prueba de cobertura, no se repitió en el navegador.

### Riesgos

- El ingreso local (`dev`) solo funciona desde este equipo: **el uso real desde celulares llega con Supabase Auth y la publicación** (parte S y S-D8).
- 593 ítems: tablas largas por evento; sin medir con varios usuarios a la vez.
- Los datos son un borrador del Excel: cantidades y precios pueden cambiar y la matriz confirmada no se edita (sí proveedor, costo, estados, responsable y fotos).

---

## Resultado: etapa D — matriz editable y confirmación (completada el 2026-11-27)

Aprobada el 2026-11-27 con las recomendaciones de D-1…D-10. Pendiente la revisión del usuario; después se retira esta sección.

- **Base:** migración `0010_una_matriz_por_proyecto` (aplicada en `erp_test` y `erp`; respaldo previo `dumps/erp_antes_0010_2026-11-27.dump`): al confirmar exige al menos un ítem y que el proyecto no tenga otra matriz confirmada. Repositorio `matrix-draft.ts`: importación idempotente de la propuesta, matriz manual (proveedor `manual`), alta, edición por campo con versión, mover dentro del rubro, eliminar (con su responsable) y confirmación; el orden se normaliza para que cada rubro quede junto. `updateProject` registra `ficha_extraction_id`.
- **Servidor:** el orquestador copia la propuesta a la matriz en la misma transacción que guarda el JSON (D-2). Permiso `matrix.edit` (solo superusuario); acciones en `server/actions/matrix.ts` con `authorize` y `audit_log`. La ficha se aplica leyendo el JSON guardado, no lo que envía el navegador.
- **Pantalla Requerimiento:** editor agrupado por rubro con guardado celda a celda, ↑ ↓, ✕, responsable, alta de ítems y «Confirmar matriz…» con resumen; violeta en lo que la IA propuso y nadie cambió; tarjeta «Ficha propuesta» con casillas por campo y elección del contratante (mantener, usar uno registrado o crear); «Empezar matriz a mano».
- **Verificación:** lint, tipos, 103 pruebas de base y 148 de web, build. En el navegador, en el proyecto **«PRUEBA etapa D»** (con contratantes «PRUEBA contratante etapa D» y «PRUEBA contratante sintético S.A.», y un PDF inventado; quedan en la base local, D-10): matriz manual con alta, edición (incluido un valor no válido rechazado), mover, cambiar de rubro, responsable y eliminar; propuesta simulada (proveedor `prueba-sintetica`, sin IA real) en violeta, edición que quita el violeta, ficha aplicada por campos con contratante nuevo, confirmación y matriz visible en Planificación; rechazo del servidor a una segunda matriz y a editar un ítem confirmado; contabilidad en solo lectura.
- **Desviaciones:** (1) «Procesar con IA» se bloquea cuando el proyecto ya tiene matriz confirmada (el resultado no podría confirmarse por D-7). (2) La descripción puede quedar vacía (el contrato `tdr-v1` y la base lo admiten); rubro y producto son obligatorios. (3) La ficha se aplica con casillas marcadas por defecto («aplicar todo» = dejar todas marcadas). (4) El panel de confirmación se corrigió tras la prueba (desbordaba a lo ancho); la corrección compila, pero no se volvió a abrir en el navegador porque ya no quedaba ningún borrador sin confirmar.
- **Riesgos abiertos:** importación probada solo con una propuesta simulada (falta un adaptador real); matrices de cientos de filas sin medir; el borrador manual del proyecto de prueba quedó sin confirmar (inofensivo).

---

## Tarea pendiente: adaptador de IA (etapa C, subfase 1.3)

| Campo | Valor |
| --- | --- |
| Estado | **Pendiente.** Hecho sin proveedor: contrato `tdr-v1`, prompt `tdr-extraccion-v1`, interfaz común, servicio, orquestador y pantalla de estado. Falta el adaptador |
| Bloqueo | El usuario debe elegir proveedor (R-D6) y tener su clave de API |

- **R-D6:** Anthropic (`@anthropic-ai/sdk`), OpenAI (`openai`) o Google (`@google/genai`). Antes de integrarlo se verifica en la documentación vigente la entrada PDF nativa, la salida estructurada y los límites. La clave la escribe el usuario en `.env`; enviar TDR reales requiere su autorización (si no, solo PDF sintéticos).
- **R-D7:** el procesamiento corre dentro del servidor local; se reevalúa antes de publicar (punto 6 del camino).
- **Pasos:** instalar el SDK aprobado; adaptador en `apps/web/src/integrations/ai/` registrado en `registry.ts`; pruebas con mock (respuesta válida, JSON inválido, incompleta, rechazada, vacía, timeout, doble clic); una prueba real solo con un PDF sintético o autorizado, con informe de tokens y duración.
- **Riesgos:** coste y privacidad de las llamadas; PDF extensos que superen los límites del modelo (error controlado; dividir documentos requiere aprobación aparte, `AGENTS.md` §8); paneles de intento procesado o fallido aún sin verificar con datos reales.

---

## Tarea propuesta: subida a Supabase y uso desde celulares (parte S)

| Campo | Valor |
| --- | --- |
| Estado | **Aprobado el 2026-11-27** con las recomendaciones S-D1…S-D8. El usuario crea los usuarios a mano: no se cargan trabajadores ni usuarios. **En progreso:** S0–S6 hechos |
| Objetivo | Base, fotografías e inicio de sesión en Supabase; aplicación publicada en una dirección de internet para que los encargados suban fotos desde el celular |
| Fuera de alcance | IA, portal del proveedor, aprobación de costos, políticas RLS por usuario (S-D7, «después»), informe fotográfico |

### S1. Comprobación de solo lectura (hecha el 2026-11-27)

- Proyecto `pwgnnqynbfppcmtekizi`; conexión por **Session pooler** `aws-2-us-east-1.pooler.supabase.com:5432` (la conexión directa es solo IPv6 y este equipo no la resuelve). Región: `us-east-1`.
- **PostgreSQL 17.12** (local: 18.4). Las migraciones `0001`–`0011` no usan nada exclusivo de PG 18 (revisado); se confirma al aplicarlas.
- Usuario `postgres`: puede crear esquemas y roles, no es superusuario. `pgcrypto`, `uuid-ossp` y `gen_random_uuid()` disponibles. El pooler respeta `search_path` por sesión (el pool actual funciona sin cambios).
- Proyecto vacío: sin esquema `erp`, 0 tablas en `public`, sin buckets. La clave secreta de Storage funciona.
- **SSL:** el certificado lo firma la CA de Supabase, que Node no conoce. Para conexión verificada hace falta el certificado de Supabase (Project Settings › Database › SSL Configuration › Download certificate) guardado fuera de Git; no se conectará sin verificar en el uso normal.

### S2. Decisiones que necesito (con recomendación)

| ID | Decisión | Recomendación | Alternativa |
| --- | --- | --- | --- |
| S-D1 | Plan de Supabase | **Pro** para datos reales (el gratuito pausa tras una semana sin uso y no tiene respaldos diarios). Lo contrata el usuario | Gratuito por ahora, con respaldo manual diario |
| S-D2 | Entornos | **Este proyecto es producción.** Antes de tocarlo, las migraciones se ensayan dentro de una transacción que se revierte (no deja rastro) | Crear un segundo proyecto de pruebas |
| S-D4 | Qué datos se suben | **Graduaciones UNEMI** (contratante, empresa Grupo CAVE, eventos, 593 ítems, 16 proveedores) más trabajadores y usuarios reales. Sin demostración, proyectos de prueba ni usuarios de ejemplo | Copiar todo |
| S-D5 | Archivos | **Buckets privados** `tdr` y `evidencias`. Las fotos **suben directo del celular a Storage** con una URL firmada de un solo uso que emite el servidor tras `authorize`; el servidor valida el archivo y registra la foto | Que pasen por el servidor (choca con el límite de tamaño de las funciones del hosting) |
| S-D6 | Acceso de las personas | **Contraseña temporal** creada por el superusuario en Administración › Usuarios; la persona la cambia al entrar | Invitación por correo (requiere SMTP propio) |
| S-D7 | Seguridad en la base | El esquema `erp` **no se expone** en la API de Supabase; RLS activado en todas sus tablas sin políticas para `anon`/`authenticated`; la aplicación entra con un rol propio `erp_app` (solo datos, sin crear tablas) | Entrar con `postgres` |
| S-D8 | Publicar la web | **Netlify** (hosting que ya tienen), dominio o subdominio de la empresa, HTTPS. Se verifica antes el soporte de Next.js 16 y sus límites | Otro hosting (Vercel, Render) |

### S3. Pasos

| # | Paso | Verificación |
| --- | --- | --- |
| S0 | Aprobación, respuestas S-D1…S-D8 y dependencias `@supabase/supabase-js` y `@supabase/ssr` | Aprobación explícita |
| S2 | Ensayo de `0001`–`0011` en una transacción revertida; luego esquema `erp`, migraciones y rol `erp_app` | `pnpm db:status` contra Supabase |
| S3 | Migración `0012`: RLS en todas las tablas de `erp`, permisos de `erp_app` | `anon`/`authenticated` no leen nada; Security Advisor sin alertas críticas |
| S4 | Adaptador de almacenamiento `supabase` y subida directa firmada | Pruebas con mock y una foto real |
| S5 | Adaptador de autenticación `supabase` (correo y contraseña, cambio de contraseña, `auth_subject`) y alta de usuarios con contraseña temporal | Un usuario por tipo |
| S6 | Carga de datos: empresa, Graduaciones UNEMI (`pnpm db:import:matrix` apuntando a Supabase), trabajadores y usuarios reales | Conteos y totales iguales al Excel |
| S7 | Publicación en Netlify con secretos en sus variables de entorno | Ingreso y subida de una foto **desde un celular real** |
| S8 | Respaldos de base y de fotos; plan de reversión; `.env.example`, `AGENTS.md`, `MEMORY.md` | Documento y una restauración de prueba |

### Resultado parcial (2026-11-27)

- **Código:** destino `supabase` en `@erp/db` (`SUPABASE_DATABASE_URL`, esquema `erp`); conexión remota solo con CA (`DATABASE_SSL_CA_FILE` o `DATABASE_SSL_CA`). Migración `0012_rls_erp_app` (RLS en todas las tablas y política para `erp_app`; aplicada también en `erp` y `erp_test`, respaldo `dumps/erp_antes_0012_2026-11-27.dump`). Scripts `db:supabase:setup` (`--rehearse`, `--role`, `--grants`), `db:migrate:supabase`, `db:status:supabase`, `db:supabase:storage`, `db:supabase:admin`, `db:import:matrix --target=supabase` y `start:supabase`. Adaptador de almacenamiento `supabase` (buckets privados `tdr` y `evidencias`, enlaces de lectura de 5 min, subida directa firmada desde el celular que el servidor valida y registra). Adaptador de ingreso `supabase` (correo y contraseña, `src/proxy.ts` renueva la sesión, cambio obligatorio de la contraseña temporal en `/cuenta/contrasena`). Administración › Usuarios pide correo y contraseña temporal y crea la cuenta en Supabase Auth (con compensación si falla). Dependencias: `@supabase/supabase-js` 2.119.2 y `@supabase/ssr` 0.12.7.
- **En Supabase:** ensayo correcto de `0001`–`0012` en PG 17.12 (revertido); rol `erp_app` (sin privilegios de administración; su conexión en `.env.supabase`, fuera de Git); esquema `erp` con 24 tablas, RLS en todas; buckets privados con límite de tamaño y tipo. Datos: Graduaciones UNEMI (contratante EP UNEMI, empresa Grupo CAVE, 3 eventos, 593 ítems, 16 proveedores) con los mismos totales que el Excel; sin trabajadores ni usuarios.
- **Verificado:** `erp_app` entra verificado por el pooler, escribe (revertido) y no puede crear tablas, borrar el historial ni leer las migraciones; la API pública con la clave publicable no lee `erp` ni lista archivos; subida firmada sin clave aceptada una sola vez, PDF rechazado en `evidencias`, lectura por enlace temporal; la aplicación local contra Supabase muestra el ingreso con correo y rechaza credenciales incorrectas. Tipos, lint, 115 pruebas de base y 160 de web, build.
- **Sin probar:** ingreso correcto, cambio de contraseña, alta de usuarios y subida de una foto desde la aplicación contra Supabase (no hay usuarios: los crea el usuario) y un celular real (falta publicar).
- **Pendiente:** primer superusuario (el usuario: Supabase › Authentication › Add user y `pnpm db:supabase:admin`); S7 publicación (hosting y dominio); S8 respaldos. La subida de PDF de TDR pasa por el servidor y en Netlify chocaría con su límite de tamaño (no urgente: sin IA no se cargan TDR).

### S4. Riesgos

- Es producción desde el primer día: todo cambio va por migración y con respaldo previo.
- Diferencia PG 17 / 18 (bajo riesgo, se confirma en el ensayo).
- Límites del hosting para subir fotos grandes (por eso la subida directa firmada).
- Cobertura móvil en las sedes: sin conexión no se pueden subir fotos (la operación sin conexión es la Fase 8).
- Costos mensuales de Supabase y del hosting; privacidad y región (`us-east-1`).
- Mientras no exista S5, el ingreso `dev` se niega a funcionar con esta base (correcto).
