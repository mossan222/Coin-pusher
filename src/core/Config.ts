/**
 * アプリケーション共通定数・ワールドスケール・物理パラメータ定義
 * 座標系: 右手系 Y-up (1 unit = 1.0 m)、原点 (0, 0, 0) = 下段フィールド上面中央
 */

export const APP_VERSION = '0.1.0';

/** バックボード上のピン配置座標 */
export interface PinSpec {
  readonly x: number;
  readonly y: number;
}

export const CONFIG = {
  PHYSICS: {
    GRAVITY: { x: 0, y: -18.0, z: 0 },
    FIXED_DT: 1 / 60,
    MAX_SUBSTEPS: 3,
    MAX_FRAME_DELTA: 0.1,
    FAILSAFE_MIN_Y: -5.0,
    FAILSAFE_MAX_ABS_X: 5.0,
    FAILSAFE_MAX_ABS_Z: 5.0,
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
  CABINET: {
    BACK_WALL_Z: -1.50,
    BACK_WALL_HEIGHT: 3.00,
    FRONT_GLASS_Z: -1.24,
    FRONT_GLASS_MIN_Y: 1.15,
    FRONT_GLASS_MAX_Y: 3.00,
    SIDE_WALL_X: 1.70,
    GUTTER_OUTER_X: 2.18,
    SHOOTER_Y: 2.65,
    SHOOTER_Z: -1.36,
    SHOOTER_MIN_X: -1.35,
    SHOOTER_MAX_X: 1.35,
    FIRE_COOLDOWN_MS: 180,
    PIN_RADIUS: 0.045,
    PINS: [
      { x: -0.90, y: 2.10 },
      { x: -0.30, y: 2.10 },
      { x: 0.30, y: 2.10 },
      { x: 0.90, y: 2.10 },
      { x: -1.20, y: 1.65 },
      { x: -0.60, y: 1.65 },
      { x: 0.00, y: 1.65 },
      { x: 0.60, y: 1.65 },
      { x: 1.20, y: 1.65 },
    ] as readonly PinSpec[],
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
  },
} as const;
