import { describe, expect, it } from 'vitest';
import { planSync } from './cloudSync';

describe('planSync', () => {
  it('ничего не делает, если сохранения нет ни локально, ни в облаке', () => {
    expect(planSync({ savedAt: null, syncedAt: null, knownCloudRevision: null }, { exists: false, revision: 0 })).toBe('noop');
  });

  it('закачивает локальное сохранение, если в облаке слота ещё нет', () => {
    expect(planSync({ savedAt: 100, syncedAt: null, knownCloudRevision: null }, { exists: false, revision: 0 })).toBe('upload');
  });

  it('скачивает облачное сохранение, если локального слота ещё нет', () => {
    expect(planSync({ savedAt: null, syncedAt: null, knownCloudRevision: null }, { exists: true, revision: 3 })).toBe('download');
  });

  it('ничего не делает, если локальное и облачное уже совпадают с последней синхронизации', () => {
    expect(planSync({ savedAt: 100, syncedAt: 100, knownCloudRevision: 5 }, { exists: true, revision: 5 })).toBe('noop');
  });

  it('закачивает локальное, если оно продвинулось дальше, а облако с тех пор не менялось', () => {
    expect(planSync({ savedAt: 200, syncedAt: 100, knownCloudRevision: 5 }, { exists: true, revision: 5 })).toBe('upload');
  });

  it('сообщает о конфликте, если облачная ревизия выросла с другого устройства', () => {
    expect(planSync({ savedAt: 100, syncedAt: 100, knownCloudRevision: 5 }, { exists: true, revision: 6 })).toBe('conflict');
  });

  it('сообщает о конфликте, если это устройство никогда не синхронизировало слот, а в облаке уже что-то есть', () => {
    expect(planSync({ savedAt: 100, syncedAt: null, knownCloudRevision: null }, { exists: true, revision: 1 })).toBe('conflict');
  });
});
