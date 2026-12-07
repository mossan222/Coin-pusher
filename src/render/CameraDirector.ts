import * as THREE from 'three';
import { CONFIG } from '../core/Config.ts';

export type CameraMode = 'TITLE' | 'PLAY' | 'BLACKOUT' | 'ROULETTE' | 'AVALANCHE';

/**
 * レスポンシブ画角計算、演出カメラワーク（タイトルデモ・ブラックアウト溜め・ルーレット・雪崩）、
 * 画面シェイクを司るクラス
 */
export class CameraDirector {
  public readonly camera: THREE.PerspectiveCamera;

  private mode: CameraMode = 'PLAY';
  private blackoutBaseMode: 'PLAY' | 'ROULETTE' = 'PLAY';
  private aspect = 16 / 9;
  private titleElapsedSec = 0;
  private blackoutElapsedSec = 0;

  private readonly playPos = new THREE.Vector3(0, 4.15, 5.45);
  private readonly playTarget = new THREE.Vector3(0, 1.15, -0.35);

  private readonly roulettePos = new THREE.Vector3(0, CONFIG.JP.ROULETTE_Y, 1.45);
  private readonly rouletteTarget = new THREE.Vector3(
    0,
    CONFIG.JP.ROULETTE_Y,
    CONFIG.JP.ROULETTE_Z
  );

  private readonly avalanchePos = new THREE.Vector3(0.65, 2.45, 4.15);
  private readonly avalancheTarget = new THREE.Vector3(0, 0.65, 0.15);

  private readonly currentPos = new THREE.Vector3(0, 4.15, 5.45);
  private readonly currentTarget = new THREE.Vector3(0, 1.15, -0.35);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredTarget = new THREE.Vector3();
  private desiredFov = 45;

  private shakeTimer = 0;
  private shakeIntensity = 0;

  constructor(width: number, height: number) {
    this.aspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(45, this.aspect, 0.1, 60);
    this.updateViewport(width, height);
    this.currentPos.copy(this.playPos);
    this.currentTarget.copy(this.playTarget);
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentTarget);
  }

  /**
   * カメラ演出モードを切り替える
   */
  public setMode(nextMode: CameraMode): void {
    if (nextMode === 'BLACKOUT') {
      this.blackoutBaseMode = this.mode === 'ROULETTE' ? 'ROULETTE' : 'PLAY';
      this.blackoutElapsedSec = 0;
    } else if (nextMode === 'TITLE') {
      this.titleElapsedSec = 0;
    }
    this.mode = nextMode;
  }

  /**
   * 画面シェイクを発動する
   */
  public triggerShake(intensity = 0.08, durationSec = 0.35): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, durationSec);
  }

  /**
   * 画面リサイズ時にアスペクト比から適切なカメラ位置とFOVを算出する
   */
  public updateViewport(width: number, height: number): void {
    this.aspect = width / Math.max(1, height);
    this.camera.aspect = this.aspect;

    // 縦画面（スマホ等）でも筐体全幅（約4.7m）が左右に見切れず収まるように距離を算出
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

    if (this.mode === 'PLAY' || this.mode === 'TITLE') {
      this.camera.fov = this.desiredFov;
    }
    this.camera.updateProjectionMatrix();
  }

  /**
   * 毎フレームのスムーズ補間とシェイクを適用する
   */
  public update(dtSeconds: number): void {
    let targetFov = this.desiredFov;
    let lerpSpeed = 5.0;

    if (this.mode === 'TITLE') {
      // タイトル待機中: 周囲のゲーセン空間・他筐体・看板も見渡せる緩やかなデモオービット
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
      lerpSpeed = 3.2;
    } else if (this.mode === 'BLACKOUT') {
      // ブラックアウト暗転中: 3.2秒かけてじわじわズームインし期待感を高める
      this.blackoutElapsedSec += dtSeconds;
      const progress = Math.min(1, this.blackoutElapsedSec / CONFIG.GAME.BLACKOUT_DURATION_SEC);

      if (this.blackoutBaseMode === 'ROULETTE') {
        this.desiredPos.copy(this.roulettePos);
        this.desiredTarget.copy(this.rouletteTarget);
        this.desiredPos.z = (this.aspect < 1.0 ? 2.65 : this.roulettePos.z) - progress * 0.35;
        targetFov = (this.aspect < 1.0 ? 54 : 46) - progress * 4.0;
      } else {
        this.desiredPos.copy(this.playPos);
        this.desiredTarget.copy(this.playTarget);
        this.desiredPos.y -= progress * 0.25;
        this.desiredPos.z -= progress * 0.6;
        targetFov = this.desiredFov - progress * 4.5;
      }
      lerpSpeed = 2.5;
    } else if (this.mode === 'ROULETTE') {
      this.desiredPos.copy(this.roulettePos);
      this.desiredTarget.copy(this.rouletteTarget);
      if (this.aspect < 1.0) {
        this.desiredPos.z = 2.65;
        targetFov = 54;
      } else {
        targetFov = 46;
      }
    } else if (this.mode === 'AVALANCHE') {
      this.desiredPos.copy(this.avalanchePos);
      this.desiredTarget.copy(this.avalancheTarget);
      if (this.aspect < 1.0) {
        this.desiredPos.set(0.45, 3.05, 6.2);
      }
    } else {
      this.desiredPos.copy(this.playPos);
      this.desiredTarget.copy(this.playTarget);
    }

    const lerpAlpha = 1 - Math.exp(-lerpSpeed * dtSeconds);
    this.currentPos.lerp(this.desiredPos, lerpAlpha);
    this.currentTarget.lerp(this.desiredTarget, lerpAlpha);

    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, lerpAlpha);
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPos);
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dtSeconds);
      const decay = this.shakeTimer / 0.35;
      const amp = this.shakeIntensity * Math.min(1, decay);
      this.camera.position.x += (Math.random() - 0.5) * amp;
      this.camera.position.y += (Math.random() - 0.5) * amp;
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentTarget);
  }
}
