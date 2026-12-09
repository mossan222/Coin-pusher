import { SoundEngine } from './audio/SoundEngine.ts';
import {
  APP_VERSION,
  BET_MULTIPLIERS,
  CONFIG,
  computeUpgradeEffects,
  type BetMultiplier,
  type DaipanPower,
} from './core/Config.ts';
import { EventBus } from './core/EventBus.ts';
import { GameState, type FreeModeSnapshot, type QualityPreset } from './core/GameState.ts';
import { HapticsManager } from './core/HapticsManager.ts';
import { ChallengeManager, type ChallengeEndReason } from './game/ChallengeManager.ts';
import { ComboTracker } from './game/ComboTracker.ts';
import { FirstPersonArmsController } from './game/FirstPersonArmsController.ts';
import { JackpotSystem } from './game/JackpotSystem.ts';
import { SlotSystem } from './game/SlotSystem.ts';
import { CabinetColliders } from './physics/CabinetColliders.ts';
import { MedalPool } from './physics/MedalPool.ts';
import { PhysicsWorld } from './physics/PhysicsWorld.ts';
import { AssetRegistry } from './render/AssetRegistry.ts';
import { SceneManager } from './render/SceneManager.ts';
import { SaveManager, type PersistedSettings } from './storage/SaveManager.ts';
import { ChallengeResultModal } from './ui/ChallengeResultModal.ts';
import { HelpModal } from './ui/HelpModal.ts';
import { HudOverlay, type DebugV2Action } from './ui/HudOverlay.ts';
import { JpCourseModal } from './ui/JpCourseModal.ts';
import { ShopModal } from './ui/ShopModal.ts';
import { TitleOverlay } from './ui/TitleOverlay.ts';
import { TouchControls, type DebugKey } from './ui/TouchControls.ts';
import { TutorialOverlay } from './ui/TutorialOverlay.ts';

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
  const applyAllUpgrades = (): void => {
    cabinetColliders.applyUpgrades(gameState.upgrades);
    sceneManager.applyUpgrades(gameState.upgrades);
  };
  applyAllUpgrades();
  const soundEngine = new SoundEngine();
  const haptics = new HapticsManager(settings.shakeAndVibrateEnabled);
  sceneManager.cameraDirector.setShakeEnabled(settings.shakeAndVibrateEnabled);
  sceneManager.cameraDirector.setEffectCameraEnabled(settings.effectCameraEnabled);
  const fpArmsController = new FirstPersonArmsController(
    sceneManager.fpArmsAnchor,
    sceneManager.fpArms
  );
  fpArmsController.setEnabled(settings.firstPersonArmsEnabled);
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
  let slotReachReleaseTimerSec = 0;
  let slotReachFastReturn = false;
  let blackoutRumbleHapticFired = false;

  // v2.2.0 盤面ギミック・物理スキル状態
  let guardRemainSec = 0;
  let guardShutterProgress = 0;
  let latestShutterY = -0.60;
  let tiltHeat = 0;
  let tiltCooldownSec = 0;
  let tiltPenaltySec = 0;
  let leftTargetHits = 0;
  let rightTargetHits = 0;
  let leftBuffSec = 0;
  let rightBuffSec = 0;
  let winFractionBuffer = 0;
  let lastLeftTargetMs = 0;
  let lastRightTargetMs = 0;
  const hitLeftTargetHandles = new Set<number>();
  const hitRightTargetHandles = new Set<number>();
  // チャッカー二重カウント防止用の通過済みハンドル＆クールダウン管理
  const passedChuckerHandles = new Set<number>();
  let lastChuckerMs = 0;

  const challengeManager = new ChallengeManager();
  let freeSnapshot: FreeModeSnapshot = gameState.captureFreeSnapshot();

  let controls: TouchControls;
  let titleOverlay: TitleOverlay;
  let helpModal: HelpModal;
  let tutorialOverlay: TutorialOverlay;
  let shopModal: ShopModal;
  let jpCourseModal: JpCourseModal;
  let challengeResultModal: ChallengeResultModal;
  let debugMode = false;
  let jpBgmActive = false;

  const syncInputBlockState = (): void => {
    const blocked =
      titleOverlay.isVisible() ||
      hud.isModalOpen() ||
      helpModal.isOpen() ||
      tutorialOverlay.isActive() ||
      shopModal.isOpen() ||
      jpCourseModal.isOpen() ||
      challengeResultModal.isOpen();
    controls.setInputBlocked(blocked);
  };

  const resetRuntimeSessionState = (): void => {
    payoutRemaining = 0;
    payoutTimerSec = 0;
    avalancheCamTimerSec = 0;
    slotReachReleaseTimerSec = 0;
    slotReachFastReturn = false;
    blackoutRumbleHapticFired = false;
    guardRemainSec = 0;
    guardShutterProgress = 0;
    latestShutterY = -0.60;
    tiltHeat = 0;
    tiltCooldownSec = 0;
    tiltPenaltySec = 0;
    leftTargetHits = 0;
    rightTargetHits = 0;
    leftBuffSec = 0;
    rightBuffSec = 0;
    winFractionBuffer = 0;
    fpArmsController.setTiltPenaltyActive(false);
    lastLeftTargetMs = 0;
    lastRightTargetMs = 0;
    hitLeftTargetHandles.clear();
    hitRightTargetHandles.clear();
    passedChuckerHandles.clear();
    lastChuckerMs = 0;
    jpBgmActive = false;

    comboTracker.reset();
    slotSystem.resetAll();
    jpCourseModal.close();
    shopModal.close();
    sceneManager.cameraDirector.clearClaim('blackout');
    sceneManager.cameraDirector.clearClaim('roulette');
    sceneManager.cameraDirector.clearClaim('avalanche');
    sceneManager.cameraDirector.clearClaim('slot');
    sceneManager.cameraDirector.clearAllShakes();
    sceneManager.lighting.setFeverActive(false);
    sceneManager.lighting.restoreBasePreset();
    soundEngine.setBgmDuckLevel(1.0);
  };

  const enqueuePayout = (amount: number, interval: number): void => {
    if (amount <= 0) return;
    payoutInterval = interval;
    const maxPhysical = isMobileViewport()
      ? CONFIG.JP.HOPPER_MAX_PHYSICAL_MOBILE
      : CONFIG.JP.HOPPER_MAX_PHYSICAL_DESKTOP;
    const availableCap = Math.max(0, maxPhysical - payoutRemaining);
    const physicalAdd = Math.min(amount, availableCap);
    const directAdd = amount - physicalAdd;

    if (physicalAdd > 0) {
      payoutRemaining += physicalAdd;
      gameState.pendingPayout = payoutRemaining;
    }
    if (directAdd > 0) {
      gameState.recordWin(directAdd);
      hud.spawnFloatingGain(`+${directAdd}枚 (直接加算)`);
    }
  };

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
    if (gameState.activeMode === 'challenge') {
      hud.spawnFloatingGain('チャレンジ中はデバッグ無効');
      return;
    }
    soundEngine.unlock();
    if (key === '1') {
      slotSystem.handleChuckerPass(gameState.betMultiplier);
    } else if (key === '2') {
      slotSystem.forceDebugSpin('blackout_fever');
    } else if (key === '3') {
      slotSystem.forceDebugSpin('normal_win');
    } else if (key === '4') {
      jackpotSystem.spawnDebugEdgeBall();
      hud.spawnFloatingGain('ボール出現！');
    } else if (key === '5') {
      jackpotSystem.startRoulette('mini');
    } else if (key === '6') {
      jackpotSystem.startRoulette('mini_upgrade');
    } else if (key === '7') {
      jackpotSystem.startRoulette('grand');
    } else if (key === '8') {
      const testKind = slotSystem.forceDebugReachTest();
      hud.spawnFloatingGain(
        testKind === 'long' ? '強リーチカメラテスト' : '通常リーチカメラテスト'
      );
    } else if (key === '9') {
      hud.closeSettingsModal();
      helpModal.close();
      tutorialOverlay.start(true);
    } else if (key === '0') {
      payoutRemaining = 0;
      gameState.pendingPayout = 0;
      gameState.credits = 0;
      eventBus.emit('credits:changed', { credits: 0, delta: 0 });
      saveManager.saveNow(gameState, settings);
    }
  };

  const ensureAffordableBet = (): void => {
    if (gameState.credits >= gameState.betMultiplier || gameState.credits <= 0) return;
    const fallbackBet: BetMultiplier = gameState.credits >= 3 ? 3 : 1;
    if (fallbackBet !== gameState.betMultiplier) {
      gameState.setBetMultiplier(fallbackBet);
      hud.setBetUiState(fallbackBet);
    }
  };

  const cycleBetMultiplier = (): void => {
    soundEngine.unlock();
    const idx = BET_MULTIPLIERS.indexOf(gameState.betMultiplier);
    let next = BET_MULTIPLIERS[(idx + 1) % BET_MULTIPLIERS.length];
    if (gameState.credits > 0 && next > gameState.credits) {
      next = gameState.credits >= 3 ? 3 : 1;
    }
    gameState.setBetMultiplier(next);
    hud.setBetUiState(next);
    soundEngine.playChucker();
  };

  const addGuardGauge = (delta: number): void => {
    if (guardRemainSec > 0) return;
    gameState.guardGauge = Math.min(100, gameState.guardGauge + delta);
  };

  const triggerGuardSkill = (): void => {
    soundEngine.unlock();
    if (tiltPenaltySec > 0 || guardRemainSec > 0 || gameState.guardGauge < 100) return;
    const effects = computeUpgradeEffects(gameState.upgrades);
    gameState.guardGauge = 0;
    guardRemainSec = effects.guardDurationSec;
    soundEngine.playGuardActivate();
    haptics.vibrate('guardActivate');
    hud.showBanner('🛡️ ガターガード発動！', 'reach', 1.4);
  };

  const applyTiltHeatAndCheckPenalty = (deltaHeat: number): void => {
    tiltHeat = Math.min(100, tiltHeat + deltaHeat);
    if (tiltHeat >= 100) {
      tiltHeat = 100;
      tiltPenaltySec = CONFIG.SKILLS.TILT_PENALTY_SEC;
      hud.triggerScreenFlash('red');
      sceneManager.lighting.setPreset('TILT');
      soundEngine.playTiltAlarm();
      haptics.vibrate('tiltPenalty');
      fpArmsController.setTiltPenaltyActive(true);
      hud.showBanner('⚠️ 台パン禁止！ TILT発生（6s）', 'seven', 2.6);
    }
  };

  const executeDaipanImpact = (power: DaipanPower): void => {
    const effects = computeUpgradeEffects(gameState.upgrades);
    medalPool.applyTiltImpulse(power);
    jackpotSystem.applyTiltImpulseToBalls(power);
    if (power === 'heavy') {
      sceneManager.cameraDirector.triggerCameraShake(0.19, 380, { exponent: 1.8 });
      haptics.vibrate('daipanHeavy');
    } else {
      sceneManager.cameraDirector.triggerCameraShake(0.12, 280);
      haptics.vibrate('daipanLight');
    }
    soundEngine.playDaipan(power);
    const impactX = controls.getAimX() * 0.45;
    sceneManager.triggerDaipanShockwave(impactX, power);
    sceneManager.victoryParticles.burstDaipanSpark(impactX, 0.14, 1.06, power);

    const heatAdd = power === 'heavy' ? effects.tiltHeatHeavy : effects.tiltHeatLight;
    applyTiltHeatAndCheckPenalty(heatAdd);
  };

  const triggerDaipanSkill = (
    power: DaipanPower,
    options?: { debugHeatBoost?: number; ignoreCooldown?: boolean }
  ): void => {
    soundEngine.unlock();
    if (tiltPenaltySec > 0) return;

    if (options?.debugHeatBoost !== undefined) {
      applyTiltHeatAndCheckPenalty(options.debugHeatBoost);
      return;
    }

    if (!options?.ignoreCooldown && tiltCooldownSec > 0) return;
    tiltCooldownSec = CONFIG.SKILLS.TILT_COOLDOWN_SEC;
    fpArmsController.triggerDaipan(power);
  };

  const triggerTargetHit = (side: 'left' | 'right', instant = false): void => {
    addGuardGauge(CONFIG.SKILLS.GUARD_FROM_TARGET);
    if (side === 'left') {
      leftTargetHits = instant ? CONFIG.TARGETS.HITS_FOR_BUFF : leftTargetHits + 1;
      soundEngine.playTargetHit(leftTargetHits);
      if (leftTargetHits >= CONFIG.TARGETS.HITS_FOR_BUFF) {
        leftTargetHits = 0;
        leftBuffSec = Math.min(
          CONFIG.TARGETS.BUFF_MAX_DURATION_SEC,
          leftBuffSec + CONFIG.TARGETS.BUFF_DURATION_SEC
        );
        soundEngine.playBallWon();
        hud.showBanner('↔️ ワイドプッシュ発動！', 'win', 1.5);
      } else {
        hud.spawnFloatingGain(`左的 ${leftTargetHits}/${CONFIG.TARGETS.HITS_FOR_BUFF}`);
      }
    } else {
      rightTargetHits = instant ? CONFIG.TARGETS.HITS_FOR_BUFF : rightTargetHits + 1;
      soundEngine.playTargetHit(rightTargetHits);
      if (rightTargetHits >= CONFIG.TARGETS.HITS_FOR_BUFF) {
        rightTargetHits = 0;
        rightBuffSec = Math.min(
          CONFIG.TARGETS.BUFF_MAX_DURATION_SEC,
          rightBuffSec + CONFIG.TARGETS.BUFF_DURATION_SEC
        );
        soundEngine.playBallWon();
        hud.showBanner(`💰 獲得${CONFIG.TARGETS.COIN_BOOST_MULTIPLIER}倍発動！`, 'win', 1.5);
      } else {
        hud.spawnFloatingGain(`右的 ${rightTargetHits}/${CONFIG.TARGETS.HITS_FOR_BUFF}`);
      }
    }
  };

  const fireNormalMedal = (x: number, isAuto: boolean, forceJust = false): void => {
    soundEngine.unlock();
    if (tiltPenaltySec > 0) return;
    if (medalPool.getActiveCount() >= medalPool.getSoftLimit()) return;
    ensureAffordableBet();
    const bet = gameState.betMultiplier;
    const isJust = forceJust || (!isAuto && cabinetColliders.isJustTimingWindow());
    if (!gameState.trySpendCredits(bet, x, false, isJust)) return;

    soundEngine.playInsert();
    if (isJust) {
      soundEngine.playJustInsert();
      addGuardGauge(computeUpgradeEffects(gameState.upgrades).guardFromJust);
      hud.spawnFloatingGain('JUST!');
    }
    jackpotSystem.checkInsertSpawn(gameState.totalInserted);
    saveManager.scheduleSave(gameState, settings);

    const spreadScale = isJust ? 0.3 : 1.0;
    const jitterX = (Math.random() - 0.5) * 0.03 * spreadScale;
    const spinZ = (Math.random() - 0.5) * 3.0 * spreadScale;
    const spinY = (Math.random() - 0.5) * 2.0 * spreadScale;

    medalPool.spawnMedal({
      x: x + jitterX,
      y: CONFIG.CABINET.SHOOTER_Y,
      z: CONFIG.CABINET.SHOOTER_Z,
      rot: VERTICAL_MEDAL_ROT,
      linvel: { x: 0, y: -1.6, z: 0 },
      angvel: { x: 0, y: spinY, z: spinZ },
      betValue: bet,
      isHeavy: false,
    });
    fpArmsController.triggerNormalDrop(isAuto);
  };

  const fireHeavyMedal = (x: number, freeDebug = false): void => {
    soundEngine.unlock();
    if (tiltPenaltySec > 0) return;
    if (medalPool.getActiveCount() >= medalPool.getSoftLimit()) return;
    ensureAffordableBet();
    const bet = gameState.betMultiplier;
    const cost = bet * CONFIG.MEDAL.HEAVY_COST_MULTIPLIER;

    if (!freeDebug && gameState.credits < cost) {
      fireNormalMedal(x, false);
      return;
    }

    const isJust = !freeDebug && cabinetColliders.isJustTimingWindow();
    if (!freeDebug && !gameState.trySpendCredits(cost, x, true, isJust)) {
      return;
    }

    soundEngine.playHeavyInsert();
    if (isJust) {
      soundEngine.playJustInsert();
      addGuardGauge(computeUpgradeEffects(gameState.upgrades).guardFromJust);
      hud.spawnFloatingGain('JUST! ヘビー!');
    } else if (freeDebug) {
      hud.spawnFloatingGain('ヘビー投入!');
    }

    if (!freeDebug) {
      jackpotSystem.checkInsertSpawn(gameState.totalInserted);
      saveManager.scheduleSave(gameState, settings);
    }

    const spreadScale = isJust ? 0.3 : 1.0;
    medalPool.spawnMedal({
      x: x + (Math.random() - 0.5) * 0.02 * spreadScale,
      y: CONFIG.CABINET.SHOOTER_Y,
      z: CONFIG.CABINET.SHOOTER_Z,
      rot: VERTICAL_MEDAL_ROT,
      linvel: { x: 0, y: -2.2, z: 0 },
      angvel: {
        x: 0,
        y: (Math.random() - 0.5) * 1.4 * spreadScale,
        z: (Math.random() - 0.5) * 1.8 * spreadScale,
      },
      betValue: bet,
      isHeavy: true,
    });
    fpArmsController.triggerHeavyDrop();
  };

  const triggerDebugV2Action = (action: DebugV2Action): void => {
    if (!debugMode) return;
    soundEngine.unlock();
    if (action === 'challenge_10s') {
      if (gameState.activeMode === 'challenge' && challengeManager.isActive()) {
        challengeManager.setDebugRemainingSec(10);
        hud.spawnFloatingGain('残10秒へジャンプ!');
      } else {
        hud.spawnFloatingGain('チャレンジ中のみ有効');
      }
      return;
    }
    if (gameState.activeMode === 'challenge') {
      hud.spawnFloatingGain('チャレンジ中はデバッグ無効');
      return;
    }
    if (action === 'heavy') {
      fireHeavyMedal(controls.getAimX(), true);
    } else if (action === 'stock_upgrade') {
      const upgraded = slotSystem.forceDebugStockUpgrade();
      if (!upgraded) {
        hud.spawnFloatingGain('保留ALL金/虹!');
      }
    } else if (action === 'just') {
      fireNormalMedal(controls.getAimX(), false, true);
    } else if (action === 'bet') {
      cycleBetMultiplier();
    } else if (action === 'guard_full') {
      guardRemainSec = 0;
      gameState.guardGauge = 100;
      hud.spawnFloatingGain('ガードゲージ 100%!');
    } else if (action === 'ball_red') {
      jackpotSystem.spawnDebugBallOfType('red');
      hud.spawnFloatingGain('赤ボール出現!');
    } else if (action === 'ball_blue') {
      jackpotSystem.spawnDebugBallOfType('blue');
      hud.spawnFloatingGain('青ボール出現!');
    } else if (action === 'ball_bomb') {
      jackpotSystem.spawnDebugBallOfType('bomb');
      hud.spawnFloatingGain('ボムボール出現!');
    } else if (action === 'tilt_heat') {
      triggerDaipanSkill('light', { debugHeatBoost: 40 });
    } else if (action === 'daipan_light') {
      triggerDaipanSkill('light', { ignoreCooldown: true });
    } else if (action === 'daipan_heavy') {
      triggerDaipanSkill('heavy', { ignoreCooldown: true });
    } else if (action === 'target_left') {
      triggerTargetHit('left', true);
    } else if (action === 'target_right') {
      triggerTargetHit('right', true);
    } else if (action === 'jp_course') {
      jackpotSystem.openCourseSelect();
    } else if (action === 'add_credits') {
      gameState.addDebugCredits(5000);
      saveManager.saveNow(gameState, settings);
      shopModal.sync(gameState);
      hud.spawnFloatingGain('+5,000枚 (強化資金)');
    } else if (action === 'toggle_arms') {
      settings.firstPersonArmsEnabled = !settings.firstPersonArmsEnabled;
      fpArmsController.setEnabled(settings.firstPersonArmsEnabled);
      hud.setEffectUiState(
        settings.shakeAndVibrateEnabled,
        settings.effectCameraEnabled,
        settings.firstPersonArmsEnabled
      );
      saveManager.saveNow(gameState, settings);
      hud.spawnFloatingGain(
        `一人称アーム：${settings.firstPersonArmsEnabled ? 'ON' : 'OFF'}`
      );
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
      if (gameState.activeMode !== 'free' || gameState.credits > 0) return;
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
    onCycleBet: () => {
      cycleBetMultiplier();
    },
    onTriggerDaipan: (power) => {
      triggerDaipanSkill(power);
    },
    onTriggerGuard: () => {
      triggerGuardSkill();
    },
    onManualFireSingle: () => {
      fireNormalMedal(controls.getAimX(), false);
    },
    onFireHeavyButton: () => {
      fireHeavyMedal(controls.getAimX(), false);
    },
    onQualityChange: (quality) => {
      applyQuality(quality);
      hud.setQualityUiState(quality);
      saveManager.saveNow(gameState, settings);
    },
    onToggleShakeVibrate: () => {
      settings.shakeAndVibrateEnabled = !settings.shakeAndVibrateEnabled;
      haptics.setEnabled(settings.shakeAndVibrateEnabled);
      sceneManager.cameraDirector.setShakeEnabled(settings.shakeAndVibrateEnabled);
      hud.setEffectUiState(
        settings.shakeAndVibrateEnabled,
        settings.effectCameraEnabled,
        settings.firstPersonArmsEnabled
      );
      saveManager.saveNow(gameState, settings);
    },
    onToggleEffectCamera: () => {
      settings.effectCameraEnabled = !settings.effectCameraEnabled;
      sceneManager.cameraDirector.setEffectCameraEnabled(settings.effectCameraEnabled);
      hud.setEffectUiState(
        settings.shakeAndVibrateEnabled,
        settings.effectCameraEnabled,
        settings.firstPersonArmsEnabled
      );
      hud.spawnFloatingGain(
        settings.effectCameraEnabled ? '📷 カメラ：オート' : '📷 カメラ：固定'
      );
      saveManager.saveNow(gameState, settings);
    },
    onToggleFirstPersonArms: () => {
      settings.firstPersonArmsEnabled = !settings.firstPersonArmsEnabled;
      fpArmsController.setEnabled(settings.firstPersonArmsEnabled);
      hud.setEffectUiState(
        settings.shakeAndVibrateEnabled,
        settings.effectCameraEnabled,
        settings.firstPersonArmsEnabled
      );
      saveManager.saveNow(gameState, settings);
    },
    onResetSave: () => {
      const fresh = saveManager.resetAll();
      challengeManager.stop();
      challengeResultModal.close();
      gameState.activeMode = 'free';
      saveManager.applyToGameState(fresh, gameState);
      hud.setModeUi('free');
      hud.setChallengeTimer(null);
      Object.assign(settings, fresh.settings);
      jpBgmActive = false;
      soundEngine.setBgmDuckLevel(1.0);
      applyAudioSettingsToEngine();
      syncBgmScene();
      controls.setAutoSwing(settings.autoSwing);
      controls.setAutoDrop(settings.autoDrop);
      applyQuality(settings.quality);
      haptics.setEnabled(settings.shakeAndVibrateEnabled);
      sceneManager.cameraDirector.setShakeEnabled(settings.shakeAndVibrateEnabled);
      sceneManager.cameraDirector.setEffectCameraEnabled(settings.effectCameraEnabled);
      fpArmsController.setEnabled(settings.firstPersonArmsEnabled);
      sceneManager.cameraDirector.clearAllShakes();
      sceneManager.lighting.setFeverActive(gameState.feverMode);
      sceneManager.lighting.restoreBasePreset();
      hud.setAudioUiState(getAudioUiPayload());
      hud.setAutoUiState(settings.autoSwing, settings.autoDrop);
      hud.setQualityUiState(settings.quality);
      hud.setEffectUiState(
        settings.shakeAndVibrateEnabled,
        settings.effectCameraEnabled,
        settings.firstPersonArmsEnabled
      );
      gameState.setBetMultiplier(1);
      hud.setBetUiState(1);
      gameState.guardGauge = 0;
      guardRemainSec = 0;
      guardShutterProgress = 0;
      tiltHeat = 0;
      tiltCooldownSec = 0;
      tiltPenaltySec = 0;
      leftTargetHits = 0;
      rightTargetHits = 0;
      leftBuffSec = 0;
      rightBuffSec = 0;
      winFractionBuffer = 0;
      fpArmsController.setTiltPenaltyActive(false);
      slotSystem.resetBlueBuff();
      applyAllUpgrades();
      freeSnapshot = gameState.captureFreeSnapshot();
      shopModal.sync(gameState);
      hud.syncModalData(gameState);
      titleOverlay.setContinueInfo(false, gameState.credits);
      titleOverlay.setChallengeRecord(gameState.challengeRecord);
      hud.showBanner('データを初期化しました', 'reach', 1.2);
    },
    onModalToggle: (isOpen) => {
      syncInputBlockState();
      if (isOpen) {
        hud.syncModalData(gameState);
        hud.setAudioCredit(soundEngine.getLoadedAudioCount(), CONFIG.AUDIO.CREDIT_TEXT);
      }
    },
    onOpenShop: () => {
      if (gameState.activeMode !== 'free') return;
      soundEngine.unlock();
      helpModal.close();
      hud.closeSettingsModal();
      shopModal.open(gameState);
    },
    onOpenHelp: () => {
      helpModal.open('controls');
    },
    onReplayTutorial: () => {
      helpModal.close();
      if (titleOverlay.isVisible()) {
        startFreeMode();
      }
      tutorialOverlay.start(true);
    },
    onReturnToTitle: () => {
      returnToTitle();
    },
    onToggleDebug: () => {
      toggleDebugMode();
    },
    onDebugKey: (key) => {
      triggerDebugAction(key);
    },
    onDebugV2Action: (action) => {
      triggerDebugV2Action(action);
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
    onFire: (x, isAuto) => {
      fireNormalMedal(x, isAuto);
    },
    onFireHeavy: (x) => {
      fireHeavyMedal(x, false);
    },
    onCycleBet: () => {
      cycleBetMultiplier();
    },
    onTriggerDaipan: (power) => {
      triggerDaipanSkill(power);
    },
    onDaipanChargeProgress: (ratio) => {
      hud.setDaipanChargeProgress(ratio);
    },
    onTriggerGuard: () => {
      triggerGuardSkill();
    },
    onChargeProgress: (ratio) => {
      hud.setChargeProgress(ratio);
    },
    onDebugKey: (key) => {
      triggerDebugAction(key);
    },
    onToggleDebug: () => {
      toggleDebugMode();
    },
  });

  fpArmsController.setDaipanImpactHandler((power) => {
    executeDaipanImpact(power);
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
  hud.setBetUiState(gameState.betMultiplier);
  hud.setQualityUiState(settings.quality);
  hud.setEffectUiState(
    settings.shakeAndVibrateEnabled,
    settings.effectCameraEnabled,
    settings.firstPersonArmsEnabled
  );
  sceneManager.lighting.setFeverActive(gameState.feverMode);
  sceneManager.lighting.restoreBasePreset();
  syncBgmScene();

  // JackpotSystem コールバック接続
  jackpotSystem.setHandlers({
    onRouletteTick: () => soundEngine.playRouletteTick(),
    onMiniPreview: (amount) => {
      // 逆転昇格前のフェイク確認（この段階では払い出し・履歴記録・BGM切替は行わない）
      hud.showBanner(`ミニJP獲得！ +${amount}枚`, 'win', 1.2);
      soundEngine.playBallWon();
      sceneManager.lighting.setPreset('JACKPOT', 1.2);
      sceneManager.cameraDirector.triggerCameraShake(0.04, 150);
    },
    onBlackout: () => {
      blackoutRumbleHapticFired = false;
      hud.hideBannerImmediate();
      sceneManager.lighting.setPreset('BLACKOUT');
      sceneManager.cameraDirector.setClaim('blackout', 'BLACKOUT_ZOOM');
      sceneManager.cameraDirector.triggerCameraShake(0.16, 250, { exponent: 2.6 });
      haptics.vibrate('blackoutStart');
      soundEngine.stopFanfare(0.02);
      soundEngine.setBgmDuckLevel(0, true);
      soundEngine.playBlackout();
    },
    onCourseSelectOpen: (progressiveAmount) => {
      shopModal.close();
      hud.closeSettingsModal();
      helpModal.close();
      slotReachReleaseTimerSec = 0;
      sceneManager.cameraDirector.clearClaim('blackout');
      sceneManager.cameraDirector.transitionClaim('slot', 'roulette', 'JP_COURSE_SELECT');
      sceneManager.lighting.setPreset('ROULETTE');
      soundEngine.setBgmDuckLevel(0.65);
      jpCourseModal.openCourseSelect(progressiveAmount);
      syncInputBlockState();
    },
    onCourseSelectClose: () => {
      jpCourseModal.close();
      syncInputBlockState();
    },
    onDoubleUpPrompt: (baseAmount) => {
      jpCourseModal.openDoubleUp(baseAmount);
      syncInputBlockState();
    },
    onDoubleUpClose: () => {
      jpCourseModal.close();
      syncInputBlockState();
    },
    onPayout: (payload) => {
      soundEngine.setBgmDuckLevel(1.0);
      sceneManager.lighting.setFeverActive(gameState.feverMode);

      if (payload.doubleUpState === 'lost' || payload.amount <= 0) {
        jpBgmActive = false;
        sceneManager.cameraDirector.clearClaim('blackout');
        sceneManager.cameraDirector.clearClaim('roulette');
        sceneManager.lighting.restoreBasePreset();
        gameState.setPhase('PLAYING');
        syncBgmScene();
        saveManager.saveNow(gameState, settings);
        return;
      }

      hud.triggerScreenFlash();
      enqueuePayout(
        payload.amount,
        payload.isAvalanche ? CONFIG.JP.PAYOUT_INTERVAL_SEC : CONFIG.SLOT.PAYOUT_INTERVAL_SEC
      );

      if (payload.isGrand) {
        jpBgmActive = payload.useJpBgm;
        sceneManager.lighting.setPreset('JACKPOT', payload.isUpgrade ? 5.0 : 4.5);
        sceneManager.victoryParticles.burst(payload.isUpgrade ? 150 : 130, true);
        soundEngine.playFanfare(true);
        sceneManager.cameraDirector.transitionClaim('roulette', 'avalanche', 'JP_AVALANCHE');
        sceneManager.cameraDirector.clearClaim('blackout');
        sceneManager.cameraDirector.triggerCameraShake(payload.isUpgrade ? 0.22 : 0.20, 800, {
          exponent: payload.isUpgrade ? 1.7 : 1.8,
        });
        haptics.vibrate(payload.isUpgrade ? 'upgradeGrandRelease' : 'grandJpRelease');
        avalancheCamTimerSec = payload.isUpgrade
          ? CONFIG.JP.UPGRADE_AVALANCHE_CAM_SEC
          : CONFIG.JP.GRAND_AVALANCHE_CAM_SEC;
      } else if (payload.kind === 'MINI_JP') {
        jpBgmActive = false;
        sceneManager.lighting.setPreset('JACKPOT', 2.2);
        sceneManager.victoryParticles.burst(65, false);
        soundEngine.playFanfare(false);
        sceneManager.cameraDirector.transitionClaim('roulette', 'avalanche', 'JP_AVALANCHE');
        sceneManager.cameraDirector.clearClaim('blackout');
        sceneManager.cameraDirector.triggerCameraShake(0.085, 350);
        haptics.vibrate('miniJpWin');
        avalancheCamTimerSec = CONFIG.JP.MINI_AVALANCHE_CAM_SEC;
      } else {
        jpBgmActive = false;
        sceneManager.lighting.setPreset('JACKPOT', 2.2);
        sceneManager.victoryParticles.burst(55, false);
        soundEngine.playFanfare(payload.kind === 'FEVER_40' || payload.kind === 'FEVER_60');
        sceneManager.cameraDirector.clearClaim('blackout');
        sceneManager.cameraDirector.clearClaim('roulette');
        sceneManager.cameraDirector.triggerCameraShake(0.075, 350);
        haptics.vibrate('slotWin');
      }

      syncBgmScene();
      saveManager.saveNow(gameState, settings);
    },
    isWinBlocked: () => tiltPenaltySec > 0,
    onBlueBall: () => {
      const effects = computeUpgradeEffects(gameState.upgrades);
      slotSystem.activateBlueBallBoost(effects.blueBuffSec);
      hud.showBanner('🔮 青ボール！ 赤保留追加＆確変ブースト!', 'reach', 1.8);
    },
    onBombExplode: (x, z) => {
      medalPool.applyBombExplosion(x, z);
      sceneManager.victoryParticles.burstExplosion(x, 0.25, z, 50);
      sceneManager.cameraDirector.triggerCameraShake(0.16, 400, { exponent: 1.9 });
      haptics.vibrate('bombExplode');
      soundEngine.playBombExplode();
      hud.showBanner('💣 ボム爆発！', 'fever', 1.4);
    },
  });

  // イベントバス連携（演出・サウンド・HUD・セーブ）
  eventBus.on('slot:stockChanged', ({ stock }) => {
    hud.updateStock(stock);
  });

  eventBus.on('slot:stockUpgraded', ({ to }) => {
    const lvl: 2 | 3 | 4 = to === 'gold' ? 4 : to === 'red' ? 3 : 2;
    soundEngine.playStockUpgrade(lvl);
    const label = to === 'gold' ? '金' : to === 'red' ? '赤' : '緑';
    hud.spawnFloatingGain(`保留昇格 → ${label}!`);
  });

  eventBus.on('chucker:hit', ({ overflowBonus }) => {
    sceneManager.lighting.flashChucker();
    soundEngine.playChucker();
    if (overflowBonus > 0) {
      hud.spawnFloatingGain(`保留満タン +${overflowBonus}枚`);
    }
  });

  eventBus.on('slot:spinStart', () => {
    slotReachReleaseTimerSec = 0;
    sceneManager.cameraDirector.clearClaim('slot');
  });

  eventBus.on('slot:reelStop', ({ reelIndex }) => {
    soundEngine.playReelStop(reelIndex);
  });

  eventBus.on('slot:reach', ({ reachType, isFever }) => {
    if (jackpotSystem.isRouletteActive()) return;
    slotReachReleaseTimerSec = 0;
    const useHigh = reachType === 'long' || reachType === 'sp_blackout' || isFever;
    sceneManager.lighting.setReachTier(useHigh ? 'high' : 'normal');
    sceneManager.lighting.setPreset('REACH');
    sceneManager.cameraDirector.setClaim(
      'slot',
      useHigh ? 'SLOT_REACH_HIGH' : 'SLOT_REACH_NORMAL'
    );
    if (useHigh) {
      haptics.vibrate('reachSuper');
    }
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
    blackoutRumbleHapticFired = false;
    sceneManager.lighting.setPreset('BLACKOUT');
    sceneManager.cameraDirector.setClaim('blackout', 'BLACKOUT_ZOOM');
    sceneManager.cameraDirector.triggerCameraShake(0.16, 250, { exponent: 2.6 });
    haptics.vibrate('blackoutStart');
    hud.showBanner('ブラックアウト発生！', 'seven', 2.8);
    soundEngine.stopFanfare(0.02);
    soundEngine.setBgmDuckLevel(0, true);
    soundEngine.playBlackout();
  });

  eventBus.on('slot:win', ({ kind, payout, feverChangedTo, wasFever }) => {
    soundEngine.setBgmDuckLevel(1.0);
    sceneManager.cameraDirector.clearClaim('blackout');
    sceneManager.lighting.setFeverActive(feverChangedTo);
    sceneManager.lighting.setPreset('JACKPOT', 2.8);
    sceneManager.victoryParticles.burst(kind === 'seven' ? 95 : 55, kind === 'seven');
    const isSeven = kind === 'seven';
    sceneManager.cameraDirector.triggerCameraShake(isSeven ? 0.10 : 0.075, isSeven ? 400 : 350);
    haptics.vibrate('slotWin');
    hud.triggerScreenFlash();
    soundEngine.playFanfare(isSeven || feverChangedTo);

    enqueuePayout(payout, CONFIG.SLOT.PAYOUT_INTERVAL_SEC);
    addGuardGauge(CONFIG.SKILLS.GUARD_FROM_SLOT_WIN);

    if (isSeven) {
      hud.showBanner(`777 ジャックポットチャンス！ +${payout}枚`, 'seven', 2.6);
      jackpotSystem.openCourseSelect();
    } else {
      slotReachReleaseTimerSec = CONFIG.CAMERA.SLOT_REACH_WIN_HOLD_SEC;
      slotReachFastReturn = false;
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
    sceneManager.cameraDirector.clearClaim('blackout');
    if (!jackpotSystem.isRouletteActive()) {
      sceneManager.lighting.restoreBasePreset();
      slotReachReleaseTimerSec = CONFIG.CAMERA.SLOT_REACH_LOSE_RELEASE_SEC;
      slotReachFastReturn = true;
      syncBgmScene();
    }
  });

  eventBus.on('fever:changed', ({ active }) => {
    sceneManager.lighting.setFeverActive(active);
    syncBgmScene();
  });

  eventBus.on('ball:won', ({ step, bonus, triggerJp, ballType }) => {
    soundEngine.playBallWon();
    if (bonus > 0) {
      if (gameState.activeMode === 'challenge') {
        challengeManager.recordMedalWon();
      }
      hud.spawnFloatingGain(`ボール +${bonus}枚`);
    } else {
      hud.spawnFloatingGain('TILT無効!');
    }
    if (!triggerJp && ballType === 'red') {
      hud.showBanner(`🔴 赤ボール獲得！（${step}/${CONFIG.BALL.STEPS_FOR_JP}）`, 'reach', 1.6);
    }
    saveManager.saveNow(gameState, settings);
  });

  eventBus.on('jp:start', () => {
    slotReachReleaseTimerSec = 0;
    sceneManager.cameraDirector.clearClaim('blackout');
    sceneManager.cameraDirector.transitionClaim('slot', 'roulette', 'JP_ROULETTE');
    sceneManager.lighting.setPreset('ROULETTE');
    // ルーレット回転中は直前 BGM を維持し、ピン弾き音が聴きやすいようわずかに絞る
    soundEngine.setBgmDuckLevel(0.65);
    hud.showBanner('ジャックポットチャンス！', 'seven', 2.2);
  });

  eventBus.on('jp:result', ({ kind, amount, isUpgrade, course, doubleUpState }) => {
    const isGrand = kind === 'GRAND_JP';
    const isHighRisk = course === 'HIGH_RISK';
    const style =
      doubleUpState === 'lost'
        ? 'reach'
        : isGrand || doubleUpState === 'won'
          ? 'seven'
          : kind === 'FEVER_40' || kind === 'FEVER_60'
            ? 'fever'
            : 'win';
    let text = `${amount}枚獲得！`;
    let duration = 2.6;
    if (doubleUpState === 'won') {
      text = `⚡ ダブルアップ成功！！ +${amount}枚`;
      duration = 2.8;
    } else if (doubleUpState === 'lost') {
      text = '💥 ダブルアップ失敗… 0枚';
      duration = 2.0;
    } else if (kind === 'GRAND_JP' && isUpgrade) {
      text = isHighRisk
        ? `逆転昇格！！グランドJP ×2 獲得！ +${amount}枚`
        : `逆転昇格！！グランドJP獲得！ +${amount}枚`;
      duration = 4.2;
    } else if (kind === 'GRAND_JP') {
      text = isHighRisk
        ? `グランドJP ×2 獲得！ +${amount}枚`
        : `グランドJP獲得！ +${amount}枚`;
      duration = 3.8;
    } else if (kind === 'MINI_JP') {
      text = `ミニJP獲得！ +${amount}枚`;
      duration = 2.6;
    } else if (kind === 'FEVER_40' || kind === 'FEVER_60') {
      text = `確変突入！ +${amount}枚`;
      duration = 3.0;
    } else if (kind === 'OUT_10') {
      text = `OUT... 慰労 +${amount}枚`;
      duration = 2.0;
    }
    hud.showBanner(text, style, duration);
  });

  eventBus.on('combo:updated', ({ count, milestoneLabel }) => {
    if (count > gameState.maxCombo) {
      gameState.maxCombo = count;
    }
    if (count > 0 && count % 10 === 0) {
      addGuardGauge(CONFIG.SKILLS.GUARD_FROM_COMBO10);
    }
    hud.updateCombo(count, milestoneLabel);
  });

  shopModal = new ShopModal(container, {
    onToggle: () => {
      syncInputBlockState();
    },
    onPurchase: (id) => {
      soundEngine.unlock();
      if (!gameState.tryPurchaseUpgrade(id)) return;
      soundEngine.playChucker();
      applyAllUpgrades();
      shopModal.sync(gameState);
      saveManager.saveNow(gameState, settings);
      hud.spawnFloatingGain('強化完了！');
    },
  });

  jpCourseModal = new JpCourseModal(container, {
    onSelectCourse: (course) => {
      soundEngine.unlock();
      soundEngine.playChucker();
      jackpotSystem.selectCourse(course);
    },
    onResolveDoubleUp: (challenge) => {
      soundEngine.unlock();
      jackpotSystem.resolveDoubleUp(challenge);
    },
  });

  const startFreeMode = (): void => {
    soundEngine.unlock();
    soundEngine.playChucker();
    if (gameState.activeMode === 'challenge') {
      challengeManager.stop();
      challengeResultModal.close();
      gameState.restoreFreeSnapshot(freeSnapshot);
      resetRuntimeSessionState();
      applyAllUpgrades();
      medalPool.resetToInitialMedals();
      jackpotSystem.resetForMode(true);
    }
    hud.setModeUi('free');
    hud.setChallengeTimer(null);
    hud.setBetUiState(gameState.betMultiplier);
    titleOverlay.hide();
    hud.setGameplayHudVisible(true);
    sceneManager.cameraDirector.clearClaim('title');
    gameState.setPhase('PLAYING');
    syncInputBlockState();
    syncBgmScene();
    if (!gameState.tutorialCompleted) {
      requestAnimationFrame(() => {
        tutorialOverlay.start(false);
      });
    }
  };

  const startChallengeMode = (): void => {
    soundEngine.unlock();
    soundEngine.playChucker();
    if (gameState.activeMode === 'free') {
      freeSnapshot = gameState.captureFreeSnapshot();
      saveManager.saveNow(gameState, settings);
    }
    challengeResultModal.close();
    resetRuntimeSessionState();
    gameState.initChallengeState();
    applyAllUpgrades();
    medalPool.resetToInitialMedals();
    jackpotSystem.resetForMode(true);
    challengeManager.start();
    hud.setModeUi('challenge');
    hud.setChallengeTimer(CONFIG.CHALLENGE.DURATION_SEC);
    hud.setBetUiState(1);
    titleOverlay.hide();
    hud.setGameplayHudVisible(true);
    sceneManager.cameraDirector.clearClaim('title');
    gameState.setPhase('PLAYING');
    syncInputBlockState();
    syncBgmScene();
    hud.showBanner('⏱️ 3分間チャレンジ スタート！', 'seven', 1.8);
  };

  const returnToTitle = (): void => {
    if (gameState.activeMode === 'free') {
      freeSnapshot = gameState.captureFreeSnapshot();
      saveManager.saveNow(gameState, settings);
    } else {
      challengeManager.stop();
      challengeResultModal.close();
      gameState.restoreFreeSnapshot(freeSnapshot);
      resetRuntimeSessionState();
      applyAllUpgrades();
      medalPool.resetToInitialMedals();
      jackpotSystem.resetForMode(true);
    }
    hud.setModeUi('free');
    hud.setChallengeTimer(null);
    hud.setBetUiState(gameState.betMultiplier);
    hud.closeSettingsModal();
    shopModal.close();
    helpModal.close();
    tutorialOverlay.stop();
    hud.setGameplayHudVisible(false);
    titleOverlay.setContinueInfo(saveManager.hasSavedData(), freeSnapshot.credits);
    titleOverlay.setChallengeRecord(gameState.challengeRecord);
    titleOverlay.show();
    sceneManager.cameraDirector.setClaim('title', 'TITLE_DEMO');
    gameState.setPhase('TITLE');
    syncInputBlockState();
  };

  const finishChallenge = (reason: ChallengeEndReason): void => {
    const result = challengeManager.computeResult(gameState, reason);
    const isNewRecord = saveManager.recordChallengeResult(
      {
        score: result.totalScore,
        rank: result.rank,
        wonMedals: result.wonMedals,
        timestamp: Date.now(),
      },
      gameState,
      settings
    );
    jpCourseModal.close();
    soundEngine.playFanfare(result.rank === 'S' || result.rank === 'A');
    challengeResultModal.open(result, isNewRecord);
    syncInputBlockState();
  };

  challengeResultModal = new ChallengeResultModal(container, {
    onRetry: () => {
      startChallengeMode();
    },
    onReturnTitle: () => {
      returnToTitle();
    },
  });

  helpModal = new HelpModal(container, {
    onToggle: () => {
      syncInputBlockState();
    },
    onReplayTutorial: () => {
      hud.closeSettingsModal();
      if (titleOverlay.isVisible()) {
        startFreeMode();
      }
      tutorialOverlay.start(true);
    },
  });

  tutorialOverlay = new TutorialOverlay(container, {
    onStateChange: () => {
      syncInputBlockState();
    },
    onComplete: () => {
      gameState.tutorialCompleted = true;
      saveManager.saveNow(gameState, settings);
      syncInputBlockState();
    },
  });

  titleOverlay = new TitleOverlay(container, {
    onStartFree: () => {
      startFreeMode();
    },
    onStartChallenge: () => {
      startChallengeMode();
    },
    onOpenSettings: () => {
      hud.openSettingsModal();
    },
    onOpenHelp: () => {
      helpModal.open('controls');
    },
    isSettingsOpen: () =>
      hud.isModalOpen() ||
      helpModal.isOpen() ||
      tutorialOverlay.isActive() ||
      shopModal.isOpen() ||
      challengeResultModal.isOpen(),
  });
  titleOverlay.setContinueInfo(hasExistingSave, gameState.credits);
  titleOverlay.setChallengeRecord(gameState.challengeRecord);
  hud.setModeUi('free');
  hud.setChallengeTimer(null);

  // 起動時はタイトル画面（背景3D筐体稼働＆デモカメラ）から開始
  gameState.activeMedals = medalPool.getActiveCount();
  gameState.setPhase('TITLE');
  sceneManager.cameraDirector.setClaim('title', 'TITLE_DEMO');
  hud.setGameplayHudVisible(false);
  syncInputBlockState();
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

    if (jpCourseModal.isOpen()) {
      const courseRemain = jackpotSystem.getCourseSelectRemainSec();
      const doubleRemain = jackpotSystem.getDoubleUpRemainSec();
      if (courseRemain !== null) {
        jpCourseModal.updateTimer(courseRemain, CONFIG.JP.COURSE_SELECT_SEC);
      } else if (doubleRemain !== null) {
        jpCourseModal.updateTimer(doubleRemain, CONFIG.JP.DOUBLE_UP_SEC);
      }
    }

    if (gameState.activeMode === 'challenge' && challengeManager.isActive()) {
      challengeManager.update(
        dtSec,
        {
          credits: gameState.credits,
          stockCount: gameState.slotStock.length,
          pendingPayout: payoutRemaining,
          isRouletteActive: jackpotSystem.isRouletteActive(),
          isSlotActive: slotSystem.isBusy(),
        },
        {
          onCountdownTick: () => soundEngine.playRouletteTick(),
          onFinish: (reason) => finishChallenge(reason),
        }
      );
      hud.setChallengeTimer(challengeManager.getRemainingSec());
    }

    // v2.2.0 スキル＆バフタイマー更新
    if (guardRemainSec > 0) {
      guardRemainSec = Math.max(0, guardRemainSec - dtSec);
      guardShutterProgress = Math.min(
        1,
        guardShutterProgress + dtSec / CONFIG.SKILLS.GUARD_RAISE_SEC
      );
    } else if (guardShutterProgress > 0) {
      guardShutterProgress = Math.max(
        0,
        guardShutterProgress - dtSec / CONFIG.SKILLS.GUARD_RAISE_SEC
      );
    }
    if (tiltCooldownSec > 0) {
      tiltCooldownSec = Math.max(0, tiltCooldownSec - dtSec);
    }
    if (tiltPenaltySec > 0) {
      tiltPenaltySec = Math.max(0, tiltPenaltySec - dtSec);
      if (tiltPenaltySec <= 0) {
        tiltHeat = CONFIG.SKILLS.TILT_POST_PENALTY_HEAT;
        if (!jackpotSystem.isRouletteActive()) {
          sceneManager.lighting.restoreBasePreset();
        }
      }
    } else if (tiltHeat > 0) {
      tiltHeat = Math.max(0, tiltHeat - CONFIG.SKILLS.TILT_COOL_PER_SEC * dtSec);
    }
    if (leftBuffSec > 0) leftBuffSec = Math.max(0, leftBuffSec - dtSec);
    if (rightBuffSec > 0) rightBuffSec = Math.max(0, rightBuffSec - dtSec);

    sceneManager.lighting.update(dtSec);
    sceneManager.victoryParticles.update(dtSec);
    sceneManager.updateEffects(dtSec);

    if (avalancheCamTimerSec > 0) {
      avalancheCamTimerSec -= dtSec;
      if (avalancheCamTimerSec <= 0 && !jackpotSystem.isRouletteActive()) {
        sceneManager.cameraDirector.clearClaim('avalanche');
        if (gameState.phase === 'JP_PAYOUT') {
          gameState.setPhase('PLAYING');
        }
      }
    }
    if (slotReachReleaseTimerSec > 0) {
      slotReachReleaseTimerSec -= dtSec;
      if (slotReachReleaseTimerSec <= 0) {
        slotReachReleaseTimerSec = 0;
        sceneManager.cameraDirector.clearClaim('slot', { fastReturn: slotReachFastReturn });
      }
    }

    // ブラックアウト後半（1.5s〜3.2s）の地鳴り振動とバイブレーション同期
    const blackoutElapsed =
      jackpotSystem.getBlackoutElapsedSec() ?? slotSystem.getBlackoutElapsedSec();
    if (blackoutElapsed !== null && blackoutElapsed >= CONFIG.CAMERA.BLACKOUT_RUMBLE_START_SEC) {
      const rumbleSpan = Math.max(
        0.1,
        CONFIG.GAME.BLACKOUT_DURATION_SEC - CONFIG.CAMERA.BLACKOUT_RUMBLE_START_SEC
      );
      const p = Math.min(
        1,
        (blackoutElapsed - CONFIG.CAMERA.BLACKOUT_RUMBLE_START_SEC) / rumbleSpan
      );
      const isUpgradeRumble = jackpotSystem.isUpgradeBlackout();
      sceneManager.cameraDirector.setRumbleShake(0.010 + p * p * (isUpgradeRumble ? 0.042 : 0.038));
      if (!blackoutRumbleHapticFired) {
        blackoutRumbleHapticFired = true;
        haptics.vibrate('blackoutRumble');
      }
    } else {
      sceneManager.cameraDirector.setRumbleShake(0);
      if (blackoutElapsed === null) {
        blackoutRumbleHapticFired = false;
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
    fpArmsController.setPortrait(sceneManager.isFpArmsPortrait());
    fpArmsController.setAimX(controls.getAimX());
    fpArmsController.setBetAndCredits(
      gameState.betMultiplier,
      gameState.credits >= gameState.betMultiplier
    );
    const canChargeDaipan =
      tiltPenaltySec <= 0 && tiltCooldownSec <= 0 && !titleOverlay.isVisible();
    fpArmsController.setTiltPenaltyActive(tiltPenaltySec > 0);
    fpArmsController.setChargeRatio(hud.getEffectiveChargeRatio());
    fpArmsController.setDaipanChargeRatio(
      canChargeDaipan ? hud.getEffectiveDaipanChargeRatio() : 0
    );
    fpArmsController.update(dtSec, sceneManager.cameraDirector.getEffectiveMode());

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

    const upgradeEffects = computeUpgradeEffects(gameState.upgrades);
    const { zoneHits, clinkCount } = physicsWorld.step(dtSec, (fixedDt) => {
      physicsElapsedSec += fixedDt;
      latestPusherZ = cabinetColliders.updatePusher(fixedDt, {
        paused: tiltPenaltySec > 0,
        wideStroke: leftBuffSec > 0,
      });
      latestShutterY = cabinetColliders.updateGutterShutters(guardShutterProgress);
      medalPool.applyGutterEdgeDrift(
        fixedDt,
        guardRemainSec > 0,
        upgradeEffects.gutterExtendMeters
      );
    });

    if (guardRemainSec > 0) {
      medalPool.nudgeMedalsInsideShutters();
    }

    sceneManager.setPusherZ(latestPusherZ);
    sceneManager.setGutterShutterVisual(
      latestShutterY,
      guardRemainSec > 0,
      guardRemainSec > 0 && guardRemainSec <= CONFIG.SKILLS.GUARD_WARN_SEC
    );
    sceneManager.updateTargetVisuals(
      leftTargetHits,
      leftBuffSec > 0,
      rightTargetHits,
      rightBuffSec > 0
    );
    hud.setSkillUiState({
      guardGauge: gameState.guardGauge,
      guardRemainSec,
      tiltHeat,
      tiltPenaltySec,
      leftBuffSec,
      rightBuffSec,
      blueBuffSec: slotSystem.getBlueBuffRemainingSec(),
    });
    const justActive =
      !titleOverlay.isVisible() &&
      tiltPenaltySec <= 0 &&
      cabinetColliders.isJustTimingWindow();
    sceneManager.setJustTimingActive(justActive);
    hud.setJustTimingUi(justActive);

    if (clinkCount > 0 && physicsElapsedSec > CONFIG.AUDIO.STARTUP_MUTE_SEC) {
      soundEngine.playMedalClink();
    }

    for (const hit of zoneHits) {
      // まず特殊ボールへの接触か判定
      if (jackpotSystem.handleZoneHit(hit.targetColliderHandle, hit.zone)) {
        continue;
      }

      if (hit.zone === 'target_left') {
        if (!medalPool.hasCollider(hit.targetColliderHandle)) continue;
        if (hitLeftTargetHandles.has(hit.targetColliderHandle)) continue;
        if (nowMs - lastLeftTargetMs < CONFIG.TARGETS.HIT_COOLDOWN_MS) continue;
        hitLeftTargetHandles.add(hit.targetColliderHandle);
        lastLeftTargetMs = nowMs;
        triggerTargetHit('left', false);
        continue;
      }

      if (hit.zone === 'target_right') {
        if (!medalPool.hasCollider(hit.targetColliderHandle)) continue;
        if (hitRightTargetHandles.has(hit.targetColliderHandle)) continue;
        if (nowMs - lastRightTargetMs < CONFIG.TARGETS.HIT_COOLDOWN_MS) continue;
        hitRightTargetHandles.add(hit.targetColliderHandle);
        lastRightTargetMs = nowMs;
        triggerTargetHit('right', false);
        continue;
      }

      if (hit.zone === 'chucker') {
        if (!medalPool.hasCollider(hit.targetColliderHandle)) continue;
        if (passedChuckerHandles.has(hit.targetColliderHandle)) continue;
        if (nowMs - lastChuckerMs < CONFIG.CHUCKER.COOLDOWN_MS) continue;

        passedChuckerHandles.add(hit.targetColliderHandle);
        lastChuckerMs = nowMs;
        const info = medalPool.getMedalInfo(hit.targetColliderHandle);
        slotSystem.handleChuckerPass(info?.betValue ?? 1);
        continue;
      }

      const info = medalPool.despawnWithInfo(hit.targetColliderHandle);
      if (!info) {
        continue;
      }
      passedChuckerHandles.delete(hit.targetColliderHandle);
      hitLeftTargetHandles.delete(hit.targetColliderHandle);
      hitRightTargetHandles.delete(hit.targetColliderHandle);

      if (hit.zone === 'win') {
        if (tiltPenaltySec > 0) {
          comboTracker.update(99);
          hud.spawnFloatingGain('TILT無効!');
          continue;
        }
        const baseGain = info.betValue * (info.isHeavy ? CONFIG.MEDAL.HEAVY_COST_MULTIPLIER : 1);
        const boosted =
          baseGain * (rightBuffSec > 0 ? CONFIG.TARGETS.COIN_BOOST_MULTIPLIER : 1.0);
        const capped = Math.min(CONFIG.MEDAL.MAX_SINGLE_WIN_CREDITS, boosted);
        winFractionBuffer += capped;
        const finalGain = Math.floor(winFractionBuffer);
        winFractionBuffer -= finalGain;

        if (finalGain > 0) {
          gameState.recordWin(finalGain);
          if (gameState.activeMode === 'challenge') {
            challengeManager.recordMedalWon();
          }
          const combo = comboTracker.recordHit();
          soundEngine.playWin(combo);
          hud.spawnFloatingGain(`+${finalGain}`);
          saveManager.scheduleSave(gameState, settings);
        }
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
    haptics.cancel();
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
  window.addEventListener('blur', () => {
    soundEngine.suspendForBackground();
    haptics.cancel();
  });
  window.addEventListener('focus', handleForegroundResume);
  window.addEventListener('pageshow', handleForegroundResume);

  const handleGlobalShortcuts = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (e.code === 'Escape') {
      if (shopModal.isOpen()) {
        e.preventDefault();
        shopModal.close();
        return;
      }
      if (hud.isModalOpen()) {
        e.preventDefault();
        hud.closeSettingsModal();
        return;
      }
    }
    if (
      e.code === 'KeyK' &&
      gameState.activeMode === 'free' &&
      !titleOverlay.isVisible() &&
      !tutorialOverlay.isActive() &&
      !jpCourseModal.isOpen() &&
      !challengeResultModal.isOpen()
    ) {
      e.preventDefault();
      hud.closeSettingsModal();
      helpModal.close();
      shopModal.toggle(gameState);
      return;
    }
    if (
      !tutorialOverlay.isActive() &&
      !jpCourseModal.isOpen() &&
      !challengeResultModal.isOpen() &&
      (e.key === '?' || e.code === 'KeyH')
    ) {
      e.preventDefault();
      hud.closeSettingsModal();
      shopModal.close();
      helpModal.toggle();
    }
  };
  window.addEventListener('keydown', handleGlobalShortcuts);

  window.addEventListener('beforeunload', () => {
    handleEmergencySave();
    cancelAnimationFrame(rafId);
    window.removeEventListener('keydown', handleGlobalShortcuts);
    controls.dispose();
    challengeResultModal.dispose();
    jpCourseModal.dispose();
    shopModal.dispose();
    tutorialOverlay.dispose();
    helpModal.dispose();
    titleOverlay.dispose();
    hud.dispose();
    soundEngine.dispose();
    sceneManager.dispose();
    physicsWorld.dispose();
  });
}

registerServiceWorker();
void bootstrap();
