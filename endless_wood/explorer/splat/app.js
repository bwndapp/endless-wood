// Splat Lab: standard (photoreal) Gaussian splats, rendered by Spark, with a first-person camera.
// Not pixel art: soft, depth-sorted, view-dependent splats at full resolution and colour.
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';

const Q = new URLSearchParams(location.search);
// Public sample files from Spark's examples (World Labs). Only the greyscale room is marked as a Marble (generated) world in its
// source; the others are not labelled with how they were made.
const SCENES = [
  { name: 'Mountain lake (imagined)', file: 'imagined_lake.spz', tag: 'painted straight into splats, no geometry', start: [0, 2.3, -15] },
  { name: 'Digital glade (ours)', file: 'digital_glade.spz', tag: 'built in Blender, path-traced, converted', start: [0, 1.7, 14] },
  { name: 'Painted bedroom', file: 'painted_bedroom.spz', tag: 'World Labs sample' },
  { name: 'Greyscale room', file: 'greyscale-room.spz', tag: 'Marble world' },
  { name: 'Valley', file: 'valley.spz', tag: 'world' },
  { name: 'Snow street', file: 'snow-street.spz', tag: 'world' },
  { name: 'Distant igloo', file: 'distant-igloo.spz', tag: 'world' },
  { name: 'Fireplace', file: 'fireplace.spz', tag: 'world' },
  { name: 'Forge', file: 'forge.spz', tag: 'world' },
  { name: 'Butterfly (AI)', file: 'butterfly-ai.spz', tag: 'generated object', object: true }
];

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, +(Q.get('dpr') || 1.5)));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0d10);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 1000);
camera.rotation.order = 'YXZ';
const spark = new SparkRenderer({ renderer });
scene.add(spark);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ------------------------------------------------------------------ loading a scene (from the list, or a dropped file)
let mesh = null, current = -1, flip = true, lod = Q.get('lod') !== '0', loadT0 = 0, loadMs = 0;
const loadEl = document.getElementById('load');
async function show(opts, label, object, startAt) {
  if (mesh) { scene.remove(mesh); mesh.dispose?.(); mesh = null; }
  loadEl.style.display = 'block'; loadEl.textContent = 'loading ' + label + '…';
  loadT0 = performance.now();
  const m = new SplatMesh(Object.assign({ lod }, opts));
  // most splat files are written y-down (the OpenCV camera convention): turned upright here
  if (flip) m.quaternion.set(1, 0, 0, 0);
  if (object) m.position.set(0, 0, -2.5);
  scene.add(m);
  mesh = m;
  await m.initialized;
  if (mesh !== m) return;
  loadMs = performance.now() - loadT0;
  loadEl.style.display = 'none';
  // start where the scene's camera was (generated worlds and captures are centred on it), level and looking ahead
  pos.set(0, 0, 0); vel.set(0, 0, 0); yaw = 0; pitch = 0; vYaw = 0; vPitch = 0;
  if (startAt) pos.fromArray(startAt);
  if (object) { pos.set(0, 0, 0); }
}
function pick(i) {
  current = i;
  const s = SCENES[i];
  document.querySelectorAll('#scenes button').forEach((b, k) => b.classList.toggle('on', k === i));
  history.replaceState(null, '', '?scene=' + i);
  show({ url: 'assets/' + s.file }, s.name, s.object, s.start);
}
const list = document.getElementById('scenes');
SCENES.forEach((s, i) => {
  const b = document.createElement('button');
  b.innerHTML = `${i + 1}. ${s.name} <span class="tag">${s.tag}</span>`;
  b.onclick = e => { e.stopPropagation(); pick(i); };
  list.appendChild(b);
});
// a dropped file: any format Spark reads
const dropEl = document.getElementById('drop');
addEventListener('dragover', e => { e.preventDefault(); dropEl.style.display = 'flex'; });
addEventListener('dragleave', e => { if (e.target === dropEl) dropEl.style.display = 'none'; });
addEventListener('drop', async e => {
  e.preventDefault(); dropEl.style.display = 'none';
  const f = e.dataTransfer.files[0];
  if (!f) return;
  current = -1;
  document.querySelectorAll('#scenes button').forEach(b => b.classList.remove('on'));
  show({ fileBytes: new Uint8Array(await f.arrayBuffer()), fileName: f.name }, f.name, false);
});

// ------------------------------------------------------------------ first person: eased look, momentum, scroll zoom (as in the wood)
const pos = new THREE.Vector3(), vel = new THREE.Vector3(), keys = {};
let yaw = 0, pitch = 0, vYaw = 0, vPitch = 0, zoomT = 0, zoom = 0, zoomV = 0, hudOn = true;
const canvas = renderer.domElement;
canvas.addEventListener('click', () => canvas.requestPointerLock());
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas) return;
  const k = 0.0022 / Math.exp(zoom);
  yaw -= e.movementX * k; pitch = Math.max(-1.55, Math.min(1.55, pitch - e.movementY * k));
});
addEventListener('wheel', e => { e.preventDefault(); zoomT = Math.max(0, Math.min(Math.log(6), zoomT - Math.sign(e.deltaY) * Math.log(1.25))); }, { passive: false });
addEventListener('keydown', e => {
  keys[e.code] = true;
  const n = e.key === '0' ? 10 : +e.key;   // (0 is the tenth)
  if (n >= 1 && n <= SCENES.length) pick(n - 1);
  if (e.code === 'KeyL') { lod = !lod; if (current >= 0) pick(current); }
  if (e.code === 'KeyF') { flip = !flip; if (mesh) mesh.quaternion.set(flip ? 1 : 0, 0, 0, flip ? 0 : 1); }
  if (e.code === 'KeyH') { hudOn = !hudOn; for (const id of ['hud', 'scenes', 'help']) document.getElementById(id).style.display = hudOn ? '' : 'none'; }
});
addEventListener('keyup', e => { keys[e.code] = false; });

// ------------------------------------------------------------------ the loop
const hud = document.getElementById('hud');
let last = performance.now(), fps = 60, hudT = 0;
renderer.setAnimationLoop(now => {
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = now;
  fps += (1 / Math.max(dt, 1e-3) - fps) * 0.05;
  // look: a little weight on the mouse
  const k = 1 - Math.exp(-dt * 22);
  vYaw += (yaw - vYaw) * k; vPitch += (pitch - vPitch) * k;
  // move: accelerate to speed, drift to a stop
  const fast = keys.ShiftLeft || keys.ShiftRight, sp = fast ? 4 : 1.2;
  const f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0), u = (keys.Space ? 1 : 0) - (keys.KeyC ? 1 : 0);
  const fwd = new THREE.Vector3(-Math.sin(vYaw) * Math.cos(vPitch), Math.sin(vPitch), -Math.cos(vYaw) * Math.cos(vPitch)), right = new THREE.Vector3(Math.cos(vYaw), 0, -Math.sin(vYaw));
  const want = fwd.multiplyScalar(f).addScaledVector(right, r).add(new THREE.Vector3(0, u, 0));
  if (want.lengthSq() > 1) want.normalize();
  vel.lerp(want.multiplyScalar(sp), 1 - Math.exp(-dt * 6));
  pos.addScaledVector(vel, dt);
  // zoom: lags the wheel, settles with a touch of overshoot
  { const w = 13, z = 0.72; zoomV += ((zoomT - zoom) * w * w - 2 * z * w * zoomV) * dt; zoom += zoomV * dt; }
  camera.fov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(70) / 2) / Math.exp(zoom)) * 180 / Math.PI;
  camera.updateProjectionMatrix();
  camera.position.copy(pos);
  camera.rotation.set(vPitch, vYaw, 0);
  renderer.render(scene, camera);
  if (hudOn && now - hudT > 250) {
    hudT = now;
    const n = mesh && (mesh.packedSplats?.numSplats ?? mesh.numSplats);
    const s = current >= 0 ? SCENES[current] : null;
    hud.textContent = `${fps.toFixed(0)} fps   ${n ? (n / 1e6).toFixed(2) + 'M splats' : ''}   ${loadMs ? 'loaded in ' + (loadMs / 1000).toFixed(1) + ' s' : ''}\n` +
      `${s ? s.name + ' (' + s.tag + ')' : mesh ? 'your file' : ''}   level of detail ${lod ? 'on' : 'off'}   ${renderer.domElement.width}x${renderer.domElement.height}   zoom ${Math.exp(zoom).toFixed(1)}x`;
  }
});
// ?file=name.spz&at=x,y,z opens any file in assets/ (for looking at work in progress)
if (Q.get('file')) show({ url: 'assets/' + Q.get('file') }, Q.get('file'), false, (Q.get('at') || '0,3,4').split(',').map(Number));
else pick(Math.max(0, Math.min(SCENES.length - 1, +(Q.get('scene') || 0))));
