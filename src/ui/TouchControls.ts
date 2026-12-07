import { CONFIG } from '../core/Config.ts';

export interface TouchControlsOptions {
  target: HTMLElement;
  onAimChange: (x: number) => void;
  onFire: (x: number) => void;
}

/**
 * PC（マウス／キーボード）およびスマホ（タップ／ドラッグ）共通のシューター照準・投入コントローラー
 */
export class TouchControls {
  private readonly target: HTMLElement;
  private readonly onAimChange: (x: number) => void;
  private readonly onFire: (x: number) => void;

  private aimX = 0;
  private isPointerDown = false;
  private isSpaceDown = false;
  private moveLeft = false;
  private moveRight = false;
  private lastFireTimeMs = 0;

  constructor(options: TouchControlsOptions) {
    this.target = options.target;
    this.onAimChange = options.onAimChange;
    this.onFire = options.onFire;

    this.target.addEventListener('pointerdown', this.handlePointerDown);
    this.target.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  /**
   * 現在のシューター照準 X 座標を返す
   */
  public getAimX(): number {
    return this.aimX;
  }

  /**
   * 毎フレームのキーボード移動および長押し連射を更新する
   */
  public update(dtSeconds: number, nowMs: number): void {
    const moveSpeed = 2.4;
    let dir = 0;
    if (this.moveLeft) dir -= 1;
    if (this.moveRight) dir += 1;

    if (dir !== 0) {
      this.setAimX(this.aimX + dir * moveSpeed * dtSeconds);
    }

    if ((this.isPointerDown || this.isSpaceDown) && nowMs - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS) {
      this.fireNow(nowMs);
    }
  }

  /**
   * クレジット発射コールバックを呼び出す
   */
  private fireNow(nowMs: number): void {
    this.lastFireTimeMs = nowMs;
    this.onFire(this.aimX);
  }

  /**
   * シューター X 座標をクランプして通知する
   */
  private setAimX(nextX: number): void {
    const clamped = Math.max(
      CONFIG.CABINET.SHOOTER_MIN_X,
      Math.min(CONFIG.CABINET.SHOOTER_MAX_X, nextX)
    );
    if (clamped !== this.aimX) {
      this.aimX = clamped;
      this.onAimChange(this.aimX);
    }
  }

  /**
   * ポインター X 座標を盤面シューター位置へ変換する
   */
  private updateAimFromClientX(clientX: number): void {
    const rect = this.target.getBoundingClientRect();
    if (rect.width <= 0) return;

    // 画面左右端 15%〜85% を可動範囲全体へマッピングして端まで狙いやすくする
    const norm = (clientX - rect.left) / rect.width;
    const mapped = (norm - 0.15) / 0.70;
    const clampedNorm = Math.max(0, Math.min(1, mapped));
    const worldX =
      CONFIG.CABINET.SHOOTER_MIN_X +
      clampedNorm * (CONFIG.CABINET.SHOOTER_MAX_X - CONFIG.CABINET.SHOOTER_MIN_X);
    this.setAimX(worldX);
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isPointerDown = true;
    this.updateAimFromClientX(e.clientX);
    const now = performance.now();
    if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
      this.fireNow(now);
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' || this.isPointerDown) {
      this.updateAimFromClientX(e.clientX);
    }
  };

  private readonly handlePointerUp = (): void => {
    this.isPointerDown = false;
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      this.moveLeft = true;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      this.moveRight = true;
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!this.isSpaceDown) {
        this.isSpaceDown = true;
        const now = performance.now();
        if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
          this.fireNow(now);
        }
      }
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      this.moveLeft = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      this.moveRight = false;
    } else if (e.code === 'Space') {
      this.isSpaceDown = false;
    }
  };

  /**
   * イベントリスナーを解除する
   */
  public dispose(): void {
    this.target.removeEventListener('pointerdown', this.handlePointerDown);
    this.target.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }
}
