-- Up Migration
-- Varios responsables por ítem (pedido del usuario, 2026-11-30; PLAN.md, parte M1).
-- Hasta ahora la clave primaria de tdr_item_assignments era el ítem, así que cada ítem admitía
-- un único responsable. La clave pasa a ser (ítem, trabajador): un ítem puede tener varios
-- responsables y un trabajador no se repite en el mismo ítem. El empleado de campo sigue
-- alcanzando los ítems donde su trabajador figura como responsable.
-- No cambia datos existentes: cada asignación actual sigue siendo válida. Las políticas de RLS
-- de 0012 y el índice por trabajador no cambian.

ALTER TABLE tdr_item_assignments
  DROP CONSTRAINT tdr_item_assignments_pkey,
  ADD CONSTRAINT tdr_item_assignments_pkey PRIMARY KEY (tdr_item_id, worker_id);

COMMENT ON TABLE tdr_item_assignments IS
  'Responsables de cada ítem (uno o varios trabajadores). Editable aunque la extracción esté confirmada.';

-- Down Migration
-- Falla si algún ítem tiene más de un responsable: primero hay que dejar uno por ítem.
ALTER TABLE tdr_item_assignments
  DROP CONSTRAINT tdr_item_assignments_pkey,
  ADD CONSTRAINT tdr_item_assignments_pkey PRIMARY KEY (tdr_item_id);

COMMENT ON TABLE tdr_item_assignments IS
  'Responsable único de cada ítem. Editable aunque la extracción esté confirmada.';
