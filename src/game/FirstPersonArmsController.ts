import * as THREE from 'three';
import { CONFIG, type BetMultiplier, type DaipanPower } from '../core/Config.ts';
import type { FpArmsRefs } from '../render/AssetRegistry.ts';
import type { CameraMode } from '../render/CameraDirector.ts';

/** 一人称アームのモーション状態 */
export type FpArmsMotionState =
  | 'HIDDEN'
  | 'RETRACTED'
  | 'IDLE'
  | 'DROP_NORMAL'
  | 'DROP_RAPID'
  | 'CHARGE_HOLD'
  | 'DROP_HEAVY'
  | 'DAIPAN_LIGHT'
  | 'DAIPAN_CHARGE'
  | 'DAIPAN_HEAVY'
  | 'TILT_RECOIL';

interface CachedBasePose {
  readonly pos: THREE.Vector3;
  readonly rot: THREE.Euler;
}

const NORMAL_DROP_SEC = 0.28;
const RAPID_DROP_SEC = 0.15;
const HEAVY_DROP_SEC = 0.28;
const RETRACT_OUT_SEC = 0.26;
const RETRACT_IN_SEC = 0.30;
const DAIPAN_LIGHT_WINDUP_SEC = 0.11;
const DAIPAN_LIGHT_STRIKE_SEC = 0.06;
const DAIPAN_LIGHT_HIT_SEC = DAIPAN_LIGHT_WINDUP_SEC + DAIPAN_LIGHT_STRIKE_SEC;
const DAIPAN_LIGHT_TOTAL_SEC = 0.41;
const DAIPAN_HEAVY_HIT_SEC = 0.06;
const DAIPAN_HEAVY_TOTAL_SEC = 0.38;

/**
 * 一人称アーム（右手メダル投入＋左手カップ）の待機呼吸・スイング追従・
 * 単発／連打／ヘビーチャージ投入・演出カメラ退避を制御するコントローラー
 */
export class FirstPersonArmsController {
  private readonly anchor: THREE.Group;
  private readonly refs: FpArmsRefs;

  private readonly baseRightWrist: CachedBasePose;
  private readonly baseRightThumb: CachedBasePose;
  private readonly baseRightIndex: CachedBasePose;
  private readonly baseRightOther: CachedBasePose;
  private readonly baseLeftWrist: CachedBasePose;
  private readonly baseLeftFingers: CachedBasePose;

  private readonly tmpBetColor = new THREE.Color(CONFIG.MEDAL.COLOR_X1);
  private readonly tmpHeavyColor = new THREE.Color(CONFIG.MEDAL.COLOR_HEAVY);
  private readonly tmpCoinColor = new THREE.Color(CONFIG.MEDAL.COLOR_X1);

  private enabled = true;
  private isPortrait = false;
  private state: FpArmsMotionState = 'RETRACTED';
  private motionTimer = 0;
  private clockSec = 0;
  private retractProgress = 1;

  private targetNormX = 0;
  private smoothedNormX = 0;
  private currentBet: BetMultiplier = 1;
  private canAffordNormal = true;
  private chargeRatio = 0;
  private daipanChargeRatio = 0;
  private daipanImpactFired = false;
  private tiltPenaltyActive = false;
  private lastDropTimeMs = -9999;
  private daipanImpactHandler?: (power: DaipanPower) => void;

  constructor(anchor: THREE.Group, refs: FpArmsRefs) {
    this.anchor = anchor;
    this.refs = refs;

    this.baseRightWrist = {
      pos: refs.rightWristPivot.position.clone(),
      rot: refs.rightWristPivot.rotation.clone(),
    };
    this.baseRightThumb = {
      pos: refs.rightThumbPivot.position.clone(),
      rot: refs.rightThumbPivot.rotation.clone(),
    };
    this.baseRightIndex = {
      pos: refs.rightIndexPivot.position.clone(),
      rot: refs.rightIndexPivot.rotation.clone(),
    };
    this.baseRightOther = {
      pos: refs.rightOtherFingersPivot.position.clone(),
      rot: refs.rightOtherFingersPivot.rotation.clone(),
    };
    this.baseLeftWrist = {
      pos: refs.leftWristPivot.position.clone(),
      rot: refs.leftWristPivot.rotation.clone(),
    };
    this.baseLeftFingers = {
      pos: refs.leftFingersPivot.position.clone(),
      rot: refs.leftFingersPivot.rotation.clone(),
    };

    // タイトル画面起動時の一瞬表示を防ぐため初期は完全退避状態にする
    this.anchor.visible = false;
    this.syncDatasetState();
  }

  /**
   * 設定 ON/OFF を反映する
   */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.flushPendingDaipanImpact();
      this.anchor.visible = false;
      this.setState('HIDDEN');
    } else if (this.state === 'HIDDEN') {
      this.setState(
        this.retractProgress >= 0.999 ? 'RETRACTED' : this.tiltPenaltyActive ? 'TILT_RECOIL' : 'IDLE'
      );
    }
  }

  /**
   * 台パンヒットフレーム到達時のインパクトコールバックを登録する
   */
  public setDaipanImpactHandler(handler: (power: DaipanPower) => void): void {
    this.daipanImpactHandler = handler;
  }

  /**
   * TILT ペナルティ状態の ON/OFF を同期する
   */
  public setTiltPenaltyActive(active: boolean): void {
    if (this.tiltPenaltyActive === active) return;
    this.tiltPenaltyActive = active;
    if (!this.enabled || this.retractProgress >= 0.999) return;
    if (active) {
      this.daipanChargeRatio = 0;
      this.chargeRatio = 0;
      this.setState('TILT_RECOIL');
      this.motionTimer = 0;
    } else if (this.state === 'TILT_RECOIL') {
      this.setState('IDLE');
      this.motionTimer = 0;
    }
  }

  /**
   * スマホ縦画面（右手のみ）と PC 横画面（両腕）を切り替える
   */
  public setPortrait(isPortrait: boolean): void {
    this.isPortrait = isPortrait;
  }

  /**
   * 現在のシューター照準 X 座標（-1.35..+1.35）を設定する
   */
  public setAimX(aimX: number): void {
    const maxAbs = Math.max(0.1, CONFIG.CABINET.SHOOTER_MAX_X);
    this.targetNormX = Math.max(-1, Math.min(1, aimX / maxAbs));
  }

  /**
   * BET 倍率と残高有無を同期する
   */
  public setBetAndCredits(bet: BetMultiplier, canAffordNormal: boolean): void {
    this.currentBet = bet;
    this.canAffordNormal = canAffordNormal;
  }

  /**
   * ヘビーメダルチャージ進行率（0..1）を設定する
   */
  public setChargeRatio(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    this.chargeRatio = clamped;
    if (!this.enabled || this.retractProgress > 0.4 || this.tiltPenaltyActive) return;
    if (
      this.state === 'DAIPAN_LIGHT' ||
      this.state === 'DAIPAN_CHARGE' ||
      this.state === 'DAIPAN_HEAVY' ||
      this.state === 'TILT_RECOIL'
    ) {
      return;
    }

    if (clamped > 0.02) {
      if (this.state !== 'DROP_HEAVY') {
        this.setState('CHARGE_HOLD');
      }
    } else if (this.state === 'CHARGE_HOLD') {
      this.setState('IDLE');
      this.motionTimer = 0;
    }
  }

  /**
   * 強台パン長押しチャージ進行率（0..1）を設定する
   */
  public setDaipanChargeRatio(ratio: number): void {
    const clamped = Math.max(0, Math.min(1, ratio));
    this.daipanChargeRatio = clamped;
    if (!this.enabled || this.retractProgress > 0.4 || this.tiltPenaltyActive) return;
    if (this.state === 'DAIPAN_LIGHT' || this.state === 'DAIPAN_HEAVY' || this.state === 'TILT_RECOIL') {
      return;
    }

    if (clamped > 0.02) {
      this.setState('DAIPAN_CHARGE');
    } else if (this.state === 'DAIPAN_CHARGE') {
      this.setState('IDLE');
      this.motionTimer = 0;
    }
  }

  /**
   * 台パン（軽・強）モーションを起動する（アーム OFF または退避中は即座にインパクト発火）
   */
  public triggerDaipan(power: DaipanPower): void {
    this.daipanChargeRatio = 0;
    if (!this.enabled || this.retractProgress > 0.45) {
      this.daipanImpactFired = true;
      this.daipanImpactHandler?.(power);
      return;
    }
    this.daipanImpactFired = false;
    this.motionTimer = 0;
    this.setState(power === 'heavy' ? 'DAIPAN_HEAVY' : 'DAIPAN_LIGHT');
  }

  /**
   * 通常投入／連打／自動投入の腕モーションを起動する
   */
  public triggerNormalDrop(isAuto: boolean): void {
    if (!this.enabled || this.tiltPenaltyActive) return;
    if (
      this.state === 'DAIPAN_LIGHT' ||
      this.state === 'DAIPAN_CHARGE' ||
      this.state === 'DAIPAN_HEAVY' ||
      this.state === 'TILT_RECOIL'
    ) {
      return;
    }
    const now = performance.now();
    const rapidInterval = now - this.lastDropTimeMs < 340;
    this.lastDropTimeMs = now;

    if (
      isAuto ||
      rapidInterval ||
      this.state === 'DROP_NORMAL' ||
      this.state === 'DROP_RAPID'
    ) {
      this.setState('DROP_RAPID');
      this.motionTimer = 0;
      return;
    }

    this.setState('DROP_NORMAL');
    this.motionTimer = 0;
  }

  /**
   * ヘビーメダル発射モーションを起動する
   */
  public triggerHeavyDrop(): void {
    if (!this.enabled || this.tiltPenaltyActive) return;
    if (
      this.state === 'DAIPAN_LIGHT' ||
      this.state === 'DAIPAN_CHARGE' ||
      this.state === 'DAIPAN_HEAVY' ||
      this.state === 'TILT_RECOIL'
    ) {
      return;
    }
    this.lastDropTimeMs = performance.now();
    this.chargeRatio = 0;
    this.setState('DROP_HEAVY');
    this.motionTimer = 0;
  }

  /**
   * 現在のモーション状態を返す
   */
  public getState(): FpArmsMotionState {
    return this.state;
  }

  /**
   * 毎フレームの退避補間・照準追従・モーション更新・保持コイン更新を行う
   */
  public update(dtSeconds: number, cameraMode: CameraMode): void {
    if (!this.enabled) {
      this.flushPendingDaipanImpact();
      this.anchor.visible = false;
      this.setState('HIDDEN');
      return;
    }

    this.clockSec += dtSeconds;
    const wantVisible = cameraMode === 'PLAY_DEFAULT';
    if (wantVisible) {
      this.retractProgress = Math.max(0, this.retractProgress - dtSeconds / RETRACT_IN_SEC);
    } else {
      this.retractProgress = Math.min(1, this.retractProgress + dtSeconds / RETRACT_OUT_SEC);
    }

    const p = this.retractProgress;
    const retractEased = p * p * (3 - 2 * p);
    this.anchor.position.set(0, -0.44 * retractEased, 0.08 * retractEased);
    this.anchor.rotation.set(-0.35 * retractEased, 0, 0);

    if (this.retractProgress >= 0.999) {
      this.flushPendingDaipanImpact();
      this.anchor.visible = false;
      this.setState('RETRACTED');
      return;
    }

    this.anchor.visible = true;
    if (this.state === 'RETRACTED' || this.state === 'HIDDEN') {
      this.setState(
        this.tiltPenaltyActive
          ? 'TILT_RECOIL'
          : this.daipanChargeRatio > 0.02
            ? 'DAIPAN_CHARGE'
            : this.chargeRatio > 0.02
              ? 'CHARGE_HOLD'
              : 'IDLE'
      );
      this.motionTimer = 0;
    }

    // 照準 X 追従（指数補間）
    const aimAlpha = 1 - Math.exp(-12 * dtSeconds);
    this.smoothedNormX += (this.targetNormX - this.smoothedNormX) * aimAlpha;

    // 呼吸揺れ
    const breathY = Math.sin(this.clockSec * 2.2) * 0.0055;
    const breathRoll = Math.cos(this.clockSec * 1.4) * 0.012;

    // モーションオフセット算出
    let rightArmDy = 0;
    let rightArmDz = 0;
    let rightArmRx = 0;
    let leftArmDy = 0;
    let leftArmDz = 0;
    let leftArmRx = 0;
    let wristDz = 0;
    let wristDy = 0;
    let wristRx = 0;
    const wristRy = -this.smoothedNormX * 0.08;
    let leftWristRx = 0;
    let leftWristDz = 0;
    let leftWristDy = 0;
    let leftOtherCurl = 0;
    let thumbOpen = 0;
    let indexOpen = 0;
    let thumbCurl = 0;
    let indexCurl = 0;
    let otherCurl = 0;
    let showCoin = this.canAffordNormal && !this.tiltPenaltyActive;
    let coinScale = 1.0;
    let coinEmissive = 0.0;
    let heavyBlend = 0.0;

    if (this.state === 'DROP_NORMAL') {
      this.motionTimer += dtSeconds;
      const t = this.motionTimer;
      if (t >= NORMAL_DROP_SEC) {
        this.setState('IDLE');
        this.motionTimer = 0;
      } else if (t < 0.08) {
        const k = t / 0.08;
        const easeOut = 1 - (1 - k) * (1 - k);
        wristDz = -0.085 * easeOut;
        wristRx = -0.34 * easeOut;
      } else if (t < 0.15) {
        const k = (t - 0.08) / 0.07;
        wristDz = -0.085 * (1 - 0.15 * k);
        wristRx = -0.34;
        const open = Math.sin(k * Math.PI * 0.85);
        thumbOpen = 0.34 * open;
        indexOpen = -0.34 * open;
        showCoin = false;
      } else {
        const k = (t - 0.15) / (NORMAL_DROP_SEC - 0.15);
        const back = 1 - k * k * (3 - 2 * k);
        wristDz = -0.072 * back;
        wristRx = -0.34 * back;
        thumbOpen = 0.15 * back;
        indexOpen = -0.15 * back;
        showCoin = k > 0.35 && this.canAffordNormal;
      }
    } else if (this.state === 'DROP_RAPID') {
      this.motionTimer += dtSeconds;
      if (this.motionTimer >= RAPID_DROP_SEC) {
        this.setState('IDLE');
        this.motionTimer = 0;
      } else {
        const pDrop = this.motionTimer / RAPID_DROP_SEC;
        const pulse = Math.sin(pDrop * Math.PI);
        wristDz = -0.048 * pulse;
        wristRx = -0.24 * pulse;
        thumbOpen = 0.20 * pulse;
        indexOpen = -0.20 * pulse;
        showCoin = pDrop > 0.55 ? this.canAffordNormal : false;
      }
    } else if (this.state === 'CHARGE_HOLD') {
      const r = this.chargeRatio;
      const shake = r > 0.25 ? Math.sin(this.clockSec * 48) * 0.0045 * r : 0;
      const shakeY = r > 0.25 ? Math.cos(this.clockSec * 53) * 0.0035 * r : 0;
      wristDz = 0.065 * r + shake;
      wristDy = 0.028 * r + shakeY;
      wristRx = 0.22 * r;
      otherCurl = -0.45 * r;
      thumbOpen = -0.06 * r;
      indexOpen = 0.06 * r;
      heavyBlend = r;
      coinScale = 1 + 0.38 * r;
      coinEmissive = 0.45 * r;
      showCoin = true;
    } else if (this.state === 'DROP_HEAVY') {
      this.motionTimer += dtSeconds;
      const t = this.motionTimer;
      if (t >= HEAVY_DROP_SEC) {
        this.setState(this.chargeRatio > 0.02 ? 'CHARGE_HOLD' : 'IDLE');
        this.motionTimer = 0;
      } else if (t < 0.07) {
        const k = t / 0.07;
        const thrust = k * k;
        wristDz = 0.055 * (1 - k) - 0.135 * thrust;
        wristDy = 0.022 * (1 - k) - 0.025 * thrust;
        wristRx = 0.18 * (1 - k) - 0.44 * thrust;
        thumbOpen = 0.40 * thrust;
        indexOpen = -0.40 * thrust;
        heavyBlend = 1;
        coinScale = 1.38;
        coinEmissive = 0.45;
        showCoin = k < 0.6;
      } else {
        const k = (t - 0.07) / (HEAVY_DROP_SEC - 0.07);
        const back = 1 - k * k * (3 - 2 * k);
        wristDz = -0.135 * back;
        wristDy = -0.025 * back;
        wristRx = -0.44 * back;
        thumbOpen = 0.40 * back;
        indexOpen = -0.40 * back;
        showCoin = k > 0.45 && this.canAffordNormal;
      }
    } else if (this.state === 'DAIPAN_LIGHT') {
      this.motionTimer += dtSeconds;
      const t = this.motionTimer;
      showCoin = false;
      thumbCurl = -0.48;
      indexCurl = -0.95;
      otherCurl = -1.05;
      if (t >= DAIPAN_LIGHT_TOTAL_SEC) {
        this.setState(this.tiltPenaltyActive ? 'TILT_RECOIL' : 'IDLE');
        this.motionTimer = 0;
        showCoin = this.canAffordNormal && !this.tiltPenaltyActive;
      } else if (t < DAIPAN_LIGHT_WINDUP_SEC) {
        const k = t / DAIPAN_LIGHT_WINDUP_SEC;
        const easeOut = 1 - (1 - k) * (1 - k);
        rightArmDy = 0.16 * easeOut;
        rightArmDz = 0.07 * easeOut;
        rightArmRx = 0.24 * easeOut;
        wristRx = 0.38 * easeOut;
      } else if (t < DAIPAN_LIGHT_HIT_SEC) {
        const k = (t - DAIPAN_LIGHT_WINDUP_SEC) / DAIPAN_LIGHT_STRIKE_SEC;
        const strike = k * k;
        rightArmDy = 0.16 - 0.30 * strike;
        rightArmDz = 0.07 - 0.20 * strike;
        rightArmRx = 0.24 - 0.56 * strike;
        wristRx = 0.38 - 0.78 * strike;
      } else {
        if (!this.daipanImpactFired) {
          this.daipanImpactFired = true;
          this.daipanImpactHandler?.('light');
        }
        const k = (t - DAIPAN_LIGHT_HIT_SEC) / (DAIPAN_LIGHT_TOTAL_SEC - DAIPAN_LIGHT_HIT_SEC);
        const back = 1 - k * k * (3 - 2 * k);
        rightArmDy = -0.14 * back;
        rightArmDz = -0.13 * back;
        rightArmRx = -0.32 * back;
        wristRx = -0.40 * back;
        thumbCurl *= back;
        indexCurl *= back;
        otherCurl *= back;
        showCoin = k > 0.6 && this.canAffordNormal && !this.tiltPenaltyActive;
      }
    } else if (this.state === 'DAIPAN_CHARGE') {
      const r = this.daipanChargeRatio;
      const vibX = r > 0.15 ? Math.sin(this.clockSec * 54) * 0.008 * r : 0;
      const vibY = r > 0.15 ? Math.cos(this.clockSec * 49) * 0.007 * r : 0;
      showCoin = false;
      thumbCurl = -0.52 * r;
      indexCurl = -0.98 * r;
      otherCurl = -1.08 * r;
      rightArmDy = (this.isPortrait ? 0.22 : 0.20) * r + vibY;
      rightArmDz = 0.09 * r + vibX;
      rightArmRx = 0.30 * r;
      wristRx = 0.42 * r;
      if (!this.isPortrait) {
        leftArmDy = 0.16 * r - vibY * 0.8;
        leftArmDz = 0.07 * r + vibX * 0.8;
        leftArmRx = 0.26 * r;
        leftWristRx = 0.34 * r;
        leftOtherCurl = -0.95 * r;
      }
    } else if (this.state === 'DAIPAN_HEAVY') {
      this.motionTimer += dtSeconds;
      const t = this.motionTimer;
      showCoin = false;
      thumbCurl = -0.55;
      indexCurl = -1.05;
      otherCurl = -1.12;
      if (!this.isPortrait) {
        leftOtherCurl = -1.0;
      }
      if (t >= DAIPAN_HEAVY_TOTAL_SEC) {
        this.setState(this.tiltPenaltyActive ? 'TILT_RECOIL' : 'IDLE');
        this.motionTimer = 0;
        showCoin = this.canAffordNormal && !this.tiltPenaltyActive;
      } else if (t < DAIPAN_HEAVY_HIT_SEC) {
        const k = t / DAIPAN_HEAVY_HIT_SEC;
        const strike = k * k;
        rightArmDy = 0.20 - 0.38 * strike;
        rightArmDz = 0.09 - 0.25 * strike;
        rightArmRx = 0.30 - 0.72 * strike;
        wristRx = 0.42 - 0.94 * strike;
        if (!this.isPortrait) {
          leftArmDy = 0.16 - 0.32 * strike;
          leftArmDz = 0.07 - 0.21 * strike;
          leftArmRx = 0.26 - 0.62 * strike;
          leftWristRx = 0.34 - 0.76 * strike;
        }
      } else {
        if (!this.daipanImpactFired) {
          this.daipanImpactFired = true;
          this.daipanImpactHandler?.('heavy');
        }
        const k = (t - DAIPAN_HEAVY_HIT_SEC) / (DAIPAN_HEAVY_TOTAL_SEC - DAIPAN_HEAVY_HIT_SEC);
        const bounce = k < 0.22 ? Math.sin((k / 0.22) * Math.PI) * 0.04 : 0;
        const back = 1 - k * k * (3 - 2 * k);
        rightArmDy = -0.18 * back + bounce;
        rightArmDz = -0.16 * back;
        rightArmRx = -0.42 * back;
        wristRx = -0.52 * back;
        if (!this.isPortrait) {
          leftArmDy = -0.16 * back + bounce * 0.8;
          leftArmDz = -0.14 * back;
          leftArmRx = -0.36 * back;
          leftWristRx = -0.42 * back;
          leftOtherCurl *= back;
        }
        thumbCurl *= back;
        indexCurl *= back;
        otherCurl *= back;
        showCoin = k > 0.62 && this.canAffordNormal && !this.tiltPenaltyActive;
      }
    } else if (this.state === 'TILT_RECOIL') {
      this.motionTimer += dtSeconds;
      showCoin = false;
      const jitter =
        this.motionTimer < 0.24
          ? Math.sin(this.motionTimer * 72) * 0.015 * (1 - this.motionTimer / 0.24)
          : 0;
      rightArmDy = -0.22 + jitter;
      rightArmDz = 0.14;
      rightArmRx = 0.25;
      wristDz = 0.04;
      if (!this.isPortrait) {
        leftArmDy = -0.16 - jitter * 0.7;
        leftArmDz = 0.10;
        leftArmRx = 0.18;
      }
    }

    // ベースレイアウト（PC横：両腕 / スマホ縦：右手のみ）＋台パン・退避オフセット適用
    if (this.isPortrait) {
      this.refs.leftArmPivot.visible = false;
      this.refs.rightArmPivot.position.set(
        0.145 + this.smoothedNormX * 0.08,
        -0.33 + breathY + rightArmDy,
        -0.76 + rightArmDz
      );
      this.refs.rightArmPivot.rotation.set(
        0.12 + rightArmRx,
        0.16 - this.smoothedNormX * 0.14,
        0.06 + breathRoll
      );
      this.refs.rightArmPivot.scale.setScalar(0.74);
    } else {
      this.refs.leftArmPivot.visible = true;
      this.refs.leftArmPivot.position.set(
        -0.44,
        -0.30 + Math.sin(this.clockSec * 2.2 + 0.9) * 0.0045 + leftArmDy,
        -0.62 + leftArmDz
      );
      this.refs.leftArmPivot.rotation.set(
        0.14 + leftArmRx,
        -0.26,
        -0.06 - Math.cos(this.clockSec * 1.4 + 0.7) * 0.01
      );
      this.refs.leftArmPivot.scale.setScalar(1.0);

      this.refs.rightArmPivot.position.set(
        0.34 + this.smoothedNormX * 0.14,
        -0.25 + breathY + rightArmDy,
        -0.58 + rightArmDz
      );
      this.refs.rightArmPivot.rotation.set(
        0.16 + rightArmRx,
        0.24 - this.smoothedNormX * 0.16,
        0.08 + breathRoll
      );
      this.refs.rightArmPivot.scale.setScalar(1.0);
    }

    // 基底姿勢 + オフセット適用（姿勢ドリフト防止）
    this.refs.rightWristPivot.position.set(
      this.baseRightWrist.pos.x,
      this.baseRightWrist.pos.y + wristDy,
      this.baseRightWrist.pos.z + wristDz
    );
    this.refs.rightWristPivot.rotation.set(
      this.baseRightWrist.rot.x + wristRx,
      this.baseRightWrist.rot.y + wristRy,
      this.baseRightWrist.rot.z
    );
    this.refs.rightThumbPivot.rotation.set(
      this.baseRightThumb.rot.x + thumbCurl,
      this.baseRightThumb.rot.y + thumbOpen,
      this.baseRightThumb.rot.z
    );
    this.refs.rightIndexPivot.rotation.set(
      this.baseRightIndex.rot.x + indexCurl,
      this.baseRightIndex.rot.y + indexOpen,
      this.baseRightIndex.rot.z
    );
    this.refs.rightOtherFingersPivot.rotation.set(
      this.baseRightOther.rot.x + otherCurl,
      this.baseRightOther.rot.y,
      this.baseRightOther.rot.z
    );
    this.refs.leftWristPivot.position.set(
      this.baseLeftWrist.pos.x,
      this.baseLeftWrist.pos.y + leftWristDy,
      this.baseLeftWrist.pos.z + leftWristDz
    );
    this.refs.leftWristPivot.rotation.set(
      this.baseLeftWrist.rot.x + leftWristRx,
      this.baseLeftWrist.rot.y,
      this.baseLeftWrist.rot.z
    );
    this.refs.leftFingersPivot.rotation.set(
      this.baseLeftFingers.rot.x + leftOtherCurl,
      this.baseLeftFingers.rot.y,
      this.baseLeftFingers.rot.z
    );

    // 保持コイン見た目同期
    const betHex =
      this.currentBet === 5
        ? CONFIG.MEDAL.COLOR_X5
        : this.currentBet === 3
          ? CONFIG.MEDAL.COLOR_X3
          : CONFIG.MEDAL.COLOR_X1;
    this.tmpBetColor.setHex(betHex);
    this.tmpCoinColor.copy(this.tmpBetColor).lerp(this.tmpHeavyColor, heavyBlend);
    this.refs.heldCoinMaterial.color.copy(this.tmpCoinColor);
    this.refs.heldCoinMaterial.emissiveIntensity = coinEmissive;
    this.refs.heldCoinMesh.scale.setScalar(coinScale);
    this.refs.heldCoinMesh.visible = showCoin;
  }

  private flushPendingDaipanImpact(): void {
    if (this.daipanImpactFired) return;
    if (this.state === 'DAIPAN_LIGHT') {
      this.daipanImpactFired = true;
      this.daipanImpactHandler?.('light');
    } else if (this.state === 'DAIPAN_HEAVY') {
      this.daipanImpactFired = true;
      this.daipanImpactHandler?.('heavy');
    }
  }

  private setState(next: FpArmsMotionState): void {
    if (this.state === next) return;
    this.state = next;
    this.syncDatasetState();
  }

  private syncDatasetState(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.fpArmsState = this.state;
    }
  }
}
