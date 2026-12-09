import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, type BetMultiplier, type DaipanPower } from '../core/Config.ts';
import { clampRigidBodyVelocity, type PhysicsWorld } from './PhysicsWorld.ts';

export interface MedalMetadata {
  readonly betValue: BetMultiplier;
  readonly isHeavy: boolean;
}

interface MedalSlot {
  active: boolean;
  body: RAPIER.RigidBody | null;
  colliderHandle: number;
  forceSync: boolean;
  stuckSeconds: number;
  betValue: BetMultiplier;
  isHeavy: boolean;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

export interface SpawnTransform {
  x: number;
  y: number;
  z: number;
  rot?: { x: number; y: number; z: number; w: number };
  linvel?: { x: number; y: number; z: number };
  angvel?: { x: number; y: number; z: number };
  betValue?: BetMultiplier;
  isHeavy?: boolean;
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
  private readonly tmpScale = new THREE.Vector3(1, 1, 1);
  private readonly tmpColor = new THREE.Color(CONFIG.MEDAL.COLOR_X1);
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
        betValue: 1,
        isHeavy: false,
        scaleX: 1,
        scaleY: 1,
        scaleZ: 1,
      };
      this.mesh.setMatrixAt(i, this.tmpMatrix);
      this.mesh.setColorAt(i, this.tmpColor.setHex(CONFIG.MEDAL.COLOR_X1));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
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

    const isHeavy = Boolean(params.isHeavy);
    const betValue: BetMultiplier = params.betValue ?? 1;
    const radiusScale = isHeavy ? CONFIG.MEDAL.HEAVY_RADIUS_SCALE : 1;
    const thickScale = isHeavy ? CONFIG.MEDAL.HEAVY_THICKNESS_SCALE : 1;

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(params.x, params.y, params.z)
      .setCanSleep(true)
      .setLinearDamping(0.25)
      .setAngularDamping(0.45);

    if (isHeavy) {
      bodyDesc.setCcdEnabled(true);
    }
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
      (CONFIG.MEDAL.THICKNESS * thickScale) / 2,
      CONFIG.MEDAL.RADIUS * radiusScale
    )
      .setMass(CONFIG.MEDAL.MASS * (isHeavy ? CONFIG.MEDAL.HEAVY_MASS_SCALE : 1))
      .setFriction(isHeavy ? CONFIG.MEDAL.HEAVY_FRICTION : CONFIG.MEDAL.FRICTION)
      .setRestitution(isHeavy ? CONFIG.MEDAL.HEAVY_RESTITUTION : CONFIG.MEDAL.RESTITUTION)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = this.physics.world.createCollider(colliderDesc, body);
    const handle = collider.handle;

    const slot = this.slots[idx];
    slot.active = true;
    slot.body = body;
    slot.colliderHandle = handle;
    slot.forceSync = true;
    slot.stuckSeconds = 0;
    slot.betValue = betValue;
    slot.isHeavy = isHeavy;
    slot.scaleX = radiusScale;
    slot.scaleY = thickScale;
    slot.scaleZ = radiusScale;

    const colorHex = isHeavy
      ? CONFIG.MEDAL.COLOR_HEAVY
      : betValue === 5
        ? CONFIG.MEDAL.COLOR_X5
        : betValue === 3
          ? CONFIG.MEDAL.COLOR_X3
          : CONFIG.MEDAL.COLOR_X1;
    this.mesh.setColorAt(idx, this.tmpColor.setHex(colorHex));
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }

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
   * 指定コライダーハンドルのメダル刻印情報（BET倍率・ヘビー有無）を返す
   */
  public getMedalInfo(colliderHandle: number): MedalMetadata | null {
    const idx = this.colliderToSlot.get(colliderHandle);
    if (idx === undefined) return null;
    const slot = this.slots[idx];
    if (!slot.active) return null;
    return { betValue: slot.betValue, isHeavy: slot.isHeavy };
  }

  /**
   * コライダーハンドルを指定してメダルを回収し、刻印情報を返す（未存在時は null）
   */
  public despawnWithInfo(colliderHandle: number): MedalMetadata | null {
    const idx = this.colliderToSlot.get(colliderHandle);
    if (idx === undefined) {
      return null;
    }
    const slot = this.slots[idx];
    const info: MedalMetadata = { betValue: slot.betValue, isHeavy: slot.isHeavy };
    this.despawnSlot(idx);
    return info;
  }

  /**
   * コライダーハンドルを指定してメダルを回収（プール返却）する
   */
  public despawnByColliderHandle(colliderHandle: number): boolean {
    return this.despawnWithInfo(colliderHandle) !== null;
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
   * 台パン（チルト）スキル：下段メダルへ前方斜めインパルスと速度クランプを適用する
   */
  public applyTiltImpulse(power: DaipanPower = 'light'): number {
    const scale = power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_IMPULSE_SCALE : 1.0;
    const maxSpeed =
      power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_MAX_LINVEL : CONFIG.SKILLS.TILT_MAX_LINVEL;
    const maxUpVel =
      power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_MAX_UP_VEL : CONFIG.SKILLS.TILT_MAX_UP_VEL;

    let affected = 0;
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;
      const pos = slot.body.translation();
      if (pos.y >= 0.45) continue;

      const m = slot.body.mass();
      slot.body.wakeUp();
      slot.body.applyImpulse(
        {
          x: (Math.random() - 0.5) * 0.08 * m * scale,
          y: 0.14 * m * scale,
          z: 0.42 * m * scale,
        },
        true
      );
      clampRigidBodyVelocity(slot.body, {
        maxSpeed,
        maxUpVel,
      });
      slot.forceSync = true;
      affected += 1;
    }
    return affected;
  }

  /**
   * ボムボール爆発：周囲半径内の下段メダルへ前方バイアス付き爆発インパルスと厳格クランプを適用する
   */
  public applyBombExplosion(originX: number, originZ: number): number {
    let affected = 0;
    const radius = CONFIG.BALL.BOMB_RADIUS;
    const radiusSq = radius * radius;

    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;
      const pos = slot.body.translation();
      if (pos.y >= 0.65) continue;

      const dx = pos.x - originX;
      const dz = pos.z - originZ;
      const distSq = dx * dx + dz * dz;
      if (distSq > radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = Math.max(0.28, 1 - dist / radius);
      const dirX = dx * 0.45;
      const dirY = 0.25;
      const dirZ = Math.max(0.35, dz + 0.55);
      const len = Math.hypot(dirX, dirY, dirZ) || 1;

      const m = slot.body.mass();
      const power = 3.2 * falloff * m;
      slot.body.wakeUp();
      slot.body.applyImpulse(
        {
          x: (dirX / len) * power,
          y: (dirY / len) * power,
          z: (dirZ / len) * power,
        },
        true
      );
      clampRigidBodyVelocity(slot.body, {
        maxSpeed: CONFIG.BALL.BOMB_MAX_SPEED,
        maxUpVel: CONFIG.BALL.BOMB_MAX_UP_VEL,
        maxAbsX: CONFIG.BALL.BOMB_MAX_X_VEL,
        minZ: 0.3,
        maxZ: CONFIG.BALL.BOMB_MAX_Z_VEL,
      });
      slot.forceSync = true;
      affected += 1;
    }
    return affected;
  }

  /**
   * ガターシャッター展開中に境界上のメダルを内側へ穏やかに押し戻す
   */
  public nudgeMedalsInsideShutters(): void {
    const thresholdX = CONFIG.LOWER_TABLE.WIDTH / 2 - 0.14;
    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body) continue;
      const pos = slot.body.translation();
      if (Math.abs(pos.x) > thresholdX && pos.y < 0.42 && pos.z > -0.28 && pos.z < 1.10) {
        const inwardSign = pos.x > 0 ? -1 : 1;
        const m = slot.body.mass();
        slot.body.wakeUp();
        slot.body.applyImpulse({ x: inwardSign * 0.22 * m, y: 0.05 * m, z: 0.06 * m }, true);
        clampRigidBodyVelocity(slot.body, {
          maxSpeed: 3.5,
          maxUpVel: 1.2,
        });
        slot.forceSync = true;
      }
    }
  }

  /**
   * ガター未保護かつ左右寄りで動いているメダルへ自然な外側傾斜ドリフトを加える
   */
  public applyGutterEdgeDrift(
    fixedDt: number,
    guardActive: boolean,
    gutterExtendMeters: number
  ): void {
    if (guardActive) return;
    const minDriftZ = -0.15 + gutterExtendMeters * 0.65;
    const startX = CONFIG.LOWER_TABLE.GUTTER_DRIFT_START_X;
    const span = Math.max(0.1, CONFIG.LOWER_TABLE.WIDTH / 2 - startX);

    for (let i = 0; i < this.capacity; i++) {
      const slot = this.slots[i];
      if (!slot.active || !slot.body || slot.body.isSleeping()) continue;

      const pos = slot.body.translation();
      if (pos.y <= -0.05 || pos.y >= 0.30) continue;
      if (pos.z <= minDriftZ || pos.z >= 1.06) continue;

      const absX = Math.abs(pos.x);
      if (absX <= startX) continue;

      const vel = slot.body.linvel();
      if (vel.x * vel.x + vel.z * vel.z <= 0.0016) continue;

      const edgeFactor = Math.min(1, (absX - startX) / span);
      const accelX =
        CONFIG.LOWER_TABLE.GUTTER_DRIFT_BASE_ACCEL +
        CONFIG.LOWER_TABLE.GUTTER_DRIFT_EDGE_ACCEL * edgeFactor;
      slot.body.applyImpulse(
        { x: Math.sign(pos.x) * accelX * fixedDt * slot.body.mass(), y: 0, z: 0 },
        false
      );
    }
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
      this.tmpScale.set(slot.scaleX, slot.scaleY, slot.scaleZ);
      this.tmpMatrix.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.mesh.setMatrixAt(i, this.tmpMatrix);

      slot.forceSync = false;
      dirty = true;
    }

    if (dirty) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * 盤面上の全メダルを回収し、初期配置（120枚）へリセットする
   */
  public resetToInitialMedals(): void {
    for (let i = 0; i < this.capacity; i++) {
      if (this.slots[i].active) {
        this.despawnSlot(i);
      }
    }
    this.spawnInitialMedals();
    this.syncRender();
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
