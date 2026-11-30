# Respaldos de CAVE ERP

Copia semanal de producción (Supabase): la base de datos (esquema `erp`) y los archivos (fotos, comprobantes y PDF de TDR). La copia vive **fuera de Supabase**, en una carpeta que tú eliges. Plan y decisiones: `PLAN.md`, parte S8.

## Qué se copia

| Qué | Dónde queda | Cuánto se guarda |
| --- | --- | --- |
| Base de datos (`erp.dump`, formato de `pg_dump`) | `<carpeta>\copias\AAAA-MM-DD_HHmm\` | Las 8 últimas copias y la primera de cada uno de los 12 últimos meses |
| Resumen de la copia (`manifiesto.json`): filas por tabla, migraciones, sha256 del volcado y avisos | Igual que la base | Igual que la base |
| Lista de usuarios de Supabase Auth (`usuarios-auth.json`): id, correo y fechas, **sin contraseñas** | Igual que la base | Igual que la base |
| Archivos de Storage (buckets `tdr` y `evidencias`) | `<carpeta>\archivos\<bucket>\…` | Todo, para siempre: un archivo borrado en Supabase se conserva aquí |
| Registro de cada ejecución | `<carpeta>\registro.log` y `ultima-ejecucion.log` | Crece sin borrar |

Los archivos se copian de forma incremental: solo se descarga lo nuevo, y en cada ejecución se vuelve a comprobar el sha256 de **todos** los archivos contra lo que guarda la base.

**No se copia:** las contraseñas de los usuarios, ni la configuración de Netlify y Supabase. Las claves del archivo `.env` van en el gestor de contraseñas (ver «Secretos»).

La carpeta contiene datos de clientes y de personas: compártela solo con quien la necesite.

## Puesta en marcha (una sola vez, cuando tengas la carpeta)

1. Crea la carpeta de respaldos, por ejemplo dentro de OneDrive o Google Drive **de la empresa**.
2. Haz una primera copia a mano, desde la carpeta del proyecto:

   ```powershell
   pnpm backup --dir="D:\OneDrive\Respaldos CAVE ERP"
   ```

   Debe terminar con `OK …` y crear `copias\`, `archivos\` y `registro.log`.
3. Programa la copia semanal (domingo a las 23:00; con `-Dia` y `-Hora` se cambia):

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\respaldos\registrar-tarea.ps1 -Carpeta "D:\OneDrive\Respaldos CAVE ERP"
   ```

   Para probarla en el momento: `Start-ScheduledTask -TaskName 'CAVE ERP - respaldo semanal'`.
4. Haz una restauración de prueba (ver más abajo).

Requisitos del equipo: este repositorio con su `.env` (`SUPABASE_DATABASE_URL`, `DATABASE_SSL_CA_FILE`, `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY`) y PostgreSQL 18 instalado (`pg_dump` y `pg_restore`; si están en otra carpeta, indícala en `PG_BIN_DIR`). La tarea solo corre con tu sesión de Windows iniciada. Si el equipo estaba apagado a la hora programada, corre en cuanto se encienda.

En lugar de `--dir` se puede poner `BACKUP_DIR=…` en `.env`. Si la retención no te sirve, se cambia con `BACKUP_KEEP_WEEKLY` y `BACKUP_KEEP_MONTHLY`.

## Cómo saber si funciona

- Cada ejecución agrega una línea a `registro.log`: `OK`, `AVISO` o `ERROR`.
- Si una copia falla o termina con avisos, aparece un mensaje en pantalla.
- Una vez al mes, revisa que la última línea sea de la semana y haz una restauración de prueba.

Códigos de salida de `pnpm backup`: `0` bien, `1` falló (no queda copia nueva), `2` copia hecha con avisos (por ejemplo, un archivo que no se pudo descargar o que no coincide con su registro).

## Restauración de prueba

Restaura una copia en una base **local aparte** (`erp_restauracion`) y compara las filas con el manifiesto, la protección de `audit_log` y el sha256 de cada archivo. No toca la base de desarrollo ni Supabase.

1. Solo la primera vez: en pgAdmin, conectado como `postgres`, crea la base:

   ```sql
   CREATE DATABASE erp_restauracion OWNER grupo_cave;
   ```

2. Restaura la copia más reciente:

   ```powershell
   pnpm db:restore:check --dir="D:\OneDrive\Respaldos CAVE ERP"
   ```

   Para restaurar una copia concreta: `--copia="D:\…\copias\2026-12-06_2300"`. Debe terminar con «Restauración correcta». Las políticas del rol `erp_app` se omiten porque ese rol solo existe en Supabase.
3. Para ver la aplicación sobre la copia restaurada, inicia el servidor local con `DATABASE_URL` apuntando a la base `erp_restauracion` (esquema `erp`).

## Cómo recuperar

### a) Un dato o una foto borrados por error

- **Foto o PDF:** está en `<carpeta>\archivos\<bucket>\<ruta>`. La ruta es la `storage_key` del registro en la base (`evidencias/…` o `tdr/…`). Se vuelve a subir al mismo bucket y la misma ruta desde el panel de Supabase (Storage).
- **Dato:** restaura la copia de antes del error en `erp_restauracion`, busca ahí las filas y vuelve a insertarlas en producción con un script revisado. Nunca restaures encima de producción para recuperar unas pocas filas. Lo que pasó queda en `audit_log`, que ayuda a saber qué y cuándo se cambió.

### b) Volver atrás una migración

`pnpm db:migrate:supabase` guarda un volcado del esquema **antes** de aplicar cada migración: en `<BACKUP_DIR>\antes-de-migrar\` o, si no hay `BACKUP_DIR`, en `dumps\antes-de-migrar\` (fuera de Git). Para volver atrás:

1. Avisa al equipo y detén el uso (o publica un aviso).
2. En Supabase, renombra el esquema actual (`ALTER SCHEMA erp RENAME TO erp_fallido;`) en lugar de borrarlo.
3. Restaura el volcado previo con `pg_restore --no-owner --no-privileges` sobre la conexión de administración, y luego `pnpm db:supabase:setup --grants` para devolver los permisos de `erp_app`.
4. Comprueba los conteos con el manifiesto y entra a la aplicación. Borra `erp_fallido` solo cuando todo esté comprobado.

Los datos escritos entre el volcado y la reversión se pierden: sácalos antes de `erp_fallido` si hacen falta.

### c) Pérdida total del proyecto de Supabase

1. Crea un proyecto nuevo de Supabase (región `us-east-1`) y descarga su certificado SSL.
2. Actualiza en `.env` `SUPABASE_DATABASE_URL`, `DATABASE_SSL_CA_FILE`, `SUPABASE_URL` y las claves.
3. `pnpm db:supabase:setup --role` (rol `erp_app` y `.env.supabase`) y `pnpm db:supabase:storage` (buckets privados).
4. Restaura el volcado más reciente con `pg_restore --no-owner --no-privileges` y luego `pnpm db:supabase:setup --grants`. Comprueba los conteos con `manifiesto.json`.
5. Sube los archivos de `<carpeta>\archivos\` a los buckets, respetando las rutas.
6. Usuarios: con `usuarios-auth.json`, crea cada usuario en Authentication con una contraseña temporal y actualiza su `app_users.auth_subject` con el id nuevo.
7. En Netlify, cambia las variables de entorno (conexión de `erp_app`, URL y claves de Supabase) y vuelve a publicar.

## Secretos que deben estar en el gestor de contraseñas

Contraseña de la base de Supabase (`postgres`), contraseña de `erp_app`, clave secreta y clave publicable de Supabase, certificado SSL de Supabase, acceso a Netlify, a GitHub y a la cuenta de Supabase, y la contraseña local de `grupo_cave`. Sin ellos, el respaldo no se puede restaurar.

## Respaldos de Supabase

Si el proyecto está en el plan Pro, Supabase hace además respaldos diarios de la base durante 7 días (Database › Backups). No incluyen los archivos de Storage, y se pierden si se borra el proyecto. Por eso existe esta copia propia.
