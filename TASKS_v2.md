# 3D物理コインプッシャー 大型アップデート タスクリスト (`TASKS_v2.md`)

> **参照仕様書:** [SPEC_v2.md](./SPEC_v2.md) / [SPEC.md](./SPEC.md) / [SPEC_presentation_ux.md](./SPEC_presentation_ux.md)  
> **対象バージョン:** `ver 1.3.0` → **`v2.1.0` 〜 `v2.4.0`（v2.0.0 系列完成）**

## 運用ルール

- **各フェーズ（`v2.1.0` → `v2.2.0` → `v2.3.0` → `v2.4.0`）を順番に実装し、末尾の `[確認]` タスクで `npm run typecheck`・`npm run build`・ブラウザ実機検証（PC横＋スマホ縦）を通過させてから次フェーズへ進むこと。**
- **完了したら該当項目を `- [x]` に更新し、`package.json`・`public/sw.js` のバージョンを該当マイルストーンへ更新すること。**
- **ラベル凡例:**
  - `[AI]`: TypeScript 実装・物理・UI・セーブ・オーディオ・デバッグ拡張
  - `[確認]`: ブラウザ実機／エミュレーション（PC横＋スマホ縦）での動作確認・コンソールエラー検証

---

## v2.1.0 — 投入・駆け引きコア（保留昇格・BET倍率・ヘビーメダル＆ジャスト投入）（8タスク）

> メダルの投入と保留ストックの戦略性を一気に引き上げ、`InstancedMesh` の1ドローコール描画・BET刻印・保留昇格の基礎を完成させる。

- [x] [AI] `Config.ts`・`EventBus.ts`・`GameState.ts` の v2 基盤定義と `SaveManager.ts`（`coin_pusher_save_v2`＋`v1` 自動移行）実装
  - 対象ファイル: `src/core/Config.ts`, `src/core/EventBus.ts`, `src/core/GameState.ts`, `src/storage/SaveManager.ts`
  - 完了条件:
    - `BetMultiplier`（`1 | 3 | 5`）、`StockColor`（`'gold'` 追加）、`UpgradeLevels`、`ChallengeState` 型と定数が定義される。
    - `SaveManager` が `coin_pusher_save_v2` を読み書きし、存在しない場合は `coin_pusher_save_v1` から自動マイグレーションできる。
    - `npm run typecheck` がエラーなしで通る。

- [x] [AI] `MedalPool` の `InstancedMesh` 個別色・スケール対応および `betValue` / `isHeavy` 刻印・ヘビー CCD 実装
  - 対象ファイル: `src/physics/MedalPool.ts`, `src/render/AssetRegistry.ts`
  - 完了条件:
    - 単一 `InstancedMesh` のまま `setColorAt()` と `instanceMatrix` スケールにより、通常メダル（`x1`/`x3`/`x5` 色違い）とヘビーメダル（`1.38x / 1.45x`、ブロンズ色）が 1 ドローコールで描画される。
    - ヘビーメダルのみ `mass: 0.63`・`setCcdEnabled(true)` が適用され、回収時に `betValue` と `isHeavy` に応じた基礎価値（`betValue` または `3 * betValue`）を返せる。

- [x] [AI] BET 倍率切替（`x1` / `x3` / `x5`）と残高フォールバック・保留刻印・配当／確変スケーリング実装
  - 対象ファイル: `src/game/SlotSystem.ts`, `src/core/GameState.ts`, `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/main.ts`
  - 完了条件:
    - 下部バーの BET ボタンおよび PC `B` キーで `x1 / x3 / x5` を切り替えられ、残高不足時は支払可能な最大倍率へ自動フォールバックする。
    - チャッカー通過メダルの `betValue` が保留エントリに刻印され、スロット配当・当選率補正（上限 `45%`）・確変継続率補正（上限 `82%`）・プログレッシブ JP 加算が正しくスケールする。

- [x] [AI] チャージ投入（ヘビーメダル）操作とボタン統合（下部ボタン長押し / `C` / 右クリック）
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/main.ts`, `src/audio/SoundEngine.ts`
  - 完了条件:
    - 下部バーの投入ボタンを `0.45s` 長押し（または PC `C` キー／右クリック長押し）でチャージゲージが溜まり、離した瞬間に `3 × BET` 枚消費でヘビーメダルを 1 発発射する。
    - 短押しは通常投入となり、既存の盤面タップ・長押し連射と一切競合しない。

- [x] [AI] ジャスト投入判定・タイミング視覚ガイド・`JUST!` 演出の実装
  - 対象ファイル: `src/physics/CabinetColliders.ts`, `src/render/SceneManager.ts`, `src/ui/HudOverlay.ts`, `src/audio/SoundEngine.ts`, `src/main.ts`
  - 完了条件:
    - プッシャーが最奥へ引き切ったタイミング窓（`sin(phase) <= -0.86`）でシューター／ボタンのガイドが発光し、手動投入時にジッター 30% 抑制・`JUST!` フローティング・専用 SE が発動する。
    - `autoDrop` による自動投入ではジャスト判定が発生しない。

- [x] [AI] スロット保留レベルアップ制（`blue → green → red → gold`）と降格なし再抽選の実装
  - 対象ファイル: `src/game/SlotSystem.ts`, `src/ui/HudOverlay.ts`
  - 完了条件:
    - 保留 8 個満タン時の追加チャッカー通過で、先頭側から `gold` 未満の保留が 1 段階昇格し、新テーブルで降格なし再抽選される（全 8 個が `gold`/`rainbow` 時のみ満タンボーナス `+3 × betValue` 枚）。
    - HUD 保留ランプに金（`gold`）色・発光が反映される。

- [x] [AI] 隠しデバッグパネルの 2 タブ化（`[基本]` / `[v2ギミック]`）と `v2.1.0` テストボタン実装
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - デバッグパネルに `[v2ギミック]` タブが追加され、`[H]ヘビー`・`[U]保留昇格` ボタンで即座に検証できる。

- [x] [確認] `v2.1.0` 総合動作確認 ＆ バージョン表記更新
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_v2.md`
  - 完了条件:
    - `BET` 切替・ヘビーメダル押し出し・ジャスト投入・保留 `gold` 昇格・セーブ `v2` マイグレーションが PC 横／スマホ縦で動作し、1ドローコールおよびコンソールエラーゼロを確認。
    - `package.json`・`public/sw.js` が `2.1.0` に更新され、`npm run typecheck` / `npm run build` が通過する。

---

## v2.2.0 — 盤面ギミック＆物理スキル（ガターガード・特殊ボール3種・釘ゾーン的当て・チルト）（8タスク）

> 盤面上の動的ギミックとプレイヤーの物理介入スキルを追加し、Rapier 速度クランプにより破綻ゼロの爽快な駆け引きを完成させる。

- [x] [AI] Rapier 物理安全ユーティリティ（速度クランプ共通化）＆ `HapticsManager`・`SoundEngine` 新演出追加
  - 対象ファイル: `src/physics/PhysicsWorld.ts`, `src/core/HapticsManager.ts`, `src/audio/SoundEngine.ts`
  - 完了条件:
    - `clampRigidBodyVelocity`（線形速度・各軸上限クランプ）が用意され、全ギミックから共通利用できる。
    - `tiltNudge` / `bombExplode` のバイブレーションパターンと、チルト衝撃・警報・ボム爆発・的当て・ガード展開 SE が追加される。

- [x] [AI] 任意発動ガターガード（ガードゲージ蓄積・左右キネマティックシャッター・ネオン壁）実装
  - 対象ファイル: `src/physics/CabinetColliders.ts`, `src/render/AssetRegistry.ts`, `src/render/SceneManager.ts`, `src/main.ts`
  - 完了条件:
    - ジャスト投入・的当て・10コンボ・大当たりでガードゲージが蓄積し、`100%` で下部「🛡️ ガード」（`G` キー）から発動できる。
    - 左右ガター境界のキネマティック剛体＆ネオン壁が `0.25s` でせり上がり、規定時間横落ちをブロックし、残り 3 秒点滅後に安全収納される。

- [x] [AI] 特殊ボール 3 種（赤・青・ボム）の見た目・効果・ボム前方爆発クランプ実装
  - 対象ファイル: `src/game/JackpotSystem.ts`, `src/render/AssetRegistry.ts`, `src/render/VictoryParticles.ts`, `src/main.ts`
  - 完了条件:
    - `FieldBallType = 'red' | 'blue' | 'bomb'` が色分け描画され、赤（JPステップ `+2`）・青（強制 `red` 保留＋15秒確変ブースト）・ボム（下段最前面または `WinZone` で周囲メダルを前方へ吹き飛ばす爆発＋速度クランプ）が正しく機能する。

- [x] [AI] 釘ゾーン左右ターゲット（バンパー＋センサー・5回命中 LED・ワイドプッシュ／獲得1.5倍バフ）実装
  - 対象ファイル: `src/physics/PhysicsWorld.ts`, `src/physics/CabinetColliders.ts`, `src/render/AssetRegistry.ts`, `src/render/SceneManager.ts`, `src/main.ts`
  - 完了条件:
    - スロット下左右に的センサー＆バンパー（5連LED付き）が配置され、ヒットごとにガードゲージ `+12%`、5 回命中で `15.0s` バフ（最大 `25.0s`）が発動する。
    - 左バフ中はプッシャーストロークが `1.18m` へ拡大し、右バフ中は小数アキュムレータにより獲得メダルが正確に `1.5倍` 加算される。

- [x] [AI] チルト（台揺らし）スキル・警戒ゲージ・TILT 6秒ペナルティ＆赤ストロボ演出実装
  - 対象ファイル: `src/render/LightingController.ts`, `src/physics/MedalPool.ts`, `src/game/JackpotSystem.ts`, `src/main.ts`
  - 完了条件:
    - 下部「💥 揺らす」（`T` キー）で下段メダル・ボールへ前方斜めインパルス（速度クランプ付き）＋シェイク／バイブが発動する。
    - 警戒ゲージが 1 回 `+38%` 上昇（毎秒 `-7%` 減衰）し、`100%` 到達で 6 秒間の `TILT` 発動（プッシャー停止・操作ロック・赤警告照明・獲得 `+0枚` 無効化）。

- [x] [AI] 下部 2 レイヤースキルバー・上部バフピル HUD 統合 ＆ デバッグ `[v2ギミック]` ボタン拡張
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/main.ts`, `index.html`
  - 完了条件:
    - 下部スキルバー（`BET` / `揺らす` / `ガード`）と上部バフ残り時間ピルが PC 横・スマホ縦で盤面視界 75% 以上を保って配置される。
    - デバッグ `[v2ギミック]` タブに `[G]ガード満タン`・`[R/B/X]赤・青・ボム`・`[T]警戒+40%`・`[L/R]左的/右的` が追加される。

- [x] [確認] `v2.2.0` 総合動作確認 ＆ バージョン表記更新
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_v2.md`
  - 完了条件:
    - ボム爆発・チルト・ガターシャッター展開でメダルのすり抜けや画面外飛散が起きず、約 60fps を維持することを確認。
    - `TILT` ペナルティ中の獲得無効化、的当て 1.5 倍小数加算、スマホ縦での片手操作性を実機確認し、`2.2.0` へ更新・ビルド通過する。

---

## v2.3.0 — JPコース選択＆筐体強化ショップ（7タスク）

> ハイリスク・ハイリターンの JP コース選択＆ダブルアップと、フリーモード向けのやり込み要素である筐体強化ショップを実装する。

- [x] [AI] `JackpotSystem`・`AssetRegistry`・`CameraDirector` の JP コース選択＆ハイリスク配列対応
  - 対象ファイル: `src/game/JackpotSystem.ts`, `src/render/AssetRegistry.ts`, `src/render/CameraDirector.ts`, `src/core/Config.ts`
  - 完了条件:
    - 堅実（`STABLE`）とハイリスク（`HIGH_RISK`: `GRAND×2` / `MINI 180` / `OUT +10` 含む）の 2 コース配列が定義され、選択に応じてルーレット盤面テクスチャが動的に切り替わる。
    - `JP_COURSE_SELECT` フェーズが `CameraDirector` の優先度 4 としてガタつきなく接続される。

- [x] [AI] JP コース選択オーバーレイ（10秒タイマー）＆ 通常配当ダブルアップ（5秒任意挑戦）UI 実装
  - 対象ファイル: `src/ui/JpCourseModal.ts`（新規）, `src/main.ts`
  - 完了条件:
    - JP 発動時に 10 秒カウント付きコース選択 UI が表示され（タイムアウト時は堅実自動選択）、ハイリスク `GRAND×2` 時は最大 `3,000枚`・`MINI` 時逆転昇格率 `28%` で既存ブラックアウト／逆転演出が発火する。
    - `WIN 30/40/60/80` 停止時のみ 5 秒の 50/50 ダブルアップ挑戦 UI が機能し、大当たり雪崩はホッパー物理放出上限（PC `180` / モバイル `110`）＋超過分ダイレクト加算で 60fps を維持する。

- [x] [AI] 筐体強化ショップロジック（5項目 Lv.0〜5）＆ 物理パラメータ動的反映実装
  - 対象ファイル: `src/physics/CabinetColliders.ts`, `src/game/JackpotSystem.ts`, `src/core/GameState.ts`, `src/storage/SaveManager.ts`
  - 完了条件:
    - 5 項目（`chuckerWidth`, `pusherSpeed`, `gutterNarrow`, `ballUpgrade`, `skillMastery`）のコスト・Lv.0〜5 計算が実装され、購入時に `CabinetColliders` とゲームロジックへ即時反映される。
    - プッシャー速度は上限 `1.30x` でクランプされ、購入状態は `coin_pusher_save_v2` に保存・復元される。

- [x] [AI] 筐体強化ショップモーダル（`ShopModal.ts`）実装と右上 `🏪` 導線・`syncInputBlockState` 統合
  - 対象ファイル: `src/ui/ShopModal.ts`（新規）, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - HUD 右上の `🏪` ボタン（および `K` キー）から強化モーダルを開閉でき、現在レベル・次レベル効果・必要枚数が一目で分かる。
    - モーダル表示中は `syncInputBlockState()` により背面誤投入がブロックされ、スマホ縦画面でも `touch-action: pan-y` で快適にスクロールできる。

- [x] [AI] デバッグ `[v2ギミック]` ボタン拡張（`[J]JPコース`・`[+$]強化資金+5000`）
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - デバッグメニューから JP コース選択と大量クレジット補充による全強化テストが即座に行える。

- [x] [確認] `v2.3.0` 総合動作確認 ＆ バージョン表記更新
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_v2.md`
  - 完了条件:
    - 堅実・ハイリスク両コース、ハイリスク逆転昇格（`GRAND ×2`）、ダブルアップ成功/失敗、ショップ Lv.5 購入後の物理反映とリロード復元がエラーゼロで確認できる。
    - `package.json`・`public/sw.js` が `2.3.0` に更新され、`npm run typecheck` / `npm run build` が通過する。

---

## v2.4.0 — 3分間チャレンジモード＆ヘルプ更新・全体バランス調整（7タスク）

> 制限時間付きの公平なスコアアタックモードを追加し、ヘルプ／チュートリアル・全体経済バランス・最終パフォーマンスを仕上げて `v2.0.0` 系列を完成させる。

- [x] [AI] ゲームモード分離（`free` / `challenge`）とタイトル画面 2 モード入口の実装
  - 対象ファイル: `src/core/GameState.ts`, `src/storage/SaveManager.ts`, `src/ui/TitleOverlay.ts`, `src/main.ts`
  - 完了条件:
    - タイトル画面から「フリープレイ」と「⏱️ 3分間チャレンジ」を選択でき、チャレンジ開始時はフリーのセーブデータを退避・保護した独立状態で開始する。
    - チャレンジ中は無料リチャージ・ショップ強化（`🏪` 非表示＆全 Lv.0 固定）・デバッグコマンドが無効化される。

- [x] [AI] 3分間チャレンジモード進行管理（180秒タイマー・早期終了・スコア計算）実装
  - 対象ファイル: `src/game/ChallengeManager.ts`（新規）, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - 上部バーに残り時間（`03:00` → `00:00`、残り 15 秒赤強調）が表示され、0 秒到達または完全手詰まり（所持0・保留0・払い出し0・3秒獲得なし）で終了処理へ移行する。
    - スコア計算式（獲得メダル・残り秒数・JP達成・ジャスト投入・最大コンボ）が正確に算出される。

- [x] [AI] チャレンジリザルトモーダル（`ChallengeResultModal.ts`）と記録保存実装
  - 対象ファイル: `src/ui/ChallengeResultModal.ts`（新規）, `src/storage/SaveManager.ts`, `src/main.ts`
  - 完了条件:
    - 終了時にスコア内訳・ランク（`S/A/B/C`）・NEW RECORD 表示が行われ、「もう一度挑戦」「タイトルへ戻る」で状態がクリーンにリセット／復帰する。
    - チャレンジ終了後・タイトル復帰後にフリーモードのクレジットや強化レベルが 1 ミリも汚染されていないことを確認できる。

- [x] [AI] `HelpModal.ts` 5 タブ拡張（v2 全 10 要素解説）＆ `TutorialOverlay.ts` ガイド追記
  - 対象ファイル: `src/ui/HelpModal.ts`, `src/ui/TutorialOverlay.ts`
  - 完了条件:
    - ヘルプモーダルに「スキル・強化」タブが追加され、5 タブすべてがスマホ縦（390×844）で見切れ・省略なし・縦スクロール可能で表示される。
    - 初回チュートリアルにヘビーメダル・ショップ／チャレンジの案内が簡潔に反映される。

- [x] [AI] デバッグ `[C10]チャレンジ残10秒` 追加と全体経済バランス・60fps チューニング
  - 対象ファイル: `src/core/Config.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - チャレンジモード検証用の残り 10 秒ジャンプ（デバッグ有効時のチャレンジ検証補助またはフリー側テスト）と、全要素同時発動時の負荷・配当バランス調整が完了する。

- [x] [確認] `v2.4.0`（`v2.0.0` 完成）最終総合動作確認（PC横／スマホ縦・全 10 要素・セーブ分離）
  - 対象環境: PC 横画面（1280×720）/ スマホ縦画面エミュレーション（390×844）
  - 完了条件:
    - フリーモード（全 10 要素）と 3 分間チャレンジモード（開始→完走/早期終了→リザルト→フリー復帰の非汚染）がコンソールエラー 0 件で動作する。
    - 盤面 200〜350 枚・雪崩・ボム爆発・シャッター展開が重なっても致命的フレーム落ちや物理すり抜けが起きない。

- [x] [AI] 最終バージョン表記更新（`2.4.0`）および `typecheck` / `build` 完了確認
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_v2.md`
  - 完了条件:
    - `package.json`・`public/sw.js` が `2.4.0` に更新され、`npm run typecheck` および `npm run build` がエラーゼロで通過する。
