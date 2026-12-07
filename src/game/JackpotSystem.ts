import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { CONFIG, JP_POCKETS, type JpPocketDef } from '../core/Config.ts';
import type { EventBus } from '../core/EventBus.ts';
import type { GameState } from '../core/GameState.ts';
import type { PhysicsWorld, ZoneType } from '../physics/PhysicsWorld.ts';
import type { AssetRegistry, RouletteRefs } from '../render/AssetRegistry.ts';

interface FieldBallSlot {
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  readonly mesh: THREE.Group;
}

type RoulettePhase = 'IDLE' | 'SPINNING' | 'STOP_HOLD' | 'JP_BLACKOUT';

/**
 * 特殊ボール管理、JPステップ、12ポケット物理風減速ルーレット、雪崩トリガーを担うクラス
 */
export class JackpotSystem {
  private readonly physics: PhysicsWorld;
  private readonly scene: THREE.Scene;
  private readonly assets: AssetRegistry;
  private readonly eventBus: EventBus;
  private readonly gameState: GameState;
  private readonly rouletteRefs: RouletteRefs;

  private readonly balls = new Map<number, FieldBallSlot>();
  private lastInsertSpawnThreshold = 0;

  private roulettePhase: RoulettePhase = 'IDLE';
  private phaseTimer = 0;
  private startAngle = 0;
  private endAngle = 0;
  private lastPinBucket = 0;
  private pinKickAngle = 0;
  private selectedPocket: JpPocketDef | null = null;
  private onTickHandler: (() => void) | null = null;
  private onBlackoutTrigger: (() => void) | null = null;
  private onPayoutRequest: ((amount: number, isAvalanche: boolean) => void) | null = null;

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Scene,
    assets: AssetRegistry,
    eventBus: EventBus,
    gameState: GameState,
    rouletteRefs: RouletteRefs
  ) {
    this.physics = physics;
    this.scene = scene;
    this.assets = assets;
    this.eventBus = eventBus;
    this.gameState = gameState;
    this.rouletteRefs = rouletteRefs;
  }

  /**
   * 各種演出コールバックを登録する
   */
  public setHandlers(handlers: {
    onRouletteTick: () => void;
    onBlackout: () => void;
    onPayout: (amount: number, isAvalanche: boolean) => void;
  }): void {
    this.onTickHandler = handlers.onRouletteTick;
    this.onBlackoutTrigger = handlers.onBlackout;
    this.onPayoutRequest = handlers.onPayout;
  }

  /**
   * 現在 JP ルーレット演出中かどうかを返す
   */
  public isRouletteActive(): boolean {
    return this.roulettePhase !== 'IDLE';
  }

  /**
   * 現在の盤面ボール数を返す
   */
  public getActiveBallCount(): number {
    return this.balls.size;
  }

  /**
   * ゲーム開始時の初期ボールを配置する
   */
  public spawnInitialBalls(): void {
    for (let i = 0; i < CONFIG.BALL.INITIAL_COUNT; i++) {
      this.spawnBall((i - 0.5) * 0.4, 0.52, 0.28);
    }
  }

  /**
   * メダル投入累計に応じて特殊ボールを補充する
   */
  public checkInsertSpawn(totalInserted: number): void {
    const threshold = Math.floor(totalInserted / CONFIG.BALL.SPAWN_EVERY_INSERTS);
    if (threshold > this.lastInsertSpawnThreshold) {
      this.lastInsertSpawnThreshold = threshold;
      this.spawnBall((Math.random() - 0.5) * 1.4, 2.25, -0.82);
    }
  }

  /**
   * スロット BALL 揃い等で上段からボールを追加投下する
   */
  public spawnFromTop(): void {
    this.spawnBall((Math.random() - 0.5) * 1.2, 2.25, -0.82);
  }

  /**
   * デバッグ用：下段手前ギリギリに特殊ボールをスポーンする
   */
  public spawnDebugEdgeBall(): void {
    this.spawnBall((Math.random() - 0.5) * 0.6, 0.42, 0.84, { x: 0, y: -0.5, z: 0.45 });
  }

  /**
   * 指定座標に特殊ボールを生成する
   */
  public spawnBall(
    x: number,
    y: number,
    z: number,
    linvel?: { x: number; y: number; z: number }
  ): boolean {
    if (this.balls.size >= CONFIG.BALL.MAX_ACTIVE) {
      return false;
    }

    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setLinearDamping(0.18)
      .setAngularDamping(0.25);

    if (linvel) {
      bodyDesc.setLinvel(linvel.x, linvel.y, linvel.z);
    }

    const body = this.physics.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.ball(CONFIG.BALL.RADIUS)
      .setMass(CONFIG.BALL.MASS)
      .setFriction(CONFIG.BALL.FRICTION)
      .setRestitution(CONFIG.BALL.RESTITUTION)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const collider = this.physics.world.createCollider(colliderDesc, body);
    const mesh = this.assets.createFieldBallMesh();
    mesh.position.set(x, y, z);
    this.scene.add(mesh);

    this.balls.set(collider.handle, {
      body,
      colliderHandle: collider.handle,
      mesh,
    });
    return true;
  }

  /**
   * センサー接触が特殊ボールに対するものか判定し、該当すれば処理する
   */
  public handleZoneHit(colliderHandle: number, zone: ZoneType): boolean {
    const slot = this.balls.get(colliderHandle);
    if (!slot) {
      return false;
    }

    if (zone === 'chucker') {
      // ボールはチャッカーを通過してもスロット保留に加算しない
      return true;
    }

    this.removeBall(colliderHandle);

    if (zone === 'lost') {
      // 万が一ロスト側へ落ちた場合は上部から再ドロップ救済
      this.spawnFromTop();
      this.eventBus.emit('ball:respawned', undefined);
      return true;
    }

    // 手前（win）へ落下：ミニボーナス＋JPステップ加算
    this.gameState.recordWin(CONFIG.BALL.STEP_BONUS);
    this.gameState.jpStep += 1;

    const triggerJp = this.gameState.jpStep >= CONFIG.BALL.STEPS_FOR_JP;
    if (triggerJp) {
      this.gameState.jpStep = 0;
    }

    // 盤面に1個もボールが残らない場合は自動補充
    if (this.balls.size === 0) {
      this.spawnFromTop();
    }

    this.eventBus.emit('ball:won', {
      step: this.gameState.jpStep,
      bonus: CONFIG.BALL.STEP_BONUS,
      triggerJp,
    });

    if (triggerJp) {
      this.startRoulette(false);
    }
    return true;
  }

  /**
   * 12ポケット JP ルーレットを開始する
   */
  public startRoulette(forceGrandJp: boolean): void {
    if (this.roulettePhase !== 'IDLE') return;

    const targetIdx = forceGrandJp ? 0 : Math.floor(Math.random() * JP_POCKETS.length);
    this.selectedPocket = JP_POCKETS[targetIdx];

    const currentRot = this.rouletteRefs.rotor.rotation.z;
    const normalizedCurrent = ((currentRot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const pocketCenterAngle = targetIdx * (Math.PI / 6);
    const jitter = (Math.random() - 0.5) * 0.08;
    const targetMod = pocketCenterAngle + jitter;

    let deltaToTarget = targetMod - normalizedCurrent;
    if (deltaToTarget < 0) deltaToTarget += Math.PI * 2;

    const extraTurns = (6 + Math.floor(Math.random() * 2)) * Math.PI * 2;
    this.startAngle = currentRot;
    this.endAngle = currentRot + extraTurns + deltaToTarget;
    this.lastPinBucket = Math.floor((currentRot + Math.PI / 12) / (Math.PI / 6));

    this.roulettePhase = 'SPINNING';
    this.phaseTimer = 0;
    this.gameState.setPhase('JP_ROULETTE');
    this.eventBus.emit('jp:start', { forceGrand: forceGrandJp });
  }

  /**
   * 毎フレーム更新：ボール姿勢同期、境界外再ドロップ、ルーレット減速アニメ
   */
  public update(dtSeconds: number): void {
    // 1. 盤面ボールの物理→描画同期およびフェイルセーフ救済
    for (const [handle, slot] of this.balls.entries()) {
      const t = slot.body.translation();
      const r = slot.body.rotation();
      slot.mesh.position.set(t.x, t.y, t.z);
      slot.mesh.quaternion.set(r.x, r.y, r.z, r.w);

      if (
        t.y < CONFIG.PHYSICS.FAILSAFE_MIN_Y ||
        Math.abs(t.x) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_X ||
        Math.abs(t.z) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_Z
      ) {
        this.removeBall(handle);
        this.spawnFromTop();
      }
    }

    // 2. 針のバネ復帰アニメーション
    if (this.pinKickAngle > 0.001) {
      this.pinKickAngle *= Math.exp(-16 * dtSeconds);
      this.rouletteRefs.pin.rotation.z = -this.pinKickAngle;
    } else {
      this.pinKickAngle = 0;
      this.rouletteRefs.pin.rotation.z = 0;
    }

    if (this.roulettePhase === 'IDLE') return;
    this.phaseTimer += dtSeconds;

    if (this.roulettePhase === 'SPINNING') {
      const p = Math.min(1, this.phaseTimer / CONFIG.JP.ROULETTE_DURATION_SEC);
      // 物理風減速イージング（終盤ほど粘り強く減速しギリギリ感を出す）
      const eased = 1 - Math.pow(1 - p, 3.6);
      const angle = THREE.MathUtils.lerp(this.startAngle, this.endAngle, eased);
      this.rouletteRefs.rotor.rotation.z = angle;

      const bucket = Math.floor((angle + Math.PI / 12) / (Math.PI / 6));
      if (bucket !== this.lastPinBucket) {
        this.lastPinBucket = bucket;
        this.pinKickAngle = 0.42;
        this.onTickHandler?.();
      }

      if (p >= 1) {
        this.roulettePhase = 'STOP_HOLD';
        this.phaseTimer = 0;
      }
      return;
    }

    if (this.roulettePhase === 'STOP_HOLD') {
      if (this.phaseTimer >= 0.65 && this.selectedPocket) {
        if (
          this.selectedPocket.kind === 'GRAND_JP' ||
          this.selectedPocket.kind === 'MINI_JP'
        ) {
          this.roulettePhase = 'JP_BLACKOUT';
          this.phaseTimer = 0;
          this.gameState.setPhase('BLACKOUT');
          this.onBlackoutTrigger?.();
        } else {
          this.finalizeRouletteReward(this.selectedPocket);
        }
      }
      return;
    }

    if (this.roulettePhase === 'JP_BLACKOUT') {
      if (this.phaseTimer >= CONFIG.GAME.BLACKOUT_DURATION_SEC && this.selectedPocket) {
        this.finalizeRouletteReward(this.selectedPocket);
      }
    }
  }

  /**
   * 確定した JP ルーレット報酬を付与し、雪崩払い出しへ移行する
   */
  private finalizeRouletteReward(pocket: JpPocketDef): void {
    let amount = pocket.amount;
    let isAvalanche = false;

    if (pocket.kind === 'GRAND_JP') {
      amount = Math.round(this.gameState.jpProgressive);
      this.gameState.recordJackpotWin('グランドJP', amount, true);
      isAvalanche = true;
    } else if (pocket.kind === 'MINI_JP') {
      this.gameState.recordJackpotWin('ミニJP', amount, false);
      isAvalanche = true;
    } else if (pocket.kind === 'FEVER_40') {
      this.gameState.setFeverMode(true);
    }

    this.roulettePhase = 'IDLE';
    this.phaseTimer = 0;
    this.selectedPocket = null;
    this.gameState.setPhase('JP_PAYOUT');

    this.onPayoutRequest?.(amount, isAvalanche);
    this.eventBus.emit('jp:result', {
      kind: pocket.kind,
      label: pocket.label,
      amount,
    });
  }

  /**
   * 特殊ボール剛体と描画メッシュを削除する
   */
  private removeBall(colliderHandle: number): void {
    const slot = this.balls.get(colliderHandle);
    if (!slot) return;
    this.physics.world.removeRigidBody(slot.body);
    this.scene.remove(slot.mesh);
    this.balls.delete(colliderHandle);
  }
}
