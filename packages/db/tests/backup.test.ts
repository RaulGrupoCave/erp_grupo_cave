import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { copyName, filterRestoreList, readRetention, resolveBackupDir, safeObjectPath, selectExpired } from '../scripts/backup/lib.ts';

describe('respaldos: nombre de la copia', () => {
  it('usa la hora de Guayaquil (UTC−5)', () => {
    expect(copyName(new Date('2026-12-07T04:30:00Z'))).toBe('2026-12-06_2330');
    expect(copyName(new Date('2026-01-01T05:05:00Z'))).toBe('2026-01-01_0005');
  });
});

describe('respaldos: retención semanal', () => {
  /** Copias de cada domingo desde el 2026-01-04 durante `weeks` semanas. */
  function sundays(weeks: number): string[] {
    const start = Date.UTC(2026, 0, 4, 12);
    return Array.from({ length: weeks }, (_, index) => new Date(start + index * 7 * 86_400_000).toISOString().slice(0, 10) + '_2300');
  }

  it('no borra nada mientras haya pocas copias', () => {
    expect(selectExpired(sundays(8))).toEqual([]);
  });

  it('conserva las 8 últimas y la primera de cada uno de los 12 últimos meses', () => {
    const all = sundays(80);
    const expired = selectExpired(all);
    const kept = all.filter((name) => !expired.includes(name));
    for (const name of all.slice(-8)) expect(kept).toContain(name);
    const months = new Set(kept.map((name) => name.slice(0, 7)));
    const firsts = kept.filter((name) => !all.slice(-8).includes(name));
    expect(firsts.every((name) => all.find((other) => other.slice(0, 7) === name.slice(0, 7)) === name)).toBe(true);
    expect(months.size).toBe(12);
    expect(kept.length).toBeLessThanOrEqual(8 + 12);
    expect(expired.length).toBe(all.length - kept.length);
  });

  it('ignora carpetas incompletas o ajenas', () => {
    const names = [...sundays(20), '2026-01-04_2300.incompleto', 'otra-carpeta'];
    const expired = selectExpired(names, { weekly: 2, monthly: 1 });
    expect(expired).not.toContain('2026-01-04_2300.incompleto');
    expect(expired).not.toContain('otra-carpeta');
  });

  it('lee la política de BACKUP_KEEP_WEEKLY y BACKUP_KEEP_MONTHLY', () => {
    expect(readRetention({})).toEqual({ weekly: 8, monthly: 12 });
    expect(readRetention({ BACKUP_KEEP_WEEKLY: '4', BACKUP_KEEP_MONTHLY: '6' })).toEqual({ weekly: 4, monthly: 6 });
    expect(() => readRetention({ BACKUP_KEEP_WEEKLY: '0' })).toThrow();
  });
});

describe('respaldos: rutas y restauración', () => {
  it('arma rutas locales seguras y rechaza las peligrosas', () => {
    expect(safeObjectPath('C:/r', 'evidencias', 'a/b.jpg')).toBe(path.join('C:/r', 'evidencias', 'a', 'b.jpg'));
    expect(() => safeObjectPath('C:/r', 'evidencias', '../x.jpg')).toThrow();
    expect(() => safeObjectPath('C:/r', 'evidencias', 'a//b.jpg')).toThrow();
    expect(() => safeObjectPath('C:/r', 'evidencias', 'C:x.jpg')).toThrow();
  });

  it('resuelve la carpeta desde --dir o BACKUP_DIR', () => {
    expect(resolveBackupDir(undefined, {})).toBeNull();
    expect(resolveBackupDir('copias', { INIT_CWD: 'C:/repo' })).toBe(path.resolve('C:/repo', 'copias'));
    expect(resolveBackupDir(undefined, { BACKUP_DIR: 'D:/Respaldos', INIT_CWD: 'C:/repo' })).toBe(path.resolve('D:/Respaldos'));
  });

  it('omite solo las políticas de roles que no existen en la base de destino', () => {
    const list = ['84; 2615 18336 SCHEMA - erp postgres', '4379; 3256 19027 POLICY erp activities erp_app_all postgres', '4400; 0 0 TABLE erp clients postgres'].join('\n');
    const { list: filtered, skipped } = filterRestoreList(list, ['erp_app']);
    expect(skipped).toHaveLength(1);
    expect(filtered.split('\n')[1]).toMatch(/^;4379/);
    expect(filtered.split('\n')[2]).toBe('4400; 0 0 TABLE erp clients postgres');
    expect(filterRestoreList(list, []).skipped).toEqual([]);
  });
});
