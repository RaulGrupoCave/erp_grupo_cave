/** Esquemas del cronograma y del checklist previo (PLAN.md, parte O1). */
import { describe, expect, it } from 'vitest';
import { activityFormSchema, checkCopySchema, checkFormSchema, checkMoveSchema, firstIssue, WHOLE_TEAM } from './schemas';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const EVENT = '22222222-2222-4222-8222-222222222222';
const WORKER = '33333333-3333-4333-8333-333333333333';
const ITEM_A = '44444444-4444-4444-8444-444444444444';
const ITEM_B = '55555555-5555-4555-8555-555555555555';

const base = { projectId: PROJECT, name: 'Montaje', startDate: '2026-12-10', endDate: '2026-12-11' };

describe('actividad', () => {
  it('convierte el formulario en los datos del repositorio', () => {
    const parsed = activityFormSchema.parse({ ...base, eventId: EVENT, responsible: WORKER, itemIds: `${ITEM_A}, ${ITEM_B}`, notes: ' nota ' });
    expect(parsed).toEqual({
      projectId: PROJECT,
      input: {
        name: 'Montaje',
        eventId: EVENT,
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        isMilestone: false,
        workerId: WORKER,
        wholeTeam: false,
        dependsOnId: null,
        notes: 'nota',
        itemIds: [ITEM_A, ITEM_B],
      },
    });
  });

  it('equipo completo y sin responsable', () => {
    expect(activityFormSchema.parse({ ...base, responsible: WHOLE_TEAM }).input).toMatchObject({ workerId: null, wholeTeam: true });
    expect(activityFormSchema.parse(base).input).toMatchObject({ workerId: null, wholeTeam: false, eventId: null, itemIds: [] });
  });

  it('un hito termina el mismo día y no exige fecha de fin', () => {
    const parsed = activityFormSchema.parse({ ...base, endDate: '', isMilestone: 'on' });
    expect(parsed.input).toMatchObject({ isMilestone: true, startDate: '2026-12-10', endDate: '2026-12-10' });
  });

  it('rechaza datos incompletos o no válidos', () => {
    const issue = (values: Record<string, string>) => {
      const result = activityFormSchema.safeParse(values);
      return result.success ? null : firstIssue(result.error);
    };
    expect(issue({ ...base, name: '  ' })).toBe('El nombre es obligatorio.');
    expect(issue({ ...base, endDate: '' })).toBe('La fecha de fin es obligatoria.');
    expect(issue({ ...base, endDate: '2026-12-01' })).toBe('La fecha de fin no puede ser anterior a la de inicio.');
    expect(issue({ ...base, startDate: '10/12/2026' })).toBe('La fecha de inicio: fecha no válida.');
    expect(issue({ ...base, responsible: 'alguien' })).toBe('Responsable no válido.');
    expect(issue({ ...base, itemIds: 'no-es-un-id' })).toBe('Ítems no válidos.');
  });
});

describe('control previo', () => {
  it('interpreta la fecha límite en hora de Guayaquil', () => {
    const parsed = checkFormSchema.parse({ projectId: PROJECT, description: ' Prueba de sonido ', dueAt: '2026-12-10T08:30' });
    expect(parsed).toEqual({ projectId: PROJECT, description: 'Prueba de sonido', eventId: null, workerId: null, dueAt: new Date('2026-12-10T13:30:00Z') });
    expect(checkFormSchema.parse({ projectId: PROJECT, description: 'x', dueAt: '' }).dueAt).toBeNull();
  });

  it('rechaza descripción vacía y fechas no válidas', () => {
    expect(checkFormSchema.safeParse({ projectId: PROJECT, description: '' }).success).toBe(false);
    expect(checkFormSchema.safeParse({ projectId: PROJECT, description: 'x', dueAt: 'mañana' }).success).toBe(false);
  });

  it('mover y copiar', () => {
    expect(checkMoveSchema.safeParse({ id: EVENT, direction: 'up' }).success).toBe(true);
    expect(checkMoveSchema.safeParse({ id: EVENT, direction: 'left' }).success).toBe(false);
    expect(checkCopySchema.parse({ projectId: PROJECT, fromEventId: EVENT, toEventId: WORKER })).toEqual({
      projectId: PROJECT,
      fromEventId: EVENT,
      toEventId: WORKER,
    });
    expect(checkCopySchema.safeParse({ projectId: PROJECT, fromEventId: EVENT, toEventId: EVENT }).success).toBe(false);
  });
});
