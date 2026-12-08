# 3D物理コインプッシャー 演出強化＆UX向上アップデート 統合仕様書 (`SPEC_presentation_ux.md`)

> **対象バージョン:** 現行 `ver 1.2.0` → 次期アップデート（想定 `ver 1.3.0`）  
> **ベース仕様書:** [SPEC.md](./SPEC.md)  
> **段階的タスクリスト:** [TASKS_presentation_ux.md](./TASKS_presentation_ux.md)  
> **ステータス:** 設計確定（実装前レビュー対象）

---

## 1. 概要・位置づけ

### 1.1 目的と背景
現行 `ver 1.2.0` では、物理演算コア・3桁スロット・12ポケットJPルーレット・Web Audio 外部音源／シンセ自動フォールバック・Blender 製 `.glb` モデルおよびゲームセンター背景（`arcade_env.glb`）が揃っている。一方で、実プレイ時の「緩急のメリハリ」と「初見プレイヤーへの導線」に以下の改善余地がある。

1. **JP演出の単調化:** 現行 `JackpotSystem` では `MINI_JP` でも `GRAND_JP` と同様に 3.2 秒のブラックアウトと `bgm_jp` 切替が発生するため、最高位であるグランドJPの希少性・衝撃が薄れている。
2. **体感フィードバックの不足:** 現行 `CameraDirector.triggerShake()` は単一タイマーかつ `0.35s` 固定減衰であり、プチュン突入の鋭い衝撃・暗転後半の地鳴り溜め・解放時の大振動や、スマートフォン向け触覚（バイブレーション）が未整備である。
3. **リーチ時の視線誘導不足とカメラ競合リスク:** スロットリーチ時にカメラが筐体上部リールへ寄らないため期待度の高まりが伝わりにくく、また単一の `CameraMode` 上書き方式では複数演出が重なった際に戻り忘れやガタつきが起きやすい。
4. **初見プレイヤーへの導線不足:** 操作方法・保留色期待度・ボールステップ・逆転演出などのルール説明がゲーム内に存在しない。

### 1.2 4 つの柱の全体像
本仕様書は [SPEC.md](./SPEC.md) の拡張仕様として、以下の **4 つの柱** を既存システムと矛盾なく統合する。

| 柱 | 対象テーマ | 主な変更・新規モジュール |
| :--- | :--- | :--- |
| **柱 1** | **JP演出の再設計（グランドJP限定ブラックアウト ＋ 逆転昇格）** | `JackpotSystem.ts`, `SoundEngine.ts`, `EventBus.ts`, `GameState.ts`, `Config.ts`, `main.ts` |
| **柱 2** | **カメラシェイク（画面振動）＆ バイブレーション（スマホ振動）** | `CameraDirector.ts`, `HapticsManager.ts`（新規）, `SaveManager.ts`, `HudOverlay.ts` |
| **柱 3** | **スロットリーチ時のカメラ注目演出 ＆ カメラ優先度ステートマシン** | `CameraDirector.ts`, `LightingController.ts`, `SlotSystem.ts`, `HudOverlay.ts`, `main.ts` |
| **柱 4** | **チュートリアル（初回5ステップ）＆ 遊び方・ヘルプモーダル** | `TutorialOverlay.ts`（新規）, `HelpModal.ts`（新規）, `TitleOverlay.ts`, `HudOverlay.ts`, `SaveManager.ts`, `main.ts` |

---

## 2. 柱 1 — JP演出の再設計（グランドJP限定ブラックアウト ＋ 逆転昇格）

### 2.1 現状の課題と改善方針
現行 `src/game/JackpotSystem.ts`（`STOP_HOLD` 処理）では、`GRAND_JP` と `MINI_JP` の双方が一律で `JP_BLACKOUT`（3.2秒暗転）および `isAvalanche = true`（`bgm_jp` 切替）へ分岐している。  
これを改め、**「ブラックアウト（プチュン）と `bgm_jp` はグランドJP獲得時の特権」** としつつ、ミニJP停止から突然暗転して昇格する **「逆転昇格」** を導入することで、ルーレットのワクワク感とメリハリを飛躍的に高める。

### 2.2 3 パターン比較表

| 項目 | 1. ミニJP（通常当選） | 2. グランドJP（直撃当選） | 3. ミニJP → グランドJP 逆転昇格 |
| :--- | :--- | :--- | :--- |
| **発生条件** | `MINI_JP` 停止後、逆転昇格抽選（18%）に**非当選** | `GRAND_JP` ポケットに当選 | `MINI_JP` 停止後、逆転昇格抽選（18% / デバッグ指定）に**当選** |
| **ブラックアウト** | **なし**（`STOP_HOLD` `0.45s` 後即払い出し） | **あり（3.2秒フル尺）**<br>停止瞬間（`p >= 0.97`）に予告なく「プチュン！」 | **あり（3.2秒フル尺）**<br>「ミニJP獲得！」表示の **`0.90s` 後**に突然「プチュン！」 |
| **BGM 挙動** | **通常／確変 BGM を維持**<br>（ダッキング `0.65` → `1.0` へ復帰のみ） | プチュン瞬間に即時ミュート（`0.0`）→ 暗転明けで **`bgm_jp`** へ切替 | フェイク中は通常／確変維持 → プチュンで即時ミュート → 暗転明けで **`bgm_jp`** へ切替 |
| **ファンファーレ** | 軽め（`playFanfare(false)`） | 豪華版（`playFanfare(true)`） | フェイク確認音（短）→ プチュン時即停止 → 暗転明けで豪華版（`playFanfare(true)`） |
| **照明・パーティクル** | `JACKPOT` 短め `2.2s` / 画面閃光 / 65粒 | `BLACKOUT` `3.2s` → `JACKPOT` `4.5s`（虹全灯） / 画面閃光 / 130粒 | `ROULETTE` 点滅 → `BLACKOUT` `3.2s` → `JACKPOT` `5.0s`（虹全灯） / 150粒 |
| **シェイク＆バイブ** | 中シェイク（`0.085, 350ms`）<br>中バイブ `miniJpWin` | 突入 `0.16, 250ms` → 後半地鳴り → 解放 `0.20, 800ms`<br>バイブ `blackoutStart` → `blackoutRumble` → `grandJpRelease` | 突入 `0.16, 250ms` → 後半地鳴り → 解放 `0.22, 800ms`<br>バイブ `blackoutStart` → `blackoutRumble` → `upgradeGrandRelease` |
| **バナーテロップ** | `ミニJP獲得！ +120枚`（`win`, `2.6s`） | `グランドJP獲得！ +〇〇枚`（`seven`, `3.8s`） | 前半：`ミニJP獲得！ +120枚`（フェイク）<br>解放：**`逆転昇格！！グランドJP獲得！ +〇〇枚`**（`seven`, `4.2s`） |
| **カメラ・払い出し** | 雪崩カメラ短め `2.6s` / `120枚` | 雪崩カメラ `4.2s` / プログレッシブ全額 | 雪崩カメラ `4.5s` / プログレッシブ全額 |
| **JP履歴表記** | `ミニJP`（プログレッシブ維持） | `グランドJP`（プログレッシブ初期化） | `逆転グランドJP`（プログレッシブ初期化） |

### 2.3 `JackpotSystem` 内部状態遷移（`RoulettePhase`）

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> SPINNING: "startRoulette(mode)"

    SPINNING --> JP_BLACKOUT: "GRAND_JP かつ 停止直前(p >= 0.97)"
    SPINNING --> STOP_HOLD: "その他ポケット停止(p >= 1.0)"

    STOP_HOLD --> MINI_UPGRADE_WAIT: "MINI_JP かつ 逆転昇格抽選当選"
    STOP_HOLD --> IDLE: "MINI_JP通常 / WIN_30 / WIN_60 / FEVER_40 (0.45s後確定)"

    MINI_UPGRADE_WAIT --> JP_UPGRADE_BLACKOUT: "0.90s経過後 突然プチュン発動"

    JP_BLACKOUT --> IDLE: "3.20s経過 暗転明けグランドJP解放"
    JP_UPGRADE_BLACKOUT --> IDLE: "3.20s経過 暗転明け逆転昇格解放"
```

### 2.4 演出詳細タイムライン

#### A. グランドJP（直撃当選）タイムライン
1. **`p = 0.97`（減速終盤〜停止瞬間）:**
   - 従来の `STOP_HOLD`（0.65秒の停止待ち）を挟まず、ローターを最終停止角度へスナップすると同時に **予告なく即座に `JP_BLACKOUT` を発動** する。
2. **`t = 0.00s`（プチュン突入）:**
   - 照明：`LightingController.setPreset('BLACKOUT')` で全照明・全LEDを一瞬で消灯。
   - 音響：`soundEngine.setBgmDuckLevel(0, true)` で BGM を即時完全ミュートし、`soundEngine.stopFanfare(0.02)` で重複音を止め、`soundEngine.playBlackout()`（衝撃ドロップ＋低域緊張ドローン）を再生。
   - カメラ：`CameraDirector.setClaim('blackout', 'BLACKOUT_ZOOM')`（`ROULETTE` アングルをベースに `3.2s` かけてじわじわズーム）。
   - シェイク＆バイブ：`triggerCameraShake(0.16, 250)` ＋ `haptics.vibrate('blackoutStart')`。
   - UI：暗転直後の静寂を際立たせるため、画面中央バナーは表示しない（または極短の衝撃フラッシュのみ）。
3. **`t = 1.50s 〜 3.20s`（暗転後半の溜め）:**
   - `LightingController` の既存タイムライン（`1.15s` / `2.05s` の微かなスパーク予兆、`2.50s 〜 3.20s` の金系立ち上がり）と同期。
   - 地鳴りシェイク：`progress = (bt - 1.5) / 1.7`（`0 → 1`）に対し、`setRumbleShake(0.010 + Math.pow(progress, 2) * 0.038)` を毎フレーム適用し、微細な地鳴りから終盤 `0.048` へ徐々に強める。
   - バイブ：`t = 1.50s` 到達時に1回だけ `haptics.vibrate('blackoutRumble')` をトリガー。
4. **`t = 3.20s`（暗転明けグランドJP解放）:**
   - 地鳴り停止：`setRumbleShake(0)`。
   - 視覚：`LightingController.setPreset('JACKPOT', 4.5)`（HSLレインボー全灯）、`hud.triggerScreenFlash()`、`victoryParticles.burst(130, true)`。
   - 音響：`soundEngine.setBgmDuckLevel(1.0)`、`jpBgmActive = true` により `soundEngine.setBgmScene('jackpot')`（`bgm_jp` 切替）、`soundEngine.playFanfare(true)`。
   - シェイク＆バイブ：`triggerCameraShake(0.20, 800)` ＋ `haptics.vibrate('grandJpRelease')`。
   - カメラ＆UI：`CameraDirector.transitionClaim('blackout', 'avalanche', 'JP_AVALANCHE')`（`4.2s` 保持後クリア）、`roulette` クレーム解除。バナー「`グランドJP獲得！ +〇〇枚`」（`style: 'seven'`, `3.8s`）。
   - 払い出し：`jpProgressive` 全額を `PAYOUT_INTERVAL_SEC (0.055s)` でホッパー放出、履歴 `グランドJP` 記録＆プログレッシブ値を `CONFIG.JP.INITIAL_PROGRESSIVE (300)` へリセット。

#### B. ミニJP → グランドJP 逆転昇格タイムライン
```text
[ルーレット停止: MINI_JP]
  │
  ▼ t = 0.00s  フェーズ: MINI_UPGRADE_WAIT (0.90s)
  │  ・バナー表示: 「ミニJP獲得！ +120枚」（フェイク確定演出）
  │  ・音響: playBallWon() 等の短い確定音（通常/確変BGM + ダッキング0.65は継続）
  │  ・シェイク: 軽い確認振動 (0.04, 150ms) ※まだ払い出し・履歴記録は行わない！
  │
  ▼ t = 0.90s  フェーズ: JP_UPGRADE_BLACKOUT (3.20s)  ★突然プチュン！
  │  ・フェイクバナーを即消去 (hud.hideBannerImmediate())
  │  ・照明全消灯 ('BLACKOUT') / BGM即時ミュート (0.0) / playBlackout()
  │  ・カメラ: BLACKOUT_ZOOM / 衝撃シェイク (0.16, 250ms) / バイブ blackoutStart
  │
  ▼ t = 2.40s 〜 4.10s  暗転後半の溜め (1.50s〜3.20s相当)
  │  ・地鳴りシェイク漸増 (0.010 → 0.052) / バイブ blackoutRumble / 予兆スパーク
  │
  ▼ t = 4.10s  暗転明け・逆転解放！
     ・地鳴り停止 / 照明レインボー ('JACKPOT', 5.0s) / 閃光 / パーティクル 150粒
     ・シェイク (0.22, 800ms) / バイブ upgradeGrandRelease
     ・bgm_jp 切替 (1.0) + playFanfare(true)
     ・専用バナー: 「逆転昇格！！グランドJP獲得！ +〇〇枚」(4.2s)
     ・カメラ: JP_AVALANCHE (4.5s) / プログレッシブ全額雪崩払い出し / 履歴「逆転グランドJP」
```

> [!IMPORTANT]
> 逆転昇格時のフェイク段階（`MINI_UPGRADE_WAIT`）では、**絶対に `finalizeRouletteReward()` や `recordJackpotWin()` やクレジット加算を実行しない**。あくまで見た目上のフェイク確認のみを行い、もしブラウザ閉じ等が起きても二重払い出しや不整合が生じない設計とする。

### 2.5 API・定数・イベント拡張
- **`CONFIG.JP` 追加定数:**
  - `MINI_TO_GRAND_UPGRADE_RATE: 0.18`（18%）
  - `MINI_HOLD_SEC: 0.45`（非昇格ミニJP・通常ポケット停止後の溜め）
  - `MINI_UPGRADE_WAIT_SEC: 0.90`（フェイク表示からプチュン発動までの時間）
  - `BLACKOUT_RUMBLE_START_SEC: 1.50`（暗転後半の地鳴り開始時刻）
  - `GRAND_AVALANCHE_CAM_SEC: 4.2` / `UPGRADE_AVALANCHE_CAM_SEC: 4.5` / `MINI_AVALANCHE_CAM_SEC: 2.6`
- **`JackpotSystem.ts`:**
  - `export type RouletteForceMode = 'normal' | 'mini' | 'mini_upgrade' | 'grand';`
  - `startRoulette(mode: RouletteForceMode = 'normal'): void` に変更（`forceGrand: boolean` を置換）。
  - `setHandlers` に `onMiniPreview: (amount: number) => void` および `onUpgradeBlackout: () => void`、`onBlackoutRumble: (intensity: number, triggerHaptic: boolean) => void` を追加（または `EventBus` 経由で統一）。
  - `onPayout` コールバックペイロードを整理し、`JpPayoutPayload`（`kind`, `amount`, `isAvalanche`, `isGrand`, `isUpgrade`, `useJpBgm`）として渡す。
- **`SoundEngine.ts`:**
  - `stopFanfare(fadeSec = 0.03): void` を追加し、`activeFanfare?.stop(fadeSec)` を呼べるようにする（プチュン割り込み時やリセット時に安全停止）。
- **`SlotSystem.ts` との整合:**
  - スロットの `sp_blackout`（`777` や奇数確変時の `BLACKOUT` フェーズ）も、突入シェイク・後半地鳴り・解除時シェイクの共通演出タイムラインに接続する。
  - `777` 当選時は `slot:win` で払い出しを開始すると同時に `jackpotSystem.startRoulette('normal')` が呼ばれ、カメラ優先度マシンにより `JP_ROULETTE` が引き継ぐ。

---

## 3. 柱 2 — カメラシェイク（画面振動）＆ バイブレーション（スマホ振動）

### 3.1 カメラシェイク機構（`CameraDirector` 加算・減衰設計）

#### 課題と基本方針
現行 `CameraDirector.ts`（L173-181）のシェイク実装は単一タイマー（`shakeTimer`）を `/ 0.35` で固定除算しているため、0.8秒などの長尺シェイクで減衰カーブが破綻する。これを **「ベースカメラ計算から完全に独立した加算レイヤー」** として再設計する。

#### インターフェース設計
```ts
export interface ShakeOptions {
  readonly exponent?: number;    // 減衰カーブ指数（デフォルト: 2.0）
  readonly frequencyHz?: number; // 振動周波数 Hz（デフォルト: 38）
}

// CameraDirector 公開メソッド
public triggerCameraShake(intensity: number, durationMs: number, options?: ShakeOptions): void;
public setRumbleShake(intensity: number): void;
public clearAllShakes(): void;
public setShakeEnabled(enabled: boolean): void;
```
※ 既存呼び出し互換のため `triggerShake(intensity, durationSec)` は `triggerCameraShake(intensity, durationSec * 1000)` への薄いラッパーとして残してもよい。

#### 合成・復帰アルゴリズム
1. 毎フレーム `CameraDirector.update(dtSeconds)` の前半で、優先度ステートマシンに基づきベース位置 `this.currentPos`、注視点 `this.currentTarget`、画角 `this.camera.fov` を確定させる（**シェイクは `currentPos` / `currentTarget` を一切書き換えない**）。
2. 設定 `shakeEnabled === false` の場合、または `activeShakes` が空かつ `rumbleIntensity <= 0` の場合、`this.camera.position.copy(this.currentPos)` とし、オフセットは厳密に `(0, 0, 0)` となるため、**終了後は 1 ピクセルのズレもなく元のカメラ座標へ戻る**。
3. シェイク有効時は以下の通り合成オフセットを算出する：
   - **アクティブ衝撃シェイク（`activeShakes[]`）:** 各エントリについて `progress = clamp(elapsedMs / durationMs, 0, 1)`、`envelope = Math.pow(1 - progress, exponent)`、現在振幅 `amp = intensity * envelope` を計算。最大同時エントリ数は `6` 程度とし、`elapsedMs >= durationMs` で除去。
   - **地鳴りシェイク（`rumbleIntensity`）:** 暗転後半などに `setRumbleShake()` で与えられる連続振動値。
   - **合算と上限クランプ:** `totalAmp = Math.min(0.28, rumbleIntensity + sum(activeAmp))`（画面酔い・クリッピング防止のため `MAX_SHAKE_OFFSET = 0.28m` で上限クランプ）。
   - **ローカル軸オフセット適用:** カメラの現在向きベクトル（`forward = normalize(currentTarget - currentPos)`）からローカル右方向 `right = normalize(cross(forward, up))` および上方向 `camUp = cross(right, forward)` を算出し、位相の異なる複数サイン波合成（フレームレート非依存：`sin(shakeClock * freq1) * 0.65 + sin(shakeClock * freq2) * 0.35` 等）で `(offsetX, offsetY)` を生成し、`camera.position` にのみ加算する。
   - `camera.lookAt(this.currentTarget)` は最後に実行する（または `camera.position` と `lookAt` の微小オフセット双方を平行移動させて平行揺れを保つ設計でも可。平行移動にする場合は `lookAtTarget = currentTarget + offset * 0.35` とすると回転酔いが少ない）。

#### 演出別カメラシェイクプリセット一覧

| 演出トリガー | 呼び出し種別 | `intensity` | `durationMs` | `exponent` / 挙動 | 狙い |
| :--- | :--- | :---: | :---: | :--- | :--- |
| **ブラックアウト（プチュン突入）** | `triggerCameraShake` | `0.16` | `250` | `2.6`（鋭く減衰） | 電源が落ちたような瞬間的ショック |
| **暗転後半の溜め（1.5s〜3.2s）** | `setRumbleShake` | `0.010 → 0.048` | 連続（1.7s） | 二次曲線で漸増（逆転時は上限 `0.052`） | 筐体が震える重低音・予兆の高まり |
| **暗転明け グランドJP解放** | `triggerCameraShake` | `0.20` | `800` | `1.8`（余韻長め） | 全灯レインボーと雪崩開始の最大衝撃 |
| **暗転明け 逆転昇格JP解放** | `triggerCameraShake` | `0.22` | `800` | `1.7`（最大級） | 逆転大爆発のカタルシス |
| **ミニJP（通常当選）** | `triggerCameraShake` | `0.085` | `350` | `2.0` | テンポを損なわない心地よい中衝撃 |
| **スロット大当たり（通常／確変）** | `triggerCameraShake` | `0.075` | `350` | `2.0` | 3リール揃い時の爽快フィードバック |
| **スロット `777` 当選** | `triggerCameraShake` | `0.10` | `400` | `2.0` | JP直行の特別感 |

### 3.2 バイブレーション機構（新規 `src/core/HapticsManager.ts`）

#### 安全ラッパー設計
`navigator.vibrate()` は Android Chrome 等では動作するが、PC ブラウザや iOS Safari では未定義または例外・無視となる。以下の安全ラッパーを用意する。

```ts
export type HapticPatternKey =
  | 'blackoutStart'
  | 'blackoutRumble'
  | 'grandJpRelease'
  | 'upgradeGrandRelease'
  | 'miniJpWin'
  | 'slotWin'
  | 'reachSuper';
```

- **対応判定:** `private readonly isSupported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';`
- **実行処理:** `!this.enabled || !this.isSupported || document.hidden` なら即時リターン。実行時は `try { navigator.vibrate(pattern); } catch { /* 非対応環境では静かにスキップ */ }` とする。
- **キャンセル処理:** `cancel()` メソッドで `try { navigator.vibrate(0); } catch {}` を呼ぶ。設定 OFF 切替時、および `visibilitychange === 'hidden'` / `pagehide` 時に自動キャンセルし、バックグラウンド移行後の意図しない振動残りを防ぐ。

#### 演出別バイブレーションパターン（ミリ秒配列）

| パターンキー | `navigator.vibrate()` 引数（ms） | 演出対応 |
| :--- | :--- | :--- |
| `blackoutStart` | `[90]` | プチュン突入の鋭い単発ショック |
| `blackoutRumble` | `[25, 95, 35, 85, 45, 70, 60]` | 暗転後半の鼓動・徐々に間隔が狭まり強まる震え（計約 415ms） |
| `grandJpRelease` | `[140, 50, 100, 40, 220]` | グランドJP解放（ダ・ダン・ドーン！の3連強振動） |
| `upgradeGrandRelease` | `[160, 45, 120, 45, 280]` | 逆転昇格グランドJP解放（最大強振動） |
| `miniJpWin` | `[70, 40, 90]` | ミニJP通常当選（軽快な2連振動） |
| `slotWin` | `[60, 35, 80]` | スロット大当たり（中振動） |
| `reachSuper` | `[35, 50, 35]` | 強リーチ突入時の合図（任意・控えめ） |

### 3.3 設定連携
- `SaveManager.ts` の `PersistedSettings` に **`shakeAndVibrateEnabled: boolean`**（デフォルト `true`）を追加し、`localStorage` に永続化する。
- 設定モーダル（`HudOverlay.ts`）に **「画面シェイク・振動：ON / OFF」** トグルボタンを追加する。
- OFF にした場合、`CameraDirector.setShakeEnabled(false)`（実行中シェイクも即クリア）と `HapticsManager.setEnabled(false)`（実行中バイブも即キャンセル）を即時反映する。

---

## 4. 柱 3 — スロットリーチ時のカメラ注目演出 ＆ カメラ優先度ステートマシン

### 4.1 カメラ優先度ステートマシン（`CameraDirector.ts` 刷新）

#### 設計思想：単一上書き方式から「クレーム（要求スロット）優先度解決方式」へ
現行の `cameraDirector.setMode(nextMode)` は各システム（タイトル・スロット・JP・ブラックアウト）が単一変数 `this.mode` を上書きするため、例えば「スロット注目中にJPが始まる」「ブラックアウト明けに戻る先を見失う」といった競合や戻り忘れが起きやすい。  
そこで、各演出システムが自分の **要求スロット（`CameraClaimSource`）** を登録・解除し、`CameraDirector` が毎フレーム **最も優先度の高い有効クレームを自動解決する** 仕組みを導入する。

#### クレーム種別と優先度テーブル

| 優先度 | `CameraMode` | `CameraClaimSource` | 発行・解除タイミング | 備考 |
| :---: | :--- | :--- | :--- | :--- |
| **6 (最高)** | `TITLE_DEMO` | `'title'` | 起動時に登録、スタート時に解除 | タイトル画面表示中は常に最優先 |
| **5** | `BLACKOUT_ZOOM` | `'blackout'` | ブラックアウト開始時に登録、暗転明け時に解除 | 暗転直前に有効だった下位モード（`ROULETTE` / `SLOT_REACH_*` / `PLAY`）を `blackoutAnchorMode` として保持し、そこを基準にズーム |
| **4** | `JP_ROULETTE` | `'roulette'` | `jp:start` で登録、結果確定時（暗転突入または雪崩移行）に解除 | 上部ルーレット（`Y=4.70`）注視 |
| **3** | `JP_AVALANCHE` | `'avalanche'` | 雪崩払い出し開始時に登録、タイマー終了時に解除 | 手前落とし口ローアングル |
| **2** | `SLOT_REACH_HIGH` / `SLOT_REACH_NORMAL` | `'slot'` | `slot:reach` で登録、ハズレ復帰／当たり保持終了時に解除 | 期待度に応じた 2 段階注目 |
| **1 (基底)** | `PLAY_DEFAULT` | （デフォルト） | 解除不要（常に基底フォールバック） | **上位クレームが全て解除されれば必ず通常プレイカメラへ自動復帰** |
| **独立層** | `CAMERA_SHAKE` | （加算レイヤー） | `triggerCameraShake` / `setRumbleShake` | 優先度解決後の最終座標にのみ加算。全モードと非競合 |

#### 優先度解決・状態遷移図

```mermaid
flowchart TD
    Resolve["毎フレーム: アクティブなクレーム集合を評価"] --> P6{"title クレームあり?"}
    P6 -- Yes --> M6["TITLE_DEMO (優先度6)"]
    P6 -- No --> P5{"blackout クレームあり?"}
    P5 -- Yes --> M5["BLACKOUT_ZOOM (優先度5)<br/>※下位アクティブ状態基準でズーム"]
    P5 -- No --> P4{"roulette クレームあり?"}
    P4 -- Yes --> M4["JP_ROULETTE (優先度4)"]
    P4 -- No --> P3{"avalanche クレームあり?"}
    P3 -- Yes --> M3["JP_AVALANCHE (優先度3)"]
    P3 -- No --> P2{"slot クレームあり?"}
    P2 -- Yes --> M2["SLOT_REACH_HIGH / NORMAL (優先度2)"]
    P2 -- No --> M1["PLAY_DEFAULT (優先度1: 基底)"]

    M6 & M5 & M4 & M3 & M2 & M1 --> EffectGate{"effectCameraEnabled?"}
    EffectGate -- "OFF (酔い対策)" --> SafeCamera["JP_ROULETTEのみ定位置許可<br/>他演出カメラはPLAY_DEFAULT(または静止)へ置換"]
    EffectGate -- "ON" --> Lerp["currentPos / currentTarget / FOV をスムーズ補間"]
    SafeCamera --> Lerp
    Lerp --> ShakeLayer["独立加算層: CAMERA_SHAKE 適用<br/>(shakeEnabled時のみ)"]
```

#### 原子遷移メソッド
`transitionClaim(releaseSource, nextSource, nextMode)` を用意し、例えば「ブラックアウト終了 → 雪崩カメラ開始」や「リーチ注目終了 → ルーレット開始」で 1 フレームだけ `PLAY_DEFAULT` へガタつく現象を完全に防ぐ。

### 4.2 スロットリーチ注目カメラの詳細仕様

#### 対象ワールド座標（現行 `AssetRegistry.ts` 準拠）
- `slot_unit` 配置座標：中心 `(0, 3.16, -1.28)`（`CONFIG.CABINET.BACK_WALL_Z + 0.22`）、外形幅 `2.24m` × 高さ `0.84m`。
- 通常プレイカメラ（参考）：
  - PC 横（`aspect >= 1.0`）：`pos(0, 4.05, 5.45)`, `target(0, 1.15, -0.35)`, `FOV = 45°`
  - スマホ縦（`aspect < 1.0`）：`dist = clamp(4.75 / (2 * aspect * tan(27°)), 7.6, 11.8)`, `target(0, 1.2, -0.35)`, `FOV = 54°`

#### 期待度別 2 段階ズーム仕様

| リーチ段階 | 適用条件 | PC 横アングル目安 | スマホ縦アングル目安 | `lerpSpeed` | 演出意図 |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **`SLOT_REACH_NORMAL`**<br>（通常リーチ注目） | `reachType === 'normal'` かつ `!gameState.feverMode` | `pos(0, 3.65, 3.65)`<br>`target(0, 2.30, -0.95)`<br>`FOV = 42°` | `pos(0, 3.65, 5.10)`<br>`target(0, 2.25, -0.95)`<br>`FOV = 50°` | `4.2` | 盤面下部の気配を残しつつスロットを少し大きく映す軽めの注目 |
| **`SLOT_REACH_HIGH`**<br>（強／確変リーチ注目） | `reachType === 'long' \| 'sp_blackout'` **または** `gameState.feverMode === true` | `pos(0, 3.38, 2.35)`<br>`target(0, 2.95, -1.18)`<br>`FOV = 38°` | `pos(0, 3.45, 3.65)`<br>`target(0, 2.88, -1.18)`<br>`FOV = 46°`（横幅 `2.24m` が左右に見切れない距離を動的保障） | `4.8` | 3連ドラムの回転と停止の瞬間を画面主役に据える迫力ズーム |

#### ライティング強調（`LightingController.ts`）
`LightingController` の `REACH` 状態に `reachTier: 'normal' | 'high'` を導入（`setReachTier(tier)`）し、2 段階の明暗メリハリをつける。

| 項目 | `REACH`（通常） | `REACH`（強／確変 `high`） |
| :--- | :---: | :---: |
| `scene.environmentIntensity` | `0.20` | `0.11` |
| `hemi.intensity` | `0.26` | `0.14` |
| `mainDir.intensity` | `0.58` | `0.32` |
| `slotSpot.intensity`（スロット集中スポット） | `0.85` | **`1.38`** |
| `envEmissiveScale`（背景ゲーセン発光） | `0.55` | **`0.24`** |
| 筐体 LED | 青〜白の高速点滅（`1.30〜1.85`） | 青／白／マゼンタ系（確変時）の激しい脈動点滅（`1.45〜2.15`） |

#### 復帰タイミングとプレイ継続性
1. **ハズレ時（`slot:lose`）:**
   - 現行 `SlotSystem.ts` の `RESULT_HOLD`（ハズレ時 `0.45s`）と連動し、`slot:lose` 発火から `0.12s` 後（外れ目を見せてすぐ）に `cameraDirector.clearClaim('slot')` を実行し、`lerpSpeed = 6.8` で **`0.4〜0.55秒` 程度** で素早く `PLAY_DEFAULT` へ復帰する。
   - 照明は `slot:lose` 時に即座に `restoreBasePreset()` で戻す。
2. **大当たり時（`slot:win`）:**
   - **通常／確変／ボール当たり:** `1.10s` 間だけ結果のリール揃いを見せてから `clearClaim('slot')` を呼び、`lerpSpeed = 4.2` で滑らかに通常カメラへ戻る。
   - **`777` 当選:** `jackpotSystem.startRoulette('normal')` により `JP_ROULETTE`（優先度 4）が即座にクレームされるため、`slot` クレーム解除時も通常カメラへ引き戻されずそのままルーレットへ直行する。
3. **注目中のメダル投入操作（フリーズ・誤動作ゼロ）:**
   - リーチ注目中も `controls.setInputBlocked(true)` は **絶対に呼ばない**。
   - 現行 `TouchControls.ts` は DOM キャンバス幅に対する正規化座標（`clientX / rect.width`）でシューター `X` を計算しているため、カメラがスロットへズーム中であっても **手動投入・ドラッグ照準・長押し連射・キーボード移動・自動スイング・自動投入のすべてが通常通り動作し続ける**。
   - `SlotSystem` で連続保留が回り次のスピンが始まった場合は、`slot:spinStart` 時点で古い復帰タイマーをキャンセルし、リーチ非成立なら通常カメラへ戻る。

### 4.3 設定連携（酔い対策：`effectCameraEnabled`）
- `SaveManager.ts` の `PersistedSettings` に **`effectCameraEnabled: boolean`**（デフォルト `true`）を追加する。
- 設定モーダル（`HudOverlay.ts`）に **「演出カメラ（ズーム）：ON / OFF」** トグルを追加する。
- **OFF 時の動作ポリシー（視認性と酔い対策の両立）:**

| カメラモード | `effectCameraEnabled === true` | `effectCameraEnabled === false`（酔い対策モード） |
| :--- | :--- | :--- |
| `PLAY_DEFAULT` | 通常俯瞰カメラ | 通常俯瞰カメラ（常時維持） |
| `SLOT_REACH_NORMAL / HIGH` | スロットへズームイン | **無効（通常カメラのまま固定。照明・バナーのみ演出）** |
| `BLACKOUT_ZOOM` | 3.2秒かけてじわじわズーム | **ズーム無効（暗転直前の固定位置で静止）** |
| `JP_AVALANCHE` | 手前落とし口ローアングル | **無効（通常カメラのまま大量雪崩を俯瞰）** |
| `JP_ROULETTE` | ルーレット注視アングルへ移動 | **定位置視認アングルへは移動を許可**（通常カメラでは上部ルーレット `Y=4.70` が見切れて抽選結果が見えないため、余計な揺れ・ズームなしの固定視認位置へ滑らかに移動） |
| `TITLE_DEMO` | 緩やかなデモオービット | オービット揺れを停止し、筐体正面の静止構図を表示 |

---

## 5. 柱 4 — チュートリアル・遊び方解説機能

初めて触るプレイヤーが操作やルールに迷わず楽しめ、いつでも見返せる **2 段構えの解説機能** を設計する。

### 5.1 初回プレイ向け・簡潔ステップガイド（新規 `src/ui/TutorialOverlay.ts`）

#### 発動条件・ライフサイクル
- **自動起動:** `SavePayload.tutorialCompleted === false` の状態で、タイトル画面「タップしてスタート」を押下した直後に自動起動する。
- **既読管理:** 「スキップ」または最終ステップ「ゲームを始める！」を押した瞬間に `tutorialCompleted = true` を設定し、`saveManager.saveNow()` で `localStorage` に即時保存する。2回目以降の起動時は表示されない。
- **再表示導線:** 設定モーダルの「セーブデータをリセット」実行時に `tutorialCompleted = false` へ初期化されるほか、設定モーダル内の「初回ガイドをもう一度見る」ボタンおよび隠しデバッグ `[9]` からいつでも再表示できる。
- **入力保護:** ガイド表示中は `syncInputBlockState()` により背面へのメダル誤投入をブロックする。

#### 5 ステップ構成

| ステップ | タイトル | 画面ハイライト対象 | 表示説明文（要約） |
| :---: | :--- | :--- | :--- |
| **1 / 5** | **メダルの投入と照準** | 下部操作エリア＆自動操作ボタン（`[data-hud="auto-controls"]` 周辺） | 画面を左右ドラッグ（PCはマウス／`A``D`・`←``→`）で発射位置を狙い、タップ／クリック／`Space` でメダルを投入！長押しで連射、下のボタンで自動投入もできます。 |
| **2 / 5** | **チャッカー＆スロット保留** | 左上「スロット保留」8ランプ（`[data-hud="stock-dots"]`）＋盤面中央チャッカーガイド枠 | 上段手前のゲート（チャッカー）をメダルが通るとスロットが回転！保留は最大 8 個まで貯まり、ランプの色（青→緑→赤→虹）が熱いほど大当たり期待度アップ！ |
| **3 / 5** | **ボールを落としてJPルーレット** | 右上「グランドJP ＆ ボールステップ」（`[data-hud="step-dots"]` 含むJPカード） | 盤面の光るボールを手前に 3 個落とす（またはスロット `777`）と JP ルーレットが発動！大量メダルが降ってくる「グランドJP」を目指そう。 |
| **4 / 5** | **確変＆激アツ演出の見どころ** | 画面上部中央（3Dスロット付近のガイド枠）＆確変バッジ領域 | 奇数揃いで「確変（FEVER）」に突入し当選率が大幅アップ！リーチ中の突然の消灯「ブラックアウト」や、ミニJP停止からの「逆転昇格」に大注目！ |
| **5 / 5** | **ヘルプ＆無料リチャージ** | 右上アクションボタン群（`?` ヘルプ・`⚙️` 設定） | メダルが 0 枚になっても「無料リチャージ（+30枚）」で何度でも遊べます。詳しいルールや演出の ON/OFF は右上の `?` や `⚙️` からいつでも確認できます！ |

#### UI / UX 仕様
- **スポットライトハイライト:** 対象 DOM 要素（または 3D 領域の画面比率矩形）の `getBoundingClientRect()` を取得し、暗幕オーバーレイ（`rgba(4, 8, 18, 0.76)`）＋発光枠（`box-shadow: 0 0 0 9999px rgba(4, 8, 18, 0.76)` または SVG マスク）で該当箇所をくり抜き強調する。`ResizeObserver` / `window.resize` で PC 横・スマホ縦のレイアウト変化に即時追従する。
- **カード配置:** ハイライト矩形が画面上半分なら説明カードを下半分の安全領域へ、下半分なら上半分へ自動配置し、ハイライト対象とカードが重ならないようにする。
- **操作ボタン:** 進捗表示（`1 / 5` ドット）、「スキップ」ボタン、「戻る」ボタン、「次へ（最終は：ゲームを始める！）」ボタン。
- **キーボード操作:** `ArrowRight` / `Enter` / `Space` で次へ、`ArrowLeft` で戻る、`Escape` でスキップ。

### 5.2 いつでも開ける「遊び方・ヘルプ」モーダル（新規 `src/ui/HelpModal.ts`）

#### 起動導線（3 箇所）
1. **タイトル画面右上:** `TitleOverlay.ts` の右上 `⚙️` ボタンの左隣に `?`（遊び方）ボタンを追加。
2. **プレイ画面 HUD 右上:** `HudOverlay.ts` の `top-actions`（`🔊`・`?`・`⚙️`）に `?` ボタンを追加。
3. **設定モーダル内:** `HudOverlay.ts` の設定モーダル内に「📖 遊び方・ルールを見る」ボタン（押すと設定モーダルを閉じてヘルプモーダルを開く）および「🎓 初回ガイドをもう一度見る」ボタンを追加。
- ※ PC 向け補助として、`H` キーまたは `?`（`Shift + /`）キーでもトグル可能にする。

#### 4 タブ構成詳細

| タブ名 | 掲載内容 |
| :--- | :--- |
| **1. 基本操作** | ・PC 操作（マウス移動／`A``D`・`←``→` 照準、左クリック／`Space` 投入・長押し連射）<br>・スマホ操作（下部スワイプ照準、タップ投入、長押し連射）<br>・便利機能（自動スイング、自動投入、0枚時「無料リチャージ +30枚」）<br>・画面表示の見方（所持メダル、グランドJP値、ボールステップ、スロット保留） |
| **2. スロット・確変** | ・チャッカー通過で保留最大8個（満タン通過は `+2枚` ボーナス）<br>・保留色期待度：青 ＜ 緑 ＜ 赤 ＜ 虹（先読み示唆）<br>・配当＆恩恵一覧表：<br>　- `222 / 444 / 666`（偶数）：`20枚`（確変中なら通常へ戻る）<br>　- `111 / 333 / 555`（奇数）：`28枚` ＋ **確変（FEVER）突入／継続**<br>　- `BALL` 揃い：`12枚` ＋ **特殊ボール 1個追加投下**<br>　- `777`：`50枚` ＋ **ダイレクト JP ルーレット**<br>・通常時（約 `1/12`）vs 確変時（約 `1/3.5`・継続率約 `72%`）の比較<br>・リーチ演出（通常・ロング・激アツブラックアウト） |
| **3. ボール・JP** | ・特殊ボール：開始時1個・投入50枚ごと・`BALL`揃いで追加。左右ガターへ落ちても上部から自動再ドロップ救済。<br>・手前落下で `+15枚` ＋ ボールステップ `+1`（3ステップ到達で JP ルーレット発動）。<br>・12ポケット構成表：`GRAND JP`（1枠 / 蓄積全額 `300〜1,500枚`）、`MINI JP`（2枠 / `120枚`）、`確変40`（2枠 / `40枚`＋確変）、`WIN 60`（3枠 / `60枚`）、`WIN 30`（4枠 / `30枚`）。<br>・**グランドJP限定ブラックアウト＆逆転昇格:** ミニJP通常は暗転なしでテンポ良く払い出し、グランドJP直撃時は予告なくプチュン暗転！さらにミニJP獲得表示の直後に突然プチュンして「逆転昇格！！」になる激アツルートあり。 |
| **4. 設定・キー操作** | ・各種設定の説明（画面シェイク・振動 ON/OFF、演出カメラズーム ON/OFF、描画品質 自動/高画質/軽量、BGM/SE 音量調整）。<br>・PC ショートカットキー表（`A`/`D`・`←`/`→`、`Space`、`?`/`H`、`Esc`）。<br>・ガイド再表示ボタン（「初回ガイドをもう一度見る」）。 |

#### 誤投入防止とスマホ縦・PC横レスポンシブ仕様
- **入力ブロック一元化:** `main.ts` に `syncInputBlockState()` を設け、以下の論理和で `controls.setInputBlocked(...)` を制御する：
  ```ts
  const isBlocked =
    titleOverlay.isVisible() ||
    hud.isModalOpen() ||
    helpModal.isOpen() ||
    tutorialOverlay.isActive();
  controls.setInputBlocked(isBlocked);
  ```
  また `TitleOverlay` の `isSettingsOpen`（または `isAnyModalOpen`）にも `helpModal.isOpen()` を含め、タイトル上でヘルプを開いた状態で `Space` / `Enter` を押しても誤スタートしないようにする。
- **スマホ縦画面スクロール対策（重要）:** `index.html` の `body` に `touch-action: none` が指定されているため、ヘルプモーダルおよび設定モーダルのスクロールコンテナには必ず **`touch-action: pan-y; overscroll-behavior: contain; -webkit-overflow-scrolling: touch;`** を指定し、モーダル内での縦スワイプスクロールが確実に効くようにする。
- **見切れ防止レイアウト:** モーダル本体は `width: min(520px, 100%); max-height: min(86vh, 86dvh); display: flex; flex-direction: column;` とし、ヘッダー（タイトル＋閉じるボタン）とタブバーは固定、本文コンテンツ領域のみ `flex: 1; min-height: 0; overflow-y: auto;` で縦スクロールさせる。

---

## 6. 既存システムとの整合性・スキーマ変更・影響ファイル

### 6.1 セーブデータスキーマ変更（`src/storage/SaveManager.ts`）
`SAVE_STORAGE_KEY = 'coin_pusher_save_v1'` および `SAVE_SCHEMA_VERSION = 1` は維持したまま、以下のオプショナル互換フィールドを追加する（既存ユーザーのセーブを破壊しない）。

```ts
export interface PersistedSettings {
  // ...既存フィールド維持...
  shakeAndVibrateEnabled: boolean; // 新規（デフォルト: true）
  effectCameraEnabled: boolean;    // 新規（デフォルト: true）
}

export interface SavePayload {
  // ...既存フィールド維持...
  tutorialCompleted: boolean;      // 新規（デフォルト: false）
}
```

- **既存セーブ読み込み時のマイグレーションルール:**
  - `shakeAndVibrateEnabled`: `typeof parsed.settings?.shakeAndVibrateEnabled === 'boolean' ? parsed.settings.shakeAndVibrateEnabled : true`
  - `effectCameraEnabled`: `typeof parsed.settings?.effectCameraEnabled === 'boolean' ? parsed.settings.effectCameraEnabled : true`
  - `tutorialCompleted`: `typeof parsed.tutorialCompleted === 'boolean' ? parsed.tutorialCompleted : (parsed.stats?.totalInserted ?? 0) > 0`
    - *意図:* すでに1枚でもメダル投入済みの既存プレイヤーには突然チュートリアルを出さず、完全新規（または「セーブデータをリセット」直後）のプレイヤーのみ初回自動ガイドを表示する。
- **リセット時（`resetAll()`）:** `tutorialCompleted: false`、`shakeAndVibrateEnabled: true`、`effectCameraEnabled: true` へ戻る。

### 6.2 設定モーダル UI 更新（`src/ui/HudOverlay.ts`）
既存「サウンド」「描画品質」の間に **「演出・カメラ」** セクションを追加し、さらに下部アクションにヘルプ・ガイド導線を追加する。
- **「演出・カメラ」セクション:**
  - トグルボタン 1：`📳 画面シェイク・振動：ON / OFF`（`data-hud="shake-vibrate-btn"`）
  - トグルボタン 2：`🎥 演出カメラ（ズーム）：ON / OFF`（`data-hud="effect-camera-btn"`）
- **「ヘルプ・ガイド」アクション行:**
  - `📖 遊び方・ルールを見る`（ヘルプモーダル起動）
  - `🎓 初回ガイドをもう一度見る`（設定を閉じ初回5ステップガイド起動）

### 6.3 オーディオ同期タイミングまとめ

| シーン／イベント | `SoundEngine` の挙動 | 備考 |
| :--- | :--- | :--- |
| JPルーレット回転中 | 直前 BGM（通常／確変）を維持し、`setBgmDuckLevel(0.65)` | ピン弾き音を聴きやすくする |
| ミニJP（通常当選）確定 | `setBgmDuckLevel(1.0)` + `playFanfare(false)` | **`bgm_jp` には切り替えない** |
| ミニJP 逆転昇格フェイク中 | 直前 BGM（`0.65`）維持 ＋ 軽い確認SE | `bgm_jp` には切り替えない |
| グランドJP直撃／逆転 プチュン突入 | `setBgmDuckLevel(0, true)` + `stopFanfare(0.02)` + `playBlackout()` | 完全無音の後に重低音ドローン |
| 暗転明けグランドJP解放 | `setBgmDuckLevel(1.0)` + `setBgmScene('jackpot')` + `playFanfare(true)` | ここで初めて `bgm_jp` へクロスフェード |
| 雪崩払い出し＆カメラ終了後 | `jpBgmActive = false` → `syncBgmScene()` | 通常または確変 BGM へ復帰 |

### 6.4 影響ファイル一覧（変更予定／新規作成予定）

| 区分 | ファイルパス | 主な役割・変更内容 |
| :--- | :--- | :--- |
| **新規** | `src/core/HapticsManager.ts` | `navigator.vibrate` 安全ラッパー、パターン定義、設定／非表示時停止 |
| **新規** | `src/ui/HelpModal.ts` | 4タブ式「遊び方・ヘルプ」モーダル（スクロール・PC/スマホ対応） |
| **新規** | `src/ui/TutorialOverlay.ts` | 初回5ステップ・スポットライトガイド UI |
| **変更** | `src/core/Config.ts` | 逆転昇格率、各待ち時間、シェイク・リーチカメラ定数の追加 |
| **変更** | `src/core/EventBus.ts` | `jp:miniPreview` 追加、`jp:result`（`isUpgrade`）、`slot:reach`／`jp:start` 拡張 |
| **変更** | `src/storage/SaveManager.ts` | `shakeAndVibrateEnabled`, `effectCameraEnabled`, `tutorialCompleted` 追加・移行 |
| **変更** | `src/audio/SoundEngine.ts` | `stopFanfare()` 追加 |
| **変更** | `src/game/JackpotSystem.ts` | 3パターン分岐・逆転昇格フェーズ（`MINI_UPGRADE_WAIT` / `JP_UPGRADE_BLACKOUT`） |
| **変更** | `src/render/CameraDirector.ts` | 優先度ステートマシン化、加算減衰シェイク＋地鳴り、リーチ2段階カメラ、酔い対策OFF |
| **変更** | `src/render/LightingController.ts` | `REACH` 2段階強調（通常／強リーチ背景減光＆スポット強化） |
| **変更** | `src/ui/TitleOverlay.ts` | `?` ヘルプボタン追加、モーダル開閉中の誤スタート防止連携 |
| **変更** | `src/ui/HudOverlay.ts` | `?` ヘルプボタン、設定モーダル新トグル＆導線、デバッグパネル `[1]〜[0]` 拡張、バナー即時消去 |
| **変更** | `src/ui/TouchControls.ts` | `DebugKey` `'1'〜'9'|'0'` 拡張、ヘルプショートカット（`?`/`H`）対応（任意） |
| **変更** | `src/main.ts` | 各新規システム統合、JP3パターンタイムライン接続、リーチカメラ復帰制御、`syncInputBlockState` |

---

## 7. 隠しデバッグモードの拡張案

現行のトグル方法（PC：`Shift + D`、モバイル／PC共通：右下バージョン表記を 2 秒以内に 5 回連続タップ）はそのまま維持し、デバッグキー（`DebugKey`）と画面下部デバッグパネルを以下の **10 ボタン（`1`〜`9`, `0`）** へ拡張する。

### 7.1 デバッグキー＆ボタン割り当て表

| キー / 表示ラベル | 呼び出し処理 | 検証できる内容 |
| :--- | :--- | :--- |
| **`[1] 保留`** | `slotSystem.handleChuckerPass()` | チャッカー通過・保留ランプ色変化（既存） |
| **`[2] BO確変`** | `slotSystem.forceDebugSpin('blackout_fever')` | スロット強リーチカメラ → SPブラックアウト → 確変突入（既存） |
| **`[3] 通常`** | `slotSystem.forceDebugSpin('normal_win')` | スロット通常リーチカメラ → 通常当たり → 復帰（既存） |
| **`[4] ボール`** | `jackpotSystem.spawnDebugEdgeBall()` | 特殊ボール手前落下・JPステップ進行（既存） |
| **`[5] ミニJP通常`** | `jackpotSystem.startRoulette('mini')` | **新規：** 暗転なし・通常/確変BGM継続・中シェイク・120枚払い出し |
| **`[6] ミニ→逆転`** | `jackpotSystem.startRoulette('mini_upgrade')` | **新規：** ミニJP停止→0.9sフェイク→突然プチュン→逆転昇格グランドJP |
| **`[7] グランド直撃`** | `jackpotSystem.startRoulette('grand')` | **新規：** 停止直前予告なしプチュン→地鳴り→暗転明けグランドJP解放 |
| **`[8] リーチカメラ`** | `slotSystem.forceDebugReachTest()`（通常 ⇔ 強を交互実行） | **新規：** リーチ注目カメラ2段階ズーム・ハズレ時0.4〜0.6s復帰・注目中投入テスト |
| **`[9] 初回ガイド`** | `tutorialOverlay.start(true)` | **新規：** 既読フラグを無視して初回5ステップチュートリアルを強制起動 |
| **`[0] 0枚`** | クレジットを `0` にリセット | 無料リチャージボタン表示テスト（旧 `[6]` から移動） |

### 7.2 モバイル縦画面対応レイアウト
- ボタン数が増えるため、`[data-hud="debug-panel"]` は `flex-wrap: wrap; max-width: 100%; justify-content: flex-end; gap: 4px;` とし、スマホ縦画面（幅 390px）でも画面外へはみ出さず 2 段程度に綺麗に折り返す設計とする。
- デバッグ `[8] リーチカメラ` で呼び出す `forceDebugReachTest()` は、偶数回目が「通常リーチハズレ（`['2','5','2']`, `reachType: 'normal'`）」、奇数回目が「ロング強リーチハズレ（`['7','1','7']`, `reachType: 'long'`）」となるよう交互に切り替えると、1つのボタンで 2 段階のズーム差とハズレ復帰の両方を素早く確認でき効率的である。
