import * as THREE from 'three';
import { CONFIG } from '../core/Config.ts';

/** カメラ演出モード */
export type CameraMode =
  | 'TITLE_DEMO'
  | 'PLAY_DEFAULT'
  | 'SLOT_REACH_NORMAL'
  | 'SLOT_REACH_HIGH'
  | 'JP_AVALANCHE'
  | 'JP_COURSE_SELECT'
  | 'JP_ROULETTE'
  | 'BLACKOUT_ZOOM';

/** カメラ要求スロット識別子 */
export type CameraClaimSource = 'title' | 'blackout' | 'roulette' | 'avalanche' | 'slot';

/** シェイク再生オプション */
export interface ShakeOptions {
  readonly exponent?: number;
  readonly frequencyHz?: number;
}

interface ActiveShake {
  readonly intensity: number;
  readonly durationMs: number;
  elapsedMs: number;
  readonly exponent: number;
  readonly frequencyHz: number;
  readonly phaseX: number;
  readonly phaseY: number;
}

const CLAIM_PRIORITY_ORDER: readonly CameraClaimSource[] = [
  'title',
  'blackout',
  'roulette',
  'avalanche',
  'slot',
];

const MAX_ACTIVE_SHAKES = 6;

/**
 * 優先度ステートマシン方式のカメラワーク制御、レスポンシブ画角計算、
 * およびベース座標から独立した加算・時間減衰シェイクを司るクラス
 */
export class CameraDirector {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly claims: Partial<Record<CameraClaimSource, CameraMode>> = {};
  private blackoutAnchorMode: CameraMode = 'PLAY_DEFAULT';
  private effectCameraEnabled = true;
  private shakeEnabled = true;

  private aspect = 16 / 9;
  private titleElapsedSec = 0;
  private blackoutElapsedSec = 0;
  private fastReturnTimerSec = 0;

  private readonly playPos = new THREE.Vector3(0, 4.05, 5.45);
  private readonly playTarget = new THREE.Vector3(0, 1.15, -0.35);

  private readonly roulettePos = new THREE.Vector3(0, CONFIG.JP.ROULETTE_Y, 1.45);
  private readonly rouletteTarget = new THREE.Vector3(
    0,
    CONFIG.JP.ROULETTE_Y,
    CONFIG.JP.ROULETTE_Z
  );

  private readonly avalanchePos = new THREE.Vector3(0.65, 2.45, 4.15);
  private readonly avalancheTarget = new THREE.Vector3(0, 0.65, 0.15);

  private readonly currentPos = new THREE.Vector3(0, 4.05, 5.45);
  private readonly currentTarget = new THREE.Vector3(0, 1.15, -0.35);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private desiredFov = 45;

  // 加算シェイク状態と作業用ベクトル（GC ゼロ維持）
  private readonly activeShakes: ActiveShake[] = [];
  private rumbleIntensity = 0;
  private shakeClockSec = 0;

  private readonly worldUp = new THREE.Vector3(0, 1, 0);
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpCamUp = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();

  constructor(width: number, height: number) {
    this.aspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(45, this.aspect, 0.1, 60);
    this.updateViewport(width, height);
    this.currentPos.copy(this.playPos);
    this.currentTarget.copy(this.playTarget);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentTarget);
    this.syncDatasetMode();
  }

  /**
   * 演出ソースからのカメラ要求（クレーム）を登録する
   */
  public setClaim(source: CameraClaimSource, mode: CameraMode): void {
    const prevBlackout = this.claims.blackout;
    if (source === 'blackout' && mode === 'BLACKOUT_ZOOM') {
      if (!prevBlackout) {
        this.blackoutAnchorMode = this.resolveModeExcluding('blackout');
        this.blackoutElapsedSec = 0;
      }
    } else if (source === 'title' && mode === 'TITLE_DEMO' && !this.claims.title) {
      this.titleElapsedSec = 0;
    }

    this.claims[source] = mode;
    this.fastReturnTimerSec = 0;
    this.syncDatasetMode();
  }

  /**
   * 指定ソースのカメラ要求（クレーム）を解除し、下位モードまたは通常カメラへ復帰する
   */
  public clearClaim(source: CameraClaimSource, options?: { fastReturn?: boolean }): void {
    const hadClaim = source in this.claims;
    delete this.claims[source];
    if (source === 'blackout') {
      this.rumbleIntensity = 0;
    }
    if (hadClaim && options?.fastReturn) {
      this.fastReturnTimerSec = 0.55;
    }
    this.syncDatasetMode();
  }

  /**
   * 旧クレームを解除しつつ新クレームへ原子的に遷移する（1フレームのガタつき防止）
   */
  public transitionClaim(
    releaseSource: CameraClaimSource,
    nextSource: CameraClaimSource,
    nextMode: CameraMode
  ): void {
    this.setClaim(nextSource, nextMode);
    if (releaseSource !== nextSource) {
      this.clearClaim(releaseSource);
    }
  }

  /**
   * 現在の優先度解決済みカメラモードを返す
   */
  public getResolvedMode(): CameraMode {
    return this.resolveModeExcluding(null);
  }

  /**
   * 演出カメラ（オート／固定）設定の有効状態を返す
   */
  public isEffectCameraEnabled(): boolean {
    return this.effectCameraEnabled;
  }

  /**
   * 酔い対策・固定モード設定（effectCameraEnabled）を加味した実効カメラモードを返す
   */
  public getEffectiveMode(): CameraMode {
    const resolved = this.getResolvedMode();
    if (this.effectCameraEnabled) {
      return resolved;
    }
    if (resolved === 'TITLE_DEMO') {
      return resolved;
    }
    return 'PLAY_DEFAULT';
  }

  /**
   * カメラモード（true: オート演出ズーム / false: プレイ視点固定）を切り替える
   */
  public setEffectCameraEnabled(enabled: boolean): void {
    this.effectCameraEnabled = enabled;
    if (!enabled) {
      this.fastReturnTimerSec = 0.65;
    }
    this.syncDatasetMode();
  }

  /**
   * 画面シェイク設定の有効／無効を切り替える
   */
  public setShakeEnabled(enabled: boolean): void {
    this.shakeEnabled = enabled;
    if (!enabled) {
      this.clearAllShakes();
    }
  }

  /**
   * 減衰付きカメラシェイクを発動する（ベースカメラ座標へ独立加算）
   */
  public triggerCameraShake(
    intensity: number,
    durationMs: number,
    options?: ShakeOptions
  ): void {
    if (!this.shakeEnabled || intensity <= 0 || durationMs <= 0) return;

    if (this.activeShakes.length >= MAX_ACTIVE_SHAKES) {
      this.activeShakes.shift();
    }
    this.activeShakes.push({
      intensity,
      durationMs,
      elapsedMs: 0,
      exponent: options?.exponent ?? 2.0,
      frequencyHz: options?.frequencyHz ?? 38,
      phaseX: Math.random() * Math.PI * 2,
      phaseY: Math.random() * Math.PI * 2,
    });
  }

  /**
   * 互換用ラッパー（秒指定でシェイク発動）
   */
  public triggerShake(intensity = 0.08, durationSec = 0.35): void {
    this.triggerCameraShake(intensity, durationSec * 1000);
  }

  /**
   * 暗転後半の連続地鳴り振動強度を設定する（0 で即停止）
   */
  public setRumbleShake(intensity: number): void {
    if (!this.shakeEnabled) {
      this.rumbleIntensity = 0;
      return;
    }
    this.rumbleIntensity = Math.max(0, intensity);
  }

  /**
   * 再生中のすべてのシェイク・地鳴りを即座に停止する
   */
  public clearAllShakes(): void {
    this.activeShakes.length = 0;
    this.rumbleIntensity = 0;
  }

  /**
   * 画面リサイズ時にアスペクト比から適切なカメラ位置とFOVを算出する
   */
  public updateViewport(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;

    // 縦画面（スマホ等）でも筐体全幅（約4.75m）が左右に見切れず収まるように距離を算出
    if (this.aspect < 1.0) {
      const fovDeg = 54;
      const halfTan = Math.tan(THREE.MathUtils.degToRad(fovDeg / 2));
      const requiredWidth = 4.75;
      const dist = Math.min(11.8, Math.max(7.6, requiredWidth / (2 * this.aspect * halfTan)));
      const dir = new THREE.Vector3(0, 3.25, 5.2).normalize();
      this.playTarget.set(0, 1.2, -0.35);
      this.playPos.copy(this.playTarget).addScaledVector(dir, dist);
      this.desiredFov = fovDeg;
    } else {
      this.playTarget.set(0, 1.15, -0.35);
      this.playPos.set(0, 4.05, 5.45);
      this.desiredFov = 45;
    }

    const active = this.getEffectiveMode();
    if (active === 'PLAY_DEFAULT' || active === 'TITLE_DEMO') {
      this.camera.fov = this.desiredFov;
    }
    this.camera.updateProjectionMatrix();
  }

  /**
   * 毎フレームのステートマシン解決・スムーズ補間・独立加算シェイクを適用する
   */
  public update(dtSeconds: number): void {
    if (this.fastReturnTimerSec > 0) {
      this.fastReturnTimerSec = Math.max(0, this.fastReturnTimerSec - dtSeconds);
    }

    const mode = this.getEffectiveMode();
    let targetFov = this.desiredFov;
    let lerpSpeed = this.fastReturnTimerSec > 0 && mode === 'PLAY_DEFAULT' ? 6.8 : 5.0;

    if (mode === 'TITLE_DEMO') {
      if (this.effectCameraEnabled) {
        this.titleElapsedSec += dtSeconds;
        const swingX = Math.sin(this.titleElapsedSec * 0.36) * (this.aspect < 1.0 ? 0.75 : 1.35);
        const bobY = Math.sin(this.titleElapsedSec * 0.24) * 0.25;
        const zoomZ = Math.cos(this.titleElapsedSec * 0.36) * 0.4;
        this.desiredPos.set(
          this.playPos.x + swingX,
          this.playPos.y + 0.35 + bobY,
          this.playPos.z + 0.85 + zoomZ
        );
        this.desiredTarget.set(
          swingX * 0.22,
          this.playTarget.y + 0.3,
          this.playTarget.z - 0.55
        );
      } else {
        this.desiredPos.set(this.playPos.x, this.playPos.y + 0.35, this.playPos.z + 0.85);
        this.desiredTarget.set(this.playTarget.x, this.playTarget.y + 0.3, this.playTarget.z - 0.55);
      }
      lerpSpeed = 3.2;
    } else if (mode === 'BLACKOUT_ZOOM') {
      this.blackoutElapsedSec += dtSeconds;
      const progress = this.effectCameraEnabled
        ? Math.min(1, this.blackoutElapsedSec / CONFIG.GAME.BLACKOUT_DURATION_SEC)
        : 0;

      const anchor =
        !this.effectCameraEnabled &&
        (this.blackoutAnchorMode === 'SLOT_REACH_NORMAL' ||
          this.blackoutAnchorMode === 'SLOT_REACH_HIGH' ||
          this.blackoutAnchorMode === 'JP_AVALANCHE')
          ? 'PLAY_DEFAULT'
          : this.blackoutAnchorMode;

      const anchorParams = this.computePoseForMode(anchor, progress);
      targetFov = anchorParams.fov;
      if (anchor === 'JP_ROULETTE' || anchor === 'JP_COURSE_SELECT') {
        this.desiredPos.z -= progress * 0.35;
        targetFov -= progress * 4.0;
      } else if (anchor === 'SLOT_REACH_HIGH' || anchor === 'SLOT_REACH_NORMAL') {
        this.desiredPos.z -= progress * 0.28;
        targetFov -= progress * 3.0;
      } else {
        this.desiredPos.y -= progress * 0.25;
        this.desiredPos.z -= progress * 0.6;
        targetFov -= progress * 4.5;
      }
      lerpSpeed = 2.5;
    } else {
      const pose = this.computePoseForMode(mode, 0);
      targetFov = pose.fov;
      lerpSpeed =
        this.fastReturnTimerSec > 0 && mode === 'PLAY_DEFAULT'
          ? 6.8
          : pose.lerpSpeed;
    }

    const lerpAlpha = 1 - Math.exp(-lerpSpeed * dtSeconds);
    this.currentPos.lerp(this.desiredPos, lerpAlpha);
    this.currentTarget.lerp(this.desiredTarget, lerpAlpha);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, lerpAlpha);
      this.camera.updateProjectionMatrix();
    }

    // ベース座標をカメラへ反映し、独立加算レイヤーとしてシェイクを適用
    this.camera.position.copy(this.currentPos);
    this.tmpLookTarget.copy(this.currentTarget);

    if (this.shakeEnabled && (this.activeShakes.length > 0 || this.rumbleIntensity > 0)) {
      this.applyAdditiveShake(dtSeconds);
    } else if (this.activeShakes.length > 0) {
      this.activeShakes.length = 0;
    }

    this.camera.lookAt(this.tmpLookTarget);
  }

  private resolveModeExcluding(exclude: CameraClaimSource | null): CameraMode {
    for (const source of CLAIM_PRIORITY_ORDER) {
      if (source === exclude) continue;
      const mode = this.claims[source];
      if (mode) return mode;
    }
    return 'PLAY_DEFAULT';
  }

  private computePoseForMode(
    mode: CameraMode,
    _unusedProgress: number
  ): { fov: number; lerpSpeed: number } {
    if (mode === 'SLOT_REACH_NORMAL') {
      if (this.aspect < 1.0) {
        this.desiredPos.set(0, 3.65, 5.10);
        this.desiredTarget.set(0, 2.25, -0.95);
        return { fov: 50, lerpSpeed: 4.2 };
      }
      this.desiredPos.set(0, 3.65, 3.65);
      this.desiredTarget.set(0, 2.30, -0.95);
      return { fov: 42, lerpSpeed: 4.2 };
    }

    if (mode === 'SLOT_REACH_HIGH') {
      if (this.aspect < 1.0) {
        const fov = 46;
        const halfTan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const requiredSlotWidth = 2.55;
        const reqDist = requiredSlotWidth / (2 * this.aspect * halfTan);
        const z = Math.min(5.2, Math.max(3.4, -1.18 + reqDist));
        this.desiredPos.set(0, 3.45, z);
        this.desiredTarget.set(0, 2.88, -1.18);
        return { fov, lerpSpeed: 4.8 };
      }
      this.desiredPos.set(0, 3.38, 2.35);
      this.desiredTarget.set(0, 2.95, -1.18);
      return { fov: 38, lerpSpeed: 4.8 };
    }

    if (mode === 'JP_ROULETTE' || mode === 'JP_COURSE_SELECT') {
      this.desiredPos.copy(this.roulettePos);
      this.desiredTarget.copy(this.rouletteTarget);
      if (this.aspect < 1.0) {
        this.desiredPos.z = 2.65;
        return { fov: 54, lerpSpeed: 5.0 };
      }
      return { fov: 46, lerpSpeed: 5.0 };
    }

    if (mode === 'JP_AVALANCHE') {
      this.desiredPos.copy(this.avalanchePos);
      this.desiredTarget.copy(this.avalancheTarget);
      if (this.aspect < 1.0) {
        this.desiredPos.set(0.45, 3.05, 6.2);
      }
      return { fov: this.desiredFov, lerpSpeed: 5.0 };
    }

    // PLAY_DEFAULT
    this.desiredPos.copy(this.playPos);
    this.desiredTarget.copy(this.playTarget);
    return { fov: this.desiredFov, lerpSpeed: 5.0 };
  }

  private applyAdditiveShake(dtSeconds: number): void {
    const dtMs = dtSeconds * 1000;
    this.shakeClockSec += dtSeconds;

    let offRight = 0;
    let offUp = 0;
    let totalAmp = 0;

    for (let i = this.activeShakes.length - 1; i >= 0; i--) {
      const s = this.activeShakes[i];
      s.elapsedMs += dtMs;
      if (s.elapsedMs >= s.durationMs) {
        this.activeShakes.splice(i, 1);
        continue;
      }

      const progress = Math.min(1, Math.max(0, s.elapsedMs / s.durationMs));
      const envelope = Math.pow(1 - progress, s.exponent);
      const amp = s.intensity * envelope;
      totalAmp += amp;

      const tRad = this.shakeClockSec * s.frequencyHz * Math.PI * 2;
      const nx =
        Math.sin(tRad + s.phaseX) * 0.65 + Math.sin(tRad * 1.73 + s.phaseY) * 0.35;
      const ny =
        Math.cos(tRad * 1.19 + s.phaseY) * 0.65 + Math.sin(tRad * 2.11 + s.phaseX) * 0.35;
      offRight += nx * amp;
      offUp += ny * amp;
    }

    if (this.rumbleIntensity > 0) {
      totalAmp += this.rumbleIntensity;
      const rt = this.shakeClockSec * 44 * Math.PI * 2;
      offRight += (Math.sin(rt) * 0.6 + Math.sin(rt * 1.61) * 0.4) * this.rumbleIntensity;
      offUp += (Math.cos(rt * 1.31) * 0.6 + Math.sin(rt * 2.07) * 0.4) * this.rumbleIntensity;
    }

    const maxOffset = CONFIG.CAMERA.MAX_SHAKE_OFFSET;
    const mag = Math.hypot(offRight, offUp);
    if (mag > maxOffset && mag > 0.0001) {
      const scale = maxOffset / mag;
      offRight *= scale;
      offUp *= scale;
    } else if (totalAmp <= 0.00001) {
      return;
    }

    // 固定カメラ時は軽い画面シェイクのみ許容する
    const fixedScale = this.effectCameraEnabled ? 1.0 : 0.7;
    offRight *= fixedScale;
    offUp *= fixedScale;

    this.tmpForward.subVectors(this.currentTarget, this.currentPos).normalize();
    this.tmpRight.crossVectors(this.tmpForward, this.worldUp).normalize();
    this.tmpCamUp.crossVectors(this.tmpRight, this.tmpForward).normalize();

    this.camera.position
      .addScaledVector(this.tmpRight, offRight)
      .addScaledVector(this.tmpCamUp, offUp);
    this.tmpLookTarget
      .addScaledVector(this.tmpRight, offRight * 0.35)
      .addScaledVector(this.tmpCamUp, offUp * 0.35);
  }

  private syncDatasetMode(): void {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.cameraMode = this.getEffectiveMode();
      document.documentElement.dataset.cameraSetting = this.effectCameraEnabled ? 'auto' : 'fixed';
    }
  }
}
