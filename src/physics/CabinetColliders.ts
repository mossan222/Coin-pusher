import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG, computeUpgradeEffects } from '../core/Config.ts';
import type { UpgradeLevels } from '../core/GameState.ts';
import type { PhysicsWorld } from './PhysicsWorld.ts';

/**
 * 筐体の静的コライダー、キネマティックプッシャー、および判定センサーを構築・駆動するクラス
 */
export class CabinetColliders {
  private readonly physics: PhysicsWorld;
  private readonly pusherBody: RAPIER.RigidBody;
  private readonly shutterBodies: RAPIER.RigidBody[] = [];
  private readonly gutterUpgradeFixedBody: RAPIER.RigidBody;
  private chuckerCollider: RAPIER.Collider | null = null;
  private gutterUpgradeColliders: RAPIER.Collider[] = [];
  private pusherPhase = 0;
  private pusherSpeedScale = 1;
  private currentStroke: number = CONFIG.PUSHER.STROKE;
  private lastPusherSin = 0;

  constructor(physics: PhysicsWorld) {
    this.physics = physics;
    const world = physics.world;
    this.createStaticCabinet(world);
    this.createZoneSensors(physics);
    this.createTargetBumpers(physics);
    this.createGutterShutters(world);
    this.gutterUpgradeFixedBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    this.pusherBody = this.createPusherBody(world, physics);
  }

  /**
   * 獲得（WinZone）およびロスト（LostZone）の判定センサーを構築・登録する
   */
  private createZoneSensors(physics: PhysicsWorld): void {
    const world = physics.world;
    const sensorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // 手前落下：獲得センサー（WinZone — 左右ガター溝とは分離）
    const winDepth = CONFIG.ZONES.WIN_MAX_Z - CONFIG.ZONES.WIN_MIN_Z;
    const winCenterZ = (CONFIG.ZONES.WIN_MIN_Z + CONFIG.ZONES.WIN_MAX_Z) / 2;
    const winDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.LOWER_TABLE.WIDTH / 2,
      CONFIG.ZONES.WIN_HEIGHT / 2,
      winDepth / 2
    )
      .setTranslation(0, CONFIG.ZONES.WIN_Y, winCenterZ)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const winCollider = world.createCollider(winDesc, sensorBody);
    physics.registerSensor(winCollider.handle, 'win');

    // 左右ガター落下：ロストセンサー（LostZone）
    const lostWidth = CONFIG.ZONES.LOST_OUTER_X - CONFIG.ZONES.LOST_INNER_X;
    const lostCenterX = (CONFIG.ZONES.LOST_INNER_X + CONFIG.ZONES.LOST_OUTER_X) / 2;
    const lostDepth = CONFIG.ZONES.LOST_MAX_Z - CONFIG.ZONES.LOST_MIN_Z;
    const lostCenterZ = (CONFIG.ZONES.LOST_MIN_Z + CONFIG.ZONES.LOST_MAX_Z) / 2;

    for (const sign of [-1, 1] as const) {
      const lostDesc = RAPIER.ColliderDesc.cuboid(
        lostWidth / 2,
        CONFIG.ZONES.LOST_HEIGHT / 2,
        lostDepth / 2
      )
        .setTranslation(sign * lostCenterX, CONFIG.ZONES.LOST_Y, lostCenterZ)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

      const lostCollider = world.createCollider(lostDesc, sensorBody);
      physics.registerSensor(lostCollider.handle, 'lost');
    }
  }

  /**
   * 筐体の静的コライダー群（下段テーブル・側壁・奥壁・前面ガイド・ピン）を生成する
   */
  private createStaticCabinet(world: RAPIER.World): void {
    const fixedBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // 1. 下段プレイフィールド（上面 Y = 0）
    const lowerDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.LOWER_TABLE.WIDTH / 2,
      CONFIG.LOWER_TABLE.THICKNESS / 2,
      CONFIG.LOWER_TABLE.DEPTH / 2
    )
      .setTranslation(0, -CONFIG.LOWER_TABLE.THICKNESS / 2, 0)
      .setFriction(CONFIG.LOWER_TABLE.FRICTION)
      .setRestitution(CONFIG.LOWER_TABLE.RESTITUTION);
    world.createCollider(lowerDesc, fixedBody);

    // 2. 奥壁兼バックボード（底面 Y = 0.225、低摩擦でメダルが滑らかに落ちる壁）
    const backWallDesc = RAPIER.ColliderDesc.cuboid(
      3.60 / 2,
      CONFIG.CABINET.BACK_WALL_HEIGHT / 2,
      0.16 / 2
    )
      .setTranslation(
        0,
        0.225 + CONFIG.CABINET.BACK_WALL_HEIGHT / 2,
        CONFIG.CABINET.BACK_WALL_Z - 0.08
      )
      .setFriction(0.03)
      .setRestitution(0.12);
    world.createCollider(backWallDesc, fixedBody);

    // 3. 上段左右サイドガイド（上段のメダルが直接左右へ落ちないようにする）
    for (const sign of [-1, 1] as const) {
      const upperSideDesc = RAPIER.ColliderDesc.cuboid(0.05 / 2, 3.0 / 2, 1.85 / 2)
        .setTranslation(sign * (CONFIG.CABINET.SIDE_WALL_X + 0.025), 0.225 + 1.5, -0.675)
        .setFriction(0.03)
        .setRestitution(0.12);
      world.createCollider(upperSideDesc, fixedBody);
    }

    // 4. 下段左右ガター外壁（ロスト溝の外側壁）
    for (const sign of [-1, 1] as const) {
      const outerWallDesc = RAPIER.ColliderDesc.cuboid(0.14 / 2, 4.0 / 2, 2.85 / 2)
        .setTranslation(sign * (CONFIG.CABINET.GUTTER_OUTER_X + 0.07), 1.2, -0.175)
        .setFriction(0.04)
        .setRestitution(0.1);
      world.createCollider(outerWallDesc, fixedBody);
    }

    // 5. 前面投入ガイド（投入されたメダルが前へ飛び出すのを防ぐ低摩擦透明板）
    const glassHeight =
      CONFIG.CABINET.FRONT_GLASS_MAX_Y - CONFIG.CABINET.FRONT_GLASS_MIN_Y;
    const glassDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.LOWER_TABLE.WIDTH / 2,
      glassHeight / 2,
      0.04 / 2
    )
      .setTranslation(
        0,
        CONFIG.CABINET.FRONT_GLASS_MIN_Y + glassHeight / 2,
        CONFIG.CABINET.FRONT_GLASS_Z
      )
      .setFriction(0.03)
      .setRestitution(0.12);
    world.createCollider(glassDesc, fixedBody);

    // 6. バックボード上の金属ピン（7本千鳥配置・低摩擦＋反発で詰まり防止）
    const pinLength = Math.abs(CONFIG.CABINET.FRONT_GLASS_Z - CONFIG.CABINET.BACK_WALL_Z) + 0.02;
    const pinCenterZ = (CONFIG.CABINET.BACK_WALL_Z + CONFIG.CABINET.FRONT_GLASS_Z) / 2;
    // Y軸基準の円柱をX軸回りに+90度回転させてZ軸向きにするクォータニオン
    const pinRot = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };

    for (const pin of CONFIG.CABINET.PINS) {
      const pinDesc = RAPIER.ColliderDesc.cylinder(pinLength / 2, CONFIG.CABINET.PIN_RADIUS)
        .setTranslation(pin.x, pin.y, pinCenterZ)
        .setRotation(pinRot)
        .setFriction(0.03)
        .setRestitution(0.30);
      world.createCollider(pinDesc, fixedBody);
    }

    // 7. 特殊ボールのサイドロスト防止ガイドバー（メダルは下を潜り、ボールだけ内側へ弾く）
    for (const sign of [-1, 1] as const) {
      const ballGuardDesc = RAPIER.ColliderDesc.cuboid(0.04 / 2, 0.14 / 2, 1.22 / 2)
        .setTranslation(sign * CONFIG.CABINET.SIDE_WALL_X, 0.36, 0.45)
        .setFriction(0.15)
        .setRestitution(0.35);
      world.createCollider(ballGuardDesc, fixedBody);
    }
  }

  /**
   * 釘ゾーン左右に狙い撃ちバンパー＆センサーを構築する
   */
  private createTargetBumpers(physics: PhysicsWorld): void {
    const world = physics.world;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
    const rotZ = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };

    const specs = [
      { pos: CONFIG.TARGETS.LEFT_POS, zone: 'target_left' as const },
      { pos: CONFIG.TARGETS.RIGHT_POS, zone: 'target_right' as const },
    ];

    for (const spec of specs) {
      const bumperDesc = RAPIER.ColliderDesc.cylinder(0.09, CONFIG.TARGETS.BUMPER_RADIUS)
        .setTranslation(spec.pos.x, spec.pos.y, spec.pos.z)
        .setRotation(rotZ)
        .setFriction(0.05)
        .setRestitution(0.45);
      world.createCollider(bumperDesc, body);

      const sensorDesc = RAPIER.ColliderDesc.cylinder(0.14, CONFIG.TARGETS.SENSOR_RADIUS)
        .setTranslation(spec.pos.x, spec.pos.y, spec.pos.z + 0.04)
        .setRotation(rotZ)
        .setSensor(true)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
      const sensor = world.createCollider(sensorDesc, body);
      physics.registerSensor(sensor.handle, spec.zone);
    }
  }

  /**
   * 左右ガター境界の昇降式キネマティック・シャッターを構築する
   */
  private createGutterShutters(world: RAPIER.World): void {
    const gutterWallX = CONFIG.LOWER_TABLE.WIDTH / 2 + 0.02;
    for (const sign of [-1, 1] as const) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
          sign * gutterWallX,
          -0.60,
          0.415
        )
      );
      const colliderDesc = RAPIER.ColliderDesc.cuboid(0.05 / 2, 0.36 / 2, 1.33 / 2)
        .setFriction(0.05)
        .setRestitution(0.08);
      world.createCollider(colliderDesc, body);
      this.shutterBodies.push(body);
    }
  }

  /**
   * 往復運動する上段プッシャー台のキネマティック剛体および追従チャッカーセンサーを生成する
   */
  private createPusherBody(world: RAPIER.World, physics: PhysicsWorld): RAPIER.RigidBody {
    const initialCenterZ = CONFIG.PUSHER.BASE_FRONT_Z - CONFIG.PUSHER.DEPTH / 2;
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0, initialCenterZ)
    );

    const height = CONFIG.PUSHER.TOP_Y - CONFIG.PUSHER.BOTTOM_Y;
    const centerY = CONFIG.PUSHER.BOTTOM_Y + height / 2;

    const colliderDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.PUSHER.WIDTH / 2,
      height / 2,
      CONFIG.PUSHER.DEPTH / 2
    )
      .setTranslation(0, centerY, 0)
      .setFriction(CONFIG.PUSHER.FRICTION)
      .setRestitution(CONFIG.PUSHER.RESTITUTION);

    world.createCollider(colliderDesc, body);

    // 上段前面・中央1箇所に連動するチャッカーセンサー
    const chuckerDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.CHUCKER.SENSOR_HALF_WIDTH,
      CONFIG.CHUCKER.SENSOR_HALF_HEIGHT,
      CONFIG.CHUCKER.SENSOR_HALF_DEPTH
    )
      .setTranslation(0, CONFIG.CHUCKER.LOCAL_Y, CONFIG.CHUCKER.LOCAL_Z)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);

    const chuckerCollider = world.createCollider(chuckerDesc, body);
    physics.registerSensor(chuckerCollider.handle, 'chucker');
    this.chuckerCollider = chuckerCollider;

    return body;
  }

  /**
   * 筐体強化ショップのレベルに応じてチャッカー幅・プッシャー速度・ガター補助壁を更新する
   */
  public applyUpgrades(upgrades: UpgradeLevels): void {
    const effects = computeUpgradeEffects(upgrades);
    this.pusherSpeedScale = effects.pusherSpeedScale;

    if (this.chuckerCollider) {
      this.physics.unregisterSensor(this.chuckerCollider.handle);
      this.physics.world.removeCollider(this.chuckerCollider, false);
      this.chuckerCollider = null;
    }

    const chuckerDesc = RAPIER.ColliderDesc.cuboid(
      CONFIG.CHUCKER.SENSOR_HALF_WIDTH * effects.chuckerWidthScale,
      CONFIG.CHUCKER.SENSOR_HALF_HEIGHT,
      CONFIG.CHUCKER.SENSOR_HALF_DEPTH
    )
      .setTranslation(0, CONFIG.CHUCKER.LOCAL_Y, CONFIG.CHUCKER.LOCAL_Z)
      .setSensor(true)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    const nextChucker = this.physics.world.createCollider(chuckerDesc, this.pusherBody);
    this.physics.registerSensor(nextChucker.handle, 'chucker');
    this.chuckerCollider = nextChucker;

    for (const col of this.gutterUpgradeColliders) {
      this.physics.world.removeCollider(col, false);
    }
    this.gutterUpgradeColliders = [];

    if (effects.gutterExtendMeters > 0.001) {
      const len = effects.gutterExtendMeters;
      const gutterWallX = CONFIG.LOWER_TABLE.WIDTH / 2 + 0.02;
      for (const sign of [-1, 1] as const) {
        const desc = RAPIER.ColliderDesc.cuboid(0.025, 0.12, len / 2)
          .setTranslation(sign * gutterWallX, 0.12, 0.25 + len / 2)
          .setFriction(0.08)
          .setRestitution(0.12);
        const col = this.physics.world.createCollider(desc, this.gutterUpgradeFixedBody);
        this.gutterUpgradeColliders.push(col);
      }
    }
  }

  /**
   * ガターシャッターの高さ位置（progress: 0=収納 .. 1=展開）を更新し、現在のY座標を返す
   */
  public updateGutterShutters(progress: number): number {
    const clamped = Math.max(0, Math.min(1, progress));
    const yPos = -0.60 + (0.17 - -0.60) * clamped;
    const gutterWallX = CONFIG.LOWER_TABLE.WIDTH / 2 + 0.02;
    const signs = [-1, 1] as const;
    for (let i = 0; i < this.shutterBodies.length; i++) {
      this.shutterBodies[i].setNextKinematicTranslation({
        x: signs[i] * gutterWallX,
        y: yPos,
        z: 0.415,
      });
    }
    return yPos;
  }

  /**
   * 固定タイムステップに基づいてプッシャーの次ステップ目標座標を更新し、最新Z中心座標を返す
   */
  public updatePusher(
    fixedDt: number,
    options?: { paused?: boolean; wideStroke?: boolean }
  ): number {
    if (!options?.paused) {
      const omega = ((Math.PI * 2) / CONFIG.PUSHER.PERIOD) * this.pusherSpeedScale;
      this.pusherPhase = (this.pusherPhase + omega * fixedDt) % (Math.PI * 2);
    }

    const targetStroke = options?.wideStroke
      ? CONFIG.TARGETS.WIDE_PUSH_STROKE
      : CONFIG.PUSHER.STROKE;
    this.currentStroke += (targetStroke - this.currentStroke) * Math.min(1, fixedDt * 4.0);

    const sinPhase = Math.sin(this.pusherPhase);
    this.lastPusherSin = sinPhase;
    const frontZ = CONFIG.PUSHER.BASE_FRONT_Z + (this.currentStroke / 2) * sinPhase;
    const centerZ = frontZ - CONFIG.PUSHER.DEPTH / 2;

    this.pusherBody.setNextKinematicTranslation({ x: 0, y: 0, z: centerZ });
    return centerZ;
  }

  /**
   * プッシャーが最奥引き切り付近（ジャスト投入受付窓）かどうかを返す
   */
  public isJustTimingWindow(): boolean {
    return this.lastPusherSin <= CONFIG.PUSHER.JUST_SIN_THRESHOLD;
  }
}
