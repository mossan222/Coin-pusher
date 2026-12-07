import * as THREE from 'three';
import { CONFIG } from '../core/Config.ts';
import { AssetRegistry } from './AssetRegistry.ts';
import { CameraDirector } from './CameraDirector.ts';

/**
 * Three.js のレンダラー・シーン・ライティング・仮筐体メッシュを管理するクラス
 */
export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly cameraDirector: CameraDirector;
  public readonly assets: AssetRegistry;

  private readonly container: HTMLElement;
  private readonly pusherMesh: THREE.Group;
  private readonly shooterMesh: THREE.Group;
  private readonly resizeObserver: ResizeObserver;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x090c14);
    this.scene.fog = new THREE.Fog(0x090c14, 10, 26);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    this.cameraDirector = new CameraDirector(width, height);
    this.assets = new AssetRegistry();

    this.setupLights();

    // 仮筐体・プッシャー・シューターをシーンへ追加
    const cabinet = this.assets.createCabinetGroup();
    this.scene.add(cabinet);

    this.pusherMesh = this.assets.createPusherMesh();
    this.pusherMesh.position.set(
      0,
      0,
      CONFIG.PUSHER.BASE_FRONT_Z - CONFIG.PUSHER.DEPTH / 2
    );
    this.scene.add(this.pusherMesh);

    this.shooterMesh = this.assets.createShooterMesh();
    this.shooterMesh.position.set(0, CONFIG.CABINET.SHOOTER_Y, CONFIG.CABINET.SHOOTER_Z);
    this.scene.add(this.shooterMesh);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
  }

  /**
   * 基本ライティングを構築する
   */
  private setupLights(): void {
    const hemi = new THREE.HemisphereLight(0xeef4ff, 0x242c47, 1.25);
    this.scene.add(hemi);

    const mainDir = new THREE.DirectionalLight(0xfff5e4, 2.3);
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

    const rimLight = new THREE.DirectionalLight(0x4cc9f0, 1.0);
    rimLight.position.set(-3.5, 3.0, -2.5);
    this.scene.add(rimLight);
  }

  /**
   * ウィンドウ／コンテナのサイズ変更に合わせてレンダラーとカメラを更新する
   */
  public handleResize(): void {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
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
    this.renderer.render(this.scene, this.cameraDirector.camera);
  }

  /**
   * リソースを破棄する
   */
  public dispose(): void {
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }
}
