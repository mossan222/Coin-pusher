/**
 * アプリケーション共通定数・ワールドスケール・物理パラメータ定義
 * 座標系: 右手系 Y-up (1 unit = 1.0 m)、原点 (0, 0, 0) = 下段フィールド上面中央
 */

export const APP_VERSION: string = __APP_VERSION__;

/** バックボード上のピン配置座標 */
export interface PinSpec {
  readonly x: number;
  readonly y: number;
}

export type JpCourseId = 'STABLE' | 'HIGH_RISK';

export type JpPocketKind =
  | 'GRAND_JP'
  | 'MINI_JP'
  | 'FEVER_40'
  | 'FEVER_60'
  | 'WIN_80'
  | 'WIN_60'
  | 'WIN_40'
  | 'WIN_30'
  | 'OUT_10';

export type UpgradeId =
  | 'chuckerWidth'
  | 'pusherSpeed'
  | 'gutterNarrow'
  | 'ballUpgrade'
  | 'skillMastery';

export interface UpgradeDef {
  readonly id: UpgradeId;
  readonly name: string;
  readonly icon: string;
  readonly description: string;
  readonly costs: readonly number[];
  readonly formatEffect: (lv: number) => string;
}

export const UPGRADE_MAX_LEVEL = 5;

export const UPGRADE_DEFS: readonly UpgradeDef[] = [
  {
    id: 'chuckerWidth',
    name: 'チャッカー幅拡大',
    icon: '🎯',
    description: 'スタートチャッカーの幅を+4%/Lv拡大し、保留が溜まりやすくなります。',
    costs: [250, 600, 1200, 2200, 3600],
    formatEffect: (lv) => `幅 ${Math.round((1 + 0.04 * lv) * 100)}%`,
  },
  {
    id: 'pusherSpeed',
    name: 'プッシャー速度',
    icon: '⚡',
    description: 'プッシャーの往復速度を+5%/Lv向上させます（安全上限 125%）。',
    costs: [300, 700, 1400, 2500, 4000],
    formatEffect: (lv) => `速度 ${Math.round(Math.min(1.25, 1 + 0.05 * lv) * 100)}%`,
  },
  {
    id: 'gutterNarrow',
    name: 'ガター幅縮小',
    icon: '🧱',
    description: '左右の補助ガード壁を前方へ+0.08m/Lv延長し、横落ちを抑えます。',
    costs: [350, 800, 1600, 2800, 4500],
    formatEffect: (lv) => `ガード延長 +${(0.08 * lv).toFixed(2)}m`,
  },
  {
    id: 'ballUpgrade',
    name: '特殊ボール強化',
    icon: '🔮',
    description: 'ボムボール出現率+3%/Lv ＆ 青ボール確変ブースト時間+1.5秒/Lv。',
    costs: [300, 700, 1350, 2400, 3800],
    formatEffect: (lv) => `ボム${Math.round((0.15 + 0.03 * lv) * 100)}% / 青${(15 + 1.5 * lv).toFixed(1)}s`,
  },
  {
    id: 'skillMastery',
    name: 'スキル＆耐チルト',
    icon: '🛡️',
    description: 'ガターガード持続+1.0秒/Lv ＆ 台パン警戒上昇を軽減します。',
    costs: [300, 700, 1350, 2400, 3800],
    formatEffect: (lv) =>
      `ガード${(10 + 1.0 * lv).toFixed(1)}s / 軽+${Math.max(24, Math.round(34 - 2.0 * lv))}% 強+${Math.max(42, Math.round(56 - 2.8 * lv))}%`,
  },
];

/** 指定アップグレードの次レベル必要メダル数を返す（最大レベル時は null） */
export function getUpgradeCost(id: UpgradeId, currentLv: number): number | null {
  if (currentLv < 0 || currentLv >= UPGRADE_MAX_LEVEL) return null;
  const def = UPGRADE_DEFS.find((u) => u.id === id);
  return def ? (def.costs[currentLv] ?? null) : null;
}

/** 現在の強化レベルから各物理・ゲーム効果値を算出する */
export function computeUpgradeEffects(upgrades: {
  chuckerWidth: number;
  pusherSpeed: number;
  gutterNarrow: number;
  ballUpgrade: number;
  skillMastery: number;
}) {
  const chuckerLv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades.chuckerWidth));
  const speedLv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades.pusherSpeed));
  const gutterLv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades.gutterNarrow));
  const ballLv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades.ballUpgrade));
  const skillLv = Math.min(UPGRADE_MAX_LEVEL, Math.max(0, upgrades.skillMastery));

  const bombRate = CONFIG.BALL.RATE_BOMB + 0.03 * ballLv;
  const blueRate = CONFIG.BALL.RATE_BLUE;
  const redRate = Math.max(0.4, CONFIG.BALL.RATE_RED - 0.03 * ballLv);

  return {
    chuckerWidthScale: 1 + 0.04 * chuckerLv,
    pusherSpeedScale: Math.min(1.25, 1 + 0.05 * speedLv),
    gutterExtendMeters: 0.08 * gutterLv,
    bombRate,
    redRate,
    blueRate,
    blueBuffSec: CONFIG.BALL.BLUE_BUFF_SEC + 1.5 * ballLv,
    guardDurationSec: CONFIG.SKILLS.GUARD_DURATION_SEC + 1.0 * skillLv,
    tiltHeatPerUse: Math.max(26, CONFIG.SKILLS.TILT_HEAT_PER_USE - 2.4 * skillLv),
    tiltHeatLight: Math.max(24, CONFIG.SKILLS.DAIPAN_LIGHT_HEAT - 2.0 * skillLv),
    tiltHeatHeavy: Math.max(42, CONFIG.SKILLS.DAIPAN_HEAVY_HEAT - 2.8 * skillLv),
    guardFromJust: CONFIG.SKILLS.GUARD_FROM_JUST + 0.6 * skillLv,
  };
}

/** 台パン強度 */
export type DaipanPower = 'light' | 'heavy';

/** JP ルーレット開始モード（通常抽選 / デバッグ強制） */
export type RouletteForceMode = 'normal' | 'mini' | 'mini_upgrade' | 'grand';

/** BET 倍率 */
export type BetMultiplier = 1 | 3 | 5;
export const BET_MULTIPLIERS: readonly BetMultiplier[] = [1, 3, 5];

/** 特殊ボール種別 */
export type FieldBallType = 'red' | 'blue' | 'bomb';

export interface JpPocketDef {
  readonly kind: JpPocketKind;
  readonly label: string;
  readonly shortLabel: string;
  readonly color: string;
  readonly amount: number;
}

/** 12ポケット ルーレット配列（時計回りに配置） */
export const JP_POCKETS: readonly JpPocketDef[] = [
  { kind: 'GRAND_JP', label: 'グランドジャックポット', shortLabel: 'グランド', color: '#f59e0b', amount: 0 },
  { kind: 'WIN_30', label: '20枚獲得', shortLabel: '20枚', color: '#2563eb', amount: 20 },
  { kind: 'WIN_60', label: '40枚獲得', shortLabel: '40枚', color: '#059669', amount: 40 },
  { kind: 'FEVER_40', label: '確変ボーナス', shortLabel: '確変30', color: '#db2777', amount: 30 },
  { kind: 'WIN_30', label: '20枚獲得', shortLabel: '20枚', color: '#2563eb', amount: 20 },
  { kind: 'MINI_JP', label: 'ミニジャックポット', shortLabel: 'ミニ80', color: '#9333ea', amount: 80 },
  { kind: 'WIN_60', label: '40枚獲得', shortLabel: '40枚', color: '#059669', amount: 40 },
  { kind: 'WIN_30', label: '20枚獲得', shortLabel: '20枚', color: '#2563eb', amount: 20 },
  { kind: 'FEVER_40', label: '確変ボーナス', shortLabel: '確変30', color: '#db2777', amount: 30 },
  { kind: 'WIN_30', label: '20枚獲得', shortLabel: '20枚', color: '#2563eb', amount: 20 },
  { kind: 'WIN_60', label: '40枚獲得', shortLabel: '40枚', color: '#059669', amount: 40 },
  { kind: 'MINI_JP', label: 'ミニジャックポット', shortLabel: 'ミニ80', color: '#9333ea', amount: 80 },
];

/** 12ポケット ルーレット配列：ハイリスクコース（時計回りに配置） */
export const JP_POCKETS_HIGH_RISK: readonly JpPocketDef[] = [
  { kind: 'GRAND_JP', label: 'グランドJP ×2', shortLabel: 'ｸﾞﾗﾝﾄﾞ×2', color: '#d97706', amount: 0 },
  { kind: 'OUT_10', label: 'OUT +5枚', shortLabel: 'OUT+5', color: '#1e293b', amount: 5 },
  { kind: 'WIN_80', label: '55枚獲得', shortLabel: '55枚', color: '#059669', amount: 55 },
  { kind: 'OUT_10', label: 'OUT +5枚', shortLabel: 'OUT+5', color: '#1e293b', amount: 5 },
  { kind: 'WIN_40', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'MINI_JP', label: 'ミニJP 120', shortLabel: 'ミニ120', color: '#c026d3', amount: 120 },
  { kind: 'OUT_10', label: 'OUT +5枚', shortLabel: 'OUT+5', color: '#1e293b', amount: 5 },
  { kind: 'FEVER_60', label: '確変ボーナス', shortLabel: '確変45', color: '#db2777', amount: 45 },
  { kind: 'WIN_80', label: '55枚獲得', shortLabel: '55枚', color: '#059669', amount: 55 },
  { kind: 'OUT_10', label: 'OUT +5枚', shortLabel: 'OUT+5', color: '#1e293b', amount: 5 },
  { kind: 'WIN_40', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'MINI_JP', label: 'ミニJP 120', shortLabel: 'ミニ120', color: '#c026d3', amount: 120 },
];

export const CONFIG = {
  PHYSICS: {
    GRAVITY: { x: 0, y: -18.0, z: 0 },
    FIXED_DT: 1 / 60,
    MAX_SUBSTEPS: 3,
    MAX_FRAME_DELTA: 0.1,
    FAILSAFE_MIN_Y: -5.0,
    FAILSAFE_MAX_ABS_X: 5.0,
    FAILSAFE_MAX_ABS_Z: 5.0,
    STUCK_UPPER_MIN_Y: 0.48,
    STUCK_SPEED_THRESHOLD: 0.28,
    STUCK_TIMEOUT_SEC: 1.6,
  },
  MEDAL: {
    RADIUS: 0.17,
    THICKNESS: 0.055,
    MASS: 0.15,
    FRICTION: 0.32,
    RESTITUTION: 0.12,
    MAX_POOL_DESKTOP: 350,
    MAX_POOL_MOBILE: 220,
    INITIAL_UPPER_COUNT: 55,
    INITIAL_LOWER_COUNT: 65,
    HEAVY_COST_MULTIPLIER: 3,
    HEAVY_RADIUS_SCALE: 1.38,
    HEAVY_THICKNESS_SCALE: 1.45,
    HEAVY_MASS_SCALE: 4.2,
    HEAVY_FRICTION: 0.36,
    HEAVY_RESTITUTION: 0.08,
    HEAVY_CHARGE_SEC: 0.45,
    COLOR_X1: 0xdca226,
    COLOR_X3: 0xf97316,
    COLOR_X5: 0x7dd3fc,
    COLOR_HEAVY: 0xff9f1c,
    MAX_SINGLE_WIN_CREDITS: 18,
  },
  BALL: {
    RADIUS: 0.28,
    MASS: 0.80,
    FRICTION: 0.25,
    RESTITUTION: 0.20,
    MAX_ACTIVE: 5,
    INITIAL_COUNT: 1,
    SPAWN_EVERY_INSERTS: 65,
    STEP_BONUS: 10,
    STEPS_FOR_JP: 3,
    RATE_RED: 0.55,
    RATE_BLUE: 0.30,
    RATE_BOMB: 0.15,
    BLUE_BUFF_SEC: 15.0,
    BOMB_TRIGGER_Z: 0.96,
    BOMB_RADIUS: 1.65,
    BOMB_MAX_SPEED: 5.8,
    BOMB_MAX_UP_VEL: 2.6,
    BOMB_MAX_Z_VEL: 5.2,
    BOMB_MAX_X_VEL: 2.5,
  },
  SKILLS: {
    GUARD_DURATION_SEC: 10.0,
    GUARD_WARN_SEC: 3.0,
    GUARD_RAISE_SEC: 0.25,
    GUARD_FROM_JUST: 7,
    GUARD_FROM_TARGET: 9,
    GUARD_FROM_COMBO10: 8,
    GUARD_FROM_SLOT_WIN: 15,
    TILT_COOLDOWN_SEC: 1.2,
    TILT_HEAT_PER_USE: 38,
    TILT_COOL_PER_SEC: 7,
    TILT_PENALTY_SEC: 6.0,
    TILT_POST_PENALTY_HEAT: 25,
    TILT_MAX_LINVEL: 4.2,
    TILT_MAX_UP_VEL: 1.8,
    DAIPAN_CHARGE_SEC: 0.40,
    DAIPAN_LIGHT_HEAT: 34,
    DAIPAN_HEAVY_HEAT: 56,
    DAIPAN_HEAVY_IMPULSE_SCALE: 1.45,
    DAIPAN_HEAVY_MAX_LINVEL: 4.8,
    DAIPAN_HEAVY_MAX_UP_VEL: 2.1,
  },
  TARGETS: {
    LEFT_POS: { x: -1.25, y: 1.82, z: -1.24 },
    RIGHT_POS: { x: 1.25, y: 1.82, z: -1.24 },
    BUMPER_RADIUS: 0.16,
    SENSOR_RADIUS: 0.21,
    HITS_FOR_BUFF: 6,
    BUFF_DURATION_SEC: 12.0,
    BUFF_MAX_DURATION_SEC: 20.0,
    WIDE_PUSH_STROKE: 1.18,
    COIN_BOOST_MULTIPLIER: 1.35,
    HIT_COOLDOWN_MS: 150,
  },
  JP: {
    INITIAL_PROGRESSIVE: 220,
    MAX_PROGRESSIVE: 1000,
    ADD_PER_INSERT: 0.35,
    PAYOUT_INTERVAL_SEC: 0.055,
    ROULETTE_Y: 4.70,
    ROULETTE_Z: -1.50,
    ROULETTE_RADIUS: 0.92,
    ROULETTE_DURATION_SEC: 5.2,
    COURSE_SELECT_SEC: 10.0,
    DOUBLE_UP_SEC: 5.0,
    MINI_TO_GRAND_UPGRADE_RATE: 0.18,
    HIGH_RISK_UPGRADE_RATE: 0.28,
    HIGH_RISK_GRAND_MULTIPLIER: 2,
    HOPPER_MAX_PHYSICAL_DESKTOP: 180,
    HOPPER_MAX_PHYSICAL_MOBILE: 110,
    MINI_HOLD_SEC: 0.45,
    MINI_UPGRADE_WAIT_SEC: 0.90,
    GRAND_AVALANCHE_CAM_SEC: 4.2,
    UPGRADE_AVALANCHE_CAM_SEC: 4.5,
    MINI_AVALANCHE_CAM_SEC: 2.6,
  },
  CAMERA: {
    MAX_SHAKE_OFFSET: 0.28,
    SLOT_REACH_LOSE_RELEASE_SEC: 0.12,
    SLOT_REACH_WIN_HOLD_SEC: 1.10,
    BLACKOUT_RUMBLE_START_SEC: 1.50,
  },
  LOWER_TABLE: {
    WIDTH: 3.24,
    DEPTH: 2.20,
    THICKNESS: 0.30,
    TOP_Y: 0.0,
    FRICTION: 0.34,
    RESTITUTION: 0.10,
    GUTTER_DRIFT_START_X: 0.72,
    GUTTER_DRIFT_BASE_ACCEL: 0.55,
    GUTTER_DRIFT_EDGE_ACCEL: 1.45,
  },
  PUSHER: {
    WIDTH: 3.36,
    DEPTH: 1.80,
    TOP_Y: 0.22,
    BOTTOM_Y: 0.01,
    STROKE: 0.95,
    PERIOD: 3.6,
    BASE_FRONT_Z: -0.275,
    FRICTION: 0.40,
    RESTITUTION: 0.08,
    JUST_SIN_THRESHOLD: -0.86,
  },
  CHUCKER: {
    WIDTH: 0.54,
    HEIGHT: 0.34,
    DEPTH: 0.22,
    LOCAL_Y: 0.36,
    LOCAL_Z: 0.90 + 0.04,
    SENSOR_HALF_WIDTH: 0.24,
    SENSOR_HALF_HEIGHT: 0.14,
    SENSOR_HALF_DEPTH: 0.08,
    COOLDOWN_MS: 120,
  },
  CABINET: {
    BACK_WALL_Z: -1.50,
    BACK_WALL_HEIGHT: 3.00,
    FRONT_GLASS_Z: -0.98,
    FRONT_GLASS_MIN_Y: 1.15,
    FRONT_GLASS_MAX_Y: 3.00,
    SIDE_WALL_X: 1.70,
    GUTTER_OUTER_X: 2.18,
    SHOOTER_Y: 2.65,
    SHOOTER_Z: -1.26,
    SHOOTER_MIN_X: -1.35,
    SHOOTER_MAX_X: 1.35,
    FIRE_COOLDOWN_MS: 180,
    PIN_RADIUS: 0.032,
    PINS: [
      { x: -0.74, y: 2.16 },
      { x: 0.00, y: 2.16 },
      { x: 0.74, y: 2.16 },
      { x: -1.10, y: 1.48 },
      { x: -0.37, y: 1.48 },
      { x: 0.37, y: 1.48 },
      { x: 1.10, y: 1.48 },
    ] as readonly PinSpec[],
  },
  SLOT: {
    MAX_STOCK: 8,
    STOCK_FULL_BONUS: 2,
    STOCK_FULL_BONUS_V2: 2,
    WIN_RATE_NORMAL: 1 / 16,
    WIN_RATE_FEVER: 1 / 4.2,
    MAX_WIN_RATE_NORMAL: 0.36,
    FEVER_KEEP_RATE: 0.65,
    MAX_FEVER_KEEP_RATE: 0.75,
    PAYOUT_EVEN: 14,
    PAYOUT_ODD: 20,
    PAYOUT_SEVEN: 36,
    PAYOUT_BALL: 8,
    PAYOUT_INTERVAL_SEC: 0.065,
    HOPPER_X_OFFSET: 0.90,
    HOPPER_Y: 2.45,
    HOPPER_Z: -0.78,
  },
  COMBO: {
    WINDOW_SEC: 1.5,
  },
  AUDIO: {
    MAX_VOICES: 10,
    CLINK_COOLDOWN_MS: 35,
    STARTUP_MUTE_SEC: 0.8,
    DEFAULT_BGM_VOLUME: 0.82,
    DEFAULT_SE_VOLUME: 0.4,
    SILENCE_THRESHOLD: 0.015,
    BGM_LOOP_CROSSFADE_SEC: 2.8,
    BGM_SCENE_CROSSFADE_SEC: 1.2,
    CREDIT_TEXT: '',
  },
  ZONES: {
    WIN_MIN_Z: 1.12,
    WIN_MAX_Z: 1.95,
    WIN_Y: -0.45,
    WIN_HEIGHT: 0.50,
    LOST_INNER_X: 1.64,
    LOST_OUTER_X: 2.16,
    LOST_MIN_Z: -1.15,
    LOST_MAX_Z: 1.20,
    LOST_Y: -0.45,
    LOST_HEIGHT: 0.50,
  },
  GAME: {
    INITIAL_CREDITS: 100,
    RECHARGE_AMOUNT: 30,
    BLACKOUT_DURATION_SEC: 3.2,
  },
  CHALLENGE: {
    DURATION_SEC: 180.0,
    WARN_SEC: 15.0,
    INITIAL_CREDITS: 50,
    INITIAL_JP_PROGRESSIVE: 220,
    STALL_GAMEOVER_SEC: 3.0,
    SCORE_PER_WON_MEDAL: 10,
    SCORE_PER_REMAIN_SEC: 5,
    SCORE_PER_JACKPOT: 500,
    SCORE_PER_JUST: 15,
    SCORE_PER_MAX_COMBO: 8,
    RANK_S_MIN: 7500,
    RANK_A_MIN: 4500,
    RANK_B_MIN: 2200,
  },
} as const;
