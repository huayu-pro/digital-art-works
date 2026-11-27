import * as THREE from 'three';
import {
  CAMERA_PRESETS,
  type CameraId,
  getPondSignedDistance,
  getWalkableHeight,
  isPointInsideHouse,
  isPointOnBridge,
} from '../config/worldLayout';

export type NavigationMode = 'tour' | 'walk';

export class CameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private mode: NavigationMode = 'tour';
  private activeCam: CameraId = 'cam1';

  // Tour smooth glide state (2.2s ease)
  private readonly glideDuration = 2.2;
  private glideElapsed = 2.2;
  private readonly startPos = new THREE.Vector3();
  private readonly startTarget = new THREE.Vector3();
  private readonly endPos = new THREE.Vector3();
  private readonly endTarget = new THREE.Vector3();
  private readonly currentTarget = new THREE.Vector3();

  // Mouse drag look offsets
  private isDragging = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private tourYawOffset = 0;
  private tourPitchOffset = 0;

  // Walk mode yaw/pitch & eye height
  private walkYaw = 0;
  private walkPitch = 0;
  private readonly eyeHeight = 1.65;
  private readonly keysDown = new Set<string>();

  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();

  constructor(aspect: number, domElement: HTMLElement) {
    const p = CAMERA_PRESETS.cam1;
    this.camera = new THREE.PerspectiveCamera(p.fov, aspect, 0.25, 280);
    this.camera.position.set(...p.position);
    this.currentTarget.set(...p.target);
    this.camera.lookAt(this.currentTarget);
    this.endPos.copy(this.camera.position);
    this.endTarget.copy(this.currentTarget);
    this.startPos.copy(this.camera.position);
    this.startTarget.copy(this.currentTarget);

    this.attachEvents(domElement);
  }

  public getMode(): NavigationMode {
    return this.mode;
  }

  public getActiveCameraId(): CameraId {
    return this.activeCam;
  }

  public setMode(mode: NavigationMode): void {
    if (this.mode === mode) return;
    this.mode = mode;

    if (mode === 'walk') {
      // Derive walk yaw/pitch cleanly from current camera orientation
      this.camera.getWorldDirection(this.tmpDir);
      this.walkYaw = Math.atan2(this.tmpDir.x, this.tmpDir.z);
      this.walkPitch = Math.asin(THREE.MathUtils.clamp(this.tmpDir.y, -0.9, 0.9));

      // Ground walk position safely if arriving from aerial cam5
      if (this.camera.position.y > 4.5) {
        const p = CAMERA_PRESETS.cam1;
        this.camera.position.set(p.position[0], getWalkableHeight(p.position[0], p.position[2]) + this.eyeHeight, p.position[2]);
        this.walkYaw = Math.PI;
        this.walkPitch = -0.02;
      } else {
        const ground = getWalkableHeight(this.camera.position.x, this.camera.position.z);
        this.camera.position.y = ground + this.eyeHeight;
      }
    } else {
      // Returning to tour snaps smoothly to active preset
      this.goToPreset(this.activeCam, false);
    }
  }

  public goToPreset(id: CameraId, instant = false): void {
    const p = CAMERA_PRESETS[id];
    this.activeCam = id;
    this.tourYawOffset = 0;
    this.tourPitchOffset = 0;

    if (instant) {
      this.mode = 'tour';
      this.camera.fov = p.fov;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(...p.position);
      this.currentTarget.set(...p.target);
      this.startPos.copy(this.camera.position);
      this.endPos.copy(this.camera.position);
      this.startTarget.copy(this.currentTarget);
      this.endTarget.copy(this.currentTarget);
      this.glideElapsed = this.glideDuration;
      this.camera.lookAt(this.currentTarget);
      return;
    }

    this.mode = 'tour';
    this.startPos.copy(this.camera.position);
    this.startTarget.copy(this.currentTarget);
    this.endPos.set(...p.position);
    this.endTarget.set(...p.target);
    this.glideElapsed = 0;
  }

  public update(dt: number): void {
    if (this.mode === 'tour') {
      if (this.glideElapsed < this.glideDuration) {
        this.glideElapsed = Math.min(this.glideDuration, this.glideElapsed + dt);
        const u = this.glideElapsed / this.glideDuration;
        // Smooth cubic ease-in-out
        const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        this.camera.position.lerpVectors(this.startPos, this.endPos, ease);
        this.currentTarget.lerpVectors(this.startTarget, this.endTarget, ease);
      }

      // Apply subtle look offset around current target
      const baseDir = this.tmpDir.subVectors(this.currentTarget, this.camera.position);
      const dist = baseDir.length();
      if (dist > 0.01) {
        baseDir.normalize();
        const baseYaw = Math.atan2(baseDir.x, baseDir.z);
        const basePitch = Math.asin(THREE.MathUtils.clamp(baseDir.y, -0.95, 0.95));
        const yaw = baseYaw + this.tourYawOffset;
        const pitch = THREE.MathUtils.clamp(basePitch + this.tourPitchOffset, -1.2, 1.2);
        const lookPt = new THREE.Vector3(
          this.camera.position.x + Math.sin(yaw) * Math.cos(pitch) * dist,
          this.camera.position.y + Math.sin(pitch) * dist,
          this.camera.position.z + Math.cos(yaw) * Math.cos(pitch) * dist
        );
        this.camera.lookAt(lookPt);
      }
      return;
    }

    // Walk mode: WASD / Arrow movement + bridge traversal + pond/house collision
    const moveSpeed = 4.6 * dt;
    let forward = 0;
    let strafe = 0;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) forward += 1;
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) forward -= 1;
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) strafe += 1;
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) strafe -= 1;

    if (forward !== 0 || strafe !== 0) {
      const fwdX = Math.sin(this.walkYaw);
      const fwdZ = Math.cos(this.walkYaw);
      this.tmpRight.set(-fwdZ, 0, fwdX); // right-hand strafe vector

      const stepX = (fwdX * forward + this.tmpRight.x * strafe);
      const stepZ = (fwdZ * forward + this.tmpRight.z * strafe);
      const stepLen = Math.hypot(stepX, stepZ);
      const nx = this.camera.position.x + (stepX / stepLen) * moveSpeed;
      const nz = this.camera.position.z + (stepZ / stepLen) * moveSpeed;

      const canStand = (x: number, z: number) => {
        if (Math.abs(x) > 46 || z < -42 || z > 58) return false;
        if (isPointInsideHouse(x, z, 0.7)) return false;
        if (isPointOnBridge(x, z, 0.25)) return true;
        return getPondSignedDistance(x, z) > -0.12;
      };

      if (canStand(nx, nz)) {
        this.camera.position.x = nx;
        this.camera.position.z = nz;
      } else if (canStand(nx, this.camera.position.z)) {
        this.camera.position.x = nx;
      } else if (canStand(this.camera.position.x, nz)) {
        this.camera.position.z = nz;
      }
    }

    const groundH = getWalkableHeight(this.camera.position.x, this.camera.position.z);
    const targetEyeY = groundH + this.eyeHeight;
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, targetEyeY, Math.min(1, dt * 10));

    const lookAt = new THREE.Vector3(
      this.camera.position.x + Math.sin(this.walkYaw) * Math.cos(this.walkPitch),
      this.camera.position.y + Math.sin(this.walkPitch),
      this.camera.position.z + Math.cos(this.walkYaw) * Math.cos(this.walkPitch)
    );
    this.camera.lookAt(lookAt);
  }

  private attachEvents(dom: HTMLElement): void {
    dom.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.isDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });

    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;

      if (this.mode === 'tour') {
        this.tourYawOffset = THREE.MathUtils.clamp(this.tourYawOffset - dx * 0.0032, -0.55, 0.55);
        this.tourPitchOffset = THREE.MathUtils.clamp(this.tourPitchOffset - dy * 0.0025, -0.35, 0.35);
      } else {
        this.walkYaw -= dx * 0.0035;
        this.walkPitch = THREE.MathUtils.clamp(this.walkPitch - dy * 0.003, -1.1, 1.1);
      }
    });

    window.addEventListener('keydown', (e) => {
      this.keysDown.add(e.code);
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.code);
    });
  }
}
