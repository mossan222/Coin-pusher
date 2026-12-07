import * as THREE from 'three';

/**
 * 3Dカメラの作成とアスペクト比に応じたビューポート管理を行うクラス
 */
export class CameraDirector {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly baseTarget = new THREE.Vector3(0, 0.85, -0.35);

  constructor(width: number, height: number) {
    const aspect = width / Math.max(1, height);
    this.camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 60);
    this.updateViewport(width, height);
  }

  /**
   * 画面リサイズ時にアスペクト比と画角を同期する
   */
  public updateViewport(width: number, height: number): void {
    const aspect = width / Math.max(1, height);
    this.camera.aspect = aspect;

    // 縦長画面でも盤面の横幅が見切れにくいように距離とFOVを簡易補正
    if (aspect < 0.9) {
      this.camera.fov = 56;
      this.camera.position.set(0, 4.35, 5.75);
    } else {
      this.camera.fov = 45;
      this.camera.position.set(0, 3.75, 4.70);
    }

    this.camera.lookAt(this.baseTarget);
    this.camera.updateProjectionMatrix();
  }
}
