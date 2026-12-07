import { SoundEngine } from './audio/SoundEngine.ts';
import { APP_VERSION, CONFIG } from './core/Config.ts';
import { EventBus } from './core/EventBus.ts';
import { GameState, type QualityPreset } from './core/GameState.ts';
import { ComboTracker } from './game/ComboTracker.ts';
import { JackpotSystem } from './game/JackpotSystem.ts';
import { SlotSystem } from './game/SlotSystem.ts';
import { CabinetColliders } from './physics/CabinetColliders.ts';
import { MedalPool } from './physics/MedalPool.ts';
import { PhysicsWorld } from './physics/PhysicsWorld.ts';
import { AssetRegistry } from './render/AssetRegistry.ts';
import { SceneManager } from './render/SceneManager.ts';
import { SaveManager, type PersistedSettings } from './storage/SaveManager.ts';
import { HudOverlay } from './ui/HudOverlay.ts';
import { TitleOverlay } from './ui/TitleOverlay.ts';
import { TouchControls, type DebugKey } from './ui/TouchControls.ts';

/**
 * PWA 用 Service Worker を登録する
 */
function registerServiceWorker(): void {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('Service Worker registration failed:', err);
      });
    });
  }
}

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
  const saveManager = new SaveManager();
  const hasExistingSave = saveManager.hasSavedData();
  const loadedSave = saveManager.load();
  saveManager.applyToGameState(loadedSave, gameState);

  const settings: PersistedSettings = { ...loadedSave.settings };

  const assetRegistry = new AssetRegistry();
  await assetRegistry.preloadAll();

  const sceneManager = new SceneManager(container, assetRegistry);
  const physicsWorld = await PhysicsWorld.create();
  const cabinetColliders = new CabinetColliders(physicsWorld);
  const soundEngine = new SoundEngine();
  const applyAudioSettingsToEngine = (): void => {
    soundEngine.setBgmVolume(settings.bgmVolume, false);
    soundEngine.setBgmEnabled(settings.bgmEnabled);
    soundEngine.setSeVolume(settings.seVolume, false);
    soundEngine.setSeEnabled(settings.seEnabled);
    soundEngine.setMuted(!settings.soundEnabled);
  };
  applyAudioSettingsToEngine();

  const getAudioUiPayload = () => ({
    muted: soundEngine.isMuted(),
    bgmEnabled: soundEngine.isBgmEnabled(),
    bgmVolume: soundEngine.getBgmVolume(),
    seEnabled: soundEngine.isSeEnabled(),
    seVolume: soundEngine.getSeVolume(),
  });

  const medalAssets = sceneManager.assets.createMedalAssets();
  const medalPool = new MedalPool(
    physicsWorld,
    sceneManager.scene,
    medalAssets.geometry,
    medalAssets.material,
    CONFIG.MEDAL.MAX_POOL_DESKTOP
  );
  medalPool.spawnInitialMedals();

  const comboTracker = new ComboTracker(eventBus);
  const slotSystem = new SlotSystem(eventBus, gameState, sceneManager.slotUnit);
  slotSystem.setReelTickHandler(() => soundEngine.playReelTick());

  const jackpotSystem = new JackpotSystem(
    physicsWorld,
    sceneManager.scene,
    sceneManager.assets,
    eventBus,
    gameState,
    sceneManager.rouletteUnit
  );
  jackpotSystem.spawnInitialBalls();

  const isMobileViewport = (): boolean => window.innerWidth < 768;

  const applyQuality = (quality: QualityPreset): void => {
    settings.quality = quality;
    const mobile = isMobileViewport();
    const useLow = quality === 'low' || (quality === 'auto' && mobile);
    medalPool.setSoftLimit(useLow ? CONFIG.MEDAL.MAX_POOL_MOBILE : CONFIG.MEDAL.MAX_POOL_DESKTOP);
    sceneManager.applyQualityPreset(quality, mobile);
  };

  let payoutRemaining = 0;
  let payoutTimerSec = 0;
  let payoutInterval: number = CONFIG.SLOT.PAYOUT_INTERVAL_SEC;
  let hopperToggle = false;
  let avalancheCamTimerSec = 0;

  let controls: TouchControls;
  let titleOverlay: TitleOverlay;
  let debugMode = false;
  let jpBgmActive = false;

  const syncBgmScene = (): void => {
    if (jpBgmActive) {
      soundEngine.setBgmScene('jackpot');
    } else if (gameState.feverMode) {
      soundEngine.setBgmScene('fever');
    } else {
      soundEngine.setBgmScene('normal');
    }
  };

  const triggerDebugAction = (key: DebugKey): void => {
    if (!debugMode) return;
    soundEngine.unlock();
    if (key === '1') {
      slotSystem.handleChuckerPass();
    } else if (key === '2') {
      slotSystem.forceDebugSpin('blackout_fever');
    } else if (key === '3') {
      slotSystem.forceDebugSpin('normal_win');
    } else if (key === '4') {
      jackpotSystem.spawnDebugEdgeBall();
      hud.spawnFloatingGain('ボール出現！');
    } else if (key === '5') {
      jackpotSystem.startRoulette(true);
    } else if (key === '6') {
      payoutRemaining = 0;
      gameState.pendingPayout = 0;
      gameState.credits = 0;
      eventBus.emit('credits:changed', { credits: 0, delta: 0 });
      saveManager.saveNow(gameState, settings);
    }
  };

  const hud = new HudOverlay(container, {
    onToggleMute: () => {
      soundEngine.unlock();
      const muted = soundEngine.toggleMute();
      settings.soundEnabled = !muted;
      hud.setAudioUiState(getAudioUiPayload());
      saveManager.saveNow(gameState, settings);
    },
    onToggleBgm: () => {
      soundEngine.unlock();
      const next = !soundEngine.isBgmEnabled();
      soundEngine.setBgmEnabled(next);
      settings.bgmEnabled = next;
      hud.setAudioUiState(getAudioUiPayload());
      saveManager.saveNow(gameState, settings);
    },
    onBgmVolumeChange: (vol) => {
      soundEngine.unlock();
      soundEngine.setBgmVolume(vol);
      settings.bgmVolume = soundEngine.getBgmVolume();
      settings.bgmEnabled = soundEngine.isBgmEnabled();
      hud.setAudioUiState(getAudioUiPayload());
      saveManager.scheduleSave(gameState, settings, 500);
    },
    onToggleSe: () => {
      soundEngine.unlock();
      const next = !soundEngine.isSeEnabled();
      soundEngine.setSeEnabled(next);
      settings.seEnabled = next;
      hud.setAudioUiState(getAudioUiPayload());
      saveManager.saveNow(gameState, settings);
    },
    onSeVolumeChange: (vol) => {
      soundEngine.unlock();
      soundEngine.setSeVolume(vol);
      settings.seVolume = soundEngine.getSeVolume();
      settings.seEnabled = soundEngine.isSeEnabled();
      settings.volume = settings.seVolume;
      hud.setAudioUiState(getAudioUiPayload());
      saveManager.scheduleSave(gameState, settings, 500);
    },
    onRecharge: () => {
      soundEngine.unlock();
      if (gameState.credits > 0) return;
      gameState.applyRecharge(CONFIG.GAME.RECHARGE_AMOUNT);
      soundEngine.playChucker();
      hud.showBanner(`無料リチャージ！ +${CONFIG.GAME.RECHARGE_AMOUNT}枚`, 'win', 1.4);
      saveManager.saveNow(gameState, settings);
    },
    onToggleAutoSwing: () => {
      soundEngine.unlock();
      settings.autoSwing = !settings.autoSwing;
      controls.setAutoSwing(settings.autoSwing);
      hud.setAutoUiState(settings.autoSwing, settings.autoDrop);
      saveManager.saveNow(gameState, settings);
    },
    onToggleAutoDrop: () => {
      soundEngine.unlock();
      settings.autoDrop = !settings.autoDrop;
      controls.setAutoDrop(settings.autoDrop);
      hud.setAutoUiState(settings.autoSwing, settings.autoDrop);
      saveManager.saveNow(gameState, settings);
    },
    onQualityChange: (quality) => {
      applyQuality(quality);
      hud.setQualityUiState(quality);
      saveManager.saveNow(gameState, settings);
    },
    onResetSave: () => {
      const fresh = saveManager.resetAll();
      saveManager.applyToGameState(fresh, gameState);
      Object.assign(settings, fresh.settings);
      jpBgmActive = false;
      soundEngine.setBgmDuckLevel(1.0);
      applyAudioSettingsToEngine();
      syncBgmScene();
      controls.setAutoSwing(settings.autoSwing);
      controls.setAutoDrop(settings.autoDrop);
      applyQuality(settings.quality);
      sceneManager.lighting.setFeverActive(gameState.feverMode);
      sceneManager.lighting.restoreBasePreset();
      hud.setAudioUiState(getAudioUiPayload());
      hud.setAutoUiState(settings.autoSwing, settings.autoDrop);
      hud.setQualityUiState(settings.quality);
      hud.syncModalData(gameState);
      titleOverlay.setContinueInfo(false, gameState.credits);
      hud.showBanner('データを初期化しました', 'reach', 1.2);
    },
    onModalToggle: (isOpen) => {
      controls.setInputBlocked(isOpen || titleOverlay.isVisible());
      if (isOpen) {
        hud.syncModalData(gameState);
        hud.setAudioCredit(soundEngine.getLoadedAudioCount(), CONFIG.AUDIO.CREDIT_TEXT);
      }
    },
    onToggleDebug: () => {
      toggleDebugMode();
    },
    onDebugKey: (key) => {
      triggerDebugAction(key);
    },
  });

  const toggleDebugMode = (): void => {
    debugMode = !debugMode;
    controls.setDebugEnabled(debugMode);
    hud.setDebugMode(debugMode);
    hud.showBanner(debugMode ? 'デバッグモード：ON' : 'デバッグモード：OFF', 'reach', 1.1);
  };

  controls = new TouchControls({
    target: sceneManager.renderer.domElement,
    onUserInteract: () => soundEngine.unlock(),
    onAimChange: (x) => {
      sceneManager.setShooterX(x);
      eventBus.emit('shooter:moved', { x });
    },
    onFire: (x) => {
      soundEngine.unlock();
      if (medalPool.getActiveCount() >= medalPool.getSoftLimit()) return;
      if (!gameState.trySpendCredit(x)) return;

      soundEngine.playInsert();
      jackpotSystem.checkInsertSpawn(gameState.totalInserted);
      saveManager.scheduleSave(gameState, settings);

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
    onDebugKey: (key) => {
      triggerDebugAction(key);
    },
    onToggleDebug: () => {
      toggleDebugMode();
    },
  });

  controls.setDebugEnabled(debugMode);
  controls.setAutoSwing(settings.autoSwing);
  controls.setAutoDrop(settings.autoDrop);
  applyQuality(settings.quality);

  hud.setDebugMode(debugMode);
  hud.setAudioUiState(getAudioUiPayload());
  hud.setAudioCredit(soundEngine.getLoadedAudioCount(), CONFIG.AUDIO.CREDIT_TEXT);
  soundEngine.setAssetsUpdatedHandler(() => {
    hud.setAudioCredit(soundEngine.getLoadedAudioCount(), CONFIG.AUDIO.CREDIT_TEXT);
  });
  hud.setAutoUiState(settings.autoSwing, settings.autoDrop);
  hud.setQualityUiState(settings.quality);
  sceneManager.lighting.setFeverActive(gameState.feverMode);
  sceneManager.lighting.restoreBasePreset();
  syncBgmScene();

  // チャッカー二重カウント防止用の通過済みハンドル＆クールダウン管理
  const passedChuckerHandles = new Set<number>();
  let lastChuckerMs = 0;

  // JackpotSystem コールバック接続
  jackpotSystem.setHandlers({
    onRouletteTick: () => soundEngine.playRouletteTick(),
    onBlackout: () => {
      sceneManager.lighting.setPreset('BLACKOUT');
      sceneManager.cameraDirector.setMode('BLACKOUT');
      hud.showBanner('ブラックアウト発生！', 'seven', 2.8);
      soundEngine.setBgmDuckLevel(0, true);
      soundEngine.playBlackout();
    },
    onPayout: (amount, isAvalanche) => {
      soundEngine.setBgmDuckLevel(1.0);
      sceneManager.lighting.setFeverActive(gameState.feverMode);
      sceneManager.lighting.setPreset('JACKPOT', isAvalanche ? 3.8 : 2.6);
      sceneManager.victoryParticles.burst(isAvalanche ? 110 : 60, isAvalanche);
      hud.triggerScreenFlash();
      soundEngine.playFanfare(isAvalanche);

      payoutInterval = isAvalanche
        ? CONFIG.JP.PAYOUT_INTERVAL_SEC
        : CONFIG.SLOT.PAYOUT_INTERVAL_SEC;
      payoutRemaining += amount;
      gameState.pendingPayout = payoutRemaining;

      if (isAvalanche) {
        jpBgmActive = true;
        sceneManager.cameraDirector.setMode('AVALANCHE');
        sceneManager.cameraDirector.triggerShake(0.14, 0.5);
        avalancheCamTimerSec = 3.8;
      } else {
        jpBgmActive = false;
        sceneManager.cameraDirector.setMode('PLAY');
      }
      syncBgmScene();
      saveManager.saveNow(gameState, settings);
    },
  });

  // イベントバス連携（演出・サウンド・HUD・セーブ）
  eventBus.on('slot:stockChanged', ({ stock }) => {
    hud.updateStock(stock);
  });

  eventBus.on('chucker:hit', ({ overflowBonus }) => {
    sceneManager.lighting.flashChucker();
    soundEngine.playChucker();
    if (overflowBonus > 0) {
      hud.spawnFloatingGain(`保留満タン +${overflowBonus}枚`);
    }
  });

  eventBus.on('slot:reelStop', ({ reelIndex }) => {
    soundEngine.playReelStop(reelIndex);
  });

  eventBus.on('slot:reach', ({ reachType }) => {
    if (jackpotSystem.isRouletteActive()) return;
    sceneManager.lighting.setPreset('REACH');
    soundEngine.playReach();
    if (reachType === 'sp_blackout') {
      hud.showBanner('激アツ！', 'seven', 0.8);
    } else if (reachType === 'long') {
      hud.showBanner('ロングリーチ！', 'reach', 1.5);
    } else {
      hud.showBanner('リーチ！', 'reach', 1.3);
    }
  });

  eventBus.on('slot:blackout', () => {
    if (jackpotSystem.isRouletteActive()) return;
    sceneManager.lighting.setPreset('BLACKOUT');
    sceneManager.cameraDirector.setMode('BLACKOUT');
    hud.showBanner('ブラックアウト発生！', 'seven', 2.8);
    soundEngine.setBgmDuckLevel(0, true);
    soundEngine.playBlackout();
  });

  eventBus.on('slot:win', ({ kind, payout, feverChangedTo, wasFever }) => {
    soundEngine.setBgmDuckLevel(1.0);
    sceneManager.lighting.setFeverActive(feverChangedTo);
    sceneManager.lighting.setPreset('JACKPOT', 2.8);
    sceneManager.victoryParticles.burst(kind === 'seven' ? 95 : 55, kind === 'seven');
    sceneManager.cameraDirector.triggerShake(0.07, 0.25);
    hud.triggerScreenFlash();
    soundEngine.playFanfare(kind === 'seven' || feverChangedTo);

    payoutInterval = CONFIG.SLOT.PAYOUT_INTERVAL_SEC;
    payoutRemaining += payout;
    gameState.pendingPayout = payoutRemaining;

    if (kind === 'seven') {
      hud.showBanner(`777 ジャックポットチャンス！ +${payout}枚`, 'seven', 2.6);
      jackpotSystem.startRoulette(false);
    } else {
      sceneManager.cameraDirector.setMode('PLAY');
      if (kind === 'odd') {
        const feverLabel = wasFever ? '確変継続！' : '確変突入！';
        hud.showBanner(`${feverLabel} +${payout}枚`, 'fever', 2.4);
      } else if (kind === 'ball') {
        hud.showBanner(`ボールボーナス！ +${payout}枚`, 'win', 2.1);
        jackpotSystem.spawnFromTop();
      } else {
        hud.showBanner(`大当たり！ +${payout}枚`, 'win', 2.0);
      }
    }

    syncBgmScene();
    saveManager.scheduleSave(gameState, settings, 1200);
  });

  eventBus.on('slot:lose', () => {
    soundEngine.setBgmDuckLevel(1.0);
    if (!jackpotSystem.isRouletteActive()) {
      sceneManager.lighting.restoreBasePreset();
      sceneManager.cameraDirector.setMode(titleOverlay.isVisible() ? 'TITLE' : 'PLAY');
      syncBgmScene();
    }
  });

  eventBus.on('fever:changed', ({ active }) => {
    sceneManager.lighting.setFeverActive(active);
    syncBgmScene();
  });

  eventBus.on('ball:won', ({ step, bonus, triggerJp }) => {
    soundEngine.playBallWon();
    hud.spawnFloatingGain(`ボール +${bonus}枚`);
    if (!triggerJp) {
      hud.showBanner(`ボール獲得！（${step}/${CONFIG.BALL.STEPS_FOR_JP}）`, 'reach', 1.6);
    }
    saveManager.saveNow(gameState, settings);
  });

  eventBus.on('jp:start', () => {
    sceneManager.cameraDirector.setMode('ROULETTE');
    sceneManager.lighting.setPreset('ROULETTE');
    // ルーレット回転中は直前 BGM を維持し、ピン弾き音が聴きやすいようわずかに絞る
    soundEngine.setBgmDuckLevel(0.65);
    hud.showBanner('ジャックポットチャンス！', 'seven', 2.2);
  });

  eventBus.on('jp:result', ({ kind, amount }) => {
    const isGrand = kind === 'GRAND_JP';
    const style = isGrand ? 'seven' : kind === 'FEVER_40' ? 'fever' : 'win';
    let text = `${amount}枚獲得！`;
    if (kind === 'GRAND_JP') {
      text = `ジャックポット獲得！ +${amount}枚`;
    } else if (kind === 'MINI_JP') {
      text = `ミニジャックポット獲得！ +${amount}枚`;
    } else if (kind === 'FEVER_40') {
      text = `確変突入！ +${amount}枚`;
    }
    hud.showBanner(text, style, 3.2);
  });

  eventBus.on('combo:updated', ({ count, milestoneLabel }) => {
    if (count > gameState.maxCombo) {
      gameState.maxCombo = count;
    }
    hud.updateCombo(count, milestoneLabel);
  });

  titleOverlay = new TitleOverlay(container, {
    onStart: () => {
      soundEngine.unlock();
      soundEngine.playChucker();
      titleOverlay.hide();
      hud.setGameplayHudVisible(true);
      sceneManager.cameraDirector.setMode('PLAY');
      gameState.setPhase('PLAYING');
      controls.setInputBlocked(false);
      syncBgmScene();
    },
    onOpenSettings: () => {
      hud.openSettingsModal();
    },
    isSettingsOpen: () => hud.isModalOpen(),
  });
  titleOverlay.setContinueInfo(hasExistingSave, gameState.credits);

  // 起動時はタイトル画面（背景3D筐体稼働＆デモカメラ）から開始
  gameState.activeMedals = medalPool.getActiveCount();
  gameState.setPhase('TITLE');
  sceneManager.cameraDirector.setMode('TITLE');
  hud.setGameplayHudVisible(false);
  controls.setInputBlocked(true);
  hud.update(gameState, 60, 0, false);

  console.info(
    `3D コインプッシャー ver ${APP_VERSION} 初期化完了 (初期メダル ${gameState.activeMedals} 枚)`
  );

  let lastTimeMs = performance.now();
  let physicsElapsedSec = 0;
  let latestPusherZ = CONFIG.PUSHER.BASE_FRONT_Z - CONFIG.PUSHER.DEPTH / 2;

  let fpsAccumulator = 0;
  let fpsFrames = 0;
  let currentFps = 60;

  let rafId = 0;
  const tick = (nowMs: number): void => {
    const dtSec = Math.min((nowMs - lastTimeMs) / 1000, CONFIG.PHYSICS.MAX_FRAME_DELTA);
    lastTimeMs = nowMs;

    controls.update(dtSec, nowMs);
    if (!jackpotSystem.isRouletteActive()) {
      slotSystem.update(dtSec);
    }
    jackpotSystem.update(dtSec);
    comboTracker.update(dtSec);
    sceneManager.lighting.update(dtSec);
    sceneManager.victoryParticles.update(dtSec);

    if (avalancheCamTimerSec > 0) {
      avalancheCamTimerSec -= dtSec;
      if (avalancheCamTimerSec <= 0 && !jackpotSystem.isRouletteActive()) {
        sceneManager.cameraDirector.setMode('PLAY');
        if (gameState.phase === 'JP_PAYOUT') {
          gameState.setPhase('PLAYING');
        }
      }
    }
    if (
      jpBgmActive &&
      payoutRemaining <= 0 &&
      avalancheCamTimerSec <= 0 &&
      !jackpotSystem.isRouletteActive()
    ) {
      jpBgmActive = false;
      syncBgmScene();
    }
    sceneManager.cameraDirector.update(dtSec);

    // ルーレット演出完了後に上部左右ホッパーから大量メダルを分散放出（上限到達時は直接加算）
    if (payoutRemaining > 0 && !jackpotSystem.isRouletteActive()) {
      payoutTimerSec += dtSec;
      while (payoutRemaining > 0 && payoutTimerSec >= payoutInterval) {
        payoutTimerSec -= payoutInterval;
        hopperToggle = !hopperToggle;
        const side = hopperToggle ? 1 : -1;
        const spawnX = side * CONFIG.SLOT.HOPPER_X_OFFSET + (Math.random() - 0.5) * 0.56;
        const spawnY = CONFIG.SLOT.HOPPER_Y + (Math.random() - 0.5) * 0.16;
        const spawnZ = CONFIG.SLOT.HOPPER_Z + (Math.random() - 0.5) * 0.28;

        const spawned = medalPool.spawnMedal({
          x: spawnX,
          y: spawnY,
          z: spawnZ,
          rot: VERTICAL_MEDAL_ROT,
          linvel: {
            x: -side * (0.2 + Math.random() * 0.4),
            y: -2.8 - Math.random() * 0.8,
            z: 0.15 + Math.random() * 0.35,
          },
          angvel: { x: 0, y: (Math.random() - 0.5) * 3.5, z: (Math.random() - 0.5) * 5.0 },
        });

        if (!spawned) {
          gameState.recordWin(1);
        }
        payoutRemaining -= 1;
        gameState.pendingPayout = payoutRemaining;
        eventBus.emit('payout:spawn', { remaining: payoutRemaining });
      }
    }

    const { zoneHits, clinkCount } = physicsWorld.step(dtSec, (fixedDt) => {
      physicsElapsedSec += fixedDt;
      latestPusherZ = cabinetColliders.updatePusher(physicsElapsedSec);
    });

    sceneManager.setPusherZ(latestPusherZ);

    if (clinkCount > 0 && physicsElapsedSec > CONFIG.AUDIO.STARTUP_MUTE_SEC) {
      soundEngine.playMedalClink();
    }

    for (const hit of zoneHits) {
      // まず特殊ボールへの接触か判定
      if (jackpotSystem.handleZoneHit(hit.targetColliderHandle, hit.zone)) {
        continue;
      }

      if (hit.zone === 'chucker') {
        if (!medalPool.hasCollider(hit.targetColliderHandle)) continue;
        if (passedChuckerHandles.has(hit.targetColliderHandle)) continue;
        if (nowMs - lastChuckerMs < CONFIG.CHUCKER.COOLDOWN_MS) continue;

        passedChuckerHandles.add(hit.targetColliderHandle);
        lastChuckerMs = nowMs;
        slotSystem.handleChuckerPass();
        continue;
      }

      if (!medalPool.despawnByColliderHandle(hit.targetColliderHandle)) {
        continue;
      }
      passedChuckerHandles.delete(hit.targetColliderHandle);

      if (hit.zone === 'win') {
        gameState.recordWin(1);
        const combo = comboTracker.recordHit();
        soundEngine.playWin(combo);
        hud.spawnFloatingGain('+1');
        saveManager.scheduleSave(gameState, settings);
      } else {
        gameState.recordLost();
      }
    }

    medalPool.resolveUpperStuckMedals(dtSec);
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
    hud.update(gameState, currentFps, dtSec, jackpotSystem.isRouletteActive());

    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  const handleEmergencySave = (): void => {
    saveManager.saveNow(gameState, settings);
  };
  const handleBackgroundSuspend = (): void => {
    handleEmergencySave();
    soundEngine.suspendForBackground();
  };
  const handleForegroundResume = (): void => {
    if (!document.hidden) {
      soundEngine.resumeFromBackground();
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      handleBackgroundSuspend();
    } else {
      handleForegroundResume();
    }
  });
  window.addEventListener('pagehide', handleBackgroundSuspend);
  window.addEventListener('blur', () => soundEngine.suspendForBackground());
  window.addEventListener('focus', handleForegroundResume);
  window.addEventListener('pageshow', handleForegroundResume);

  window.addEventListener('beforeunload', () => {
    handleEmergencySave();
    cancelAnimationFrame(rafId);
    controls.dispose();
    titleOverlay.dispose();
    hud.dispose();
    soundEngine.dispose();
    sceneManager.dispose();
    physicsWorld.dispose();
  });
}

registerServiceWorker();
void bootstrap();
