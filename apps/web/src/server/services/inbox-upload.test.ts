/**
 * Carga de fotos a la bandeja (PLAN.md, parte IA2) con almacenamiento simulado en memoria.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { InboxPhotoInput } from '@erp/db';
import type { FileStorage } from '@/integrations/storage/types';
import { isInboxKeyFor, newInboxKey, registerStoredInboxPhoto, uploadInboxPhoto, type InboxUploadDeps } from './inbox-upload';

const PROJECT = '8b2f0c1e-5d4a-4c3b-9a1e-2f6d7c8b9a01';
const OTHER = '22222222-2222-4222-8222-222222222222';
const EVENT = '33333333-3333-4333-8333-333333333333';
const USER = '44444444-4444-4444-8444-444444444444';
const jpeg = (text = 'foto') => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new TextEncoder().encode(text)]);

let files: Map<string, Uint8Array>;
let created: InboxPhotoInput[];
let deps: InboxUploadDeps;

beforeEach(() => {
  files = new Map();
  created = [];
  const storage: FileStorage = {
    provider: 'local',
    put: async (key, data) => void files.set(key, data),
    read: async (key) => {
      const data = files.get(key);
      if (!data) throw new Error('no existe');
      return Buffer.from(data);
    },
    remove: async (key) => void files.delete(key),
  };
  deps = {
    storage,
    maxBytes: 1024,
    findByHash: async (projectId, sha) => {
      const found = created.find((row) => row.projectId === projectId && row.sha256 === sha);
      return found ? { id: 'existente', originalFilename: found.originalFilename } : null;
    },
    create: async (input) => {
      created.push(input);
      return `bandeja-${created.length}`;
    },
    isUniqueViolation: () => false,
  };
});

const target = { projectId: PROJECT, eventId: EVENT, name: 'IMG_0001.jpg', uploadedBy: USER };

describe('bandeja de fotos', () => {
  it('solo acepta claves nuevas de la bandeja del mismo proyecto', () => {
    const key = newInboxKey(PROJECT, 'jpg');
    expect(key.startsWith(`evidencias/bandeja/${PROJECT}/`)).toBe(true);
    expect(isInboxKeyFor(key, PROJECT)).toBe(true);
    expect(isInboxKeyFor(key, OTHER)).toBe(false);
    expect(isInboxKeyFor(`evidencias/bandeja/${PROJECT}/../x.jpg`, PROJECT)).toBe(false);
  });

  it('guarda la foto enviada y la registra en el evento', async () => {
    const result = await uploadInboxPhoto(deps, { ...target, bytes: jpeg() });
    expect(result).toMatchObject({ ok: true, inboxId: 'bandeja-1', filename: 'IMG_0001.jpg' });
    expect(created[0]).toMatchObject({ projectId: PROJECT, eventId: EVENT, uploadedBy: USER, mimeType: 'image/jpeg' });
    expect(files.has(created[0]!.storageKey)).toBe(true);
  });

  it('rechaza archivos que no son fotos y las repetidas, sin dejar archivos', async () => {
    expect(await uploadInboxPhoto(deps, { ...target, bytes: new TextEncoder().encode('%PDF-1.7') })).toMatchObject({ ok: false, code: 'not_image' });
    await uploadInboxPhoto(deps, { ...target, bytes: jpeg() });
    const again = await uploadInboxPhoto(deps, { ...target, name: 'copia.jpg', bytes: jpeg() });
    expect(again).toMatchObject({ ok: false, code: 'duplicate' });
    expect(files.size).toBe(1);
  });

  it('registra una foto subida directamente y borra la inválida', async () => {
    const key = newInboxKey(PROJECT, 'jpg');
    files.set(key, jpeg('otra'));
    expect(await registerStoredInboxPhoto(deps, { ...target, key })).toMatchObject({ ok: true });

    const bad = newInboxKey(PROJECT, 'jpg');
    files.set(bad, new TextEncoder().encode('no es foto'));
    expect(await registerStoredInboxPhoto(deps, { ...target, key: bad })).toMatchObject({ ok: false, code: 'not_image' });
    expect(files.has(bad)).toBe(false);

    const foreign = newInboxKey(OTHER, 'jpg');
    files.set(foreign, jpeg('ajena'));
    expect(await registerStoredInboxPhoto(deps, { ...target, key: foreign })).toMatchObject({ ok: false, code: 'invalid_key' });
    expect(files.has(foreign)).toBe(true);
  });
});
