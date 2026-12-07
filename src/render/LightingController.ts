import * as THREE from 'three';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type LightingPreset =
  | 'NORMAL'
  | 'REACH'
  | 'BLACKOUT'
  | 'FEVER'
  | 'JACKPOT'
  | 'ROULETTE';

export interface SceneLights {
  readonly scene: THREE.Scene;
  readonly hemi: THREE.HemisphereLight;
  readonly mainDir: THREE.DirectionalLight;
  readonly rimDir: THREE.DirectionalLight;
  readonly slotSpot: THREE.SpotLight;
  readonly ledMaterials: readonly THREE.MeshStandardMaterial[];
  readonly chuckerLed: THREE.MeshStandardMaterial;
  readonly rouletteLedRing: THREE.MeshStandardMaterial;
  readonly bloomPass: UnrealBloomPass;
}

/**
 * ゲーム状態に応じた照明・IBL・LED・ブルーム制御クラス（白飛び抑制チューニング済み）
 */
export class LightingController {
  private readonly lights: SceneLights;
  private preset: LightingPreset = 'NORMAL';
  private feverActive = false;
  private elapsedSec = 0;
  private jackpotTimerSec = 0;
  private chuckerFlashTimer = 0;

  private readonly tmpColor = new THREE.Color();

  constructor(lights: SceneLights) {
    this.lights = lights;
  }

  /**
   * 確変（FEVER）状態のベースフラグを更新する
   */
  public setFeverActive(active: boolean): void {
    this.feverActive = active;
    if (this.preset === 'NORMAL' || this.preset === 'FEVER') {
      this.preset = active ? 'FEVER' : 'NORMAL';
    }
  }

  /**
   * 演出プリセットを切り替える
   */
  public setPreset(next: LightingPreset, durationSec = 0): void {
    this.preset = next;
    if (next === 'JACKPOT') {
      this.jackpotTimerSec = durationSec > 0 ? durationSec : 2.8;
    }
  }

  /**
   * チャッカー通過時に専用LEDを一瞬フラッシュさせる
   */
  public flashChucker(): void {
    this.chuckerFlashTimer = 0.25;
  }

  /**
   * 現在の通常または確変ベース状態へ戻す
   */
  public restoreBasePreset(): void {
    this.preset = this.feverActive ? 'FEVER' : 'NORMAL';
  }

  /**
   * 毎フレームのライト・IBL・LED・ブルームアニメーションを更新する
   */
  public update(dtSeconds: number): void {
    this.elapsedSec += dtSeconds;

    if (this.preset === 'JACKPOT') {
      this.jackpotTimerSec -= dtSeconds;
      if (this.jackpotTimerSec <= 0) {
        this.restoreBasePreset();
      }
    }

    if (this.chuckerFlashTimer > 0) {
      this.chuckerFlashTimer = Math.max(0, this.chuckerFlashTimer - dtSeconds);
    }

    const t = this.elapsedSec;

    switch (this.preset) {
      case 'BLACKOUT': {
        this.lights.scene.environmentIntensity = 0.02;
        this.lights.hemi.intensity = 0;
        this.lights.mainDir.intensity = 0;
        this.lights.rimDir.intensity = 0;
        this.lights.slotSpot.intensity = 0;
        this.lights.bloomPass.strength = 0.15;
        for (const mat of this.lights.ledMaterials) {
          mat.emissiveIntensity = 0;
        }
        this.lights.rouletteLedRing.emissiveIntensity = 0;
        this.lights.chuckerLed.emissiveIntensity = 0;
        break;
      }

      case 'ROULETTE': {
        // JPルーレット注視時は盤面の文字・12ポケットの視認性を最優先保護
        this.lights.scene.environmentIntensity = 0.32;
        this.lights.hemi.intensity = 0.52;
        this.lights.mainDir.intensity = 0.72;
        this.lights.rimDir.intensity = 0.28;
        this.lights.slotSpot.intensity = 0;
        this.lights.bloomPass.strength = 0.22;

        this.lights.ledMaterials.forEach((mat) => {
          mat.emissive.setHex(0xf59e0b);
          mat.color.setHex(0xf59e0b);
          mat.emissiveIntensity = 1.15;
        });
        this.lights.rouletteLedRing.emissive.setHex(0xf59e0b);
        this.lights.rouletteLedRing.color.setHex(0xf59e0b);
        this.lights.rouletteLedRing.emissiveIntensity = 1.05;
        break;
      }

      case 'REACH': {
        this.lights.scene.environmentIntensity = 0.16;
        this.lights.hemi.intensity = 0.22;
        this.lights.mainDir.intensity = 0.50;
        this.lights.rimDir.intensity = 0.30;
        this.lights.slotSpot.intensity = 0.85;
        this.lights.rimDir.color.setHex(0x60a5fa);
        this.lights.bloomPass.strength = 0.38;

        const blink = 0.5 + 0.5 * Math.sin(t * 18.0);
        const intensity = 1.30 + blink * 0.55;
        this.lights.ledMaterials.forEach((mat, idx) => {
          mat.emissive.setHex(idx % 2 === 0 ? 0x38bdf8 : 0xe0f2fe);
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = intensity;
        });
        this.lights.rouletteLedRing.emissive.setHex(0x38bdf8);
        this.lights.rouletteLedRing.emissiveIntensity = 0.95;
        break;
      }

      case 'JACKPOT': {
        const flash = 0.5 + 0.5 * Math.sin(t * 20.0);
        this.lights.scene.environmentIntensity = 0.45;
        this.lights.hemi.intensity = 0.50;
        this.lights.mainDir.intensity = 1.35;
        this.lights.rimDir.intensity = 0.85;
        this.lights.slotSpot.intensity = 0.42;
        // 演出ピーク時でも bloom strength 最大 0.55 に抑制
        this.lights.bloomPass.strength = 0.48 + flash * 0.07;

        const baseHue = (t * 1.3) % 1.0;
        this.tmpColor.setHSL(baseHue, 1.0, 0.52);
        this.lights.rimDir.color.copy(this.tmpColor);

        this.lights.ledMaterials.forEach((mat, idx) => {
          const hue = (baseHue + idx * 0.14) % 1.0;
          mat.emissive.setHSL(hue, 1.0, 0.52);
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = 1.90 + flash * 0.55;
        });
        this.lights.rouletteLedRing.emissive.setHSL(baseHue, 1.0, 0.52);
        this.lights.rouletteLedRing.color.copy(this.lights.rouletteLedRing.emissive);
        this.lights.rouletteLedRing.emissiveIntensity = 1.35;
        break;
      }

      case 'FEVER': {
        const chase = 0.5 + 0.5 * Math.sin(t * 10.0);
        this.lights.scene.environmentIntensity = 0.40;
        this.lights.hemi.intensity = 0.42;
        this.lights.mainDir.intensity = 1.20;
        this.lights.rimDir.intensity = 0.70;
        this.lights.rimDir.color.setHex(0xff2a85);
        this.lights.slotSpot.intensity = 0.35;
        this.lights.bloomPass.strength = 0.44;

        this.lights.ledMaterials.forEach((mat, idx) => {
          const phase = 0.5 + 0.5 * Math.sin(t * 9.0 + idx * 1.1);
          mat.emissive.setHex(phase > 0.5 ? 0xff2a85 : 0xffb703);
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = 1.50 + chase * 0.60;
        });
        this.lights.rouletteLedRing.emissive.setHex(0xff2a85);
        this.lights.rouletteLedRing.color.setHex(0xff2a85);
        this.lights.rouletteLedRing.emissiveIntensity = 1.0;
        break;
      }

      case 'NORMAL':
      default: {
        const breath = 0.5 + 0.5 * Math.sin(t * 2.2);
        this.lights.scene.environmentIntensity = 0.42;
        this.lights.hemi.intensity = 0.45;
        this.lights.mainDir.intensity = 1.30;
        this.lights.rimDir.intensity = 0.45;
        this.lights.rimDir.color.setHex(0x4cc9f0);
        this.lights.slotSpot.intensity = 0.20;
        this.lights.bloomPass.strength = 0.32;

        this.lights.ledMaterials.forEach((mat) => {
          mat.emissive.setHex(0x00d9ff);
          mat.color.setHex(0x00d9ff);
          mat.emissiveIntensity = 1.25 + breath * 0.20;
        });
        this.lights.rouletteLedRing.emissive.setHex(0xf59e0b);
        this.lights.rouletteLedRing.color.setHex(0xf59e0b);
        this.lights.rouletteLedRing.emissiveIntensity = 0.85;
        break;
      }
    }

    // チャッカー通過フラッシュはブラックアウト以外で上乗せ表示
    if (this.preset !== 'BLACKOUT') {
      if (this.chuckerFlashTimer > 0) {
        const ratio = this.chuckerFlashTimer / 0.25;
        this.lights.chuckerLed.emissive.setHex(0xffea70);
        this.lights.chuckerLed.emissiveIntensity = 1.35 + ratio * 1.05;
      } else if (this.preset !== 'JACKPOT') {
        this.lights.chuckerLed.emissive.setHex(this.feverActive ? 0xff4d6d : 0x00f5d4);
        this.lights.chuckerLed.emissiveIntensity = 1.35;
      }
    }
  }
}
