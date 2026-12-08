# 3D物理コインプッシャー 一人称アーム＆台パン機能 統合仕様書 (`SPEC_first_person.md`)

> **対象バージョン:** 現行 `ver 2.4.0` → 次期拡張アップデート（Phase 1〜3：`v2.5.0` 〜 `v2.7.0` 相当）  
> **ベース仕様書:** [SPEC.md](./SPEC.md) / [SPEC_presentation_ux.md](./SPEC_presentation_ux.md) / [SPEC_v2.md](./SPEC_v2.md)  
> **段階的タスクリスト:** [TASKS_first_person.md](./TASKS_first_person.md)  
> **ステータス:** 設計確定（実装前レビュー対象）

---

## 1. 概要・位置づけ・設計原則

### 1.1 目的と背景
`ver 2.4.0` までに、物理コア・ブラックアウト＆逆転昇格演出・カメラ優先度ステートマシン・戦略要素 10 種（ヘビーメダル・BET倍率・保留昇格・ガターガード・3種ボール・左右ターゲット・JPコース選択＆ダブルアップ・筐体強化ショップ・3分間チャレンジ）が完成している。

本拡張アップデートでは、**「ゲームセンターの筐体の前に立ち、自分の手でメダルをつまんで投入し、ここぞの場面で筐体を叩く（台パンする）」** という **一人称視点（FPS 風）の身体性と臨場感** を追加する。

### 1.2 設計 3 原則
1. **60fps・ローポリ維持:** 腕モデル（`public/models/fp_arms.glb`）の合計三角形数を **2,000〜3,000 以内**、シャドウ無効（`castShadow = false` / `receiveShadow = false`）に抑え、既存の大量メダル（最大 350 枚 `InstancedMesh`）や Rapier3D 物理ステップと共存して 60fps を死守する。
2. **盤面視界と UI の保護:** PC 横画面（1280×720）およびスマホ縦画面（390×844）の双方で、**手前メダル落下エッジ・中央スロット・特殊ボール・下部 2 段スキルバー** を腕が隠さないカメラ空間配置と、演出注目時の自動退避を徹底する。
3. **既存システムとの完全整合:** 既存の `CameraDirector` 優先度ステートマシン、チルト（台揺らし）スキル＆警戒／TILT ペナルティ、`PersistedSettings`（`coin_pusher_save_v2`）、および 3 分間チャレンジの公平性ルールと矛盾なく統合する。

---

## 2. 柱 1 — Blender MCP による一人称アームモデル制作（`public/models/fp_arms.glb`）

### 2.1 造形デザインとテイスト
フォトリアルな人体表現は近距離の一人称カメラで不気味さ（「不気味の谷」）が出やすいため、本作品のアーケード筐体・ネオン環境（`arcade_env.glb`）に自然に馴染む **スタイライズド（デフォルメの効いた清潔感のあるアーケードゲーム調）** の造形とする。

- **右手（メインアーム）：**
  - 袖口（ダークネイビーのジャケット袖）＋シアン系アクセントのリストバンド＋指抜きゲーミンググローブ着用。
  - 指は「親指」「人差し指」「中・薬・小指（3本まとめブロック）」の 3 分割構造とし、メダルつまみ姿勢・投入リリース姿勢・握り拳（台パン）姿勢を明快かつ低ポリで表現する。
- **左手（サブアーム）：**
  - 画面左下に控えめに配置し、軽量メダルカップを保持（または筐体手前の縁付近へ添える待機姿勢）。
  - 強台パン（長押し解放）時はカップを一旦下げて両手叩き・または左手で縁を支えるモーションへ連動する。
  - **スマホ縦画面（幅 `< 768px` または `aspect < 1.0`）では視界確保を優先し、左手グループ（`FP_LeftArmPivot`）を自動的に非表示（`visible = false`）** とする。

### 2.2 アニメーション実装方式の比較と採用決定

リアルタイム照準追従・高速連打・台パン 1 フレーム同期に対する安定性を検証し、方式 A と方式 B を比較する。

| 評価観点 | 方式 A：階層化リジッドパーツ ＋ Three.js プロシージャル補間（**採用**） | 方式 B：Blender アーマチュア ＋ `AnimationClip` |
| :--- | :--- | :--- |
| **リアルタイムスイング X 追従** | `FP_RightArmPivot` / `FP_RightWristPivot` へ `aimX` を毎フレーム指数補間で直接加算でき、極めて滑らか | `AnimationClip` 再生中の外部ボーン上書き（IK/ブレンド）が煩雑で破綻しやすい |
| **高速連打・自動投入の即時キャンセル** | 進行フェーズを即座に `DROP_RAPID` へ乗り換え、現在姿勢から途切れなく連続スナップ遷移可能 | クリップ間の `crossFadeTo` が 180ms 連打に追いつかず動きが固まりやすい |
| **チャージ震え・強弱連続補間** | `chargeRatio (0..1)` に応じて引き量・震え振幅・指の力を 1 式で連続制御可能 | 固定尺クリップでは長押し任意タイミング離脱や強弱分岐の表現が不自然 |
| **台パンヒットフレーム 1F 同期** | モーション状態機械が `phaseTimer >= HIT_TIME` 到達フレームで同フレームコールバック発火（誤差ゼロ） | 再生時間監視とフレーム跨ぎによる 1〜2 フレームのズレが発生し得る |
| **Blender MCP 自動生成の安定性・負荷** | スキニングウェイト破綻・ボーンロール軸ズレが一切なく、軽量（`SkinnedMesh` 不要・CPU 負荷微小） | MCP 経由でのウェイトペイント自動設定が不安定になりやすく、`SkinnedMesh` 更新コストが乗る |

**結論:** **方式 A（Blender 側でピボット原点と親子階層を厳密に設定した静的メッシュパーツ群として `.glb` を出力し、Three.js 側の `FirstPersonArmsController` でクォータニオン／オイラー／位置の指数補間制御を行う方式）** を採用する。

### 2.3 ノード階層・命名規則・ピボット基準

`AssetRegistry.ts` のノード自動バインド方針（`slot_unit.glb` や `roulette_wheel.glb` と同じ命名ルール）に準拠し、以下の厳格なノード名を定義する。各 `*Pivot` ノードのローカル原点（`0, 0, 0`）を関節回転中心に合わせて Blender 側で設定する。

```text
FP_ArmsRoot
├─ FP_RightArmPivot                (肩〜肘の根元ピボット：全体スイング追従・退避・振り上げ)
│   ├─ FP_RightForearm             (袖＋リストバンド＋前腕メッシュ)
│   └─ FP_RightWristPivot          (手首ピボット：手首スナップ・Yaw狙い・握り角度)
│       ├─ FP_RightHand            (掌＋指抜きグローブ甲メッシュ)
│       ├─ FP_RightThumbPivot      (親指付け根ピボット)
│       │   └─ FP_RightThumb       (親指メッシュ)
│       ├─ FP_RightIndexPivot      (人差し指付け根ピボット)
│       │   └─ FP_RightIndex       (人差し指メッシュ)
│       ├─ FP_RightOtherFingersPivot (中・薬・小指付け根ピボット)
│       │   └─ FP_RightOtherFingers (3本まとめ指メッシュ：開放／拳握り込み)
│       └─ FP_HeldCoinSocket       (親指と人差し指の間：保持コイン用空ノード)
└─ FP_LeftArmPivot                 (左手根元ピボット：縦画面時は visible = false)
    ├─ FP_LeftForearm              (袖＋リストバンド＋左前腕メッシュ)
    └─ FP_LeftWristPivot           (左手首ピボット)
        ├─ FP_LeftHand             (左掌＋指抜きグローブメッシュ)
        ├─ FP_LeftFingersPivot     (左指付け根ピボット)
        │   └─ FP_LeftFingers      (左指メッシュ)
        └─ FP_MedalCup             (軽量ローポリのメダルカップメッシュ＋装飾コイン)
```

### 2.4 ポリゴン予算 ＆ ブルーム白飛び防止 PBR マテリアル仕様

- **ポリゴン上限:**
  - 右手一式（`FP_RightArmPivot` 配下）：**1,400 三角形以内**
  - 左手＋カップ一式（`FP_LeftArmPivot` 配下）：**1,100 三角形以内**
  - モデル全体合計：目標 **2,500 三角形前後**（絶対上限 **3,000 三角形**）。
  - 既存の `AssetRegistry.validateDimensions()` に準拠した寸法検査用 `MODEL_SPECS` エントリ `'fp_arms'` を登録する（`expectedSize` 目安：`[1.10, 0.55, 0.70]`）。
- **白飛び防止 PBR 設定（`UnrealBloomPass` threshold `1.12` / `ACESFilmicToneMapping` exposure `0.96` / `RoomEnvironment` `0.42` 環境下）:**
  - 既存の `configureLoadedMeshes()` は透過以外の全メッシュに `castShadow = true; receiveShadow = true;` を付与するため、**`'fp_arms'` 読み込み時は明示的に全メッシュ `castShadow = false; receiveShadow = false;` へオーバーライド** し、筐体盤面へ不自然な手影が落ちないようにする。

| パーツ | BaseColor (Hex) | `roughness` | `metalness` | `emissive` / 強度 | 狙い |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **肌（指先・手首）** | `#f0c2a2` | `0.78` | `0.00` | `#000000` / `0.0` | テカリや白飛びを抑えたマットな清潔感 |
| **袖（ジャケット）** | `#1e293b` | `0.85` | `0.05` | `#000000` / `0.0` | 暗いゲーセン環境でも筐体と馴染む濃紺 |
| **指抜きグローブ** | `#334155` | `0.72` | `0.08` | `#000000` / `0.0` | 肌・コインとのコントラスト確保 |
| **リストバンドアクセント** | `#0ea5e9` | `0.62` | `0.12` | `#000000` / `0.0` | ブルーム閾値 `1.12` 未満で静かに発色 |
| **保持コイン（`FP_HeldCoin`）** | 動的切替（下記） | `0.30` | `0.85` | チャージ満タン時のみ `0.45` | `BET ×1/×3/×5`・ヘビー色を即座に反映 |
| **メダルカップ** | `#1f2937`（縁 `#f59e0b`） | `0.45` | `0.45` | `#000000` / `0.0` | 左下の控えめなアクセント |

- **仮形状フォールバック:** `public/models/fp_arms.glb` が未配置の場合や読み込み失敗時でも、`AssetRegistry.createFpArmsMesh()` が同一ノード名階層を持つローポリプリミティブ群（`BoxGeometry` / `CylinderGeometry`）を構築して返却し、一切のエラーを出さず動作継続できるようにする。

---

## 3. 柱 2 — 一人称視点のコイン投入・連動モーション

### 3.1 カメラ空間アタッチと深度クリッピング防止

1. **カメラ親子関係の変更:**
   - 現行 [SceneManager.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/render/SceneManager.ts) では `cameraDirector.camera` をシーンへ直接 `scene.add()` していない（RenderPass 参照のみ）。カメラ追従型の一人称アンカーを描画するため、**`this.scene.add(this.cameraDirector.camera)` を実行** し、その子として `fpArmsAnchor: THREE.Group` をアタッチする。
2. **深度クリッピング（`near = 0.1` 貫通）防止ルール:**
   - カメラの `near` クリップ面は `0.1m`（[CameraDirector.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/render/CameraDirector.ts) L92）。
   - アーム全体のローカル配置座標をカメラ前方 **`z ∈ [-0.35, -0.95]`** の範囲内に厳密に収める。これにより通常・振り上げ・叩きつけのどのモーションでも `z > -0.18` へ飛び出さず、近接クリッピング欠けを起こさない。
   - また、最も手前の筐体パーツ（`Camera` 距離 `≈ 4.3m` 以上）より十分手前に位置するため、筐体への物理的見た目貫通も起きない。
   - さらに安全策として、`fpArmsAnchor` 内の全メッシュマテリアルは通常の深度テスト（`depthTest: true`, `depthWrite: true`）で描画し、物理的な距離帯の分離だけで描画破綻ゼロを実現する（専用レンダーパス不要＝ドローコール・レンダーターゲット増なし）。
3. **シェイク慣性連動:**
   - `CameraDirector` がシェイク中、カメラ座標の揺れに対して腕の描画はわずかな遅れ・反動（または `FP_ArmsRoot` の揺れ戻し）を持たせることで、カメラに貼り付いた看板感を消す。

### 3.2 モーションステートマシン（`FirstPersonArmsController.ts`）

```mermaid
stateDiagram-v2
    [*] --> HIDDEN
    HIDDEN --> IDLE: "設定ON かつ PLAY_DEFAULT"
    IDLE --> RETRACTED: "演出カメラ遷移 / タイトル画面"
    RETRACTED --> IDLE: "PLAY_DEFAULT 復帰"

    IDLE --> DROP_NORMAL: "単発投入"
    DROP_NORMAL --> IDLE: "補充完了 (0.28s)"
    DROP_NORMAL --> DROP_RAPID: "連打・長押し・自動投入"
    IDLE --> DROP_RAPID: "自動投入 / 連射"
    DROP_RAPID --> IDLE: "入力終了・追従復帰"

    IDLE --> CHARGE_HOLD: "ヘビーチャージ開始 (ratio > 0)"
    CHARGE_HOLD --> DROP_HEAVY: "チャージ満タン離し (ratio >= 1)"
    CHARGE_HOLD --> DROP_NORMAL: "途中離し (通常フォールバック)"
    DROP_HEAVY --> IDLE: "押し出し復帰 (0.26s)"

    IDLE --> DAIPAN_LIGHT: "台パン短押し"
    IDLE --> DAIPAN_CHARGE: "台パン長押し開始"
    DAIPAN_CHARGE --> DAIPAN_HEAVY: "離して強台パン"
    DAIPAN_LIGHT --> IDLE: "反動復帰 (0.41s)"
    DAIPAN_HEAVY --> IDLE: "反動復帰 (0.38s)"

    DAIPAN_LIGHT --> TILT_RECOIL: "警戒100% TILT発生"
    DAIPAN_HEAVY --> TILT_RECOIL: "警戒100% TILT発生"
    TILT_RECOIL --> IDLE: "TILTペナルティ解除"
```

### 3.3 各モーション仕様詳細

1. **待機（`IDLE`）＆ スイング X 追従:**
   - `TouchControls` から届く照準 `aimX ∈ [-1.35, +1.35]` を正規化値 `normX = aimX / 1.35`（`-1.0 .. +1.0`）に変換し、指数補間（`alpha = 1 - exp(-12 * dt)`）で追従する。
   - **平行移動＋手首 Yaw の併用:** 大きく横へ動かしすぎると画面内へ腕が入り込むため、位置オフセットは PC 横 `normX * 0.16`・スマホ縦 `normX * 0.09` に抑えつつ、`FP_RightArmPivot.rotation.y` / `FP_RightWristPivot.rotation.y` を `-normX * 0.22 rad` 傾けることで、狙っている方向が直感的に分かりつつ中央視界を遮らない。
   - **呼吸揺れ:** `sin(t * 2.2) * 0.005m` の微細な上下揺れ＋ `cos(t * 1.4) * 0.012 rad` のロール揺れを常時加算。
   - **保持コイン同期:** `FP_HeldCoin` は通常時 `scale = 1.0` で `CONFIG.MEDAL.COLOR_X1 / X3 / X5`（`#dca226 / #f97316 / #7dd3fc`）を反映。`credits <= 0`（または残高不足）および台パン動作中は `FP_HeldCoin.visible = false`。
2. **通常投入モーション（`DROP_NORMAL` / 合計 `0.28s`）:**
   - `0.00〜0.08s`（押し出し）：`FP_RightWristPivot` を前傾（`rot.x = -0.32 rad`）させつつ前下方へ `Δz = -0.08m` 送り出す。
   - `0.08〜0.14s`（リリース）：親指・人差し指ピボットを開き（`±0.35 rad`）、コインを非表示化して投下タイミングと視覚を一致させる。
   - `0.14〜0.28s`（リロード）：手首を引き戻しながら次の保持コインを再表示し `IDLE` へ戻る。
3. **高速連打・自動投入（`DROP_RAPID`）:**
   - 長押し連射（`180ms` 間隔）や `autoDrop`（約 `261ms` 間隔）の連続投入時は、完了を待たず `DROP_RAPID` へ乗り換える。
   - `0.14s` 周期のコンパクトな手首スナップ（`Δz = -0.045m`, 指先小開閉）を再生し、投入毎に出る手首ビートでリズミカルに見せる。
4. **チャージ投入・ヘビーメダル（`CHARGE_HOLD` → `DROP_HEAVY`）:**
   - `onChargeProgress(ratio)` で `ratio > 0` になると `CHARGE_HOLD` へ移行。
   - `ratio` が `0 → 1` に進むにつれて `FP_HeldCoin` をブロンズゴールド（`CONFIG.MEDAL.COLOR_HEAVY`）かつ `1.38x` スケールへ滑らかに拡大し、手首を手前（`Δz = +0.07m`, `Δy = +0.03m`）へ引きながら 3 本指を握り込む。
   - `ratio > 0.25` 以降は高周波振動（振幅 `0.006 * ratio`）とコインの控えめな自己発光（`emissiveIntensity: 0.45 * ratio`）を加え、チャージ完了感を視覚化。
   - 発射瞬間（`DROP_HEAVY`, `0.26s`）：腕全体を一気に前へ突き出して（`Δz = -0.14m`）力強く放つ。

### 3.4 カメラ演出状態とレスポンシブ視界確保

#### カメラモード別・表示／退避マトリクス
[CameraDirector.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/render/CameraDirector.ts) の `getEffectiveMode()` と毎フレーム同期する。

| 実効カメラモード | 一人称アーム状態 | 挙動詳細 |
| :--- | :---: | :--- |
| **`PLAY_DEFAULT`** | **表示（`IDLE`〜各動作）** | 通常操作・投入・台パンが可能 |
| **`TITLE_DEMO`** | **退避（`RETRACTED`）** | タイトル背景デモ時は非表示（没入タイトル維持） |
| **`SLOT_REACH_NORMAL` / `SLOT_REACH_HIGH`** | **退避（`RETRACTED`）** | リーチズーム時 `0.25s` で下方向（`y - 0.42`）へフレームアウト。注目中も投入操作自体は背面で継続可能 |
| **`JP_COURSE_SELECT` / `JP_ROULETTE`** | **退避（`RETRACTED`）** | ルーレット正面カメラ時は視界を遮らないよう退避 |
| **`JP_AVALANCHE` / `BLACKOUT_ZOOM`** | **退避（`RETRACTED`）** | 暗転・雪崩鑑賞時は完全に退避 |

#### PC 横画面・スマホ縦画面の配置および下部 UI 非競合ルール

```text
[PC 横画面 1280×720]                         [スマホ縦画面 390×844]
┌────────────────────────────────────┐      ┌──────────────────────┐
│ [左上HUD]      [スロット]   [右上HUD]│      │ [左上HUD]   [右上HUD] │
│                                    │      │                      │
│            [盤面・ボール]           │      │    [ルーレット/ｽﾛｯﾄ]   │
│                                    │      │                      │
│   [左手+ｶｯﾌﾟ]         [右手+ｺｲﾝ]   │      │      [盤面・落下口]    │
│    x=-0.44             x=+0.34     │      │             [右手]    │ ← 左手は非表示
│    y=-0.32             y=-0.26     │      │            x=+0.20   │   (右下寄りに小さく)
├────────────────────────────────────┤      ├──────────────────────┤
│ [スキル] [ﾍﾋﾞｰ] / [ｵｰﾄ] [ver]      │      │ [BET][👊台パン][🛡️][🪙]│ ← 下部2段UI
└────────────────────────────────────┘      │ [自動ｽｲﾝｸﾞ][自動][ver]│   (手はﾊﾞｰの上端より
                                            └──────────────────────┘    右隅に逃がす)
```

| 端末条件 | 左手表示 | 右手基準ローカル座標 `(x, y, z)` | 左手基準ローカル座標 `(x, y, z)` | 全体スケール | 視界保護根拠 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **PC 横 (`aspect >= 1.0`)** | **ON** | `(+0.34, -0.26, -0.58)` | `(-0.44, -0.32, -0.62)` | `1.00` | 手前落下口（画面中央 `x ∈ [-0.25, +0.25]`）の左右外側に逃がす |
| **スマホ縦 (`aspect < 1.0`)** | **OFF** | `(+0.20, -0.34, -0.64)` | `—（非表示）` | `0.78` | 縦長 `fov = 54°` の右下隅のみに収め、下部 2 段バー（下端 `~76px`）と手前落下エッジの上空を開ける |

### 3.5 設定モーダル ＆ セーブデータ連携
- [SaveManager.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/storage/SaveManager.ts) の `PersistedSettings` に以下を追加：
  - `firstPersonArmsEnabled: boolean`（デフォルト **`true`**、`normalizeSettings()` で未定義時は `true` に正規化）。
- [HudOverlay.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/ui/HudOverlay.ts) の設定モーダル「演出・カメラ」セクションへボタンを追加：
  - **`🖐️ 一人称アーム表示：ON / OFF`**（`data-hud="fp-arms-btn"`）
- 設定が `OFF` のときはアームメッシュを即非表示（`HIDDEN`）にし、アニメーション更新処理をスキップする（台パン機能・投入機能自体は従来通り通常動作する）。

---

## 4. 柱 3 — 台パン機能（物理・演出・ペナルティ統合）

### 4.1 既存チルト（台揺らし）スキルとの統合方針
既存の `v2.2.0` で実装した「チルト（台揺らし）スキル」（[main.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/main.ts) の `triggerTiltSkill`、`💥揺 0%` ボタン、`T` キー、警戒ゲージ、TILT 6 秒ペナルティ、強化ショップ `skillMastery`）と独立した別スキルとして併存させると操作過多・バランス二重崩壊を招く。  
そのため、**既存のチルトシステムを「台パン」へと演出・物理・UI のすべてにおいて一本化統合** する。

- **UI・操作統合:**
  - 下部スキルバーのボタン表記：`💥揺 0%` → **`👊台パン 0%`**（モバイル `max-width: 720px` 時はコンパクト表記 **`👊叩 0%`** で横幅維持）。
  - **2 段階の台パン（短押し＝軽台パン / 長押し `0.40s`＝強台パン）：**
    - PC：`T` キー（または右下/スキルバーの台パンボタン）の短押し＝**軽台パン**、`0.40s` 長押し解放＝**強台パン**。
    - スマホ：下部スキルバーの独立ボタン（`👊叩 0%`）のタップ＝軽台パン、長押し `0.40s`＝強台パン。誤爆を防ぐため盤面ドラッグエリアには割り当てず、既存と同じく **クールダウン `1.2s`** を維持する。
    - 一人称チャージ中（ボタン上に小さなオレンジゲージが進み、`0.40s` 到達で拳が震えて `⚡離して強叩き!` 等に発光）。

### 4.2 台パンモーション ＆ ヒットフレーム完全同期

「画面上ではすでに拳が落ちているのに音と振動がズレる」現象を完全に防ぐため、物理・カメラ・SE・パーティクルの発火は操作直後ではなく **`FirstPersonArmsController` が叩きつけ完了（ヒットフレーム）に到達した瞬間のコールバック `onDaipanImpact(power)` から 1 フレームのズレなく同時実行** する。

| パラメータ | 軽台パン（短押し） | 強台パン（`0.40s` 長押し解放） |
| :--- | :---: | :---: |
| **使用手** | 右手拳（`FP_RightOtherFingers` 握り込み） | PC：両手拳 / スマホ：右手大振り |
| **モーション内訳** | 振り上げ `0.11s` → 叩きつけ `0.06s` → **HIT (`t=0.17s`)** → 復帰 `0.24s` | 溜め振り上げ（長押し中）→ 叩きつけ `0.06s` → **HIT (`t=0.06s`)** → 復帰 `0.32s` |
| **アーム OFF 時挙動** | ヒット待機 `0.00s`（即座に `onDaipanImpact('light')` 発火） | ヒット待機 `0.00s`（即座に `onDaipanImpact('heavy')` 発火） |
| **物理インパルス倍率** | `1.00x`（`MedalPool` / `JackpotSystem` 既存チルト係数） | **`1.45x`**（停滞メダル・ボールを力強く前へ動かす） |
| **速度安全クランプ** | 合成速度 `<= 4.2 m/s`, `vy <= 1.8 m/s` | 合成速度 `<= 4.8 m/s`, `vy <= 2.1 m/s`（壁抜け絶対防止） |
| **カメラシェイク** | `triggerCameraShake(0.12, 280)` | `triggerCameraShake(0.19, 380, { exponent: 1.8 })` |
| **バイブレーション** | `daipanLight`: `[50, 25, 65]` | `daipanHeavy`: `[110, 35, 150]` |
| **打撃 SE** | `playDaipan('light')`（`rate 1.05`） | `playDaipan('heavy')`（`rate 0.85`・重低音強め） |
| **衝撃波＆火花** | `burstDaipanSpark(impactX, 0.08, 1.06, 'light')`（18 粒＋細リング） | `burstDaipanSpark(impactX, 0.08, 1.06, 'heavy')`（36 粒＋二重衝撃波リング） |
| **警戒ゲージ加算** | **`+34%`**（ショップ Lv.5 で `+22%`） | **`+56%`**（ショップ Lv.5 で `+40%`） |

※ 警戒ゲージ自然冷却は従来通り **`-7% / 秒`**（[Config.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/core/Config.ts) `TILT_COOL_PER_SEC: 7`）。連続軽台パン 3 回（`34 × 3 = 102%`）または 強台パン 2 回（`56 × 2 = 112%`）で `100%` 到達となり、従来の 3 回連打バランスと整合する。

### 4.3 オーディオ（`se_daipan.mp3` ＋ Web Audio シンセフォールバック）
既存の [AudioAssetManager.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/audio/AudioAssetManager.ts) ＋ [vite.config.ts](file:///c:/Users/qyou9/projects/Coin-pusher/vite.config.ts) の自動検出プラグイン方式をそのまま拡張する：
1. `vite.config.ts` の `AUDIO_ASSET_KEYS` および `AudioAssetManager.ts` の `SeAssetKey` に **`'se_daipan'`** を追加する（`public/audio/se_daipan.mp3` または `.ogg` が配置されていれば 404 なしで自動ロード・無音トリミング・ノーマライズ再生）。
2. 未配置時の Web Audio シンセフォールバック（`SoundEngine.playDaipan(power)`）：
   - ① 超低域サイン波ピッチドロップ（`145Hz → 36Hz`, `0.20s`）：筐体の重量感ある「ドンッ！」のボディ鳴り。
   - ② ローパスノイズバースト（`cutoff 680Hz → 180Hz`, `0.14s`）：掌・拳の「バシッ！」というアタック音。
   - ③ 金属筐体共鳴レゾナンス（`310Hz` バンドパス短減衰）：手前フレームの金属パーツがビリッと鳴る質感。

### 4.4 衝撃波・火花パーティクル演出
- 叩いた筐体手前縁の位置（ワールド座標 `x ≈ aimX * 0.55`, `y = 0.08`, `z = 1.06`）から、以下の視覚フィードバックを発生させる：
  1. **衝撃波リングメッシュ（`SceneManager` 管理の小プール 1〜2 個）：** 水平面＋手前向きに配置した半透明トーラス／リングが `0.28s` で `scale 0.2 → 1.4` へ急拡大し `opacity → 0` で消える（1〜2 メッシュのみ、ドローコール負荷極小）。
  2. **火花スパーク（[VictoryParticles.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/render/VictoryParticles.ts) `burstDaipanSpark`）：** 既存の単一 `InstancedMesh`（1 ドローコール）にシアン×オレンジの火花パレットを追加し、追加ドローコール 0 で前上方へ火花を散らす。

### 4.5 リスク＆ペナルティ（TILT 連動演出の強化）
警戒ゲージが **`100%`** に到達した瞬間（ヒットフレーム後）に以下を発動する：
1. **画面赤フラッシュ：** [HudOverlay.ts](file:///c:/Users/qyou9/projects/Coin-pusher/src/ui/HudOverlay.ts) の `triggerScreenFlash(color?: 'white' | 'red')` を拡張し、TILT 発動時は **`rgba(239, 68, 68, 0.72)` の赤フラッシュ** を再生。
2. **照明＆警告音：** `LightingController.setPreset('TILT')`（赤警告ストロボ）＋ `soundEngine.playTiltAlarm()` ＋ `haptics.vibrate('tiltPenalty')`。
3. **専用テロップ＆腕リアクション：**
   - バナー：**`⚠️ 台パン禁止！ TILT発生（6s）`**（表示位置は最新の下寄りバナー位置を維持し、スロットと重ならない）。
   - 腕ステートを `TILT_RECOIL` へ遷移し、驚いて手を引っ込める仕草の後、6 秒間ペナルティ解除まで待機。
4. **ゲームペナルティ（6.0 秒）：**
   - プッシャー駆動停止、投入・スキル入力ロック、`WinZone` 獲得無効（`+0枚`）、コンボリセット。
   - `6.0秒` 経過後に自動復帰し、警戒ゲージを `25%` へ戻す。

---

## 5. 既存システムとの整合性・デバッグ・ヘルプ更新計画

### 5.1 変更・新規モジュール一覧

| モジュール | 区分 | 主な役割・変更内容 |
| :--- | :---: | :--- |
| `public/models/fp_arms.glb` | 新規アセット | Blender MCP で制作するスタイライズド一人称両腕＋カップ（`<= 3,000` ポリゴン） |
| `src/game/FirstPersonArmsController.ts` | 新規 | アイドル・スイング追従・保持コイン同期・投入/連打/ヘビー/台パン/退避のステートマシンと補間 |
| `src/render/AssetRegistry.ts` | 変更 | `'fp_arms'` 読込、影無効オーバーライド、`FP_HeldCoinSocket` 補助、仮形状フォールバック |
| `src/render/SceneManager.ts` | 変更 | カメラへ `fpArmsAnchor` 接続、衝撃波リング更新、PC/スマホ配置サイズ適用 |
| `src/render/VictoryParticles.ts` | 変更 | `burstDaipanSpark(x, y, z, power)` 追加 |
| `src/physics/MedalPool.ts` / `JackpotSystem.ts` | 変更 | `applyTiltImpulse(powerScale)` へ軽(`1.0x`)／強(`1.45x`)対応と速度安全クランプ |
| `vite.config.ts` / `AudioAssetManager.ts` / `SoundEngine.ts` | 変更 | `'se_daipan'` 外部音源マニフェスト登録＋`playDaipan(power)` シンセフォールバック |
| `src/core/HapticsManager.ts` | 変更 | `'daipanLight'` / `'daipanHeavy'` パターン追加 |
| `src/core/Config.ts` / `storage/SaveManager.ts` | 変更 | 台パン定数群、強弱警戒値、`PersistedSettings.firstPersonArmsEnabled` 保存 |
| `src/ui/HudOverlay.ts` / `TouchControls.ts` | 変更 | `👊台パン` 長押し対応、赤フラッシュ、`🖐️ 一人称アーム表示` 設定ボタン、デバッグ拡張 |
| `src/ui/HelpModal.ts` / `TutorialOverlay.ts` | 変更 | 「スキル・強化」タブのチルト記述を台パン（軽/強）へ更新、ガイド追記 |
| `src/main.ts` | 変更 | ヒットフレームコールバック接続、カメラモード退避同期、設定／デバッグ連携 |

### 5.2 隠しデバッグ `[v2ギミック]` タブ拡張
既存 `[T]警戒+40%` に加え、以下の検証ボタンを追加する：
- **`[A]腕切替`:** 一人称アーム表示 ON/OFF をワンクリック検証。
- **`[P]軽台パン` / `[P2]強台パン`:** 軽／強それぞれのモーション、ヒットフレーム同期、衝撃波＆火花、警戒上昇を即座にテスト可能。

### 5.3 3分間チャレンジモードとの整合
- 一人称アーム表示（ON/OFF はプレイヤー設定準拠）および台パン（軽・強・警戒 TILT ペナルティ込み）はチャレンジモードでも **全解禁・公平条件** で利用可能とする（強化ショップ `skillMastery` 効果のみ従来通り Lv.0 固定）。

---

## 6. パフォーマンス・実機検証基準

1. **ポリゴン数・ドローコール:**
   - `fp_arms.glb` 三角形数 `<= 3,000`、追加ドローコール数 `<= 8`（パーツ統合・シャドウ無効）に抑え、通常メダル 220〜350 枚稼働時でも **約 60fps** を維持すること。
2. **クリッピング・視界確認:**
   - PC 横（`1280×720`）およびスマホ縦（`390×844`）で、`IDLE`・`DROP_NORMAL`・`CHARGE_HOLD`・`DAIPAN_HEAVY` の全フレームにおいて `near = 0.1` 貫通欠けが 0 件、手前落下口・3D スロット・下部 2 段バーへの干渉が 0 件であること。
3. **演出退避確認:**
   - `SLOT_REACH_HIGH` / `JP_COURSE_SELECT` / `JP_ROULETTE` / `BLACKOUT_ZOOM` / `TITLE_DEMO` で腕が確実に退避し、`PLAY_DEFAULT` 復帰時に滑らかに再登場すること。
4. **ヒットフレーム同期＆TILT 確認:**
   - 台パンの拳着地と同時に物理インパルス・シェイク・バイブ・打撃 SE・衝撃波がズレなく発火し、警戒 `100%` で赤フラッシュ＋「台パン禁止！ TILT発生」が作動すること。
