# 一人称アーム＆台パン機能 段階的実装タスクリスト (`TASKS_first_person.md`)

> **対応仕様書:** [SPEC_first_person.md](./SPEC_first_person.md)  
> **ベース実装完了状態:** `ver 2.4.0`（[TASKS_v2.md](./TASKS_v2.md) 全完了）  
> **記法:** `[AI]` = エージェント実装タスク / `[確認]` = ビルド・ブラウザ実機検証タスク

---

## Phase 1 — 一人称アームモデル制作・読込・表示設定統合（想定 `v2.5.0`）

> Blender MCP でスタイライズドな一人称アーム `.glb` を制作・最適化し、カメラ空間への安全な配置と ON/OFF 設定までを整える。

- [x] [AI] Blender MCP による一人称アームモデル制作 ＆ `public/models/fp_arms.glb` 書き出し
  - 対象アセット: `public/models/fp_arms.glb`（新規）
  - 完了条件:
    - スタイライズド造形（袖・リストバンド・指抜きグローブ・清潔感のある肌・右手3分割指・左手＋メダルカップ）が構築される。
    - 仕様書通りの階層＆ノード名（`FP_ArmsRoot`, `FP_RightArmPivot`, `FP_RightWristPivot`, `FP_RightThumbPivot`, `FP_RightIndexPivot`, `FP_RightOtherFingersPivot`, `FP_HeldCoinSocket`, `FP_LeftArmPivot` 等）と正確な関節ピボット原点を持つ。
    - 合計三角形数が `2,000〜3,000` 以内、かつ `UnrealBloomPass` 下で白飛びしない高め `roughness`・`emissive` なしの PBR マテリアルが設定される。

- [x] [AI] `AssetRegistry.ts` の `'fp_arms'` 読み込み・影無効化・仮形状フォールバック実装
  - 対象ファイル: `src/render/AssetRegistry.ts`
  - 完了条件:
    - `ModelAssetId` および `MODEL_SPECS` に `'fp_arms'` が追加され、`createFpArmsMesh()` で `.glb` 内の全制御ピボットおよびソケット参照（`FpArmsRefs`）を取得できる。
    - 全メッシュの `castShadow` / `receiveShadow` が `false` に強制設定され、`.glb` 未存在時用の仮形状フォールバックも同一階層で動作する。

- [x] [AI] `SceneManager.ts` カメラ空間アタッチ ＆ PC横／スマホ縦レスポンシブ配置・深度チェック
  - 対象ファイル: `src/render/SceneManager.ts`, `src/render/CameraDirector.ts`
  - 完了条件:
    - `cameraDirector.camera` をシーンへ登録し、カメラローカル `z ∈ [-0.35, -0.95]` に収まる `fpArmsAnchor` を構築する。
    - PC 横（両腕・基準スケール `1.0`）とスマホ縦（左手自動非表示・右手 `scale 0.78` 右下寄せ）がアスペクト比に応じて切り替わり、`near = 0.1` 貫通や落下口・下部 UI 被りが発生しない。

- [x] [AI] 設定モーダル「一人称アーム表示：ON / OFF」＆ `SaveManager` 保存統合
  - 対象ファイル: `src/storage/SaveManager.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - `PersistedSettings` に `firstPersonArmsEnabled: boolean`（デフォルト `true`）が追加され、`coin_pusher_save_v2` に保存・復元される。
    - 設定モーダル「演出・カメラ」から ON/OFF 切替ができ、OFF 時は即座にアームが非表示になる。

- [x] [確認] Phase 1 総合動作確認 ＆ `v2.5.0` バージョン更新
  - 対象ファイル: `package.json`, `public/sw.js`（`PRECACHE_URLS` に `/models/fp_arms.glb` 追記）
  - 完了条件:
    - PC 横（1280×720）とスマホ縦（390×844）で腕のポリゴン表示・白飛びなし・視界クリア・設定 ON/OFF 永続化・`typecheck` / `build` エラーゼロを確認する。

---

## Phase 2 — コイン投入連動モーション・演出カメラ退避（想定 `v2.6.0`）

> 待機揺れ・スイング追従・保持コイン色同期・単発/連打投入・ヘビーチャージ・演出カメラ時の自動退避を実装する。

- [x] [AI] `FirstPersonArmsController.ts` 新規作成（アイドル・スイング X 追従・保持コイン同期）
  - 対象ファイル: `src/game/FirstPersonArmsController.ts`（新規）
  - 完了条件:
    - 微細な呼吸揺れと、`aimX` 連動の滑らかな平行移動＋手首 Yaw 追従が動作する。
    - 保持コイン（`FP_HeldCoin`）が現在の `betMultiplier`（`×1` / `×3` / `×5`）色および残高 0 時の非表示と同期する。

- [x] [AI] 通常投入・高速連打／AUTO DROP スナップ・ヘビーメダルチャージモーション実装
  - 対象ファイル: `src/game/FirstPersonArmsController.ts`, `src/main.ts`
  - 完了条件:
    - 単発投入の押し出し→指解放→リロード、および長押し連射／`autoDrop` 時の連続ショートスナップ（`DROP_RAPID`）が破綻なく切り替わる。
    - チャージ中（`onChargeProgress`）のヘビーサイズ拡大・手前引き＋振動と、離した瞬間の押し出し放出し（`DROP_HEAVY`）が滑らかに連動する。

- [x] [AI] カメラ演出ステートマシン連動退避・復帰 ＆ デバッグ `[A]腕切替` 実装
  - 対象ファイル: `src/game/FirstPersonArmsController.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - `TITLE_DEMO` / `SLOT_REACH_*` / `JP_COURSE_SELECT` / `JP_ROULETTE` / `JP_AVALANCHE` / `BLACKOUT_ZOOM` の各モードへ遷移した際、腕が下方向へ滑らかにフレームアウトし、`PLAY_DEFAULT` 復帰で再登場する。
    - `[v2ギミック]` タブの `[A]腕切替` を含め、リーチ注目中に腕が出続けて邪魔にならないことを確認する。

- [x] [確認] Phase 2 総合動作確認 ＆ `v2.6.0` バージョン更新
  - 対象ファイル: `package.json`, `public/sw.js`
  - 完了条件:
    - 通常・連打・自動投入・ヘビーチャージ・演出退避・リロード復元が PC 横／スマホ縦で 60fps ＆ コンソールエラー 0 件で動作することを確認する。

---

## Phase 3 — 台パン機能・ヒットフレーム同期・TILT ペナルティ統合（想定 `v2.7.0`）

> 既存チルト機能を「台パン」として昇華させ、拳ヒットフレームに物理・振動・SE・衝撃波を 1 フレーム誤差なく同期させる。

- [x] [AI] オーディオ（`se_daipan` 対応＋重低音シンセ）＆ バイブレーション拡張
  - 対象ファイル: `vite.config.ts`, `src/audio/AudioAssetManager.ts`, `src/audio/SoundEngine.ts`, `src/core/HapticsManager.ts`
  - 完了条件:
    - `AUDIO_ASSET_KEYS` と `SeAssetKey` に `'se_daipan'` が追加され、外部音源配置時は自動トリミング＆ノーマライズ再生、未配置時は重厚な打撃＋筐体共鳴 Web Audio シンセが鳴る。
    - `HapticsManager` に `daipanLight` / `daipanHeavy` パターンが追加される。

- [x] [AI] 衝撃波リング・火花パーティクル・強弱物理インパルス＆速度安全クランプ実装
  - 対象ファイル: `src/render/SceneManager.ts`, `src/render/VictoryParticles.ts`, `src/physics/MedalPool.ts`, `src/game/JackpotSystem.ts`, `src/core/Config.ts`
  - 完了条件:
    - `applyTiltImpulse(powerScale)` が軽（`1.0x`, 上限 `4.2 m/s`）と強（`1.45x`, 上限 `4.8 m/s`）の安全クランプ付きインパルスを適用できる。
    - `SceneManager` の衝撃波リング拡張と `VictoryParticles.burstDaipanSpark()` が手前縁座標から発火し、1 ドローコール／軽量を維持する。

- [x] [AI] 台パンモーション（軽短押し／強長押し）・ヒットフレーム 1F 同期・TILT 連動演出実装
  - 対象ファイル: `src/game/FirstPersonArmsController.ts`, `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/main.ts`
  - 完了条件:
    - スキルバー `👊台パン`（スマホ `👊叩`）および `T` キーの短押し（軽）／`0.40s` 長押し解放（強）で `DAIPAN_LIGHT` / `DAIPAN_CHARGE` / `DAIPAN_HEAVY` が再生される。
    - ヒットフレームコールバック `onDaipanImpact(power)` にて、物理・シェイク・バイブ・SE・衝撃波＆火花が 1 フレームのズレなく同時発火する（アーム OFF 時は即発火）。
    - 警戒 `100%` 到達時に赤画面フラッシュ＋赤警告照明＋「`⚠️ 台パン禁止！ TILT発生（6s）`」テロップ＋腕 `TILT_RECOIL` 退避＋ 6 秒ペナルティが作動する。

- [x] [AI] ヘルプ／ガイド更新 ＆ デバッグ `[P]軽台パン` / `[P2]強台パン` 追加
  - 対象ファイル: `src/ui/HelpModal.ts`, `src/ui/TutorialOverlay.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - `HelpModal`「スキル・強化」およびショートカット表に台パン（短押し／長押し・警戒ペナルティ）が記載される。
    - デバッグ `[v2ギミック]` タブから軽／強台パンの単体テストと腕表示切替が行える。

- [x] [確認] Phase 3 最終総合動作確認 ＆ `v2.7.0` バージョン更新
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_first_person.md`
  - 完了条件:
    - PC 横（1280×720）とスマホ縦（390×844）で全モーション（投入・連打・ヘビー・軽/強台パン・演出退避・TILT赤フラッシュ・3分間チャレンジでの公平稼働）が 60fps ＆ コンソールエラー 0 件で動作することを確認する。
    - `npm run typecheck` および `npm run build` がエラーゼロで通過する。
