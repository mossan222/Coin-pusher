import RAPIER from '@dimforge/rapier3d-compat';
import { CONFIG } from '../core/Config.ts';

/** センサーゾーン種別 */
export type ZoneType = 'win' | 'lost' | 'chucker';

export interface ZoneHitEvent {
  readonly targetColliderHandle: number;
  readonly zone: ZoneType;
}

export interface PhysicsStepResult {
  readonly zoneHits: ZoneHitEvent[];
  readonly clinkCount: number;
}

/**
 * Rapier3D 物理ワールドの初期化・固定タイムステップ更新・センサー/衝突イベント収集を担うクラス
 */
export class PhysicsWorld {
  public readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly sensorMap = new Map<number, ZoneType>();

  private accumulator = 0;

  private constructor(world: RAPIER.World) {
    this.world = world;
    this.world.timestep = CONFIG.PHYSICS.FIXED_DT;
    this.eventQueue = new RAPIER.EventQueue(true);
  }

  /**
   * WASM 初期化のうえ PhysicsWorld インスタンスを生成する
   */
  public static async create(): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World(CONFIG.PHYSICS.GRAVITY);
    return new PhysicsWorld(world);
  }

  /**
   * センサーコライダーのハンドルを登録する
   */
  public registerSensor(colliderHandle: number, zone: ZoneType): void {
    this.sensorMap.set(colliderHandle, zone);
  }

  /**
   * 固定タイムステップ（1/60s）で物理演算を進め、センサーおよび衝突イベントを返す
   */
  public step(
    frameDtSeconds: number,
    onPreSubstep: (fixedDt: number) => void
  ): PhysicsStepResult {
    const clampedDt = Math.min(Math.max(frameDtSeconds, 0), CONFIG.PHYSICS.MAX_FRAME_DELTA);
    this.accumulator += clampedDt;

    const zoneHits: ZoneHitEvent[] = [];
    let clinkCount = 0;
    let substeps = 0;

    while (
      this.accumulator >= CONFIG.PHYSICS.FIXED_DT &&
      substeps < CONFIG.PHYSICS.MAX_SUBSTEPS
    ) {
      onPreSubstep(CONFIG.PHYSICS.FIXED_DT);
      this.world.step(this.eventQueue);

      // step() 実行中に剛体を削除しないよう、ここではイベント収集のみ行う
      this.eventQueue.drainCollisionEvents((h1, h2, started) => {
        if (!started) return;
        const zone1 = this.sensorMap.get(h1);
        if (zone1 !== undefined) {
          zoneHits.push({ targetColliderHandle: h2, zone: zone1 });
          return;
        }
        const zone2 = this.sensorMap.get(h2);
        if (zone2 !== undefined) {
          zoneHits.push({ targetColliderHandle: h1, zone: zone2 });
          return;
        }
        clinkCount += 1;
      });

      this.accumulator -= CONFIG.PHYSICS.FIXED_DT;
      substeps += 1;
    }

    // サブステップ上限に達した場合は残余時間をリセットし、スパイラル・オブ・デスを防ぐ
    if (substeps === CONFIG.PHYSICS.MAX_SUBSTEPS && this.accumulator > CONFIG.PHYSICS.FIXED_DT) {
      this.accumulator = 0;
    }

    return { zoneHits, clinkCount };
  }

  /**
   * 物理ワールドを破棄する
   */
  public dispose(): void {
    this.eventQueue.free();
    this.world.free();
  }
}
