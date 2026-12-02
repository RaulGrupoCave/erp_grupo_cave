/**
 * Registro de adaptadores de IA, por el mismo id que AI_PROVIDER.
 *
 * Anthropic quedó habilitado el 2026-12-01 (PLAN.md, etapa C). Para añadir otro proveedor:
 *   1. Aprobar e instalar su SDK oficial en apps/web.
 *   2. Crear su adaptador en esta carpeta que implemente AiProviderAdapter y clasifique los
 *      errores con AiProviderError.
 *   3. Registrarlo abajo.
 */
import { createAnthropicAdapter } from './anthropic';
import type { AdapterFactory } from './types';

const FACTORIES: Readonly<Record<string, AdapterFactory>> = {
  anthropic: createAnthropicAdapter,
  // openai: createOpenAiAdapter,         // requiere openai
  // google: createGoogleAdapter,         // requiere @google/genai
};

export function getAdapterFactory(provider: string): AdapterFactory | undefined {
  return Object.hasOwn(FACTORIES, provider) ? FACTORIES[provider] : undefined;
}
