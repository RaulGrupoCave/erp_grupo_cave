# MEMORY.md — erp_v1

## 1. Estado actual (2026-11-30)
- **Producción en Supabase** (`pwgnnqynbfppcmtekizi`, PG 17.12, pooler `aws-2-us-east-1`, esquema `erp` con `0001`–`0015`, rol `erp_app`, RLS, buckets privados `tdr`/`evidencias`). Graduaciones UNEMI cargado (3 eventos, 593 ítems, 16 proveedores). **El usuario ya creó el superusuario y asignó los responsables.**
- **Respaldos (S8, 2026-11-30, sin commit):** `pnpm backup --dir=…` (semanal: base + Storage incremental, retención 8 semanales + 12 mensuales), `pnpm db:restore:check`, `scripts/respaldos/*.ps1` (tarea de Windows), volcado automático antes de `db:migrate:supabase`; guía `docs/RESPALDOS.md`. Probado con una copia real en `dumps/respaldo-prueba/`. Falta: carpeta del usuario, registrar la tarea, crear `erp_restauracion` (grupo_cave no puede crear bases) y probar la restauración.
- Código en `main` hasta `68aea7f` (`792ec33` «multiples responsables» ya está en origin; `68aea7f` todavía no). Netlify publica desde el repositorio; faltan el subdominio y la prueba en un celular real (S7).
- Hecho en local y en commits: matriz editable y manual (etapa D), eventos por proyecto, Requerimiento con proveedor, P. unit y Subtotal editables y PDF, Planificación con Días, Abastecimiento con pagos en un paso y comprobantes (`0014`), informe PDF con fotos en Ejecución (`sharp`), varios responsables por ítem (`0015`, `pnpm db:assign:all`), catálogos en Administración, uso en celular.
- **IA (2026-12-01, sin commit):** adaptador Anthropic listo (`integrations/ai/anthropic.ts`, SDK 1.15.0, `AI_MODEL=claude-sonnet-5-5`). Saldo de prueba US$ 20 (2026-12-02). «Ubicar con IA» por tandas de 15 desde el navegador (IA3, sin commit; Netlify corta a 60 s); TDR con IA en pausa por decisión del usuario (IA-A3 sin aplicar (Anthropic admite máx. 16 campos nullable en la salida estructurada; `tdr-v1` tiene 17). Pruebas reales solo con datos ficticios y sin base. Clave nueva: cambiar `ANTHROPIC_API_KEY` en `.env` y reiniciar el servidor.
- **Parte IA2 (2026-12-01, sin commit):** «Subir fotos en lote» en Ejecución → bandeja por evento (`0017` en `erp`, `erp_test` y Supabase desde el 2026-12-01), ubicación a mano ya usable; «Ubicar con IA» se habilita cuando el adaptador implemente `placeImages` e `imageInput`.

## 2. Decisiones aprobadas
- BD local `grupo_cave_v1`, usuario `grupo_cave`, PostgreSQL 18.4; esquemas `erp` (dev) y `erp_test`. Evitar funciones exclusivas de PG 18 (Supabase es 17).
- pnpm workspace + TypeScript; migraciones SQL con node-pg-migrate + `pg`; nada se instala sin aprobación. Dependencias aprobadas recientes: `@anthropic-ai/sdk`, `pdfkit`, `sharp`, `@supabase/supabase-js`, `@supabase/ssr`.
- IA multiproveedor; proveedor y modelo solo en `.env`.
- Usuarios (AGENTS.md §2): admin, field, accounting, supplier; permisos en código; `authorize` + `audit_log` en la misma transacción. Varios responsables por ítem; el campo alcanza los ítems donde figura.
- Supabase: conexión remota solo con CA; app = rol `erp_app`; ingreso `AUTH_PROVIDER=supabase` con contraseña temporal; fotos con subida directa firmada; el usuario crea los usuarios. Un solo proyecto (producción); el local hace de pruebas (S-D2).
- Eventos, costos por ítem, pagos (lo pagado = suma de `payment_allocations`; modelo provisional hasta la Fase 6) y matriz (una confirmada por proyecto): ver AGENTS.md §2 y §7.

## 3. Componentes creados
- `@erp/db`: repositorios (clients, projects, workers, documents, extractions, matrix, matrix-draft, events, operations, suppliers, payments, payment-receipts, evidences, users, access, audit), `import/cost-matrix.ts`, scripts `migrate`, `supabase-setup`, `example-users`, `assign-all`.
- `apps/web`: shell por rol, auth `dev`/`supabase`, almacenamiento local/`supabase`, Requerimiento (`MatrixEditor`, `FichaProposal`, `EventMatrixTable`), Planificación, Abastecimiento (`payment-form.tsx`), Ejecución (checklist por evento, fotos, informe), Administración (Usuarios, Trabajadores, Proveedores), PDF en `server/pdf/`.

## 4. Archivos relevantes
- `packages/db/migrations/0001`–`0017` (todas aplicadas también en Supabase; no editarlas; tras migrar Supabase, comprobar los permisos de `erp_app` (los privilegios por defecto ya los dan; el modo automático rechaza `db:supabase:setup --grants`); toda tabla nueva necesita `erp_app_all`).
- `apps/web/scripts/local/` (ignorado): demo, JSON de Graduaciones y su conversor.
- `dumps/` (ignorado): volcados de la base **local** antes de cada migración. `.env` y `.env.supabase` los mantiene el usuario: nunca versionarlos ni mostrarlos.

## 5. Tareas y bloqueos
- S8 respaldos: implementado; pendiente la puesta en marcha del usuario y saber su plan de Supabase (S8-D1).
- IA: primera prueba real con PDF sintético cuando haya saldo; TDR/fotos reales requieren autorización (IA-A2); Netlify: revisar duración (R-D7).
- Parte O1 (2026-11-30, sin commit): crear, editar, borrar actividades y controles previos, por evento (`0016` en `erp` y `erp_test`), permiso `checks.manage`, `server/actions/schedule.ts`, `components/operacion/schedule.tsx`. `0016` aplicada en Supabase el 2026-11-30; falta commit y publicar.

## 6. Aprendizajes
- Scripts de Node: importaciones relativas con `.ts`, sin alias `@/`. `pg` devuelve `date`/`numeric` como texto: sumar en SQL o con `lib/money.ts`.
- `apps/web` fija TS 6.0.3 y ESLint 9.39.5. Windows + pnpm: `--config.child-concurrency=1` si falla al renombrar. Netlify: `NODE_VERSION` ≥ 24.22, `corepack pnpm install` antes de compilar, `publish = "apps/web/.next"`, `COREPACK_HOME` propio.
- Componentes `'use client'`: solo **tipos** de `@erp/db`. Mover filas: siempre dentro de `withTransaction`.
- Probar en `web-verificacion` (puerto 3100, tras `pnpm build`) o `web-supabase` (3200); reiniciarlos tras cada build. `pnpm build` reescribe `apps/web/next-env.d.ts`: revertirlo. Lintar `src` (`.netlify/` rompe `pnpm lint`).
- Bash de esta máquina: heredocs largos fallan; escribir scripts con Write. `pg_dump` desde Bash con la URL de `.env` se cuelga: lanzarlo desde Node con `PGPASSWORD` y `-w`. `pg_dump`/`pg_restore` 18.4 en `C:/Program Files/PostgreSQL/18/bin`.
- Supabase Auth: tras `updateUser`, `refreshSession()`. Tras mover rutas, borrar `apps/web/.next/dev/types`. Con dos `--env-file`, gana el último.
- El usuario también edita datos: no «restaurar» lo que no cambié yo.
- Scripts `.ps1` para Windows PowerShell 5.1: UTF-8 **con BOM** (si no, rompe las tildes) y `$ErrorActionPreference='Continue'` alrededor de comandos nativos que escriben en stderr (pnpm). El modo automático rechaza `db:migrate:supabase` aunque no haya pendientes.
- Evento elegido: `proxy.ts` lo guarda en la cookie `erp_evento` y `requestedEvent()` lo usa si la dirección no trae `?evento=` (el menú lateral no lo lleva; antes volvía a Quito).
- Celular: medidas en rem; punto de corte `shell:`; comprobar `scrollWidth === innerWidth` a 375 px.

## 7. Próximos pasos
- El usuario pone en marcha S8 (carpeta, tarea semanal, restauración de prueba); luego confirmar S7 (subdominio y prueba en celular real) y subir `68aea7f`.
- Después: operación mínima, adaptador de IA cuando haya clave, validación 1.5. Commit solo cuando el usuario lo pida.
