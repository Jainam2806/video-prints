/** The world: a real Earth. Every trip is a glowing pin at its real location; tap one and the camera dives in. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { type Engine, type View, pick, tex, disposeScene } from './engine';
import { esc } from './util';
import type { Trip } from './store';

export const R = 10;
export const latLon = (lat: number, lon: number, r = R) => { const phi = THREE.MathUtils.degToRad(lon + 180), th = THREE.MathUtils.degToRad(90 - lat); return new THREE.Vector3(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th)); };

export function createWorld(eng: Engine, trips: Trip[], counts: Map<string, number>, onOpen: (t: Trip) => void): View {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000); eng.renderer.toneMappingExposure = 1.0; scene.background = new THREE.Color(0x02040a);
  // stars
  const sp = new Float32Array(2400 * 3); for (let i = 0; i < 2400; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(600 + Math.random() * 300); sp.set([v.x, v.y, v.z], i * 3); }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(sp, 3)); scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.85 })));
  // light
  const sun = new THREE.DirectionalLight(0xfff4e6, 3.2); sun.position.set(40, 14, 30); scene.add(sun, new THREE.AmbientLight(0x7d98c8, 0.5));
  // earth
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 160, 96), new THREE.MeshPhongMaterial({ map: tex('earth_atmos_2048.jpg', { srgb: true }), specularMap: tex('earth_specular_2048.jpg'), specular: new THREE.Color(0x3a4a5e), shininess: 22 }));
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(R * 1.012, 96, 64), new THREE.MeshStandardMaterial({ color: 0xffffff, alphaMap: tex('earth_clouds_soft.jpg'), transparent: true, opacity: 0.62, depthWrite: false, roughness: 1 }));
  const atmo = new THREE.Mesh(new THREE.SphereGeometry(R * 1.14, 96, 64), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'varying vec3 vN; void main(){ float i = pow(max(0.0, 0.7 - dot(vN, vec3(0.0,0.0,1.0))), 3.2); gl_FragColor = vec4(0.32,0.6,1.0,1.0) * i * 1.25; }' }));
  scene.add(earth, clouds, atmo);

  // pins (trips without a place are parked in the Atlantic until the user sets one)
  const pins: { trip: Trip; dir: THREE.Vector3; el: HTMLElement; ring: THREE.Mesh; core: THREE.Mesh; hit: THREE.Mesh }[] = [];
  trips.forEach((t, i) => {
    const has = t.lat != null && t.lon != null, p = has ? latLon(t.lat!, t.lon!) : latLon(2 + (i % 4) * 3, -32 - Math.floor(i / 4) * 6), dir = p.clone().normalize();
    const g = new THREE.Group(); g.position.copy(p); g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); scene.add(g);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 14), new THREE.MeshBasicMaterial({ color: 0xff6b3d })), stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), new THREE.MeshBasicMaterial({ color: 0xffd7c8 }));
    stem.position.y = 0.25; core.position.y = 0.52;
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.2, 40), new THREE.MeshBasicMaterial({ color: 0xff8a5e, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ visible: false })); hit.position.y = 0.45; hit.userData.trip = t;
    g.add(stem, core, ring, hit);
    const el = document.createElement('div'); el.className = 'island-label'; el.innerHTML = `${esc(t.name)}<span>${counts.get(t.id) ?? 0} photos${has ? '' : ' · set place in ⋯'}</span>`; const lab = new CSS2DObject(el); lab.position.set(0, 0.95, 0); g.add(lab);
    pins.push({ trip: t, dir, el, ring, core, hit });
  });

  const controls = new OrbitControls(camera, eng.labels.domElement); controls.enableDamping = true; controls.enablePan = false; controls.minDistance = 13; controls.maxDistance = 70; controls.rotateSpeed = 0.55; controls.zoomSpeed = 0.7;
  controls.autoRotate = !trips.length || true; controls.autoRotateSpeed = 0.5;
  const focus = trips.length ? pins[pins.length - 1].dir : new THREE.Vector3(0.6, 0.35, 0.7).normalize(), aspect = eng.renderer.domElement.clientWidth / Math.max(1, eng.renderer.domElement.clientHeight);
  camera.position.copy(focus).multiplyScalar(R * (aspect < 0.8 ? 4.4 : 3.2)); camera.lookAt(0, 0, 0);
  let resume: number | undefined; controls.addEventListener('start', () => { controls.autoRotate = false; clearTimeout(resume); }); controls.addEventListener('end', () => { resume = window.setTimeout(() => (controls.autoRotate = true), 6000); });

  let fly: { t: number; q0: THREE.Quaternion; q1: THREE.Quaternion; d0: number; trip: Trip } | null = null, hovered: typeof pins[number] | null = null;
  const cd = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  return {
    scene, camera, controls,
    update(dt, t) {
      clouds.rotation.y += dt * 0.004; controls.update();
      { const c = camera.position.clone().normalize(), right = new THREE.Vector3().crossVectors(camera.up, c).normalize(); sun.position.copy(c.multiplyScalar(60)).addScaledVector(right, 26).addScaledVector(camera.up, 22); } // daylight always on the side you are looking at
      camera.getWorldDirection(cd).negate();
      pins.forEach((p) => { const facing = p.dir.dot(cd) > 0.22; p.el.style.opacity = fly ? '0' : facing ? '1' : '0'; const k = 1 + 0.35 * Math.sin(t * 2.4 + p.dir.x * 5); p.ring.scale.setScalar(k); (p.ring.material as THREE.MeshBasicMaterial).opacity = 0.9 - 0.5 * (k - 0.65); p.core.scale.setScalar(fly ? Math.max(0, 1 - fly.t * 1.6) : p === hovered ? 1.5 : 1); p.ring.visible = !fly; });
      if (fly) { // dive toward the chosen pin, then hand over to the trip scene
        fly.t = Math.min(1, fly.t + dt / 1.1); const e = fly.t * fly.t * (3 - 2 * fly.t), dist = fly.d0 + (R * 1.85 - fly.d0) * e;
        const q = fly.q0.clone().slerp(fly.q1, e); camera.position.copy(up.clone().set(0, 0, 1).applyQuaternion(q)).multiplyScalar(dist); camera.lookAt(0, 0, 0);
        if (fly.t >= 1) { const tr = fly.trip; fly = null; onOpen(tr); }
      }
    },
    click(ev) {
      if (fly) return; const h = pick(ev, camera, pins.map((p) => p.hit), eng.labels.domElement); if (!h) return;
      const tr = h.object.userData.trip as Trip, p = pins.find((x) => x.trip === tr)!;
      controls.enabled = false; controls.autoRotate = false; clearTimeout(resume);
      const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), camera.position.clone().normalize()), q1 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.dir);
      fly = { t: 0, q0, q1, d0: camera.position.length(), trip: tr };
    },
    hover(ev) { const h = pick(ev, camera, pins.map((p) => p.hit), eng.labels.domElement); hovered = h ? pins.find((x) => x.trip === h.object.userData.trip) ?? null : null; return hovered ? hovered.trip.name : null; },
    dispose() { clearTimeout(resume); pins.forEach((p) => p.el.remove()); disposeScene(scene); },
  };
}
