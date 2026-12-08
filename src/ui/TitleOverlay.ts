import { APP_VERSION, CONFIG } from '../core/Config.ts';
import type { ChallengeBestRecord } from '../core/GameState.ts';

export interface TitleOverlayHandlers {
  onStartFree: () => void;
  onStartChallenge: () => void;
  onOpenSettings: () => void;
  onOpenHelp: () => void;
  isSettingsOpen: () => boolean;
}

/**
 * 起動時に 3D 筐体のデモ背景上へ表示するタイトル画面オーバーレイ（フリー／3分間チャレンジ2モード入口）
 */
export class TitleOverlay {
  private readonly root: HTMLDivElement;
  private readonly startFreeBtnEl: HTMLButtonElement;
  private readonly startChallengeBtnEl: HTMLButtonElement;
  private readonly helpBtnEl: HTMLButtonElement;
  private readonly settingsBtnEl: HTMLButtonElement;
  private readonly continueBadgeEl: HTMLElement;
  private readonly challengeRecordBadgeEl: HTMLElement;
  private readonly handlers: TitleOverlayHandlers;

  private visible = true;
  private hideTimerId: number | null = null;

  constructor(container: HTMLElement, handlers: TitleOverlayHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.dataset.title = 'overlay';
    this.root.style.cssText = [
      'position: absolute',
      'inset: 0',
      'z-index: 20',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'align-items: stretch',
      'padding: max(14px, env(safe-area-inset-top)) max(14px, env(safe-area-inset-right)) max(14px, env(safe-area-inset-bottom)) max(14px, env(safe-area-inset-left))',
      'background: radial-gradient(circle at 50% 42%, rgba(11,16,32,0.36), rgba(6,10,20,0.78) 78%)',
      'backdrop-filter: blur(2px)',
      'transition: opacity 0.45s ease',
      'opacity: 1',
      'pointer-events: auto',
    ].join(';');

    this.root.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <div class="cp-nowrap" style="background:rgba(10,15,28,0.72); border:1px solid rgba(0,229,255,0.4); border-radius:999px; padding:5px 12px; font-size:11px; font-weight:700; color:#7dd3fc; letter-spacing:0.06em;">
          アーケード物理メダルゲーム
        </div>
        <div style="display:flex; gap:6px; align-items:center;">
          <button data-title="help-btn" type="button" title="遊び方・ルールを見る" aria-label="遊び方・ルールを見る" style="background:rgba(10,15,28,0.85); border:1px solid rgba(56,189,248,0.45); border-radius:10px; color:#7dd3fc; font-size:15px; font-weight:900; cursor:pointer; padding:7px 12px; line-height:1; box-shadow:0 2px 10px rgba(0,0,0,0.4);">
            ?
          </button>
          <button data-title="settings-btn" type="button" title="設定・プレイ記録を開く" aria-label="設定・プレイ記録を開く" style="background:rgba(10,15,28,0.85); border:1px solid rgba(255,255,255,0.28); border-radius:10px; color:#f8fafc; font-size:16px; cursor:pointer; padding:7px 11px; line-height:1; box-shadow:0 2px 10px rgba(0,0,0,0.4);">
            ⚙️
          </button>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; gap:14px; padding:0 10px;">
        <div style="display:flex; flex-direction:column; align-items:center; gap:8px;">
          <div style="font-size:clamp(11px, 2.5vw, 13px); font-weight:800; letter-spacing:0.22em; color:#38bdf8; text-shadow:0 0 12px rgba(56,189,248,0.75);">
            ARCADE MEDAL PUSHER
          </div>
          <h1 style="margin:0; font-size:clamp(28px, 7.2vw, 52px); font-weight:900; letter-spacing:0.06em; line-height:1.15; background:linear-gradient(180deg, #fff7cc 0%, #fbbf24 52%, #f59e0b 100%); -webkit-background-clip:text; background-clip:text; color:transparent; filter:drop-shadow(0 0 18px rgba(251,191,36,0.55)) drop-shadow(0 4px 10px rgba(0,0,0,0.9));">
            3D コインプッシャー
          </h1>
          <div style="height:3px; width:min(260px, 68vw); border-radius:999px; background:linear-gradient(90deg, transparent, #00e5ff, #ff2a85, #fbbf24, transparent); box-shadow:0 0 12px rgba(0,229,255,0.65);"></div>
        </div>

        <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:6px;">
          <div data-title="continue-badge" class="cp-nowrap" style="display:none; background:rgba(15,23,42,0.88); border:1px solid rgba(251,191,36,0.55); border-radius:999px; padding:5px 13px; font-size:11.5px; font-weight:700; color:#fde68a; box-shadow:0 2px 12px rgba(0,0,0,0.5);">
            💾 続きから（所持メダル：100枚）
          </div>
          <div data-title="challenge-record-badge" class="cp-nowrap" style="display:none; background:rgba(15,23,42,0.88); border:1px solid rgba(56,189,248,0.55); border-radius:999px; padding:5px 13px; font-size:11.5px; font-weight:700; color:#7dd3fc; box-shadow:0 2px 12px rgba(0,0,0,0.5);">
            🏆 BEST：0pt
          </div>
        </div>

        <div style="display:flex; flex-direction:column; gap:10px; width:min(320px, 100%); align-items:stretch;">
          <button data-title="start-free-btn" type="button" class="cp-title-start-btn cp-nowrap" style="background:linear-gradient(135deg, #fbbf24 0%, #f59e0b 50%, #ea580c 100%); border:2px solid #fef08a; border-radius:999px; padding:13px 22px; font-size:clamp(16px, 4vw, 20px); font-weight:900; letter-spacing:0.06em; color:#fff; text-shadow:0 2px 6px rgba(120,53,15,0.85); cursor:pointer;">
            🪙 フリープレイ
          </button>

          <button data-title="start-challenge-btn" type="button" class="cp-nowrap" style="background:linear-gradient(135deg, rgba(2,132,199,0.92), rgba(124,58,237,0.92)); border:1.5px solid #7dd3fc; border-radius:999px; padding:11px 18px; font-size:clamp(14px, 3.6vw, 17px); font-weight:900; letter-spacing:0.04em; color:#fff; text-shadow:0 2px 6px rgba(15,23,42,0.85); cursor:pointer; box-shadow:0 4px 18px rgba(56,189,248,0.4);">
            ⏱️ 3分間チャレンジ（初期${CONFIG.CHALLENGE.INITIAL_CREDITS}枚）
          </button>
        </div>

        <div style="font-size:11.5px; color:#cbd5e1; text-shadow:0 1px 4px rgba(0,0,0,0.9); opacity:0.9;">
          Space / Enter でフリープレイ開始
        </div>
      </div>

      <div style="display:flex; justify-content:space-between; align-items:flex-end; gap:8px;">
        <div style="font-size:11px; color:#94a3b8; text-shadow:0 1px 3px rgba(0,0,0,0.8);">
          ※ 音声が再生されます
        </div>
        <div data-title="version-badge" class="cp-version-badge cp-nowrap" style="background:rgba(10,15,28,0.88); border:1px solid rgba(56,189,248,0.58); border-radius:999px; color:#e0f2fe; font-weight:700; letter-spacing:0.04em; backdrop-filter:blur(6px); box-shadow:0 2px 10px rgba(0,0,0,0.45);">
          ver ${APP_VERSION}
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.startFreeBtnEl = this.root.querySelector('[data-title="start-free-btn"]') as HTMLButtonElement;
    this.startChallengeBtnEl = this.root.querySelector('[data-title="start-challenge-btn"]') as HTMLButtonElement;
    this.helpBtnEl = this.root.querySelector('[data-title="help-btn"]') as HTMLButtonElement;
    this.settingsBtnEl = this.root.querySelector(
      '[data-title="settings-btn"]'
    ) as HTMLButtonElement;
    this.continueBadgeEl = this.root.querySelector('[data-title="continue-badge"]') as HTMLElement;
    this.challengeRecordBadgeEl = this.root.querySelector(
      '[data-title="challenge-record-badge"]'
    ) as HTMLElement;

    const stopPointer = (el: Element): void => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    };
    stopPointer(this.root);

    this.startFreeBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.triggerStartFree();
    });

    this.startChallengeBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.triggerStartChallenge();
    });

    this.helpBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onOpenHelp();
    });

    this.settingsBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onOpenSettings();
    });

    window.addEventListener('keydown', this.handleKeyDown, true);
  }

  /**
   * タイトル画面が表示中か返す
   */
  public isVisible(): boolean {
    return this.visible;
  }

  /**
   * セーブデータ有無に応じて「続きから（所持メダル：〇〇枚）」バッジを更新する
   */
  public setContinueInfo(hasSave: boolean, credits: number): void {
    if (!hasSave) {
      this.continueBadgeEl.style.display = 'none';
      return;
    }
    this.continueBadgeEl.textContent = `💾 続きから（所持メダル：${credits}枚）`;
    this.continueBadgeEl.style.display = 'inline-block';
  }

  /**
   * チャレンジモードの自己ベスト記録バッジを更新する
   */
  public setChallengeRecord(record: ChallengeBestRecord): void {
    if (record.playCount <= 0 && record.bestScore <= 0) {
      this.challengeRecordBadgeEl.style.display = 'none';
      return;
    }
    this.challengeRecordBadgeEl.textContent = `🏆 チャレンジBEST：${record.bestScore.toLocaleString()}pt (${record.bestRank})`;
    this.challengeRecordBadgeEl.style.display = 'inline-block';
  }

  /**
   * タイトル画面を再表示する
   */
  public show(): void {
    if (this.hideTimerId !== null) {
      window.clearTimeout(this.hideTimerId);
      this.hideTimerId = null;
    }
    this.visible = true;
    this.root.style.display = 'flex';
    this.root.style.pointerEvents = 'auto';
    requestAnimationFrame(() => {
      if (this.visible) {
        this.root.style.opacity = '1';
      }
    });
  }

  /**
   * タイトル画面をフェードアウトして非表示にする
   */
  public hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.root.style.pointerEvents = 'none';
    this.root.style.opacity = '0';

    if (this.hideTimerId !== null) {
      window.clearTimeout(this.hideTimerId);
    }
    this.hideTimerId = window.setTimeout(() => {
      this.hideTimerId = null;
      this.root.style.display = 'none';
    }, 460);
  }

  /**
   * リソース・イベントリスナーを破棄する
   */
  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown, true);
    if (this.hideTimerId !== null) {
      window.clearTimeout(this.hideTimerId);
      this.hideTimerId = null;
    }
    this.root.remove();
  }

  private triggerStartFree(): void {
    if (!this.visible || this.handlers.isSettingsOpen()) return;
    this.handlers.onStartFree();
  }

  private triggerStartChallenge(): void {
    if (!this.visible || this.handlers.isSettingsOpen()) return;
    this.handlers.onStartChallenge();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.visible || this.handlers.isSettingsOpen()) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      this.triggerStartFree();
    }
  };
}
