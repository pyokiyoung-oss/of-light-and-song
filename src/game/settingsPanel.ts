// 설정 창. 탭만으로 조작 (슬라이더 대신 작게/크게 버튼).
import { t } from '../content/strings';
import type { Settings } from '../core/save';

type VolKey = 'volumeMusic' | 'volumePuzzle' | 'volumeNature' | 'volumeUi';
const STEPS = 5;
type ToggleKey = 'vibration' | 'reduceMotion' | 'autoHint' | 'alwaysShowLabels';

export class SettingsPanel {
  private root: HTMLElement;
  isOpen = false;

  constructor(
    root: HTMLElement,
    private get: () => Settings,
    private set: (s: Settings) => void,
    private onTap: () => void,
  ) {
    this.root = root;
    // 바깥(어두운 부분)을 탭하면 닫힌다
    root.addEventListener('pointerdown', (e) => { if (e.target === root) { e.preventDefault(); this.close(); } });
  }

  open() {
    this.render();
    this.isOpen = true;
    this.root.classList.add('open');
    this.root.setAttribute('aria-hidden', 'false');
  }

  close() {
    this.onTap();
    this.isOpen = false;
    this.root.classList.remove('open');
    this.root.setAttribute('aria-hidden', 'true');
  }

  private render() {
    const s = this.get();
    const volRow = (key: VolKey, label: string) => {
      const level = Math.round(s[key] * STEPS);
      const dots = Array.from({ length: STEPS }, (_, k) => `<span class="dot${k < level ? ' on' : ''}"></span>`).join('');
      return `<div class="row"><span class="label">${label}</span><span class="ctl">
        <button data-vol="${key}" data-d="-1" aria-label="${label} ${t('settings.softer')}">${t('settings.softer')}</button>
        <span class="dots">${dots}</span>
        <button data-vol="${key}" data-d="1" aria-label="${label} ${t('settings.louder')}">${t('settings.louder')}</button>
      </span></div>`;
    };
    const toggleRow = (key: ToggleKey, label: string) => `<div class="row"><span class="label">${label}</span><span class="ctl">
        <button class="toggle${s[key] ? ' on' : ''}" data-toggle="${key}" aria-pressed="${s[key]}">${s[key] ? t('settings.on') : t('settings.off')}</button></span></div>`;
    this.root.innerHTML = `<div class="book"><div class="page">
      <h2>${t('settings.title')}</h2>
      ${volRow('volumeMusic', t('settings.music'))}
      ${volRow('volumePuzzle', t('settings.puzzle'))}
      ${volRow('volumeNature', t('settings.nature'))}
      ${volRow('volumeUi', t('settings.ui'))}
      ${toggleRow('vibration', t('settings.vibration'))}
      ${toggleRow('reduceMotion', t('settings.reduceMotion'))}
      ${toggleRow('autoHint', t('settings.autoHint'))}
      ${toggleRow('alwaysShowLabels', t('settings.labels'))}
      <button class="close" data-close="1">${t('settings.close')}</button>
    </div></div>`;
    this.root.querySelectorAll('button').forEach((b) => {
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const el = e.currentTarget as HTMLButtonElement;
        if (el.dataset.close) { this.close(); return; }
        const cur = this.get();
        if (el.dataset.vol) {
          const key = el.dataset.vol as VolKey;
          const lv = Math.max(0, Math.min(STEPS, Math.round(cur[key] * STEPS) + Number(el.dataset.d)));
          this.set({ ...cur, [key]: lv / STEPS });
        } else if (el.dataset.toggle) {
          const key = el.dataset.toggle as ToggleKey;
          this.set({ ...cur, [key]: !cur[key] });
        }
        this.onTap();
        this.render();
      });
    });
  }
}
