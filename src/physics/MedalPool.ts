import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG } from '../core/Config.ts';
import type { PhysicsWorld } from './PhysicsWorld.ts';

interface MedalSlot {
  active: boolean;
  body: RAPIER.RigidBody | null;
  colliderHandle: number;
  forceSync: boolean;
  stuckSeconds: number;
}

export interface SpawnTransform {
  x: number;
  y: number;
  z: number;
  rot?: { x: number; y: number; z: number; w: number };
  linvel?: { x: number; y: number; z: number };
  angvel?: { x: number; y: number; z: number };
}

/**
 * InstancedMesh と Rapier3D 剛体を連動させたメダルオブジェクトプール
 */
export class MedalPool {
  public readonly mesh: THREE.InstancedMesh;
  public readonly capacity: number;

  private readonly physics: PhysicsWorld;
  private readonly slots: MedalSlot[];
  private readonly freeIndices: number[] = [];
  private readonly colliderToSlot = new Map<number, number>();
  private activeCount = 0;
  private softLimit: number;

  // GC 抑制用の事前確保オブジェクト
  private readonly tmpMatrix = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly scaleOne = new THREE.Vector3(1, 1, 1);
  private readonly scaleZero = new THREE.Vector3(0, 0, 0);

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number = CONFIG.MEDAL.MAX_POOL_DESKTOP
  ) {
    this.physics = physics;
    this.capacity = capacity;
    this.softLimit = capacity;

    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.slots = new Array<MedalSlot>(capacity);
    this.tmpMatrix.compose(this.tmpPos.set(0, -100, 0), this.tmpQuat.identity(), this.scaleZero);

    // 逆順で push しておき、pop() 時にインデックス 0 から順に使われるようにする
    for (let i = capacity - 1; i >= 0; i--) {
      this.freeIndices.push(i);
    }
    for (let i = 0; i < capacity; i++) {
      this.slots[i] = {
        active: false,
        body: null,
        colliderHandle: -1,
        forceSync: false,
        stuckSeconds: 0,
      };
      this.mesh.setMatrixAt(i, this.tmpMatrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    scene.add(this.mesh);
  }

  /**
   * 現在盤面上に存在するアクティブなメダル枚数を返す
   */
  public getActiveCount(): number {
    return this.activeCount;
  }

  /**
   * 品質設定に応じた動的メダル上限を設定する
   */
  public setSoftLimit(limit: number): void {
    this.softLimit = Math.max(100, Math.min(this.capacity, limit));
  }

  /**
   * 現在の動的メダル上限を返す
   */
  public getSoftLimit(): number {
    return this.softLimit;
  }

  /**
   * 指定座標にメダルを1枚生成する（上限または空きがなければ false を返す）
   */
  public spawnMedal(params: SpawnTransform): boolean {
    if (this.activeCount >= this.softLimit) {
      return false;
    }
    const idx = this.freeIndices.pop();
    if (idx === undefined) {
      return false;
    }

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y, params.z)
      .setCanSleep(true)
      .setLinearDamping(0.25)
      .setAngularDamping(0.45);

    if (params.rot) {
      bodyDesc.setRotation(params.rot);
    }
    if (params.linvel) {
      bodyDesc.setLinvel(params.linvel.x, params.linvel.y, params.linvel.z);
    }
    if (params.angvel) {
      bodyDesc.setAngvel(params.angvel);
    }

    const body = this.physics.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cylinder(
      CONFIG.MEDAL.THICKNESS / 2,
      CONFIG.MEDAL.RADIUS
    )
      .setMass(CONFIG.MEDAL.MASS)
      .setFriction(CONFIG.MEDAL.FRICTION)
      .setRestitution(CONFIG.MEDAL.RESTITUTION)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = this.physics.world.createCollider(colliderDesc, body);
    const handle = collider.handle;

    const slot = this.slots[idx];
    slot.active = true;
    slot.body = body;
    slot.colliderHandle = handle;
    slot.forceSync = true;
    slot.stuckSeconds = 0;

    this.colliderToSlot.set(handle, idx);
    this.activeCount += 1;
    return true;
  }

  /**
   * 初期盤面のメダル群（上段約55枚＋下段約65枚＝計120枚）を配置する
   */
  public spawnInitialMedals(): void {
    const t = CONFIG.MEDAL.THICKNESS;

    // 1. 上段プッシャー上（55枚: 1層目 24枚 + 2層目 24枚 + 3層目 7枚）
    // プッシャー奥 Z ≈ -1.50 〜 前面 -0.275 に対して間隔 >= 0.35m で非干渉配置
    let upperPlaced = 0;
    const upperLayer1Y = CONFIG.PUSHER.TOP_Y + t * 0.5 + 0.004;
    const upperLayer2Y = CONFIG.PUSHER.TOP_Y + t * 1.5 + 0.012;
    const upperLayer3Y = CONFIG.PUSHER.TOP_Y + t * 2.5 + 0.020;

    for (let row = 0; row < 3 && upperPlaced < 24; row++) {
      const z = -1.30 + row * 0.36;
      for (let col = 0; col < 8 && upperPlaced < 24; col++) {
        const x = -1.28 + col * 0.365 + (row % 2 === 0 ? 0.01 : -0.01);
        if (this.spawnMedal({ x, y: upperLayer1Y, z })) {
          upperPlaced += 1;
        }
      }
    }

    for (let row = 0; row < 3 && upperPlaced < 48; row++) {
      const z = -1.24 + row * 0.36;
      for (let col = 0; col < 8 && upperPlaced < 48; col++) {
        const x = -1.22 + col * 0.36 + (row % 2 === 0 ? 0.03 : -0.03);
        if (this.spawnMedal({ x, y: upperLayer2Y, z })) {
          upperPlaced += 1;
        }
      }
    }

    for (let col = 0; col < 7 && upperPlaced < CONFIG.MEDAL.INITIAL_UPPER_COUNT; col++) {
      const x = -1.08 + col * 0.36;
      if (this.spawnMedal({ x, y: upperLayer3Y, z: -0.92 })) {
        upperPlaced += 1;
      }
    }

    // 2. 下段プレイフィールド上（65枚: 1層目 32枚 + 2層目 28枚 + 3層目 5枚）
    // プッシャー初期前面 Z = -0.275 に対して Z >= -0.10 から間隔 >= 0.345m で非干渉配置
    let lowerPlaced = 0;
    const lowerLayer1Y = CONFIG.LOWER_TABLE.TOP_Y + t * 0.5 + 0.004;
    const lowerLayer2Y = CONFIG.LOWER_TABLE.TOP_Y + t * 1.5 + 0.012;
    const lowerLayer3Y = CONFIG.LOWER_TABLE.TOP_Y + t * 2.5 + 0.020;

    for (let row = 0; row < 4 && lowerPlaced < 32; row++) {
      const z = -0.14 + row * 0.34;
      for (let col = 0; col < 8 && lowerPlaced < 32; col++) {
        const x = -1.28 + col * 0.365 + (row % 2 === 0 ? 0.02 : -0.02);
        if (this.spawnMedal({ x, y: lowerLayer1Y, z })) {
          lowerPlaced += 1;
        }
      }
    }

    for (let row = 0; row < 4 && lowerPlaced < 60; row++) {
      const z = -0.12 + row * 0.34;
      for (let col = 0; col < 7 && lowerPlaced < 60; col++) {
        const x = -1.14 + col * 0.38 + (row % 2 === 0 ? 0.03 : -0.03);
        if (this.spawnMedal({ x, y: lowerLayer2Y, z })) {
          lowerPlaced += 1;
        }
      }
    }

    for (let col = 0; col < 5 && lowerPlaced < CONFIG.MEDAL.INITIAL_LOWER_COUNT; col++) {
      const x = -0.76 + col * 0.38;
      if (this.spawnMedal({ x, y: lowerLayer3Y, z: 0.30 })) {
        lowerPlaced += 1;
      }
    }
  }

  /**
   * 指定コライダーハンドルに紐づくメダルが存在するか判定する
   */
  public hasCollider(colliderHandle: number): boolean {
    return this.colliderToSlot.has(colliderHandle);
  }

  /**
   * コライダーハンドルを指定してメダルを回収（プール返却）する
   */
  public despawnByColliderHandle(colliderHandle: number): boolean {
    const idx = this.colliderToSlot.get(colliderHandle);
    if (idx === undefined) {
      return false;
    }
    this.despawnSlot(idx);
    return true;
  }

  /**
   * 境界外へ抜けたメダルをフェイルセーフ回収する
   */
  public collectOutOfBounds(): number {
    let collected = 0;
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;
      const pos = slot.body.translation();
      if (
        pos.y < CONFIG.PHYSICS.FAILSAFE_MIN_Y ||
        Math.abs(pos.x) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_X ||
        Math.abs(pos.z) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_Z
      ) {
        this.despawnSlot(i);
        collected += 1;
      }
    }
    return collected;
  }

  /**
   * 上部ピンゾーン等で一定時間静止したメダルを検知し、ランダムインパルスで強制落下させる
   */
  public resolveUpperStuckMedals(dtSeconds: number): number {
    let unstuckCount = 0;
    const minY = CONFIG.PHYSICS.STUCK_UPPER_MIN_Y;
    const maxSpeedSq =
      CONFIG.PHYSICS.STUCK_SPEED_THRESHOLD * CONFIG.PHYSICS.STUCK_SPEED_THRESHOLD;

    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;

      const pos = slot.body.translation();
      if (pos.y <= minY) {
        slot.stuckSeconds = 0;
        continue;
      }

      const vel = slot.body.linvel();
      const speedSq = vel.x * vel.x + vel.y * vel.y + vel.z * vel.z;
      if (slot.body.isSleeping() || speedSq < maxSpeedSq) {
        slot.stuckSeconds += dtSeconds;
        if (slot.stuckSeconds >= CONFIG.PHYSICS.STUCK_TIMEOUT_SEC) {
          slot.body.wakeUp();
          const impulseX = (Math.random() - 0.5) * 0.45;
          slot.body.applyImpulse({ x: impulseX, y: -0.65, z: 0.25 }, true);
          slot.body.setAngvel(
            {
              x: (Math.random() - 0.5) * 4.0,
              y: (Math.random() - 0.5) * 4.0,
              z: (Math.random() - 0.5) * 5.0,
            },
            true
          );
          slot.stuckSeconds = 0;
          slot.forceSync = true;
          unstuckCount += 1;
        }
      } else {
        slot.stuckSeconds = 0;
      }
    }

    return unstuckCount;
  }

  /**
   * 物理剛体の現在姿勢を InstancedMesh へ同期する（スリープ剛体はスキップ）
   */
  public syncRender(): void {
    let dirty = false;

    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;

      if (!slot.forceSync && slot.body.isSleeping()) {
        continue;
      }

      const t = slot.body.translation();
      const r = slot.body.rotation();
      this.tmpPos.set(t.x, t.y, t.z);
      this.tmpQuat.set(r.x, r.y, r.z, r.w);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.scaleOne);
      this.mesh.setMatrixAt(i, this.tmpMatrix);

      slot.forceSync = false;
      dirty = true;
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * 指定インデックスのスロットを解放し非表示にする
   */
  private despawnSlot(idx: number): void {
    const slot = this.slots[idx];
    if (!slot.active) return;

    if (slot.body) {
      this.physics.world.removeRigidBody(slot.body);
    }
    this.colliderToSlot.delete(slot.colliderHandle);

    slot.active = false;
    slot.body = null;
    slot.colliderHandle = -1;
    slot.forceSync = false;
    slot.stuckSeconds = 0;

    this.tmpMatrix.compose(this.tmpPos.set(0, -100, 0), this.tmpQuat.identity(), this.scaleZero);
    this.mesh.setMatrixAt(idx, this.tmpMatrix);
    this.mesh.instanceMatrix.needsUpdate = true;

    this.freeIndices.push(idx);
    this.activeCount -= 1;
  }
}
