import { App } from './game/app';

const app = new App(document.getElementById('stage') as HTMLElement);
// 개발 중 화면 확인용 (배포 빌드에는 들어가지 않음)
if (import.meta.env.DEV) {
  (window as unknown as { __lf: App }).__lf = app;
  void import('./core/hint').then((h) => ((window as unknown as { __lfHint: unknown }).__lfHint = h.pickHint));
}
