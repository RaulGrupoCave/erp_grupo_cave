-- Up Migration
-- Actividades y controles previos por evento (PLAN.md, parte O1, decisión O-D2, 2026-11-30).
-- Añade un evento opcional a activities y pre_event_checks: NULL = de todo el proyecto (se ve en
-- todas las pestañas de evento). No cambia ni borra datos existentes. Sin tablas nuevas: las
-- políticas de RLS de 0012 siguen valiendo.

ALTER TABLE activities
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT activities_event_id_fkey FOREIGN KEY (event_id)
    REFERENCES project_events (id) ON DELETE RESTRICT;

ALTER TABLE pre_event_checks
  ADD COLUMN event_id uuid,
  ADD CONSTRAINT pre_event_checks_event_id_fkey FOREIGN KEY (event_id)
    REFERENCES project_events (id) ON DELETE RESTRICT;

CREATE INDEX activities_event_id_idx ON activities (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX pre_event_checks_project_order_idx ON pre_event_checks (project_id, sort_order);
CREATE INDEX pre_event_checks_event_id_idx ON pre_event_checks (event_id) WHERE event_id IS NOT NULL;

-- El evento de una fila debe ser del mismo proyecto que la fila (tablas con project_id).
CREATE FUNCTION check_row_event_project() RETURNS trigger
LANGUAGE plpgsql
SET search_path FROM CURRENT
AS $$
DECLARE
  v_event_project uuid;
BEGIN
  IF NEW.event_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT project_id INTO v_event_project FROM project_events WHERE id = NEW.event_id;
  -- Si el evento no existe, la clave foránea rechazará la operación.
  IF v_event_project IS NOT NULL AND v_event_project <> NEW.project_id THEN
    RAISE EXCEPTION 'El evento % no pertenece al proyecto de la fila', NEW.event_id
      USING ERRCODE = 'check_violation', CONSTRAINT = TG_TABLE_NAME || '_event_same_project';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER activities_check_event_project
  BEFORE INSERT OR UPDATE OF event_id, project_id ON activities
  FOR EACH ROW EXECUTE FUNCTION check_row_event_project();

CREATE TRIGGER pre_event_checks_check_event_project
  BEFORE INSERT OR UPDATE OF event_id, project_id ON pre_event_checks
  FOR EACH ROW EXECUTE FUNCTION check_row_event_project();

COMMENT ON COLUMN activities.event_id IS 'Evento del proyecto al que pertenece la actividad; NULL = todo el proyecto.';
COMMENT ON COLUMN pre_event_checks.event_id IS 'Evento del proyecto al que pertenece el control; NULL = todo el proyecto.';

-- Down Migration
-- Contiene DROP: solo con autorización expresa del usuario.
DROP TRIGGER pre_event_checks_check_event_project ON pre_event_checks;
DROP TRIGGER activities_check_event_project ON activities;
DROP FUNCTION check_row_event_project();
DROP INDEX pre_event_checks_event_id_idx;
DROP INDEX pre_event_checks_project_order_idx;
DROP INDEX activities_event_id_idx;
ALTER TABLE pre_event_checks
  DROP CONSTRAINT pre_event_checks_event_id_fkey,
  DROP COLUMN event_id;
ALTER TABLE activities
  DROP CONSTRAINT activities_event_id_fkey,
  DROP COLUMN event_id;
