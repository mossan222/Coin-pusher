import * as THREE from 'three';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

export type LightingPreset = 'NORMAL' | 'REACH' | 'BLACKOUT' | 'FEVER' | 'JACKPOT';

export interface SceneLights {
  readonly hemi: THREE.HemisphereLight;
  readonly mainDir: THREE.DirectionalLight;
  readonly rimDir: THREE.DirectionalLight;
  readonly slotSpot: THREE.SpotLight;
  readonly ledMaterials: readonly THREE.MeshStandardMaterial[];
  readonly chuckerLed: THREE.MeshStandardMaterial;
  readonly bloomPass: UnrealBloomPass;
}

/**
 * ゲーム状態（通常・リーチ減光・ブラックアウト・確変・レインボー大当たり）に応じた照明＆LED制御クラス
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
   * 毎フレームのライト・LED・ブルームアニメーションを更新する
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
        this.lights.hemi.intensity = 0;
        this.lights.mainDir.intensity = 0;
        this.lights.rimDir.intensity = 0;
        this.lights.slotSpot.intensity = 0;
        this.lights.bloomPass.strength = 0.2;
        for (const mat of this.lights.ledMaterials) {
          mat.emissiveIntensity = 0;
        }
        this.lights.chuckerLed.emissiveIntensity = 0;
        break;
      }

      case 'REACH': {
        this.lights.hemi.intensity = 0.38;
        this.lights.mainDir.intensity = 0.65;
        this.lights.rimDir.intensity = 0.45;
        this.lights.slotSpot.intensity = 3.2;
        this.lights.rimDir.color.setHex(0x60a5fa);
        this.lights.bloomPass.strength = 0.72;

        const blink = 0.5 + 0.5 * Math.sin(t * 18.0);
        const intensity = 0.95 + blink * 1.1;
        this.lights.ledMaterials.forEach((mat, idx) => {
          if (idx % 2 === 0) {
            mat.emissive.setHex(0x38bdf8);
          } else {
            mat.emissive.setHex(0xe0f2fe);
          }
          mat.emissiveIntensity = intensity;
        });
        break;
      }

      case 'JACKPOT': {
        const flash = 0.5 + 0.5 * Math.sin(t * 24.0);
        this.lights.hemi.intensity = 1.35 + flash * 0.45;
        this.lights.mainDir.intensity = 2.4 + flash * 0.6;
        this.lights.rimDir.intensity = 2.2;
        this.lights.slotSpot.intensity = 2.5;
        this.lights.bloomPass.strength = 0.95 + flash * 0.25;

        const baseHue = (t * 1.4) % 1.0;
        this.tmpColor.setHSL(baseHue, 1.0, 0.55);
        this.lights.rimDir.color.copy(this.tmpColor);

        this.lights.ledMaterials.forEach((mat, idx) => {
          const hue = (baseHue + idx * 0.14) % 1.0;
          mat.emissive.setHSL(hue, 1.0, 0.55);
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = 1.9 + flash * 1.0;
        });
        break;
      }

      case 'FEVER': {
        const chase = 0.5 + 0.5 * Math.sin(t * 10.0);
        this.lights.hemi.intensity = 1.18;
        this.lights.mainDir.intensity = 2.15;
        this.lights.rimDir.intensity = 1.65;
        this.lights.rimDir.color.setHex(0xff2a85);
        this.lights.slotSpot.intensity = 1.4;
        this.lights.bloomPass.strength = 0.78;

        this.lights.ledMaterials.forEach((mat, idx) => {
          const phase = 0.5 + 0.5 * Math.sin(t * 9.0 + idx * 1.1);
          if (phase > 0.5) {
            mat.emissive.setHex(0xff2a85);
          } else {
            mat.emissive.setHex(0xffb703);
          }
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = 1.35 + chase * 0.75;
        });
        break;
      }

      case 'NORMAL':
      default: {
        const breath = 0.5 + 0.5 * Math.sin(t * 2.2);
        this.lights.hemi.intensity = 1.25;
        this.lights.mainDir.intensity = 2.3;
        this.lights.rimDir.intensity = 1.0;
        this.lights.rimDir.color.setHex(0x4cc9f0);
        this.lights.slotSpot.intensity = 0.4;
        this.lights.bloomPass.strength = 0.52;

        this.lights.ledMaterials.forEach((mat) => {
          mat.emissive.setHex(0x00d9ff);
          mat.color.setHex(0x00d9ff);
          mat.emissiveIntensity = 1.12 + breath * 0.25;
        });
        break;
      }
    }

    // チャッカー通過フラッシュはブラックアウト以外で上乗せ表示
    if (this.preset !== 'BLACKOUT') {
      if (this.chuckerFlashTimer > 0) {
        const ratio = this.chuckerFlashTimer / 0.25;
        this.lights.chuckerLed.emissive.setHex(0xffea70);
        this.lights.chuckerLed.emissiveIntensity = 1.4 + ratio * 2.2;
      } else if (this.preset !== 'JACKPOT') {
        this.lights.chuckerLed.emissive.setHex(this.feverActive ? 0xff4d6d : 0x00f5d4);
        this.lights.chuckerLed.emissiveIntensity = 1.45;
      }
    }
  }
}
