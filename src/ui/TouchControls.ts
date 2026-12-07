import { CONFIG } from '../core/Config.ts';

export type DebugKey = '1' | '2' | '3' | '4' | '5' | '6';

export interface TouchControlsOptions {
  target: HTMLElement;
  onAimChange: (x: number) => void;
  onFire: (x: number) => void;
  onUserInteract?: () => void;
  onDebugKey?: (key: DebugKey) => void;
  onToggleDebug?: () => void;
}

/**
 * PC（マウス／キーボード）およびスマホ（タップ／ドラッグ）共通のシューター照準・投入・オート制御コントローラー
 */
export class TouchControls {
  private readonly target: HTMLElement;
  private readonly onAimChange: (x: number) => void;
  private readonly onFire: (x: number) => void;
  private readonly onUserInteract?: () => void;
  private readonly onDebugKey?: (key: DebugKey) => void;
  private readonly onToggleDebug?: () => void;

  private aimX = 0;
  private isPointerDown = false;
  private isSpaceDown = false;
  private moveLeft = false;
  private moveRight = false;
  private lastFireTimeMs = 0;

  private autoSwing = false;
  private autoDrop = false;
  private swingPhase = 0;
  private inputBlocked = false;
  private debugEnabled = false;

  constructor(options: TouchControlsOptions) {
    this.target = options.target;
    this.onAimChange = options.onAimChange;
    this.onFire = options.onFire;
    this.onUserInteract = options.onUserInteract;
    this.onDebugKey = options.onDebugKey;
    this.onToggleDebug = options.onToggleDebug;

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
   * オートスイング状態を設定する
   */
  public setAutoSwing(enabled: boolean): void {
    this.autoSwing = enabled;
  }

  /**
   * オート連続投下状態を設定する
   */
  public setAutoDrop(enabled: boolean): void {
    this.autoDrop = enabled;
  }

  /**
   * モーダル表示中などの入力ブロックを設定する
   */
  public setInputBlocked(blocked: boolean): void {
    this.inputBlocked = blocked;
    if (blocked) {
      this.isPointerDown = false;
      this.isSpaceDown = false;
    }
  }

  /**
   * デバッグキー（1〜6）の有効／無効を切り替える
   */
  public setDebugEnabled(enabled: boolean): void {
    this.debugEnabled = enabled;
  }

  /**
   * 毎フレームのキーボード移動・オートスイング・長押し／オート連射を更新する
   */
  public update(dtSeconds: number, nowMs: number): void {
    if (this.inputBlocked) return;

    const moveSpeed = 2.4;
    let dir = 0;
    if (this.moveLeft) dir -= 1;
    if (this.moveRight) dir += 1;

    if (dir !== 0) {
      this.setAimX(this.aimX + dir * moveSpeed * dtSeconds);
    } else if (this.autoSwing && !this.isPointerDown) {
      this.swingPhase += dtSeconds * 1.45;
      this.setAimX(Math.sin(this.swingPhase) * 1.24);
    }

    if (
      (this.isPointerDown || this.isSpaceDown) &&
      nowMs - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS
    ) {
      this.fireNow(nowMs);
    } else if (
      this.autoDrop &&
      nowMs - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 1.45
    ) {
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

    const norm = (clientX - rect.left) / rect.width;
    const mapped = (norm - 0.12) / 0.76;
    const clampedNorm = Math.max(0, Math.min(1, mapped));
    const worldX =
      CONFIG.CABINET.SHOOTER_MIN_X +
      clampedNorm * (CONFIG.CABINET.SHOOTER_MAX_X - CONFIG.CABINET.SHOOTER_MIN_X);
    this.setAimX(worldX);
  }

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.onUserInteract?.();
    if (this.inputBlocked) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isPointerDown = true;
    this.updateAimFromClientX(e.clientX);
    const now = performance.now();
    if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
      this.fireNow(now);
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.inputBlocked) return;
    if (e.pointerType === 'mouse' || this.isPointerDown) {
      this.updateAimFromClientX(e.clientX);
    }
  };

  private readonly handlePointerUp = (): void => {
    this.isPointerDown = false;
  };

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    this.onUserInteract?.();
    if (this.inputBlocked) return;

    // 隠しコマンド: Shift + D でデバッグモードをトグル（通常の KeyD 移動より先に判定）
    if (e.shiftKey && !e.repeat && (e.code === 'KeyD' || e.key.toLowerCase() === 'd')) {
      e.preventDefault();
      this.moveRight = false;
      this.onToggleDebug?.();
      return;
    }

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
    } else if (
      this.debugEnabled &&
      !e.repeat &&
      (e.key === '1' ||
        e.key === '2' ||
        e.key === '3' ||
        e.key === '4' ||
        e.key === '5' ||
        e.key === '6')
    ) {
      this.onDebugKey?.(e.key);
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
