import * as THREE from 'three';
import { propLight, skinMaterial, type Skin } from './models.ts';

/**
 * Rounded low-poly shapes for characters and props: tapered limbs, rounded boxes, egg shapes.
 * Each mesh gets per-vertex shading baked from its normals, so it matches the box-built world.
 */

/** Bakes simple top-lit shading into a geometry's vertex colours. */
export function bakeShade(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.getAttribute('normal');
  const c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const [r, gg, b] = propLight(0, 0, 0, n.getX(i), n.getY(i), n.getZ(i));
    c[i * 3] = r;
    c[i * 3 + 1] = gg;
    c[i * 3 + 2] = b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

export function shaded(g: THREE.BufferGeometry, skin: Skin | Skin[]): THREE.Mesh {
  bakeShade(g);
  const mat = Array.isArray(skin) ? skin.map(skinMaterial) : skinMaterial(skin);
  return new THREE.Mesh(g, mat);
}

/** A tapered limb hanging down from the origin: radius r0 at the top, r1 at the bottom. */
export function limb(
  r0: number,
  r1: number,
  len: number,
  sides = 8,
  depth = 1,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r0, r1, len, sides, 2);
  g.translate(0, -len / 2, 0);
  g.scale(1, 1, depth);
  g.computeVertexNormals();
  return g;
}

/** A box with rounded edges. Face groups keep BoxGeometry's order (+x, -x, +y, -y, +z, -z). */
export function roundedBox(
  w: number,
  h: number,
  d: number,
  r: number,
  seg = 3,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, seg * 2, seg * 2, seg * 2);
  const p = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  const hz = d / 2 - r;
  const v = new THREE.Vector3();
  const inner = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(
      Math.max(-hx, Math.min(hx, v.x)),
      Math.max(-hy, Math.min(hy, v.y)),
      Math.max(-hz, Math.min(hz, v.z)),
    );
    const n = v.clone().sub(inner);
    if (n.lengthSq() < 1e-12) n.fromBufferAttribute(nrm, i);
    n.normalize();
    v.copy(inner).addScaledVector(n, r);
    p.setXYZ(i, v.x, v.y, v.z);
    nrm.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

/** A squashed sphere (heads, hair, chest, chicken bodies). */
export function blob(rx: number, ry: number, rz: number, w = 8, h = 6): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  g.computeVertexNormals();
  return g;
}

/** Positions a mesh and returns it, for terse model code. */
export function at<T extends THREE.Object3D>(
  o: T,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
): T {
  o.position.set(x, y, z);
  o.rotation.set(rx, ry, rz);
  return o;
}
