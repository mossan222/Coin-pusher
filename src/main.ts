import { APP_VERSION, CONFIG } from './core/Config.ts';
import { EventBus } from './core/EventBus.ts';
import { GameState } from './core/GameState.ts';
import { CabinetColliders } from './physics/CabinetColliders.ts';
import { MedalPool } from './physics/MedalPool.ts';
import { PhysicsWorld } from './physics/PhysicsWorld.ts';
import { SceneManager } from './render/SceneManager.ts';
import { HudOverlay } from './ui/HudOverlay.ts';
import { TouchControls } from './ui/TouchControls.ts';

/**
 * メダル投入時の縦向き初期姿勢（X軸回り+90度）
 */
const VERTICAL_MEDAL_ROT = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 };

/**
 * アプリケーションのエントリーポイントおよびメインループ
 */
async function bootstrap(): Promise<void> {
  const container = document.getElementById('app');
  if (!container) {
    throw new Error('マウント先の #app 要素が見つかりません。');
  }

  const eventBus = new EventBus();
  const gameState = new GameState(eventBus);
  const sceneManager = new SceneManager(container);
  const physicsWorld = await PhysicsWorld.create();
  const cabinetColliders = new CabinetColliders(physicsWorld);

  const medalAssets = sceneManager.assets.createMedalAssets();
  const medalPool = new MedalPool(
    physicsWorld,
    sceneManager.scene,
    medalAssets.geometry,
    medalAssets.material,
    CONFIG.MEDAL.MAX_POOL_DESKTOP
  );
  medalPool.spawnInitialMedals();

  const hud = new HudOverlay(container);

  const controls = new TouchControls({
    target: sceneManager.renderer.domElement,
    onAimChange: (x) => {
      sceneManager.setShooterX(x);
      eventBus.emit('shooter:moved', { x });
    },
    onFire: (x) => {
      // プールに空きがありクレジットが足りる場合のみ発射
      if (medalPool.getActiveCount() >= medalPool.capacity) return;
      if (!gameState.trySpendCredit(x)) return;

      const jitterX = (Math.random() - 0.5) * 0.03;
      const spinZ = (Math.random() - 0.5) * 3.0;
      const spinY = (Math.random() - 0.5) * 2.0;

      medalPool.spawnMedal({
        x: x + jitterX,
        y: CONFIG.CABINET.SHOOTER_Y,
        z: CONFIG.CABINET.SHOOTER_Z,
        rot: VERTICAL_MEDAL_ROT,
        linvel: { x: 0, y: -1.6, z: 0 },
        angvel: { x: 0, y: spinY, z: spinZ },
      });
    },
  });

  gameState.activeMedals = medalPool.getActiveCount();
  gameState.setPhase('PLAYING');
  hud.update(gameState, 60);

  console.info(`Coin Pusher v${APP_VERSION} initialized (${gameState.activeMedals} medals)`);

  let lastTimeMs = performance.now();
  let physicsElapsedSec = 0;
  let latestPusherZ = CONFIG.PUSHER.BASE_FRONT_Z - CONFIG.PUSHER.DEPTH / 2;

  // FPS 計測用変数（約0.3秒ごとに平滑更新）
  let fpsAccumulator = 0;
  let fpsFrames = 0;
  let currentFps = 60;

  let rafId = 0;
  const tick = (nowMs: number): void => {
    const dtSec = Math.min((nowMs - lastTimeMs) / 1000, CONFIG.PHYSICS.MAX_FRAME_DELTA);
    lastTimeMs = nowMs;

    controls.update(dtSec, nowMs);

    const hits = physicsWorld.step(dtSec, (fixedDt) => {
      physicsElapsedSec += fixedDt;
      latestPusherZ = cabinetColliders.updatePusher(physicsElapsedSec);
    });

    sceneManager.setPusherZ(latestPusherZ);

    // センサー接触結果の集計（物理ステップ外で安全に剛体を削除）
    for (const hit of hits) {
      if (!medalPool.despawnByColliderHandle(hit.targetColliderHandle)) {
        continue;
      }
      if (hit.zone === 'win') {
        gameState.recordWin(1);
      } else {
        gameState.recordLost();
      }
    }

    medalPool.collectOutOfBounds();
    gameState.activeMedals = medalPool.getActiveCount();

    medalPool.syncRender();
    sceneManager.render();

    fpsAccumulator += dtSec;
    fpsFrames += 1;
    if (fpsAccumulator >= 0.35) {
      currentFps = fpsFrames / fpsAccumulator;
      fpsAccumulator = 0;
      fpsFrames = 0;
    }
    hud.update(gameState, currentFps);

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    controls.dispose();
    hud.dispose();
    sceneManager.dispose();
    physicsWorld.dispose();
  });
}

void bootstrap();
