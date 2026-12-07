import { APP_VERSION, CONFIG } from '../core/Config.ts';
import type { GameState, QualityPreset, StockColor } from '../core/GameState.ts';

export interface HudHandlers {
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  onRecharge: () => void;
  onToggleAutoSwing: () => void;
  onToggleAutoDrop: () => void;
  onQualityChange: (quality: QualityPreset) => void;
  onResetSave: () => void;
  onModalToggle: (isOpen: boolean) => void;
}

/**
 * v0.3.0 HUD オーバーレイ（PC横／スマホ縦レスポンシブ、リチャージ、オート、設定・JP履歴モーダル）
 */
export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly creditsEl: HTMLElement;
  private readonly jpValueEl: HTMLElement;
  private readonly ballStepDotsEl: HTMLElement;
  private readonly wonEl: HTMLElement;
  private readonly fieldEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly feverBadgeEl: HTMLElement;
  private readonly stockDotsEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly comboEl: HTMLElement;
  private readonly floatContainerEl: HTMLElement;
  private readonly blackoutFlashEl: HTMLElement;
  private readonly muteBtnEl: HTMLButtonElement;
  private readonly rechargeBtnEl: HTMLButtonElement;
  private readonly autoSwingBtnEl: HTMLButtonElement;
  private readonly autoDropBtnEl: HTMLButtonElement;
  private readonly modalEl: HTMLElement;
  private readonly volumeInputEl: HTMLInputElement;
  private readonly modalMuteBtnEl: HTMLButtonElement;
  private readonly statsGridEl: HTMLElement;
  private readonly historyListEl: HTMLElement;
  private readonly resetBtnEl: HTMLButtonElement;
  private readonly qualityButtons: NodeListOf<HTMLButtonElement>;

  private bannerTimerSec = 0;
  private flashTimerSec = 0;
  private resetConfirmArmed = false;

  constructor(container: HTMLElement, handlers: HudHandlers) {
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: absolute',
      'inset: 0',
      'pointer-events: none',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
      'z-index: 10',
      'overflow: hidden',
    ].join(';');

    const dotsHtml = Array.from({ length: CONFIG.SLOT.MAX_STOCK })
      .map(
        (_, i) =>
          `<span data-stock-idx="${i}" style="width:10px; height:10px; border-radius:50%; background:rgba(148,163,184,0.22); border:1px solid rgba(255,255,255,0.22); display:inline-block; transition:all 0.2s;"></span>`
      )
      .join('');

    const stepDotsHtml = Array.from({ length: CONFIG.BALL.STEPS_FOR_JP })
      .map(
        (_, i) =>
          `<span data-step-idx="${i}" style="width:11px; height:11px; border-radius:50%; background:rgba(148,163,184,0.25); border:1px solid rgba(255,255,255,0.28); display:inline-block; transition:all 0.2s;"></span>`
      )
      .join('');

    this.root.innerHTML = `
      <div data-hud="flash" style="position:absolute; inset:0; background:radial-gradient(circle, rgba(255,255,255,0.92), rgba(0,229,255,0.22) 60%, transparent 80%); opacity:0; pointer-events:none; transition:opacity 0.15s;"></div>

      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; position:relative; z-index:2;">
        <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
          <div style="display:flex; gap:6px; align-items:stretch;">
            <div style="background:rgba(10,15,28,0.8); border:1px solid rgba(0,217,255,0.38); border-radius:10px; padding:6px 12px; backdrop-filter:blur(6px);">
              <div style="font-size:10px; letter-spacing:0.08em; color:#7dd3fc;">CREDITS</div>
              <div data-hud="credits" style="font-size:22px; font-weight:800; color:#ffd166; line-height:1.1;">100</div>
            </div>
            <div data-hud="fever-badge" style="display:none; align-items:center; background:linear-gradient(135deg, rgba(255,42,133,0.92), rgba(255,183,3,0.92)); border:1px solid #fde047; border-radius:10px; padding:4px 10px; font-weight:800; font-size:11px; color:#fff; text-shadow:0 1px 4px rgba(0,0,0,0.6); box-shadow:0 0 14px rgba(255,42,133,0.6);">
              FEVER
            </div>
          </div>

          <div style="background:rgba(10,15,28,0.75); border:1px solid rgba(255,255,255,0.16); border-radius:9px; padding:5px 9px; backdrop-filter:blur(6px); display:flex; flex-direction:column; gap:3px;">
            <div style="font-size:9px; letter-spacing:0.08em; color:#94a3b8;">SLOT STOCK</div>
            <div data-hud="stock-dots" style="display:flex; gap:5px; align-items:center;">${dotsHtml}</div>
          </div>
        </div>

        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px;">
          <div style="display:flex; gap:8px; align-items:center; background:rgba(10,15,28,0.82); border:1px solid rgba(245,158,11,0.45); border-radius:10px; padding:6px 11px; backdrop-filter:blur(6px);">
            <div>
              <div style="font-size:9px; letter-spacing:0.08em; color:#fcd34d;">GRAND JP</div>
              <div data-hud="jp-value" style="font-size:18px; font-weight:800; color:#fbbf24; line-height:1.1;">300</div>
            </div>
            <div style="width:1px; height:24px; background:rgba(255,255,255,0.16);"></div>
            <div>
              <div style="font-size:9px; letter-spacing:0.06em; color:#7dd3fc;">BALL STEP</div>
              <div data-hud="step-dots" style="display:flex; gap:4px; margin-top:3px;">${stepDotsHtml}</div>
            </div>
          </div>

          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; justify-content:flex-end;">
            <div style="display:flex; gap:7px; align-items:center; background:rgba(10,15,28,0.72); border:1px solid rgba(255,255,255,0.14); border-radius:8px; padding:5px 9px; font-size:11px; backdrop-filter:blur(6px);">
              <div><span style="color:#94a3b8;">WON</span> <strong data-hud="won" style="color:#4ade80;">0</strong></div>
              <div><span style="color:#94a3b8;">FIELD</span> <strong data-hud="field" style="color:#e2e8f0;">0</strong></div>
              <div><span style="color:#94a3b8;">FPS</span> <strong data-hud="fps" style="color:#38bdf8;">60</strong></div>
              <div style="color:#64748b;">v${APP_VERSION}</div>
            </div>

            <div data-hud="top-actions" style="pointer-events:auto; display:flex; gap:5px;">
              <button data-hud="mute-btn" type="button" style="background:rgba(10,15,28,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:8px; color:#f8fafc; font-size:13px; cursor:pointer; padding:5px 9px; line-height:1;">🔊</button>
              <button data-hud="settings-btn" type="button" style="background:rgba(10,15,28,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:8px; color:#f8fafc; font-size:13px; cursor:pointer; padding:5px 9px; line-height:1;">⚙️</button>
            </div>
          </div>
        </div>
      </div>

      <div style="position:relative; flex:1; display:flex; flex-direction:column; align-items:center; justify-content:center; z-index:2;">
        <div data-hud="banner" style="opacity:0; transform:scale(0.88); transition:all 0.22s ease; padding:10px 24px; border-radius:14px; font-size:clamp(20px, 4.5vw, 30px); font-weight:900; letter-spacing:0.05em; color:#fff; text-shadow:0 2px 12px rgba(0,0,0,0.85); text-align:center;"></div>
        <div data-hud="combo" style="margin-top:8px; font-size:19px; font-weight:800; color:#fde047; text-shadow:0 2px 8px rgba(0,0,0,0.9); opacity:0; transition:opacity 0.2s;"></div>
        <div data-hud="floats" style="position:absolute; bottom:18%; left:50%; transform:translateX(-50%); width:220px; height:80px; pointer-events:none;"></div>

        <button data-hud="recharge-btn" type="button" style="display:none; pointer-events:auto; margin-top:16px; background:linear-gradient(135deg, #f59e0b, #ea580c); border:2px solid #fef08a; border-radius:999px; padding:12px 24px; font-size:16px; font-weight:800; color:#fff; cursor:pointer; box-shadow:0 6px 24px rgba(245,158,11,0.55);">
          💰 無料リチャージ (+${CONFIG.GAME.RECHARGE_AMOUNT}枚)
        </button>
      </div>

      <div data-hud="bottom-bar" style="position:relative; z-index:2; display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap;">
        <div data-hud="auto-controls" style="pointer-events:auto; display:flex; gap:6px;">
          <button data-hud="auto-swing-btn" type="button" style="background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:999px; color:#cbd5e1; font-size:11px; font-weight:700; padding:7px 12px; cursor:pointer;">AUTO SWING: OFF</button>
          <button data-hud="auto-drop-btn" type="button" style="background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:999px; color:#cbd5e1; font-size:11px; font-weight:700; padding:7px 12px; cursor:pointer;">AUTO DROP: OFF</button>
        </div>

        <span class="cp-hint-desktop" style="background:rgba(10,15,28,0.68); border:1px solid rgba(255,255,255,0.12); border-radius:999px; padding:5px 12px; font-size:11px; color:#cbd5e1;">
          [1]保留 [2]BO確変 [3]通常 [4]ボール [5]JP確定 [6]0枚
        </span>
      </div>

      <div data-hud="modal" style="display:none; pointer-events:auto; position:absolute; inset:0; background:rgba(5,8,16,0.78); backdrop-filter:blur(6px); z-index:30; align-items:center; justify-content:center; padding:16px;">
        <div style="width:min(420px, 100%); max-height:86vh; overflow-y:auto; background:#0f172a; border:1px solid rgba(56,189,248,0.35); border-radius:14px; padding:16px; color:#f1f5f9; display:flex; flex-direction:column; gap:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:16px; color:#38bdf8;">設定・記録 (v${APP_VERSION})</strong>
            <button data-hud="modal-close" type="button" style="background:rgba(255,255,255,0.1); border:none; border-radius:8px; color:#fff; font-size:14px; padding:4px 10px; cursor:pointer;">✕</button>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">サウンド</div>
            <div style="display:flex; align-items:center; gap:10px;">
              <button data-hud="modal-mute" type="button" style="background:#1e293b; border:1px solid rgba(255,255,255,0.2); border-radius:8px; color:#f8fafc; font-size:13px; padding:5px 12px; cursor:pointer;">🔊 ON</button>
              <input data-hud="volume-slider" type="range" min="0" max="1" step="0.05" value="0.7" style="flex:1; accent-color:#38bdf8; cursor:pointer;" />
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">描画品質</div>
            <div style="display:flex; gap:6px;">
              <button data-quality="auto" type="button" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">Auto</button>
              <button data-quality="high" type="button" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">High</button>
              <button data-quality="low" type="button" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">Low</button>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:6px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">プレイ統計</div>
            <div data-hud="stats-grid" style="display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:12px;"></div>
          </div>

          <div style="display:flex; flex-direction:column; gap:6px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">ジャックポット獲得履歴</div>
            <div data-hud="history-list" style="max-height:110px; overflow-y:auto; font-size:12px; display:flex; flex-direction:column; gap:4px;"></div>
          </div>

          <button data-hud="reset-btn" type="button" style="background:rgba(220,38,38,0.2); border:1px solid rgba(248,113,113,0.5); border-radius:8px; color:#fca5a5; font-size:12px; font-weight:700; padding:8px; cursor:pointer;">
            セーブデータをリセット
          </button>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.creditsEl = this.root.querySelector('[data-hud="credits"]') as HTMLElement;
    this.jpValueEl = this.root.querySelector('[data-hud="jp-value"]') as HTMLElement;
    this.ballStepDotsEl = this.root.querySelector('[data-hud="step-dots"]') as HTMLElement;
    this.wonEl = this.root.querySelector('[data-hud="won"]') as HTMLElement;
    this.fieldEl = this.root.querySelector('[data-hud="field"]') as HTMLElement;
    this.fpsEl = this.root.querySelector('[data-hud="fps"]') as HTMLElement;
    this.feverBadgeEl = this.root.querySelector('[data-hud="fever-badge"]') as HTMLElement;
    this.stockDotsEl = this.root.querySelector('[data-hud="stock-dots"]') as HTMLElement;
    this.bannerEl = this.root.querySelector('[data-hud="banner"]') as HTMLElement;
    this.comboEl = this.root.querySelector('[data-hud="combo"]') as HTMLElement;
    this.floatContainerEl = this.root.querySelector('[data-hud="floats"]') as HTMLElement;
    this.blackoutFlashEl = this.root.querySelector('[data-hud="flash"]') as HTMLElement;
    this.muteBtnEl = this.root.querySelector('[data-hud="mute-btn"]') as HTMLButtonElement;
    this.rechargeBtnEl = this.root.querySelector('[data-hud="recharge-btn"]') as HTMLButtonElement;
    this.autoSwingBtnEl = this.root.querySelector('[data-hud="auto-swing-btn"]') as HTMLButtonElement;
    this.autoDropBtnEl = this.root.querySelector('[data-hud="auto-drop-btn"]') as HTMLButtonElement;
    this.modalEl = this.root.querySelector('[data-hud="modal"]') as HTMLElement;
    this.volumeInputEl = this.root.querySelector('[data-hud="volume-slider"]') as HTMLInputElement;
    this.modalMuteBtnEl = this.root.querySelector('[data-hud="modal-mute"]') as HTMLButtonElement;
    this.statsGridEl = this.root.querySelector('[data-hud="stats-grid"]') as HTMLElement;
    this.historyListEl = this.root.querySelector('[data-hud="history-list"]') as HTMLElement;
    this.resetBtnEl = this.root.querySelector('[data-hud="reset-btn"]') as HTMLButtonElement;
    this.qualityButtons = this.root.querySelectorAll('[data-quality]') as NodeListOf<HTMLButtonElement>;

    const stopPointer = (el: Element): void => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    };
    stopPointer(this.root.querySelector('[data-hud="top-actions"]')!);
    stopPointer(this.root.querySelector('[data-hud="auto-controls"]')!);
    stopPointer(this.rechargeBtnEl);
    stopPointer(this.modalEl);

    this.muteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleMute();
    });
    this.modalMuteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleMute();
    });
    this.volumeInputEl.addEventListener('input', (e) => {
      e.stopPropagation();
      handlers.onVolumeChange(Number(this.volumeInputEl.value));
    });

    this.rechargeBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onRecharge();
    });
    this.autoSwingBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleAutoSwing();
    });
    this.autoDropBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleAutoDrop();
    });

    const settingsBtn = this.root.querySelector('[data-hud="settings-btn"]')!;
    const modalCloseBtn = this.root.querySelector('[data-hud="modal-close"]')!;
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(true, handlers.onModalToggle);
    });
    modalCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
    });

    this.qualityButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = btn.dataset.quality as QualityPreset;
        handlers.onQualityChange(q);
      });
    });

    this.resetBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.resetConfirmArmed) {
        this.resetConfirmArmed = true;
        this.resetBtnEl.textContent = 'もう一度押すとデータを初期化します';
        this.resetBtnEl.style.background = 'rgba(220,38,38,0.65)';
        return;
      }
      this.resetConfirmArmed = false;
      this.resetBtnEl.textContent = 'セーブデータをリセット';
      this.resetBtnEl.style.background = 'rgba(220,38,38,0.2)';
      handlers.onResetSave();
      this.setModalOpen(false, handlers.onModalToggle);
    });
  }

  /**
   * 設定モーダルの開閉を切り替える
   */
  private setModalOpen(open: boolean, onToggle: (isOpen: boolean) => void): void {
    this.modalEl.style.display = open ? 'flex' : 'none';
    if (!open) {
      this.resetConfirmArmed = false;
      this.resetBtnEl.textContent = 'セーブデータをリセット';
      this.resetBtnEl.style.background = 'rgba(220,38,38,0.2)';
    }
    onToggle(open);
  }

  /**
   * ミュートボタンと音量スライダーの表示を更新する
   */
  public setAudioUiState(muted: boolean, volume: number): void {
    this.muteBtnEl.textContent = muted ? '🔇' : '🔊';
    this.muteBtnEl.style.color = muted ? '#f87171' : '#f8fafc';
    this.modalMuteBtnEl.textContent = muted ? '🔇 OFF' : '🔊 ON';
    this.volumeInputEl.value = String(volume);
  }

  /**
   * オート操作ボタンの見た目を同期する
   */
  public setAutoUiState(autoSwing: boolean, autoDrop: boolean): void {
    this.autoSwingBtnEl.textContent = `AUTO SWING: ${autoSwing ? 'ON' : 'OFF'}`;
    this.autoSwingBtnEl.style.borderColor = autoSwing ? '#38bdf8' : 'rgba(255,255,255,0.22)';
    this.autoSwingBtnEl.style.color = autoSwing ? '#38bdf8' : '#cbd5e1';

    this.autoDropBtnEl.textContent = `AUTO DROP: ${autoDrop ? 'ON' : 'OFF'}`;
    this.autoDropBtnEl.style.borderColor = autoDrop ? '#fbbf24' : 'rgba(255,255,255,0.22)';
    this.autoDropBtnEl.style.color = autoDrop ? '#fbbf24' : '#cbd5e1';
  }

  /**
   * 品質プリセットボタンの選択状態を更新する
   */
  public setQualityUiState(quality: QualityPreset): void {
    this.qualityButtons.forEach((btn) => {
      const active = btn.dataset.quality === quality;
      btn.style.background = active ? '#0284c7' : '#1e293b';
      btn.style.borderColor = active ? '#7dd3fc' : 'rgba(255,255,255,0.2)';
    });
  }

  /**
   * モーダル内の統計と JP 履歴を更新する
   */
  public syncModalData(state: GameState): void {
    this.statsGridEl.innerHTML = `
      <div>ハイスコア: <strong style="color:#ffd166;">${state.highScore}</strong></div>
      <div>累計投入: <strong>${state.totalInserted}</strong></div>
      <div>累計獲得: <strong style="color:#4ade80;">${state.totalWon}</strong></div>
      <div>最大コンボ: <strong style="color:#38bdf8;">${state.maxCombo}</strong></div>
      <div>JP達成回数: <strong style="color:#f472b6;">${state.totalJackpots}</strong></div>
    `;

    if (state.jpHistory.length === 0) {
      this.historyListEl.innerHTML = '<div style="color:#64748b;">まだ記録がありません</div>';
      return;
    }

    this.historyListEl.innerHTML = state.jpHistory
      .map((item) => {
        const time = new Date(item.timestamp).toLocaleTimeString('ja-JP', {
          hour: '2-digit',
          minute: '2-digit',
        });
        return `<div style="display:flex; justify-content:space-between; padding:3px 6px; background:rgba(15,23,42,0.55); border-radius:6px;">
          <span style="color:#fbbf24; font-weight:700;">${item.type}</span>
          <span>+${item.amount}枚 <span style="color:#64748b; font-size:10px;">(${time})</span></span>
        </div>`;
      })
      .join('');
  }

  /**
   * 保留ランプ（最大8個）の表示色を更新する
   */
  public updateStock(stock: readonly StockColor[]): void {
    const colorMap: Record<StockColor, string> = {
      blue: 'radial-gradient(circle, #7dd3fc, #0284c7)',
      green: 'radial-gradient(circle, #6ee7b7, #059669)',
      red: 'radial-gradient(circle, #fda4af, #e11d48)',
      rainbow: 'conic-gradient(#ff0080, #ff8c00, #ffd700, #00e5ff, #8b5cf6, #ff0080)',
    };
    const glowMap: Record<StockColor, string> = {
      blue: '0 0 8px #38bdf8',
      green: '0 0 8px #10b981',
      red: '0 0 10px #f43f5e',
      rainbow: '0 0 12px #fde047',
    };

    const children = this.stockDotsEl.children;
    for (let i = 0; i < children.length; i++) {
      const dot = children[i] as HTMLElement;
      const color = stock[i];
      if (color) {
        dot.style.background = colorMap[color];
        dot.style.boxShadow = glowMap[color];
        dot.style.borderColor = '#ffffff';
      } else {
        dot.style.background = 'rgba(148,163,184,0.22)';
        dot.style.boxShadow = 'none';
        dot.style.borderColor = 'rgba(255,255,255,0.22)';
      }
    }
  }

  /**
   * 演出バナーを表示する
   */
  public showBanner(
    text: string,
    style: 'reach' | 'win' | 'fever' | 'seven',
    durationSec = 2.0
  ): void {
    const bgMap = {
      reach:
        'linear-gradient(90deg, rgba(15,23,42,0.88), rgba(37,99,235,0.88), rgba(15,23,42,0.88))',
      win: 'linear-gradient(90deg, rgba(6,78,59,0.9), rgba(16,185,129,0.9), rgba(6,78,59,0.9))',
      fever:
        'linear-gradient(90deg, rgba(159,18,57,0.92), rgba(245,158,11,0.92), rgba(159,18,57,0.92))',
      seven: 'linear-gradient(90deg, #db2777, #eab308, #06b6d4, #9333ea)',
    } as const;

    this.bannerEl.textContent = text;
    this.bannerEl.style.background = bgMap[style];
    this.bannerEl.style.border = '1px solid rgba(255,255,255,0.45)';
    this.bannerEl.style.opacity = '1';
    this.bannerEl.style.transform = 'scale(1)';
    this.bannerTimerSec = durationSec;
  }

  /**
   * 画面閃光フラッシュを再生する
   */
  public triggerScreenFlash(): void {
    this.blackoutFlashEl.style.opacity = '0.85';
    this.flashTimerSec = 0.25;
  }

  /**
   * 獲得コンボ表示を更新する
   */
  public updateCombo(count: number, milestoneLabel: string | null): void {
    if (count < 2) {
      this.comboEl.style.opacity = '0';
      return;
    }
    this.comboEl.textContent = milestoneLabel ? milestoneLabel : `${count} COMBO`;
    this.comboEl.style.opacity = '1';
  }

  /**
   * 獲得フローティングテキストを浮かせる
   */
  public spawnFloatingGain(text: string): void {
    if (this.floatContainerEl.childElementCount > 12) {
      this.floatContainerEl.firstElementChild?.remove();
    }
    const el = document.createElement('div');
    el.textContent = text;
    const offsetX = Math.round((Math.random() - 0.5) * 90);
    el.style.cssText = [
      'position: absolute',
      `left: calc(50% + ${offsetX}px)`,
      'bottom: 0',
      'transform: translateX(-50%)',
      'font-size: 16px',
      'font-weight: 800',
      'color: #ffd166',
      'text-shadow: 0 1px 6px rgba(0,0,0,0.9)',
      'transition: transform 0.7s ease-out, opacity 0.7s ease-out',
      'opacity: 1',
    ].join(';');
    this.floatContainerEl.appendChild(el);

    requestAnimationFrame(() => {
      el.style.transform = 'translate(-50%, -44px)';
      el.style.opacity = '0';
    });
    window.setTimeout(() => el.remove(), 750);
  }

  /**
   * 現在のゲーム状態・リチャージ表示・演出タイマーを更新する
   */
  public update(
    state: GameState,
    fps: number,
    dtSeconds: number,
    isRouletteActive: boolean
  ): void {
    this.creditsEl.textContent = String(state.credits);
    this.jpValueEl.textContent = String(Math.floor(state.jpProgressive));
    this.wonEl.textContent = String(state.totalWon);
    this.fieldEl.textContent = String(state.activeMedals);
    this.fpsEl.textContent = String(Math.round(fps));
    this.feverBadgeEl.style.display = state.feverMode ? 'flex' : 'none';

    const stepChildren = this.ballStepDotsEl.children;
    for (let i = 0; i < stepChildren.length; i++) {
      const dot = stepChildren[i] as HTMLElement;
      const filled = i < state.jpStep;
      dot.style.background = filled
        ? 'radial-gradient(circle, #fde047, #0ea5e9)'
        : 'rgba(148,163,184,0.25)';
      dot.style.boxShadow = filled ? '0 0 8px #38bdf8' : 'none';
      dot.style.borderColor = filled ? '#ffffff' : 'rgba(255,255,255,0.28)';
    }

    const showRecharge =
      state.credits <= 0 && state.pendingPayout <= 0 && !isRouletteActive;
    this.rechargeBtnEl.style.display = showRecharge ? 'inline-block' : 'none';

    if (this.bannerTimerSec > 0) {
      this.bannerTimerSec -= dtSeconds;
      if (this.bannerTimerSec <= 0) {
        this.bannerEl.style.opacity = '0';
        this.bannerEl.style.transform = 'scale(0.88)';
      }
    }

    if (this.flashTimerSec > 0) {
      this.flashTimerSec -= dtSeconds;
      if (this.flashTimerSec <= 0) {
        this.blackoutFlashEl.style.opacity = '0';
      }
    }
  }

  /**
   * DOM 要素を破棄する
   */
  public dispose(): void {
    this.root.remove();
  }
}
