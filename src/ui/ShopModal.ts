import {
  UPGRADE_DEFS,
  UPGRADE_MAX_LEVEL,
  getUpgradeCost,
  type UpgradeId,
} from '../core/Config.ts';
import type { GameState } from '../core/GameState.ts';

export interface ShopModalHandlers {
  onToggle: (isOpen: boolean) => void;
  onPurchase: (id: UpgradeId) => void;
}

/**
 * フリーモード専用の筐体強化ショップモーダル（5項目・Lv.0〜5）
 */
export class ShopModal {
  private readonly root: HTMLDivElement;
  private readonly creditsEl: HTMLElement;
  private readonly listEl: HTMLElement;
  private readonly handlers: ShopModalHandlers;

  private opened = false;

  constructor(container: HTMLElement, handlers: ShopModalHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.dataset.shop = 'modal';
    this.root.style.cssText = [
      'display: none',
      'pointer-events: auto',
      'position: absolute',
      'inset: 0',
      'z-index: 42',
      'background: rgba(5, 8, 16, 0.80)',
      'backdrop-filter: blur(6px)',
      'align-items: center',
      'justify-content: center',
      'padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
    ].join(';');

    this.root.innerHTML = `
      <div data-shop="panel" style="width:min(500px, 100%); max-height:min(86vh, 86dvh); display:flex; flex-direction:column; overflow:hidden; background:#0f172a; border:1px solid rgba(251,191,36,0.52); border-radius:14px; color:#f1f5f9; box-shadow:0 16px 48px rgba(0,0,0,0.75);">
        <div style="flex-shrink:0; display:flex; justify-content:space-between; align-items:center; padding:13px 16px 10px; border-bottom:1px solid rgba(255,255,255,0.1); gap:8px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:18px;">🏪</span>
            <strong style="font-size:16px; color:#fde047;">筐体強化ショップ</strong>
          </div>
          <div style="display:flex; align-items:center; gap:8px;">
            <div class="cp-nowrap" style="background:rgba(30,41,59,0.9); border:1px solid rgba(251,191,36,0.45); border-radius:999px; padding:3px 10px; font-size:12px; font-weight:800; color:#ffd166;">
              所持 <span data-shop="credits">0</span> 枚
            </div>
            <button data-shop="close" type="button" title="閉じる" aria-label="閉じる" style="background:rgba(255,255,255,0.12); border:none; border-radius:8px; color:#fff; font-size:14px; padding:4px 10px; cursor:pointer;">✕</button>
          </div>
        </div>

        <div data-shop="list" style="flex:1; min-height:0; overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; padding:12px 14px; display:flex; flex-direction:column; gap:10px;"></div>
      </div>
    `;

    container.appendChild(this.root);

    this.creditsEl = this.root.querySelector('[data-shop="credits"]') as HTMLElement;
    this.listEl = this.root.querySelector('[data-shop="list"]') as HTMLElement;

    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === this.root) {
        this.close();
      }
    });

    const panel = this.root.querySelector('[data-shop="panel"]') as HTMLElement;
    panel.addEventListener('click', (e) => e.stopPropagation());

    const closeBtn = this.root.querySelector('[data-shop="close"]') as HTMLButtonElement;
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    this.listEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      const buyBtn = target?.closest('[data-shop-buy]') as HTMLButtonElement | null;
      if (!buyBtn || buyBtn.disabled) return;
      e.stopPropagation();
      const id = buyBtn.dataset.shopBuy as UpgradeId | undefined;
      if (id) {
        this.handlers.onPurchase(id);
      }
    });
  }

  /**
   * ショップモーダルを開く
   */
  public open(state: GameState): void {
    this.sync(state);
    if (this.opened) return;
    this.opened = true;
    this.root.style.display = 'flex';
    this.handlers.onToggle(true);
  }

  /**
   * ショップモーダルを閉じる
   */
  public close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.root.style.display = 'none';
    this.handlers.onToggle(false);
  }

  /**
   * ショップモーダルの開閉をトグルする
   */
  public toggle(state: GameState): void {
    if (this.opened) {
      this.close();
    } else {
      this.open(state);
    }
  }

  /**
   * 所持メダル数と5項目のレベル・効果・購入可否を再描画する
   */
  public sync(state: GameState): void {
    this.creditsEl.textContent = String(state.credits);
    this.listEl.innerHTML = UPGRADE_DEFS.map((def) => {
      const lv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, state.upgrades[def.id]));
      const nextCost = getUpgradeCost(def.id, lv);
      const isMax = nextCost === null;
      const canAfford = nextCost !== null && state.credits >= nextCost;

      const pipsHtml = Array.from({ length: UPGRADE_MAX_LEVEL })
        .map((_, idx) => {
          const filled = idx < lv;
          return `<span style="width:14px; height:6px; border-radius:3px; display:inline-block; background:${
            filled ? '#fbbf24' : 'rgba(148,163,184,0.25)'
          }; border:1px solid ${filled ? '#fde68a' : 'rgba(255,255,255,0.12)'};"></span>`;
        })
        .join('');

      const effectLine = isMax
        ? `<span style="color:#fde047; font-weight:800;">現在: ${def.formatEffect(lv)}（最大）</span>`
        : `<span>現在: <strong style="color:#7dd3fc;">${def.formatEffect(lv)}</strong> → 次: <strong style="color:#4ade80;">${def.formatEffect(lv + 1)}</strong></span>`;

      let btnLabel = 'MAX';
      let btnStyle =
        'background:rgba(245,158,11,0.22); border:1px solid rgba(251,191,36,0.65); color:#fde047; cursor:default;';
      if (nextCost !== null) {
        btnLabel = `強化 (${nextCost}枚)`;
        btnStyle = canAfford
          ? 'background:linear-gradient(135deg, #0284c7, #0ea5e9); border:1px solid #7dd3fc; color:#fff; cursor:pointer; box-shadow:0 2px 10px rgba(14,165,233,0.4);'
          : 'background:rgba(30,41,59,0.85); border:1px solid rgba(148,163,184,0.3); color:#64748b; cursor:not-allowed;';
      }

      return `
        <div data-shop-item="${def.id}" style="background:rgba(30,41,59,0.68); border:1px solid rgba(255,255,255,0.12); border-radius:11px; padding:10px 12px; display:flex; flex-direction:column; gap:6px;">
          <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
            <div style="display:flex; align-items:center; gap:6px; min-width:0;">
              <span style="font-size:16px;">${def.icon}</span>
              <strong style="font-size:13.5px; color:#f8fafc;">${def.name}</strong>
              <span data-shop-lv="${def.id}" class="cp-nowrap" style="font-size:11px; font-weight:800; color:#fbbf24; background:rgba(245,158,11,0.15); border-radius:6px; padding:1px 6px;">Lv.${lv}/${UPGRADE_MAX_LEVEL}</span>
            </div>
            <button data-shop-buy="${def.id}" type="button" ${isMax || !canAfford ? 'disabled' : ''} class="cp-nowrap" style="padding:6px 11px; border-radius:8px; font-size:11.5px; font-weight:800; flex-shrink:0; ${btnStyle}">${btnLabel}</button>
          </div>
          <div style="display:flex; gap:4px; align-items:center;">${pipsHtml}</div>
          <div style="font-size:11.5px; color:#cbd5e1; line-height:1.4;">${def.description}</div>
          <div style="font-size:11px; color:#94a3b8;">${effectLine}</div>
        </div>
      `;
    }).join('');
  }

  /**
   * ショップモーダルが現在開いているか返す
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
