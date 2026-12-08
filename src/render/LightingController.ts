import * as THREE from 'three';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { EnvEmissiveEntry } from './AssetRegistry.ts';

export type LightingPreset =
  | 'NORMAL'
  | 'REACH'
  | 'BLACKOUT'
  | 'FEVER'
  | 'JACKPOT'
  | 'ROULETTE'
  | 'TILT';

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
  readonly envEmissives?: readonly EnvEmissiveEntry[];
}

/**
 * ゲーム状態に応じた照明・IBL・LED・ブルーム制御クラス（白飛び抑制チューニング済み）
 */
export class LightingController {
  private readonly lights: SceneLights;
  private preset: LightingPreset = 'NORMAL';
  private reachTier: 'normal' | 'high' = 'normal';
  private feverActive = false;
  private elapsedSec = 0;
  private blackoutElapsedSec = 0;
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
   * リーチ演出の強弱（通常／強・確変）を設定する
   */
  public setReachTier(tier: 'normal' | 'high'): void {
    this.reachTier = tier;
  }

  /**
   * 演出プリセットを切り替える
   */
  public setPreset(next: LightingPreset, durationSec = 0): void {
    this.preset = next;
    if (next === 'BLACKOUT') {
      this.blackoutElapsedSec = 0;
    } else if (next === 'JACKPOT') {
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
        this.blackoutElapsedSec += dtSeconds;
        const bt = this.blackoutElapsedSec;

        // 0.0〜0.2s: 一気に全消灯 / 0.2〜2.5s: 極暗シルエット＆緊張パルス / 2.5〜3.2s: 解放直前の気配
        let envInt = 0.014;
        let rimInt = 0;
        let ledInt = 0;
        let ledHex = 0x38bdf8;
        let bloom = 0.14;
        let envEmissiveFactor = 0;

        if (bt < 0.22) {
          envInt = 0.008;
        } else if (bt < 2.5) {
          // 1.15s と 2.05s 付近で一瞬だけ微かなスパーク予兆
          const pulse1 = Math.exp(-Math.pow((bt - 1.15) / 0.075, 2));
          const pulse2 = Math.exp(-Math.pow((bt - 2.05) / 0.085, 2));
          const pulse = Math.max(pulse1 * 0.7, pulse2);
          envInt = 0.014 + pulse * 0.025;
          rimInt = pulse * 0.22;
          ledInt = pulse * 0.42;
          ledHex = pulse2 > pulse1 ? 0xfbbf24 : 0x38bdf8;
          bloom = 0.14 + pulse * 0.1;
          envEmissiveFactor = pulse * 0.08;
        } else {
          const rise = Math.min(1, (bt - 2.5) / 0.7);
          const eased = rise * rise;
          envInt = 0.014 + eased * 0.07;
          rimInt = eased * 0.42;
          ledInt = eased * 0.85;
          ledHex = 0xfef08a;
          bloom = 0.16 + eased * 0.2;
          envEmissiveFactor = eased * 0.28;
        }

        this.lights.scene.environmentIntensity = envInt;
        this.lights.hemi.intensity = bt > 2.5 ? (bt - 2.5) * 0.12 : 0;
        this.lights.mainDir.intensity = 0;
        this.lights.rimDir.color.setHex(ledHex);
        this.lights.rimDir.intensity = rimInt;
        this.lights.slotSpot.intensity = 0;
        this.lights.bloomPass.strength = bloom;
        for (const mat of this.lights.ledMaterials) {
          mat.emissive.setHex(ledHex);
          mat.color.setHex(ledHex);
          mat.emissiveIntensity = ledInt;
        }
        this.lights.rouletteLedRing.emissive.setHex(ledHex);
        this.lights.rouletteLedRing.emissiveIntensity = ledInt * 0.65;
        this.lights.chuckerLed.emissiveIntensity = ledInt * 0.5;
        this.applyEnvEmissiveScale(envEmissiveFactor);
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
        this.applyEnvEmissiveScale(0.7);
        break;
      }

      case 'REACH': {
        const isHigh = this.reachTier === 'high';
        this.lights.scene.environmentIntensity = isHigh ? 0.11 : 0.20;
        this.lights.hemi.intensity = isHigh ? 0.14 : 0.26;
        this.lights.mainDir.intensity = isHigh ? 0.32 : 0.58;
        this.lights.rimDir.intensity = isHigh ? 0.42 : 0.30;
        this.lights.slotSpot.intensity = isHigh ? 1.38 : 0.85;
        this.lights.rimDir.color.setHex(
          isHigh && this.feverActive ? 0xff4d94 : 0x60a5fa
        );
        this.lights.bloomPass.strength = isHigh ? 0.44 : 0.36;

        const blinkSpeed = isHigh ? 24.0 : 16.0;
        const blink = 0.5 + 0.5 * Math.sin(t * blinkSpeed);
        const intensity = isHigh ? 1.45 + blink * 0.70 : 1.30 + blink * 0.50;
        const evenHex = isHigh && this.feverActive ? 0xff2a85 : 0x38bdf8;
        const oddHex = isHigh && this.feverActive ? 0xfde047 : 0xe0f2fe;
        this.lights.ledMaterials.forEach((mat, idx) => {
          mat.emissive.setHex(idx % 2 === 0 ? evenHex : oddHex);
          mat.color.copy(mat.emissive);
          mat.emissiveIntensity = intensity;
        });
        this.lights.rouletteLedRing.emissive.setHex(evenHex);
        this.lights.rouletteLedRing.emissiveIntensity = isHigh ? 0.75 : 0.95;
        this.applyEnvEmissiveScale(isHigh ? 0.24 : 0.55);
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
        this.applyEnvEmissiveScale(0.95 + flash * 0.15);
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
        this.applyEnvEmissiveScale(1.0);
        break;
      }

      case 'TILT': {
        const strobe = Math.sin(t * 24.0) > 0 ? 1.0 : 0.25;
        this.lights.scene.environmentIntensity = 0.14;
        this.lights.hemi.intensity = 0.18;
        this.lights.mainDir.intensity = 0.35;
        this.lights.rimDir.intensity = 0.75 * strobe;
        this.lights.rimDir.color.setHex(0xef4444);
        this.lights.slotSpot.intensity = 0.1;
        this.lights.bloomPass.strength = 0.48 * strobe;

        this.lights.ledMaterials.forEach((mat) => {
          mat.emissive.setHex(0xef4444);
          mat.color.setHex(0xef4444);
          mat.emissiveIntensity = 1.95 * strobe;
        });
        this.lights.rouletteLedRing.emissive.setHex(0xef4444);
        this.lights.rouletteLedRing.emissiveIntensity = 1.4 * strobe;
        this.applyEnvEmissiveScale(0.35 * strobe);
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
        this.applyEnvEmissiveScale(1.0);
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

  private applyEnvEmissiveScale(factor: number): void {
    const entries = this.lights.envEmissives;
    if (!entries) return;
    for (const entry of entries) {
      entry.material.emissiveIntensity = entry.baseIntensity * factor;
    }
  }
}
