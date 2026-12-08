import * as THREE from 'three';
import type { DaipanPower } from '../core/Config.ts';

interface ParticleSlot {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  phase: number;
}

const CONFETTI_PALETTE = [
  new THREE.Color(0xffd166),
  new THREE.Color(0xff2a85),
  new THREE.Color(0x00e5ff),
  new THREE.Color(0x4ade80),
  new THREE.Color(0xfbbf24),
  new THREE.Color(0xa855f7),
];

const EXPLOSION_PALETTE = [
  new THREE.Color(0xff4500),
  new THREE.Color(0xf97316),
  new THREE.Color(0xfde047),
  new THREE.Color(0xef4444),
];

const DAIPAN_SPARK_PALETTE = [
  new THREE.Color(0x38bdf8),
  new THREE.Color(0xfb923c),
  new THREE.Color(0xfde047),
  new THREE.Color(0xffffff),
];

/**
 * 大当たり・JP・ボム爆発演出時に InstancedMesh（1ドローコール）でパーティクルを舞わせるクラス
 */
export class VictoryParticles {
  private readonly mesh: THREE.InstancedMesh;
  private readonly capacity = 120;
  private readonly slots: ParticleSlot[] = [];
  private enabled = true;

  private readonly tmpMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly scaleZero = new THREE.Vector3(0, 0, 0);
  private readonly scaleOne = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    const geo = new THREE.PlaneGeometry(0.11, 0.065);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.tmpMat.compose(this.tmpPos.set(0, -100, 0), this.tmpQuat.identity(), this.scaleZero);
    for (let i = 0; i < this.capacity; i++) {
      this.slots.push({
        active: false,
        life: 0,
        maxLife: 1,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        phase: 0,
      });
      this.mesh.setMatrixAt(i, this.tmpMat);
      this.mesh.setColorAt(i, CONFETTI_PALETTE[i % CONFETTI_PALETTE.length]);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
    scene.add(this.mesh);
  }

  /**
   * 品質設定に応じてパーティクル表示を有効／無効にする
   */
  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.mesh.visible = enabled;
  }

  /**
   * 上空から紙吹雪パーティクルを放出する
   */
  public burst(count = 75, isGrand = false): void {
    if (!this.enabled) return;
    let spawned = 0;
    for (let i = 0; i < this.capacity && spawned < count; i++) {
      const s = this.slots[i];
      if (s.active) continue;

      s.active = true;
      s.life = 0;
      s.maxLife = isGrand ? 3.2 + Math.random() * 1.4 : 2.2 + Math.random() * 1.0;
      s.x = (Math.random() - 0.5) * 3.4;
      s.y = 3.2 + Math.random() * 1.2;
      s.z = -1.1 + Math.random() * 1.6;
      s.vx = (Math.random() - 0.5) * 1.8;
      s.vy = isGrand ? 1.5 + Math.random() * 2.2 : 0.6 + Math.random() * 1.4;
      s.vz = (Math.random() - 0.3) * 1.5;
      s.rx = Math.random() * Math.PI * 2;
      s.ry = Math.random() * Math.PI * 2;
      s.rz = Math.random() * Math.PI * 2;
      s.vrx = (Math.random() - 0.5) * 10;
      s.vry = (Math.random() - 0.5) * 10;
      s.vrz = (Math.random() - 0.5) * 10;
      s.phase = Math.random() * Math.PI * 2;
      this.mesh.setColorAt(i, CONFETTI_PALETTE[i % CONFETTI_PALETTE.length]);
      spawned += 1;
    }
    if (spawned > 0 && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * ボムボール爆発時の爆炎スパークを放射状に放出する
   */
  public burstExplosion(originX: number, originY: number, originZ: number, count = 45): void {
    if (!this.enabled) return;
    let spawned = 0;
    for (let i = 0; i < this.capacity && spawned < count; i++) {
      const s = this.slots[i];
      if (s.active) continue;

      const angle = Math.random() * Math.PI * 2;
      const speed = 1.8 + Math.random() * 2.8;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.55 + Math.random() * 0.45;
      s.x = originX + (Math.random() - 0.5) * 0.3;
      s.y = originY + 0.15;
      s.z = originZ + (Math.random() - 0.5) * 0.3;
      s.vx = Math.cos(angle) * speed;
      s.vy = 1.8 + Math.random() * 2.5;
      s.vz = Math.sin(angle) * speed + 1.2;
      s.rx = Math.random() * Math.PI * 2;
      s.ry = Math.random() * Math.PI * 2;
      s.rz = Math.random() * Math.PI * 2;
      s.vrx = (Math.random() - 0.5) * 16;
      s.vry = (Math.random() - 0.5) * 16;
      s.vrz = (Math.random() - 0.5) * 16;
      s.phase = Math.random() * Math.PI * 2;
      this.mesh.setColorAt(i, EXPLOSION_PALETTE[i % EXPLOSION_PALETTE.length]);
      spawned += 1;
    }
    if (spawned > 0 && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * 台パンヒット時の衝撃火花スパークを放射状に放出する（既存 InstancedMesh を共有）
   */
  public burstDaipanSpark(
    originX: number,
    originY: number,
    originZ: number,
    power: DaipanPower
  ): void {
    if (!this.enabled) return;
    const count = power === 'heavy' ? 36 : 18;
    const speedBase = power === 'heavy' ? 2.6 : 1.7;
    let spawned = 0;
    for (let i = 0; i < this.capacity && spawned < count; i++) {
      const s = this.slots[i];
      if (s.active) continue;

      const angle = Math.random() * Math.PI * 2;
      const speed = speedBase + Math.random() * 2.2;
      s.active = true;
      s.life = 0;
      s.maxLife = 0.35 + Math.random() * 0.25;
      s.x = originX + (Math.random() - 0.5) * 0.24;
      s.y = originY;
      s.z = originZ + (Math.random() - 0.5) * 0.16;
      s.vx = Math.cos(angle) * speed;
      s.vy = 1.8 + Math.random() * 2.4;
      s.vz = Math.sin(angle) * speed * 0.85;
      s.rx = Math.random() * Math.PI * 2;
      s.ry = Math.random() * Math.PI * 2;
      s.rz = Math.random() * Math.PI * 2;
      s.vrx = (Math.random() - 0.5) * 18;
      s.vry = (Math.random() - 0.5) * 18;
      s.vrz = (Math.random() - 0.5) * 18;
      s.phase = Math.random() * Math.PI * 2;
      this.mesh.setColorAt(i, DAIPAN_SPARK_PALETTE[i % DAIPAN_SPARK_PALETTE.length]);
      spawned += 1;
    }
    if (spawned > 0 && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * 毎フレームの位置・回転・フェードを更新する
   */
  public update(dtSeconds: number): void {
    if (!this.enabled) return;
    let dirty = false;

    for (let i = 0; i < this.capacity; i++) {
      const s = this.slots[i];
      if (!s.active) continue;

      s.life += dtSeconds;
      if (s.life >= s.maxLife || s.y < -0.5) {
        s.active = false;
        this.tmpMat.compose(this.tmpPos.set(0, -100, 0), this.tmpQuat.identity(), this.scaleZero);
        this.mesh.setMatrixAt(i, this.tmpMat);
        dirty = true;
        continue;
      }

      s.vy -= 3.2 * dtSeconds;
      s.vy = Math.max(s.vy, -2.1);
      const flutter = Math.sin(s.life * 6.5 + s.phase) * 0.9;
      s.x += (s.vx + flutter) * dtSeconds;
      s.y += s.vy * dtSeconds;
      s.z += s.vz * dtSeconds;
      s.rx += s.vrx * dtSeconds;
      s.ry += s.vry * dtSeconds;
      s.rz += s.vrz * dtSeconds;

      this.tmpPos.set(s.x, s.y, s.z);
      this.tmpEuler.set(s.rx, s.ry, s.rz);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.scaleOne);
      this.mesh.setMatrixAt(i, this.tmpMat);
      dirty = true;
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
