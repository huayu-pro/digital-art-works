import * as THREE from 'three';
import fullscreenVert from '../shaders/common/fullscreen.vert.glsl';

export interface FBOHandle {
  readonly name: string;
  target: THREE.WebGLRenderTarget;
  scale: number;
  fixedSize?: [number, number];
}

export interface RenderPassSpec {
  readonly name: string;
  readonly material: THREE.RawShaderMaterial | THREE.ShaderMaterial;
  readonly outputTarget: THREE.WebGLRenderTarget | null;
  readonly clear?: boolean;
  readonly order: number;
}

export class RenderGraph {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly isWebGL2: boolean;
  public readonly supportsHalfFloat: boolean;
  public readonly supportsFloatLinear: boolean;
  public readonly fullscreenGeo: THREE.BufferGeometry;
  public readonly fullscreenCamera: THREE.OrthographicCamera;
  private readonly fullscreenMesh: THREE.Mesh;
  private readonly fullscreenScene: THREE.Scene;

  private readonly fbos: Map<string, FBOHandle> = new Map();
  private readonly passes: RenderPassSpec[] = [];
  private viewportWidth = 1;
  private viewportHeight = 1;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const gl = renderer.getContext();
    this.isWebGL2 = renderer.capabilities.isWebGL2;
    this.supportsHalfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    );
    this.supportsFloatLinear = Boolean(
      gl.getExtension('OES_texture_float_linear') || gl.getExtension('OES_texture_half_float_linear')
    );

    // Single oversized fullscreen triangle covering NDC [-1, 3] (eliminates diagonal quad overdraw)
    this.fullscreenGeo = new THREE.BufferGeometry();
    const triVerts = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    this.fullscreenGeo.setAttribute('position', new THREE.BufferAttribute(triVerts, 3));

    this.fullscreenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.fullscreenMesh = new THREE.Mesh(this.fullscreenGeo);
    this.fullscreenMesh.frustumCulled = false;
    this.fullscreenScene = new THREE.Scene();
    this.fullscreenScene.add(this.fullscreenMesh);
  }

  public getPreferredFloatType(): THREE.TextureDataType {
    return this.supportsHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType;
  }

  public createFullscreenMaterial(
    fragmentShader: string,
    uniforms: Record<string, THREE.IUniform>,
    extra?: Partial<THREE.ShaderMaterialParameters>
  ): THREE.RawShaderMaterial {
    return new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: fullscreenVert,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      ...extra,
    });
  }

  public createFBO(
    name: string,
    options: {
      scale?: number;
      fixedSize?: [number, number];
      type?: THREE.TextureDataType;
      format?: THREE.PixelFormat;
      count?: number;
      depthBuffer?: boolean;
      filter?: THREE.MagnificationTextureFilter;
    } = {}
  ): FBOHandle {
    const existing = this.fbos.get(name);
    if (existing) {
      existing.target.dispose();
      this.fbos.delete(name);
    }

    const scale = options.scale ?? 1.0;
    const width = options.fixedSize ? options.fixedSize[0] : Math.max(2, Math.floor(this.viewportWidth * scale));
    const height = options.fixedSize ? options.fixedSize[1] : Math.max(2, Math.floor(this.viewportHeight * scale));
    const filter = options.filter ?? THREE.LinearFilter;
    const type = options.type ?? this.getPreferredFloatType();

    const target = new THREE.WebGLRenderTarget(width, height, {
      type,
      format: options.format ?? THREE.RGBAFormat,
      minFilter: filter,
      magFilter: filter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: options.depthBuffer ?? false,
      stencilBuffer: false,
      count: options.count ?? 1,
    });

    const handle: FBOHandle = {
      name,
      target,
      scale,
      fixedSize: options.fixedSize,
    };
    this.fbos.set(name, handle);
    return handle;
  }

  public getFBO(name: string): FBOHandle | undefined {
    return this.fbos.get(name);
  }

  public registerPass(spec: RenderPassSpec): void {
    const idx = this.passes.findIndex((p) => p.name === spec.name);
    if (idx >= 0) {
      this.passes[idx] = spec;
    } else {
      this.passes.push(spec);
    }
    this.passes.sort((a, b) => a.order - b.order);
  }

  public runFullscreenPass(
    material: THREE.Material,
    target: THREE.WebGLRenderTarget | null,
    clear = false
  ): void {
    this.fullscreenMesh.material = material;
    this.renderer.setRenderTarget(target);
    if (clear) {
      this.renderer.clear();
    }
    this.renderer.render(this.fullscreenScene, this.fullscreenCamera);
  }

  public executeRegisteredPasses(): void {
    for (let i = 0; i < this.passes.length; i++) {
      const pass = this.passes[i];
      this.runFullscreenPass(pass.material, pass.outputTarget, Boolean(pass.clear));
    }
  }

  public resize(physicalWidth: number, physicalHeight: number): void {
    this.viewportWidth = Math.max(2, Math.floor(physicalWidth));
    this.viewportHeight = Math.max(2, Math.floor(physicalHeight));

    this.fbos.forEach((handle) => {
      if (handle.fixedSize) return;
      const w = Math.max(2, Math.floor(this.viewportWidth * handle.scale));
      const h = Math.max(2, Math.floor(this.viewportHeight * handle.scale));
      if (handle.target.width !== w || handle.target.height !== h) {
        handle.target.setSize(w, h);
      }
    });
  }

  public dispose(): void {
    this.fbos.forEach((h) => h.target.dispose());
    this.fbos.clear();
    this.passes.length = 0;
    this.fullscreenGeo.dispose();
  }
}
