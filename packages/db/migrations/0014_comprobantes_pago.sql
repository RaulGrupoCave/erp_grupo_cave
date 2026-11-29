-- Up Migration
-- Fotografías de comprobantes de pago por ítem (PLAN.md, parte AB1, aprobada el 2026-11-29).
-- Se muestran en Abastecimiento › «Órdenes por entregable», separadas de las fotografías de
-- cumplimiento de Ejecución (item_evidences), que ve el empleado de campo: un comprobante es un
-- dato financiero y solo lo ven quienes entran a Abastecimiento. El archivo vive en el
-- almacenamiento privado (bucket `evidencias`, carpeta `comprobantes/`), nunca en la base.
-- Un ítem puede tener varios comprobantes (por ejemplo, anticipo y saldo).
-- RLS como en 0012 (la tabla nueva no la cubría). No cambia datos existentes.

CREATE TABLE item_payment_receipts (
  id                 uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tdr_item_id        uuid        NOT NULL,
  storage_provider   text        NOT NULL,
  storage_key        text        NOT NULL,
  original_filename  text        NOT NULL,
  mime_type          text        NOT NULL,
  size_bytes         bigint      NOT NULL,
  sha256             text        NOT NULL,
  uploaded_by        uuid,
  uploaded_at        timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  version            integer     NOT NULL DEFAULT 1,
  CONSTRAINT item_payment_receipts_tdr_item_id_fkey FOREIGN KEY (tdr_item_id)
    REFERENCES tdr_items (id) ON DELETE RESTRICT,
  CONSTRAINT item_payment_receipts_uploaded_by_fkey FOREIGN KEY (uploaded_by)
    REFERENCES app_users (id) ON DELETE RESTRICT,
  CONSTRAINT item_payment_receipts_storage_provider_valid CHECK (storage_provider IN ('local', 'supabase')),
  -- Misma regla que tdr_documents_storage_key_safe.
  CONSTRAINT item_payment_receipts_storage_key_safe CHECK (
    btrim(storage_key) <> ''
    AND storage_key !~ '^/'
    AND storage_key !~ '^[A-Za-z]:'
    AND storage_key !~ '\\'
    AND storage_key !~ '(^|/)\.\.(/|$)'
  ),
  CONSTRAINT item_payment_receipts_original_filename_not_blank CHECK (btrim(original_filename) <> ''),
  CONSTRAINT item_payment_receipts_mime_type_image CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT item_payment_receipts_size_positive CHECK (size_bytes > 0),
  CONSTRAINT item_payment_receipts_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT item_payment_receipts_version_positive CHECK (version >= 1),
  CONSTRAINT item_payment_receipts_storage_key_key UNIQUE (storage_provider, storage_key),
  -- También sirve como índice para listar los comprobantes de un ítem.
  CONSTRAINT item_payment_receipts_item_sha256_key UNIQUE (tdr_item_id, sha256)
);

CREATE INDEX item_payment_receipts_uploaded_by_idx ON item_payment_receipts (uploaded_by) WHERE uploaded_by IS NOT NULL;

CREATE TRIGGER item_payment_receipts_require_confirmed_item
  BEFORE INSERT OR UPDATE OF tdr_item_id ON item_payment_receipts
  FOR EACH ROW EXECUTE FUNCTION require_confirmed_item();

CREATE TRIGGER item_payment_receipts_set_row_metadata
  BEFORE UPDATE ON item_payment_receipts
  FOR EACH ROW EXECUTE FUNCTION set_row_metadata();

ALTER TABLE item_payment_receipts ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
    CREATE POLICY erp_app_all ON item_payment_receipts TO erp_app USING (true) WITH CHECK (true);
  END IF;
END;
$$;

COMMENT ON TABLE item_payment_receipts IS
  'Fotografías de comprobantes de pago de un ítem. El archivo vive en el almacenamiento privado, nunca en la base.';
COMMENT ON COLUMN item_payment_receipts.uploaded_by IS 'Usuario que subió el comprobante.';

-- Down Migration
-- Contiene DROP: solo con autorización expresa del usuario.
DROP TABLE item_payment_receipts;
