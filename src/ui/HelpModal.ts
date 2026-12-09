import { APP_VERSION, CONFIG } from '../core/Config.ts';

export type HelpTabKey = 'controls' | 'slot' | 'jackpot' | 'skills' | 'settings';

export interface HelpModalHandlers {
  onToggle: (isOpen: boolean) => void;
  onReplayTutorial: () => void;
}

interface TabDef {
  readonly key: HelpTabKey;
  readonly label: string;
}

const TABS: readonly TabDef[] = [
  { key: 'controls', label: '基本操作' },
  { key: 'slot', label: 'スロット' },
  { key: 'jackpot', label: 'ボール・JP' },
  { key: 'skills', label: 'スキル・強化' },
  { key: 'settings', label: '設定・キー' },
];

/**
 * いつでも開ける 4 タブ式「遊び方・ヘルプ」モーダル
 * PC 横画面・スマホ縦画面の双方で見切れなくスクロール閲覧できる
 */
export class HelpModal {
  private readonly root: HTMLDivElement;
  private readonly bodyEl: HTMLElement;
  private readonly tabButtons: NodeListOf<HTMLButtonElement>;
  private readonly handlers: HelpModalHandlers;

  private opened = false;

  constructor(container: HTMLElement, handlers: HelpModalHandlers) {
    this.handlers = handlers;

    this.root = document.createElement('div');
    this.root.dataset.help = 'modal';
    this.root.style.cssText = [
      'display: none',
      'pointer-events: auto',
      'position: absolute',
      'inset: 0',
      'z-index: 40',
      'background: rgba(5, 8, 16, 0.80)',
      'backdrop-filter: blur(6px)',
      'align-items: center',
      'justify-content: center',
      'padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))',
    ].join(';');

    const tabsHtml = TABS.map(
      (tab) =>
        `<button data-help-tab="${tab.key}" type="button" style="padding:7px 2px; border-radius:8px; border:1px solid rgba(255,255,255,0.16); background:#1e293b; color:#cbd5e1; font-size:clamp(9.5px, 2.4vw, 11.5px); font-weight:700; cursor:pointer; white-space:nowrap;">${tab.label}</button>`
    ).join('');

    this.root.innerHTML = `
      <div data-help="panel" style="width:min(540px, 100%); max-height:min(86vh, 86dvh); display:flex; flex-direction:column; overflow:hidden; background:#0f172a; border:1px solid rgba(56,189,248,0.42); border-radius:14px; color:#f1f5f9; box-shadow:0 16px 48px rgba(0,0,0,0.72);">
        <div style="flex-shrink:0; display:flex; justify-content:space-between; align-items:center; padding:13px 16px 10px; border-bottom:1px solid rgba(255,255,255,0.1);">
          <div style="display:flex; align-items:center; gap:8px;">
            <span style="font-size:17px;">📖</span>
            <strong style="font-size:16px; color:#38bdf8;">遊び方・ルール（ver ${APP_VERSION}）</strong>
          </div>
          <button data-help="close" type="button" title="閉じる" aria-label="閉じる" style="background:rgba(255,255,255,0.12); border:none; border-radius:8px; color:#fff; font-size:14px; padding:4px 10px; cursor:pointer;">✕</button>
        </div>

        <div style="flex-shrink:0; display:grid; grid-template-columns:repeat(5, 1fr); gap:4px; padding:8px 10px; background:rgba(15,23,42,0.96); border-bottom:1px solid rgba(255,255,255,0.08);">
          ${tabsHtml}
        </div>

        <div data-help="body" style="flex:1; min-height:0; overflow-y:auto; touch-action:pan-y; overscroll-behavior:contain; -webkit-overflow-scrolling:touch; padding:14px 16px; font-size:13px; line-height:1.65; color:#e2e8f0; display:flex; flex-direction:column; gap:12px;"></div>
      </div>
    `;

    container.appendChild(this.root);

    this.bodyEl = this.root.querySelector('[data-help="body"]') as HTMLElement;
    this.tabButtons = this.root.querySelectorAll('[data-help-tab]') as NodeListOf<HTMLButtonElement>;

    this.root.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
    });
    this.root.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === this.root) {
        this.close();
      }
    });

    const panel = this.root.querySelector('[data-help="panel"]') as HTMLElement;
    panel.addEventListener('click', (e) => e.stopPropagation());

    const closeBtn = this.root.querySelector('[data-help="close"]') as HTMLButtonElement;
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });

    this.tabButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const tab = btn.dataset.helpTab as HelpTabKey | undefined;
        if (tab) {
          this.setActiveTab(tab);
        }
      });
    });

    this.bodyEl.addEventListener('click', (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-help="replay-tutorial-btn"]')) {
        e.stopPropagation();
        this.close();
        this.handlers.onReplayTutorial();
      }
    });

    window.addEventListener('keydown', this.handleKeyDown, true);
    this.setActiveTab('controls');
  }

  /**
   * ヘルプモーダルを開く
   */
  public open(initialTab?: HelpTabKey): void {
    if (initialTab) {
      this.setActiveTab(initialTab);
    } else {
      this.bodyEl.scrollTop = 0;
    }
    if (this.opened) return;
    this.opened = true;
    this.root.style.display = 'flex';
    this.handlers.onToggle(true);
  }

  /**
   * ヘルプモーダルを閉じる
   */
  public close(): void {
    if (!this.opened) return;
    this.opened = false;
    this.root.style.display = 'none';
    this.handlers.onToggle(false);
  }

  /**
   * 開閉をトグルする
   */
  public toggle(): void {
    if (this.opened) {
      this.close();
    } else {
      this.open();
    }
  }

  /**
   * モーダルが開いているか返す
   */
  public isOpen(): boolean {
    return this.opened;
  }

  /**
   * イベントリスナーと DOM を破棄する
   */
  public dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown, true);
    this.root.remove();
  }

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (!this.opened) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  private setActiveTab(tab: HelpTabKey): void {
    this.tabButtons.forEach((btn) => {
      const active = btn.dataset.helpTab === tab;
      btn.style.background = active ? '#0284c7' : '#1e293b';
      btn.style.borderColor = active ? '#7dd3fc' : 'rgba(255,255,255,0.16)';
      btn.style.color = active ? '#ffffff' : '#cbd5e1';
    });
    this.bodyEl.innerHTML = this.renderTabContent(tab);
    this.bodyEl.scrollTop = 0;
  }

  private renderTabContent(tab: HelpTabKey): string {
    if (tab === 'controls') {
      return `
        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#7dd3fc; margin-bottom:6px;">🎯 メダルの投入と照準</div>
          <p style="margin:0 0 8px;">上部のシューターからメダルを落とし、動くプッシャーで手前の獲得口へ押し出しましょう。左右の溝に落ちたメダルはロストになります。</p>
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <tr style="border-bottom:1px solid rgba(255,255,255,0.1);">
              <th style="text-align:left; padding:5px 4px; color:#94a3b8; width:28%;">環境</th>
              <th style="text-align:left; padding:5px 4px; color:#94a3b8;">照準＆発射操作</th>
            </tr>
            <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
              <td style="padding:6px 4px; font-weight:700; color:#fde68a;">PC</td>
              <td style="padding:6px 4px;">マウス移動 または <kbd style="background:#0f172a; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:1px 5px;">A</kbd>/<kbd style="background:#0f172a; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:1px 5px;">D</kbd>・<kbd style="background:#0f172a; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:1px 5px;">←</kbd>/<kbd style="background:#0f172a; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:1px 5px;">→</kbd> で照準。<br>左クリック または <kbd style="background:#0f172a; border:1px solid rgba(255,255,255,0.25); border-radius:4px; padding:1px 5px;">Space</kbd> で投入（長押しで連射）。</td>
            </tr>
            <tr>
              <td style="padding:6px 4px; font-weight:700; color:#7dd3fc;">スマホ</td>
              <td style="padding:6px 4px;">画面を左右ドラッグで照準。<br>タップで 1 枚投入、長押しで連続投入。</td>
            </tr>
          </table>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fbbf24; margin-bottom:6px;">⚡ ヘビーメダル・ジャスト投入・BET倍率</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>ヘビーメダル：</strong> 投入ボタン長押し（または <code>C</code> / 右クリック長押し）で <strong>3枚消費の大重量メダル</strong> を発射！積み上がった山やボールを強力に押し出せます。</li>
            <li><strong>ジャスト投入：</strong> プッシャーが最奥へ引き切った瞬間に手動投入すると <strong>JUST!</strong> が発動！ブレを抑えて平積み着地し、ガードゲージが <strong>+7%</strong>（強化で最大+10%）溜まります。</li>
            <li><strong>BET倍率（×1 / ×3 / ×5）：</strong> 下部 <code>BET</code> ボタン（<code>B</code> キー）で切替。倍率に応じてコイン色・配当・確変期待度・JPステップがスケールします。</li>
          </ul>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#4ade80; margin-bottom:6px;">🎮 オート機能・2つのモード</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>フリープレイ：</strong> 強化ショップ（🏪）や 0 枚無料リチャージ（+${CONFIG.GAME.RECHARGE_AMOUNT}枚）を使ってじっくり遊べる常設モード。</li>
            <li><strong>⏱️ 3分間チャレンジ：</strong> タイトル画面から挑戦できる 180 秒のスコアアタック（初期 ${CONFIG.CHALLENGE.INITIAL_CREDITS} 枚・強化 Lv.0・リチャージ不可の公平ルール）。</li>
          </ul>
        </div>
      `;
    }

    if (tab === 'slot') {
      return `
        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#7dd3fc; margin-bottom:6px;">🎰 チャッカー＆保留レベルアップ制</div>
          <p style="margin:0 0 8px;">上段ゲート（チャッカー）を通過すると保留が貯まります（最大 ${CONFIG.SLOT.MAX_STOCK} 個）。満タン時にさらに通過すると、既存の保留が <strong>青 → 緑 → 赤 → 金</strong> へ順番に昇格！</p>
          <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center; font-size:12px;">
            <span style="padding:3px 8px; border-radius:999px; background:rgba(2,132,199,0.35); border:1px solid #38bdf8;">🔵 青</span>
            <span>→</span>
            <span style="padding:3px 8px; border-radius:999px; background:rgba(5,150,105,0.35); border:1px solid #10b981;">🟢 緑</span>
            <span>→</span>
            <span style="padding:3px 8px; border-radius:999px; background:rgba(225,29,72,0.35); border:1px solid #f43f5e;">🔴 赤</span>
            <span>→</span>
            <span style="padding:3px 8px; border-radius:999px; background:rgba(245,158,11,0.4); border:1px solid #fbbf24;">🟡 金 (50%+)</span>
            <span>／</span>
            <span style="padding:3px 8px; border-radius:999px; background:linear-gradient(90deg, rgba(236,72,153,0.5), rgba(250,204,21,0.5), rgba(6,182,212,0.5)); border:1px solid #fde047;">🌈 虹 (激アツ)</span>
          </div>
          <p style="margin:8px 0 0; font-size:11.5px; color:#94a3b8;">※ 8 個すべてが金または虹の状態で通過すると <strong>+${CONFIG.SLOT.STOCK_FULL_BONUS_V2}×BET枚</strong> の満タンボーナスを獲得できます。</p>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fbbf24; margin-bottom:6px;">💎 スロット配当＆恩恵一覧（BET ×1 基準）</div>
          <table style="width:100%; border-collapse:collapse; font-size:12px;">
            <tr style="border-bottom:1px solid rgba(255,255,255,0.12); color:#94a3b8;">
              <th style="text-align:left; padding:5px 4px;">揃い絵柄</th>
              <th style="text-align:left; padding:5px 4px;">払い出し・恩恵</th>
            </tr>
            <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
              <td style="padding:6px 4px; font-weight:700; color:#60a5fa;">222 / 444 / 666</td>
              <td style="padding:6px 4px;"><strong>${CONFIG.SLOT.PAYOUT_EVEN}枚 × BET</strong>（確変中なら通常モードへ復帰）</td>
            </tr>
            <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
              <td style="padding:6px 4px; font-weight:700; color:#fb7185;">111 / 333 / 555</td>
              <td style="padding:6px 4px;"><strong>${CONFIG.SLOT.PAYOUT_ODD}枚 × BET</strong> ＋ <strong style="color:#f472b6;">確変（FEVER）突入・継続！</strong></td>
            </tr>
            <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
              <td style="padding:6px 4px; font-weight:700; color:#34d399;">ボール揃い</td>
              <td style="padding:6px 4px;"><strong>${CONFIG.SLOT.PAYOUT_BALL}枚 × BET</strong> ＋ <strong>特殊ボール 1 個追加ドロップ</strong></td>
            </tr>
            <tr>
              <td style="padding:6px 4px; font-weight:800; color:#fde047;">777</td>
              <td style="padding:6px 4px;"><strong>${CONFIG.SLOT.PAYOUT_SEVEN}枚 × BET</strong> ＋ <strong style="color:#fde047;">ダイレクト JP コース選択へ！</strong></td>
            </tr>
          </table>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#f472b6; margin-bottom:6px;">🔥 確変（FEVER）＆ リーチ注目演出</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>確変モード：</strong> 当選率大幅アップ（継続率 65%〜75%、BET倍率や青ボールで向上）。</li>
            <li><strong>リーチ注目カメラ：</strong> 左右が揃うとカメラがズーム！ロング／激アツ時は全消灯「ブラックアウト」が発生することも！</li>
          </ul>
        </div>
      `;
    }

    if (tab === 'jackpot') {
      return `
        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#7dd3fc; margin-bottom:6px;">🔮 特殊ボール 3 種 ＆ JPステップ</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong style="color:#f87171;">🔴 赤ボール：</strong> JPステップ <strong>+2</strong> ＋ 獲得ボーナス。</li>
            <li><strong style="color:#60a5fa;">🔵 青ボール：</strong> JPステップ +1 ＋ <strong>強制赤保留割り込み追加</strong> ＋ 15秒〜25秒の <strong>確変ブースト</strong>。</li>
            <li><strong style="color:#fb923c;">💣 ボムボール：</strong> 下段最前面到達または落下で <strong>爆発</strong>！周囲のメダルを手前へ吹き飛ばして大量雪崩を誘発します。</li>
            <li><strong>ステップ ${CONFIG.BALL.STEPS_FOR_JP} 到達</strong>（または <code>777</code>）で <strong>JP コース選択</strong> へ突入！</li>
          </ul>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fbbf24; margin-bottom:6px;">🎡 JPコース選択 ＆ ダブルアップ</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>🛡️ 堅実コース：</strong> ハズレなし（最低 20枚）。GRAND JP＝プログレッシブ全額、MINI＝80枚、逆転昇格率 <strong>18%</strong>。</li>
            <li><strong>🔥 ハイリスクコース：</strong> OUT（+5枚）がある代わりに <strong>GRAND JP が 2 倍（最大 2,000枚）</strong>、MINI＝120枚、逆転昇格率 <strong>28%</strong>！</li>
            <li><strong>⚡ 50/50 ダブルアップ：</strong> 通常配当（20/30/40/55枚）停止時に 5 秒間だけ挑戦可能。成功で <strong>2倍</strong>、失敗で 0 枚！</li>
          </ul>
        </div>

        <div style="background:linear-gradient(135deg, rgba(147,51,234,0.28), rgba(219,39,119,0.24)); border:1px solid rgba(244,114,182,0.45); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fde047; margin-bottom:6px;">⚡ グランドJP限定プチュン ＆ 逆転昇格</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>グランドJP直撃：</strong> 停止直前に予告なく全照明ブラックアウトが発生し、専用BGM＆レインボー解放！</li>
            <li><strong>逆転昇格：</strong> ミニJP停止表示の直後（約 1 秒後）に突然プチュン暗転し <strong>「逆転昇格！！グランドJP獲得！」</strong> に化けることがあります！</li>
          </ul>
        </div>
      `;
    }

    if (tab === 'skills') {
      return `
        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fb923c; margin-bottom:6px;">👊 台パン（軽・強2段階） ＆ 🛡️ ガターガード</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong>👊 台パン（短押し軽／0.4秒長押し強・<code>T</code> キー）：</strong> 一人称アームの拳で筐体を叩き、手前のメダルやボールを前へ押し出します。強台パンは衝撃 <strong>1.45倍</strong> の両手／大振り攻撃！ただし警戒ゲージが 100% に達すると <strong>⚠️ 台パン禁止！TILT発生（6秒停止・獲得0枚）</strong>！</li>
            <li><strong>🛡️ ガード（<code>G</code> キー）：</strong> ジャスト投入・的当て・コンボ10・大当たりでゲージを溜め、100% で発動。10秒〜15秒間、左右ガターへの横落ちを完全ブロック！</li>
          </ul>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#22d3ee; margin-bottom:6px;">🎯 釘ゾーン左右ターゲット（的当てバフ）</div>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
            <li><strong style="color:#67e8f9;">左の的（6回命中）：</strong> 12秒間 <strong>ワイドプッシュ</strong>（プッシャーの押し出し幅が 1.18m へ拡大）。</li>
            <li><strong style="color:#fde047;">右の的（6回命中）：</strong> 12秒間 <strong>獲得メダル 1.35 倍</strong>（端数は切り捨てず小数蓄積で正確に加算）。</li>
          </ul>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#fde047; margin-bottom:6px;">🏪 筐体強化ショップ（フリーモード専用 / <code>K</code> キー）</div>
          <p style="margin:0 0 6px;">獲得メダルを使って 5 項目を Lv.5 まで恒久強化できます（チャレンジモード中は全項目 Lv.0 固定）。</p>
          <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:3px; font-size:12px;">
            <li><strong>チャッカー幅拡大</strong> / <strong>プッシャー速度</strong>（上限 1.25x） / <strong>ガター幅縮小</strong></li>
            <li><strong>特殊ボール強化</strong>（ボム率・青時間） / <strong>スキル＆耐チルト</strong></li>
          </ul>
        </div>

        <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
          <div style="font-weight:800; color:#c084fc; margin-bottom:6px;">⏱️ 3分間チャレンジスコア計算</div>
          <p style="margin:0; font-size:12px;"><code>獲得枚数×10 ＋ 残り秒数×5 ＋ JP回数×500 ＋ ジャスト×15 ＋ 最大コンボ×8</code></p>
          <p style="margin:4px 0 0; font-size:11.5px; color:#94a3b8;">ランク判定：S (7,500+) / A (4,500+) / B (2,200+) / C</p>
        </div>
      `;
    }

    return `
      <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
        <div style="font-weight:800; color:#7dd3fc; margin-bottom:6px;">🎛️ 設定（画面右上の ⚙️ から変更可能）</div>
        <ul style="margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px;">
          <li><strong>画面シェイク・振動：</strong> 演出や台パン時の画面振動・スマホバイブを切り替えます。</li>
          <li><strong>カメラ（オート / 固定）：</strong> オート（リーチ・JPで自動ズーム）と固定（演出中も標準プレイアングルに固定）を切替可能。画面右上の 📷 ボタンからもワンタップで切替できます。</li>
          <li><strong>一人称アーム表示（ON / OFF）：</strong> 手前に表示される腕とメダルカップの表示を切り替えます（OFF でも台パンは即時発動）。</li>
          <li><strong>描画品質 / 音量 / タイトル復帰：</strong> 画質・BGM/SE音量調整やタイトルへの戻りが可能です。</li>
        </ul>
      </div>

      <div style="background:rgba(30,41,59,0.72); border-radius:10px; padding:11px 12px;">
        <div style="font-weight:800; color:#fbbf24; margin-bottom:6px;">⌨️ PC ショートカットキー</div>
        <table style="width:100%; border-collapse:collapse; font-size:12px;">
          <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:4px; width:38%;"><code>A</code> / <code>D</code>・<code>←</code> / <code>→</code></td>
            <td style="padding:4px;">シューターの左右照準移動</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:4px;"><code>Space</code> / 左クリック</td>
            <td style="padding:4px;">通常メダル投入（長押し連射）</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:4px;"><code>C</code> / 右クリック長押</td>
            <td style="padding:4px;">チャージ投入（ヘビーメダル）</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:4px;"><code>B</code> / <code>T</code> / <code>G</code></td>
            <td style="padding:4px;">BET切替 / 台パン(短:軽・長:強) / ガターガード</td>
          </tr>
          <tr style="border-bottom:1px solid rgba(255,255,255,0.08);">
            <td style="padding:4px;"><code>K</code> / <code>?</code>・<code>H</code></td>
            <td style="padding:4px;">強化ショップ / このヘルプを開閉</td>
          </tr>
          <tr>
            <td style="padding:4px;"><code>Esc</code></td>
            <td style="padding:4px;">開いているモーダルを閉じる</td>
          </tr>
        </table>
      </div>

      <button data-help="replay-tutorial-btn" type="button" style="width:100%; padding:10px 12px; border-radius:10px; border:1px solid rgba(56,189,248,0.55); background:linear-gradient(135deg, rgba(2,132,199,0.35), rgba(30,41,59,0.85)); color:#e0f2fe; font-size:13px; font-weight:800; cursor:pointer;">
        🎓 初回ガイドをもう一度見る
      </button>
    `;
  }
}
