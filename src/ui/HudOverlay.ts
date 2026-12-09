import { APP_VERSION, CONFIG, type BetMultiplier, type DaipanPower } from '../core/Config.ts';
import type { GameMode, GameState, QualityPreset, StockColor } from '../core/GameState.ts';
import type { DebugKey } from './TouchControls.ts';

export type DebugV2Action =
  | 'heavy'
  | 'stock_upgrade'
  | 'just'
  | 'bet'
  | 'guard_full'
  | 'ball_red'
  | 'ball_blue'
  | 'ball_bomb'
  | 'tilt_heat'
  | 'target_left'
  | 'target_right'
  | 'jp_course'
  | 'add_credits'
  | 'challenge_10s'
  | 'toggle_arms'
  | 'daipan_light'
  | 'daipan_heavy';

export interface SkillUiState {
  readonly guardGauge: number;
  readonly guardRemainSec: number;
  readonly tiltHeat: number;
  readonly tiltPenaltySec: number;
  readonly leftBuffSec: number;
  readonly rightBuffSec: number;
  readonly blueBuffSec: number;
}

export interface AudioUiState {
  muted: boolean;
  bgmEnabled: boolean;
  bgmVolume: number;
  seEnabled: boolean;
  seVolume: number;
}

export interface HudHandlers {
  onToggleMute: () => void;
  onToggleBgm: () => void;
  onBgmVolumeChange: (volume: number) => void;
  onToggleSe: () => void;
  onSeVolumeChange: (volume: number) => void;
  onRecharge: () => void;
  onToggleAutoSwing: () => void;
  onToggleAutoDrop: () => void;
  onCycleBet: () => void;
  onTriggerDaipan: (power: DaipanPower) => void;
  onTriggerGuard: () => void;
  onManualFireSingle: () => void;
  onFireHeavyButton: () => void;
  onQualityChange: (quality: QualityPreset) => void;
  onToggleShakeVibrate: () => void;
  onToggleEffectCamera: () => void;
  onToggleFirstPersonArms: () => void;
  onResetSave: () => void;
  onModalToggle: (isOpen: boolean) => void;
  onOpenShop: () => void;
  onOpenHelp: () => void;
  onReplayTutorial: () => void;
  onReturnToTitle: () => void;
  onToggleDebug: () => void;
  onDebugKey: (key: DebugKey) => void;
  onDebugV2Action: (action: DebugV2Action) => void;
}

/**
 * v0.3.0 HUD オーバーレイ（PC横／スマホ縦レスポンシブ、リチャージ、オート、設定・JP履歴モーダル）
 */
export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly gameplayLayerEl: HTMLElement;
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
  private readonly cameraModeBtnEl: HTMLButtonElement;
  private readonly muteBtnEl: HTMLButtonElement;
  private readonly shopBtnEl: HTMLButtonElement;
  private readonly modalShopBtnEl: HTMLButtonElement;
  private readonly rechargeBtnEl: HTMLButtonElement;
  private readonly challengeTimerEl: HTMLElement;
  private readonly autoSwingBtnEl: HTMLButtonElement;
  private readonly autoDropBtnEl: HTMLButtonElement;
  private readonly betBtnEl: HTMLButtonElement;
  private readonly tiltBtnEl: HTMLButtonElement;
  private readonly tiltChargeFillEl: HTMLElement;
  private readonly tiltBtnLabelEl: HTMLElement;
  private readonly guardBtnEl: HTMLButtonElement;
  private readonly heavyBtnEl: HTMLButtonElement;
  private readonly heavyChargeFillEl: HTMLElement;
  private readonly heavyBtnLabelEl: HTMLElement;
  private readonly justBadgeEl: HTMLElement;
  private readonly buffLeftEl: HTMLElement;
  private readonly buffRightEl: HTMLElement;
  private readonly buffBlueEl: HTMLElement;
  private readonly buffTiltEl: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly bgmMuteBtnEl: HTMLButtonElement;
  private readonly bgmVolumeInputEl: HTMLInputElement;
  private readonly bgmPercentEl: HTMLElement;
  private readonly seMuteBtnEl: HTMLButtonElement;
  private readonly seVolumeInputEl: HTMLInputElement;
  private readonly sePercentEl: HTMLElement;
  private readonly debugPanelEl: HTMLElement;
  private readonly debugTabButtons: NodeListOf<HTMLButtonElement>;
  private readonly debugBasicGroupEl: HTMLElement;
  private readonly debugV2GroupEl: HTMLElement;
  private readonly debugV2Buttons: NodeListOf<HTMLButtonElement>;
  private readonly versionBadgeEl: HTMLElement;
  private readonly debugButtons: NodeListOf<HTMLButtonElement>;
  private readonly statsGridEl: HTMLElement;
  private readonly historyListEl: HTMLElement;
  private readonly resetBtnEl: HTMLButtonElement;
  private readonly audioCreditEl: HTMLElement;
  private readonly qualityButtons: NodeListOf<HTMLButtonElement>;
  private readonly shakeVibrateBtnEl: HTMLButtonElement;
  private readonly effectCameraBtnEl: HTMLButtonElement;
  private readonly fpArmsBtnEl: HTMLButtonElement;

  private bannerTimerSec = 0;
  private flashTimerSec = 0;
  private resetConfirmArmed = false;
  private modalOpen = false;
  private btnChargeActive = false;
  private btnChargeStartMs = 0;
  private externalChargeRatio = 0;
  private tiltBtnChargeActive = false;
  private tiltBtnChargeStartMs = 0;
  private externalDaipanChargeRatio = 0;
  private latestTiltHeat = 0;
  private latestTiltPenaltySec = 0;
  private justTimingActive = false;
  private readonly onModalToggleHandler: (isOpen: boolean) => void;
  private readonly versionTapTimesMs: number[] = [];

  constructor(container: HTMLElement, handlers: HudHandlers) {
    this.onModalToggleHandler = handlers.onModalToggle;
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: absolute',
      'inset: 0',
      'pointer-events: none',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'padding: max(10px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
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
      <div data-hud="gameplay-layer" style="position:relative; z-index:10; flex:1; display:flex; flex-direction:column; justify-content:space-between; transition:opacity 0.45s ease; pointer-events:none;">
      <div data-hud="flash" style="position:absolute; inset:0; background:radial-gradient(circle, rgba(255,255,255,0.92), rgba(0,229,255,0.22) 60%, transparent 80%); opacity:0; pointer-events:none; transition:opacity 0.15s;"></div>

      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px; position:relative; z-index:2;">
        <div style="display:flex; flex-direction:column; gap:6px; align-items:flex-start;">
          <div style="display:flex; gap:6px; align-items:stretch;">
            <div class="cp-card-credits" style="background:rgba(10,15,28,0.8); border:1px solid rgba(0,217,255,0.38); border-radius:10px; backdrop-filter:blur(6px);">
              <div class="cp-nowrap" style="font-size:10px; letter-spacing:0.06em; color:#7dd3fc;">所持メダル</div>
              <div data-hud="credits" class="cp-credits-num cp-nowrap" style="font-weight:800; color:#ffd166; line-height:1.1;">100</div>
            </div>
            <div data-hud="fever-badge" class="cp-fever-badge cp-nowrap" style="display:none; align-items:center; background:linear-gradient(135deg, rgba(255,42,133,0.92), rgba(255,183,3,0.92)); border:1px solid #fde047; border-radius:10px; font-weight:800; color:#fff; text-shadow:0 1px 4px rgba(0,0,0,0.6); box-shadow:0 0 14px rgba(255,42,133,0.6);">
              確変継続中
            </div>
          </div>

          <div data-hud="stock-card" style="background:rgba(10,15,28,0.75); border:1px solid rgba(255,255,255,0.16); border-radius:9px; padding:5px 9px; backdrop-filter:blur(6px); display:flex; flex-direction:column; gap:3px;">
            <div class="cp-nowrap" style="font-size:9px; letter-spacing:0.06em; color:#94a3b8;">スロット保留</div>
            <div data-hud="stock-dots" style="display:flex; gap:5px; align-items:center;">${dotsHtml}</div>
          </div>

          <div data-hud="buff-bar" style="display:flex; flex-wrap:wrap; gap:4px; align-items:center; max-width:min(240px, 52vw); pointer-events:none;">
            <span data-hud="challenge-timer" class="cp-nowrap" style="display:none; background:rgba(15,23,42,0.9); border:1px solid #38bdf8; border-radius:999px; color:#7dd3fc; font-size:11.5px; font-weight:900; padding:3px 11px; box-shadow:0 0 12px rgba(56,189,248,0.45);">⏱️ 03:00</span>
            <span data-hud="buff-left" class="cp-nowrap" style="display:none; background:rgba(6,182,212,0.28); border:1px solid #22d3ee; border-radius:999px; color:#cffafe; font-size:10px; font-weight:800; padding:2px 8px;">↔️ 押し出しUP 15s</span>
            <span data-hud="buff-right" class="cp-nowrap" style="display:none; background:rgba(245,158,11,0.28); border:1px solid #fbbf24; border-radius:999px; color:#fef3c7; font-size:10px; font-weight:800; padding:2px 8px;">💰 獲得${CONFIG.TARGETS.COIN_BOOST_MULTIPLIER}倍 12s</span>
            <span data-hud="buff-blue" class="cp-nowrap" style="display:none; background:rgba(59,130,246,0.3); border:1px solid #60a5fa; border-radius:999px; color:#dbeafe; font-size:10px; font-weight:800; padding:2px 8px;">🔮 確変ブースト 15s</span>
            <span data-hud="buff-tilt" class="cp-nowrap" style="display:none; background:rgba(220,38,38,0.85); border:1px solid #fca5a5; border-radius:999px; color:#fff; font-size:11px; font-weight:900; padding:3px 10px; box-shadow:0 0 14px rgba(239,68,68,0.8);">⚠️ TILT 6s</span>
          </div>
        </div>

        <div style="display:flex; flex-direction:column; align-items:flex-end; gap:6px;">
          <div class="cp-card-jp" style="display:flex; align-items:center; background:rgba(10,15,28,0.82); border:1px solid rgba(245,158,11,0.45); border-radius:10px; backdrop-filter:blur(6px);">
            <div>
              <div class="cp-nowrap" style="font-size:9px; letter-spacing:0.06em; color:#fcd34d;">グランドJP</div>
              <div data-hud="jp-value" class="cp-jp-num cp-nowrap" style="font-weight:800; color:#fbbf24; line-height:1.1;">300</div>
            </div>
            <div style="width:1px; height:24px; background:rgba(255,255,255,0.16);"></div>
            <div>
              <div class="cp-nowrap" style="font-size:9px; letter-spacing:0.05em; color:#7dd3fc;">ボールステップ</div>
              <div data-hud="step-dots" style="display:flex; gap:4px; margin-top:3px;">${stepDotsHtml}</div>
            </div>
          </div>

          <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap; justify-content:flex-end;">
            <div class="cp-status-pill cp-nowrap" style="display:flex; align-items:center; background:rgba(10,15,28,0.72); border:1px solid rgba(255,255,255,0.14); border-radius:8px; backdrop-filter:blur(6px);">
              <div><span style="color:#94a3b8;">獲得</span> <strong data-hud="won" style="color:#4ade80;">0</strong></div>
              <div><span style="color:#94a3b8;">盤面</span> <strong data-hud="field" style="color:#e2e8f0;">0</strong></div>
              <div><span style="color:#94a3b8;">FPS</span> <strong data-hud="fps" style="color:#38bdf8;">60</strong></div>
            </div>

            <div data-hud="top-actions" style="pointer-events:auto; display:flex; gap:5px;">
              <button data-hud="camera-mode-btn" type="button" title="カメラモード切替（オート：演出ズームあり / 固定：プレイ視点固定）" aria-label="カメラモード切替" class="cp-nowrap" style="background:rgba(10,15,28,0.82); border:1px solid rgba(56,189,248,0.5); border-radius:8px; color:#e0f2fe; font-size:11px; font-weight:800; cursor:pointer; padding:5px 8px; line-height:1;">📷 オート</button>
              <button data-hud="mute-btn" type="button" title="音声のオン／オフを切り替え" aria-label="音声のオン／オフを切り替え" style="background:rgba(10,15,28,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:8px; color:#f8fafc; font-size:13px; cursor:pointer; padding:5px 8px; line-height:1;">🔊</button>
              <button data-hud="shop-btn" type="button" title="筐体強化ショップを開く (Kキー)" aria-label="筐体強化ショップを開く" style="background:rgba(10,15,28,0.82); border:1px solid rgba(251,191,36,0.52); border-radius:8px; color:#fde047; font-size:13px; cursor:pointer; padding:5px 8px; line-height:1;">🏪</button>
              <button data-hud="help-btn" type="button" title="遊び方・ルールを見る" aria-label="遊び方・ルールを見る" style="background:rgba(10,15,28,0.82); border:1px solid rgba(56,189,248,0.45); border-radius:8px; color:#7dd3fc; font-size:13px; font-weight:900; cursor:pointer; padding:5px 9px; line-height:1;">?</button>
              <button data-hud="settings-btn" type="button" title="設定・プレイ記録を開く" aria-label="設定・プレイ記録を開く" style="background:rgba(10,15,28,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:8px; color:#f8fafc; font-size:13px; cursor:pointer; padding:5px 8px; line-height:1;">⚙️</button>
            </div>
          </div>
        </div>
      </div>

      <div style="position:relative; flex:1; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; padding-bottom:clamp(22px, 8vh, 72px); z-index:2;">
        <div data-hud="banner" style="opacity:0; transform:scale(0.88); transition:all 0.22s ease; padding:8px 18px; border-radius:12px; font-size:clamp(16px, 3.6vw, 24px); font-weight:900; letter-spacing:0.05em; color:#fff; text-shadow:0 2px 12px rgba(0,0,0,0.85); text-align:center; max-width:min(92vw, 560px); line-height:1.3; word-break:keep-all;"></div>
        <div data-hud="combo" class="cp-nowrap" style="margin-top:4px; font-size:16px; font-weight:800; color:#fde047; text-shadow:0 2px 8px rgba(0,0,0,0.9); opacity:0; transition:opacity 0.2s;"></div>
        <div data-hud="floats" style="position:absolute; bottom:4%; left:50%; transform:translateX(-50%); width:240px; height:80px; pointer-events:none;"></div>

        <button data-hud="recharge-btn" type="button" title="所持メダルが0枚のときに無料で30枚補充します" class="cp-nowrap" style="display:none; pointer-events:auto; margin-top:16px; background:linear-gradient(135deg, #f59e0b, #ea580c); border:2px solid #fef08a; border-radius:999px; padding:12px 24px; font-size:16px; font-weight:800; color:#fff; cursor:pointer; box-shadow:0 6px 24px rgba(245,158,11,0.55);">
          💰 無料リチャージ（+${CONFIG.GAME.RECHARGE_AMOUNT}枚）
        </button>
      </div>

      <div style="position:relative; z-index:2; display:flex; flex-direction:column; gap:6px; align-items:stretch;">
        <div data-hud="debug-panel" style="display:none; pointer-events:auto; flex-direction:column; align-items:flex-end; gap:4px;">
          <div style="display:flex; gap:4px; align-items:center;">
            <button data-debug-tab="basic" type="button" class="cp-debug-btn" style="background:rgba(2,132,199,0.85); color:#fff; border-color:#7dd3fc;">基本</button>
            <button data-debug-tab="v2" type="button" class="cp-debug-btn">v2ギミック</button>
          </div>
          <div data-debug-group="basic" style="display:flex; justify-content:flex-end; align-items:center; gap:4px; flex-wrap:wrap;">
            <button data-debug-key="1" type="button" class="cp-debug-btn">[1]保留</button>
            <button data-debug-key="2" type="button" class="cp-debug-btn">[2]BO確変</button>
            <button data-debug-key="3" type="button" class="cp-debug-btn">[3]通常</button>
            <button data-debug-key="4" type="button" class="cp-debug-btn">[4]ボール</button>
            <button data-debug-key="5" type="button" class="cp-debug-btn">[5]ミニJP通常</button>
            <button data-debug-key="6" type="button" class="cp-debug-btn">[6]ミニ→逆転</button>
            <button data-debug-key="7" type="button" class="cp-debug-btn">[7]グランド直撃</button>
            <button data-debug-key="8" type="button" class="cp-debug-btn">[8]リーチカメラ</button>
            <button data-debug-key="9" type="button" class="cp-debug-btn">[9]初回ガイド</button>
            <button data-debug-key="0" type="button" class="cp-debug-btn">[0]0枚</button>
          </div>
          <div data-debug-group="v2" style="display:none; justify-content:flex-end; align-items:center; gap:4px; flex-wrap:wrap;">
            <button data-debug-v2="heavy" type="button" class="cp-debug-btn">[H]ヘビー</button>
            <button data-debug-v2="stock_upgrade" type="button" class="cp-debug-btn">[U]保留昇格</button>
            <button data-debug-v2="just" type="button" class="cp-debug-btn">[Js]ジャスト</button>
            <button data-debug-v2="bet" type="button" class="cp-debug-btn">[B]BET切替</button>
            <button data-debug-v2="guard_full" type="button" class="cp-debug-btn">[G]ガード満タン</button>
            <button data-debug-v2="ball_red" type="button" class="cp-debug-btn">[R]赤</button>
            <button data-debug-v2="ball_blue" type="button" class="cp-debug-btn">[Bl]青</button>
            <button data-debug-v2="ball_bomb" type="button" class="cp-debug-btn">[X]ボム</button>
            <button data-debug-v2="tilt_heat" type="button" class="cp-debug-btn">[T]警戒+40%</button>
            <button data-debug-v2="target_left" type="button" class="cp-debug-btn">[L]左的</button>
            <button data-debug-v2="target_right" type="button" class="cp-debug-btn">[Ri]右的</button>
            <button data-debug-v2="jp_course" type="button" class="cp-debug-btn">[J]JPコース</button>
            <button data-debug-v2="add_credits" type="button" class="cp-debug-btn">[+$]強化資金+5000</button>
            <button data-debug-v2="challenge_10s" type="button" class="cp-debug-btn">[C10]残10秒</button>
            <button data-debug-v2="toggle_arms" type="button" class="cp-debug-btn">[A]腕切替</button>
            <button data-debug-v2="daipan_light" type="button" class="cp-debug-btn">[P]軽台パン</button>
            <button data-debug-v2="daipan_heavy" type="button" class="cp-debug-btn">[P2]強台パン</button>
          </div>
        </div>

        <div data-hud="action-bar" style="display:flex; justify-content:space-between; align-items:center; gap:4px; flex-wrap:nowrap;">
          <div style="pointer-events:auto; display:flex; gap:4px; align-items:center;">
            <button data-hud="bet-btn" type="button" title="1発あたりのBET倍率を切り替えます (Bキー)" class="cp-action-btn cp-nowrap" style="background:rgba(15,23,42,0.88); border:1px solid rgba(251,191,36,0.65); border-radius:999px; color:#fde68a; font-weight:800; cursor:pointer;">BET ×1</button>
            <button data-hud="tilt-btn" type="button" title="短押しで軽台パン、長押し(0.4秒)で強台パン（連続使用でTILT警告） (Tキー)" class="cp-action-btn cp-nowrap" style="position:relative; overflow:hidden; background:rgba(15,23,42,0.88); border:1px solid rgba(251,146,60,0.55); border-radius:999px; color:#fed7aa; font-weight:800; cursor:pointer;">
              <span data-hud="tilt-fill" style="position:absolute; left:0; top:0; bottom:0; width:0%; background:linear-gradient(90deg, rgba(249,115,22,0.55), rgba(239,68,68,0.88)); pointer-events:none; transition:width 0.04s linear;"></span>
              <span data-hud="tilt-label" style="position:relative; z-index:1;">👊台パン 0%</span>
            </button>
            <button data-hud="guard-btn" type="button" title="100%で左右ガターガードを展開します (Gキー)" class="cp-action-btn cp-nowrap" style="background:rgba(15,23,42,0.88); border:1px solid rgba(148,163,184,0.4); border-radius:999px; color:#94a3b8; font-weight:800; cursor:pointer;">🛡️ 0%</button>
            <span data-hud="just-badge" class="cp-nowrap" style="display:none; background:rgba(56,189,248,0.22); border:1px solid #38bdf8; border-radius:999px; color:#7dd3fc; font-size:9px; font-weight:800; padding:2px 6px; box-shadow:0 0 10px rgba(56,189,248,0.5);">JUST!</span>
          </div>

          <button data-hud="heavy-btn" type="button" title="短押しで通常投入、長押しでヘビーメダル（3枚分）を発射 (Cキー)" class="cp-action-btn cp-nowrap" style="pointer-events:auto; position:relative; overflow:hidden; background:rgba(15,23,42,0.9); border:1px solid rgba(251,191,36,0.55); border-radius:999px; color:#fef3c7; font-weight:800; cursor:pointer;">
            <span data-hud="heavy-fill" style="position:absolute; left:0; top:0; bottom:0; width:0%; background:linear-gradient(90deg, rgba(245,158,11,0.55), rgba(249,115,22,0.85)); pointer-events:none; transition:width 0.04s linear;"></span>
            <span data-hud="heavy-label" style="position:relative; z-index:1;">🪙 投入(長押)</span>
          </button>
        </div>

        <div data-hud="bottom-bar" style="display:flex; justify-content:space-between; align-items:flex-end; gap:8px; flex-wrap:nowrap;">
          <div data-hud="auto-controls" style="pointer-events:auto; display:flex; gap:6px; flex-wrap:nowrap;">
            <button data-hud="auto-swing-btn" type="button" title="シューターを自動で左右に動かします" class="cp-auto-btn cp-nowrap" style="background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:999px; color:#cbd5e1; font-weight:700; cursor:pointer;">自動スイング：OFF</button>
            <button data-hud="auto-drop-btn" type="button" title="メダルを自動で連続投入します" class="cp-auto-btn cp-nowrap" style="background:rgba(15,23,42,0.82); border:1px solid rgba(255,255,255,0.22); border-radius:999px; color:#cbd5e1; font-weight:700; cursor:pointer;">自動投入：OFF</button>
          </div>

          <button data-hud="version-badge" type="button" title="現在のバージョン" class="cp-version-badge cp-nowrap" style="pointer-events:auto; flex-shrink:0; background:rgba(10,15,28,0.88); border:1px solid rgba(56,189,248,0.58); border-radius:999px; color:#e0f2fe; font-weight:700; letter-spacing:0.04em; backdrop-filter:blur(6px); box-shadow:0 2px 10px rgba(0,0,0,0.45); cursor:default;">
            ver ${APP_VERSION}
          </button>
        </div>
      </div>
      </div>

      <div data-hud="modal" style="display:none; pointer-events:auto; position:absolute; inset:0; background:rgba(5,8,16,0.78); backdrop-filter:blur(6px); z-index:30; align-items:center; justify-content:center; padding:16px;">
        <div style="width:min(420px, 100%); max-height:86vh; overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; background:#0f172a; border:1px solid rgba(56,189,248,0.35); border-radius:14px; padding:16px; color:#f1f5f9; display:flex; flex-direction:column; gap:14px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:16px; color:#38bdf8;">設定・記録（ver ${APP_VERSION}）</strong>
            <button data-hud="modal-close" type="button" title="閉じる" aria-label="閉じる" style="background:rgba(255,255,255,0.1); border:none; border-radius:8px; color:#fff; font-size:14px; padding:4px 10px; cursor:pointer;">✕</button>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">サウンド</div>
            <div style="display:flex; align-items:center; gap:8px;">
              <button data-hud="bgm-mute" type="button" class="cp-nowrap" style="min-width:104px; background:#1e293b; border:1px solid rgba(255,255,255,0.2); border-radius:8px; color:#f8fafc; font-size:12px; padding:5px 10px; cursor:pointer;">🎵 BGM：ON</button>
              <input data-hud="bgm-slider" type="range" min="0" max="1" step="0.01" value="${CONFIG.AUDIO.DEFAULT_BGM_VOLUME}" aria-label="BGM 音量調整" style="flex:1; accent-color:#38bdf8; cursor:pointer;" />
              <span data-hud="bgm-percent" class="cp-nowrap" style="min-width:36px; text-align:right; font-size:11px; color:#7dd3fc;">${Math.round(CONFIG.AUDIO.DEFAULT_BGM_VOLUME * 100)}%</span>
            </div>
            <div style="display:flex; align-items:center; gap:8px;">
              <button data-hud="se-mute" type="button" class="cp-nowrap" style="min-width:104px; background:#1e293b; border:1px solid rgba(255,255,255,0.2); border-radius:8px; color:#f8fafc; font-size:12px; padding:5px 10px; cursor:pointer;">🔊 SE：ON</button>
              <input data-hud="se-slider" type="range" min="0" max="1" step="0.01" value="${CONFIG.AUDIO.DEFAULT_SE_VOLUME}" aria-label="SE 音量調整" style="flex:1; accent-color:#fbbf24; cursor:pointer;" />
              <span data-hud="se-percent" class="cp-nowrap" style="min-width:36px; text-align:right; font-size:11px; color:#fde68a;">${Math.round(CONFIG.AUDIO.DEFAULT_SE_VOLUME * 100)}%</span>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">演出・カメラ</div>
            <div style="display:flex; flex-direction:column; gap:6px;">
              <button data-hud="shake-vibrate-btn" type="button" title="画面シェイクと端末バイブレーションを切り替えます" style="width:100%; text-align:left; padding:7px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#f8fafc; font-size:12px; font-weight:700; cursor:pointer;">📳 画面シェイク・振動：ON</button>
              <button data-hud="effect-camera-btn" type="button" title="カメラモードを切り替えます（オート：リーチやJPで自動ズーム / 固定：標準プレイ視点に固定）" style="width:100%; text-align:left; padding:7px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#f8fafc; font-size:12px; font-weight:700; cursor:pointer;">📷 カメラ：オート</button>
              <button data-hud="fp-arms-btn" type="button" title="手前の一人称アーム（腕・メダルカップ）表示を切り替えます" style="width:100%; text-align:left; padding:7px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#f8fafc; font-size:12px; font-weight:700; cursor:pointer;">🖐️ 一人称アーム表示：ON</button>
            </div>
          </div>

          <div style="display:flex; flex-direction:column; gap:8px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">描画品質</div>
            <div style="display:flex; gap:6px;">
              <button data-quality="auto" type="button" title="端末に合わせて描画品質を自動調整します" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">自動</button>
              <button data-quality="high" type="button" title="高精細な描画品質で表示します" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">高画質</button>
              <button data-quality="low" type="button" title="動作の軽さを優先した描画品質で表示します" style="flex:1; padding:6px; border-radius:8px; border:1px solid rgba(255,255,255,0.2); background:#1e293b; color:#fff; font-size:12px; cursor:pointer;">軽量</button>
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

          <div style="display:flex; flex-direction:column; gap:6px; background:rgba(30,41,59,0.6); border-radius:10px; padding:10px;">
            <div style="font-size:12px; font-weight:700; color:#94a3b8;">ショップ・ヘルプ・モード</div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              <button data-hud="modal-shop-btn" type="button" style="flex:1; min-width:140px; padding:7px 10px; border-radius:8px; border:1px solid rgba(251,191,36,0.52); background:#1e293b; color:#fde047; font-size:12px; font-weight:700; cursor:pointer;">🏪 筐体強化ショップ</button>
              <button data-hud="modal-help-btn" type="button" style="flex:1; min-width:140px; padding:7px 10px; border-radius:8px; border:1px solid rgba(56,189,248,0.45); background:#1e293b; color:#7dd3fc; font-size:12px; font-weight:700; cursor:pointer;">📖 遊び方・ルールを見る</button>
              <button data-hud="modal-tutorial-btn" type="button" style="flex:1; min-width:140px; padding:7px 10px; border-radius:8px; border:1px solid rgba(251,191,36,0.45); background:#1e293b; color:#fde68a; font-size:12px; font-weight:700; cursor:pointer;">🎓 初回ガイドをもう一度見る</button>
              <button data-hud="modal-title-btn" type="button" style="flex:1; min-width:140px; padding:7px 10px; border-radius:8px; border:1px solid rgba(148,163,184,0.45); background:#1e293b; color:#e2e8f0; font-size:12px; font-weight:700; cursor:pointer;">🏠 タイトルへ戻る</button>
            </div>
          </div>

          <button data-hud="reset-btn" type="button" style="background:rgba(220,38,38,0.2); border:1px solid rgba(248,113,113,0.5); border-radius:8px; color:#fca5a5; font-size:12px; font-weight:700; padding:8px; cursor:pointer;">
            セーブデータをリセット
          </button>

          <div data-hud="audio-credit" style="display:none; text-align:center; font-size:10px; color:#64748b; border-top:1px solid rgba(255,255,255,0.08); padding-top:8px; line-height:1.45;"></div>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.gameplayLayerEl = this.root.querySelector('[data-hud="gameplay-layer"]') as HTMLElement;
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
    this.cameraModeBtnEl = this.root.querySelector('[data-hud="camera-mode-btn"]') as HTMLButtonElement;
    this.muteBtnEl = this.root.querySelector('[data-hud="mute-btn"]') as HTMLButtonElement;
    this.shopBtnEl = this.root.querySelector('[data-hud="shop-btn"]') as HTMLButtonElement;
    this.modalShopBtnEl = this.root.querySelector('[data-hud="modal-shop-btn"]') as HTMLButtonElement;
    this.rechargeBtnEl = this.root.querySelector('[data-hud="recharge-btn"]') as HTMLButtonElement;
    this.challengeTimerEl = this.root.querySelector('[data-hud="challenge-timer"]') as HTMLElement;
    this.autoSwingBtnEl = this.root.querySelector('[data-hud="auto-swing-btn"]') as HTMLButtonElement;
    this.autoDropBtnEl = this.root.querySelector('[data-hud="auto-drop-btn"]') as HTMLButtonElement;
    this.betBtnEl = this.root.querySelector('[data-hud="bet-btn"]') as HTMLButtonElement;
    this.tiltBtnEl = this.root.querySelector('[data-hud="tilt-btn"]') as HTMLButtonElement;
    this.tiltChargeFillEl = this.root.querySelector('[data-hud="tilt-fill"]') as HTMLElement;
    this.tiltBtnLabelEl = this.root.querySelector('[data-hud="tilt-label"]') as HTMLElement;
    this.guardBtnEl = this.root.querySelector('[data-hud="guard-btn"]') as HTMLButtonElement;
    this.heavyBtnEl = this.root.querySelector('[data-hud="heavy-btn"]') as HTMLButtonElement;
    this.heavyChargeFillEl = this.root.querySelector('[data-hud="heavy-fill"]') as HTMLElement;
    this.heavyBtnLabelEl = this.root.querySelector('[data-hud="heavy-label"]') as HTMLElement;
    this.justBadgeEl = this.root.querySelector('[data-hud="just-badge"]') as HTMLElement;
    this.buffLeftEl = this.root.querySelector('[data-hud="buff-left"]') as HTMLElement;
    this.buffRightEl = this.root.querySelector('[data-hud="buff-right"]') as HTMLElement;
    this.buffBlueEl = this.root.querySelector('[data-hud="buff-blue"]') as HTMLElement;
    this.buffTiltEl = this.root.querySelector('[data-hud="buff-tilt"]') as HTMLElement;
    this.modalEl = this.root.querySelector('[data-hud="modal"]') as HTMLElement;
    this.bgmMuteBtnEl = this.root.querySelector('[data-hud="bgm-mute"]') as HTMLButtonElement;
    this.bgmVolumeInputEl = this.root.querySelector('[data-hud="bgm-slider"]') as HTMLInputElement;
    this.bgmPercentEl = this.root.querySelector('[data-hud="bgm-percent"]') as HTMLElement;
    this.seMuteBtnEl = this.root.querySelector('[data-hud="se-mute"]') as HTMLButtonElement;
    this.seVolumeInputEl = this.root.querySelector('[data-hud="se-slider"]') as HTMLInputElement;
    this.sePercentEl = this.root.querySelector('[data-hud="se-percent"]') as HTMLElement;
    this.debugPanelEl = this.root.querySelector('[data-hud="debug-panel"]') as HTMLElement;
    this.debugTabButtons = this.root.querySelectorAll('[data-debug-tab]') as NodeListOf<HTMLButtonElement>;
    this.debugBasicGroupEl = this.root.querySelector('[data-debug-group="basic"]') as HTMLElement;
    this.debugV2GroupEl = this.root.querySelector('[data-debug-group="v2"]') as HTMLElement;
    this.debugV2Buttons = this.root.querySelectorAll('[data-debug-v2]') as NodeListOf<HTMLButtonElement>;
    this.versionBadgeEl = this.root.querySelector('[data-hud="version-badge"]') as HTMLElement;
    this.debugButtons = this.root.querySelectorAll('[data-debug-key]') as NodeListOf<HTMLButtonElement>;
    this.statsGridEl = this.root.querySelector('[data-hud="stats-grid"]') as HTMLElement;
    this.historyListEl = this.root.querySelector('[data-hud="history-list"]') as HTMLElement;
    this.resetBtnEl = this.root.querySelector('[data-hud="reset-btn"]') as HTMLButtonElement;
    this.audioCreditEl = this.root.querySelector('[data-hud="audio-credit"]') as HTMLElement;
    this.qualityButtons = this.root.querySelectorAll('[data-quality]') as NodeListOf<HTMLButtonElement>;
    this.shakeVibrateBtnEl = this.root.querySelector('[data-hud="shake-vibrate-btn"]') as HTMLButtonElement;
    this.effectCameraBtnEl = this.root.querySelector('[data-hud="effect-camera-btn"]') as HTMLButtonElement;
    this.fpArmsBtnEl = this.root.querySelector('[data-hud="fp-arms-btn"]') as HTMLButtonElement;

    const stopPointer = (el: Element): void => {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
    };
    stopPointer(this.root.querySelector('[data-hud="top-actions"]')!);
    stopPointer(this.root.querySelector('[data-hud="auto-controls"]')!);
    stopPointer(this.root.querySelector('[data-hud="action-bar"]')!);
    stopPointer(this.debugPanelEl);
    stopPointer(this.versionBadgeEl);
    stopPointer(this.rechargeBtnEl);
    stopPointer(this.modalEl);

    this.cameraModeBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleEffectCamera();
    });
    this.muteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleMute();
    });
    this.bgmMuteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleBgm();
    });
    this.bgmVolumeInputEl.addEventListener('input', (e) => {
      e.stopPropagation();
      handlers.onBgmVolumeChange(Number(this.bgmVolumeInputEl.value));
    });
    this.seMuteBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleSe();
    });
    this.seVolumeInputEl.addEventListener('input', (e) => {
      e.stopPropagation();
      handlers.onSeVolumeChange(Number(this.seVolumeInputEl.value));
    });

    // バージョン表記 2秒以内 5連続タップ/クリックで隠しデバッグモード切替
    this.versionBadgeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const now = performance.now();
      this.versionTapTimesMs.push(now);
      while (this.versionTapTimesMs.length > 0 && now - this.versionTapTimesMs[0] > 2000) {
        this.versionTapTimesMs.shift();
      }
      if (this.versionTapTimesMs.length >= 5) {
        this.versionTapTimesMs.length = 0;
        handlers.onToggleDebug();
      }
    });

    this.debugTabButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tab = btn.dataset.debugTab === 'v2' ? 'v2' : 'basic';
        this.debugBasicGroupEl.style.display = tab === 'basic' ? 'flex' : 'none';
        this.debugV2GroupEl.style.display = tab === 'v2' ? 'flex' : 'none';
        this.debugTabButtons.forEach((b) => {
          const active = b.dataset.debugTab === tab;
          b.style.background = active ? 'rgba(2,132,199,0.85)' : 'rgba(15, 23, 42, 0.9)';
          b.style.color = active ? '#fff' : '#bae6fd';
          b.style.borderColor = active ? '#7dd3fc' : 'rgba(56, 189, 248, 0.45)';
        });
      });
    });

    this.debugV2Buttons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.dataset.debugV2 as DebugV2Action | undefined;
        if (act) {
          handlers.onDebugV2Action(act);
        }
      });
    });

    this.debugButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = btn.dataset.debugKey as DebugKey | undefined;
        if (key) {
          handlers.onDebugKey(key);
        }
      });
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

    this.betBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onCycleBet();
    });

    this.tiltBtnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (this.latestTiltPenaltySec > 0) return;
      this.tiltBtnChargeActive = true;
      this.tiltBtnChargeStartMs = performance.now();
      this.syncDaipanChargeVisual();
    });
    const finishTiltBtnPointer = (e: PointerEvent): void => {
      if (!this.tiltBtnChargeActive) return;
      e.stopPropagation();
      const elapsedSec = (performance.now() - this.tiltBtnChargeStartMs) / 1000;
      this.tiltBtnChargeActive = false;
      this.syncDaipanChargeVisual();
      if (this.latestTiltPenaltySec > 0) return;
      handlers.onTriggerDaipan(elapsedSec >= CONFIG.SKILLS.DAIPAN_CHARGE_SEC ? 'heavy' : 'light');
    };
    this.tiltBtnEl.addEventListener('pointerup', finishTiltBtnPointer);
    this.tiltBtnEl.addEventListener('pointercancel', () => {
      this.tiltBtnChargeActive = false;
      this.syncDaipanChargeVisual();
    });
    this.tiltBtnEl.addEventListener('pointerleave', () => {
      if (this.tiltBtnChargeActive) {
        this.tiltBtnChargeActive = false;
        this.syncDaipanChargeVisual();
      }
    });

    this.guardBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onTriggerGuard();
    });

    this.heavyBtnEl.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.btnChargeActive = true;
      this.btnChargeStartMs = performance.now();
      this.syncChargeVisual();
    });
    const finishHeavyBtnPointer = (e: PointerEvent): void => {
      if (!this.btnChargeActive) return;
      e.stopPropagation();
      const elapsedSec = (performance.now() - this.btnChargeStartMs) / 1000;
      this.btnChargeActive = false;
      this.syncChargeVisual();
      if (elapsedSec >= CONFIG.MEDAL.HEAVY_CHARGE_SEC) {
        handlers.onFireHeavyButton();
      } else {
        handlers.onManualFireSingle();
      }
    };
    this.heavyBtnEl.addEventListener('pointerup', finishHeavyBtnPointer);
    this.heavyBtnEl.addEventListener('pointercancel', () => {
      this.btnChargeActive = false;
      this.syncChargeVisual();
    });
    this.heavyBtnEl.addEventListener('pointerleave', () => {
      if (this.btnChargeActive) {
        this.btnChargeActive = false;
        this.syncChargeVisual();
      }
    });

    const shopBtn = this.shopBtnEl;
    const helpBtn = this.root.querySelector('[data-hud="help-btn"]')!;
    const settingsBtn = this.root.querySelector('[data-hud="settings-btn"]')!;
    const modalCloseBtn = this.root.querySelector('[data-hud="modal-close"]')!;
    const modalShopBtn = this.modalShopBtnEl;
    const modalHelpBtn = this.root.querySelector('[data-hud="modal-help-btn"]')!;
    const modalTutorialBtn = this.root.querySelector('[data-hud="modal-tutorial-btn"]')!;
    const modalTitleBtn = this.root.querySelector('[data-hud="modal-title-btn"]')!;

    shopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onOpenShop();
    });
    helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onOpenHelp();
    });
    settingsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(true, handlers.onModalToggle);
    });
    modalCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
    });
    modalShopBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
      handlers.onOpenShop();
    });
    modalHelpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
      handlers.onOpenHelp();
    });
    modalTutorialBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
      handlers.onReplayTutorial();
    });
    modalTitleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModalOpen(false, handlers.onModalToggle);
      handlers.onReturnToTitle();
    });

    this.qualityButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const q = btn.dataset.quality as QualityPreset;
        handlers.onQualityChange(q);
      });
    });

    this.shakeVibrateBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleShakeVibrate();
    });

    this.effectCameraBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleEffectCamera();
    });

    this.fpArmsBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      handlers.onToggleFirstPersonArms();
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
   * プレイ画面 HUD の表示状態を切り替える（タイトル画面待機中は非表示）
   */
  public setGameplayHudVisible(visible: boolean): void {
    this.gameplayLayerEl.style.opacity = visible ? '1' : '0';
    this.gameplayLayerEl.style.visibility = visible ? 'visible' : 'hidden';
  }

  /**
   * 外部（タイトル画面など）から設定モーダルを開く
   */
  public openSettingsModal(): void {
    this.setModalOpen(true, this.onModalToggleHandler);
  }

  /**
   * 外部から設定モーダルを閉じる
   */
  public closeSettingsModal(): void {
    if (!this.modalOpen) return;
    this.setModalOpen(false, this.onModalToggleHandler);
  }

  /**
   * 設定モーダルが現在開いているか返す
   */
  public isModalOpen(): boolean {
    return this.modalOpen;
  }

  /**
   * 設定モーダルの開閉を切り替える
   */
  private setModalOpen(open: boolean, onToggle: (isOpen: boolean) => void): void {
    this.modalOpen = open;
    this.modalEl.style.display = open ? 'flex' : 'none';
    if (!open) {
      this.resetConfirmArmed = false;
      this.resetBtnEl.textContent = 'セーブデータをリセット';
      this.resetBtnEl.style.background = 'rgba(220,38,38,0.2)';
    }
    onToggle(open);
  }

  /**
   * デバッグモードパネルの表示状態を切り替える
   */
  public setDebugMode(enabled: boolean): void {
    this.debugPanelEl.style.display = enabled ? 'flex' : 'none';
    this.versionBadgeEl.style.borderColor = enabled
      ? 'rgba(250,204,21,0.85)'
      : 'rgba(56,189,248,0.58)';
  }

  /**
   * ミュートボタン・BGM／SE個別設定の表示を更新する
   */
  public setAudioUiState(audio: AudioUiState): void {
    this.muteBtnEl.textContent = audio.muted ? '🔇' : '🔊';
    this.muteBtnEl.style.color = audio.muted ? '#f87171' : '#f8fafc';

    this.bgmMuteBtnEl.textContent = audio.bgmEnabled ? '🎵 BGM：ON' : '🔇 BGM：OFF';
    this.bgmMuteBtnEl.style.color = audio.bgmEnabled ? '#38bdf8' : '#f87171';
    this.bgmVolumeInputEl.value = String(audio.bgmVolume);
    this.bgmPercentEl.textContent = `${Math.round(audio.bgmVolume * 100)}%`;

    this.seMuteBtnEl.textContent = audio.seEnabled ? '🔊 SE：ON' : '🔇 SE：OFF';
    this.seMuteBtnEl.style.color = audio.seEnabled ? '#fbbf24' : '#f87171';
    this.seVolumeInputEl.value = String(audio.seVolume);
    this.sePercentEl.textContent = `${Math.round(audio.seVolume * 100)}%`;
  }

  /**
   * 設定モーダル下部の音源クレジット表記を更新する（外部音源未使用かつクレジット未設定時は非表示）
   */
  public setAudioCredit(loadedCount: number, customCreditText: string): void {
    const trimmed = customCreditText.trim();
    if (loadedCount <= 0 && trimmed.length === 0) {
      this.audioCreditEl.style.display = 'none';
      this.audioCreditEl.textContent = '';
      return;
    }

    const parts: string[] = [];
    if (loadedCount > 0) {
      parts.push(`♪ カスタム音源適用中（${loadedCount}件） / Web Audio シンセ`);
    }
    if (trimmed.length > 0) {
      parts.push(trimmed);
    }
    this.audioCreditEl.textContent = parts.join(' ｜ ');
    this.audioCreditEl.style.display = 'block';
  }

  /**
   * オート操作ボタンの見た目を同期する
   */
  public setAutoUiState(autoSwing: boolean, autoDrop: boolean): void {
    this.autoSwingBtnEl.textContent = `自動スイング：${autoSwing ? 'ON' : 'OFF'}`;
    this.autoSwingBtnEl.style.borderColor = autoSwing ? '#38bdf8' : 'rgba(255,255,255,0.22)';
    this.autoSwingBtnEl.style.color = autoSwing ? '#38bdf8' : '#cbd5e1';

    this.autoDropBtnEl.textContent = `自動投入：${autoDrop ? 'ON' : 'OFF'}`;
    this.autoDropBtnEl.style.borderColor = autoDrop ? '#fbbf24' : 'rgba(255,255,255,0.22)';
    this.autoDropBtnEl.style.color = autoDrop ? '#fbbf24' : '#cbd5e1';
  }

  /**
   * BET 倍率ボタンの表示を更新する
   */
  public setBetUiState(bet: BetMultiplier): void {
    this.betBtnEl.textContent = `BET ×${bet}`;
    if (bet === 5) {
      this.betBtnEl.style.borderColor = '#38bdf8';
      this.betBtnEl.style.color = '#7dd3fc';
      this.betBtnEl.style.boxShadow = '0 0 12px rgba(56,189,248,0.45)';
    } else if (bet === 3) {
      this.betBtnEl.style.borderColor = '#fb923c';
      this.betBtnEl.style.color = '#fdba74';
      this.betBtnEl.style.boxShadow = '0 0 10px rgba(249,115,22,0.35)';
    } else {
      this.betBtnEl.style.borderColor = 'rgba(251,191,36,0.65)';
      this.betBtnEl.style.color = '#fde68a';
      this.betBtnEl.style.boxShadow = 'none';
    }
  }

  /**
   * 外部（Cキー／右クリック）からのチャージ進行率を設定する
   */
  public setChargeProgress(ratio: number): void {
    this.externalChargeRatio = Math.max(0, Math.min(1, ratio));
    this.syncChargeVisual();
  }

  /**
   * 現在のヘビーメダルチャージ進行率（ボタン長押し／Cキー／右クリック最大値）を返す
   */
  public getEffectiveChargeRatio(): number {
    const btnRatio = this.btnChargeActive
      ? Math.min(
          1,
          (performance.now() - this.btnChargeStartMs) / (CONFIG.MEDAL.HEAVY_CHARGE_SEC * 1000)
        )
      : 0;
    return Math.max(btnRatio, this.externalChargeRatio);
  }

  /**
   * 外部（Tキー）からの台パンチャージ進行率を設定する
   */
  public setDaipanChargeProgress(ratio: number): void {
    this.externalDaipanChargeRatio = Math.max(0, Math.min(1, ratio));
    this.syncDaipanChargeVisual();
  }

  /**
   * 現在の台パン長押しチャージ進行率（ボタン長押し／Tキー最大値）を返す
   */
  public getEffectiveDaipanChargeRatio(): number {
    if (this.latestTiltPenaltySec > 0) return 0;
    const btnRatio = this.tiltBtnChargeActive
      ? Math.min(
          1,
          (performance.now() - this.tiltBtnChargeStartMs) /
            (CONFIG.SKILLS.DAIPAN_CHARGE_SEC * 1000)
        )
      : 0;
    return Math.max(btnRatio, this.externalDaipanChargeRatio);
  }

  /**
   * ジャスト投入タイミング表示を更新する
   */
  public setJustTimingUi(active: boolean): void {
    if (this.justTimingActive === active) return;
    this.justTimingActive = active;
    this.justBadgeEl.style.display = active ? 'inline-block' : 'none';
    this.heavyBtnEl.style.boxShadow = active ? '0 0 14px rgba(56,189,248,0.65)' : 'none';
  }

  private syncChargeVisual(): void {
    const btnRatio = this.btnChargeActive
      ? Math.min(1, (performance.now() - this.btnChargeStartMs) / (CONFIG.MEDAL.HEAVY_CHARGE_SEC * 1000))
      : 0;
    const ratio = Math.max(btnRatio, this.externalChargeRatio);
    this.heavyChargeFillEl.style.width = `${Math.round(ratio * 100)}%`;
    if (ratio >= 1) {
      this.heavyBtnLabelEl.textContent = '⚡ 離してヘビー!';
      this.heavyBtnEl.style.borderColor = '#fde047';
    } else if (ratio > 0) {
      this.heavyBtnLabelEl.textContent = '⏳ チャージ中...';
      this.heavyBtnEl.style.borderColor = '#fb923c';
    } else {
      this.heavyBtnLabelEl.textContent = '🪙 投入(長押)';
      this.heavyBtnEl.style.borderColor = this.justTimingActive
        ? '#38bdf8'
        : 'rgba(251,191,36,0.55)';
    }
  }

  private syncDaipanChargeVisual(): void {
    const heat = Math.round(this.latestTiltHeat);
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 720;

    if (this.latestTiltPenaltySec > 0) {
      this.tiltChargeFillEl.style.width = '0%';
      this.tiltBtnLabelEl.textContent = `⚠️ TILT ${Math.ceil(this.latestTiltPenaltySec)}s`;
      this.tiltBtnEl.style.borderColor = '#ef4444';
      this.tiltBtnEl.style.color = '#fecaca';
      this.tiltBtnEl.style.background = 'rgba(153,27,27,0.85)';
      return;
    }

    const ratio = this.getEffectiveDaipanChargeRatio();
    this.tiltChargeFillEl.style.width = `${Math.round(ratio * 100)}%`;

    if (ratio >= 1) {
      this.tiltBtnLabelEl.textContent = isNarrow ? '💥 離して強!' : '💥 離して強台パン!';
      this.tiltBtnEl.style.borderColor = '#ef4444';
      this.tiltBtnEl.style.color = '#ffffff';
      this.tiltBtnEl.style.background = 'rgba(127,29,29,0.9)';
    } else if (ratio > 0) {
      this.tiltBtnLabelEl.textContent = isNarrow ? '✊ 溜め中...' : '✊ チャージ中...';
      this.tiltBtnEl.style.borderColor = '#f97316';
      this.tiltBtnEl.style.color = '#fff7ed';
      this.tiltBtnEl.style.background = 'rgba(15,23,42,0.9)';
    } else {
      this.tiltBtnLabelEl.textContent = isNarrow ? `👊叩 ${heat}%` : `👊台パン ${heat}%`;
      this.tiltBtnEl.style.borderColor =
        heat >= 70 ? '#ef4444' : 'rgba(251,146,60,0.55)';
      this.tiltBtnEl.style.color = heat >= 70 ? '#fca5a5' : '#fed7aa';
      this.tiltBtnEl.style.background = 'rgba(15,23,42,0.88)';
    }
  }

  /**
   * チルト・ガターガード・各種バフピルのUI表示を更新する
   */
  public setSkillUiState(skill: SkillUiState): void {
    this.latestTiltHeat = skill.tiltHeat;
    this.latestTiltPenaltySec = skill.tiltPenaltySec;
    this.syncDaipanChargeVisual();

    if (skill.tiltPenaltySec > 0) {
      this.buffTiltEl.textContent = `⚠️ 台パン禁止 ${Math.ceil(skill.tiltPenaltySec)}s`;
      this.buffTiltEl.style.display = 'inline-block';
    } else {
      this.buffTiltEl.style.display = 'none';
    }

    const gauge = Math.round(skill.guardGauge);
    if (skill.guardRemainSec > 0) {
      this.guardBtnEl.textContent = `🛡️ ${Math.ceil(skill.guardRemainSec)}s`;
      this.guardBtnEl.style.borderColor = '#38bdf8';
      this.guardBtnEl.style.color = '#e0f2fe';
      this.guardBtnEl.style.background = 'rgba(2,132,199,0.55)';
      this.guardBtnEl.style.boxShadow = '0 0 12px rgba(56,189,248,0.55)';
    } else if (gauge >= 100) {
      this.guardBtnEl.textContent = '🛡️ 発動可!';
      this.guardBtnEl.style.borderColor = '#22d3ee';
      this.guardBtnEl.style.color = '#67e8f9';
      this.guardBtnEl.style.background = 'rgba(8,51,68,0.92)';
      this.guardBtnEl.style.boxShadow = '0 0 12px rgba(34,211,238,0.65)';
    } else {
      this.guardBtnEl.textContent = `🛡️ ${gauge}%`;
      this.guardBtnEl.style.borderColor = 'rgba(148,163,184,0.4)';
      this.guardBtnEl.style.color = '#94a3b8';
      this.guardBtnEl.style.background = 'rgba(15,23,42,0.88)';
      this.guardBtnEl.style.boxShadow = 'none';
    }

    if (skill.leftBuffSec > 0) {
      this.buffLeftEl.textContent = `↔️ 押し出しUP ${Math.ceil(skill.leftBuffSec)}s`;
      this.buffLeftEl.style.display = 'inline-block';
    } else {
      this.buffLeftEl.style.display = 'none';
    }

    if (skill.rightBuffSec > 0) {
      this.buffRightEl.textContent = `💰 獲得${CONFIG.TARGETS.COIN_BOOST_MULTIPLIER}倍 ${Math.ceil(skill.rightBuffSec)}s`;
      this.buffRightEl.style.display = 'inline-block';
    } else {
      this.buffRightEl.style.display = 'none';
    }

    if (skill.blueBuffSec > 0) {
      this.buffBlueEl.textContent = `🔮 確変ブースト ${Math.ceil(skill.blueBuffSec)}s`;
      this.buffBlueEl.style.display = 'inline-block';
    } else {
      this.buffBlueEl.style.display = 'none';
    }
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
   * 演出・カメラ設定ボタンの表示を更新する
   */
  public setEffectUiState(
    shakeAndVibrate: boolean,
    effectCamera: boolean,
    firstPersonArms = true
  ): void {
    this.shakeVibrateBtnEl.textContent = `📳 画面シェイク・振動：${shakeAndVibrate ? 'ON' : 'OFF'}`;
    this.shakeVibrateBtnEl.style.borderColor = shakeAndVibrate
      ? '#38bdf8'
      : 'rgba(255,255,255,0.2)';
    this.shakeVibrateBtnEl.style.color = shakeAndVibrate ? '#e0f2fe' : '#94a3b8';

    this.effectCameraBtnEl.textContent = effectCamera
      ? '📷 カメラ：オート'
      : '📷 カメラ：固定';
    this.effectCameraBtnEl.style.borderColor = effectCamera ? '#38bdf8' : '#fbbf24';
    this.effectCameraBtnEl.style.color = effectCamera ? '#e0f2fe' : '#fde68a';

    this.cameraModeBtnEl.textContent = effectCamera ? '📷 オート' : '📷 固定';
    this.cameraModeBtnEl.style.borderColor = effectCamera
      ? 'rgba(56,189,248,0.55)'
      : '#fbbf24';
    this.cameraModeBtnEl.style.color = effectCamera ? '#e0f2fe' : '#fde68a';
    this.cameraModeBtnEl.style.background = effectCamera
      ? 'rgba(10,15,28,0.82)'
      : 'rgba(120,53,15,0.62)';

    this.fpArmsBtnEl.textContent = `🖐️ 一人称アーム表示：${firstPersonArms ? 'ON' : 'OFF'}`;
    this.fpArmsBtnEl.style.borderColor = firstPersonArms
      ? '#38bdf8'
      : 'rgba(255,255,255,0.2)';
    this.fpArmsBtnEl.style.color = firstPersonArms ? '#e0f2fe' : '#94a3b8';
  }

  /**
   * プレイモード（フリー／3分間チャレンジ）に応じてショップ導線・タイマー表示を切り替える
   */
  public setModeUi(mode: GameMode): void {
    const isFree = mode === 'free';
    this.shopBtnEl.style.display = isFree ? 'inline-block' : 'none';
    this.modalShopBtnEl.style.display = isFree ? 'inline-block' : 'none';
    this.challengeTimerEl.style.display = isFree ? 'none' : 'inline-block';
  }

  /**
   * チャレンジモード残り時間ピルの表示を更新する
   */
  public setChallengeTimer(remainSec: number | null): void {
    if (remainSec === null) {
      this.challengeTimerEl.style.display = 'none';
      return;
    }
    const whole = Math.max(0, Math.ceil(remainSec));
    const mm = String(Math.floor(whole / 60)).padStart(2, '0');
    const ss = String(whole % 60).padStart(2, '0');
    const warn = whole <= CONFIG.CHALLENGE.WARN_SEC;
    this.challengeTimerEl.textContent = `⏱️ ${mm}:${ss}`;
    this.challengeTimerEl.style.display = 'inline-block';
    this.challengeTimerEl.style.borderColor = warn ? '#ef4444' : '#38bdf8';
    this.challengeTimerEl.style.color = warn ? '#ffffff' : '#7dd3fc';
    this.challengeTimerEl.style.background = warn
      ? 'rgba(220,38,38,0.88)'
      : 'rgba(15,23,42,0.9)';
    this.challengeTimerEl.style.boxShadow = warn
      ? '0 0 14px rgba(239,68,68,0.75)'
      : '0 0 12px rgba(56,189,248,0.45)';
  }

  /**
   * モーダル内の統計と JP 履歴を更新する
   */
  public syncModalData(state: GameState): void {
    const challengeBestText =
      state.challengeRecord.playCount > 0 || state.challengeRecord.bestScore > 0
        ? `${state.challengeRecord.bestScore.toLocaleString()}pt (${state.challengeRecord.bestRank})`
        : '未挑戦';
    this.statsGridEl.innerHTML = `
      <div>ハイスコア: <strong style="color:#ffd166;">${state.highScore}枚</strong></div>
      <div>累計投入: <strong>${state.totalInserted}枚</strong></div>
      <div>累計獲得: <strong style="color:#4ade80;">${state.totalWon}枚</strong></div>
      <div>最大コンボ: <strong style="color:#38bdf8;">${state.maxCombo}コンボ</strong></div>
      <div>JP達成回数: <strong style="color:#f472b6;">${state.totalJackpots}回</strong></div>
      <div>3分間BEST: <strong style="color:#7dd3fc;">${challengeBestText}</strong></div>
    `;

    if (state.jpHistory.length === 0) {
      this.historyListEl.innerHTML = '<div style="color:#64748b;">まだ記録がありません</div>';
      return;
    }

    const normalizeJpType = (rawType: string): string => {
      if (rawType === 'GRAND JP') return 'グランドJP';
      if (rawType === 'MINI JP') return 'ミニJP';
      return rawType;
    };

    this.historyListEl.innerHTML = state.jpHistory
      .map((item) => {
        const time = new Date(item.timestamp).toLocaleTimeString('ja-JP', {
          hour: '2-digit',
          minute: '2-digit',
        });
        const label = normalizeJpType(item.type);
        const typeColor =
          label === '逆転グランドJP' || label === '逆転グランドJP×2'
            ? '#f472b6'
            : label === 'グランドJP' || label === 'グランドJP×2'
              ? '#fde047'
              : '#fbbf24';
        return `<div style="display:flex; justify-content:space-between; padding:3px 6px; background:rgba(15,23,42,0.55); border-radius:6px;">
          <span style="color:${typeColor}; font-weight:700;">${label}</span>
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
      gold: 'radial-gradient(circle, #fef08a, #f59e0b)',
      rainbow: 'conic-gradient(#ff0080, #ff8c00, #ffd700, #00e5ff, #8b5cf6, #ff0080)',
    };
    const glowMap: Record<StockColor, string> = {
      blue: '0 0 8px #38bdf8',
      green: '0 0 8px #10b981',
      red: '0 0 10px #f43f5e',
      gold: '0 0 12px #fbbf24',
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
   * 表示中の演出バナーを即座に非表示にする（暗転プチュン突入時など）
   */
  public hideBannerImmediate(): void {
    this.bannerTimerSec = 0;
    this.bannerEl.style.opacity = '0';
    this.bannerEl.style.transform = 'scale(0.88)';
  }

  /**
   * 画面閃光フラッシュを再生する
   */
  public triggerScreenFlash(color: 'white' | 'red' = 'white'): void {
    if (color === 'red') {
      this.blackoutFlashEl.style.background =
        'radial-gradient(circle, rgba(239,68,68,0.82), rgba(153,27,27,0.52) 62%, rgba(220,38,38,0.28) 100%)';
      this.blackoutFlashEl.style.opacity = '0.92';
      this.flashTimerSec = 0.42;
      return;
    }
    this.blackoutFlashEl.style.background =
      'radial-gradient(circle, rgba(255,255,255,0.92), rgba(0,229,255,0.22) 60%, transparent 80%)';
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
    this.comboEl.textContent = milestoneLabel ? milestoneLabel : `${count} コンボ！`;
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
      'white-space: nowrap',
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
      state.activeMode === 'free' &&
      state.credits <= 0 &&
      state.pendingPayout <= 0 &&
      !isRouletteActive;
    this.rechargeBtnEl.style.display = showRecharge ? 'inline-block' : 'none';

    if (this.bannerTimerSec > 0) {
      this.bannerTimerSec -= dtSeconds;
      if (this.bannerTimerSec <= 0) {
        this.bannerEl.style.opacity = '0';
        this.bannerEl.style.transform = 'scale(0.88)';
      }
    }

    if (this.btnChargeActive) {
      this.syncChargeVisual();
    }
    if (this.tiltBtnChargeActive) {
      this.syncDaipanChargeVisual();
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
