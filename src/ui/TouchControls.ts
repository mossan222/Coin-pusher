import { CONFIG, type DaipanPower } from '../core/Config.ts';

export type DebugKey = '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '0';

export interface TouchControlsOptions {
  target: HTMLElement;
  onAimChange: (x: number) => void;
  onFire: (x: number, isAuto: boolean) => void;
  onFireHeavy?: (x: number) => void;
  onCycleBet?: () => void;
  onTriggerDaipan?: (power: DaipanPower) => void;
  onDaipanChargeProgress?: (ratio: number) => void;
  onTriggerGuard?: () => void;
  onChargeProgress?: (ratio: number) => void;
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
  private readonly onFire: (x: number, isAuto: boolean) => void;
  private readonly onFireHeavy?: (x: number) => void;
  private readonly onCycleBet?: () => void;
  private readonly onTriggerDaipan?: (power: DaipanPower) => void;
  private readonly onDaipanChargeProgress?: (ratio: number) => void;
  private readonly onTriggerGuard?: () => void;
  private readonly onChargeProgress?: (ratio: number) => void;
  private readonly onUserInteract?: () => void;
  private readonly onDebugKey?: (key: DebugKey) => void;
  private readonly onToggleDebug?: () => void;

  private aimX = 0;
  private isPointerDown = false;
  private isSpaceDown = false;
  private isChargeKeyDown = false;
  private isRightMouseCharging = false;
  private chargeElapsedSec = 0;
  private isDaipanKeyDown = false;
  private daipanChargeElapsedSec = 0;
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
    this.onFireHeavy = options.onFireHeavy;
    this.onCycleBet = options.onCycleBet;
    this.onTriggerDaipan = options.onTriggerDaipan;
    this.onDaipanChargeProgress = options.onDaipanChargeProgress;
    this.onTriggerGuard = options.onTriggerGuard;
    this.onChargeProgress = options.onChargeProgress;
    this.onUserInteract = options.onUserInteract;
    this.onDebugKey = options.onDebugKey;
    this.onToggleDebug = options.onToggleDebug;

    this.target.addEventListener('pointerdown', this.handlePointerDown);
    this.target.addEventListener('pointermove', this.handlePointerMove);
    this.target.addEventListener('contextmenu', this.handleContextMenu);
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
      if (this.isChargeKeyDown || this.isRightMouseCharging) {
        this.isChargeKeyDown = false;
        this.isRightMouseCharging = false;
        this.chargeElapsedSec = 0;
        this.onChargeProgress?.(0);
      }
      if (this.isDaipanKeyDown) {
        this.isDaipanKeyDown = false;
        this.daipanChargeElapsedSec = 0;
        this.onDaipanChargeProgress?.(0);
      }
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

    if (this.isChargeKeyDown || this.isRightMouseCharging) {
      this.chargeElapsedSec += dtSeconds;
      this.onChargeProgress?.(Math.min(1, this.chargeElapsedSec / CONFIG.MEDAL.HEAVY_CHARGE_SEC));
    }

    if (this.isDaipanKeyDown) {
      this.daipanChargeElapsedSec += dtSeconds;
      this.onDaipanChargeProgress?.(
        Math.min(1, this.daipanChargeElapsedSec / CONFIG.SKILLS.DAIPAN_CHARGE_SEC)
      );
    }

    if (
      (this.isPointerDown || this.isSpaceDown) &&
      nowMs - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS
    ) {
      this.fireNow(nowMs, false);
    } else if (
      this.autoDrop &&
      nowMs - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 1.45
    ) {
      this.fireNow(nowMs, true);
    }
  }

  /**
   * クレジット発射コールバックを呼び出す
   */
  private fireNow(nowMs: number, isAuto: boolean): void {
    this.lastFireTimeMs = nowMs;
    this.onFire(this.aimX, isAuto);
  }

  private releaseChargeIfActive(): void {
    if (!this.isChargeKeyDown && !this.isRightMouseCharging) return;
    const charged = this.chargeElapsedSec >= CONFIG.MEDAL.HEAVY_CHARGE_SEC;
    this.isChargeKeyDown = false;
    this.isRightMouseCharging = false;
    this.chargeElapsedSec = 0;
    this.onChargeProgress?.(0);

    if (this.inputBlocked) return;
    const now = performance.now();
    if (charged && this.onFireHeavy) {
      this.lastFireTimeMs = now;
      this.onFireHeavy(this.aimX);
    } else if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
      this.fireNow(now, false);
    }
  }

  private releaseDaipanKeyIfActive(): void {
    if (!this.isDaipanKeyDown) return;
    const isHeavy = this.daipanChargeElapsedSec >= CONFIG.SKILLS.DAIPAN_CHARGE_SEC;
    this.isDaipanKeyDown = false;
    this.daipanChargeElapsedSec = 0;
    this.onDaipanChargeProgress?.(0);

    if (this.inputBlocked) return;
    this.onTriggerDaipan?.(isHeavy ? 'heavy' : 'light');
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

  private readonly handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private readonly handlePointerDown = (e: PointerEvent): void => {
    this.onUserInteract?.();
    if (this.inputBlocked) return;
    if (e.pointerType === 'mouse' && e.button === 2) {
      this.updateAimFromClientX(e.clientX);
      if (!this.isRightMouseCharging) {
        this.isRightMouseCharging = true;
        this.chargeElapsedSec = 0;
        this.onChargeProgress?.(0);
      }
      return;
    }
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.isPointerDown = true;
    this.updateAimFromClientX(e.clientX);
    const now = performance.now();
    if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
      this.fireNow(now, false);
    }
  };

  private readonly handlePointerMove = (e: PointerEvent): void => {
    if (this.inputBlocked) return;
    if (e.pointerType === 'mouse' || this.isPointerDown) {
      this.updateAimFromClientX(e.clientX);
    }
  };

  private readonly handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 2 || this.isRightMouseCharging) {
      this.releaseChargeIfActive();
    }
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
    } else if (e.code === 'KeyB' && !e.repeat) {
      this.onCycleBet?.();
    } else if (e.code === 'KeyT' && !e.repeat) {
      if (!this.isDaipanKeyDown) {
        this.isDaipanKeyDown = true;
        this.daipanChargeElapsedSec = 0;
        this.onDaipanChargeProgress?.(0);
      }
    } else if (e.code === 'KeyG' && !e.repeat) {
      this.onTriggerGuard?.();
    } else if (e.code === 'KeyC' && !e.repeat) {
      if (!this.isChargeKeyDown) {
        this.isChargeKeyDown = true;
        this.chargeElapsedSec = 0;
        this.onChargeProgress?.(0);
      }
    } else if (e.code === 'Space') {
      e.preventDefault();
      if (!this.isSpaceDown) {
        this.isSpaceDown = true;
        const now = performance.now();
        if (now - this.lastFireTimeMs >= CONFIG.CABINET.FIRE_COOLDOWN_MS * 0.6) {
          this.fireNow(now, false);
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
        e.key === '6' ||
        e.key === '7' ||
        e.key === '8' ||
        e.key === '9' ||
        e.key === '0')
    ) {
      this.onDebugKey?.(e.key);
    }
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      this.moveLeft = false;
    } else if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      this.moveRight = false;
    } else if (e.code === 'KeyC') {
      this.releaseChargeIfActive();
    } else if (e.code === 'KeyT') {
      this.releaseDaipanKeyIfActive();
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
    this.target.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }
}
