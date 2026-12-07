# 3D物理コインプッシャー 開発タスクリスト (`TASKS.md`)

> **参照仕様書:** [SPEC.md](./SPEC.md)

## 運用ルール

- **指示されたタスクのみ実装し、先のフェーズへ勝手に進まないこと。**
- **完了したら該当項目を `- [x]` に更新すること。**
- タスクは「コード修正が少なく、単体で動作確認できる粒度」で順次消化し、各バージョンの末尾にある `[確認]` 完了後にバージョン表記更新を行うこと。
- **ラベル凡例:**
  - `[AI]`: コード実装・設定・リファクタリング・デバッグ
  - `[Blender]`: 3Dモデル制作・マテリアル設定・`.glb` 書き出し
  - `[確認]`: ブラウザ実機／エミュレーションでの動作確認・コンソールエラー検証

---

## v0.1.0 — 仮モデルによる3D盤面＆物理コア（10タスク）

- [x] [AI] Vite + TypeScript + Three.js + `@dimforge/rapier3d-compat` のプロジェクト初期化と最小画面表示
  - 対象ファイル（予定）: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `src/main.ts`
  - 完了条件: `npm run dev` でブラウザにエラーなくキャンバスが表示され、初期化ログが出力される。
- [x] [AI] 共通定数（スケール・物理定数）・イベントバス・基本ゲーム状態の型定義
  - 対象ファイル（予定）: `src/core/Config.ts`, `src/core/EventBus.ts`, `src/core/GameState.ts`
  - 完了条件: `SPEC.md` の寸法・重力・物理パラメータと状態型が定義され、`tsc --noEmit` がエラーなしで通る。
- [x] [AI] Three.js シーン基盤（カメラ・ライト・リサイズ対応）と仮盤面メッシュの描画
  - 対象ファイル（予定）: `src/render/SceneManager.ts`, `src/render/CameraDirector.ts`, `src/render/AssetRegistry.ts`
  - 完了条件: 下段フィールド・左右ガター・上段プッシャー・バックボード・シューターの仮形状が俯瞰カメラで正しく描画される。
- [x] [AI] Rapier3D 物理ワールド初期化と固定タイムステップ（`1/60s`）更新ループの構築
  - 対象ファイル（予定）: `src/physics/PhysicsWorld.ts`, `src/main.ts`
  - 完了条件: Rapier WASM が初期化され、最大サブステップ制限付きの固定タイムステップで物理ワールドが安定更新される。
- [x] [AI] 筐体・左右ガター・バックボードピンの静的コライダーと上段プッシャーの往復駆動実装
  - 対象ファイル（予定）: `src/physics/CabinetColliders.ts`, `src/render/SceneManager.ts`
  - 完了条件: 上段プッシャー台のキネマティック剛体と仮メッシュが同期し、周期 `3.6s`・ストローク `0.95m` で滑らかに往復する。
- [x] [AI] `InstancedMesh`＋Rapier剛体のメダルオブジェクトプールと初期メダル配置（約120枚）の実装
  - 対象ファイル（予定）: `src/physics/MedalPool.ts`, `src/main.ts`
  - 完了条件: 初期メダル約120枚が上段・下段に着地し、プッシャー往復でめり込みやすり抜けなく押し出される。
- [x] [AI] シューター左右照準移動とメダル投入操作（PCマウス／キーボード＋タップ・長押し連射）の実装
  - 対象ファイル（予定）: `src/ui/TouchControls.ts`, `src/main.ts`
  - 完了条件: 左右入力でシューターが移動し、クリック／`Space`／タップ（長押し `180ms` 連射含む）でメダルが投入される。
- [x] [AI] 獲得（`WinZone`）・ロスト（`LostZone`）・フェイルセーフセンサーと簡易HUD（所持数・FPS）の実装
  - 対象ファイル（予定）: `src/physics/CabinetColliders.ts`, `src/physics/PhysicsWorld.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: 手前落下で所持メダルが `+1`、左右溝落下でロスト回収され、HUDに所持枚数とFPSが表示される。
- [x] [確認] `v0.1.0` 総合動作確認（コンソールエラーなし＋物理コア全動作確認）
  - 対象ファイル（予定）: ブラウザ実行環境全体
  - 完了条件: コンソールエラーゼロでメダル投入・往復押し出し・獲得／ロスト判定・200枚付近での約60fps動作と5分間の物理安定性が確認できる。
- [x] [AI] `v0.1.0` バージョン表記更新
  - 対象ファイル（予定）: `package.json`, `src/core/Config.ts`
  - 完了条件: `package.json` およびアプリ内定数のバージョン表記が `0.1.0` に更新されている。

---

## v0.2.0 — チャッカー、スロット抽選、演出＆Web Audio（10タスク）

- [x] [AI] 上段前面中央1箇所連動チャッカー（仮メッシュ＋追従 `Sensor` コライダー）と通過検知の実装
  - 対象ファイル（予定）: `src/physics/CabinetColliders.ts`, `src/render/AssetRegistry.ts`, `src/physics/PhysicsWorld.ts`
  - 完了条件: プッシャー前面中央に追従するゲートをメダルが通過した際にチャッカー通過イベントが正確に発火する。
- [x] [AI] スロット保留ストック（最大8個・色示唆）と確率抽選ロジック（通常／確変／`777`／`BALL`）の実装
  - 対象ファイル（予定）: `src/game/SlotSystem.ts`, `src/core/GameState.ts`
  - 完了条件: 通過ごとに保留が最大8個蓄積（満タン時 `+2枚` 変換）され、通常時・FEVER時の確率テーブル通りに結果が抽選される。
- [x] [AI] 3桁スロット仮ビジュアル（左→右→中停止・リーチ分岐）と保留ランプHUDの実装
  - 対象ファイル（予定）: `src/render/AssetRegistry.ts`, `src/game/SlotSystem.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: 保留消費に連動して3桁リールが回転・停止し、2桁一致時にノーマル／ロング／SPリーチ演出へ分岐する。
- [x] [AI] スロット当選払い出しとFEVER（確変）モード遷移・継続判定の実装
  - 対象ファイル（予定）: `src/game/SlotSystem.ts`, `src/physics/MedalPool.ts`, `src/core/GameState.ts`
  - 完了条件: 偶数揃いで通常払い出し、奇数揃いでFEVER突入／継続、偶数再当選で通常復帰、規定枚数が払い出される。
- [x] [AI] `EffectComposer`＋`UnrealBloomPass` 導入と `LightingController`（減光・ブラックアウト・FEVER・レインボー）の実装
  - 対象ファイル（予定）: `src/render/SceneManager.ts`, `src/render/LightingController.ts`
  - 完了条件: HDRエミッシブ対象のみブルーム発光し、リーチ減光・ブラックアウト全消灯→虹フラッシュ復帰が動作する。
- [x] [AI] 連続獲得コンボトラッカー（`ComboTracker`）とフローティング獲得表示HUDの実装
  - 対象ファイル（予定）: `src/game/ComboTracker.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: `1.5秒` 以内の連続獲得でコンボがカウントされ、`10 COMBO` 等のポップアップと獲得数値が表示される。
- [x] [AI] Web Audio API 音源基盤と投入音・金属衝突音・コンボ上昇獲得SE（同時発音制限付き）の実装
  - 対象ファイル（予定）: `src/audio/SoundEngine.ts`, `src/physics/PhysicsWorld.ts`
  - 完了条件: 初回操作で音声が有効化され、同時発音上限10ボイス＋35msクールダウンで音割れなく金属衝突・獲得SEが鳴る。
- [x] [AI] スロット・演出系合成SE（チャッカー・リール・リーチ・ブラックアウト・ファンファーレ）と音量UIの実装
  - 対象ファイル（予定）: `src/audio/SoundEngine.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: 各演出イベントに同期したプロシージャル音が再生され、HUDからミュートおよび音量調整ができる。
- [x] [確認] `v0.2.0` 総合動作確認（コンソールエラーなし＋チャッカー・スロット・演出・SE全動作確認）
  - 対象ファイル（予定）: ブラウザ実行環境全体
  - 完了条件: コンソールエラーゼロで保留蓄積・スロット抽選・FEVER遷移・ブラックアウト／レインボー演出・全SEが確認できる。
- [x] [AI] `v0.2.0` バージョン表記更新
  - 対象ファイル（予定）: `package.json`, `src/core/Config.ts`
  - 完了条件: `package.json` およびアプリ内定数のバージョン表記が `0.2.0` に更新されている。

---

## v0.3.0 — 特殊ボール、ジャックポット、セーブ＆スマホ最適化（9タスク）

- [x] [AI] 特殊ボール物理生成・サイドロスト防止（ガイド＆再ドロップ救済）・落下検知とJPステップ管理の実装
  - 対象ファイル（予定）: `src/game/JackpotSystem.ts`, `src/physics/CabinetColliders.ts`, `src/physics/PhysicsWorld.ts`
  - 完了条件: 特殊ボールが盤面へ配置・補充され、手前落下ごとに `+15枚` ＆ JPステップ加算、ステップ3でJP抽選へ移行する。
- [x] [AI] 12ポケット3Dルーレット（仮形状）と物理風減速アニメーション抽選＋プログレッシブJP加算の実装
  - 対象ファイル（予定）: `src/game/JackpotSystem.ts`, `src/render/AssetRegistry.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: 投入ごとにプログレッシブJPが加算表示され、JP抽選時に12ポケットルーレットが物理風減速で決定枠へ停止する。
- [x] [AI] 上部ホッパーからの大量メダル雪崩払い出し（上限キャップ時ダイレクト加算含む）と演出カメラワークの実装
  - 対象ファイル（予定）: `src/game/JackpotSystem.ts`, `src/physics/MedalPool.ts`, `src/render/CameraDirector.ts`
  - 完了条件: JP確定時にカメラがルーレット→雪崩アングルへ補間遷移し、毎秒18〜24枚の放出が上限キャップ付きで破綻なく完了する。
- [x] [AI] `localStorage` セーブ／ロード（`coin_pusher_save_v1`・破損フォールバック）とJP履歴表示の実装
  - 対象ファイル（予定）: `src/storage/SaveManager.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件: ブラウザリロード後も所持メダル・プログレッシブJP・ハイスコア・統計・JP獲得履歴・設定が正確に復元される。
- [x] [AI] 所持メダル0枚時の即時「無料リチャージ（+30枚）」ボタンとオートスイング／オート投下機能の実装
  - 対象ファイル（予定）: `src/storage/SaveManager.ts`, `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`
  - 完了条件: クレジット0枚で即時リチャージボタンから `+30枚` 補充でき、オートスイング／オート投下のON/OFFが機能する。
- [x] [AI] レスポンシブカメラ画角自動補正（PC横／スマホ縦）・下部親指タッチUI・セーフエリア対応の実装
  - 対象ファイル（予定）: `src/render/CameraDirector.ts`, `src/ui/TouchControls.ts`, `src/ui/HudOverlay.ts`, `index.html`
  - 完了条件: スマホ縦画面（390×844等）で筐体幅が画面に収まり、`touch-action: none` で誤スクロールなく片手操作できる。
- [x] [AI] 品質プリセット（Auto / High / Low）とモバイル向けメダル上限・DPR・シャドウ／ブルーム制御の実装
  - 対象ファイル（予定）: `src/render/SceneManager.ts`, `src/physics/MedalPool.ts`, `src/ui/HudOverlay.ts`
  - 完了条件: 設定UIから品質プリセットを切り替えられ、Low設定時にDPR・影解像度・ブルーム・上限枚数が即時軽減される。
- [x] [確認] `v0.3.0` 総合動作確認（コンソールエラーなし＋JP雪崩・セーブ復元・スマホ縦画面全動作確認）
  - 対象ファイル（予定）: ブラウザ実行環境（PC＋スマホ縦画面エミュレーション）
  - 完了条件: コンソールエラーゼロでボール落下→JPルーレット→雪崩払い出し・リロード復元・リチャージ・スマホ操作が確認できる。
- [x] [AI] `v0.3.0` バージョン表記更新
  - 対象ファイル（予定）: `package.json`, `src/core/Config.ts`
  - 完了条件: `package.json` およびアプリ内定数のバージョン表記が `0.3.0` に更新されている。

---

## v0.4.0 — Blender製 `.glb` 差し替え対応＆ビジュアル仕上げ（8タスク）

- [x] [AI] `AssetRegistry` の `GLTFLoader` 非同期読み込み・仮形状フォールバック・寸法検証の実装
  - 対象ファイル（予定）: `src/render/AssetRegistry.ts`, `src/main.ts`
  - 完了条件: `public/models/*.glb` の存在に応じて自動差し替えされ、未配置ファイルがあっても仮形状へエラーなくフォールバックする。
- [x] [Blender] メダル（`medal.glb`）および特殊ボール（`field_ball.glb`）のモデリングと `.glb` 書き出し
  - 対象ファイル（予定）: `public/models/medal.glb`, `public/models/field_ball.glb`
  - 完了条件: 規定サイズ・原点中心・`Apply All Transforms`・`+Y Up` を満たし、`medal.glb` が単一メッシュ／単一マテリアル（400 tris以下）で出力される。
- [x] [Blender] 上段プッシャー台・シューター・チャッカー・ホッパー各パーツのモデリングと `.glb` 書き出し
  - 対象ファイル（予定）: `public/models/pusher_table.glb`, `public/models/shooter.glb`, `public/models/chucker.glb`, `public/models/hopper_chute.glb`
  - 完了条件: 各パーツが `SPEC.md` の寸法・原点位置・ポリゴン上限・`LED_*` ノード命名規約を満たして書き出される。
- [x] [Blender] 大型筐体本体・3桁スロットユニット・JPルーレット盤のモデリングと `.glb` 書き出し
  - 対象ファイル（予定）: `public/models/cabinet_body.glb`, `public/models/slot_unit.glb`, `public/models/roulette_wheel.glb`
  - 完了条件: ポリゴン上限内かつ `LED_*`・`Reel_0〜2`・`Roulette_Rotor`／`Roulette_Pin` の制御用ノード構造を保持して書き出される。
- [x] [AI] `.glb` 内制御ノード（`LED_*`・`Reel_0〜2`・`Roulette_Rotor` 等）自動バインドとメダル `InstancedMesh` 差し替え実装
  - 対象ファイル（予定）: `src/render/AssetRegistry.ts`, `src/render/LightingController.ts`, `src/physics/MedalPool.ts`, `src/game/SlotSystem.ts`, `src/game/JackpotSystem.ts`
  - 完了条件: Blender製メダルが `InstancedMesh` で描画され、筐体LED発光・3Dリール回転・ルーレット回転がプログラムと連動する。
- [x] [AI] `RoomEnvironment` IBL導入・ブルーム最終調整および勝利パーティクル（紙吹雪・スパーク）の実装
  - 対象ファイル（予定）: `src/render/SceneManager.ts`, `src/render/LightingController.ts`, `src/render/CameraDirector.ts`
  - 完了条件: メダルの金属反射とLEDブルームが映え、JP時の紙吹雪パーティクル・カメラシェイクが約60fpsで動作する。
- [x] [確認] `v0.4.0` 総合動作確認（コンソールエラーなし＋全 `.glb` 差し替え・一部欠損フォールバック・本番ビルド確認）
  - 対象ファイル（予定）: ブラウザ実行環境・本番ビルド（`npm run build` / `npm run preview`）
  - 完了条件: コンソールエラーゼロで全 `.glb` 表示・欠損フォールバック・演出連動・本番ビルド配信がすべて確認できる。
- [x] [AI] `v0.4.0` バージョン表記更新
  - 対象ファイル（予定）: `package.json`, `src/core/Config.ts`
  - 完了条件: `package.json` およびアプリ内定数のバージョン表記が `0.4.0` に更新されている。

---

## v1.0.0 — 本番公開仕上げ（日本語化・隠しデバッグ・Web Audio BGM・PWA対応）

- [x] [AI] UI・HUD・演出テロップ・コンボ・3D盤面表記の完全日本語化およびバージョン表記の単一管理（`ver 0.4.1` → `ver 1.0.0`）
  - 対象ファイル: `package.json`, `vite.config.ts`, `src/core/Config.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`, `src/game/ComboTracker.ts`, `src/render/AssetRegistry.ts`
  - 完了条件: 全ゲーム内テキストが日本語化され、右下の独立バッジに現在バージョンが常時表示される。
- [x] [AI] デバッグ機能の隠しコマンド化（`Shift + D` およびバージョン表記 2 秒以内 5 連打トグル＋スマホ対応ミニボタン）
  - 対象ファイル: `src/ui/TouchControls.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`, `index.html`
  - 完了条件: 初期状態でデバッグUI・キーが無効化され、隠しコマンド実行時のみ表示＆動作する。
- [x] [AI] Web Audio API シーン連動ループ BGM（通常・確変・JP）・BGM/SE個別音量設定・バックグラウンド自動停止実装
  - 対象ファイル: `src/audio/BgmSynth.ts`, `src/audio/SoundEngine.ts`, `src/storage/SaveManager.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件: 状態に応じて3パターンのループ BGM が遷移し、タブ非アクティブ／スリープ時に `AudioContext` が自動停止・復帰する。
- [x] [AI] PWA 対応（ネオン＆ゴールド調アイコン生成・`manifest.webmanifest`・OGP/メタタグ・`sw.js` キャッシュ配信）
  - 対象ファイル: `scripts/generate-icons.mjs`, `public/icons/*`, `public/manifest.webmanifest`, `public/sw.js`, `index.html`, `src/main.ts`
  - 完了条件: Manifest と Service Worker がエラーなく認識され、アプリ本体および `.glb` モデルがキャッシュ配信される。
- [x] [確認] `v1.0.0` 本番公開前総合動作確認（型チェック・ビルド・隠しコマンド・BGM遷移＆自動停止・PWA認識）
  - 対象ファイル: プロジェクト全体・ブラウザ実行環境
  - 完了条件: `typecheck` / `build` がエラーゼロで通過し、PC横・スマホ縦の両画面ですべての機能が正常動作する。

---

## v1.0.1 — 外部音源（.mp3 / .ogg）差し替え＆自動フォールバック対応

- [x] [AI] `public/audio/` ディレクトリ・`README.txt` 作成および `virtual:audio-manifest` Vite プラグイン実装（404 ゼロ設計）
  - 対象ファイル: `public/audio/README.txt`, `vite.config.ts`, `src/vite-env.d.ts`
  - 完了条件: 実在する `.mp3` / `.ogg` ファイルのみがスキャンされ、未配置ファイルへの無駄な 404 リクエストが発生しない。
- [x] [AI] `AudioAssetManager` による `AudioBuffer` 非同期読み込みと個別シンセフォールバック統合
  - 対象ファイル: `src/audio/AudioAssetManager.ts`, `src/audio/BgmSynth.ts`, `src/audio/SoundEngine.ts`
  - 完了条件: 外部 BGM 3 種・SE 8 種が配置ファイル単位で切り替わり、コイン系 SE のピッチランダム化（0.92〜1.08）・同時発音制限・コンプレッサーによる音割れ防止・クロスフェードが機能する。
- [x] [AI] Service Worker・`ver 1.0.1` バージョン更新および空状態／1ファイル配置切替テスト
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS.md`
  - 完了条件: `typecheck` / `build` がエラーゼロで通り、空状態でエラーゼロ・テスト `.mp3` 配置で該当音のみ切り替わることが確認できる。

---

## v1.0.2 — AI 生成 MP3 向け自動補正・シームレスループ・SW 更新整合性

- [x] [AI] PCM 波形解析による先頭／末尾無音自動トリミング・簡易ノーマライズ係数算出実装
  - 対象ファイル: `src/audio/AudioAssetManager.ts`, `src/core/Config.ts`
  - 完了条件: 振幅しきい値 `0.015` で先頭／末尾無音を自動トリミングし、BGM（RMS基準）・SE（ピーク基準）のゲイン補正値を算出できる。
- [x] [AI] BGM シームレス・クロスフェードループ、1.2秒シーン遷移、マスター `DynamicsCompressorNode` 統合
  - 対象ファイル: `src/audio/SoundEngine.ts`
  - 完了条件: 有効終端の約2.8秒前から次ループへ重なり遷移し、バックグラウンド停止復帰時のタイマー補正とコイン SE 3種（drop/hit/win）のランダムピッチが機能する。
- [x] [AI] 設定モーダル下部クレジットフッター・SW `/audio/` Network First 化・`ver 1.0.2` 更新＆検証
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/main.ts`, `public/sw.js`, `public/audio/README.txt`, `package.json`, `TASKS.md`
  - 完了条件: 音源未使用時はフッター非表示・適用時は控えめ表示となり、テスト MP3 配置時／空状態ともにエラーゼロで `typecheck`・`build`・実機確認を通過する。

---

## v1.0.3 — 90年代アーケード風レトロ・ファンファーレ刷新

- [x] [AI] 90年代メダルポーカー筐体風レトロ FM／電子オルガン調ファンファーレ（約 5.5 秒・C メジャー・約 140 BPM）の実装と `SoundEngine` 統合
  - 対象ファイル: `src/audio/RetroFanfareSynth.ts`, `src/audio/SoundEngine.ts`, `package.json`, `public/sw.js`, `TASKS.md`
  - 完了条件: `se_fanfare.mp3` 未配置時は上昇アルペジオ・メジャー和音リズム・トレモロ＆ビブラート付きフィニッシュ和音の約 5.5 秒ファンファーレが鳴り、配置時は外部音源が優先される。

---

## v1.0.4 — BGM 切替タイミング調整＆デフォルト音量引き上げ

- [x] [AI] ルーレット回転中は直前 BGM を維持し、停止・JP 当選確定時のみ `bgm_jp` へ切り替え＆払い出し終了後に戻す制御実装
  - 対象ファイル: `src/main.ts`, `src/audio/SoundEngine.ts`
  - 完了条件: 回転中は直前 BGM（軽めダッキング）を維持し、JP 当選確定時のみ `'jackpot'` へ切り替わり、非 JP 当選時は通常／確変 BGM を継続し、JP 払い出し完了後に元の BGM へ復帰する。
- [x] [AI] BGM デフォルト音量を `0.65`（65%）へ引き上げ（旧デフォルト保存値の自動移行含む）および `ver 1.0.4` 更新
  - 対象ファイル: `src/core/Config.ts`, `src/storage/SaveManager.ts`, `src/audio/SoundEngine.ts`, `src/ui/HudOverlay.ts`, `package.json`, `public/sw.js`, `TASKS.md`
  - 完了条件: 新規起動・旧デフォルト環境ともに BGM 音量が `0.65` で初期化され、音割れなく `typecheck`・`build`・実機確認を通過する。

---

## v1.1.0 — ブラックアウト溜め延長・タイトル画面追加・デフォルト音量再調整

- [x] [AI] ブラックアウト演出の 3.2 秒延長（段階的暗転＆予兆パルス・カメラじわじわズームイン・BGM 即ミュート＋低域緊張ドローン）
  - 対象ファイル: `src/core/Config.ts`, `src/game/SlotSystem.ts`, `src/game/JackpotSystem.ts`, `src/render/LightingController.ts`, `src/render/CameraDirector.ts`, `src/audio/SoundEngine.ts`
  - 完了条件: スロット・JP ともに約 3.2 秒の暗転溜めが入り、終了後に通常／確変照明・カメラ・BGM へ確実に復帰する。
- [x] [AI] 起動時タイトル画面オーバーレイ（デモカメラ・続きからバッジ・タップしてスタート・設定アイコン・PC/スマホ対応）の実装
  - 対象ファイル: `src/ui/TitleOverlay.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`, `index.html`, `src/core/GameState.ts`
  - 完了条件: 起動時に背景 3D 筐体が稼働した状態でタイトル画面が表示され、スタート操作で音声アンロック＋BGM 開始＋プレイ画面へシームレス遷移する。
- [x] [AI] デフォルト音量を BGM `0.82`（82%）／SE `0.40`（40%）へ更新（既存セーブ移行含む）および `ver 1.1.0` 更新・実機確認
  - 対象ファイル: `src/core/Config.ts`, `src/storage/SaveManager.ts`, `src/ui/HudOverlay.ts`, `package.json`, `public/sw.js`, `TASKS.md`
  - 完了条件: 初回起動・旧セーブ移行・リセットのいずれでも BGM 82% / SE 40% となり、`typecheck`・`build`・PC横／スマホ縦検証を通過する。

---

## v1.2.0 — ゲームセンター 3D 背景環境（`arcade_env.glb`）追加

- [x] [Blender] ゲームセンター空間モデル `public/models/arcade_env.glb` の制作・視点確認・書き出し（5,000 tris 以内）
  - 対象ファイル: `public/models/arcade_env.glb`
  - 完了条件: 1 BU = 1.0 m・+Y Up でフロア・他筐体・柱・壁・天井梁／ダクト・吊り看板が 1,440 tris・白飛び抑えめで書き出される。
- [x] [AI] `AssetRegistry` 読込・ネオン看板文字・`FogExp2`・ブラックアウト暗転連動・軽量品質最適化・タイトルカメラ調整
  - 対象ファイル: `src/render/AssetRegistry.ts`, `src/render/LightingController.ts`, `src/render/SceneManager.ts`, `src/render/CameraDirector.ts`
  - 完了条件: 深いダークネイビー空間とフォグの中に背景が映え、ブラックアウトで背景も暗転し、軽量設定で装飾削減、PC横・スマホ縦で視界遮蔽・FPS大幅低下ゼロ。
- [x] [AI] Service Worker・`ver 1.2.0` 更新および最終検証
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS.md`
  - 完了条件: `typecheck`・`build`・ブラウザ実機検証（タイトル／プレイ／ブラックアウト／軽量）がエラーゼロで完了する。
