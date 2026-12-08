import type { ChallengeRank, ChallengeResult } from '../game/ChallengeManager.ts';

export interface ChallengeResultModalHandlers {
  onRetry: () => void;
  onReturnTitle: () => void;
}

const RANK_THEME: Record<ChallengeRank, { gradient: string; border: string; text: string }> = {
  S: {
    gradient: 'linear-gradient(135deg, #fde047, #f59e0b, #ec4899)',
    border: '#fef08a',
    text: '#fff',
  },
  A: {
    gradient: 'linear-gradient(135deg, #a855f7, #ec4899)',
    border: '#f0abfc',
    text: '#fff',
  },
  B: {
    gradient: 'linear-gradient(135deg, #0284c7, #38bdf8)',
    border: '#7dd3fc',
    text: '#fff',
  },
  C: {
    gradient: 'linear-gradient(135deg, #334155, #475569)',
    border: '#94a3b8',
    text: '#e2e8f0',
  },
};

/**
 * 3分間チャレンジモード終了時のリザルトモーダル
 */
export class ChallengeResultModal {
  private readonly root: HTMLDivElement;
  private readonly reasonEl: HTMLElement;
  private readonly rankBadgeEl: HTMLElement;
  private readonly scoreEl: HTMLElement;
  private readonly newRecordEl: HTMLElement;
  private readonly breakdownEl: HTMLElement;
  private readonly retryBtnEl: HTMLButtonElement;
  private readonly titleBtnEl: HTMLButtonElement;

  private opened = false;

  constructor(container: HTMLElement, handlers: ChallengeResultModalHandlers) {
    this.root = document.createElement('div');
    this.root.dataset.challengeResult = 'modal';
    this.root.style.cssText = [
      'display: none',
      'pointer-events: auto',
      'position: absolute',
      'inset: 0',
      'z-index: 46',
      'background: rgba(5, 8, 16, 0.84)',
      'backdrop-filter: blur(8px)',
      'align-items: center',
      'justify-content: center',
      'padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
    ].join(';');

    this.root.innerHTML = `
      <div data-challenge-result="panel" style="width:min(460px, 100%); max-height:min(88vh, 88dvh); overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; background:#0f172a; border:1px solid rgba(251,191,36,0.55); border-radius:16px; padding:16px; color:#f8fafc; box-shadow:0 18px 52px rgba(0,0,0,0.85); display:flex; flex-direction:column; gap:12px;">
        <div style="text-align:center; display:flex; flex-direction:column; align-items:center; gap:6px;">
          <div style="font-size:11px; font-weight:800; letter-spacing:0.12em; color:#7dd3fc;">3 MINUTE CHALLENGE RESULT</div>
          <h2 data-cr="reason" style="margin:0; font-size:22px; font-weight:900; color:#fde047;">⏱️ タイムアップ！</h2>
        </div>

        <div style="display:flex; align-items:center; justify-content:center; gap:14px; background:rgba(30,41,59,0.72); border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:12px;">
          <div data-cr="rank" style="width:64px; height:64px; border-radius:14px; border:2px solid #fef08a; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:900; flex-shrink:0; box-shadow:0 0 20px rgba(251,191,36,0.4);">
            <span style="font-size:10px; opacity:0.9;">RANK</span>
            <span data-cr="rank-letter" style="font-size:28px; line-height:1;">S</span>
          </div>
          <div style="display:flex; flex-direction:column; gap:4px; min-width:0;">
            <div style="font-size:11px; color:#94a3b8; font-weight:700;">総合スコア</div>
            <div data-cr="score" style="font-size:28px; font-weight:900; color:#fde047; line-height:1.1;">0 pt</div>
            <div data-cr="new-record" class="cp-nowrap" style="display:none; align-self:flex-start; background:linear-gradient(90deg, #ec4899, #f59e0b); color:#fff; font-size:10px; font-weight:900; padding:2px 8px; border-radius:999px; box-shadow:0 0 12px rgba(236,72,153,0.6);">🌟 NEW RECORD!</div>
          </div>
        </div>

        <div style="background:rgba(30,41,59,0.6); border-radius:10px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
          <div style="font-size:11px; font-weight:700; color:#94a3b8;">スコア内訳</div>
          <div data-cr="breakdown" style="display:flex; flex-direction:column; gap:5px; font-size:12.5px;"></div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button data-challenge-result="retry" type="button" style="padding:11px 10px; border-radius:10px; border:1px solid #fef08a; background:linear-gradient(135deg, #f59e0b, #ea580c); color:#fff; font-size:13px; font-weight:900; cursor:pointer; box-shadow:0 4px 14px rgba(245,158,11,0.4);">🔁 もう一度挑戦</button>
          <button data-challenge-result="title" type="button" style="padding:11px 10px; border-radius:10px; border:1px solid rgba(148,163,184,0.45); background:#1e293b; color:#e2e8f0; font-size:13px; font-weight:800; cursor:pointer;">🏠 タイトルへ戻る</button>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.reasonEl = this.root.querySelector('[data-cr="reason"]') as HTMLElement;
    this.rankBadgeEl = this.root.querySelector('[data-cr="rank"]') as HTMLElement;
    this.scoreEl = this.root.querySelector('[data-cr="score"]') as HTMLElement;
    this.newRecordEl = this.root.querySelector('[data-cr="new-record"]') as HTMLElement;
    this.breakdownEl = this.root.querySelector('[data-cr="breakdown"]') as HTMLElement;
    this.retryBtnEl = this.root.querySelector('[data-challenge-result="retry"]') as HTMLButtonElement;
    this.titleBtnEl = this.root.querySelector('[data-challenge-result="title"]') as HTMLButtonElement;

    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => e.stopPropagation());

    this.retryBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onRetry();
    });
    this.titleBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onReturnTitle();
    });
  }

  /**
   * チャレンジ結果を表示する
   */
  public open(result: ChallengeResult, isNewRecord: boolean): void {
    this.opened = true;
    this.reasonEl.textContent =
      result.reason === 'timeup' ? '⏱️ タイムアップ！' : '🪙 メダル切れ終了！';

    const theme = RANK_THEME[result.rank];
    this.rankBadgeEl.style.background = theme.gradient;
    this.rankBadgeEl.style.borderColor = theme.border;
    this.rankBadgeEl.style.color = theme.text;
    const letterEl = this.rankBadgeEl.querySelector('[data-cr="rank-letter"]') as HTMLElement;
    letterEl.textContent = result.rank;

    this.scoreEl.textContent = `${result.totalScore.toLocaleString()} pt`;
    this.newRecordEl.style.display = isNewRecord ? 'inline-block' : 'none';

    const rows: Array<{ label: string; detail: string; pts: number }> = [
      { label: '獲得メダル', detail: `${result.wonMedals} 枚 × 10`, pts: result.wonPoints },
      { label: '残り時間ボーナス', detail: `${result.remainSec} 秒 × 5`, pts: result.remainPoints },
      { label: 'JP 達成回数', detail: `${result.jackpots} 回 × 500`, pts: result.jackpotPoints },
      { label: 'ジャスト投入', detail: `${result.justCount} 回 × 15`, pts: result.justPoints },
      { label: '最大コンボ', detail: `${result.maxCombo} × 8`, pts: result.comboPoints },
    ];

    this.breakdownEl.innerHTML = rows
      .map(
        (r) => `
        <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid rgba(255,255,255,0.06); padding-bottom:4px;">
          <span style="color:#cbd5e1;">${r.label} <span style="color:#64748b; font-size:11px;">(${r.detail})</span></span>
          <strong style="color:#ffd166;">+${r.pts.toLocaleString()} pt</strong>
        </div>
      `
      )
      .join('');

    this.root.style.display = 'flex';
  }

  /**
   * リザルトモーダルを閉じる
   */
  public close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.root.style.display = 'none';
  }

  /**
   * 表示中か返す
   */
  public isOpen(): boolean {
    return this.opened;
  }

  /**
   * DOM 要素を破棄する
   */
  public dispose(): void {
    this.root.remove();
  }
}
