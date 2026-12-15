// 브라우저 저장소 연결. 막혀 있으면(사생활 보호 모드·삽입된 화면 등) 메모리에만 둔다.
import type { StorageLike } from '../core/save';

export function browserStorage(): StorageLike {
  try {
    const ls = window.localStorage;
    const k = '__lf_test__';
    ls.setItem(k, '1'); ls.removeItem(k);
    return ls;
  } catch {
    const mem: Record<string, string> = {};
    return { getItem: (key) => mem[key] ?? null, setItem: (key, v) => { mem[key] = v; } };
  }
}
