-- Up Migration
-- Bandeja de fotos por evento y ubicación con IA (PLAN.md, parte IA2, aprobada el 2026-12-01).
--
-- photo_batches: cada pedido de «Ubicar con IA» (proveedor, modelo, prompt, indicaciones del
--   usuario, respuesta original y errores), con el mismo ciclo de estados que tdr_extractions.
-- photo_inbox: fotos subidas en lote que todavía no están en un ítem, con la propuesta de la IA.
--   Al guardarlas en su ítem, la fila sale de la bandeja y el archivo (misma clave) pasa a
--   item_evidences; al descartarlas, se borra el archivo. El archivo nunca vive en la base.
--
-- Tablas nuevas, con RLS como en 0012. No cambia ni borra datos existentes.

CREATE TABLE photo_batches (
  id                    uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id            uuid        NOT NULL,
  event_id              uuid,
  status                text        NOT NULL DEFAULT 'pending',
  idempotency_key       uuid        NOT NULL,
  instructions          text,
  -- Fotos de la bandeja y ítems candidatos que se enviaron (el alcance del usuario al pedirlo).
  inbox_ids             uuid[]      NOT NULL,
  candidate_item_ids    uuid[]      NOT NULL,
  provider              text        NOT NULL,
  model                 text        NOT NULL,
  prompt_version        text        NOT NULL,
  schema_version        text        NOT NULL,
  raw_response          jsonb,
  provider_request_id   text,
  error_code            text,
  error_message         text,
  input_tokens          integer,
  output_tokens         integer,
  total_tokens          integer,
  duration_ms           integer,
  created_by            uuid        NOT NULL,
  started_at            timestamptz,
  finished_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  version               integer     NOT NULL DEFAULT 1,
  CONSTRAINT photo_batches_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE RESTRICT,
  CONSTRAINT photo_batches_event_id_fkey FOREIGN KEY (event_id) REFERENCES project_events (id) ON DELETE RESTRICT,
  CONSTRAINT photo_batches_created_by_fkey FOREIGN KEY (created_by) REFERENCES app_users (id) ON DELETE RESTRICT,
  CONSTRAINT photo_batches_idempotency_key_key UNIQUE (idempotency_key),
  CONSTRAINT photo_batches_status_valid CHECK (status IN ('pending', 'processing', 'processed', 'failed')),
  CONSTRAINT photo_batches_instructions_length CHECK (instructions IS NULL OR (btrim(instructions) <> '' AND length(instructions) <= 2000)),
  CONSTRAINT photo_batches_inbox_not_empty CHECK (cardinality(inbox_ids) > 0),
  CONSTRAINT photo_batches_candidates_not_empty CHECK (cardinality(candidate_item_ids) > 0),
  CONSTRAINT photo_batches_provider_format CHECK (provider ~ '^[a-z0-9][a-z0-9_-]*$'),
  CONSTRAINT photo_batches_model_not_blank CHECK (btrim(model) <> ''),
  CONSTRAINT photo_batches_prompt_version_not_blank CHECK (btrim(prompt_version) <> ''),
  CONSTRAINT photo_batches_schema_version_not_blank CHECK (btrim(schema_version) <> ''),
  CONSTRAINT photo_batches_raw_response_object CHECK (raw_response IS NULL OR jsonb_typeof(raw_response) = 'object'),
  CONSTRAINT photo_batches_tokens_non_negative CHECK (
    (input_tokens IS NULL OR input_tokens >= 0)
    AND (output_tokens IS NULL OR output_tokens >= 0)
    AND (total_tokens IS NULL OR total_tokens >= 0)
  ),
  CONSTRAINT photo_batches_duration_non_negative CHECK (duration_ms IS NULL OR duration_ms >= 0),
  CONSTRAINT photo_batches_failed_requires_error CHECK (status <> 'failed' OR error_code IS NOT NULL),
  CONSTRAINT photo_batches_processed_requires_response CHECK (status <> 'processed' OR raw_response IS NOT NULL),
  CONSTRAINT photo_batches_version_positive CHECK (version >= 1)
);

CREATE INDEX photo_batches_project_event_idx ON photo_batches (project_id, event_id, created_at DESC);

-- Como máximo una ubicación en curso por usuario, proyecto y evento (doble clic, otra pestaña).
CREATE UNIQUE INDEX photo_batches_one_active
  ON photo_batches (created_by, project_id, COALESCE(event_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status IN ('pending', 'processing');

CREATE TRIGGER photo_batches_check_event_project
  BEFORE INSERT OR UPDATE OF event_id, project_id ON photo_batches
  FOR EACH ROW EXECUTE FUNCTION check_row_event_project();

CREATE TRIGGER photo_batches_set_row_metadata
  BEFORE UPDATE ON photo_batches
  FOR EACH ROW EXECUTE FUNCTION set_row_metadata();

CREATE TABLE photo_inbox (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id          uuid        NOT NULL,
  event_id            uuid,
  storage_provider    text        NOT NULL,
  storage_key         text        NOT NULL,
  original_filename   text        NOT NULL,
  mime_type           text        NOT NULL,
  size_bytes          bigint      NOT NULL,
  sha256              text        NOT NULL,
  uploaded_by         uuid        NOT NULL,
  uploaded_at         timestamptz NOT NULL DEFAULT now(),
  -- Propuesta de la IA (la última); el usuario decide dónde se guarda.
  batch_id            uuid,
  proposed_item_id    uuid,
  proposed_confidence text,
  proposed_reason     text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             integer     NOT NULL DEFAULT 1,
  CONSTRAINT photo_inbox_project_id_fkey FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE RESTRICT,
  CONSTRAINT photo_inbox_event_id_fkey FOREIGN KEY (event_id) REFERENCES project_events (id) ON DELETE RESTRICT,
  CONSTRAINT photo_inbox_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES app_users (id) ON DELETE RESTRICT,
  CONSTRAINT photo_inbox_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES photo_batches (id) ON DELETE RESTRICT,
  CONSTRAINT photo_inbox_proposed_item_id_fkey FOREIGN KEY (proposed_item_id) REFERENCES tdr_items (id) ON DELETE RESTRICT,
  CONSTRAINT photo_inbox_storage_provider_valid CHECK (storage_provider IN ('local', 'supabase')),
  -- Misma regla que tdr_documents_storage_key_safe.
  CONSTRAINT photo_inbox_storage_key_safe CHECK (
    btrim(storage_key) <> ''
    AND storage_key !~ '^/'
    AND storage_key !~ '^[A-Za-z]:'
    AND storage_key !~ '\\'
    AND storage_key !~ '(^|/)\.\.(/|$)'
  ),
  CONSTRAINT photo_inbox_original_filename_not_blank CHECK (btrim(original_filename) <> ''),
  CONSTRAINT photo_inbox_mime_type_image CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT photo_inbox_size_positive CHECK (size_bytes > 0),
  CONSTRAINT photo_inbox_sha256_format CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT photo_inbox_confidence_valid CHECK (proposed_confidence IS NULL OR proposed_confidence IN ('alta', 'media', 'baja')),
  CONSTRAINT photo_inbox_proposal_requires_batch CHECK (
    batch_id IS NOT NULL OR (proposed_item_id IS NULL AND proposed_confidence IS NULL AND proposed_reason IS NULL)
  ),
  CONSTRAINT photo_inbox_version_positive CHECK (version >= 1),
  CONSTRAINT photo_inbox_storage_key_key UNIQUE (storage_provider, storage_key),
  -- La misma foto no se sube dos veces a la bandeja del mismo proyecto.
  CONSTRAINT photo_inbox_project_sha256_key UNIQUE (project_id, sha256)
);

CREATE INDEX photo_inbox_project_event_idx ON photo_inbox (project_id, event_id, uploaded_at);
CREATE INDEX photo_inbox_batch_id_idx ON photo_inbox (batch_id) WHERE batch_id IS NOT NULL;
CREATE INDEX photo_inbox_proposed_item_id_idx ON photo_inbox (proposed_item_id) WHERE proposed_item_id IS NOT NULL;

CREATE TRIGGER photo_inbox_check_event_project
  BEFORE INSERT OR UPDATE OF event_id, project_id ON photo_inbox
  FOR EACH ROW EXECUTE FUNCTION check_row_event_project();

-- El ítem propuesto debe ser del mismo proyecto y del mismo evento que la foto.
CREATE FUNCTION photo_inbox_check_proposed_item() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  v_project uuid;
  v_event uuid;
BEGIN
  IF NEW.proposed_item_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT tdr_item_project_id(i.id), i.event_id INTO v_project, v_event FROM tdr_items i WHERE i.id = NEW.proposed_item_id;
  -- Si el ítem no existe, la clave foránea rechazará la operación.
  IF FOUND AND (v_project IS DISTINCT FROM NEW.project_id OR v_event IS DISTINCT FROM NEW.event_id) THEN
    RAISE EXCEPTION 'El ítem propuesto % no es del proyecto y evento de la foto', NEW.proposed_item_id
      USING ERRCODE = 'check_violation', CONSTRAINT = 'photo_inbox_proposed_item_same_event';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER photo_inbox_check_proposed_item
  BEFORE INSERT OR UPDATE OF proposed_item_id, project_id, event_id ON photo_inbox
  FOR EACH ROW EXECUTE FUNCTION photo_inbox_check_proposed_item();

CREATE TRIGGER photo_inbox_set_row_metadata
  BEFORE UPDATE ON photo_inbox
  FOR EACH ROW EXECUTE FUNCTION set_row_metadata();

ALTER TABLE photo_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE photo_inbox ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
    CREATE POLICY erp_app_all ON photo_batches TO erp_app USING (true) WITH CHECK (true);
    CREATE POLICY erp_app_all ON photo_inbox TO erp_app USING (true) WITH CHECK (true);
  END IF;
END;
$$;

COMMENT ON TABLE photo_batches IS
  'Pedidos de ubicación de fotos con IA (parte IA2): una propuesta que el usuario revisa; la IA nunca guarda fotos en un ítem.';
COMMENT ON TABLE photo_inbox IS
  'Bandeja de fotos subidas en lote, todavía sin ítem. El archivo vive en el almacenamiento privado, nunca en la base.';
COMMENT ON COLUMN photo_inbox.proposed_item_id IS 'Ítem que propuso la IA (Propuesta IA); null si no la ubicó o no se pidió.';

-- Down Migration
-- Contiene DROP: solo con autorización expresa del usuario.
DROP TABLE photo_inbox;
DROP FUNCTION photo_inbox_check_proposed_item();
DROP TABLE photo_batches;
