import { APP_VERSION } from '../core/Config.ts';
import type { GameState } from '../core/GameState.ts';

/**
 * v0.1.0 用の簡易 HUD オーバーレイ（所持メダル・獲得/ロスト・盤面枚数・FPS・操作ガイド）
 */
export class HudOverlay {
  private readonly root: HTMLDivElement;
  private readonly creditsEl: HTMLElement;
  private readonly wonEl: HTMLElement;
  private readonly lostEl: HTMLElement;
  private readonly fieldEl: HTMLElement;
  private readonly fpsEl: HTMLElement;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position: absolute',
      'inset: 0',
      'pointer-events: none',
      'display: flex',
      'flex-direction: column',
      'justify-content: space-between',
      'padding: max(12px, env(safe-area-inset-top)) 14px max(12px, env(safe-area-inset-bottom))',
      'z-index: 10',
    ].join(';');

    this.root.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; flex-wrap:wrap;">
        <div style="background:rgba(10,15,28,0.78); border:1px solid rgba(0,217,255,0.35); border-radius:10px; padding:8px 14px; backdrop-filter:blur(6px);">
          <div style="font-size:11px; letter-spacing:0.08em; color:#7dd3fc;">CREDITS</div>
          <div data-hud="credits" style="font-size:26px; font-weight:700; color:#ffd166; line-height:1.1;">100</div>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap; background:rgba(10,15,28,0.72); border:1px solid rgba(255,255,255,0.14); border-radius:10px; padding:8px 12px; font-size:12px; backdrop-filter:blur(6px);">
          <div><span style="color:#94a3b8;">WON</span> <strong data-hud="won" style="color:#4ade80;">0</strong></div>
          <div><span style="color:#94a3b8;">LOST</span> <strong data-hud="lost" style="color:#f87171;">0</strong></div>
          <div><span style="color:#94a3b8;">FIELD</span> <strong data-hud="field" style="color:#e2e8f0;">0</strong></div>
          <div><span style="color:#94a3b8;">FPS</span> <strong data-hud="fps" style="color:#38bdf8;">60</strong></div>
          <div style="color:#64748b;">v${APP_VERSION}</div>
        </div>
      </div>
      <div style="text-align:center;">
        <span style="display:inline-block; background:rgba(10,15,28,0.68); border:1px solid rgba(255,255,255,0.12); border-radius:999px; padding:5px 14px; font-size:12px; color:#cbd5e1;">
          クリック / タップ / Space：メダル投入（長押し連射） ・ マウス / A・D / スワイプ：照準
        </span>
      </div>
    `;

    container.appendChild(this.root);

    this.creditsEl = this.root.querySelector('[data-hud="credits"]') as HTMLElement;
    this.wonEl = this.root.querySelector('[data-hud="won"]') as HTMLElement;
    this.lostEl = this.root.querySelector('[data-hud="lost"]') as HTMLElement;
    this.fieldEl = this.root.querySelector('[data-hud="field"]') as HTMLElement;
    this.fpsEl = this.root.querySelector('[data-hud="fps"]') as HTMLElement;
  }

  /**
   * 現在のゲーム状態と計測 FPS を表示へ反映する
   */
  public update(state: GameState, fps: number): void {
    this.creditsEl.textContent = String(state.credits);
    this.wonEl.textContent = String(state.totalWon);
    this.lostEl.textContent = String(state.totalLost);
    this.fieldEl.textContent = String(state.activeMedals);
    this.fpsEl.textContent = String(Math.round(fps));
  }

  /**
   * DOM 要素を破棄する
   */
  public dispose(): void {
    this.root.remove();
  }
}
