/**
 * Interactive 3D scene (three.js), inspired by studio landing pages:
 * a cluster of glossy shapes held together by soft springs that scatter away
 * from the cursor, with a few ribbons flowing through the space.
 *
 * mountScene(canvas, options) -> Promise<{ stop(), ready }>
 *   options.palette   array of hex colours for the shapes
 *   options.count     number of shapes
 *   options.ribbons   number of ribbons
 *   options.offsetX   shift the cluster horizontally (-1..1 of the view)
 *   options.scale     overall size of the cluster
 *
 * Performance: device pixel ratio is capped, rendering pauses when the canvas
 * is off-screen or the tab is hidden, and "reduce motion" renders one still frame.
 */
const THREE_URL = '/vendor/three/build/three.module.min.js';
let threePromise = null;
export const loadThree = () => (threePromise ||= import(THREE_URL));

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (c.getContext('webgl2') || c.getContext('webgl')));
  } catch { return false; }
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A tiny studio "room" used as an environment map so materials get soft reflections. */
function studioEnvironment(THREE, renderer) {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x8890a8, side: THREE.BackSide }));
  scene.add(room);
  const panel = (w, h, x, y, z, ry, rx, intensity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(intensity) }));
    m.position.set(x, y, z); m.rotation.y = ry; m.rotation.x = rx;
    scene.add(m);
  };
  panel(6, 2, 0, 4.9, 0, 0, Math.PI / 2, 4);       // ceiling strip
  panel(3, 5, -4.9, 0.5, 0, Math.PI / 2, 0, 2.2);  // left softbox
  panel(3, 5, 4.9, 0.5, 1, -Math.PI / 2, 0, 1.4);  // right softbox
  panel(5, 2, 0, -1, -4.9, 0, 0, 1.2);             // back fill
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.035).texture;
  pmrem.dispose();
  return env;
}

export async function mountScene(canvas, opts = {}) {
  const THREE = await loadThree();
  const {
    palette = ['#ffffff', '#1a2ffb', '#0b0b12', '#c1ff00', '#c9ccd8'],
    count = 22, ribbons = 3, offsetX = 0.25, scale = 1, ribbonScale = 1, ribbonColors = ['#c1ff00', '#ffffff', '#8832f7']
  } = opts;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(THREE, renderer);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 13);

  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(4, 6, 8);
  scene.add(key, new THREE.AmbientLight(0xffffff, 0.35));

  /* ------------------------------ Shapes ------------------------------ */
  const geometries = [
    new THREE.SphereGeometry(0.62, 48, 32),
    new THREE.CapsuleGeometry(0.36, 0.9, 12, 32),
    new THREE.TorusGeometry(0.5, 0.2, 24, 64),
    new THREE.SphereGeometry(0.42, 40, 28),
    new THREE.CylinderGeometry(0.42, 0.42, 0.42, 48, 1)
  ];
  const radii = [0.62, 0.8, 0.7, 0.42, 0.52]; // collision sizes per geometry
  const materials = palette.map((hex, i) => new THREE.MeshPhysicalMaterial({
    color: hex,
    roughness: i === 4 ? 0.12 : 0.22,
    metalness: i === 4 ? 1 : 0.02,
    clearcoat: 1, clearcoatRoughness: 0.08,
    envMapIntensity: 1.15
  }));

  const group = new THREE.Group();
  scene.add(group);
  const bodies = [];
  for (let i = 0; i < count; i += 1) {
    const g = i % geometries.length;
    const mesh = new THREE.Mesh(geometries[g], materials[(i * 7 + 3) % materials.length]);
    const s = (0.7 + Math.random() * 0.55) * scale;
    mesh.scale.setScalar(s);
    const dir = new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 4);
    mesh.position.copy(dir);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    group.add(mesh);
    bodies.push({ mesh, r: radii[g] * s, v: new THREE.Vector3(), spin: new THREE.Vector3((Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.01) });
  }

  /* ------------------------------ Ribbons ----------------------------- */
  const ribbonMeshes = [];
  for (let r = 0; r < ribbons; r += 1) {
    const segments = 160;
    const geo = new THREE.PlaneGeometry(1, 1, segments, 1);
    const mat = new THREE.MeshPhysicalMaterial({
      color: ribbonColors[r % ribbonColors.length], side: THREE.DoubleSide, roughness: 0.3, metalness: 0.05,
      clearcoat: 1, clearcoatRoughness: 0.15, iridescence: 0.6, iridescenceIOR: 1.3, envMapIntensity: 1
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(ribbonScale);
    group.add(mesh); // ribbons follow the cluster's position
    ribbonMeshes.push({ mesh, geo, segments, phase: r * 2.1, tilt: (r - 1) * 0.9, width: 0.2 + r * 0.06 });
  }
  const pos = new THREE.Vector3(), next = new THREE.Vector3(), tangent = new THREE.Vector3(), normal = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  // Centre-line of a ribbon: a long, slowly breathing Lissajous curve.
  const ribbonPoint = (t, time, rb, out) => {
    const a = t * Math.PI * 2;
    out.set(
      Math.cos(a) * 5.6 + Math.sin(a * 2 + time * 0.3 + rb.phase) * 0.8,
      Math.sin(a * 2 + rb.phase) * 1.7 + Math.cos(time * 0.25 + a) * 0.4 + rb.tilt * 0.6,
      Math.sin(a) * 2.6 + Math.cos(a * 3 + time * 0.2) * 0.6
    );
    return out;
  };
  const updateRibbon = (rb, time) => {
    const attr = rb.geo.attributes.position;
    const n = rb.segments + 1;
    for (let i = 0; i < n; i += 1) {
      const t = i / rb.segments * 0.92 + time * 0.012 + rb.phase * 0.1;
      ribbonPoint(t, time, rb, pos);
      ribbonPoint(t + 0.002, time, rb, next);
      tangent.subVectors(next, pos).normalize();
      normal.crossVectors(tangent, up).normalize();
      const twist = Math.sin(t * 9 + time * 0.6) * 0.9;
      normal.applyAxisAngle(tangent, twist);
      // Taper at both ends so the ribbon looks like it is passing through.
      const taper = Math.sin(Math.PI * i / rb.segments);
      const w = rb.width * taper;
      attr.setXYZ(i, pos.x + normal.x * w, pos.y + normal.y * w, pos.z + normal.z * w);
      attr.setXYZ(i + n, pos.x - normal.x * w, pos.y - normal.y * w, pos.z - normal.z * w);
    }
    attr.needsUpdate = true;
    rb.geo.computeVertexNormals();
  };

  /* ----------------------------- Pointer ------------------------------ */
  const pointer = new THREE.Vector2(9, 9);
  const pointerWorld = new THREE.Vector3(99, 99, 0);
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  let pointerActive = false;
  const host = canvas.parentElement;
  const onMove = event => {
    const rect = canvas.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    pointerActive = true;
  };
  const onLeave = () => { pointerActive = false; };
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerleave', onLeave);

  /* ------------------------------ Sizing ------------------------------ */
  const resize = () => {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Keep the cluster a similar visual size on narrow screens.
    camera.position.z = w / h < 1 ? 13 / Math.max(0.55, w / h) : 13;
    camera.updateProjectionMatrix();
    const halfWidth = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z * camera.aspect;
    group.position.x = halfWidth * offsetX;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  /* ---------------------------- Simulation ---------------------------- */
  const tmp = new THREE.Vector3();
  const centre = new THREE.Vector3();
  const step = dt => {
    raycaster.setFromCamera(pointer, camera);
    if (pointerActive && raycaster.ray.intersectPlane(plane, pointerWorld)) pointerWorld.sub(group.position);
    else pointerWorld.set(99, 99, 0);
    for (const b of bodies) {
      // Spring towards the centre of the cluster.
      tmp.copy(centre).sub(b.mesh.position).multiplyScalar(0.9 * dt);
      b.v.add(tmp);
      // Push away from the pointer.
      tmp.copy(b.mesh.position).sub(pointerWorld);
      const d = tmp.length();
      if (d < 2.6) b.v.add(tmp.normalize().multiplyScalar((2.6 - d) * 22 * dt));
    }
    // Simple pairwise collisions keep shapes from overlapping.
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const a = bodies[i], c = bodies[j];
        tmp.subVectors(a.mesh.position, c.mesh.position);
        const dist = tmp.length() || 0.0001;
        const min = a.r + c.r;
        if (dist < min) {
          const push = (min - dist) * 0.5;
          tmp.multiplyScalar(push / dist);
          a.mesh.position.add(tmp); c.mesh.position.sub(tmp);
          a.v.addScaledVector(tmp, 3); c.v.addScaledVector(tmp, -3);
        }
      }
    }
    for (const b of bodies) {
      b.v.multiplyScalar(Math.pow(0.12, dt)); // damping
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.spin.x + b.v.y * dt * 0.6;
      b.mesh.rotation.y += b.spin.y + b.v.x * dt * 0.6;
      b.mesh.rotation.z += b.spin.z;
    }
  };

  let raf = 0, running = false, last = performance.now(), visible = true;
  let firstFrame;
  const ready = new Promise(resolve => { firstFrame = resolve; });
  const frame = now => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    step(dt);
    group.rotation.y += dt * 0.05;
    for (const rb of ribbonMeshes) updateRibbon(rb, time);
    renderer.render(scene, camera);
    firstFrame();
    if (running) raf = requestAnimationFrame(frame);
  };
  const start = () => { if (running || reduced()) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); };
  const pause = () => { running = false; cancelAnimationFrame(raf); };

  // Let the cluster settle before the first visible frame.
  for (let i = 0; i < 120; i += 1) step(1 / 60);
  for (const rb of ribbonMeshes) updateRibbon(rb, 0);
  renderer.render(scene, camera);
  firstFrame();

  const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; visible && !document.hidden ? start() : pause(); });
  io.observe(canvas);
  const onVis = () => (document.hidden || !visible ? pause() : start());
  document.addEventListener('visibilitychange', onVis);
  start();

  return {
    ready,
    stop() {
      pause();
      io.disconnect(); ro.disconnect();
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      geometries.forEach(g => g.dispose());
      materials.forEach(m => m.dispose());
      ribbonMeshes.forEach(r => { r.geo.dispose(); r.mesh.material.dispose(); });
      scene.environment && scene.environment.dispose();
      renderer.dispose();
    }
  };
}
