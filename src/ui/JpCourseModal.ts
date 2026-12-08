import type { JpCourseId } from '../core/Config.ts';

export interface JpCourseModalHandlers {
  onSelectCourse: (course: JpCourseId) => void;
  onResolveDoubleUp: (challenge: boolean) => void;
}

type ModalMode = 'none' | 'course' | 'doubleup';

/**
 * JP コース選択（堅実 vs ハイリスク）および通常配当 50/50 ダブルアップ選択オーバーレイ
 */
export class JpCourseModal {
  private readonly root: HTMLDivElement;
  private readonly titleEl: HTMLElement;
  private readonly timerLabelEl: HTMLElement;
  private readonly timerBarEl: HTMLElement;
  private readonly courseWrapEl: HTMLElement;
  private readonly doubleUpWrapEl: HTMLElement;
  private readonly stableGrandEl: HTMLElement;
  private readonly highRiskGrandEl: HTMLElement;
  private readonly doubleUpSummaryEl: HTMLElement;
  private readonly keepBtnEl: HTMLButtonElement;
  private readonly challengeBtnEl: HTMLButtonElement;

  private mode: ModalMode = 'none';

  constructor(container: HTMLElement, handlers: JpCourseModalHandlers) {
    this.root = document.createElement('div');
    this.root.dataset.jpOverlay = 'modal';
    this.root.style.cssText = [
      'display: none',
      'pointer-events: auto',
      'position: absolute',
      'inset: 0',
      'z-index: 36',
      'background: linear-gradient(180deg, rgba(5,8,16,0.12) 0%, rgba(5,8,16,0.72) 48%, rgba(5,8,16,0.88) 100%)',
      'align-items: flex-end',
      'justify-content: center',
      'padding: max(10px, env(safe-area-inset-top)) max(10px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left))',
    ].join(';');

    this.root.innerHTML = `
      <div data-jp-overlay="panel" style="width:min(540px, 100%); max-height:min(62vh, 520px); overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; background:rgba(15,23,42,0.94); border:1px solid rgba(251,191,36,0.55); border-radius:16px; padding:14px; color:#f8fafc; box-shadow:0 16px 48px rgba(0,0,0,0.82); backdrop-filter:blur(8px); display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <strong data-jp-ui="title" style="font-size:15px; color:#fde047;">🎰 JP ルーレット コース選択</strong>
          <span data-jp-ui="timer-label" class="cp-nowrap" style="font-size:12px; font-weight:800; color:#7dd3fc; background:rgba(2,132,199,0.28); border:1px solid rgba(56,189,248,0.45); border-radius:999px; padding:2px 9px;">残り 10s</span>
        </div>

        <div style="width:100%; height:5px; border-radius:999px; background:rgba(255,255,255,0.12); overflow:hidden;">
          <div data-jp-ui="timer-bar" style="width:100%; height:100%; background:linear-gradient(90deg, #38bdf8, #fbbf24); transition:width 0.08s linear;"></div>
        </div>

        <div data-jp-ui="course-wrap" style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:10px;">
          <button data-jp-course="STABLE" type="button" style="text-align:left; background:linear-gradient(145deg, rgba(30,58,138,0.72), rgba(15,23,42,0.92)); border:1px solid rgba(56,189,248,0.65); border-radius:12px; padding:11px 12px; color:#f8fafc; cursor:pointer; display:flex; flex-direction:column; gap:5px;">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:14px; font-weight:900; color:#7dd3fc;">🛡️ 堅実コース</span>
              <span style="font-size:10px; font-weight:800; color:#bae6fd; background:rgba(2,132,199,0.45); border-radius:6px; padding:2px 6px;">安定配当</span>
            </div>
            <div style="font-size:11.5px; color:#e2e8f0; line-height:1.45;">
              <div>・ハズレなし（最低 30枚）</div>
              <div>・GRAND JP：<strong data-jp-ui="stable-grand" style="color:#fde047;">300枚</strong></div>
              <div>・MINI JP：120枚 ／ 逆転昇格率：<strong>18%</strong></div>
            </div>
          </button>

          <button data-jp-course="HIGH_RISK" type="button" style="text-align:left; background:linear-gradient(145deg, rgba(112,26,117,0.76), rgba(15,23,42,0.94)); border:1px solid rgba(232,121,249,0.75); border-radius:12px; padding:11px 12px; color:#f8fafc; cursor:pointer; display:flex; flex-direction:column; gap:5px; box-shadow:0 0 18px rgba(217,70,239,0.22);">
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span style="font-size:14px; font-weight:900; color:#f0abfc;">🔥 ハイリスク</span>
              <span style="font-size:10px; font-weight:800; color:#fef08a; background:rgba(217,119,6,0.65); border-radius:6px; padding:2px 6px;">JP 2倍!</span>
            </div>
            <div style="font-size:11.5px; color:#f5d0fe; line-height:1.45;">
              <div>・OUT（+10枚）あり／通常配当UP</div>
              <div>・GRAND JP ×2：<strong data-jp-ui="highrisk-grand" style="color:#fde047;">600枚</strong></div>
              <div>・MINI JP：180枚 ／ 逆転昇格率：<strong style="color:#fde047;">28%</strong></div>
            </div>
          </button>
        </div>

        <div data-jp-ui="doubleup-wrap" style="display:none; flex-direction:column; gap:10px;">
          <div data-jp-ui="doubleup-summary" style="font-size:13px; color:#e2e8f0; line-height:1.5; background:rgba(30,41,59,0.75); border:1px solid rgba(255,255,255,0.12); border-radius:10px; padding:10px 12px; text-align:center;"></div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <button data-jp-doubleup="keep" type="button" style="padding:11px 8px; border-radius:10px; border:1px solid rgba(52,211,153,0.7); background:rgba(6,78,59,0.85); color:#d1fae5; font-size:13px; font-weight:800; cursor:pointer;">💰 そのまま獲得</button>
            <button data-jp-doubleup="challenge" type="button" style="padding:11px 8px; border-radius:10px; border:1px solid rgba(251,191,36,0.85); background:linear-gradient(135deg, #d97706, #db2777); color:#fff; font-size:13px; font-weight:900; cursor:pointer; box-shadow:0 0 16px rgba(219,39,119,0.45);">🔥 2倍に挑戦！</button>
          </div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.titleEl = this.root.querySelector('[data-jp-ui="title"]') as HTMLElement;
    this.timerLabelEl = this.root.querySelector('[data-jp-ui="timer-label"]') as HTMLElement;
    this.timerBarEl = this.root.querySelector('[data-jp-ui="timer-bar"]') as HTMLElement;
    this.courseWrapEl = this.root.querySelector('[data-jp-ui="course-wrap"]') as HTMLElement;
    this.doubleUpWrapEl = this.root.querySelector('[data-jp-ui="doubleup-wrap"]') as HTMLElement;
    this.stableGrandEl = this.root.querySelector('[data-jp-ui="stable-grand"]') as HTMLElement;
    this.highRiskGrandEl = this.root.querySelector('[data-jp-ui="highrisk-grand"]') as HTMLElement;
    this.doubleUpSummaryEl = this.root.querySelector('[data-jp-ui="doubleup-summary"]') as HTMLElement;
    this.keepBtnEl = this.root.querySelector('[data-jp-doubleup="keep"]') as HTMLButtonElement;
    this.challengeBtnEl = this.root.querySelector('[data-jp-doubleup="challenge"]') as HTMLButtonElement;

    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => e.stopPropagation());

    const courseBtns = this.root.querySelectorAll('[data-jp-course]') as NodeListOf<HTMLButtonElement>;
    courseBtns.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.mode !== 'course') return;
        const course = btn.dataset.jpCourse as JpCourseId;
        handlers.onSelectCourse(course);
      });
    });

    this.keepBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.mode !== 'doubleup') return;
      handlers.onResolveDoubleUp(false);
    });
    this.challengeBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.mode !== 'doubleup') return;
      handlers.onResolveDoubleUp(true);
    });
  }

  /**
   * JP コース選択画面を表示する
   */
  public openCourseSelect(progressiveAmount: number): void {
    this.mode = 'course';
    this.titleEl.textContent = '🎰 JP ルーレット コース選択';
    this.stableGrandEl.textContent = `${progressiveAmount}枚`;
    this.highRiskGrandEl.textContent = `${progressiveAmount * 2}枚`;
    this.courseWrapEl.style.display = 'grid';
    this.doubleUpWrapEl.style.display = 'none';
    this.updateTimer(10, 10);
    this.root.style.display = 'flex';
  }

  /**
   * 通常配当ダブルアップ選択画面を表示する
   */
  public openDoubleUp(baseAmount: number): void {
    this.mode = 'doubleup';
    this.titleEl.textContent = '⚡ 50/50 ダブルアップ挑戦！';
    this.doubleUpSummaryEl.innerHTML = `現在 <strong style="color:#4ade80;">+${baseAmount}枚</strong> 獲得！<br>成功率 50% で <strong style="color:#fde047;">+${baseAmount * 2}枚</strong> に倍増！（失敗時は 0枚）`;
    this.courseWrapEl.style.display = 'none';
    this.doubleUpWrapEl.style.display = 'flex';
    this.updateTimer(5, 5);
    this.root.style.display = 'flex';
  }

  /**
   * 残り時間ゲージと秒数表示を更新する
   */
  public updateTimer(remainSec: number, maxSec: number): void {
    if (this.mode === 'none') return;
    const clamped = Math.max(0, remainSec);
    const pct = maxSec > 0 ? Math.min(100, (clamped / maxSec) * 100) : 0;
    this.timerLabelEl.textContent = `残り ${Math.ceil(clamped)}s`;
    this.timerBarEl.style.width = `${pct.toFixed(1)}%`;
    this.timerBarEl.style.background =
      clamped <= 2.5
        ? 'linear-gradient(90deg, #ef4444, #f97316)'
        : 'linear-gradient(90deg, #38bdf8, #fbbf24)';
  }

  /**
   * オーバーレイを閉じる
   */
  public close(): void {
    if (this.mode === 'none') return;
    this.mode = 'none';
    this.root.style.display = 'none';
  }

  /**
   * 現在オーバーレイ表示中か返す
   */
  public isOpen(): boolean {
    return this.mode !== 'none';
  }

  /**
   * DOM 要素を破棄する
   */
  public dispose(): void {
    this.root.remove();
  }
}
