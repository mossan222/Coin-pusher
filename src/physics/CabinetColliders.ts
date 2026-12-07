import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../core/Config.ts';
import type { PhysicsWorld } from './PhysicsWorld.ts';

/**
 * 筐体の静的コライダー、キネマティックプッシャー、および判定センサーを構築・駆動するクラス
 */
export class CabinetColliders {
  private readonly pusherBody: RAPIER.RigidBody;

  constructor(physics: PhysicsWorld) {
    const world = physics.world;
    this.createStaticCabinet(world);
    this.createZoneSensors(physics);
    this.pusherBody = this.createPusherBody(world, physics);
  }

  /**
   * 獲得（WinZone）およびロスト（LostZone）の判定センサーを構築・登録する
   */
  private createZoneSensors(physics: PhysicsWorld): void {
    const world = physics.world;
    const sensorBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

    // 手前落下：獲得センサー（WinZone）
    const winDepth = CONFIG.ZONES.WIN_MAX_Z - CONFIG.ZONES.WIN_MIN_Z;
    const winCenterZ = (CONFIG.ZONES.WIN_MIN_Z + CONFIG.ZONES.WIN_MAX_Z) / 2;
    const winDesc = RAPIER.ColliderDesc.cuboid(
      (CONFIG.LOWER_TABLE.WIDTH + 0.16) / 2,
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

    return body;
  }

  /**
   * 経過時間に基づいてプッシャーの次ステップ目標座標を更新し、最新Z中心座標を返す
   */
  public updatePusher(elapsedSeconds: number): number {
    const omega = (Math.PI * 2) / CONFIG.PUSHER.PERIOD;
    const frontZ =
      CONFIG.PUSHER.BASE_FRONT_Z +
      (CONFIG.PUSHER.STROKE / 2) * Math.sin(omega * elapsedSeconds);
    const centerZ = frontZ - CONFIG.PUSHER.DEPTH / 2;

    this.pusherBody.setNextKinematicTranslation({ x: 0, y: 0, z: centerZ });
    return centerZ;
  }
}
