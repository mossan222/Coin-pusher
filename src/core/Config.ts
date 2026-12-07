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

export type JpPocketKind = 'GRAND_JP' | 'MINI_JP' | 'FEVER_40' | 'WIN_60' | 'WIN_30';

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
  { kind: 'WIN_30', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'WIN_60', label: '60枚獲得', shortLabel: '60枚', color: '#059669', amount: 60 },
  { kind: 'FEVER_40', label: '確変ボーナス', shortLabel: '確変40', color: '#db2777', amount: 40 },
  { kind: 'WIN_30', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'MINI_JP', label: 'ミニジャックポット', shortLabel: 'ミニJP', color: '#9333ea', amount: 120 },
  { kind: 'WIN_60', label: '60枚獲得', shortLabel: '60枚', color: '#059669', amount: 60 },
  { kind: 'WIN_30', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'FEVER_40', label: '確変ボーナス', shortLabel: '確変40', color: '#db2777', amount: 40 },
  { kind: 'WIN_30', label: '30枚獲得', shortLabel: '30枚', color: '#2563eb', amount: 30 },
  { kind: 'WIN_60', label: '60枚獲得', shortLabel: '60枚', color: '#059669', amount: 60 },
  { kind: 'MINI_JP', label: 'ミニジャックポット', shortLabel: 'ミニJP', color: '#9333ea', amount: 120 },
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
  },
  BALL: {
    RADIUS: 0.28,
    MASS: 0.80,
    FRICTION: 0.25,
    RESTITUTION: 0.20,
    MAX_ACTIVE: 5,
    INITIAL_COUNT: 1,
    SPAWN_EVERY_INSERTS: 50,
    STEP_BONUS: 15,
    STEPS_FOR_JP: 3,
  },
  JP: {
    INITIAL_PROGRESSIVE: 300,
    MAX_PROGRESSIVE: 1500,
    ADD_PER_INSERT: 0.5,
    PAYOUT_INTERVAL_SEC: 0.055,
    ROULETTE_Y: 4.70,
    ROULETTE_Z: -1.50,
    ROULETTE_RADIUS: 0.92,
    ROULETTE_DURATION_SEC: 5.2,
  },
  LOWER_TABLE: {
    WIDTH: 3.40,
    DEPTH: 2.20,
    THICKNESS: 0.30,
    TOP_Y: 0.0,
    FRICTION: 0.28,
    RESTITUTION: 0.10,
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
    WIN_RATE_NORMAL: 1 / 12,
    WIN_RATE_FEVER: 1 / 3.5,
    FEVER_KEEP_RATE: 0.72,
    PAYOUT_EVEN: 20,
    PAYOUT_ODD: 28,
    PAYOUT_SEVEN: 50,
    PAYOUT_BALL: 12,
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
    LOST_INNER_X: 1.72,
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
} as const;
