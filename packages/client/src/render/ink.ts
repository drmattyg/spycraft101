import * as THREE from 'three';

/**
 * Comic-book ink lines on everything, drawn as one screen pass: the frame is rendered into a
 * target with a depth texture, then a full-screen quad finds silhouettes and creases from depth
 * and draws them black. Works on rooms, furniture, props and guns without touching their meshes.
 */
export const INK = {
  /** How sharp a bend in a surface must be to get a line. Lower draws more lines. */
  crease: 0.006,
  /** Lines fade out with distance between these, in metres (like fog). */
  fadeNear: 9,
  fadeFar: 22,
  color: 0x14101a,
};

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tOver;
uniform sampler2D tOverDepth;
uniform vec2 texel;
uniform float near;
uniform float far;
uniform vec2 overRange;
uniform float crease;
uniform vec2 fade;
uniform vec3 inkColor;
varying vec2 vUv;

// 1/z of the view-space distance: it changes linearly across any flat surface on screen,
// so its second difference is zero on planes and spikes at edges and creases.
float invZFrom(float raw, float n, float f) {
  float d = raw * 2.0 - 1.0;
  return (f + n - d * (f - n)) / (2.0 * n * f);
}
// The held gun is drawn by its own camera on top: where it has depth, use it.
float invZ(vec2 uv) {
  float o = texture2D(tOverDepth, uv).x;
  if (o < 1.0 && texture2D(tOver, uv).a > 0.5) return invZFrom(o, overRange.x, overRange.y);
  return invZFrom(texture2D(tDepth, uv).x, near, far);
}

void main() {
  vec4 over = texture2D(tOver, vUv);
  vec4 col = vec4(mix(texture2D(tColor, vUv).rgb, over.rgb, over.a), 1.0);
  float c = invZ(vUv);
  float l = invZ(vUv - vec2(texel.x, 0.0));
  float r = invZ(vUv + vec2(texel.x, 0.0));
  float d = invZ(vUv - vec2(0.0, texel.y));
  float u = invZ(vUv + vec2(0.0, texel.y));
  float lap = max(abs(l + r - 2.0 * c), abs(u + d - 2.0 * c));
  // Measure at the nearer side, so the line sits on the object, not on the wall behind.
  float nearest = max(max(max(l, r), max(u, d)), c);
  float edge = step(crease, lap / nearest);
  float z = 1.0 / c;
  edge *= 1.0 - smoothstep(fade.x, fade.y, z);
  gl_FragColor = vec4(mix(col.rgb, inkColor, edge), 1.0);
  #include <colorspace_fragment>
}`;

export class InkPass {
  private target: THREE.WebGLRenderTarget;
  private over: THREE.WebGLRenderTarget;
  private overRange = new THREE.Vector2(0.01, 5);
  private quad: THREE.Mesh;
  private quadScene = new THREE.Scene();
  private quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mat: THREE.ShaderMaterial;
  private texel = new THREE.Vector2(1, 1);
  private near = { value: 0.05 };
  private far = { value: 80 };

  constructor(renderer: THREE.WebGLRenderer) {
    // Half floats keep dark rooms from banding, where the GPU can render to them.
    const ext = renderer.extensions;
    const type =
      ext.has('EXT_color_buffer_half_float') || ext.has('EXT_color_buffer_float')
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      depthTexture: new THREE.DepthTexture(1, 1),
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type,
    });
    this.over = new THREE.WebGLRenderTarget(1, 1, {
      depthTexture: new THREE.DepthTexture(1, 1),
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      type,
    });
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        tColor: { value: this.target.texture },
        tDepth: { value: this.target.depthTexture },
        tOver: { value: this.over.texture },
        tOverDepth: { value: this.over.depthTexture },
        overRange: { value: this.overRange },
        texel: { value: this.texel },
        near: this.near,
        far: this.far,
        crease: { value: INK.crease },
        fade: { value: new THREE.Vector2(INK.fadeNear, INK.fadeFar) },
        inkColor: { value: new THREE.Color(INK.color).convertSRGBToLinear() },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setSize(w: number, h: number): void {
    this.target.setSize(w, h);
    this.over.setSize(w, h);
    this.texel.set(1 / w, 1 / h);
  }

  /**
   * Render `scene` through `camera` with ink lines, to the screen. `overlay` (the held gun) is
   * drawn by its own camera into a second target and laid on top, so it gets lines too.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    overlay: [THREE.Scene, THREE.PerspectiveCamera],
  ): void {
    this.near.value = camera.near;
    this.far.value = camera.far;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    const [overScene, overCam] = overlay;
    this.overRange.set(overCam.near, overCam.far);
    renderer.setRenderTarget(this.over);
    const clear = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    renderer.clear();
    renderer.render(overScene, overCam);
    renderer.setClearAlpha(clear);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.quadScene, this.quadCam);
  }
}
