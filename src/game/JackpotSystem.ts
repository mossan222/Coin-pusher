import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import {
  CONFIG,
  JP_POCKETS,
  JP_POCKETS_HIGH_RISK,
  computeUpgradeEffects,
  type DaipanPower,
  type FieldBallType,
  type JpCourseId,
  type JpPocketDef,
  type JpPocketKind,
  type RouletteForceMode,
} from '../core/Config.ts';
import type { EventBus } from '../core/EventBus.ts';
import type { GameState } from '../core/GameState.ts';
import { clampRigidBodyVelocity, type PhysicsWorld, type ZoneType } from '../physics/PhysicsWorld.ts';
import type { AssetRegistry, RouletteRefs } from '../render/AssetRegistry.ts';

interface FieldBallSlot {
  readonly body: RAPIER.RigidBody;
  readonly colliderHandle: number;
  readonly mesh: THREE.Group;
  readonly ballType: FieldBallType;
}

type RoulettePhase =
  | 'IDLE'
  | 'COURSE_SELECT'
  | 'SPINNING'
  | 'STOP_HOLD'
  | 'DOUBLE_UP_PROMPT'
  | 'MINI_UPGRADE_WAIT'
  | 'JP_BLACKOUT'
  | 'JP_UPGRADE_BLACKOUT';

/** JP ルーレット確定時の払い出しペイロード */
export interface JpPayoutPayload {
  readonly kind: JpPocketKind;
  readonly amount: number;
  readonly isAvalanche: boolean;
  readonly isGrand: boolean;
  readonly isUpgrade: boolean;
  readonly useJpBgm: boolean;
  readonly course: JpCourseId;
  readonly doubleUpState: 'none' | 'won' | 'lost';
}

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
  private willUpgradeToGrand = false;
  private currentCourse: JpCourseId = 'STABLE';
  private onTickHandler: (() => void) | null = null;
  private onMiniPreviewHandler: ((amount: number) => void) | null = null;
  private onBlackoutTrigger: ((isUpgrade: boolean) => void) | null = null;
  private onPayoutRequest: ((payload: JpPayoutPayload) => void) | null = null;
  private onCourseSelectOpenHandler: ((progressiveAmount: number) => void) | null = null;
  private onCourseSelectCloseHandler: (() => void) | null = null;
  private onDoubleUpPromptHandler: ((baseAmount: number) => void) | null = null;
  private onDoubleUpCloseHandler: (() => void) | null = null;
  private onBlueBallHandler: (() => void) | null = null;
  private onBombExplodeHandler: ((x: number, z: number) => void) | null = null;
  private isWinBlockedChecker: (() => boolean) | null = null;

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
    onMiniPreview: (amount: number) => void;
    onBlackout: (isUpgrade: boolean) => void;
    onPayout: (payload: JpPayoutPayload) => void;
    onCourseSelectOpen?: (progressiveAmount: number) => void;
    onCourseSelectClose?: () => void;
    onDoubleUpPrompt?: (baseAmount: number) => void;
    onDoubleUpClose?: () => void;
    onBlueBall?: () => void;
    onBombExplode?: (x: number, z: number) => void;
    isWinBlocked?: () => boolean;
  }): void {
    this.onTickHandler = handlers.onRouletteTick;
    this.onMiniPreviewHandler = handlers.onMiniPreview;
    this.onBlackoutTrigger = handlers.onBlackout;
    this.onPayoutRequest = handlers.onPayout;
    this.onCourseSelectOpenHandler = handlers.onCourseSelectOpen ?? null;
    this.onCourseSelectCloseHandler = handlers.onCourseSelectClose ?? null;
    this.onDoubleUpPromptHandler = handlers.onDoubleUpPrompt ?? null;
    this.onDoubleUpCloseHandler = handlers.onDoubleUpClose ?? null;
    this.onBlueBallHandler = handlers.onBlueBall ?? null;
    this.onBombExplodeHandler = handlers.onBombExplode ?? null;
    this.isWinBlockedChecker = handlers.isWinBlocked ?? null;
  }

  /**
   * コース選択ウィンドウの残り秒数を返す（非選択時は null）
   */
  public getCourseSelectRemainSec(): number | null {
    if (this.roulettePhase !== 'COURSE_SELECT') return null;
    return Math.max(0, CONFIG.JP.COURSE_SELECT_SEC - this.phaseTimer);
  }

  /**
   * ダブルアップ選択ウィンドウの残り秒数を返す（非表示時は null）
   */
  public getDoubleUpRemainSec(): number | null {
    if (this.roulettePhase !== 'DOUBLE_UP_PROMPT') return null;
    return Math.max(0, CONFIG.JP.DOUBLE_UP_SEC - this.phaseTimer);
  }

  /**
   * 現在 JP ルーレット演出中かどうかを返す
   */
  public isRouletteActive(): boolean {
    return this.roulettePhase !== 'IDLE';
  }

  /**
   * JP ブラックアウト中の経過秒数を返す（非ブラックアウト時は null）
   */
  public getBlackoutElapsedSec(): number | null {
    return this.roulettePhase === 'JP_BLACKOUT' ||
      this.roulettePhase === 'JP_UPGRADE_BLACKOUT'
      ? this.phaseTimer
      : null;
  }

  /**
   * 逆転昇格ブラックアウト中かどうかを返す
   */
  public isUpgradeBlackout(): boolean {
    return this.roulettePhase === 'JP_UPGRADE_BLACKOUT';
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
   * デバッグ用：指定種別の特殊ボール（赤・青・ボム）を手前へスポーンする
   */
  public spawnDebugBallOfType(ballType: FieldBallType): void {
    if (this.balls.size >= CONFIG.BALL.MAX_ACTIVE) {
      const firstHandle = this.balls.keys().next().value;
      if (firstHandle !== undefined) {
        this.removeBall(firstHandle);
      }
    }
    const zPos = ballType === 'bomb' ? 0.72 : 0.84;
    this.spawnBall(
      (Math.random() - 0.5) * 0.6,
      0.44,
      zPos,
      { x: 0, y: -0.4, z: 0.55 },
      ballType
    );
  }

  /**
   * 台パン（チルト）スキル：アクティブな特殊ボールへ前方インパルスを与える
   */
  public applyTiltImpulseToBalls(power: DaipanPower = 'light'): void {
    const scale = power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_IMPULSE_SCALE : 1.0;
    const maxSpeed =
      power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_MAX_LINVEL : CONFIG.SKILLS.TILT_MAX_LINVEL;
    const maxUpVel =
      power === 'heavy' ? CONFIG.SKILLS.DAIPAN_HEAVY_MAX_UP_VEL : CONFIG.SKILLS.TILT_MAX_UP_VEL;

    for (const slot of this.balls.values()) {
      const m = slot.body.mass();
      slot.body.wakeUp();
      slot.body.applyImpulse(
        {
          x: (Math.random() - 0.5) * 0.1 * m * scale,
          y: 0.16 * m * scale,
          z: 0.46 * m * scale,
        },
        true
      );
      clampRigidBodyVelocity(slot.body, {
        maxSpeed,
        maxUpVel,
      });
    }
  }

  /**
   * 指定座標に特殊ボールを生成する（種別未指定時は赤55% / 青30% / ボム15%）
   */
  public spawnBall(
    x: number,
    y: number,
    z: number,
    linvel?: { x: number; y: number; z: number },
    forcedType?: FieldBallType
  ): boolean {
    if (this.balls.size >= CONFIG.BALL.MAX_ACTIVE) {
      return false;
    }

    const ballType = forcedType ?? this.pickRandomBallType();
    const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setCcdEnabled(true)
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
    const mesh = this.assets.createFieldBallMesh(ballType);
    mesh.position.set(x, y, z);
    this.scene.add(mesh);

    this.balls.set(collider.handle, {
      body,
      colliderHandle: collider.handle,
      mesh,
      ballType,
    });
    return true;
  }

  private pickRandomBallType(): FieldBallType {
    const effects = computeUpgradeEffects(this.gameState.upgrades);
    const r = Math.random();
    if (r < effects.redRate) return 'red';
    if (r < effects.redRate + effects.blueRate) return 'blue';
    return 'bomb';
  }

  /**
   * センサー接触が特殊ボールに対するものか判定し、該当すれば処理する
   */
  public handleZoneHit(colliderHandle: number, zone: ZoneType): boolean {
    const slot = this.balls.get(colliderHandle);
    if (!slot) {
      return false;
    }

    if (zone === 'chucker' || zone === 'target_left' || zone === 'target_right') {
      // ボールはチャッカー・的当てを通過しても加算しない
      return true;
    }

    const pos = slot.body.translation();
    this.removeBall(colliderHandle);

    if (zone === 'lost') {
      // 万が一ロスト側へ落ちた場合は同種別で上部から再ドロップ救済
      this.spawnBall((Math.random() - 0.5) * 1.2, 2.25, -0.82, undefined, slot.ballType);
      this.eventBus.emit('ball:respawned', undefined);
      return true;
    }

    this.resolveBallWinReward(slot.ballType, pos.x, pos.z);
    return true;
  }

  private resolveBallWinReward(ballType: FieldBallType, x: number, z: number): void {
    const blocked = this.isWinBlockedChecker?.() ?? false;
    const bet = this.gameState.betMultiplier;
    const bonusMult = bet === 5 ? 3 : bet === 3 ? 2 : 1;
    const bonus = blocked ? 0 : CONFIG.BALL.STEP_BONUS * bonusMult;
    const stepAdd = ballType === 'red' ? (bet === 5 ? 3 : 2) : bet === 5 ? 2 : 1;

    if (bonus > 0) {
      this.gameState.recordWin(bonus);
    }
    this.gameState.jpStep += stepAdd;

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
      bonus,
      triggerJp,
      ballType,
    });

    if (ballType === 'blue') {
      this.onBlueBallHandler?.();
    } else if (ballType === 'bomb') {
      this.onBombExplodeHandler?.(x, z);
    }

    if (triggerJp) {
      this.openCourseSelect();
    }
  }

  private getPocketsForCourse(course: JpCourseId): readonly JpPocketDef[] {
    return course === 'HIGH_RISK' ? JP_POCKETS_HIGH_RISK : JP_POCKETS;
  }

  private applyCourseVisual(course: JpCourseId): void {
    const tex = this.assets.getRouletteTexture(course);
    this.rouletteRefs.faceMaterial.map = tex;
    this.rouletteRefs.faceMaterial.emissiveMap = tex;
    this.rouletteRefs.faceMaterial.needsUpdate = true;
    const ringHex = course === 'HIGH_RISK' ? 0xe879f9 : 0xf59e0b;
    this.rouletteRefs.ledRingMaterial.color.setHex(ringHex);
    this.rouletteRefs.ledRingMaterial.emissive.setHex(ringHex);
  }

  /**
   * JP コース選択画面を開く（10秒カウントダウン開始）
   */
  public openCourseSelect(): void {
    if (this.roulettePhase !== 'IDLE') return;
    this.roulettePhase = 'COURSE_SELECT';
    this.phaseTimer = 0;
    this.gameState.setPhase('JP_COURSE_SELECT');
    this.onCourseSelectOpenHandler?.(Math.round(this.gameState.jpProgressive));
  }

  /**
   * 選択されたコースでルーレット回転を開始する
   */
  public selectCourse(course: JpCourseId, mode: RouletteForceMode = 'normal'): void {
    if (this.roulettePhase !== 'COURSE_SELECT' && this.roulettePhase !== 'IDLE') return;
    if (this.roulettePhase === 'COURSE_SELECT') {
      this.onCourseSelectCloseHandler?.();
      this.roulettePhase = 'IDLE';
    }
    this.startRoulette(mode, course);
  }

  /**
   * 通常配当の 50/50 ダブルアップ挑戦結果を解決する
   */
  public resolveDoubleUp(challenge: boolean): void {
    if (this.roulettePhase !== 'DOUBLE_UP_PROMPT' || !this.selectedPocket) return;
    const pocket = this.selectedPocket;
    this.onDoubleUpCloseHandler?.();
    if (!challenge) {
      this.finalizeRouletteReward(pocket, false, 'none');
      return;
    }
    const won = Math.random() < 0.5;
    this.finalizeRouletteReward(pocket, false, won ? 'won' : 'lost');
  }

  /**
   * 12ポケット JP ルーレットを開始する
   */
  public startRoulette(mode: RouletteForceMode = 'normal', course?: JpCourseId): void {
    if (this.roulettePhase !== 'IDLE' && this.roulettePhase !== 'COURSE_SELECT') return;
    if (this.roulettePhase === 'COURSE_SELECT') {
      this.onCourseSelectCloseHandler?.();
    }
    if (course) {
      this.currentCourse = course;
    }
    this.applyCourseVisual(this.currentCourse);

    const pockets = this.getPocketsForCourse(this.currentCourse);
    const upgradeRate =
      this.currentCourse === 'HIGH_RISK'
        ? CONFIG.JP.HIGH_RISK_UPGRADE_RATE
        : CONFIG.JP.MINI_TO_GRAND_UPGRADE_RATE;

    const miniIndices = pockets
      .map((p, idx) => (p.kind === 'MINI_JP' ? idx : -1))
      .filter((idx) => idx >= 0);
    const grandIndex = Math.max(
      0,
      pockets.findIndex((p) => p.kind === 'GRAND_JP')
    );

    let targetIdx: number;
    if (mode === 'grand') {
      targetIdx = grandIndex;
      this.willUpgradeToGrand = false;
    } else if (mode === 'mini' || mode === 'mini_upgrade') {
      targetIdx =
        miniIndices.length > 0
          ? miniIndices[Math.floor(Math.random() * miniIndices.length)]
          : 0;
      this.willUpgradeToGrand = mode === 'mini_upgrade';
    } else {
      targetIdx = Math.floor(Math.random() * pockets.length);
      this.willUpgradeToGrand =
        pockets[targetIdx].kind === 'MINI_JP' && Math.random() < upgradeRate;
    }

    this.selectedPocket = pockets[targetIdx];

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
    this.eventBus.emit('jp:start', {
      mode,
      forceGrand: mode === 'grand',
      course: this.currentCourse,
    });
  }

  /**
   * 毎フレーム更新：ボール姿勢同期、境界外再ドロップ、ルーレット減速アニメ
   */
  public update(dtSeconds: number): void {
    // 1. 盤面ボールの物理→描画同期、ボム最前面爆発、およびフェイルセーフ救済
    const bombTriggers: Array<{ handle: number; x: number; z: number }> = [];
    for (const [handle, slot] of this.balls.entries()) {
      const t = slot.body.translation();
      const r = slot.body.rotation();
      slot.mesh.position.set(t.x, t.y, t.z);
      slot.mesh.quaternion.set(r.x, r.y, r.z, r.w);

      if (slot.ballType === 'bomb' && t.z >= CONFIG.BALL.BOMB_TRIGGER_Z && t.y < 0.48) {
        bombTriggers.push({ handle, x: t.x, z: t.z });
        continue;
      }

      if (
        t.y < CONFIG.PHYSICS.FAILSAFE_MIN_Y ||
        Math.abs(t.x) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_X ||
        Math.abs(t.z) > CONFIG.PHYSICS.FAILSAFE_MAX_ABS_Z
      ) {
        this.removeBall(handle);
        this.spawnBall((Math.random() - 0.5) * 1.2, 2.25, -0.82, undefined, slot.ballType);
      }
    }

    for (const trigger of bombTriggers) {
      if (!this.balls.has(trigger.handle)) continue;
      this.removeBall(trigger.handle);
      this.resolveBallWinReward('bomb', trigger.x, trigger.z);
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

    if (this.roulettePhase === 'COURSE_SELECT') {
      if (this.phaseTimer >= CONFIG.JP.COURSE_SELECT_SEC) {
        this.selectCourse('STABLE');
      }
      return;
    }

    if (this.roulettePhase === 'DOUBLE_UP_PROMPT') {
      if (this.phaseTimer >= CONFIG.JP.DOUBLE_UP_SEC) {
        this.resolveDoubleUp(false);
      }
      return;
    }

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

      if (this.selectedPocket?.kind === 'GRAND_JP' && p >= 0.97) {
        // グランドJP直撃時は停止直前に予告なく即プチュン発動
        this.rouletteRefs.rotor.rotation.z = this.endAngle;
        this.roulettePhase = 'JP_BLACKOUT';
        this.phaseTimer = 0;
        this.gameState.setPhase('BLACKOUT');
        this.onBlackoutTrigger?.(false);
        return;
      }

      if (p >= 1 && this.selectedPocket) {
        const kind = this.selectedPocket.kind;
        if (kind === 'MINI_JP' && this.willUpgradeToGrand) {
          this.roulettePhase = 'MINI_UPGRADE_WAIT';
          this.phaseTimer = 0;
          this.onMiniPreviewHandler?.(this.selectedPocket.amount);
          this.eventBus.emit('jp:miniPreview', { amount: this.selectedPocket.amount });
        } else if (
          kind === 'WIN_30' ||
          kind === 'WIN_40' ||
          kind === 'WIN_60' ||
          kind === 'WIN_80'
        ) {
          this.roulettePhase = 'DOUBLE_UP_PROMPT';
          this.phaseTimer = 0;
          this.onDoubleUpPromptHandler?.(this.selectedPocket.amount);
        } else {
          this.roulettePhase = 'STOP_HOLD';
          this.phaseTimer = 0;
        }
      }
      return;
    }

    if (this.roulettePhase === 'STOP_HOLD') {
      if (this.phaseTimer >= CONFIG.JP.MINI_HOLD_SEC && this.selectedPocket) {
        this.finalizeRouletteReward(this.selectedPocket, false, 'none');
      }
      return;
    }

    if (this.roulettePhase === 'MINI_UPGRADE_WAIT') {
      if (this.phaseTimer >= CONFIG.JP.MINI_UPGRADE_WAIT_SEC) {
        this.roulettePhase = 'JP_UPGRADE_BLACKOUT';
        this.phaseTimer = 0;
        this.gameState.setPhase('BLACKOUT');
        this.onBlackoutTrigger?.(true);
      }
      return;
    }

    if (this.roulettePhase === 'JP_BLACKOUT' || this.roulettePhase === 'JP_UPGRADE_BLACKOUT') {
      if (this.phaseTimer >= CONFIG.GAME.BLACKOUT_DURATION_SEC && this.selectedPocket) {
        const isUpgrade = this.roulettePhase === 'JP_UPGRADE_BLACKOUT';
        const pockets = this.getPocketsForCourse(this.currentCourse);
        const grandPocket = pockets.find((p) => p.kind === 'GRAND_JP') ?? this.selectedPocket;
        this.finalizeRouletteReward(
          isUpgrade ? grandPocket : this.selectedPocket,
          isUpgrade,
          'none'
        );
      }
    }
  }

  /**
   * 確定した JP ルーレット報酬を付与し、雪崩払い出しへ移行する
   */
  private finalizeRouletteReward(
    pocket: JpPocketDef,
    isUpgrade: boolean,
    doubleUpState: 'none' | 'won' | 'lost'
  ): void {
    const course = this.currentCourse;
    const isHighRisk = course === 'HIGH_RISK';
    let amount = pocket.amount;
    let isAvalanche = false;
    const isGrand = pocket.kind === 'GRAND_JP';
    const useJpBgm = isGrand;

    if (isGrand) {
      const mult = isHighRisk ? CONFIG.JP.HIGH_RISK_GRAND_MULTIPLIER : 1;
      amount = Math.round(this.gameState.jpProgressive) * mult;
      const historyLabel = isUpgrade
        ? isHighRisk
          ? '逆転グランドJP×2'
          : '逆転グランドJP'
        : isHighRisk
          ? 'グランドJP×2'
          : 'グランドJP';
      this.gameState.recordJackpotWin(historyLabel, amount, true);
      isAvalanche = true;
    } else if (pocket.kind === 'MINI_JP') {
      this.gameState.recordJackpotWin(isHighRisk ? 'ミニJP(ハイリスク)' : 'ミニJP', amount, false);
      isAvalanche = true;
    } else if (pocket.kind === 'FEVER_40' || pocket.kind === 'FEVER_60') {
      this.gameState.setFeverMode(true);
    } else if (doubleUpState === 'won') {
      amount = pocket.amount * 2;
    } else if (doubleUpState === 'lost') {
      amount = 0;
    }

    this.roulettePhase = 'IDLE';
    this.phaseTimer = 0;
    this.selectedPocket = null;
    this.willUpgradeToGrand = false;
    this.gameState.setPhase('JP_PAYOUT');

    this.onPayoutRequest?.({
      kind: pocket.kind,
      amount,
      isAvalanche,
      isGrand,
      isUpgrade,
      useJpBgm,
      course,
      doubleUpState,
    });
    this.eventBus.emit('jp:result', {
      kind: pocket.kind,
      label: pocket.label,
      amount,
      isUpgrade,
      course,
      doubleUpState,
    });
  }

  /**
   * モード切替時に盤面ボール・ルーレット状態・累計ステップしきい値を初期化する
   */
  public resetForMode(spawnInitial = true): void {
    for (const handle of Array.from(this.balls.keys())) {
      this.removeBall(handle);
    }
    this.lastInsertSpawnThreshold = 0;
    this.roulettePhase = 'IDLE';
    this.phaseTimer = 0;
    this.selectedPocket = null;
    this.willUpgradeToGrand = false;
    this.currentCourse = 'STABLE';
    this.applyCourseVisual('STABLE');
    this.pinKickAngle = 0;
    this.rouletteRefs.pin.rotation.z = 0;
    if (spawnInitial) {
      this.spawnInitialBalls();
    }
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
