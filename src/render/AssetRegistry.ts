import * as THREE from 'three';
import { CONFIG } from '../core/Config.ts';

/**
 * 仮形状およびアセット生成ファクトリ
 * 後のフェーズ（v0.4.0）で Blender 製 .glb 差し替えへ対応できる構成
 */
export class AssetRegistry {
  /**
   * メダル描画用の単一ジオメトリとマテリアルを生成する
   */
  public createMedalAssets(): {
    geometry: THREE.CylinderGeometry;
    material: THREE.MeshStandardMaterial;
  } {
    const geometry = new THREE.CylinderGeometry(
      CONFIG.MEDAL.RADIUS,
      CONFIG.MEDAL.RADIUS,
      CONFIG.MEDAL.THICKNESS,
      24
    );
    const material = new THREE.MeshStandardMaterial({
      color: 0xffcf48,
      metalness: 0.50,
      roughness: 0.30,
      emissive: 0x2b1d00,
      emissiveIntensity: 0.25,
    });
    return { geometry, material };
  }

  /**
   * 筐体・下段フィールド・ガター・バックボード・ピン・前面ガイドの仮メッシュ群を生成する
   */
  public createCabinetGroup(): THREE.Group {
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
    const neonCyanMat = new THREE.MeshStandardMaterial({
      color: 0x00d9ff,
      emissive: 0x00b4d8,
      emissiveIntensity: 0.85,
      roughness: 0.2,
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

    // 1. 下段プレイフィールド（上面が Y = 0）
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

    // 下段手前エッジのゴールド装飾ライン
    const frontTrim = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.LOWER_TABLE.WIDTH + 0.02, 0.04, 0.05),
      trimGoldMat
    );
    frontTrim.position.set(0, -0.02, CONFIG.LOWER_TABLE.DEPTH / 2 - 0.01);
    group.add(frontTrim);

    // 2. 左右ガター外壁（ロスト溝の外側フレーム）
    const outerWallGeo = new THREE.BoxGeometry(0.14, 1.45, 3.00);
    for (const sign of [-1, 1] as const) {
      const wall = new THREE.Mesh(outerWallGeo, bodyMat);
      wall.position.set(sign * (CONFIG.CABINET.GUTTER_OUTER_X + 0.07), 0.35, -0.15);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);

      // 外壁トップのネオンアクセント
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 2.96), neonCyanMat);
      strip.position.set(sign * (CONFIG.CABINET.GUTTER_OUTER_X + 0.07), 1.09, -0.15);
      group.add(strip);
    }

    // 3. 上段サイドガイド（上段のメダルが直接横へ逸れるのを防ぐ内壁）
    const upperSideGeo = new THREE.BoxGeometry(0.05, 1.05, 1.95);
    for (const sign of [-1, 1] as const) {
      const upperSide = new THREE.Mesh(upperSideGeo, bodyMat);
      upperSide.position.set(sign * (CONFIG.CABINET.SIDE_WALL_X + 0.025), 0.72, -0.68);
      upperSide.castShadow = true;
      upperSide.receiveShadow = true;
      group.add(upperSide);
    }

    // 4. バックボード（奥壁：底面 Y = 0.23 〜 上端 Y = 3.23）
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

    // 上部アーチのネオンバー
    const archBar = new THREE.Mesh(new THREE.BoxGeometry(4.40, 0.14, 0.24), neonCyanMat);
    archBar.position.set(0, 3.15, CONFIG.CABINET.BACK_WALL_Z + 0.04);
    group.add(archBar);

    // 5. バックボード上の金属ピン（物理コライダーと同一座標）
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

    // 6. 投入シュート前面の透明アクリルガイド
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

    return group;
  }

  /**
   * 往復する上段プッシャー台の仮メッシュを生成する
   */
  public createPusherMesh(): THREE.Group {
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

    // プッシャー前面の発光ライン
    const frontEdge = new THREE.Mesh(
      new THREE.BoxGeometry(CONFIG.PUSHER.WIDTH, 0.04, 0.04),
      new THREE.MeshStandardMaterial({
        color: 0x00e5ff,
        emissive: 0x00b8d4,
        emissiveIntensity: 0.9,
        roughness: 0.2,
      })
    );
    frontEdge.position.set(0, CONFIG.PUSHER.TOP_Y - 0.02, CONFIG.PUSHER.DEPTH / 2);
    group.add(frontEdge);

    return group;
  }

  /**
   * 上部シューター（発射ノズル）の仮メッシュを生成する
   */
  public createShooterMesh(): THREE.Group {
    const group = new THREE.Group();

    const nozzle = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.24, 0.24),
      new THREE.MeshStandardMaterial({
        color: 0xff9f1c,
        metalness: 0.75,
        roughness: 0.28,
      })
    );
    nozzle.castShadow = true;
    group.add(nozzle);

    // 照準が直感的に分かる薄い垂直ガイド線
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
}
