import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

export interface Engine { renderer: THREE.WebGLRenderer; labels: CSS2DRenderer; clock: THREE.Clock }
export interface View {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls;
  update(dt: number, t: number): void; click(ev: PointerEvent): void; hover(ev: PointerEvent): string | null; dispose(): void;
}
export const asset = (f: string) => `${import.meta.env.BASE_URL}assets/${f}`.replace(/\/\//g, '/');

export function createEngine(host: HTMLElement): Engine {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);
  const labels = new CSS2DRenderer(); labels.domElement.className = 'labels'; host.appendChild(labels.domElement);
  const resize = () => { renderer.setSize(host.clientWidth, host.clientHeight); labels.setSize(host.clientWidth, host.clientHeight); };
  addEventListener('resize', resize); resize();
  return { renderer, labels, clock: new THREE.Clock() };
}

const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
export function pick(ev: PointerEvent, cam: THREE.Camera, targets: THREE.Object3D[], el: HTMLElement) {
  const r = el.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, cam); return ray.intersectObjects(targets, true)[0];
}
const loader = new THREE.TextureLoader();
export const tex = (file: string, opts: { repeat?: number; srgb?: boolean } = {}) => { const t = loader.load(asset(file)); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (opts.srgb) t.colorSpace = THREE.SRGBColorSpace; if (opts.repeat) t.repeat.set(opts.repeat, opts.repeat); t.anisotropy = 8; return t; };

/** Soft procedural cloud sprite texture (cheap, looks volumetric when lit from behind by the sky). */
export function cloudTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  for (let i = 0; i < 38; i++) { const x = 128 + (Math.random() - 0.5) * 120, y = 128 + (Math.random() - 0.5) * 50, r = 26 + Math.random() * 40, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.34)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export function addClouds(scene: THREE.Scene, count: number, minR: number, maxR: number, y0: number, y1: number) {
  const t = cloudTexture(), group = new THREE.Group();
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, r = minR + Math.random() * (maxR - minR), m = new THREE.SpriteMaterial({ map: t, transparent: true, opacity: 0.55 + Math.random() * 0.3, depthWrite: false, fog: false }), s = new THREE.Sprite(m);
    const w = 38 + Math.random() * 60; s.scale.set(w, w * 0.45, 1); s.position.set(Math.cos(a) * r, y0 + Math.random() * (y1 - y0), Math.sin(a) * r); group.add(s);
  }
  scene.add(group);
  return { group, update: (dt: number) => group.children.forEach((c) => { c.position.x += dt * 0.8; if (c.position.x > maxR) c.position.x = -maxR; }) };
}
export function disposeScene(scene: THREE.Scene) {
  scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mat = m.material as THREE.Material | THREE.Material[] | undefined; (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => { for (const k of Object.keys(x)) { const v = (x as any)[k]; if (v?.isTexture) v.dispose(); } x.dispose(); }); });
}
