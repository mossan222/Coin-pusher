import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CONFIG,
  JP_POCKETS,
  JP_POCKETS_HIGH_RISK,
  type FieldBallType,
  type JpCourseId,
} from '../core/Config.ts';

/** スロット絵柄一覧（ドラム円周上の配置順） */
export const SLOT_SYMBOLS = ['1', '2', '3', '4', '5', '6', '7', 'BALL'] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];

/** モデルアセットID一覧 */
export type ModelAssetId =
  | 'medal'
  | 'field_ball'
  | 'pusher_table'
  | 'cabinet_body'
  | 'shooter'
  | 'chucker'
  | 'slot_unit'
  | 'roulette_wheel'
  | 'hopper_chute'
  | 'arcade_env'
  | 'fp_arms';

interface ModelSpec {
  readonly id: ModelAssetId;
  readonly expectedSize: readonly [number, number, number];
}

const MODEL_SPECS: readonly ModelSpec[] = [
  { id: 'medal', expectedSize: [0.34, 0.055, 0.34] },
  { id: 'field_ball', expectedSize: [0.56, 0.56, 0.56] },
  { id: 'pusher_table', expectedSize: [3.36, 0.22, 1.80] },
  { id: 'cabinet_body', expectedSize: [4.50, 3.80, 3.20] },
  { id: 'shooter', expectedSize: [0.46, 0.34, 0.30] },
  { id: 'chucker', expectedSize: [0.56, 0.38, 0.24] },
  { id: 'slot_unit', expectedSize: [2.24, 0.84, 0.44] },
  { id: 'roulette_wheel', expectedSize: [1.96, 1.96, 0.25] },
  { id: 'hopper_chute', expectedSize: [0.50, 0.44, 0.50] },
  { id: 'arcade_env', expectedSize: [28.8, 9.8, 28.4] },
  { id: 'fp_arms', expectedSize: [1.10, 0.55, 0.70] },
];

/** スロットユニット操作用ハンドル */
export interface SlotUnitRefs {
  readonly group: THREE.Group;
  readonly reels: [THREE.Object3D, THREE.Object3D, THREE.Object3D];
  readonly frameMaterial: THREE.MeshStandardMaterial;
}

/** チャッカー操作用ハンドル */
export interface ChuckerRefs {
  readonly group: THREE.Group;
  readonly ledMaterial: THREE.MeshStandardMaterial;
}

/** ルーレットユニット操作用ハンドル */
export interface RouletteRefs {
  readonly group: THREE.Group;
  readonly rotor: THREE.Object3D;
  readonly pin: THREE.Object3D;
  readonly ledRingMaterial: THREE.MeshStandardMaterial;
  readonly faceMaterial: THREE.MeshStandardMaterial;
}

/** ゲーセン背景の発光マテリアル参照 */
export interface EnvEmissiveEntry {
  readonly material: THREE.MeshStandardMaterial;
  readonly baseIntensity: number;
}

/** ゲームセンター背景環境アセット参照 */
export interface ArcadeEnvRefs {
  readonly group: THREE.Group;
  readonly emissiveEntries: readonly EnvEmissiveEntry[];
  readonly detailObjects: readonly THREE.Object3D[];
  readonly envMeshes: readonly THREE.Mesh[];
}

/** 一人称アーム参照ハンドル */
export interface FpArmsRefs {
  readonly root: THREE.Group;
  readonly rightArmPivot: THREE.Object3D;
  readonly rightWristPivot: THREE.Object3D;
  readonly rightThumbPivot: THREE.Object3D;
  readonly rightIndexPivot: THREE.Object3D;
  readonly rightOtherFingersPivot: THREE.Object3D;
  readonly heldCoinSocket: THREE.Object3D;
  readonly heldCoinMesh: THREE.Mesh;
  readonly heldCoinMaterial: THREE.MeshStandardMaterial;
  readonly leftArmPivot: THREE.Object3D;
  readonly leftWristPivot: THREE.Object3D;
  readonly leftFingersPivot: THREE.Object3D;
  readonly medalCup: THREE.Object3D;
}

/**
 * Blender 製 .glb アセットの非同期読み込み・寸法検証・自動バインドおよび仮形状フォールバックを担うクラス
 */
export class AssetRegistry {
  private readonly loadedModels = new Map<ModelAssetId, THREE.Group>();
  private readonly loader = new GLTFLoader();
  private reelTextureCache: THREE.CanvasTexture | null = null;
  private readonly rouletteTextures: Partial<Record<JpCourseId, THREE.CanvasTexture>> = {};

  /**
   * public/models/*.glb を一括で事前読み込みする（未配置ファイルは安全に仮形状フォールバック）
   */
  public async preloadAll(): Promise<void> {
    const tasks = MODEL_SPECS.map((spec) => this.tryLoadModel(spec));
    await Promise.allSettled(tasks);
    console.info(
      `AssetRegistry: ${this.loadedModels.size}/${MODEL_SPECS.length} GLB models loaded`
    );
  }

  /**
   * 指定モデルを読み込み済みか返す
   */
  public hasModel(id: ModelAssetId): boolean {
    return this.loadedModels.has(id);
  }

  /**
   * 単一 .glb の存在・マジックヘッダを検証して読み込み、バウンディングボックス寸法をチェックする
   */
  private async tryLoadModel(spec: ModelSpec): Promise<void> {
    const url = `/models/${spec.id}.glb`;
    try {
      const response = await fetch(url);
      if (!response.ok) return;

      const buffer = await response.arrayBuffer();
      if (buffer.byteLength < 12) return;

      // glTF Binary マジックナンバー "glTF" (0x46546C67) を検証（SPA HTML フォールバック誤読防止）
      const magic = new DataView(buffer).getUint32(0, true);
      if (magic !== 0x46546c67) return;

      const gltf = await this.loader.parseAsync(buffer, '/models/');
      const root = gltf.scene;
      root.updateMatrixWorld(true);

      this.configureLoadedMeshes(root);
      this.validateDimensions(spec, root);
      this.loadedModels.set(spec.id, root);
    } catch (err) {
      console.warn(`AssetRegistry fallback (${spec.id}):`, err);
    }
  }

  /**
   * 読み込んだメッシュのシャドウおよび透過設定を整える
   */
  private configureLoadedMeshes(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mat = obj.material;
      const isTransparent =
        mat instanceof THREE.Material && (mat.transparent || mat.opacity < 0.99);
      obj.castShadow = !isTransparent;
      obj.receiveShadow = !isTransparent;
    });
  }

  /**
   * 読み込んだモデルのバウンディングボックスと想定寸法の乖離を検証する
   */
  private validateDimensions(spec: ModelSpec, root: THREE.Object3D): void {
    const box = new THREE.Box3().setFromObject(root);
    if (box.isEmpty()) return;
    const size = new THREE.Vector3();
    box.getSize(size);
    const [ew, eh, ed] = spec.expectedSize;
    const ratioW = size.x / ew;
    const ratioH = size.y / eh;
    const ratioD = size.z / ed;
    if (
      ratioW < 0.5 ||
      ratioW > 2.0 ||
      ratioH < 0.5 ||
      ratioH > 2.0 ||
      ratioD < 0.5 ||
      ratioD > 2.0
    ) {
      console.warn(
        `[AssetRegistry] 寸法乖離 (${spec.id}): 実際=(${size.x.toFixed(2)}, ${size.y.toFixed(2)}, ${size.z.toFixed(2)}) 想定=(${ew}, ${eh}, ${ed})`
      );
    }
  }

  /**
   * クローン時にマテリアルを独立させて個別発光制御できるようにする
   */
  private cloneModelScene(id: ModelAssetId): THREE.Group | null {
    const src = this.loadedModels.get(id);
    if (!src) return null;
    const clone = src.clone(true);
    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => m.clone());
        } else if (obj.material instanceof THREE.Material) {
          obj.material = obj.material.clone();
        }
      }
    });
    return clone;
  }

  /**
   * メダル描画用の単一ジオメトリとマテリアルを生成する（medal.glb 優先）
   */
  public createMedalAssets(): {
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
  } {
    const loaded = this.cloneModelScene('medal');
    if (loaded) {
      let foundMesh: THREE.Mesh | null = null;
      loaded.traverse((obj) => {
        if (!foundMesh && obj instanceof THREE.Mesh) {
          foundMesh = obj;
        }
      });
      if (foundMesh) {
        const mesh = foundMesh as THREE.Mesh;
        mesh.updateMatrixWorld(true);
        const geo = mesh.geometry.clone();
        // ローカル変換がある場合は頂点へ焼き込み InstancedMesh のスケールと一致させる
        if (!mesh.matrixWorld.equals(new THREE.Matrix4())) {
          geo.applyMatrix4(mesh.matrixWorld);
        }
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
        if (mat instanceof THREE.MeshStandardMaterial) {
          // InstancedMesh.setColorAt による倍率・ヘビー色分けのためベース色は白にする
          mat.color.setHex(0xffffff);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
          mat.metalness = 0.85;
          mat.roughness = 0.30;
        }
        return { geometry: geo, material: mat };
      }
    }

    const geometry = new THREE.CylinderGeometry(
      CONFIG.MEDAL.RADIUS,
      CONFIG.MEDAL.RADIUS,
      CONFIG.MEDAL.THICKNESS,
      24
    );
    const material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.85,
      roughness: 0.30,
      emissive: 0x000000,
      emissiveIntensity: 0,
    });
    return { geometry, material };
  }

  /**
   * 筐体・下段フィールド・ガター・バックボード・ピン・前面ガイドを生成する（cabinet_body.glb 優先）
   */
  public createCabinetGroup(): THREE.Group {
    const loaded = this.cloneModelScene('cabinet_body');
    if (loaded) {
      loaded.name = 'CabinetGLB';
      const frontGlass = loaded.getObjectByName('Cabinet_FrontGlass');
      if (
        frontGlass instanceof THREE.Mesh &&
        frontGlass.material instanceof THREE.MeshStandardMaterial
      ) {
        frontGlass.material.transparent = true;
        frontGlass.material.opacity = 0.08;
        frontGlass.material.roughness = 0.25;
        frontGlass.material.depthWrite = false;
      }
      return loaded;
    }

    const group = new THREE.Group();
    group.name = 'CabinetProvisional';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x1a2030,
      metalness: 0.45,
      roughness: 0.55,
    });
    const fieldMat = new THREE.MeshStandardMaterial({
      color: 0x22293e,
      metalness: 0.35,
      roughness: 0.45,
    });
    const trimGoldMat = new THREE.MeshStandardMaterial({
      color: 0xe6b43c,
      metalness: 0.8,
      roughness: 0.28,
    });
    const pinMat = new THREE.MeshStandardMaterial({
      color: 0xd9e4ff,
      metalness: 0.9,
      roughness: 0.2,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x99d6ff,
      transparent: true,
      opacity: 0.14,
      roughness: 0.1,
      metalness: 0.1,
      depthWrite: false,
    });

    const createLedMat = (): THREE.MeshStandardMaterial =>
      new THREE.MeshStandardMaterial({
        color: 0x00d9ff,
        emissive: new THREE.Color(0x00d9ff),
        emissiveIntensity: 1.25,
        roughness: 0.2,
      });

    const lowerGeo = new THREE.BoxGeometry(
      CONFIG.LOWER_TABLE.WIDTH,
      CONFIG.LOWER_TABLE.THICKNESS,
      CONFIG.LOWER_TABLE.DEPTH
    );
    const lowerMesh = new THREE.Mesh(lowerGeo, fieldMat);
    lowerMesh.position.set(0, -CONFIG.LOWER_TABLE.THICKNESS / 2, 0);
    lowerMesh.receiveShadow = true;
    lowerMesh.castShadow = true;
    group.add(lowerMesh);

    const frontTrim = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.LOWER_TABLE.WIDTH + 0.02, 0.04, 0.05),
      trimGoldMat
    );
    frontTrim.position.set(0, -0.02, CONFIG.LOWER_TABLE.DEPTH / 2 - 0.01);
    group.add(frontTrim);

    const outerWallGeo = new THREE.BoxGeometry(0.14, 1.45, 3.00);
    for (const sign of [-1, 1] as const) {
      const wall = new THREE.Mesh(outerWallGeo, bodyMat);
      wall.position.set(sign * (CONFIG.CABINET.GUTTER_OUTER_X + 0.07), 0.35, -0.15);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 2.96), createLedMat());
      strip.name = sign < 0 ? 'LED_Main_L' : 'LED_Main_R';
      strip.position.set(sign * (CONFIG.CABINET.GUTTER_OUTER_X + 0.07), 1.09, -0.15);
      group.add(strip);
    }

    const upperSideGeo = new THREE.BoxGeometry(0.05, 1.05, 1.95);
    for (const sign of [-1, 1] as const) {
      const upperSide = new THREE.Mesh(upperSideGeo, bodyMat);
      upperSide.position.set(sign * (CONFIG.CABINET.SIDE_WALL_X + 0.025), 0.72, -0.68);
      upperSide.castShadow = true;
      upperSide.receiveShadow = true;
      group.add(upperSide);
    }

    const backWallGeo = new THREE.BoxGeometry(3.60, CONFIG.CABINET.BACK_WALL_HEIGHT, 0.16);
    const backWall = new THREE.Mesh(backWallGeo, bodyMat);
    backWall.position.set(
      0,
      0.23 + CONFIG.CABINET.BACK_WALL_HEIGHT / 2,
      CONFIG.CABINET.BACK_WALL_Z - 0.08
    );
    backWall.receiveShadow = true;
    backWall.castShadow = true;
    group.add(backWall);

    const archBar = new THREE.Mesh(new THREE.BoxGeometry(4.40, 0.12, 0.24), createLedMat());
    archBar.name = 'LED_Arch';
    archBar.position.set(0, 3.65, CONFIG.CABINET.BACK_WALL_Z + 0.04);
    group.add(archBar);

    const pinLength = Math.abs(CONFIG.CABINET.FRONT_GLASS_Z - CONFIG.CABINET.BACK_WALL_Z);
    const pinGeo = new THREE.CylinderGeometry(
      CONFIG.CABINET.PIN_RADIUS,
      CONFIG.CABINET.PIN_RADIUS,
      pinLength,
      16
    );
    const pinCenterZ = (CONFIG.CABINET.BACK_WALL_Z + CONFIG.CABINET.FRONT_GLASS_Z) / 2;

    for (const pin of CONFIG.CABINET.PINS) {
      const pinMesh = new THREE.Mesh(pinGeo, pinMat);
      pinMesh.rotation.x = Math.PI / 2;
      pinMesh.position.set(pin.x, pin.y, pinCenterZ);
      pinMesh.castShadow = true;
      group.add(pinMesh);
    }

    const glassHeight =
      CONFIG.CABINET.FRONT_GLASS_MAX_Y - CONFIG.CABINET.FRONT_GLASS_MIN_Y;
    const glassMesh = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.LOWER_TABLE.WIDTH, glassHeight, 0.03),
      glassMat
    );
    glassMesh.position.set(
      0,
      CONFIG.CABINET.FRONT_GLASS_MIN_Y + glassHeight / 2,
      CONFIG.CABINET.FRONT_GLASS_Z
    );
    group.add(glassMesh);

    const guardMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.75,
      roughness: 0.25,
    });
    for (const sign of [-1, 1] as const) {
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 1.22), guardMat);
      guard.position.set(sign * CONFIG.CABINET.SIDE_WALL_X, 0.34, 0.45);
      guard.castShadow = true;
      group.add(guard);
    }

    return group;
  }

  /**
   * 往復する上段プッシャー台を生成する（pusher_table.glb 優先）
   */
  public createPusherMesh(): THREE.Group {
    const loaded = this.cloneModelScene('pusher_table');
    if (loaded) {
      // pusher_table.glb は上面中央 (0,0,0) 原点のため Y = TOP_Y に配置して物理コライダーと一致させる
      const wrapper = new THREE.Group();
      wrapper.name = 'PusherGLB';
      loaded.position.y = CONFIG.PUSHER.TOP_Y;
      wrapper.add(loaded);
      return wrapper;
    }

    const group = new THREE.Group();
    const height = CONFIG.PUSHER.TOP_Y - CONFIG.PUSHER.BOTTOM_Y;
    const centerY = CONFIG.PUSHER.BOTTOM_Y + height / 2;

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.PUSHER.WIDTH, height, CONFIG.PUSHER.DEPTH),
      new THREE.MeshStandardMaterial({
        color: 0x2d3752,
        metalness: 0.45,
        roughness: 0.4,
      })
    );
    body.position.set(0, centerY, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const frontEdge = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.PUSHER.WIDTH, 0.04, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x00e5ff,
        emissive: new THREE.Color(0x00e5ff),
        emissiveIntensity: 1.25,
        roughness: 0.2,
      })
    );
    frontEdge.name = 'LED_Pusher_Edge';
    frontEdge.position.set(0, CONFIG.PUSHER.TOP_Y - 0.02, CONFIG.PUSHER.DEPTH / 2);
    group.add(frontEdge);

    return group;
  }

  /**
   * 上段前面中央に追従するスタートチャッカーを生成する（chucker.glb 優先）
   */
  public createChuckerMesh(): ChuckerRefs {
    const loaded = this.cloneModelScene('chucker');
    if (loaded) {
      loaded.name = 'ChuckerGLB';
      loaded.position.set(0, CONFIG.PUSHER.TOP_Y, CONFIG.PUSHER.DEPTH / 2 + 0.04);

      const ledMat = this.findFirstLedMaterial(loaded, 'LED_Chucker');
      if (ledMat) {
        return { group: loaded, ledMaterial: ledMat };
      }

      const fallbackMat = new THREE.MeshStandardMaterial({
        color: 0x00f5d4,
        emissive: new THREE.Color(0x00f5d4),
        emissiveIntensity: 1.45,
      });
      return { group: loaded, ledMaterial: fallbackMat };
    }

    const group = new THREE.Group();
    group.name = 'ChuckerProvisional';
    group.position.set(0, CONFIG.PUSHER.TOP_Y, CONFIG.PUSHER.DEPTH / 2 + 0.04);

    const ledMaterial = new THREE.MeshStandardMaterial({
      color: 0x00f5d4,
      emissive: new THREE.Color(0x00f5d4),
      emissiveIntensity: 1.45,
      roughness: 0.2,
    });

    const w = CONFIG.CHUCKER.WIDTH;
    const h = CONFIG.CHUCKER.HEIGHT;
    const postThick = 0.045;

    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(postThick, h, 0.08), ledMaterial);
    leftPost.name = 'LED_Chucker';
    leftPost.position.set(-w / 2, h / 2, 0);
    group.add(leftPost);

    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(postThick, h, 0.08), ledMaterial);
    rightPost.name = 'LED_Chucker';
    rightPost.position.set(w / 2, h / 2, 0);
    group.add(rightPost);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(w + postThick, 0.05, 0.10), ledMaterial);
    topBar.name = 'LED_Chucker';
    topBar.position.set(0, h, 0);
    group.add(topBar);

    const gateField = new THREE.Mesh(
      new THREE.PlaneGeometry(w - postThick, h - 0.04),
      new THREE.MeshBasicMaterial({
        color: 0x00f5d4,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    gateField.position.set(0, h / 2, 0);
    group.add(gateField);

    return { group, ledMaterial };
  }

  /**
   * 3桁3Dドラムスロットユニットを生成する（slot_unit.glb 優先・制御ノード自動バインド）
   */
  public createSlotUnitMesh(): SlotUnitRefs {
    const reelTexture = this.getReelTexture();
    const reelMat = new THREE.MeshStandardMaterial({
      map: reelTexture,
      emissiveMap: reelTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.22,
      roughness: 0.58,
      metalness: 0.05,
    });

    const loaded = this.cloneModelScene('slot_unit');
    if (loaded) {
      loaded.name = 'SlotUnitGLB';
      loaded.position.set(0, 3.16, CONFIG.CABINET.BACK_WALL_Z + 0.22);

      const r0 = loaded.getObjectByName('Reel_0');
      const r1 = loaded.getObjectByName('Reel_1');
      const r2 = loaded.getObjectByName('Reel_2');
      const frameMat =
        this.findFirstLedMaterial(loaded, 'LED_Slot_Frame') ??
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: new THREE.Color(0x38bdf8),
          emissiveIntensity: 1.35,
        });

      if (r0 && r1 && r2) {
        // .glb 内リールの回転軸・絵柄テクスチャをプログラム側と統一する
        const reelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.46, 32, 1, true);
        for (const reelNode of [r0, r1, r2]) {
          // 既存の子をクリアし、正確なUVを持つドラムメッシュをバインド
          reelNode.clear();
          const drum = new THREE.Mesh(reelGeo, reelMat);
          drum.rotation.z = Math.PI / 2;
          reelNode.add(drum);
        }
        return {
          group: loaded,
          reels: [r0, r1, r2],
          frameMaterial: frameMat,
        };
      }
      console.warn('[AssetRegistry] slot_unit.glb に Reel_0〜2 が見つからないため仮形状へフォールバック');
    }

    const group = new THREE.Group();
    group.name = 'SlotUnitProvisional';
    group.position.set(0, 3.16, CONFIG.CABINET.BACK_WALL_Z + 0.22);

    const housingMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      metalness: 0.65,
      roughness: 0.35,
    });
    const frameMaterial = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x38bdf8),
      emissiveIntensity: 1.35,
      roughness: 0.2,
    });

    const housing = new THREE.Mesh(new THREE.BoxGeometry(2.10, 0.72, 0.34), housingMat);
    housing.position.set(0, 0, -0.06);
    group.add(housing);

    const bezelTop = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.06, 0.40), frameMaterial);
    bezelTop.name = 'LED_Slot_Frame';
    bezelTop.position.set(0, 0.39, -0.02);
    group.add(bezelTop);

    const bezelBottom = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.06, 0.40), frameMaterial);
    bezelBottom.name = 'LED_Slot_Frame';
    bezelBottom.position.set(0, -0.39, -0.02);
    group.add(bezelBottom);

    for (const sign of [-1, 1] as const) {
      const bezelSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.84, 0.40), frameMaterial);
      bezelSide.name = 'LED_Slot_Frame';
      bezelSide.position.set(sign * 1.08, 0, -0.02);
      group.add(bezelSide);
    }

    const winLineMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: new THREE.Color(0xffb703),
      emissiveIntensity: 1.4,
      roughness: 0.2,
    });
    for (const sign of [-1, 1] as const) {
      const marker = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.06), winLineMat);
      marker.position.set(sign * 0.96, 0, 0.22);
      group.add(marker);
    }

    const reelGeo = new THREE.CylinderGeometry(0.26, 0.26, 0.46, 32, 1, true);
    const reels: THREE.Object3D[] = [];
    const offsetsX = [-0.58, 0, 0.58];
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      pivot.name = `Reel_${i}`;
      pivot.position.set(offsetsX[i], 0, 0.02);
      const reel = new THREE.Mesh(reelGeo, reelMat);
      reel.rotation.z = Math.PI / 2;
      pivot.add(reel);
      group.add(pivot);
      reels.push(pivot);
    }

    return {
      group,
      reels: reels as [THREE.Object3D, THREE.Object3D, THREE.Object3D],
      frameMaterial,
    };
  }

  /**
   * 3Dドラムリール側面用テクスチャを取得・生成する
   */
  private getReelTexture(): THREE.CanvasTexture {
    if (this.reelTextureCache) return this.reelTextureCache;

    const cellW = 256;
    const cellH = 256;
    const canvas = document.createElement('canvas');
    canvas.width = cellW * SLOT_SYMBOLS.length;
    canvas.height = cellH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('リールテクスチャ用 2D コンテキストを取得できませんでした。');
    }

    const palette: Record<SlotSymbol, { bg: string; fg: string; stroke: string }> = {
      '1': { bg: '#2b0918', fg: '#ff4d6d', stroke: '#ffd166' },
      '2': { bg: '#091f36', fg: '#38bdf8', stroke: '#bae6fd' },
      '3': { bg: '#2b0918', fg: '#ff758f', stroke: '#ffd166' },
      '4': { bg: '#091f36', fg: '#60a5fa', stroke: '#bfdbfe' },
      '5': { bg: '#2b0918', fg: '#fb7185', stroke: '#fde047' },
      '6': { bg: '#091f36', fg: '#22d3ee', stroke: '#a5f3fc' },
      '7': { bg: '#3b0764', fg: '#fde047', stroke: '#ff007f' },
      BALL: { bg: '#052e2b', fg: '#34d399', stroke: '#f472b6' },
    };

    SLOT_SYMBOLS.forEach((symbol, index) => {
      const x0 = index * cellW;
      const theme = palette[symbol];

      ctx.fillStyle = theme.bg;
      ctx.fillRect(x0, 0, cellW, cellH);

      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 6;
      ctx.strokeRect(x0 + 3, 3, cellW - 6, cellH - 6);

      ctx.save();
      ctx.translate(x0 + cellW / 2, cellH / 2);
      ctx.rotate(Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (symbol === 'BALL') {
        ctx.beginPath();
        ctx.arc(0, -14, 54, 0, Math.PI * 2);
        ctx.fillStyle = '#10b981';
        ctx.fill();
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#f472b6';
        ctx.stroke();

        ctx.font =
          '900 40px "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.fillText('ボール', 0, 68);
      } else {
        ctx.font = '900 156px "Segoe UI", sans-serif';
        ctx.lineWidth = 10;
        ctx.strokeStyle = theme.stroke;
        ctx.strokeText(symbol, 0, 6);
        ctx.fillStyle = theme.fg;
        ctx.fillText(symbol, 0, 6);
      }
      ctx.restore();
    });

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    this.reelTextureCache = tex;
    return tex;
  }

  /**
   * 盤面上の特殊ボールを生成する（field_ball.glb 優先・赤/青/ボム色分け対応）
   */
  public createFieldBallMesh(ballType: FieldBallType = 'red'): THREE.Group {
    const theme =
      ballType === 'blue'
        ? { outer: 0x0284c7, outerEmissive: 0x0369a1, core: 0x38bdf8, coreEmissive: 0x0ea5e9, opacity: 0.62, coreInt: 0.55 }
        : ballType === 'bomb'
          ? { outer: 0x1e293b, outerEmissive: 0x9a3412, core: 0xff4500, coreEmissive: 0xff5500, opacity: 0.88, coreInt: 1.45 }
          : { outer: 0xdc2626, outerEmissive: 0x991b1b, core: 0xfbbf24, coreEmissive: 0xd97706, opacity: 0.62, coreInt: 0.55 };

    const loaded = this.cloneModelScene('field_ball');
    if (loaded) {
      loaded.name = `FieldBallGLB_${ballType}`;
      const outer = loaded.getObjectByName('Ball_Outer');
      if (outer instanceof THREE.Mesh && outer.material instanceof THREE.MeshStandardMaterial) {
        outer.material.color.setHex(theme.outer);
        outer.material.emissive.setHex(theme.outerEmissive);
        outer.material.emissiveIntensity = ballType === 'bomb' ? 0.25 : 0.08;
        outer.material.transparent = true;
        outer.material.opacity = theme.opacity;
        outer.material.roughness = ballType === 'bomb' ? 0.35 : 0.14;
        outer.material.metalness = ballType === 'bomb' ? 0.65 : 0.18;
      }
      const core = loaded.getObjectByName('Ball_Core');
      if (core instanceof THREE.Mesh && core.material instanceof THREE.MeshStandardMaterial) {
        core.material.color.setHex(theme.core);
        core.material.emissive.setHex(theme.coreEmissive);
        core.material.emissiveIntensity = theme.coreInt;
      }
      const band = loaded.getObjectByName('Ball_Band');
      if (band instanceof THREE.Mesh && band.material instanceof THREE.MeshStandardMaterial) {
        band.material.color.setHex(ballType === 'bomb' ? 0xf97316 : 0xdca226);
        band.material.emissive.setHex(ballType === 'bomb' ? 0xea580c : 0x000000);
        band.material.emissiveIntensity = ballType === 'bomb' ? 0.8 : 0;
        band.material.metalness = 0.88;
        band.material.roughness = 0.26;
      }
      return loaded;
    }

    const group = new THREE.Group();
    group.name = `FieldBallProvisional_${ballType}`;

    const outer = new THREE.Mesh(
      new THREE.SphereGeometry(CONFIG.BALL.RADIUS, 24, 18),
      new THREE.MeshStandardMaterial({
        color: theme.outer,
        emissive: new THREE.Color(theme.outerEmissive),
        emissiveIntensity: ballType === 'bomb' ? 0.25 : 0.08,
        roughness: ballType === 'bomb' ? 0.35 : 0.14,
        metalness: ballType === 'bomb' ? 0.65 : 0.18,
        transparent: true,
        opacity: theme.opacity,
      })
    );
    outer.castShadow = true;
    group.add(outer);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(CONFIG.BALL.RADIUS * 0.54, 16, 12),
      new THREE.MeshStandardMaterial({
        color: theme.core,
        emissive: new THREE.Color(theme.coreEmissive),
        emissiveIntensity: theme.coreInt,
        roughness: 0.25,
      })
    );
    group.add(core);

    return group;
  }

  /**
   * 大量払い出し用の左右上部ホッパーシュートを生成する（hopper_chute.glb 優先）
   */
  public createHopperChutesGroup(): THREE.Group {
    const group = new THREE.Group();
    const hasGlb = this.hasModel('hopper_chute');
    group.name = hasGlb ? 'HopperChutesGLB' : 'HopperChutesProvisional';

    const mat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.7,
      roughness: 0.32,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.8,
      roughness: 0.25,
    });

    for (const sign of [-1, 1] as const) {
      const loaded = this.cloneModelScene('hopper_chute');
      if (loaded) {
        loaded.position.set(
          sign * CONFIG.SLOT.HOPPER_X_OFFSET,
          CONFIG.SLOT.HOPPER_Y + 0.12,
          CONFIG.SLOT.HOPPER_Z
        );
        group.add(loaded);
        continue;
      }

      const chute = new THREE.Group();
      chute.position.set(
        sign * CONFIG.SLOT.HOPPER_X_OFFSET,
        CONFIG.SLOT.HOPPER_Y + 0.12,
        CONFIG.SLOT.HOPPER_Z
      );

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.34, 16), mat);
      body.rotation.x = 0.25;
      body.castShadow = true;
      chute.add(body);

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 10, 20), rimMat);
      rim.rotation.x = Math.PI / 2 + 0.25;
      rim.position.set(0, -0.16, 0.04);
      chute.add(rim);

      group.add(chute);
    }

    return group;
  }

  /**
   * 12ポケット JP ルーレットを生成する（roulette_wheel.glb 優先・制御ノード自動バインド）
   */
  public createRouletteWheelMesh(): RouletteRefs {
    const r = CONFIG.JP.ROULETTE_RADIUS;
    const faceTex = this.getRouletteTexture();

    const loaded = this.cloneModelScene('roulette_wheel');
    if (loaded) {
      loaded.name = 'RouletteWheelGLB';
      loaded.position.set(0, CONFIG.JP.ROULETTE_Y, CONFIG.JP.ROULETTE_Z);

      const rotor = loaded.getObjectByName('Roulette_Rotor');
      const pin = loaded.getObjectByName('Roulette_Pin');
      const ledRingObj = loaded.getObjectByName('LED_Roulette_Ring');
      if (ledRingObj) {
        ledRingObj.scale.set(0.985, 0.985, 0.68);
      }
      if (pin) {
        pin.traverse((obj) => {
          if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
            obj.material.emissiveIntensity = 0.75;
          }
        });
      }
      const ledRingMat =
        this.findFirstLedMaterial(loaded, 'LED_Roulette_Ring') ??
        new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          emissive: new THREE.Color(0xf59e0b),
          emissiveIntensity: 0.85,
        });

      if (rotor && pin) {
        // 12ポケットの絵柄円盤とプログラム角度を100%一致させるため盤面テクスチャを貼付（自発光抑えめ）
        const existingFace = rotor.getObjectByName('Roulette_Face');
        const faceMat = new THREE.MeshStandardMaterial({
          map: faceTex,
          emissiveMap: faceTex,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.16,
          roughness: 0.70,
          metalness: 0.0,
        });
        if (existingFace instanceof THREE.Mesh) {
          existingFace.geometry.dispose();
          existingFace.geometry = new THREE.CircleGeometry(r * 0.97, 48);
          existingFace.material = faceMat;
        } else {
          const face = new THREE.Mesh(new THREE.CircleGeometry(r * 0.97, 48), faceMat);
          face.position.z = 0.025;
          rotor.add(face);
        }
        return { group: loaded, rotor, pin, ledRingMaterial: ledRingMat, faceMaterial: faceMat };
      }
      console.warn(
        '[AssetRegistry] roulette_wheel.glb に Roulette_Rotor / Roulette_Pin が見つからないため仮形状へフォールバック'
      );
    }

    const group = new THREE.Group();
    group.name = 'RouletteWheelProvisional';
    group.position.set(0, CONFIG.JP.ROULETTE_Y, CONFIG.JP.ROULETTE_Z);

    const ledRingMaterial = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.036, 14, 48), ledRingMaterial);
    ring.name = 'LED_Roulette_Ring';
    group.add(ring);

    const back = new THREE.Mesh(
      new THREE.CylinderGeometry(r + 0.04, r + 0.04, 0.14, 36),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.35 })
    );
    back.rotation.x = Math.PI / 2;
    back.position.z = -0.09;
    group.add(back);

    const rotor = new THREE.Group();
    rotor.name = 'Roulette_Rotor';

    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      emissiveMap: faceTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.16,
      roughness: 0.70,
      metalness: 0.0,
    });
    const face = new THREE.Mesh(new THREE.CircleGeometry(r, 48), faceMat);
    face.position.z = 0.01;
    rotor.add(face);

    const pinGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.10, 10);
    const pinMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      metalness: 0.85,
      roughness: 0.2,
    });
    for (let i = 0; i < 12; i++) {
      const angle = (i + 0.5) * (Math.PI / 6);
      const peg = new THREE.Mesh(pinGeo, pinMat);
      peg.rotation.x = Math.PI / 2;
      peg.position.set(Math.cos(angle) * (r * 0.91), Math.sin(angle) * (r * 0.91), 0.05);
      rotor.add(peg);
    }

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.16, 0.10, 24),
      new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.22 })
    );
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.05;
    rotor.add(hub);

    group.add(rotor);

    const pin = new THREE.Group();
    pin.name = 'Roulette_Pin';
    pin.position.set(0, r + 0.03, 0.09);

    const needle = new THREE.Mesh(
      new THREE.ConeGeometry(0.075, 0.24, 12),
      new THREE.MeshStandardMaterial({
        color: 0xff2a85,
        emissive: new THREE.Color(0xff2a85),
        emissiveIntensity: 1.35,
        roughness: 0.25,
      })
    );
    needle.rotation.z = Math.PI;
    needle.position.set(0, -0.10, 0);
    pin.add(needle);

    group.add(pin);

    return { group, rotor, pin, ledRingMaterial, faceMaterial: faceMat };
  }

  /**
   * 12ポケット ルーレット盤面用テクスチャを取得・生成する（コース別にキャッシュ）
   */
  public getRouletteTexture(course: JpCourseId = 'STABLE'): THREE.CanvasTexture {
    const cached = this.rouletteTextures[course];
    if (cached) return cached;

    const pockets = course === 'HIGH_RISK' ? JP_POCKETS_HIGH_RISK : JP_POCKETS;
    const size = 1024;
    const cx = size / 2;
    const cy = size / 2;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('ルーレット盤面用 2D コンテキストを取得できませんでした。');
    }

    const slice = (Math.PI * 2) / pockets.length;
    pockets.forEach((pocket, idx) => {
      const centerAngle = -Math.PI / 2 + idx * slice;
      const start = centerAngle - slice / 2;
      const end = centerAngle + slice / 2;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, cx - 8, start, end);
      ctx.closePath();
      ctx.fillStyle = pocket.color;
      ctx.fill();
      ctx.lineWidth = course === 'HIGH_RISK' ? 6 : 5;
      ctx.strokeStyle = course === 'HIGH_RISK' ? '#f0abfc' : '#0f172a';
      ctx.stroke();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(centerAngle + Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font =
        pocket.kind === 'GRAND_JP'
          ? '900 36px "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", sans-serif'
          : '800 40px "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", sans-serif';
      ctx.fillStyle = pocket.kind === 'OUT_10' ? '#cbd5e1' : '#ffffff';
      ctx.strokeStyle = 'rgba(0,0,0,0.72)';
      ctx.lineWidth = 6;
      ctx.strokeText(pocket.shortLabel, 0, -cx * 0.64);
      ctx.fillText(pocket.shortLabel, 0, -cx * 0.64);
      ctx.restore();
    });

    if (course === 'HIGH_RISK') {
      ctx.beginPath();
      ctx.arc(cx, cy, cx - 12, 0, Math.PI * 2);
      ctx.lineWidth = 14;
      ctx.strokeStyle = '#e879f9';
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.rouletteTextures[course] = tex;
    return tex;
  }

  /**
   * 上部シューター（発射ノズル）を生成する（shooter.glb 優先）
   */
  public createShooterMesh(): THREE.Group {
    const group = new THREE.Group();
    const loaded = this.cloneModelScene('shooter');
    if (loaded) {
      loaded.name = 'ShooterGLB';
      group.add(loaded);
    } else {
      const nozzle = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.24, 0.24),
        new THREE.MeshStandardMaterial({
          color: 0xff9f1c,
          metalness: 0.75,
          roughness: 0.28,
        })
      );
      nozzle.name = 'Shooter_Nozzle';
      nozzle.castShadow = true;
      group.add(nozzle);
    }

    const aimGuide = new THREE.Mesh(
      new THREE.BoxGeometry(0.015, 0.65, 0.015),
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.45,
      })
    );
    aimGuide.position.set(0, -0.45, 0);
    group.add(aimGuide);

    return group;
  }

  /**
   * ゲームセンター 3D 背景環境を生成する（arcade_env.glb 優先・ブラックアウト＆軽量モード対応）
   */
  public createArcadeEnvGroup(): ArcadeEnvRefs {
    const emissiveMap = new Map<THREE.MeshStandardMaterial, number>();
    const detailObjects: THREE.Object3D[] = [];
    const envMeshes: THREE.Mesh[] = [];

    const loaded = this.cloneModelScene('arcade_env');
    const group = loaded ?? new THREE.Group();
    group.name = loaded ? 'ArcadeEnvGLB' : 'ArcadeEnvProvisional';

    if (!loaded) {
      // 未配置時の簡易ダークフロアフォールバック
      const floor = new THREE.Mesh(
        new THREE.BoxGeometry(28, 0.2, 26),
        new THREE.MeshStandardMaterial({ color: 0x090e1c, roughness: 0.55, metalness: 0.1 })
      );
      floor.position.set(0, -1.25, -3.5);
      group.add(floor);
    }

    // 吊り下げネオン看板プレート用の文字テクスチャを追加（白飛びしない emissive 0.65）
    const signSpecs = [
      {
        faceName: 'EnvSign_Center_Face',
        w: 3.62,
        h: 0.90,
        x: 0.0,
        y: 4.65,
        z: -9.67,
        rotYDeg: 0,
        title: 'MEDAL JACKPOT',
        accent: '#fbbf24',
        bg: '#1c1204',
      },
      {
        faceName: 'EnvSign_Left_Face',
        w: 2.52,
        h: 0.64,
        x: -5.2 + 0.125 * Math.sin(THREE.MathUtils.degToRad(20)),
        y: 3.65,
        z: -5.6 + 0.125 * Math.cos(THREE.MathUtils.degToRad(20)),
        rotYDeg: 20,
        title: 'GAME ZONE',
        accent: '#38bdf8',
        bg: '#041624',
      },
      {
        faceName: 'EnvSign_Right_Face',
        w: 2.52,
        h: 0.64,
        x: 5.2 + 0.125 * Math.sin(THREE.MathUtils.degToRad(-20)),
        y: 3.65,
        z: -5.6 + 0.125 * Math.cos(THREE.MathUtils.degToRad(-20)),
        rotYDeg: -20,
        title: 'ARCADE',
        accent: '#f472b6',
        bg: '#240519',
      },
    ] as const;

    for (const s of signSpecs) {
      const oldFace = group.getObjectByName(s.faceName);
      if (oldFace) oldFace.visible = false;

      const tex = this.createNeonSignTexture(s.title, s.accent, s.bg);
      const signMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color(0xffffff),
        emissiveIntensity: 0.65,
        roughness: 0.45,
        metalness: 0.1,
      });
      const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), signMat);
      signMesh.name = `${s.faceName}_Text`;
      signMesh.position.set(s.x, s.y, s.z);
      signMesh.rotation.y = THREE.MathUtils.degToRad(s.rotYDeg);
      group.add(signMesh);
    }

    group.traverse((obj) => {
      if (obj.name.startsWith('Env_Detail_')) {
        detailObjects.push(obj);
      }
      if (!(obj instanceof THREE.Mesh)) return;
      obj.castShadow = false;
      envMeshes.push(obj);

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        const emissiveSum = mat.emissive.r + mat.emissive.g + mat.emissive.b;
        if (mat.emissiveIntensity > 0.01 && emissiveSum > 0.01) {
          const clampedBase = Math.min(0.85, mat.emissiveIntensity);
          mat.emissiveIntensity = clampedBase;
          emissiveMap.set(mat, clampedBase);
        }
      }
    });

    const emissiveEntries: EnvEmissiveEntry[] = Array.from(emissiveMap.entries()).map(
      ([material, baseIntensity]) => ({ material, baseIntensity })
    );

    return { group, emissiveEntries, detailObjects, envMeshes };
  }

  /**
   * ゲーセン吊り下げ看板用の発光文字 CanvasTexture を生成する
   */
  private createNeonSignTexture(label: string, accent: string, bg: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = accent;
      ctx.lineWidth = 6;
      ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

      ctx.font = '900 50px "Segoe UI", "Hiragino Kaku Gothic ProN", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = accent;
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(label, canvas.width / 2, canvas.height / 2 + 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  /**
   * 一人称アームモデルを生成する（fp_arms.glb 優先、全メッシュ影無効化＋保持コイン装着）
   */
  public createFpArmsMesh(): FpArmsRefs {
    const heldCoinMat = new THREE.MeshStandardMaterial({
      color: CONFIG.MEDAL.COLOR_X1,
      metalness: 0.85,
      roughness: 0.30,
      emissive: new THREE.Color(0xff9f1c),
      emissiveIntensity: 0,
    });
    const heldCoinMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 0.006, 20),
      heldCoinMat
    );
    heldCoinMesh.name = 'FP_HeldCoin';
    heldCoinMesh.rotation.z = Math.PI / 2;
    heldCoinMesh.castShadow = false;
    heldCoinMesh.receiveShadow = false;

    const loaded = this.cloneModelScene('fp_arms');
    if (loaded) {
      loaded.name = 'FpArmsGLB';
      loaded.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.castShadow = false;
          obj.receiveShadow = false;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshStandardMaterial) {
              m.emissiveIntensity = 0;
            }
          }
        }
      });

      const rightArmPivot = loaded.getObjectByName('FP_RightArmPivot');
      const rightWristPivot = loaded.getObjectByName('FP_RightWristPivot');
      const rightThumbPivot = loaded.getObjectByName('FP_RightThumbPivot');
      const rightIndexPivot = loaded.getObjectByName('FP_RightIndexPivot');
      const rightOtherFingersPivot = loaded.getObjectByName('FP_RightOtherFingersPivot');
      const heldCoinSocket = loaded.getObjectByName('FP_HeldCoinSocket');
      const leftArmPivot = loaded.getObjectByName('FP_LeftArmPivot');
      const leftWristPivot = loaded.getObjectByName('FP_LeftWristPivot');
      const leftFingersPivot = loaded.getObjectByName('FP_LeftFingersPivot');
      const medalCup = loaded.getObjectByName('FP_MedalCup');

      if (
        rightArmPivot &&
        rightWristPivot &&
        rightThumbPivot &&
        rightIndexPivot &&
        rightOtherFingersPivot &&
        heldCoinSocket &&
        leftArmPivot &&
        leftWristPivot &&
        leftFingersPivot &&
        medalCup
      ) {
        heldCoinSocket.add(heldCoinMesh);
        return {
          root: loaded,
          rightArmPivot,
          rightWristPivot,
          rightThumbPivot,
          rightIndexPivot,
          rightOtherFingersPivot,
          heldCoinSocket,
          heldCoinMesh,
          heldCoinMaterial: heldCoinMat,
          leftArmPivot,
          leftWristPivot,
          leftFingersPivot,
          medalCup,
        };
      }
      console.warn('[AssetRegistry] fp_arms.glb の必要ピボットが不足しているため仮形状へフォールバック');
    }

    // 仮形状フォールバック（同一ピボット構造・高 roughness PBR）
    const root = new THREE.Group();
    root.name = 'FpArmsProvisional';
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85, metalness: 0.05 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.62, metalness: 0.12 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xf0c2a2, roughness: 0.78, metalness: 0.0 });
    const gloveMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72, metalness: 0.08 });

    const rightArmPivot = new THREE.Group();
    rightArmPivot.name = 'FP_RightArmPivot';
    rightArmPivot.position.set(0.34, 0, 0);
    root.add(rightArmPivot);

    const rForearm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.28), sleeveMat);
    rForearm.position.set(0, 0, 0.04);
    rightArmPivot.add(rForearm);
    const rBand = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.075, 0.035), bandMat);
    rBand.position.set(0, 0, -0.16);
    rightArmPivot.add(rBand);

    const rightWristPivot = new THREE.Group();
    rightWristPivot.name = 'FP_RightWristPivot';
    rightWristPivot.position.set(0, 0, -0.215);
    rightArmPivot.add(rightWristPivot);

    const rHand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.09), gloveMat);
    rHand.position.set(0, 0, -0.045);
    rightWristPivot.add(rHand);

    const rightThumbPivot = new THREE.Group();
    rightThumbPivot.name = 'FP_RightThumbPivot';
    rightThumbPivot.position.set(-0.042, 0.002, -0.036);
    rightWristPivot.add(rightThumbPivot);
    const rThumb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.095), skinMat);
    rThumb.position.set(0, 0, -0.048);
    rightThumbPivot.add(rThumb);

    const rightIndexPivot = new THREE.Group();
    rightIndexPivot.name = 'FP_RightIndexPivot';
    rightIndexPivot.position.set(-0.02, 0.006, -0.088);
    rightWristPivot.add(rightIndexPivot);
    const rIndex = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.055), skinMat);
    rIndex.position.set(0, 0, -0.028);
    rightIndexPivot.add(rIndex);

    const rightOtherFingersPivot = new THREE.Group();
    rightOtherFingersPivot.name = 'FP_RightOtherFingersPivot';
    rightOtherFingersPivot.position.set(0.014, -0.002, -0.088);
    rightWristPivot.add(rightOtherFingersPivot);
    const rOther = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.024, 0.048), skinMat);
    rOther.position.set(0, -0.01, -0.024);
    rightOtherFingersPivot.add(rOther);

    const heldCoinSocket = new THREE.Group();
    heldCoinSocket.name = 'FP_HeldCoinSocket';
    heldCoinSocket.position.set(-0.029, 0.008, -0.14);
    rightWristPivot.add(heldCoinSocket);
    heldCoinSocket.add(heldCoinMesh);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.name = 'FP_LeftArmPivot';
    leftArmPivot.position.set(-0.44, 0, 0);
    root.add(leftArmPivot);
    const lForearm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.28), sleeveMat);
    lForearm.position.set(0, 0, 0.04);
    leftArmPivot.add(lForearm);

    const leftWristPivot = new THREE.Group();
    leftWristPivot.name = 'FP_LeftWristPivot';
    leftWristPivot.position.set(0, 0, -0.215);
    leftArmPivot.add(leftWristPivot);
    const lHand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.09), gloveMat);
    lHand.position.set(0, 0, -0.045);
    leftWristPivot.add(lHand);

    const leftFingersPivot = new THREE.Group();
    leftFingersPivot.name = 'FP_LeftFingersPivot';
    leftFingersPivot.position.set(0.002, 0.004, -0.088);
    leftWristPivot.add(leftFingersPivot);
    const lFingers = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.024, 0.045), skinMat);
    lFingers.position.set(0, 0.01, -0.02);
    leftFingersPivot.add(lFingers);

    const medalCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.058, 0.042, 0.085, 14),
      new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.48, metalness: 0.4 })
    );
    medalCup.name = 'FP_MedalCup';
    medalCup.position.set(0.012, 0.004, -0.118);
    leftWristPivot.add(medalCup);

    return {
      root,
      rightArmPivot,
      rightWristPivot,
      rightThumbPivot,
      rightIndexPivot,
      rightOtherFingersPivot,
      heldCoinSocket,
      heldCoinMesh,
      heldCoinMaterial: heldCoinMat,
      leftArmPivot,
      leftWristPivot,
      leftFingersPivot,
      medalCup,
    };
  }

  /**
   * 指定プレフィックス名のノード配下から最初の MeshStandardMaterial を探す
   */
  private findFirstLedMaterial(
    root: THREE.Object3D,
    targetPrefix: string
  ): THREE.MeshStandardMaterial | null {
    const target = root.getObjectByName(targetPrefix);
    if (target) {
      let found: THREE.MeshStandardMaterial | null = null;
      target.traverse((obj) => {
        if (
          !found &&
          obj instanceof THREE.Mesh &&
          obj.material instanceof THREE.MeshStandardMaterial
        ) {
          found = obj.material;
        }
      });
      if (found) return found;
    }

    let fallback: THREE.MeshStandardMaterial | null = null;
    root.traverse((obj) => {
      if (
        !fallback &&
        obj instanceof THREE.Mesh &&
        obj.name.startsWith(targetPrefix) &&
        obj.material instanceof THREE.MeshStandardMaterial
      ) {
        fallback = obj.material;
      }
    });
    return fallback;
  }
}
