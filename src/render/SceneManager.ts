import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { CONFIG } from '../core/Config.ts';
import type { QualityPreset } from '../core/GameState.ts';
import {
  AssetRegistry,
  type ArcadeEnvRefs,
  type ChuckerRefs,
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

  private readonly container: HTMLElement;
  private readonly arcadeEnv: ArcadeEnvRefs;
  private readonly pusherMesh: THREE.Group;
  private readonly shooterMesh: THREE.Group;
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
    this.assets = preloadedAssets ?? new AssetRegistry();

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

    this.victoryParticles = new VictoryParticles(this.scene);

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
    this.envRenderTarget.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
