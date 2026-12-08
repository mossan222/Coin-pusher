# 3D物理コインプッシャー 演出強化＆UX向上 段階的実装タスクリスト (`TASKS_presentation_ux.md`)

> **参照仕様書:** [SPEC_presentation_ux.md](./SPEC_presentation_ux.md) / [SPEC.md](./SPEC.md)  
> **対象バージョン:** `ver 1.2.0` → `ver 1.3.0`

## 運用ルール

- **1 フェーズずつ順番に実装し、末尾の `[確認]` タスクで動作確認・`npm run typecheck` を通してから次フェーズへ進むこと。**
- **完了したら該当項目を `- [x]` に更新すること。**
- **ラベル凡例:**
  - `[AI]`: TypeScript 実装・設定スキーマ更新・UI 構築・デバッグ拡張
  - `[確認]`: ブラウザ実機／エミュレーション（PC横＋スマホ縦）での動作確認・コンソールエラー検証

---

## Phase 1 — カメラ優先度基盤・シェイク／バイブレーション・スロットリーチ注目演出（6タスク）

> 演出の土台となる「カメラ優先度ステートマシン」「独立加算シェイク」「バイブレーションラッパー」を構築し、スロットリーチ時の注目カメラ＆設定トグルを単体で検証できる状態にする。

- [x] [AI] `Config.ts`・`EventBus.ts`・`SaveManager.ts` の基盤定数および設定スキーマ拡張
  - 対象ファイル: `src/core/Config.ts`, `src/core/EventBus.ts`, `src/storage/SaveManager.ts`
  - 完了条件:
    - `PersistedSettings` に `shakeAndVibrateEnabled: boolean`（デフォルト `true`）と `effectCameraEnabled: boolean`（デフォルト `true`）が追加され、既存セーブ読込時・リセット時も安全に初期化される。
    - `Config.ts` にシェイク上限／リーチ復帰／JP関連の定数が整理される。
    - `npm run typecheck` がエラーなしで通る。

- [x] [AI] `CameraDirector` の優先度ステートマシン化と加算・減衰シェイク＋地鳴り機構の実装
  - 対象ファイル: `src/render/CameraDirector.ts`
  - 完了条件:
    - `setClaim(source, mode)` / `clearClaim(source)` / `transitionClaim(releaseSource, nextSource, nextMode)` が実装され、優先度（`TITLE_DEMO` > `BLACKOUT_ZOOM` > `JP_ROULETTE` > `JP_AVALANCHE` > `SLOT_REACH_*` > `PLAY_DEFAULT`）が競合なく解決される。
    - `triggerCameraShake(intensity, durationMs, options?)` と `setRumbleShake(intensity)` がベース座標から独立した加算レイヤーとして実装され、終了後に元の座標へ 1px のズレなく戻る。
    - `setEffectCameraEnabled(false)` 時に `JP_ROULETTE` 定位置視認のみ許可し、他演出ズームを抑制する。

- [x] [AI] `HapticsManager`（`navigator.vibrate` 安全ラッパー）の実装とライフサイクル接続
  - 対象ファイル: `src/core/HapticsManager.ts`（新規）, `src/main.ts`
  - 完了条件:
    - `blackoutStart` / `blackoutRumble` / `grandJpRelease` / `upgradeGrandRelease` / `miniJpWin` / `slotWin` / `reachSuper` の各パターンが定義される。
    - iOS Safari・PC 等の `navigator.vibrate` 非対応環境で例外を出さず静かにスキップされる。
    - `shakeAndVibrateEnabled === false` および `visibilitychange === 'hidden'` / `pagehide` 時に即 `cancel()` される。

- [x] [AI] スロットリーチ 2 段階注目カメラ・`LightingController` 強調・ハズレ／当たり復帰の実装
  - 対象ファイル: `src/render/CameraDirector.ts`, `src/render/LightingController.ts`, `src/game/SlotSystem.ts`, `src/main.ts`
  - 完了条件:
    - 通常リーチ（`SLOT_REACH_NORMAL`）とロング／SP／確変リーチ（`SLOT_REACH_HIGH`）の 2 段階でスロット上部リールへ滑らかにズーム＆チルトアップし、強リーチ時は背景減光＋`slotSpot` 強調が効く。
    - 第3リール停止後、ハズレ時は `0.4〜0.6秒` 程度で素早く、大当たり時は結果を見せて（`1.1s`）滑らかに通常カメラへ戻る（`777` 時は `JP_ROULETTE` へシームレス遷移）。
    - リーチ注目中も手動投入（クリック／タップ／`Space`／長押し）・左右照準・自動スイング／自動投入が一切フリーズせず動作する。

- [x] [AI] 設定モーダルへの「演出・カメラ」セクション追加とデバッグ `[8] リーチカメラ` 実装
  - 対象ファイル: `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/game/SlotSystem.ts`, `src/main.ts`
  - 完了条件:
    - 設定モーダルに「画面シェイク・振動：ON / OFF」「演出カメラ（ズーム）：ON / OFF」トグルが追加され、`localStorage` へ即時保存される。
    - デバッグモード `[8]` キー／パネルボタンで通常リーチハズレ ⇔ ロング強リーチハズレを交互起動でき、カメラ・照明・シェイクを単体テストできる。

- [x] [確認] Phase 1 単体動作確認（リーチ注目カメラ・シェイク・バイブ・設定連携）
  - 対象環境: PC 横画面 / スマホ縦画面エミュレーション（390×844）
  - 完了条件:
    - デバッグ `[8]`・`[2]`・`[3]` で通常／強リーチのズーム差と照明強調、ハズレ時の素早い復帰、注目中のメダル投入継続が確認できる。
    - 「演出カメラ：OFF」時にリーチズーム・雪崩カメラが抑制されつつ `JP_ROULETTE` 視認は維持される。
    - 「画面シェイク・振動：OFF」時に振動停止し、ON 時のシェイク終了後にカメラ位置ズレが起きない。
    - コンソールエラーゼロで `npm run typecheck` が通る。

---

## Phase 2 — JP演出再設計（グランドJP限定ブラックアウト ＋ 逆転昇格）（5タスク）

> ミニJPの不要な暗転を撤廃し、「グランドJP直撃プチュン」および「ミニJP停止 → 0.9秒後プチュン → 逆転昇格グランドJP」のタイムラインとオーディオ・シェイク同期を実装する。

- [x] [AI] `SoundEngine.stopFanfare()` 追加と JP 3 パターン対応 BGM／SE 同期の整備
  - 対象ファイル: `src/audio/SoundEngine.ts`
  - 完了条件:
    - `stopFanfare(fadeSec?)` により再生中のレトロ／外部ファンファーレを安全停止でき、逆転プチュン突入時に残響が被らない。
    - ミニJP通常当選時は `bgm_jp` へ切り替えず通常／確変 BGM を維持し、グランドJP直撃・逆転昇格の暗転明けのみ `bgm_jp` へ切り替わる設計が整う。

- [x] [AI] `JackpotSystem` のフェーズ拡張（`MINI_UPGRADE_WAIT` / `JP_UPGRADE_BLACKOUT`）と逆転昇格抽選
  - 対象ファイル: `src/game/JackpotSystem.ts`, `src/core/EventBus.ts`
  - 完了条件:
    - `startRoulette(mode: 'normal' | 'mini' | 'mini_upgrade' | 'grand')` が実装され、`MINI_JP` 当選時に 18%（`CONFIG.JP.MINI_TO_GRAND_UPGRADE_RATE`）で逆転昇格へ分岐する。
    - `GRAND_JP` 直撃時は減速停止瞬間（`p >= 0.97`）に `STOP_HOLD` を挟まず即 `JP_BLACKOUT` へ突入する。
    - 逆転昇格のフェイク待ち（`0.90s`）中は払い出し・履歴記録を一切行わず、`0.90s` 経過で `JP_UPGRADE_BLACKOUT`（`3.2s`）へ突入する。

- [x] [AI] 3 パターン演出タイムライン統合（地鳴りシェイク・バイブ・専用テロップ・履歴）
  - 対象ファイル: `src/main.ts`, `src/ui/HudOverlay.ts`, `src/render/LightingController.ts`, `src/game/SlotSystem.ts`
  - 完了条件:
    - **ミニJP通常:** 暗転なし・軽めファンファーレ・中シェイク（`0.085, 350ms`）・バイブ `miniJpWin`・`120枚` 払い出し。
    - **グランドJP直撃:** 突入衝撃（`0.16, 250ms`）→ 暗転後半 `1.5〜3.2s` 地鳴り漸増＆`blackoutRumble` → 暗転明け解放（`0.20, 800ms`・`grandJpRelease`・レインボー・`bgm_jp`・`playFanfare(true)`）。
    - **逆転昇格:** フェイク「ミニJP獲得！」表示 → `0.90s` 後バナー即消去＆プチュン → 地鳴り溜め → 暗転明け「**逆転昇格！！グランドJP獲得！**」＋最大シェイク（`0.22, 800ms`）＋`upgradeGrandRelease`＋`bgm_jp`＋履歴 `逆転グランドJP` 記録。
    - スロット側の `sp_blackout` にも同じ突入／地鳴り／解除シェイク・バイブが連動する。

- [x] [AI] 隠しデバッグモード拡張（`[5]`〜`[7]`, `[0]`）とモバイル折り返しパネル対応
  - 対象ファイル: `src/ui/TouchControls.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - デバッグキー・パネルボタンに `[5] ミニJP通常` / `[6] ミニ→逆転` / `[7] グランド直撃` / `[0] 0枚` が割り当てられ、即座に各 JP パターンを検証できる。
    - スマホ縦画面（幅 390px）でもデバッグパネルが画面外へはみ出さず折り返し表示される。

- [x] [確認] Phase 2 単体動作確認（JP 3 パターン全ルート検証）
  - 対象環境: PC 横画面 / スマホ縦画面エミュレーション
  - 完了条件:
    - デバッグ `[5]`（ミニJP通常）でブラックアウトせず BGM 維持のままテンポよく 120 枚払い出される。
    - デバッグ `[6]`（逆転昇格）で「ミニJP獲得！」表示後約 0.9 秒でプチュン暗転し、暗転明けに専用テロップ・レインボー・`bgm_jp`・プログレッシブ全額払い出し・二重払い出しなし・履歴 `逆転グランドJP` 記録が確認できる。
    - デバッグ `[7]`（グランド直撃）で停止直前の予告なしプチュン→地鳴り溜め→解放と、終了後の通常カメラ／通常 BGM 復帰が確認できる。
    - コンソールエラーゼロで `npm run typecheck` が通る。

---

## Phase 3 — 初回チュートリアル・遊び方ヘルプモーダル・統合仕上げ（6タスク）

> 初見プレイヤー向けの 5 ステップ自動ガイドと、いつでも開ける 4 タブ式「遊び方・ヘルプ」モーダルを実装し、誤投入防止とレスポンシブスクロールを整えて `ver 1.3.0` へ仕上げる。

- [x] [AI] 入力ブロック一元管理（`syncInputBlockState`）と `SaveManager` 既読フラグ統合
  - 対象ファイル: `src/storage/SaveManager.ts`, `src/main.ts`
  - 完了条件:
    - `SavePayload.tutorialCompleted`（デフォルト `false`、既存メダル投入済みセーブは自動 `true` 移行、リセット時は `false`）が保存・復元される。
    - タイトル画面・設定モーダル・ヘルプモーダル・チュートリアルガイドのいずれかが表示中の間は背面キャンバスへのクリック／タップ／`Space` 投入およびタイトル誤スタートが完全にブロックされる。

- [x] [AI] いつでも開ける「遊び方・ヘルプ」モーダル（`HelpModal.ts`）の実装
  - 対象ファイル: `src/ui/HelpModal.ts`（新規）
  - 完了条件:
    - 4 タブ（`基本操作` / `スロット・確変` / `ボール・JP` / `設定・キー操作`）でルール・配当・保留期待度・12ポケット・逆転昇格・ショートカットが分かりやすく図解／表組み表示される。
    - スクロール領域に `touch-action: pan-y; overscroll-behavior: contain` が設定され、スマホ縦画面でも指スワイプで滑らかにスクロールし見切れない。
    - モーダル内から「初回ガイドをもう一度見る」アクションを呼び出せる。

- [x] [AI] 初回プレイ向け 5 ステップガイド（`TutorialOverlay.ts`）とデバッグ `[9] 初回ガイド` の実装
  - 対象ファイル: `src/ui/TutorialOverlay.ts`（新規）, `src/ui/HudOverlay.ts`, `src/ui/TouchControls.ts`, `src/main.ts`
  - 完了条件:
    - 初回スタート直後に 5 ステップ（①メダル投入・照準 → ②チャッカー・保留ランプ → ③ボール・JPルーレット → ④確変・激アツ演出 → ⑤ヘルプ・無料リチャージ）がスポットライトハイライト付きで案内される。
    - 「スキップ」「戻る」「次へ」「ゲームを始める！」およびキーボード（`←`/`→`/`Enter`/`Esc`）、リサイズ時のハイライト追従が動作する。
    - 完了またはスキップ時に `tutorialCompleted = true` が即保存され、2 回目以降のスタートでは表示されない。デバッグ `[9]` でいつでも再テストできる。

- [x] [AI] タイトル画面・プレイ HUD・設定モーダルへのヘルプ＆ガイド導線の統合
  - 対象ファイル: `src/ui/TitleOverlay.ts`, `src/ui/HudOverlay.ts`, `src/main.ts`
  - 完了条件:
    - タイトル画面右上およびプレイ画面 HUD 右上に `?` ボタンが配置され、いつでも「遊び方・ヘルプ」モーダルを開ける。
    - 設定モーダル内に「📖 遊び方・ルールを見る」「🎓 初回ガイドをもう一度見る」ボタンが配置され、排他的に切り替わる。
    - PC の `H` / `?` キーおよび `Esc` キーでヘルプを開閉できる。

- [x] [確認] Phase 3 総合動作確認（全柱統合・レスポンシブ・セーブ／リセット検証）
  - 対象環境: PC 横画面 / スマホ縦画面エミュレーション（390×844）
  - 完了条件:
    - 新規状態（またはセーブ初期化後）のスタート直後に 5 ステップガイドが自動表示され、リロード後の 2 回目スタートでは表示されない。
    - タイトル画面 `?`・プレイ中 `?`・設定モーダル内の 3 導線すべてからヘルプが開け、表示中の誤投入・誤スタートが起きない。
    - スマホ縦画面でヘルプ全 4 タブおよび設定モーダルが縦スクロールでき、UI の重なりや見切れがない。
    - 隠しデバッグ `[1]〜[0]` 全機能がコンソールエラーゼロで正常動作する。

- [x] [AI] `ver 1.3.0` バージョン表記更新および最終ビルド検証
  - 対象ファイル: `package.json`, `public/sw.js`, `TASKS_presentation_ux.md`
  - 完了条件:
    - `package.json` のバージョンが `1.3.0`、Service Worker キャッシュ名が更新される。
    - `npm run typecheck` および `npm run build` がエラーゼロで通過する。
