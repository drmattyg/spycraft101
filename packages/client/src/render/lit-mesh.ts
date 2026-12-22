import * as THREE from 'three';
import type { Aabb } from '@spycraft/shared';
import { GAME_ART_STYLE } from './style.ts';

/** Light reaching a point with a given surface normal, as linear RGB multipliers. */
export type LightFn = (
  px: number,
  py: number,
  pz: number,
  nx: number,
  ny: number,
  nz: number,
) => readonly [number, number, number];

export interface BoxOptions {
  /** Metres covered by one repeat of the texture ('world' UVs). */
  tile?: number;
  /** 'world': texture tiles by world position. 'fit': each face shows the texture once. */
  uv?: 'world' | 'fit';
  /** Longest quad edge in metres; smaller gives smoother vertex lighting. */
  segment?: number;
  /** Faces to leave out, by outward normal: 'x-', 'x+', 'y-', 'y+', 'z-', 'z+'. */
  skip?: readonly string[];
}

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];
/** Texture axes for a face whose normal is along the key: [u, v]. */
const FACE_UV: Record<Axis, [Axis, Axis]> = { x: ['z', 'y'], y: ['x', 'z'], z: ['x', 'y'] };

/**
 * Accumulates boxes into one geometry with baked per-vertex lighting (Gouraud shading, like the
 * N64) and world-space UVs. Faces are subdivided so the light can vary across big walls.
 */
export class LitMeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private idx: number[] = [];

  get empty(): boolean {
    return this.idx.length === 0;
  }

  addBox(b: Aabb, light: LightFn, opts: BoxOptions = {}): void {
    const tile = opts.tile ?? 2;
    const seg = opts.segment ?? 0.5;
    for (const axis of AXES) {
      for (const sign of [-1, 1] as const) {
        if (opts.skip?.includes(`${axis}${sign < 0 ? '-' : '+'}`)) continue;
        const [ua, va] = FACE_UV[axis];
        const u0 = b.min[ua];
        const u1 = b.max[ua];
        const v0 = b.min[va];
        const v1 = b.max[va];
        if (u1 - u0 <= 1e-6 || v1 - v0 <= 1e-6) continue;
        const nu = Math.max(1, Math.ceil((u1 - u0) / seg));
        const nv = Math.max(1, Math.ceil((v1 - v0) / seg));
        const fixed = sign < 0 ? b.min[axis] : b.max[axis];
        const n = { x: 0, y: 0, z: 0 };
        n[axis] = sign;
        const base = this.pos.length / 3;
        for (let j = 0; j <= nv; j++) {
          for (let i = 0; i <= nu; i++) {
            const p = { x: 0, y: 0, z: 0 };
            p[axis] = fixed;
            p[ua] = u0 + ((u1 - u0) * i) / nu;
            p[va] = v0 + ((v1 - v0) * j) / nv;
            this.pos.push(p.x, p.y, p.z);
            this.nrm.push(n.x, n.y, n.z);
            if (opts.uv === 'fit') {
              // Mirror on the far faces so the texture reads the same way from outside.
              const fu = i / nu;
              const asIs = axis === 'z' ? sign > 0 : axis === 'x' ? sign < 0 : true;
              this.uv.push(asIs ? fu : 1 - fu, j / nv);
            } else {
              this.uv.push(p[ua] / tile, p[va] / tile);
            }
            const c = light(p.x, p.y, p.z, n.x, n.y, n.z);
            this.col.push(c[0], c[1], c[2]);
          }
        }
        // Winding: counter-clockwise seen from outside. u x v points along +z for z faces
        // (x,y) and along -x and -y for x faces (z,y) and y faces (x,z).
        const uvCrossSign = axis === 'z' ? 1 : -1;
        const flip = uvCrossSign !== sign;
        for (let j = 0; j < nv; j++) {
          for (let i = 0; i < nu; i++) {
            const a = base + j * (nu + 1) + i;
            const b2 = a + 1;
            const c = a + nu + 1;
            const d = c + 1;
            if (flip) this.idx.push(a, c, b2, b2, c, d);
            else this.idx.push(a, b2, c, b2, d, c);
          }
        }
      }
    }
  }

  build(material: THREE.Material): THREE.Mesh {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return new THREE.Mesh(g, material);
  }
}

/** Unlit textured material that takes its shading from baked vertex colours. */
export function bakedMaterial(
  map: THREE.Texture | null,
  color = 0xffffff,
  cel = true,
): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map, color, vertexColors: true });
  if (cel && GAME_ART_STYLE === 'comic') celBands(m);
  return m;
}

/** Light levels the comic style snaps baked lighting to, so shading reads as flat cel bands. */
export const CEL = { bands: 3, offset: 0.4, darkest: 0.3 };

/** Snap a vertex-coloured material's baked light to a few flat bands. */
function celBands(m: THREE.Material): void {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `{
        float l = max(max(vColor.r, vColor.g), vColor.b);
        float q = max(${CEL.darkest.toFixed(3)}, floor(l * ${CEL.bands.toFixed(1)} + ${CEL.offset.toFixed(3)}) / ${CEL.bands.toFixed(1)});
        diffuseColor.rgb *= vColor.rgb * (q / max(l, 0.001));
      }`,
    );
  };
  m.customProgramCacheKey = () => 'cel';
}
