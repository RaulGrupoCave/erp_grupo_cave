# MEMORY.md — erp_v1

## 1. Estado actual
- **Proyecto «Graduaciones UNEMI» cargado en `erp` el 2026-11-27** (migración `0011` en `erp` y `erp_test`): 3 eventos (Quito, Cuenca, Guayaquil), 593 ítems desde Excel, matriz por evento, estado operativo, responsable en bloque y fotos desde celular. Espera la revisión del usuario (decisiones G-1…G-8 de PLAN.md); sin commit (último commit del usuario: `8b833e2`; la etapa D tampoco está en un commit).
- **Parte R (2026-11-29, local, sin commit):** Requerimiento por evento sin Saldo/Estado operativo/Fotos y «Descargar PDF» por alcance (pdfkit aprobado; `server/pdf/`, `/api/proyectos/[id]/matriz`); R2: proveedor elegible por ítem (`SupplierSelect`, acción `updateItemPlan`), y el PDF muestra el proveedor asignado; R3: P. unit y Subtotal editables (`PriceCells`; P. unit recalcula Subtotal = P. unit × cant × días en `saveItemPlan`), y contabilidad tiene `items.plan_cost` (decisión del usuario). P1: Planificación con Días y sin Contrato (el dato sigue en la base, sin pantalla). El usuario seguirá pidiendo cambios a esta pantalla; los proyectos de prueba («Prueba 1» de demostración, «PRUEBA etapa D») no cuentan, solo Graduaciones UNEMI (aún sin responsables: ningún empleado de campo lo ve). `erp` tiene 18 usuarios de ejemplo.
- **Partes AB1 y AB2 (2026-11-29, local; AB2 sin commit):** Abastecimiento con pagos primero y matriz de solo lectura («Comprobante» por ítem, `0014`; «Link de pago» vacío; un ítem sin pagos sale de la orden). AB2: pago en un paso (`payment-form.tsx`: orden existente o nueva, lista «Productos por pagar» siempre visible, Costo = subtotal de Requerimiento vía `plannedLineCosts`, monto = suma de «A pagar»); cada anticipo es un pago aparte y el ítem sigue elegible hasta pagarse; comprobantes con `EvidenceUploader kind="receipt"` en `abastecimiento/comprobantes/[itemId]`. Un ítem sigue en una sola orden.
- **Parte E1 (2026-11-29, local, sin commit):** «Generar informe» en Ejecución: PDF por evento con la tabla sin Proveedor ni costos, «Estado de pago» (solo `procurement.read`, también en el checklist) y las fotos apiladas en la última columna (`server/pdf/execution-report*.ts`, `report-images.ts` con `sharp` aprobado, `/api/proyectos/[id]/informe-ejecucion`). Falta medirlo con muchas fotos y en Netlify (límite de respuesta ~6 MB).
- **Parte M1 (2026-11-30, local, sin commit):** varios responsables por ítem (`0015` en `erp` y `erp_test`; `addItemResponsible`/`removeItemResponsible`, `workers` en `MatrixItem`/`DraftItem`, `ResponsibleSelect` con ✕ y «+ Añadir»). En Supabase ya están `0015` y «todo a todos» (`pnpm db:assign:all --target=supabase --apply`: 4 trabajadores × 593 ítems). **Falta publicar el código nuevo:** el anterior repite cada ítem por responsable.
- **Supabase (parte S) en progreso:** proyecto `pwgnnqynbfppcmtekizi` (PG 17.12, pooler `aws-2-us-east-1`) con esquema `erp` (`0001`–`0013`), rol `erp_app`, RLS, buckets `tdr`/`evidencias` y Graduaciones UNEMI cargado (sin usuarios: los crea el usuario). Falta el primer superusuario, publicar y respaldos.

## 2. Decisiones aprobadas
- BD local `grupo_cave_v1`, usuario `grupo_cave`, PostgreSQL 18.4; esquemas `erp` (dev) y `erp_test`. Evitar funciones exclusivas de PG 18.
- pnpm workspace + TypeScript; migraciones SQL con node-pg-migrate + `pg`; nada se instala sin aprobación.
- IA multiproveedor; proveedor y modelo solo en `.env`. El usuario aún no tiene clave de API.
- Demostración solo en el proyecto 1 local, rotulada. Pagos: lo pagado = suma de `payment_allocations`.
- Usuarios (AGENTS.md §2): admin, field, accounting, supplier; permisos en código; campo = ítems de su trabajador (proveedor y costo, montaje `mount.update`, fotos propias, controles previos a su cargo `checks.update`); contabilidad solo lee, salvo proveedor, P. unit y subtotal de los ítems (`items.plan_cost`, 2026-11-29). Ingreso local `dev`; `audit_log` en la misma transacción que cada cambio.
- Supabase: conexión remota solo con CA; app = rol `erp_app` (`.env.supabase`, generado); ingreso `AUTH_PROVIDER=supabase` con contraseña temporal obligatoria de cambiar; fotos con subida directa firmada; usuarios los crea el usuario.
- Eventos (AGENTS.md §2, «Proyectos con varios eventos»): `project_events`, pestañas `?evento=`, carga con `pnpm db:import:matrix` (proveedor `excel`), saldo = subtotal − anticipos (calculado), estado operativo aparte del montaje.
- Etapa D (AGENTS.md §7, «Política vigente»): borrador = `tdr_items` de un intento `processed`; propuesta copiada al completar; matriz manual (proveedor `manual`); guardado celda a celda; violeta = sin cambiar respecto a la IA; una matriz confirmada por proyecto (no se reprocesa ni se empieza otra); `matrix.edit` solo superusuario.

## 3. Componentes creados
- `@erp/db`: repositorios (clients, projects, workers, documents, extractions, matrix, operations, suppliers, ediciones, evidences, users, access, audit) y `matrix-draft.ts` (importar, manual, añadir, editar, mover, eliminar, confirmar; `normalizeOrder`); `demo/`.
- `apps/web`: shell por rol, `server/auth.ts`, `integrations/auth/`; Requerimiento con `components/requerimiento/MatrixEditor.tsx` y `FichaProposal.tsx` (+ `StartManualButton`), `server/requerimiento-view.ts`, `lib/draft.ts`, acciones `server/actions/matrix.ts`; resto: carga de PDF, IA sin adaptador, Planificación/Abastecimiento/Ejecución, fotos, pagos, Usuarios.

## 4. Archivos relevantes
- `packages/db/migrations/0001`–`0015` (aplicadas en local y Supabase; no editarlas; tras migrar Supabase, `db:supabase:setup --grants`). Toda tabla nueva necesita su política `erp_app_all` (o `db:supabase:setup --grants`). `packages/db/scripts/example-users.ts`.
- `apps/web/scripts/local/` (ignorado por Git): `demo-cave-v3.ts`, `graduaciones-unemi.json` y su conversor `xlsx-graduaciones-a-json.py` (Python sin dependencias).
- `apps/web/src/components/operacion/events.tsx`, `event-checklist.tsx`, `bulk-assign.tsx`; `lib/events.ts`; `packages/db/src/import/cost-matrix.ts`.
- `dumps/erp_antes_0007…` a `erp_antes_0011_2026-11-27.dump`, `.env` (lo mantiene el usuario; nunca versionarlo ni mostrarlo) y `storage/` (raíz): ignorados por Git.

## 5. Tareas y bloqueos
- Adaptador de IA: el usuario debe elegir proveedor y tener clave; instalar su SDK con aprobación; autorizar envío de TDR reales. La importación de la propuesta solo se probó con una propuesta simulada.
- Lo confirmado, la demostración y `audit_log` no se borran por medios normales.

## 6. Aprendizajes
- `.gitignore`: usar `/storage/`. Tablas de `0007` solo aceptan ítems de una matriz confirmada del mismo proyecto.
- Scripts de Node: importaciones relativas con `.ts`, sin alias `@/` (también desde la carpeta temporal con ruta relativa al repo).
- `pg` devuelve `date` y `numeric` como texto: sumar en SQL o con `lib/money.ts`, nunca con coma flotante.
- `apps/web` fija TS 6.0.3 y ESLint 9.39.5. En Windows, pnpm: `--config.child-concurrency=1` si falla al renombrar. Netlify: `NODE_VERSION` ≥ 24.22 (el corepack 0.34 de Node 24.11 no arranca pnpm 11+); el comando usa `corepack pnpm install` antes de compilar (la compilación de la CLI no instala ni trae pnpm); `publish = "apps/web/.next"` (relativo a la raíz) y `COREPACK_HOME` propio (la caché compartida guarda una entrada de pnpm 12 rota que apunta a `bin/pnpm.cjs`).
- Componentes `'use client'`: solo **tipos** de `@erp/db` (un valor arrastra `pg` al navegador).
- Toda acción o ruta nueva: `authorize(...)` y `audit(tx, ...)` en la misma transacción (`server/access-coverage.test.ts`). Mover filas intercambia `item_number`: siempre dentro de `withTransaction` (unicidad diferida).
- Probar en `web-verificacion` (puerto 3100, tras `pnpm build`). Campos de texto: escritura real; `window.confirm` se sustituye por JS. Las acciones se pueden llamar directo con el encabezado `Next-Action` (id en los scripts de la página) para probar rechazos del servidor.
- Bash de esta máquina: heredocs largos con comillas fallan o los bloquea la comprobación de seguridad; escribir scripts con Write y ejecutarlos. `pg_dump` desde Bash con la URL de `.env` se queda colgado: lanzarlo desde Node con `PGPASSWORD` y `-w`.
- Supabase Auth: los metadatos del usuario viajan en el token; tras `updateUser` hay que `refreshSession()` o la app sigue leyendo los anteriores. Tras mover rutas, borrar `apps/web/.next/dev/types` (tipos viejos rompen typecheck/build). Tras `pnpm build` hay que reiniciar `web-verificacion` / `web-supabase` (puerto 3200, contra Supabase). Con dos `--env-file`, Node da prioridad al último.
- El usuario también edita datos: no «restaurar» lo que no cambié yo. `pnpm build` reescribe `apps/web/next-env.d.ts`: revertirlo. `pnpm lint` falla por `apps/web/.netlify/` (salida generada): lintar `src`. Ingreso de prueba en el navegador: `form_input` con el nombre (no el id) y clic en «Entrar».
- Celular (2026-11-28): medidas en rem o escala de Tailwind (no `[Npx]`, salvo líneas de 1–3 px); punto de corte `shell:`. Nada puede ensanchar la página (el celular la aleja entera): comprobar `scrollWidth === innerWidth` a 375 px; lo absoluto dentro de una tabla necesita `.tbl` (relativa).

## 7. Próximos pasos
- El usuario crea su superusuario (Supabase › Add user + `pnpm db:supabase:admin`); luego probar ingreso, alta de usuarios y fotos en `web-supabase`.
- Publicar (S7: hosting y dominio) y respaldos (S8); después, trabajadores, usuarios y responsables reales. Commit solo cuando el usuario lo pida. Después: adaptador de IA cuando haya clave; «operación mínima» (crear actividades y controles previos).
