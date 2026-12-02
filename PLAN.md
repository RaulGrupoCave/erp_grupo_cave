# PLAN.md — erp_v1

Solo lo pendiente. Lo terminado se retiró el 2026-11-30: sus decisiones vigentes están en `AGENTS.md`, el estado en `MEMORY.md` y el detalle en el historial de Git (la última versión completa de este archivo está en el commit `68aea7f`).

## Índice de tareas

| Tarea | Estado |
| --- | --- |
| **Respaldos de Supabase: base y archivos (parte S8)** | **Implementado (2026-11-30); falta la puesta en marcha del usuario:** la carpeta de destino, la tarea semanal y la base `erp_restauracion` para la restauración de prueba. Detalle abajo |
| Publicación y prueba en celular (parte S7) | **Por confirmar.** El código está en Netlify según el historial (`a13cb21`, `39620ab`); `68aea7f` no se ha subido. Faltan el subdominio y la prueba de ingreso y fotos desde un celular real |
| Fotos en lote ubicadas con IA en Ejecución (parte IA2) | **Completado (2026-12-01)**; `0017` en `erp`, `erp_test` y Supabase (2026-12-01, respaldo previo en `dumps/antes-de-migrar/2026-12-01_1519`; permisos de `erp_app` y RLS comprobados). La ubicación con IA espera al adaptador (etapa C). **Pendiente:** commit y publicar. Detalle abajo |
| Adaptador de IA (etapa C, subfase 1.3) | **Bloqueado:** el usuario debe elegir proveedor y tener clave de API |
| Crear actividades y controles previos (parte O1) | **Completado (2026-11-30)**; `0016` aplicada en Supabase el 2026-11-30. **Pendiente:** commit y publicación del código. Detalle abajo |
| Validación (subfase 1.5) | **Sin plan:** TDR reales de distinto formato; criterios de calidad acordados con la empresa. Depende de la IA |
| Revisiones pendientes del usuario | Ver «Revisiones y pruebas pendientes» |

### Camino acordado (actualizado el 2026-11-30)

Cada punto necesita su propio plan y aprobación.

1. **Respaldos (S8)** — implementado el 2026-11-30; falta que el usuario lo ponga en marcha cuando tenga la carpeta (`docs/RESPALDOS.md`).
2. **Publicación (S7)** — confirmar dominio, HTTPS, variables de entorno y prueba en un celular real.
3. **Operación mínima (parte O1)** — crear actividades y controles previos para ejecutar un evento real dentro del sistema. Plan propuesto el 2026-11-30.
4. **IA** — proveedor, clave, SDK y adaptador; autorizar el envío de TDR reales.
5. **Validación (1.5)** y piloto.

---

## Tarea propuesta: «Ubicar con IA» publicado en Netlify (parte IA3, 2026-12-02)

| Campo | Valor |
| --- | --- |
| Estado | **Completado (2026-12-02)**, aprobado por el usuario el 2026-12-02. El TDR con IA queda en pausa por decisión del usuario; IA-A3 no se aplica |
| Motivo | Hoy la ubicación corre en segundo plano dentro del proceso (`placement-runner.ts`, `void job()`): en local funciona, pero en Netlify la función puede congelarse al responder y el pedido nunca termina. Netlify limita cada función a **60 s** (no configurable), incluido el trabajo de `after()`/`waitUntil` (docs de Netlify, 2026-12-02) |

- **Resultado:** `placement-runner.ts` procesa cada tanda antes de responder (`placeTanda`, tope 50 s; sin cola en segundo plano), `requestPhotoPlacement` recibe los ids de la tanda (máx. 15) y valida que estén en la bandeja que el usuario ve; `PlacementPanel` envía hasta 60 fotos (primero las sin propuesta) en tandas de 15 con avance y aviso al cerrar; `lib/photo-batch.ts` (+ pruebas) con los límites; la subida a la bandeja acepta 60 fotos a la vez (solo en pantalla: cada foto viaja por separado, el servidor no puede contar «a la vez»). Se usó una espera síncrona en lugar de `after()`: más simple y cabe en los 60 s.
- **Verificado (2026-12-02, servidor local 3100 y base local; nada en Supabase):** 65 fotos elegidas → 60 añadidas y aviso; duplicados rechazados por hash; 23 fotos dibujadas en Guayaquil (187 ítems) → 2 tandas automáticas, 8,0 s y 5,0 s; propuestas guardadas y mostradas; con dibujos ambiguos la IA no ubicó ninguna y explicó el motivo. ≈ 35 000 tokens de entrada por tanda (la lista de 187 ítems pesa ≈ 20 000): ≈ US$ 0,08 por tanda, ≈ US$ 0,30–0,40 por 60 fotos. `typecheck`, 214 pruebas, `build` correctos. Las 23 fotos de prueba quedaron en la bandeja **local** de Guayaquil.
- **Cambio:** cada pedido al servidor procesa **una tanda de hasta 15 fotos** (una llamada a la IA) dentro de `after()` de Next.js; el navegador envía las tandas una tras otra (60 fotos = 4 pedidos) y muestra el avance. Se mantienen el permiso `evidence.batch`, la idempotencia, `audit_log` y la revisión humana antes de guardar.
- **Sin cambios de base de datos ni migraciones** (`photo_batches` ya admite un pedido por tanda). Nada se escribe en Supabase durante el desarrollo: pruebas con adaptador simulado y en la base local.
- **Riesgo:** una tanda de 15 fotos con la lista completa de un evento grande podría acercarse a los 60 s; se mide en local y, si hace falta, se baja a 8–10 fotos por tanda.
- **Netlify (lo hace el usuario):** variables `AI_PROVIDER=anthropic`, `AI_MODEL=claude-sonnet-5-5`, `ANTHROPIC_API_KEY` (alcance Functions) y volver a publicar. Publicar requiere commit y push de `96771a3` (bandeja), del adaptador y de IA3, con autorización del usuario.
- **Privacidad (IA2-D4):** usarlo con fotos reales de Graduaciones envía esas fotos a Anthropic; requiere la autorización expresa del usuario.

---

## Tarea propuesta: subir fotos en lote y ubicarlas con IA en Ejecución (parte IA2, 2026-12-01)

| Campo | Valor |
| --- | --- |
| Estado | **Completado (2026-12-01)**. Aprobado por el usuario el 2026-12-01 con las recomendaciones IA2-D1…D5 |
| Pedido | «Dejar preparado otro acceso para que, cuando la IA esté conectada, se pueda usar de inmediato: en Ejecución subir todas las imágenes y que, con un prompt, el agente las coloque en el lugar que corresponda» |
| Alcance | Bandeja de fotos por evento en Ejecución, ubicación manual desde la bandeja (funciona ya, sin IA), y todo lo necesario para la ubicación con IA salvo el adaptador del proveedor (que llega con la etapa C) |
| Fuera de alcance | Instalar un SDK o llamar a una IA real; reconocer fotos de comprobantes de pago; publicar evidencias al cliente (Fase 7) |

### Resultado (2026-12-01)

- **Hecho:** migración `0017` (`photo_batches`, `photo_inbox`), repositorio `packages/db/src/repositories/photo-inbox.ts`, contrato `domain/evidence-placement/contract.ts` (`evidence-placement-v1`), prompt `prompts/evidencias-ubicacion/v1.ts`, método opcional `placeImages` y capacidad `imageInput` en la interfaz de IA, servicio `server/services/evidence-placement.ts`, orquestador `server/placement-runner.ts`, carga `server/services/inbox-upload.ts`, acciones `server/actions/photo-inbox.ts`, rutas `api/proyectos/[id]/bandeja` (subir) y `api/bandeja/[id]` (ver), pantalla `operacion/ejecucion/bandeja` y botón «Subir fotos en lote» con contador en Ejecución. Permiso `evidence.batch` (superusuario y empleado de campo).
- **Pruebas:** `@erp/db` 142 (incluye `photo-inbox.test.ts` contra `erp_test`); `web` 201 (contrato, servicio con IA simulada, carga a la bandeja, estado de la IA, permisos y cobertura de `authorize`). `tsc`, ESLint (solo las 2 advertencias previas de `inline.tsx`) y `pnpm build` sin errores. En el navegador (local, Graduaciones UNEMI › Guayaquil): subida de 2 imágenes sintéticas, ubicación manual de una en un ítem (aparece en su página), descarte de la otra y borrado de la de prueba; sin archivos huérfanos; vista a 375 px sin desbordes. Quedan en `audit_log` local los registros de esa prueba (el historial no se borra).
- **Diferencias con el plan:** al guardar en un ítem, la foto **sale de la bandeja** (no se conserva con `evidence_id`); el archivo es el mismo. El límite de 60 fotos se aplica por pedido: si hay más, se envían las primeras 60 y se avisa. El empleado de campo solo ve en la bandeja las fotos que subió él. Una ubicación en curso por usuario y evento.
- **Incidente:** el volcado previo de la base local falló (la carpeta no existía) y `0017` se aplicó igual porque los comandos estaban encadenados. `0017` solo crea tablas; la copia se hizo después en `dumps/local-despues-0017`.
- **Para usarla con IA:** el adaptador de la etapa C debe implementar `placeImages` (imágenes JPEG con su referencia, `system`, `user` y el esquema) y declarar `imageInput: true`. La pantalla se habilita sola. Antes de enviar fotos reales: autorización del usuario (IA2-D4) y revisar los límites de duración del hosting.

### Qué había (antes de IA2)

- Las fotos se suben **ítem por ítem** (`EvidenceUploader`, botón de la columna «Fotos»), con subida directa firmada a Supabase Storage y validación por contenido y hash (`server/services/evidence-upload.ts`).
- La capa de IA (`integrations/ai/`) solo sabe extraer un TDR: `AiProviderAdapter.extract`. No hay adaptador registrado.

### Cómo funcionaría

1. En Ejecución, con un evento elegido, botón **«Subir fotos en lote»** → pantalla `/operacion/ejecucion/lote?evento=…`.
2. Se eligen o toman muchas fotos a la vez (mismo cargador y misma subida directa de hoy). Quedan en una **bandeja** del evento, todavía sin ítem.
3. Cuadro **«Indicaciones para la IA»** (texto libre, por ejemplo: «montaje del auditorio de Quito; las de pantallas LED van a video») y botón **«Ubicar con IA»**.
4. El servidor envía a la IA: las fotos reducidas (con `sharp`, ya instalado), la lista de ítems candidatos del evento (código, rubro, producto, subproducto y descripción, sin costos ni proveedores) y las indicaciones. La IA devuelve, por foto, un ítem de esa lista o «sin ubicar», con confianza (alta, media, baja) y un motivo breve.
5. La pantalla muestra cada foto con su **«Propuesta IA»** en violeta; el usuario la acepta, cambia el ítem con una lista o la deja en la bandeja. **«Guardar en sus ítems»** convierte las elegidas en fotografías normales del ítem (`item_evidences`), en una transacción y con `audit_log`.
6. Sin IA configurada, el botón «Ubicar con IA» aparece desactivado con el motivo (como «Procesar TDR con IA»), y la bandeja se ubica **a mano** con la misma lista: el acceso sirve desde el primer día.

### Decisiones que necesito (con recomendación)

- **IA2-D1 — ¿Revisión o colocación automática?** Recomiendo **propuesta revisada**: las de confianza alta llegan ya marcadas y basta un clic en «Guardar en sus ítems»; las de media y baja, sin marcar. Alternativa: guardar directamente las de confianza alta (más rápido, pero una foto mal ubicada aparece en el informe al cliente sin que nadie la mire).
- **IA2-D2 — ¿Quién lo usa?** Recomiendo **superusuario y empleado de campo**; al empleado de campo solo se le ofrecen como candidatos sus ítems (los mismos que ya ve). Contabilidad y proveedor, no.
- **IA2-D3 — Límites por lote.** Recomiendo **hasta 60 fotos por lote**, reducidas a 1280 px de lado mayor para la IA (el original se guarda intacto) y enviadas en tandas de 15 fotos por llamada, con la lista de ítems en cada tanda.
- **IA2-D4 — Privacidad.** Las fotos de eventos pueden mostrar personas. Enviarlas a un proveedor de IA requiere tu autorización expresa, igual que los TDR (`AGENTS.md` §10); hasta entonces solo se probaría con fotos sintéticas.
- **IA2-D5 — Fotos que se quedan en la bandeja.** Recomiendo que se puedan descartar (borrado real del archivo, con historial) y que la bandeja muestre cuántas quedan pendientes en el encabezado de Ejecución.

### Pasos

1. **Migración `0017`** (en `erp` y `erp_test`; Supabase se aplica aparte con su aprobación):
   - `photo_batches` (lote): proyecto, evento, indicaciones, estado (`pending`, `processing`, `processed`, `error`), proveedor, modelo, versión de prompt, respuesta original JSONB, error, uso de tokens, creado por y fechas.
   - `photo_inbox` (foto en bandeja): lote, clave de almacenamiento (carpeta `evidencias/bandeja/…`), nombre, tipo, tamaño, sha256, ítem propuesto, confianza y motivo, y `evidence_id` cuando se guarda en un ítem. Trigger: el ítem propuesto debe ser del mismo proyecto y evento.
   - Permisos `erp_app_all` y RLS como el resto de tablas.
2. **Repositorios en `@erp/db`:** crear lote, registrar foto, listar bandeja, guardar propuesta, mover a `item_evidences` (reutiliza la misma clave, sin copiar el archivo; rechaza duplicados por hash como hoy) y descartar.
3. **Contrato y prompt versionados:** `domain/evidence-placement/contract.ts` (esquema `evidence-placement-v1`, validación con referencias que solo pueden ser ítems de la lista enviada) y `prompts/evidencias-ubicacion-v1`. El contenido de las fotos y las indicaciones se tratan como datos.
4. **Interfaz común de IA:** método opcional `placeImages` en `AiProviderAdapter` y capacidad `imageInput`. Si el adaptador no lo implementa, error controlado `unsupported` (no se degrada en silencio). El adaptador de la etapa C implementará los dos métodos.
5. **Servicio y orquestador** (`server/services/evidence-placement.ts`, mismo patrón que la extracción del TDR): tandas, reintentos acotados, idempotencia por lote (doble clic), estado consultable.
6. **Acciones de servidor** con `authorize` y `audit_log`: subir a la bandeja, ubicar con IA, asignar a mano, guardar en ítems, descartar. Permiso nuevo `evidence.batch` (según IA2-D2) y la prueba de cobertura actualizada.
7. **Pantalla** del lote: cargador múltiple con «Tomar foto», indicaciones, cuadrícula de miniaturas con propuesta en violeta, lista de ítems para cambiarla, casillas y «Guardar en sus ítems». Botón y contador en Ejecución. Pensada para el celular.
8. **Pruebas:** contrato (referencia inexistente, foto repetida, JSON inválido), servicio con un adaptador simulado (respuesta válida, incompleta, rechazo, timeout, doble clic, adaptador sin `placeImages`), permisos (campo solo con sus ítems), guardar con duplicados, migración en `erp_test`. Verificación en el navegador con la ubicación manual.

### Datos, dependencias e infraestructura

- Migración nueva `0017` (dos tablas, sin cambios en las existentes). Volcado previo de la base local, como siempre.
- Sin dependencias nuevas: `sharp` ya está aprobado e instalado.
- Supabase: aplicar `0017` y `db:supabase:setup --grants` solo cuando lo apruebes, al publicar.

### Criterios de aceptación

- Se suben 30 fotos de una vez a la bandeja de un evento y se ubican a mano; aparecen en sus ítems, en el contador de Ejecución y en el informe.
- Sin IA, «Ubicar con IA» explica qué falta; con un adaptador simulado en pruebas, la propuesta aparece en violeta y nada se guarda en un ítem sin «Guardar en sus ítems».
- El empleado de campo no puede ubicar una foto en un ítem ajeno (comprobado en el servidor).

### Riesgos

- **Precisión:** muchas fotos de montaje se parecen (una tarima, un toldo); por eso la revisión humana y las indicaciones del usuario. Se medirá cuando haya IA, con fotos autorizadas.
- **Coste:** cada lote envía imágenes y la lista de ítems; las tandas y la reducción de tamaño lo acotan. Se registrará el uso de tokens por lote.
- **Netlify:** el procesamiento corre en segundo plano en el servidor, como la extracción del TDR (R-D7); publicado puede chocar con el límite de duración de las funciones. Se revisa junto con el adaptador.
- **Bandeja olvidada:** fotos que nunca se ubican ocupan espacio; el contador en Ejecución lo hace visible.

---

## Tarea propuesta: crear actividades y controles previos (parte O1, 2026-11-30)

| Campo | Valor |
| --- | --- |
| Estado | **Completado el 2026-11-30** (aprobado con O-D1…O-D6). `0016` en Supabase; falta commit y publicación |
| Objetivo | Que un proyecto real (Graduaciones UNEMI) tenga su cronograma y su checklist previo **creados desde la aplicación**: alta, edición y baja de actividades en Planificación › Actividades, y de controles previos en Ejecución › «Checklist previo al evento» |
| Fuera de alcance | Tareas con varios responsables, avisos y vencimientos automáticos (Fase 4), plantillas guardadas entre proyectos, arrastrar barras en el cronograma |

### Resultado (2026-11-30)

- **Base:** `0016_eventos_actividades_controles.sql` en `erp_test` y `erp` (respaldo previo en `dumps/local-antes-0016/`). `@erp/db`: `schedule-edits.ts` (`createActivity`, `updateActivityDetails`, `deleteActivity`, `getActivity`; `createPreEventCheck`, `updatePreEventCheck`, `deletePreEventCheck`, `movePreEventCheck`, `copyPreEventChecks`; `ScheduleRuleError`). `listActivities` y `listPreEventChecks` aceptan el evento.
- **Servidor:** permiso `checks.manage` (solo superusuario), esquemas `activityFormSchema`, `checkFormSchema` (fecha límite en hora de Guayaquil), `checkMoveSchema` y `checkCopySchema`; acciones en `server/actions/schedule.ts` con `authorize(…, { projectId })` y `audit` en la misma transacción. Los mensajes de cada regla están en `errors.ts`.
- **Pantallas:** Planificación muestra «＋ Actividad» (en Cronograma y Actividades), ✎ y ✕ por actividad y el evento de cada una; las páginas `planificacion/actividades/nueva` y `[id]/editar` tienen el selector de ítems con buscador y «Agregar los N encontrados». En Ejecución, el checklist previo tiene alta rápida, ✎ (página `ejecucion/controles/[id]/editar`), ↑ ↓, ✕ y «Copiar controles de» otro evento. Todo se filtra por la pestaña de evento.
- **Corrección de paso:** la tabla de Actividades tenía la columna «Estado» sin celdas (la celda se había quitado en `29c0929`). Se quitó el encabezado para que las columnas cuadren. El estado sigue en la base y colorea el cronograma.
- **Pruebas:** `@erp/db` 139 (7 nuevas en `schedule-edits.test.ts`: alta, filtro por evento, edición, versión, reglas, ciclos, borrado con dependencia, orden, copia y trigger de la base). `web` 182 (esquemas nuevos y permiso). Typecheck, lint de `src` (sin errores; 2 avisos previos en `inline.tsx`) y build.
- **Verificado en `web-verificacion`** con Graduaciones UNEMI: actividad en Quito con 11 ítems; hito de todo el proyecto que depende de ella; Cuenca muestra solo la de todo el proyecto; cronograma; edición pasando la actividad a Cuenca (los ítems de Quito se quitan); borrado rechazado por la dependencia y luego borrado de ambas. Controles: alta con fecha y hora, orden con ↑, copia de Quito a Cuenca (2 controles, pendientes), edición y borrado. A 375 px no se desborda. El empleado de campo no ve los botones y la página de alta lo devuelve a su inicio. Los datos de prueba se borraron; quedan sus entradas en `audit_log`.
- **Supabase (pedido del usuario, 2026-11-30):** `pnpm db:migrate:supabase` aplicó `0016` tras su respaldo automático (`dumps/antes-de-migrar/2026-11-30_1415/`, primera prueba real de S8-6); `db:supabase:setup --grants` (25 tablas, RLS activo). Comprobado como `erp_app` en una transacción revertida: columnas `event_id`, alta de un control con evento y rechazo (23514) de un evento de otro proyecto. Producción tenía 0 actividades y 0 controles. El código publicado anterior sigue funcionando (las columnas son opcionales); las pantallas nuevas llegan al publicar.
- **Sin probar:** el rechazo del servidor llamando a la acción directamente como empleado de campo (lo cubren `authorize` y la prueba de cobertura). Reordenar cambia la versión del control, así que quien tenga la pantalla abierta debe recargar antes de marcar el resultado.

### Qué hay hoy (antes de O1)

- Tablas de `0007`: `activities` (nombre, responsable o «equipo completo», inicio y fin, hito, estado, dependencia de otra actividad, orden, notas, versión), `activity_items` (ítems de la matriz vinculados) y `pre_event_checks` (descripción, responsable, fecha límite, resultado, orden, versión).
- Pantallas: Planificación › Cronograma (Gantt) y › Actividades (tabla donde solo se cambian responsable y estado, `schedule.write`, solo superusuario); Ejecución › Checklist previo (solo el resultado, `checks.update`: superusuario y el campo en los controles a su cargo). **No hay forma de crear, editar ni borrar** (solo existen los de la demostración).
- Ninguna de las dos tablas tiene evento: en Graduaciones UNEMI (Quito, Cuenca y Guayaquil) las pestañas de evento no las filtran.

### Decisiones que necesito (con recomendación)

| ID | Decisión | Recomendación | Alternativa |
| --- | --- | --- | --- |
| O-D1 | Quién crea, edita y borra | **Solo el superusuario**: `schedule.write` para actividades y un permiso nuevo `checks.manage` para controles. El empleado de campo sigue marcando el resultado de sus controles y viendo las actividades de sus ítems | Que el empleado de campo también cree controles en los eventos donde tiene ítems |
| O-D2 | Actividades y controles por evento | **Migración `0016`:** `event_id` opcional en `activities` y `pre_event_checks` (un trigger exige que el evento sea del mismo proyecto, como en `tdr_items`). Las pantallas muestran los de la pestaña elegida más los de «todo el proyecto» (sin evento) | Sin migración: todo es del proyecto y las pestañas no filtran |
| O-D3 | Borrar | **Borrado real**, guardando en `audit_log` todos los valores borrados. Una actividad de la que depende otra no se borra hasta quitar la dependencia | Archivar (columna nueva) en lugar de borrar |
| O-D4 | Vincular ítems a una actividad | **Lista de los ítems del evento con buscador** y un botón «agregar todo el producto» (los subproductos de un ítem del TDR), igual que «Productos por pagar». Opcional: una actividad de equipo completo no lleva ítems | Sin vínculo con ítems por ahora |
| O-D5 | Copiar entre eventos | **«Copiar controles de otro evento»** en el checklist previo (copia descripción, responsable y orden; el resultado vuelve a «pendiente» y la fecha queda vacía), porque las tres ceremonias repiten casi la misma lista | Sin copia: se escribe cada lista a mano |
| O-D6 | Fecha límite del control | **Fecha y hora opcionales**, en hora de Guayaquil | Solo fecha |

### Pasos

| # | Paso | Verificación |
| --- | --- | --- |
| O1-1 | Migración `0016_eventos_actividades_controles` (según O-D2): `activities.event_id` y `pre_event_checks.event_id` opcionales, índices y trigger de mismo proyecto. Respaldo previo de `erp`; se aplica en `erp` y `erp_test` | `db:status`; pruebas de esquema (evento de otro proyecto rechazado) |
| O1-2 | Repositorios (`@erp/db`): `createActivity`, `updateActivityDetails` (con versión), `setActivityItems`, `deleteActivity`; `createPreEventCheck`, `updatePreEventCheck`, `deletePreEventCheck`, `movePreEventCheck` (↑ ↓) y `copyPreEventChecks`. Reglas: fin ≥ inicio; un hito dura un día; responsable activo o «equipo completo» (no ambos); dependencia del mismo proyecto y sin ciclos; ítems de la matriz confirmada del proyecto (y del evento, si la actividad tiene evento). `listActivities` y `listPreEventChecks` filtran por evento | Pruebas de cada regla y de los rechazos |
| O1-3 | Acciones de servidor con `authorize('schedule.write' / 'checks.manage', { projectId })`, validación con zod y `audit(tx, …)` en la misma transacción (`activity.create/update/delete`, `pre_event_check.create/update/delete/copy`). Permiso nuevo `checks.manage` en `permissions.ts` | Prueba de cobertura de `authorize`; pruebas de permisos por rol |
| O1-4 | **Planificación › Actividades:** botón «＋ Actividad» y página `planificacion/actividades/nueva` / `[id]/editar` con nombre, evento (fijo en la pestaña actual o «todo el proyecto»), inicio, fin, hito, responsable o equipo completo, depende de, ítems vinculados (O-D4) y notas; «Eliminar» con confirmación. La tabla y el cronograma filtran por la pestaña de evento | Recorrido en `web-verificacion`, también a 375 px |
| O1-5 | **Ejecución › Checklist previo:** alta rápida al pie de la tarjeta (descripción, responsable, fecha y hora límite), editar con ✎, ↑ ↓ para ordenar, ✕ para eliminar y «Copiar controles de otro evento» (O-D5). Filtrado por la pestaña de evento. El empleado de campo sigue viendo solo los suyos y sin estos botones | Recorrido como superusuario y como empleado de campo |
| O1-6 | `AGENTS.md` §2 y §7 (`0016`, `checks.manage`), `MEMORY.md`, este plan. Typecheck, lint de `src`, pruebas de `db` y `web`, build | Todo en verde |
| O1-7 | **Supabase (aprobación aparte):** `pnpm db:migrate:supabase` (ahora hace solo el respaldo previo), commit y publicación | `db:status:supabase`; crear una actividad y un control en producción |

### Datos, dependencias e infraestructura

- Sin dependencias nuevas. Una migración nueva no destructiva (`0016`, solo agrega columnas opcionales); no cambia datos.
- Sin tablas nuevas: RLS y la política `erp_app_all` siguen valiendo.
- En Supabase, solo con la aprobación de O1-7.

### Riesgos

- Elegir ítems entre 187 por evento en el celular es incómodo: por eso el buscador y «agregar todo el producto». El alta de actividades se piensa sobre todo para computadora.
- Borrar con historial: lo borrado solo se recupera a mano desde `audit_log` o desde un respaldo.
- Las actividades de la demostración (proyecto 1, sin eventos) quedan como «todo el proyecto» y se siguen viendo igual.

---

## Tarea propuesta: respaldos de Supabase (parte S8, 2026-11-30)

| Campo | Valor |
| --- | --- |
| Estado | **Aprobado el 2026-11-30** («déjemelo listo para que cuando tenga acceso pueda solamente ejecutarlo»; «las copias serán una semana»). Decisiones: S8-D1 sin respuesta (no bloquea); S8-D2 este equipo con el Programador de tareas, **semanal**; S8-D3 la carpeta la elige el usuario cuando tenga acceso (`--dir` o `BACKUP_DIR`); S8-D4, S8-D6 según lo recomendado; S8-D5 ajustada a copias semanales: **8 semanales y 12 mensuales** (la primera de cada mes) |
| Medido (S8-0) | Esquema `erp` en Supabase: ~2,4 MB; Storage: 3 archivos (~0,4 MB); 8 usuarios de Auth. `postgres` lee `storage.objects` y `auth.users`. Local: `grupo_cave` no puede crear bases y no existe el rol `erp_app` |
| Objetivo | Poder recuperar la base (`erp`) y los archivos (buckets `tdr` y `evidencias`) de producción ante un error humano, un fallo de Supabase o la pérdida de la cuenta, con una copia que viva **fuera de Supabase** y una restauración **probada** |
| Fuera de alcance | Un segundo proyecto de Supabase como entorno de pruebas; RLS por usuario; la operación sin conexión |

### Resultado (2026-11-30)

- **Listo para ejecutar:** `pnpm backup --dir="RUTA"` (`packages/db/scripts/backup/`: `backup.ts`, `database.ts`, `files.ts`, `lib.ts`), `pnpm db:restore:check`, `scripts/respaldos/registrar-tarea.ps1` (tarea semanal, domingo 23:00 por omisión) y `ejecutar-respaldo.ps1` (la llama la tarea; avisa en pantalla si falla). Guía: `docs/RESPALDOS.md`. `.env.example` y `AGENTS.md` §9–10 actualizados. Sin dependencias nuevas ni migraciones.
- **Cómo:** `pg_dump` 18.4 en formato custom del esquema `erp`, con TLS `verify-full`, contraseña en `PGPASSWORD` y la **misma instantánea** (`pg_export_snapshot`) para el volcado, los conteos y la lista de usuarios de Auth. Los archivos se listan con `storage.objects`, se descargan por la API de Storage y se verifican con el sha256 de la base. La copia es incremental y nunca borra. Una copia fallida no deja carpeta.
- **Respaldo antes de migrar (S8-6):** `db:migrate:supabase` guarda el volcado en `BACKUP_DIR/antes-de-migrar/` o, sin `BACKUP_DIR`, en `dumps/antes-de-migrar/`. **Probado el 2026-11-30** al aplicar `0016` (volcado de 312 KB en `dumps/antes-de-migrar/2026-11-30_1415/`).
- **Probado:** copia real de producción en `dumps/respaldo-prueba/` (ignorado por Git): 26 tablas, 15 migraciones, volcado de 312 KB y 3 archivos verificados. La segunda copia no descargó nada. Funciona con `ejecutar-respaldo.ps1` y con una carpeta con espacios en el nombre. `pg_restore --list` lee el volcado (390 entradas). Pruebas: 8 nuevas en `tests/backup.test.ts` (nombre, retención, rutas y filtro de políticas) y 132 de `@erp/db` en total; typecheck.
- **Pendiente del usuario:** (1) tener la carpeta, hacer la primera copia y registrar la tarea; (2) crear una sola vez `erp_restauracion` en pgAdmin y correr `pnpm db:restore:check`: la restauración completa **no se pudo probar** porque `grupo_cave` no puede crear bases; (3) responder S8-D1 (plan de Supabase); (4) guardar los secretos en el gestor de contraseñas.
- **Sin probar:** que el aviso en pantalla aparezca de verdad desde la tarea programada, y que la tarea corra con el equipo recién encendido.

### Qué hay hoy (antes de S8)

- Supabase (`pwgnnqynbfppcmtekizi`, PG 17.12) con el esquema `erp` (`0001`–`0015`), Supabase Auth con usuarios reales y los buckets privados `tdr` y `evidencias`.
- No hay respaldo propio. Los volcados de `dumps/` son de la base **local** y se hicieron a mano antes de cada migración.
- Este equipo tiene `pg_dump`/`pg_restore` 18.4. Sirven para un servidor 17 (un `pg_dump` más nuevo lee servidores anteriores) y no requieren instalar nada.
- `@supabase/supabase-js` ya es una dependencia: alcanza para listar y descargar los archivos de Storage.

### Por qué no basta con lo que da Supabase

- El plan gratuito **no** tiene respaldos descargables. El plan Pro tiene respaldos diarios con 7 días de retención (la recuperación a un instante, PITR, es un complemento de pago aparte). Hay que confirmar las condiciones vigentes en su panel antes de decidir.
- Los respaldos de Supabase **no incluyen los archivos de Storage** (fotos, comprobantes y PDF): solo la base.
- Si se pierde el acceso a la cuenta o se borra el proyecto, sus respaldos se pierden con él. El plan de implementación pide además «una copia que se descargue fuera de Supabase una vez por semana».

### Decisiones que necesito (con recomendación)

| ID | Decisión | Recomendación | Alternativa |
| --- | --- | --- | --- |
| S8-D1 | Plan de Supabase | **Pro** (respaldos diarios de 7 días a cargo de Supabase), más nuestra copia propia. Lo contrata el usuario. Primero me dices qué plan tiene hoy (Project Settings › Billing) y qué muestra Database › Backups | Seguir con el gratuito y depender solo de nuestra copia propia |
| S8-D2 | Dónde corre la copia automática | **En este equipo, con el Programador de tareas de Windows**, todos los días a las 23:00 y «lo antes posible» si el equipo estuvo apagado. No saca credenciales de producción del equipo | GitHub Actions programado: no depende de que el equipo esté encendido, pero exige guardar la clave de la base y la de servicio de Supabase en GitHub, y los volcados (con datos de clientes) quedarían como artefactos en GitHub |
| S8-D3 | Dónde queda la copia fuera de Supabase | **Una carpeta sincronizada con el almacenamiento en la nube de la empresa** (OneDrive o Google Drive, cuenta de la empresa y no personal), en la variable `BACKUP_DIR`. Así hay copia en este equipo y en la nube | Solo en este equipo (si se daña el disco, se pierde todo); disco externo (exige conectarlo a mano) |
| S8-D4 | Usuarios de Supabase Auth | **Guardar solo la lista** (id, correo y fechas, sin contraseñas cifradas) en el manifiesto del respaldo. Ante una pérdida total, se recrean con contraseña temporal y se vuelven a enlazar por `auth_subject` | Volcar `auth.users` completo, con los hash de contraseñas: la recuperación es más simple, pero el respaldo se vuelve mucho más sensible |
| S8-D5 | Retención | **14 copias diarias, 8 semanales (domingos) y 12 mensuales** de la base. Los archivos se copian de forma incremental y un archivo borrado en Supabase **se conserva** en el respaldo. El script solo borra copias viejas que él mismo creó dentro de `BACKUP_DIR` | Conservar todo (crece sin límite) |
| S8-D6 | Cifrado de la copia | **Sin cifrado propio por ahora**, con la carpeta compartida solo con quien debe acceder (los datos son de clientes y de personas). Más adelante se puede cifrar con 7-Zip (AES-256) si está instalado | Cifrar desde el inicio (exige guardar la clave en el gestor de contraseñas; si se pierde, el respaldo no sirve) |

### Pasos

| # | Paso | Verificación |
| --- | --- | --- |
| S8-0 | **Comprobación de solo lectura:** plan y respaldos de Supabase (lo mira el usuario en el panel), tamaño del esquema `erp` y de cada bucket, y conexión de `pg_dump` 18.4 con el servidor 17.12 por el pooler con verificación TLS (`sslmode=verify-full` con la CA de Supabase) | Informe con tamaños y tiempo estimado de cada copia |
| S8-1 | **Respaldo de la base:** script `packages/db/scripts/backup-supabase.ts` (`pnpm db:backup:supabase`). Lanza `pg_dump` desde Node con `PGPASSWORD` y `-w` (ver `MEMORY.md`), formato `custom`, solo el esquema `erp` (`-n erp`, `--no-owner --no-privileges`), con la conexión de administración de `SUPABASE_DATABASE_URL`, que es de solo lectura para este uso. Escribe `BACKUP_DIR/base/AAAA-MM-DD_HHmm/erp.dump` y `manifiesto.json`: fecha, versión del servidor, migraciones aplicadas, filas por tabla, sha256 del volcado y lista de usuarios de Auth (S8-D4). Nunca muestra ni guarda la contraseña | Copia completa; `pg_restore --list` la lee sin errores |
| S8-2 | **Respaldo de archivos:** script `apps/web/scripts/backup-storage.ts` (`pnpm db:backup:storage`) con la clave de servicio, solo en el servidor. Recorre `tdr` y `evidencias` (incluida la carpeta `comprobantes/`), descarga lo nuevo a `BACKUP_DIR/archivos/<bucket>/…` y comprueba el sha256 de cada archivo contra `tdr_documents`, `item_evidences` e `item_payment_receipts`. Informa los archivos sin registro y los registros sin archivo, sin corregir nada | Primera copia completa; una segunda ejecución no descarga nada nuevo |
| S8-3 | **Un solo comando y retención:** `pnpm backup` ejecuta S8-1 y S8-2, aplica la retención (S8-D5), escribe un registro en `BACKUP_DIR/registro.log` y termina con un código de error si algo falló | Ejecución manual correcta |
| S8-4 | **Programación:** script `scripts/backup/registrar-tarea.ps1` que crea la tarea diaria en el Programador de tareas de Windows (S8-D2). Lo ejecuta el usuario, porque cambia la configuración del sistema. Si una copia falla, se avisa con una notificación de Windows | La tarea corre sola una noche y deja su registro |
| S8-5 | **Restauración de prueba:** script `pnpm db:restore:check <carpeta>` que restaura el volcado en una base **local nueva** (`erp_restauracion`, que se reemplaza en cada prueba; nunca `erp` ni Supabase), compara las filas por tabla con el manifiesto, comprueba que el trigger de `audit_log` sigue activo y verifica el sha256 de una muestra de archivos. Después se levanta la aplicación contra esa base y se abre Graduaciones UNEMI | Conteos iguales al manifiesto; la matriz y una foto se ven en la app restaurada |
| S8-6 | **Respaldo antes de migrar:** `pnpm db:migrate:supabase` exige un respaldo de la base de menos de una hora o lo crea antes de aplicar. Es la red de seguridad de cada cambio de esquema en producción | Probado con `--status` (sin aplicar migraciones) |
| S8-7 | **Documento `docs/RESPALDOS.md`:** qué se respalda, dónde, cada cuánto y quién lo revisa, y cómo restaurar en tres casos: (a) un dato o una foto borrados por error, (b) volver atrás una migración, (c) pérdida total del proyecto (proyecto nuevo de Supabase, migraciones, volcado, archivos, usuarios de Auth y variables de Netlify). Incluye la lista de secretos que deben estar en el gestor de contraseñas, que lo mantiene el usuario. Actualizar `.env.example` (`BACKUP_DIR`), `AGENTS.md` §9–10 y `MEMORY.md` | Lo revisa el usuario |

### Datos, dependencias e infraestructura

- **Sin dependencias nuevas** (`pg_dump` y `pg_restore` ya están instalados; `@supabase/supabase-js` ya está en el proyecto) y **sin migraciones**.
- Contra Supabase solo hay **lecturas** (volcado y descarga). No se cambia nada en producción.
- En local se crea la base `erp_restauracion` (S8-5), que se reemplaza en cada prueba. Es la única operación destructiva del plan, y solo sobre esa base de prueba.
- Variable nueva `BACKUP_DIR` en `.env` (la escribe el usuario). La tarea programada la crea el usuario con el script de S8-4.

### Criterios de aceptación

1. Una copia nocturna automática de la base y de los archivos, fuera de Supabase, con su registro.
2. Una restauración de prueba completa en local con los mismos conteos que el manifiesto y una foto recuperada y verificada.
3. `docs/RESPALDOS.md` revisado por el usuario.
4. Pruebas unitarias de la retención (qué copias se conservan) y del manifiesto; typecheck y lint.

### Riesgos

- **El equipo apagado:** si no se enciende, no hay copia. El registro y la notificación de fallo lo hacen visible; GitHub Actions (S8-D2) es la alternativa si pasa a menudo.
- **Datos sensibles fuera de Supabase:** los volcados tienen nombres, correos, RUC y montos. Por eso, carpeta de la empresa con acceso restringido (S8-D3 y S8-D6) y nunca dentro del repositorio (`dumps/` y `*.dump` ya están en `.gitignore`).
- **Tiempo y espacio:** las fotos crecen rápido (cientos por evento). Por eso la copia es incremental; S8-0 mide el tamaño real.
- **Usuarios de Auth:** con S8-D4 recomendado, tras una pérdida total cada persona recibe una contraseña temporal nueva.
- **Diferencia de versiones:** volcado hecho con `pg_dump` 18 sobre un servidor 17. Se restaura con `pg_restore` 18 en local; para volver a Supabase se usa el mismo cliente. Se prueba en S8-5.

---

## Revisiones y pruebas pendientes

**Del usuario:**

- Decisiones G-1…G-8 de Graduaciones UNEMI (eventos, niveles de la matriz, costos y anticipos del Excel, estado operativo, proveedores tal como están escritos, responsables de Cuenca en la observación, matriz desde Excel). Proveedores posiblemente duplicados: «MONICA»/«MONICA ALBAN» y «DIEGO»/«DIEGO CHILIQUINGA».
- Etapa D (matriz editable): desviaciones aceptadas al implementar. Por ejemplo, la ficha propuesta se aplica con todas las casillas marcadas por defecto.

**Sin comprobar todavía:**

- «Generar informe» de Ejecución con muchas fotos y en Netlify (límite de respuesta de unos 6 MB); de ser necesario, generarlo en segundo plano.
- «Tomar foto» y la subida de fotos y comprobantes desde un celular real contra Supabase Storage.
- Varios usuarios trabajando a la vez sobre los 593 ítems.
- La subida del PDF de un TDR pasa por el servidor y en Netlify chocaría con el límite de tamaño (no urgente mientras no haya IA).
- `pnpm lint` falla por `apps/web/.netlify/` (salida generada): excluirla de ESLint.

---

## Tarea bloqueada: adaptador de IA (etapa C, subfase 1.3)

| Campo | Valor |
| --- | --- |
| Estado | **Adaptador listo (2026-12-01).** Anthropic con `claude-sonnet-5-5`; espera saldo en la cuenta para la primera prueba real (PDF sintético) |
| Bloqueo | Saldo de la cuenta de Anthropic; autorización para TDR y fotos reales (IA-A2) |

- **R-D6:** Anthropic (`@anthropic-ai/sdk`), OpenAI (`openai`) o Google (`@google/genai`). Antes de integrarlo se verifican en la documentación vigente la entrada PDF nativa, la salida estructurada y los límites. La clave la escribe el usuario en `.env`; enviar TDR reales requiere su autorización (si no, solo PDF sintéticos).
- **R-D7:** el procesamiento corre dentro del servidor; antes de usarlo publicado se revisan los límites de duración de Netlify (posible trabajo en segundo plano).
- **Pasos:** instalar el SDK aprobado; adaptador en `apps/web/src/integrations/ai/` registrado en `registry.ts`; pruebas con mock (respuesta válida, JSON inválido, incompleta, rechazada, vacía, timeout, doble clic); una prueba real solo con un PDF sintético o autorizado, con informe de tokens y duración.
- **Riesgos:** coste y privacidad de las llamadas; PDF extensos que superen los límites del modelo (error controlado; dividir documentos requiere aprobación aparte, `AGENTS.md` §8); la importación de la propuesta solo se probó con una propuesta simulada.

### Adaptador de Anthropic (2026-12-01, **completado**; aprobado por el usuario el 2026-12-01 con `claude-sonnet-5-5`)

El usuario eligió **Anthropic** (R-D6) y puso `ANTHROPIC_API_KEY` y `AI_PROVIDER=anthropic` en `.env`; la cuenta aún no tiene saldo. Objetivo: que todo funcione en cuanto se recargue, sin tocar código.

- **Dependencia:** `@anthropic-ai/sdk` (SDK oficial) en `apps/web`. Única dependencia nueva.
- **Archivos:** `integrations/ai/anthropic.ts` (nuevo), `anthropic.test.ts` (nuevo, con cliente simulado), `registry.ts` (registrar `anthropic`), `.env.example` (modelo sugerido).
- **`extract`:** PDF como bloque `document` en base64, `system` y `user` del prompt versionado, salida estructurada con `output_config.format` (JSON Schema `tdr-v1`, ya compatible: solo type, properties, required, additionalProperties, items, enum), en streaming con `finalMessage()` y `max_tokens` amplio (las matrices son largas), `signal` para el tiempo máximo. Reintentos del SDK en 0: los reintentos los controla el orquestador.
- **`placeImages`:** imágenes JPEG en base64, cada una precedida de su referencia, con el esquema `evidence-placement-v1`. `imageInput: true`.
- **Capacidades:** `pdfInput`, `structuredOutput`, `imageInput` = sí; `maxPdfBytes` ≈ 32 MB (límite de la petición; el PDF va en base64, por eso se deja margen: 22 MB).
- **Errores (tipos del SDK, sin comparar textos):** 429, 5xx, 529 y conexión → `transient` (con `retry-after`); 401, 403, 404, 400 → `permanent`, salvo 400 por documento o contexto demasiado grande → `context_limit`; **saldo insuficiente** (400 de facturación) → `permanent` con el mensaje de la clave y el modelo; `stop_reason: refusal` → `refusal`; `max_tokens` → `incomplete`; texto no JSON → `invalid_output`; aborto → `timeout`.
- **Uso:** guarda `request-id`, id del mensaje y tokens de entrada y salida.
- **Configuración (decisión IA-A1):** `AI_MODEL` en `.env`. Recomendado `claude-opus-5-5` (el más capaz de uso general, US$ 4 / 20 por millón de tokens de entrada / salida). Alternativa más barata: `claude-sonnet-5-5` (US$ 2 / 10). Se puede cambiar en cualquier momento sin tocar código.
- **Pruebas sin coste:** respuesta válida, JSON inválido, cortada, rechazo, 401, 429 con espera, saldo insuficiente, aborto, imágenes; `pnpm test`, `typecheck`, `lint`, `build`. Con la clave sin saldo se puede hacer **una** llamada real que debe devolver el error controlado de saldo (sin coste). La primera prueba con saldo, solo con un PDF sintético o autorizado (IA-A2).
- **Resultado:** `integrations/ai/anthropic.ts` (+ 9 pruebas), registrado en `registry.ts`; `@anthropic-ai/sdk` 1.15.0. Streaming, salida estructurada, sin reintentos del SDK y sin respaldo a otro modelo (el modelo registrado es el que respondió). Mensaje `permanent` ahora menciona el saldo. `typecheck`, `test` (210), `build` correctos; lint sin errores nuevos. Llamada real mínima: la API aceptó la clave y respondió 400 «saldo insuficiente» (llega como `invalid_request_error`, no `billing_error`; se muestra como `permanent`, cuyo mensaje ya cita el saldo).
- **Prueba real (2026-12-02, saldo de US$ 20, datos 100 % ficticios, sin base de datos: servicio con dependencias en memoria):**
  - Fotos: 4 dibujos (sillas, pantalla, micrófono, paisaje) → 3 ubicadas con confianza alta y el paisaje sin ítem. 4 753 tokens, 3,7 s, ≈ US$ 0,01.
  - TDR: **rechazado con 400**: la salida estructurada de Anthropic admite como máximo **16 campos con unión de tipos** (nullable) y `tdr-v1` tiene 17. Probado fuera del proyecto: escribiendo `incluye_iva` como `{"enum": [true, false, null]}` (equivalente exacto de `boolean | null`) la extracción funcionó: 8 ítems, ficha completa y válida contra zod, 10 091 tokens, 14 s, ≈ US$ 0,04. Excluyó el requisito de experiencia y la forma de pago; marcó la contradicción de micrófonos (3 vs 4) con `cant` null. Detalle: usó `subproducto` para la ciudad en las sillas.
  - **Decisión IA-A3 (pendiente):** cambiar en `domain/tdr-extraction/contract.ts` solo la representación JSON Schema de `incluye_iva` (zod y el contrato no cambian, `tdr-v1` se mantiene) y añadir una prueba que limite a 16 los campos con unión. Queda en el límite: un campo nullable nuevo exigiría subir `schema_version` y rediseñar.
- **Fuera de este paso:** usarlo publicado en Netlify (R-D7: una extracción larga puede superar el tiempo máximo de sus funciones; se revisa aparte) y enviar TDR o fotos reales (IA-A2: autorización del usuario).

---

## Brechas frente al plan de implementación de 16 semanas (referencia, 2026-11-30)

Comparado con «CAVE ERP — plan de implementación» (fuera del repositorio). Cada punto requiere su propio plan; no es una autorización.

- **Fase A:** selector y pantalla de empresas (solo Grupo CAVE cargada; falta BISA), catálogo maestro de ítems con histórico de precios, garantías y obligaciones, y RLS por usuario.
- **Fase B:** versiones y adendas del requerimiento, cronograma (crear actividades) y vista del cliente.
- **Fase C:** histórico de precios por proveedor, solicitud de cotización, portal del proveedor, cuadro comparativo editable, contrato generado y link de pago.
- **Fase D:** operación sin señal (Fase 8 de `AGENTS.md`), tablero de cierre y alta de controles previos.
- **Fase E (Finanzas):** sin empezar.
- **Fase F (IA):** adaptador, lectura de facturas, informe de cumplimiento con el formato de cada institución y alertas.
- **Entorno:** respaldos (S8, en curso) y un segundo ambiente de pruebas en Supabase (hoy el local hace de pruebas, S-D2).
