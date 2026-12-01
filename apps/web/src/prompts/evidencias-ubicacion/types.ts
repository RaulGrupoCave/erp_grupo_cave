/** Prompt versionado de ubicación de fotos. `version` se guarda en photo_batches.prompt_version. */
export interface PlacementPrompt {
  readonly version: string;
  /** Instrucciones de sistema, comunes a todos los proveedores. */
  readonly system: string;
}

/** Ítem candidato tal como se describe a la IA (sin costos, proveedores ni responsables). */
export interface PlacementCandidate {
  ref: string;
  code: string;
  rubro: string;
  producto: string;
  subproducto: string | null;
  descripcion: string;
}
