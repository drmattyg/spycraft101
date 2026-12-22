import * as THREE from 'three';
import { AVATARS, AVATAR_IDS } from '@spycraft/shared';
import { ART_STYLES, AvatarRig, type ArtStyle } from './render/avatars.ts';

/**
 * Dev-only character sheet (open /sheet.html?style=toon on the Vite dev server):
 * every spy in one art style, front three-quarter view, for comparing styles.
 * Not part of the production build.
 */

const style = (new URLSearchParams(location.search).get('style') ?? 'n64') as ArtStyle;
const W = 1600;
const H = 720;
const canvas = document.getElementById('sheet') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(W, H);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const bg: Record<ArtStyle, [number, number]> = {
  n64: [0x24324a, 0x0b0b10],
  toon: [0xf6d27a, 0xe07a3a],
  glossy: [0x30343c, 0x0a0a0c],
  comic: [0xfff1c0, 0x7ac4e8],
};
const grad = document.createElement('canvas');
grad.width = 2;
grad.height = 256;
const gc = grad.getContext('2d')!;
const lg = gc.createLinearGradient(0, 0, 0, 256);
const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;
lg.addColorStop(0, hex(bg[style][0]));
lg.addColorStop(1, hex(bg[style][1]));
gc.fillStyle = lg;
gc.fillRect(0, 0, 2, 256);
const bgTex = new THREE.CanvasTexture(grad);
bgTex.colorSpace = THREE.SRGBColorSpace;
scene.background = bgTex;

scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, style === 'glossy' ? 1.2 : 1.6));
const key = new THREE.DirectionalLight(0xffffff, style === 'glossy' ? 2.6 : 2.2);
key.position.set(-3, 5, -6);
scene.add(key);
const rim = new THREE.DirectionalLight(style === 'glossy' ? 0x9ab8ff : 0xffffff, 1.2);
rim.position.set(4, 3, 5);
scene.add(rim);

const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 100);
const ids = AVATAR_IDS;
const spacing = 0.78;
const span = (ids.length - 1) * spacing;
const zoom = new URLSearchParams(location.search).get('zoom');
if (zoom === 'heads' || zoom === 'front') {
  camera.position.set(0, 1.62, -3.2);
  camera.lookAt(0, 1.55, 0);
} else if (style === 'comic') {
  camera.position.set(0, 1.0, -6.0);
  camera.lookAt(0, 0.98, 0);
} else {
  camera.position.set(0, 1.0, -5.6);
  camera.lookAt(0, 0.92, 0);
}

const floor = new THREE.Mesh(
  new THREE.CircleGeometry(6, 48),
  new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

ids.forEach((id, i) => {
  const rig = new AvatarRig(id, style);
  const x = span / 2 - i * spacing;
  rig.update(
    0,
    new THREE.Vector3(x, 0, 0),
    zoom === 'front' ? 0 : 0.35 * (i % 2 ? -1 : 1),
    false,
    'fists',
  );
  rig.pose('stand');
  scene.add(rig.root);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.3, 24),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3 }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(x, 0.005, 0);
  scene.add(shadow);
});

document.getElementById('title')!.textContent = `Spycraft 101 spies, style ${ART_STYLES[style]}`;
const names = document.getElementById('names')!;
ids.forEach((id, i) => {
  const d = document.createElement('div');
  d.textContent = AVATARS[id].name;
  const p = new THREE.Vector3(span / 2 - i * spacing, 0, 0).project(camera);
  d.style.cssText = `position:absolute;left:${((p.x + 1) / 2) * W - 100}px;width:200px;bottom:0`;
  names.append(d);
});
document.body.style.color = style === 'toon' || style === 'comic' ? '#111' : '#eee';
renderer.render(scene, camera);
(window as unknown as { sheetReady: boolean }).sheetReady = true;
