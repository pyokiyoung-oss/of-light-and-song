// 화면 문구는 모두 strings.ko.json 한 곳에서 관리한다.
import ko from './strings.ko.json';

export type StringKey = keyof typeof ko;
export function t(key: StringKey): string {
  return ko[key];
}
