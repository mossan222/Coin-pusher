export interface TutorialOverlayHandlers {
  onStateChange: (active: boolean) => void;
  onComplete: (skipped: boolean) => void;
}

interface HighlightBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface TutorialStepDef {
  readonly title: string;
  readonly body: string;
  readonly getTargetRect: (containerRect: DOMRect) => HighlightBox;
}

const PADDING_PX = 8;

/**
 * 指定セレクタの DOM 要素矩形（コンテナ相対座標）を取得する。未発見時はフォールバックを返す
 */
function measureSelectorRect(
  container: HTMLElement,
  containerRect: DOMRect,
  selector: string,
  fallback: HighlightBox
): HighlightBox {
  const el = container.querySelector(selector);
  if (!(el instanceof HTMLElement)) {
    return fallback;
  }
  const r = el.getBoundingClientRect();
  if (r.width <= 1 || r.height <= 1) {
    return fallback;
  }
  return {
    left: Math.max(4, r.left - containerRect.left - PADDING_PX),
    top: Math.max(4, r.top - containerRect.top - PADDING_PX),
    width: Math.min(containerRect.width - 8, r.width + PADDING_PX * 2),
    height: Math.min(containerRect.height - 8, r.height + PADDING_PX * 2),
  };
}

/**
 * 初回プレイ向け 5 ステップのスポットライトガイドオーバーレイ
 */
export class TutorialOverlay {
  private readonly container: HTMLElement;
  private readonly handlers: TutorialOverlayHandlers;
  private readonly root: HTMLDivElement;
  private readonly spotlightEl: HTMLElement;
  private readonly cardEl: HTMLElement;
  private readonly stepCounterEl: HTMLElement;
  private readonly dotsEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly skipBtnEl: HTMLButtonElement;
  private readonly prevBtnEl: HTMLButtonElement;
  private readonly nextBtnEl: HTMLButtonElement;
  private readonly resizeObserver: ResizeObserver;

  private readonly steps: readonly TutorialStepDef[];
  private active = false;
  private stepIndex = 0;

  constructor(container: HTMLElement, handlers: TutorialOverlayHandlers) {
    this.container = container;
    this.handlers = handlers;

    this.steps = [
      {
        title: 'メダルの投入とヘビー・ジャスト',
        body: '画面を左右ドラッグ（PCはマウス／A・D）で狙い、タップ／Spaceで投入！下の投入ボタン長押し（または C キー）で 3 枚分の重いヘビーメダルを発射でき、引き切り時のジャスト投入で綺麗に着地＆ガードゲージも溜まります。',
        getTargetRect: (cr) =>
          measureSelectorRect(this.container, cr, '[data-hud="auto-controls"]', {
            left: 12,
            top: Math.max(16, cr.height - 76),
            width: Math.min(280, cr.width - 24),
            height: 60,
          }),
      },
      {
        title: 'チャッカー＆スロット保留',
        body: '上段の動くゲート（チャッカー）をメダルが通るとスロットが回転！保留は最大 8 個まで貯まり、ランプ色（青→緑→赤→虹）が熱いほど大当たり期待度アップ！',
        getTargetRect: (cr) =>
          measureSelectorRect(this.container, cr, '[data-hud="stock-card"]', {
            left: 12,
            top: 72,
            width: 190,
            height: 48,
          }),
      },
      {
        title: 'ボールを落としてJPルーレット',
        body: '盤面の光る特殊ボールを手前に 3 個落とす（または 777 揃い）と JP ルーレットが発動！大量メダルが降る「グランドJP」を狙いましょう。',
        getTargetRect: (cr) =>
          measureSelectorRect(this.container, cr, '.cp-card-jp', {
            left: Math.max(12, cr.width - 240),
            top: 12,
            width: 224,
            height: 54,
          }),
      },
      {
        title: '確変＆激アツ演出の見どころ',
        body: '奇数揃いで「確変」に突入し当選率が大幅アップ！リーチ中の突然の消灯「ブラックアウト」や、ミニJP停止直後の「逆転昇格」に大注目です。',
        getTargetRect: (cr) => {
          const isPortrait = cr.width < cr.height;
          return isPortrait
            ? {
                left: cr.width * 0.1,
                top: cr.height * 0.18,
                width: cr.width * 0.8,
                height: cr.height * 0.22,
              }
            : {
                left: cr.width * 0.32,
                top: cr.height * 0.11,
                width: cr.width * 0.36,
                height: cr.height * 0.26,
              };
        },
      },
      {
        title: '台パン・強化ショップ・チャレンジ',
        body: '手前の 👊 台パン（短押し軽／0.4秒長押し強・Tキー）で縁のメダルを押し出せます（警戒100%でTILT注意！）。右上の「🏪」から筐体を強化でき、タイトルからは「⏱️ 3分間チャレンジ」にも挑めます。詳細は「?」からいつでも確認できます！',
        getTargetRect: (cr) =>
          measureSelectorRect(this.container, cr, '[data-hud="top-actions"]', {
            left: Math.max(12, cr.width - 140),
            top: 48,
            width: 124,
            height: 44,
          }),
      },
    ];

    this.root = document.createElement('div');
    this.root.dataset.tutorial = 'overlay';
    this.root.style.cssText = [
      'display: none',
      'pointer-events: auto',
      'position: absolute',
      'inset: 0',
      'z-index: 45',
      'overflow: hidden',
    ].join(';');

    this.root.innerHTML = `
      <div data-tutorial="spotlight" style="position:absolute; left:0; top:0; width:120px; height:48px; border-radius:12px; border:2px solid #38bdf8; box-shadow:0 0 0 9999px rgba(4, 8, 18, 0.76), 0 0 20px rgba(56, 189, 248, 0.85); pointer-events:none; transition:left 0.22s ease, top 0.22s ease, width 0.22s ease, height 0.22s ease;"></div>

      <div data-tutorial="card" style="position:absolute; left:12px; top:12px; width:min(368px, calc(100% - 24px)); background:#0f172a; border:1px solid rgba(56,189,248,0.55); border-radius:14px; padding:14px 16px; color:#f1f5f9; box-shadow:0 16px 40px rgba(0,0,0,0.78); display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div style="display:flex; align-items:center; gap:8px;">
            <span data-tutorial="counter" style="background:rgba(2,132,199,0.28); border:1px solid rgba(56,189,248,0.5); border-radius:999px; padding:2px 9px; font-size:11px; font-weight:800; color:#7dd3fc;">1 / 5</span>
            <div data-tutorial="dots" style="display:flex; gap:5px; align-items:center;"></div>
          </div>
          <button data-tutorial="skip-btn" type="button" style="background:transparent; border:1px solid rgba(255,255,255,0.22); border-radius:8px; color:#94a3b8; font-size:11px; font-weight:700; padding:3px 9px; cursor:pointer;">スキップ</button>
        </div>

        <div data-tutorial="title" style="font-size:16px; font-weight:900; color:#fde047; line-height:1.3;"></div>
        <div data-tutorial="body" style="font-size:13px; line-height:1.6; color:#e2e8f0;"></div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:2px;">
          <button data-tutorial="prev-btn" type="button" style="background:#1e293b; border:1px solid rgba(255,255,255,0.2); border-radius:9px; color:#cbd5e1; font-size:12px; font-weight:700; padding:8px 14px; cursor:pointer;">戻る</button>
          <button data-tutorial="next-btn" type="button" style="flex:1; background:linear-gradient(135deg, #0284c7, #2563eb); border:1px solid #7dd3fc; border-radius:9px; color:#ffffff; font-size:13px; font-weight:800; padding:8px 16px; cursor:pointer; box-shadow:0 4px 14px rgba(2,132,199,0.45);">次へ</button>
        </div>
      </div>
    `;

    container.appendChild(this.root);

    this.spotlightEl = this.root.querySelector('[data-tutorial="spotlight"]') as HTMLElement;
    this.cardEl = this.root.querySelector('[data-tutorial="card"]') as HTMLElement;
    this.stepCounterEl = this.root.querySelector('[data-tutorial="counter"]') as HTMLElement;
    this.dotsEl = this.root.querySelector('[data-tutorial="dots"]') as HTMLElement;
    this.titleEl = this.root.querySelector('[data-tutorial="title"]') as HTMLElement;
    this.bodyEl = this.root.querySelector('[data-tutorial="body"]') as HTMLElement;
    this.skipBtnEl = this.root.querySelector('[data-tutorial="skip-btn"]') as HTMLButtonElement;
    this.prevBtnEl = this.root.querySelector('[data-tutorial="prev-btn"]') as HTMLButtonElement;
    this.nextBtnEl = this.root.querySelector('[data-tutorial="next-btn"]') as HTMLButtonElement;

    this.root.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => e.stopPropagation());

    this.skipBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.finish(true);
    });
    this.prevBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.goPrev();
    });
    this.nextBtnEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.goNext();
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (this.active) {
        this.layoutCurrentStep();
      }
    });
    this.resizeObserver.observe(this.container);
    window.addEventListener('keydown', this.handleKeyDown, true);
  }

  /**
   * 5 ステップガイドを開始する
   */
  public start(_force = false): void {
    this.stepIndex = 0;
    this.active = true;
    this.root.style.display = 'block';
    this.handlers.onStateChange(true);
    this.renderCurrentStep();
    requestAnimationFrame(() => {
      if (this.active) {
        this.layoutCurrentStep();
      }
    });
  }

  /**
   * ガイドを外部から中断・非表示にする
   */
  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.root.style.display = 'none';
    this.handlers.onStateChange(false);
  }

  /**
   * ガイドが表示中か返す
   */
  public isActive(): boolean {
    return this.active;
  }

  /**
   * リソースとイベントリスナーを破棄する
   */
  public dispose(): void {
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.root.remove();
  }

  private goPrev(): void {
    if (!this.active || this.stepIndex <= 0) return;
    this.stepIndex -= 1;
    this.renderCurrentStep();
  }

  private goNext(): void {
    if (!this.active) return;
    if (this.stepIndex >= this.steps.length - 1) {
      this.finish(false);
      return;
    }
    this.stepIndex += 1;
    this.renderCurrentStep();
  }

  private finish(skipped: boolean): void {
    if (!this.active) return;
    this.active = false;
    this.root.style.display = 'none';
    this.handlers.onStateChange(false);
    this.handlers.onComplete(skipped);
  }

  private renderCurrentStep(): void {
    const step = this.steps[this.stepIndex];
    this.stepCounterEl.textContent = `${this.stepIndex + 1} / ${this.steps.length}`;
    this.titleEl.textContent = step.title;
    this.bodyEl.textContent = step.body;

    this.dotsEl.innerHTML = this.steps
      .map((_, i) => {
        const current = i === this.stepIndex;
        const bg = current ? '#38bdf8' : i < this.stepIndex ? '#0284c7' : 'rgba(148,163,184,0.35)';
        return `<span style="width:${current ? 14 : 7}px; height:7px; border-radius:999px; background:${bg}; display:inline-block; transition:all 0.2s;"></span>`;
      })
      .join('');

    const isFirst = this.stepIndex === 0;
    const isLast = this.stepIndex === this.steps.length - 1;
    this.prevBtnEl.disabled = isFirst;
    this.prevBtnEl.style.opacity = isFirst ? '0.4' : '1';
    this.prevBtnEl.style.cursor = isFirst ? 'default' : 'pointer';

    this.nextBtnEl.textContent = isLast ? 'ゲームを始める！' : '次へ';
    this.nextBtnEl.style.background = isLast
      ? 'linear-gradient(135deg, #f59e0b, #ea580c)'
      : 'linear-gradient(135deg, #0284c7, #2563eb)';
    this.nextBtnEl.style.borderColor = isLast ? '#fef08a' : '#7dd3fc';

    this.layoutCurrentStep();
  }

  private layoutCurrentStep(): void {
    const cr = this.container.getBoundingClientRect();
    if (cr.width <= 0 || cr.height <= 0) return;

    const box = this.steps[this.stepIndex].getTargetRect(cr);
    this.spotlightEl.style.left = `${Math.round(box.left)}px`;
    this.spotlightEl.style.top = `${Math.round(box.top)}px`;
    this.spotlightEl.style.width = `${Math.round(box.width)}px`;
    this.spotlightEl.style.height = `${Math.round(box.height)}px`;

    const cardRect = this.cardEl.getBoundingClientRect();
    const cardW = cardRect.width || Math.min(368, cr.width - 24);
    const cardH = cardRect.height || 180;

    const targetCenterX = box.left + box.width / 2;
    const targetCenterY = box.top + box.height / 2;
    const cardLeft = Math.max(12, Math.min(cr.width - cardW - 12, targetCenterX - cardW / 2));

    const placeBelow = targetCenterY < cr.height * 0.48;
    const preferredTop = placeBelow ? box.top + box.height + 14 : box.top - cardH - 14;
    const cardTop = Math.max(12, Math.min(cr.height - cardH - 12, preferredTop));

    this.cardEl.style.left = `${Math.round(cardLeft)}px`;
    this.cardEl.style.top = `${Math.round(cardTop)}px`;
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.active) return;
    if (e.code === 'ArrowRight' || e.code === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      e.stopPropagation();
      this.goNext();
    } else if (e.code === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      this.goPrev();
    } else if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.finish(true);
    }
  };
}
