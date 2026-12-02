import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { createAnthropicAdapter, createAnthropicAdapterWithClient, type AnthropicMessagesClient } from './anthropic';
import { AiProviderError, type ExtractionRequest, type ImagePlacementRequest } from './types';

type Params = Anthropic.MessageStreamParams;

function message(overrides: Partial<Anthropic.Message> & { text?: string }): Anthropic.Message {
  const { text = '{"ok":true}', ...rest } = overrides;
  return {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [{ type: 'text', text, citations: null }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 100, output_tokens: 20, cache_creation_input_tokens: 0, cache_read_input_tokens: 5 },
    ...rest,
  } as Anthropic.Message;
}

/** Cliente simulado: guarda la petición y devuelve un mensaje o lanza un error. */
function fakeClient(result: Anthropic.Message | (() => never)) {
  const calls: { params: Params; signal: AbortSignal | undefined }[] = [];
  const client: AnthropicMessagesClient = {
    messages: {
      stream(params, options) {
        calls.push({ params, signal: options?.signal });
        return {
          request_id: 'req_1',
          finalMessage: async () => (typeof result === 'function' ? result() : result),
        };
      },
    },
  };
  return { client, calls };
}

const apiError = (status: number, type: string, headers: Record<string, string> = {}) => () => {
  throw Anthropic.APIError.generate(status, { type: 'error', error: { type, message: 'x' } }, 'x', new Headers({ 'request-id': 'req_err', ...headers }));
};

const extraction = (signal = new AbortController().signal): ExtractionRequest => ({
  model: 'claude-sonnet-5-5',
  pdf: { bytes: new Uint8Array([37, 80, 68, 70]), filename: 'tdr.pdf' },
  prompt: { version: 'p1', system: 'sistema', user: 'usuario' },
  schema: { name: 'tdr', version: 'tdr-v1', jsonSchema: { type: 'object' } },
  signal,
});

async function kindOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AiProviderError);
    return (error as AiProviderError).kind;
  }
  throw new Error('no falló');
}

describe('adaptador de Anthropic', () => {
  it('envía el PDF como documento, el prompt y el esquema, y devuelve el JSON con su uso', async () => {
    const { client, calls } = fakeClient(message({}));
    const signal = new AbortController().signal;
    const result = await createAnthropicAdapterWithClient(client).extract(extraction(signal));

    expect(result).toEqual({
      output: { ok: true },
      providerRequestId: 'req_1',
      providerResponseId: 'msg_1',
      usage: { inputTokens: 105, outputTokens: 20, totalTokens: 125 },
    });
    const { params } = calls[0]!;
    expect(calls[0]!.signal).toBe(signal);
    expect(params.model).toBe('claude-sonnet-5-5');
    expect(params.system).toBe('sistema');
    expect(params.output_config).toEqual({ format: { type: 'json_schema', schema: { type: 'object' } } });
    const content = params.messages[0]!.content as Anthropic.ContentBlockParam[];
    expect(content[0]).toMatchObject({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' } });
    expect(content[1]).toEqual({ type: 'text', text: 'usuario' });
  });

  it('envía cada foto precedida de su referencia', async () => {
    const { client, calls } = fakeClient(message({ text: '{"fotos":[]}' }));
    const request: ImagePlacementRequest = {
      model: 'claude-sonnet-5-5',
      system: 's',
      user: 'u',
      images: [
        { ref: 'F1', bytes: new Uint8Array([1]), mimeType: 'image/jpeg' },
        { ref: 'F2', bytes: new Uint8Array([2]), mimeType: 'image/jpeg' },
      ],
      schema: { name: 'p', version: 'v', jsonSchema: { type: 'object' } },
      signal: new AbortController().signal,
    };
    const adapter = createAnthropicAdapterWithClient(client);
    expect(adapter.capabilities('claude-sonnet-5-5').imageInput).toBe(true);
    await expect(adapter.placeImages!(request)).resolves.toMatchObject({ output: { fotos: [] } });
    const content = calls[0]!.params.messages[0]!.content as Anthropic.ContentBlockParam[];
    expect(content.map((block) => (block.type === 'text' ? block.text : block.type))).toEqual(['u', 'Foto F1:', 'image', 'Foto F2:', 'image']);
  });

  it('clasifica los motivos de parada', async () => {
    const cases: [Anthropic.StopReason, string][] = [
      ['refusal', 'refusal'],
      ['max_tokens', 'incomplete'],
      ['model_context_window_exceeded', 'context_limit'],
      ['pause_turn', 'incomplete'],
    ];
    for (const [stop_reason, kind] of cases) {
      const { client } = fakeClient(message({ stop_reason }));
      expect(await kindOf(createAnthropicAdapterWithClient(client).extract(extraction()))).toBe(kind);
    }
  });

  it('conserva el texto que no es JSON', async () => {
    const { client } = fakeClient(message({ text: 'no es json' }));
    const error = await createAnthropicAdapterWithClient(client).extract(extraction()).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'invalid_output', rawText: 'no es json', providerRequestId: 'req_1' });
  });

  it('clasifica los errores de la API por estado y tipo', async () => {
    const cases: [() => never, string][] = [
      [apiError(400, 'invalid_request_error'), 'permanent'],
      [apiError(401, 'authentication_error'), 'permanent'],
      [apiError(400, 'billing_error'), 'permanent'],
      [apiError(404, 'not_found_error'), 'permanent'],
      [apiError(413, 'request_too_large'), 'context_limit'],
      [apiError(429, 'rate_limit_error'), 'transient'],
      [apiError(529, 'overloaded_error'), 'transient'],
      [apiError(500, 'api_error'), 'transient'],
    ];
    for (const [thrower, kind] of cases) {
      const { client } = fakeClient(thrower);
      expect(await kindOf(createAnthropicAdapterWithClient(client).extract(extraction()))).toBe(kind);
    }
  });

  it('informa el saldo insuficiente y el id de la solicitud', async () => {
    const { client } = fakeClient(apiError(400, 'billing_error'));
    const error = await createAnthropicAdapterWithClient(client).extract(extraction()).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'permanent', providerRequestId: 'req_err', message: expect.stringContaining('saldo') });
  });

  it('respeta la espera sugerida en un 429', async () => {
    const { client } = fakeClient(apiError(429, 'rate_limit_error', { 'retry-after': '7' }));
    const error = await createAnthropicAdapterWithClient(client).extract(extraction()).catch((e: unknown) => e);
    expect(error).toMatchObject({ kind: 'transient', retryAfterMs: 7000 });
  });

  it('una llamada cancelada por tiempo máximo es timeout y sin conexión es transitorio', async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = fakeClient(() => {
      throw new Anthropic.APIUserAbortError();
    });
    expect(await kindOf(createAnthropicAdapterWithClient(aborted.client).extract(extraction(controller.signal)))).toBe('timeout');

    const offline = fakeClient(() => {
      throw new Anthropic.APIConnectionError({ message: 'sin red' });
    });
    expect(await kindOf(createAnthropicAdapterWithClient(offline.client).extract(extraction()))).toBe('transient');
  });

  it('crear el adaptador no llama a la API', () => {
    const adapter = createAnthropicAdapter({ apiKey: 'clave-de-prueba' });
    expect(adapter.id).toBe('anthropic');
    expect(adapter.capabilities('claude-sonnet-5-5')).toMatchObject({ pdfInput: true, structuredOutput: true });
  });
});
