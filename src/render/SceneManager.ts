import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CONFIG, computeUpgradeEffects, type DaipanPower } from '../core/Config.ts';
import type { QualityPreset, UpgradeLevels } from '../core/GameState.ts';
import {
  AssetRegistry,
  type ArcadeEnvRefs,
  type ChuckerRefs,
  type FpArmsRefs,
  type RouletteRefs,
  type SlotUnitRefs,
} from './AssetRegistry.ts';
import { CameraDirector } from './CameraDirector.ts';
import { LightingController } from './LightingController.ts';
import { VictoryParticles } from './VictoryParticles.ts';

/**
 * Three.js のレンダラー・ブルームポストプロセス・ライティング・品質プリセット・仮筐体メッシュを管理するクラス
 */
export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly cameraDirector: CameraDirector;
  public readonly assets: AssetRegistry;
  public readonly lighting: LightingController;
  public readonly slotUnit: SlotUnitRefs;
  public readonly chucker: ChuckerRefs;
  public readonly rouletteUnit: RouletteRefs;
  public readonly victoryParticles: VictoryParticles;
  public readonly fpArms: FpArmsRefs;
  public readonly fpArmsAnchor = new THREE.Group();

  private readonly container: HTMLElement;
  private fpArmsPortrait = false;
  private readonly arcadeEnv: ArcadeEnvRefs;
  private readonly pusherMesh: THREE.Group;
  private readonly shooterMesh: THREE.Group;
  private readonly justGuideMesh: THREE.Mesh;
  private readonly justGuideMat: THREE.MeshStandardMaterial;
  private readonly shutterMeshes: THREE.Mesh[] = [];
  private readonly shutterMat: THREE.MeshStandardMaterial;
  private readonly gutterUpgradeMeshes: THREE.Mesh[] = [];
  private readonly leftTargetRingMat: THREE.MeshStandardMaterial;
  private readonly rightTargetRingMat: THREE.MeshStandardMaterial;
  private readonly leftTargetDots: THREE.MeshStandardMaterial[] = [];
  private readonly rightTargetDots: THREE.MeshStandardMaterial[] = [];
  private readonly daipanShockwaves: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    active: boolean;
    elapsed: number;
    duration: number;
    startScale: number;
    endScale: number;
    startOpacity: number;
  }> = [];
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly envRenderTarget: THREE.WebGLRenderTarget;
  private readonly resizeObserver: ResizeObserver;

  private bloomEnabled = true;
  private maxDpr = 2.0;

  constructor(container: HTMLElement, preloadedAssets?: AssetRegistry) {
    this.container = container;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060913);
    this.scene.fog = new THREE.FogExp2(0x060913, 0.042);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.maxDpr));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    container.appendChild(this.renderer.domElement);

    // プロシージャル IBL（金属メダル・筐体フレームの自然な環境反射、白飛び防止のため抑えめ）
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    this.cameraDirector = new CameraDirector(width, height);
    this.scene.add(this.cameraDirector.camera);
    this.assets = preloadedAssets ?? new AssetRegistry();

    this.fpArmsAnchor.name = 'FPArmsCameraAnchor';
    this.cameraDirector.camera.add(this.fpArmsAnchor);
    this.fpArms = this.assets.createFpArmsMesh();
    this.fpArmsAnchor.add(this.fpArms.root);
    this.updateFpArmsLayout(width, height);

    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x1a2238, 0.45);
    this.scene.add(hemi);

    const mainDir = new THREE.DirectionalLight(0xfff5e4, 1.30);
    mainDir.position.set(2.5, 6.5, 4.2);
    mainDir.castShadow = true;
    mainDir.shadow.mapSize.set(1024, 1024);
    mainDir.shadow.camera.near = 1.0;
    mainDir.shadow.camera.far = 16.0;
    mainDir.shadow.camera.left = -3.2;
    mainDir.shadow.camera.right = 3.2;
    mainDir.shadow.camera.top = 3.5;
    mainDir.shadow.camera.bottom = -3.5;
    mainDir.shadow.bias = -0.0005;
    this.scene.add(mainDir);

    const rimDir = new THREE.DirectionalLight(0x4cc9f0, 0.45);
    rimDir.position.set(-3.5, 3.0, -2.5);
    this.scene.add(rimDir);

    const slotSpot = new THREE.SpotLight(0xffffff, 0.20, 12, Math.PI / 4, 0.5, 1.0);
    slotSpot.position.set(0, 4.4, 1.6);
    slotSpot.target.position.set(0, 3.16, CONFIG.CABINET.BACK_WALL_Z);
    this.scene.add(slotSpot);
    this.scene.add(slotSpot.target);

    // ゲームセンター背景環境・筐体・プッシャー・連動チャッカー・スロット・ルーレット・ホッパー・シューターを追加
    this.arcadeEnv = this.assets.createArcadeEnvGroup();
    this.scene.add(this.arcadeEnv.group);

    const cabinet = this.assets.createCabinetGroup();
    this.scene.add(cabinet);

    this.pusherMesh = this.assets.createPusherMesh();
    this.pusherMesh.position.set(
      0,
      0,
      CONFIG.PUSHER.BASE_FRONT_Z - CONFIG.PUSHER.DEPTH / 2
    );
    this.scene.add(this.pusherMesh);

    this.chucker = this.assets.createChuckerMesh();
    this.pusherMesh.add(this.chucker.group);

    this.slotUnit = this.assets.createSlotUnitMesh();
    this.scene.add(this.slotUnit.group);

    this.rouletteUnit = this.assets.createRouletteWheelMesh();
    this.scene.add(this.rouletteUnit.group);

    const hoppers = this.assets.createHopperChutesGroup();
    this.scene.add(hoppers);

    this.shooterMesh = this.assets.createShooterMesh();
    this.shooterMesh.position.set(0, CONFIG.CABINET.SHOOTER_Y, CONFIG.CABINET.SHOOTER_Z);
    this.scene.add(this.shooterMesh);

    this.justGuideMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 2.0,
      transparent: true,
      opacity: 0.9,
      roughness: 0.2,
    });
    this.justGuideMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.024, 10, 24),
      this.justGuideMat
    );
    this.justGuideMesh.rotation.x = Math.PI / 2;
    this.justGuideMesh.position.set(0, -0.18, 0.04);
    this.justGuideMesh.visible = false;
    this.shooterMesh.add(this.justGuideMesh);

    // 左右ガターガード・ネオンシャッター表示メッシュ
    this.shutterMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x00e5ff),
      emissiveIntensity: 1.45,
      transparent: true,
      opacity: 0.72,
      roughness: 0.2,
    });
    const gutterWallX = CONFIG.LOWER_TABLE.WIDTH / 2 + 0.02;
    const shutterGeo = new THREE.BoxGeometry(0.05, 0.36, 1.33);
    for (const sign of [-1, 1] as const) {
      const m = new THREE.Mesh(shutterGeo, this.shutterMat);
      m.position.set(sign * gutterWallX, -0.60, 0.415);
      m.visible = false;
      this.scene.add(m);
      this.shutterMeshes.push(m);
    }

    // 筐体強化ショップ：ガター補助延長ガードメッシュ
    const gutterUpgradeGeo = new THREE.BoxGeometry(0.05, 0.24, 1.0);
    const gutterUpgradeMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.65,
      metalness: 0.72,
      roughness: 0.26,
    });
    for (const sign of [-1, 1] as const) {
      const m = new THREE.Mesh(gutterUpgradeGeo, gutterUpgradeMat);
      m.position.set(sign * gutterWallX, 0.12, 0.25);
      m.visible = false;
      this.scene.add(m);
      this.gutterUpgradeMeshes.push(m);
    }

    // 釘ゾーン左右ターゲット表示ユニット（バンパー＋5連進捗ドット）
    this.leftTargetRingMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: new THREE.Color(0x06b6d4),
      emissiveIntensity: 1.15,
    });
    this.rightTargetRingMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 1.15,
    });
    this.buildTargetVisual(
      CONFIG.TARGETS.LEFT_POS,
      this.leftTargetRingMat,
      0x22d3ee,
      this.leftTargetDots
    );
    this.buildTargetVisual(
      CONFIG.TARGETS.RIGHT_POS,
      this.rightTargetRingMat,
      0xfbbf24,
      this.rightTargetDots
    );

    this.victoryParticles = new VictoryParticles(this.scene);

    // 台パン衝撃波リングプール（軽1枚／強2枚展開用）
    const shockwaveGeo = new THREE.RingGeometry(0.16, 0.25, 32);
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(shockwaveGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.scene.add(mesh);
      this.daipanShockwaves.push({
        mesh,
        mat,
        active: false,
        elapsed: 0,
        duration: 0.26,
        startScale: 1,
        endScale: 4.6,
        startOpacity: 0.85,
      });
    }

    // ポストプロセス（Render -> UnrealBloom -> Output）
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.cameraDirector.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.32,
      0.38,
      1.12
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // LED_ 系マテリアルを収集して LightingController へ引き渡す
    const ledMaterials = this.collectLedMaterials([
      cabinet,
      this.pusherMesh,
      this.slotUnit.group,
    ]);
    this.lighting = new LightingController({
      scene: this.scene,
      hemi,
      mainDir,
      rimDir,
      slotSpot,
      ledMaterials,
      chuckerLed: this.chucker.ledMaterial,
      rouletteLedRing: this.rouletteUnit.ledRingMaterial,
      bloomPass: this.bloomPass,
      envEmissives: this.arcadeEnv.emissiveEntries,
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  /**
   * 品質プリセット（Auto / High / Low）に応じて DPR・影・ブルームを切り替える
   */
  public applyQualityPreset(preset: QualityPreset, isMobileViewport: boolean): void {
    const useLow = preset === 'low' || (preset === 'auto' && isMobileViewport);
    this.maxDpr = useLow ? 1.35 : 2.0;
    this.bloomEnabled = !useLow;
    this.victoryParticles.setEnabled(!useLow);
    this.renderer.shadowMap.enabled = !useLow;
    this.renderer.shadowMap.needsUpdate = true;

    for (const detail of this.arcadeEnv.detailObjects) {
      detail.visible = !useLow;
    }
    for (const mesh of this.arcadeEnv.envMeshes) {
      mesh.receiveShadow = !useLow;
    }

    this.handleResize();
  }

  /**
   * LED_* 命名規則を持つノード（自身または祖先）配下のマテリアルを収集する
   */
  private collectLedMaterials(roots: readonly THREE.Object3D[]): THREE.MeshStandardMaterial[] {
    const set = new Set<THREE.MeshStandardMaterial>();
    for (const root of roots) {
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (!(obj.material instanceof THREE.MeshStandardMaterial)) return;

        let cur: THREE.Object3D | null = obj;
        let isLed = false;
        let isChucker = false;
        while (cur) {
          if (cur.name.startsWith('LED_Chucker')) {
            isChucker = true;
            break;
          }
          if (cur.name.startsWith('LED_')) {
            isLed = true;
            break;
          }
          if (cur === root) break;
          cur = cur.parent;
        }
        if (isLed && !isChucker) {
          set.add(obj.material);
        }
      });
    }
    return Array.from(set);
  }

  /**
   * ウィンドウ／コンテナのサイズ変更に合わせてレンダラー・コンポーザー・カメラを更新する
   */
  public handleResize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.maxDpr));
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);
    this.cameraDirector.updateViewport(width, height);
    this.updateFpArmsLayout(width, height);
  }

  /**
   * 画面サイズ・アスペクト比に応じて一人称アーム用スマホ縦画面判定を更新する
   */
  private updateFpArmsLayout(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.fpArmsPortrait = aspect < 1.0 || width < 768;
  }

  /**
   * スマホ縦画面モード判定を返す
   */
  public isFpArmsPortrait(): boolean {
    return this.fpArmsPortrait;
  }

  /**
   * 上段プッシャー表示位置（Z中心座標）を同期する
   */
  public setPusherZ(centerZ: number): void {
    this.pusherMesh.position.z = centerZ;
  }

  /**
   * 上部シューター表示位置（X座標）を同期する
   */
  public setShooterX(x: number): void {
    this.shooterMesh.position.x = x;
  }

  /**
   * ジャスト投入タイミング発光ガイドの表示を切り替える
   */
  public setJustTimingActive(active: boolean): void {
    this.justGuideMesh.visible = active;
    if (active) {
      this.justGuideMat.emissiveIntensity = 1.9 + 0.35 * Math.sin(performance.now() * 0.015);
    }
  }

  /**
   * 筐体強化ショップの見た目（チャッカー幅拡大・ガター補助レール）を同期する
   */
  public applyUpgrades(upgrades: UpgradeLevels): void {
    const effects = computeUpgradeEffects(upgrades);
    this.chucker.group.scale.x = effects.chuckerWidthScale;

    const len = effects.gutterExtendMeters;
    const showGutter = len > 0.001;
    const signs = [-1, 1] as const;
    for (let i = 0; i < this.gutterUpgradeMeshes.length; i++) {
      const m = this.gutterUpgradeMeshes[i];
      m.visible = showGutter;
      if (showGutter) {
        m.scale.set(1, 1, len);
        m.position.set(signs[i] * CONFIG.CABINET.SIDE_WALL_X, 0.12, 0.25 + len / 2);
      }
    }
  }

  /**
   * ガターガードシャッターの表示位置と点滅状態を同期する
   */
  public setGutterShutterVisual(yPos: number, active: boolean, warningBlink: boolean): void {
    const visible = active || yPos > -0.45;
    for (const mesh of this.shutterMeshes) {
      mesh.position.y = yPos;
      mesh.visible = visible;
    }
    if (visible) {
      const blink = warningBlink ? 0.45 + 0.55 * Math.sin(performance.now() * 0.025) : 1.0;
      this.shutterMat.emissiveIntensity = 1.45 * blink;
      this.shutterMat.opacity = 0.72 * blink;
    }
  }

  /**
   * 左右ターゲットの命中インジケーター（0〜5）とバフ発光を更新する
   */
  public updateTargetVisuals(
    leftHits: number,
    leftBuffActive: boolean,
    rightHits: number,
    rightBuffActive: boolean
  ): void {
    const pulse = 1.4 + 0.65 * Math.sin(performance.now() * 0.012);
    this.leftTargetRingMat.emissiveIntensity = leftBuffActive ? pulse : 0.95;
    this.rightTargetRingMat.emissiveIntensity = rightBuffActive ? pulse : 0.95;

    for (let i = 0; i < this.leftTargetDots.length; i++) {
      const lit = leftBuffActive || i < leftHits;
      this.leftTargetDots[i].emissiveIntensity = lit ? 1.8 : 0.12;
      this.leftTargetDots[i].color.setHex(lit ? 0x67e8f9 : 0x334155);
    }
    for (let i = 0; i < this.rightTargetDots.length; i++) {
      const lit = rightBuffActive || i < rightHits;
      this.rightTargetDots[i].emissiveIntensity = lit ? 1.8 : 0.12;
      this.rightTargetDots[i].color.setHex(lit ? 0xfde047 : 0x334155);
    }
  }

  private buildTargetVisual(
    pos: { readonly x: number; readonly y: number; readonly z: number },
    ringMat: THREE.MeshStandardMaterial,
    dotHex: number,
    dotOut: THREE.MeshStandardMaterial[]
  ): void {
    const group = new THREE.Group();
    group.position.set(pos.x, pos.y, pos.z);

    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(CONFIG.TARGETS.BUMPER_RADIUS, CONFIG.TARGETS.BUMPER_RADIUS, 0.14, 20),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 })
    );
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(CONFIG.TARGETS.BUMPER_RADIUS + 0.01, 0.022, 8, 24),
      ringMat
    );
    ring.position.z = 0.075;
    group.add(ring);

    const dotGeo = new THREE.SphereGeometry(0.022, 8, 8);
    for (let i = 0; i < CONFIG.TARGETS.HITS_FOR_BUFF; i++) {
      const dotMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        emissive: new THREE.Color(dotHex),
        emissiveIntensity: 0.12,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.set(
        (i - (CONFIG.TARGETS.HITS_FOR_BUFF - 1) / 2) * 0.055,
        CONFIG.TARGETS.BUMPER_RADIUS + 0.075,
        0.07
      );
      group.add(dot);
      dotOut.push(dotMat);
    }

    this.scene.add(group);
  }

  /**
   * 台パンヒット時に手前エッジ上へ衝撃波リングを展開する
   */
  public triggerDaipanShockwave(worldX: number, power: DaipanPower): void {
    const first = this.daipanShockwaves[0];
    if (first) {
      first.active = true;
      first.elapsed = 0;
      first.duration = power === 'heavy' ? 0.32 : 0.26;
      first.startScale = 1.0;
      first.endScale = power === 'heavy' ? 6.5 : 4.6;
      first.startOpacity = power === 'heavy' ? 0.95 : 0.85;
      first.mat.color.setHex(0x38bdf8);
      first.mat.opacity = first.startOpacity;
      first.mesh.position.set(worldX, 0.08, 1.06);
      first.mesh.scale.setScalar(first.startScale);
      first.mesh.visible = true;
    }

    const second = this.daipanShockwaves[1];
    if (second) {
      if (power === 'heavy') {
        second.active = true;
        second.elapsed = 0;
        second.duration = 0.26;
        second.startScale = 0.7;
        second.endScale = 4.8;
        second.startOpacity = 0.95;
        second.mat.color.setHex(0xfb923c);
        second.mat.opacity = second.startOpacity;
        second.mesh.position.set(worldX, 0.085, 1.06);
        second.mesh.scale.setScalar(second.startScale);
        second.mesh.visible = true;
      } else {
        second.active = false;
        second.mesh.visible = false;
      }
    }
  }

  /**
   * シーン内補助エフェクト（台パン衝撃波リングなど）を毎フレーム更新する
   */
  public updateEffects(dtSeconds: number): void {
    for (const sw of this.daipanShockwaves) {
      if (!sw.active) continue;
      sw.elapsed += dtSeconds;
      const t = Math.min(1, sw.elapsed / sw.duration);
      const easeOut = 1 - (1 - t) * (1 - t);
      const s = sw.startScale + (sw.endScale - sw.startScale) * easeOut;
      sw.mesh.scale.setScalar(s);
      sw.mat.opacity = sw.startOpacity * (1 - t);
      if (t >= 1) {
        sw.active = false;
        sw.mesh.visible = false;
      }
    }
  }

  /**
   * 1フレーム描画を実行する
   */
  public render(): void {
    if (this.bloomEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cameraDirector.camera);
    }
  }

  /**
   * リソースを破棄する
   */
  public dispose(): void {
    this.resizeObserver.disconnect();
    for (let i = 0; i < this.daipanShockwaves.length; i++) {
      const sw = this.daipanShockwaves[i];
      if (i === 0) {
        sw.mesh.geometry.dispose();
      }
      sw.mat.dispose();
    }
    this.envRenderTarget.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
