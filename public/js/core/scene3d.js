/**
 * Site-wide 3D background (three.js).
 *
 * One fixed, full-viewport scene sits behind every page: glossy shapes that
 * wander slowly across the whole screen at different depths, ribbons flowing
 * through the space, and a liquid ripple that follows the cursor (a GPU wave
 * simulation used to bend the rendered image, like studio landing pages do).
 *
 *   const bg = await createBackground(canvas)
 *   bg.setColors({ accent, highlight, ink, light })   recolour for a colour scheme
 *   bg.ready                                          resolves after the first frame
 *
 * Interaction: shapes part around the cursor; press on one (on empty page
 * space) to grab it, drag it around and throw it; clicking empty space sends
 * a splash through the ripple; double-clicking drops a new random shape.
 *
 * Performance: DPR capped at 1.5, the ripple runs at quarter resolution,
 * rendering pauses while the tab is hidden, and "reduce motion" draws a
 * single still frame without the ripple.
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
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Palettes: mostly white, ink and electric blue, chrome, a touch of lime. */
const PALETTES = {
  light: { shapes: ['#ffffff', '#ffffff', '#1a2ffb', '#0b0b12', '#c9ccd8', '#ffffff', '#1a2ffb', '#c1ff00'], ribbons: ['#1a2ffb', '#0b0b12', '#c1ff00'] },
  dark: { shapes: ['#f0f1fa', '#f0f1fa', '#3446ff', '#2b2e3a', '#c9ccd8', '#f0f1fa', '#3446ff', '#c1ff00'], ribbons: ['#3446ff', '#f0f1fa', '#c1ff00'] }
};

/* Where the cluster sits for each layout, in fractions of the view's half size. */
const LAYOUTS = {
  wide: { auth: { x: 0.3, y: 0.02, s: 1 }, dashboard: { x: 0.62, y: 0.34, s: 0.74 }, page: { x: 0.92, y: -0.78, s: 0.58 } },
  tall: { auth: { x: 0.05, y: -0.42, s: 0.7 }, dashboard: { x: 0.55, y: 0.62, s: 0.5 }, page: { x: 0.8, y: -0.85, s: 0.45 } }
};

/** A small studio "room" used as an environment map for soft reflections. */
function studioEnvironment(THREE, renderer) {
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), new THREE.MeshBasicMaterial({ color: 0x8a90a8, side: THREE.BackSide })));
  const panel = (w, h, x, y, z, ry, rx, k) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1).multiplyScalar(k) }));
    m.position.set(x, y, z); m.rotation.y = ry; m.rotation.x = rx; scene.add(m);
  };
  panel(6, 2, 0, 4.9, 0, 0, Math.PI / 2, 4);
  panel(3, 5, -4.9, 0.5, 0, Math.PI / 2, 0, 2.2);
  panel(3, 5, 4.9, 0.5, 1, -Math.PI / 2, 0, 1.4);
  panel(5, 2, 0, -1, -4.9, 0, 0, 1.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.035).texture;
  pmrem.dispose();
  return env;
}

/* ------------------------------- Shaders -------------------------------- */
const FULLSCREEN_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Wave equation on a height field. r = height now, g = height one step ago.
const RIPPLE_SIM = `
  precision highp float;
  uniform sampler2D uState; uniform vec2 uTexel; uniform vec2 uPointer; uniform float uForce; uniform float uAspect;
  varying vec2 vUv;
  void main() {
    vec4 s = texture2D(uState, vUv);
    float l = texture2D(uState, vUv - vec2(uTexel.x, 0.0)).r;
    float r = texture2D(uState, vUv + vec2(uTexel.x, 0.0)).r;
    float d = texture2D(uState, vUv - vec2(0.0, uTexel.y)).r;
    float u = texture2D(uState, vUv + vec2(0.0, uTexel.y)).r;
    float h = (l + r + d + u) * 0.5 - s.g;
    h *= 0.965;                                   // waves fade out within a second or so
    vec2 diff = (vUv - uPointer) * vec2(uAspect, 1.0);
    float drop = smoothstep(0.03, 0.0, length(diff));
    h += drop * uForce;
    gl_FragColor = vec4(clamp(h, -1.0, 1.0), clamp(s.r, -1.0, 1.0), 0.0, 1.0);
  }`;

// Bend the rendered scene by the ripple's slope, split colour slightly, add a glint.
const COMPOSITE = `
  precision highp float;
  uniform sampler2D uScene; uniform sampler2D uRipple; uniform vec2 uTexel; uniform float uStrength; uniform float uExposure;
  varying vec2 vUv;
  vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
  vec3 toSRGB(vec3 c){ return mix(c * 12.92, 1.055 * pow(c, vec3(1.0/2.4)) - 0.055, step(0.0031308, c)); }
  void main() {
    float hl = texture2D(uRipple, vUv - vec2(uTexel.x, 0.0)).r;
    float hr = texture2D(uRipple, vUv + vec2(uTexel.x, 0.0)).r;
    float hd = texture2D(uRipple, vUv - vec2(0.0, uTexel.y)).r;
    float hu = texture2D(uRipple, vUv + vec2(0.0, uTexel.y)).r;
    vec2 slope = vec2(hr - hl, hu - hd);
    vec2 offset = slope * uStrength;
    float len = length(offset);
    if (len > 0.018) offset *= 0.018 / len;       // cap the bend so it stays liquid, never smeared
    vec4 cr = texture2D(uScene, vUv + offset * 1.06);
    vec4 cg = texture2D(uScene, vUv + offset);
    vec4 cb = texture2D(uScene, vUv + offset * 0.94);
    vec4 col = vec4(cr.r, cg.g, cb.b, max(max(cr.a, cg.a), cb.a));
    vec3 n = normalize(vec3(-slope * 2.0, 1.0));
    float glint = pow(max(dot(n, normalize(vec3(-0.4, 0.5, 0.75))), 0.0), 60.0) * 0.12 * min(1.0, length(slope) * 6.0);
    vec3 rgb = toSRGB(aces(col.rgb * uExposure));
    gl_FragColor = vec4(rgb * col.a + vec3(glint) * (0.35 + 0.65 * col.a), clamp(col.a + glint * 0.6, 0.0, 1.0));
  }`;

export async function createBackground(canvas) {
  const THREE = await loadThree();
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  const dpr = Math.min(1.5, window.devicePixelRatio || 1);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);
  const isWebGL2 = renderer.capabilities.isWebGL2;

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(THREE, renderer);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  camera.position.set(0, 0, 13);
  const key = new THREE.DirectionalLight(0xffffff, 2.1);
  key.position.set(4, 6, 8);
  scene.add(key, new THREE.AmbientLight(0xffffff, 0.35));

  /* ------------------------------ Shapes ------------------------------ */
  // A mixed set: soft spheres, pills, rings and cylinders, plus faceted gems,
  // a knot, cones, cubes and a thin hoop, so the field never looks repetitive.
  const geometries = [
    new THREE.SphereGeometry(0.62, 48, 32), new THREE.CapsuleGeometry(0.36, 0.9, 12, 32),
    new THREE.TorusGeometry(0.5, 0.2, 24, 64), new THREE.SphereGeometry(0.42, 40, 28), new THREE.CylinderGeometry(0.42, 0.42, 0.42, 48, 1),
    new THREE.IcosahedronGeometry(0.55, 0), new THREE.TorusKnotGeometry(0.36, 0.12, 120, 16), new THREE.OctahedronGeometry(0.55, 0),
    new THREE.ConeGeometry(0.42, 0.85, 40, 1), new THREE.BoxGeometry(0.66, 0.66, 0.66), new THREE.TorusGeometry(0.55, 0.06, 16, 80),
    new THREE.DodecahedronGeometry(0.5, 0)
  ];
  const radii = [0.62, 0.8, 0.7, 0.42, 0.52, 0.55, 0.55, 0.55, 0.55, 0.57, 0.6, 0.5];
  const faceted = new Set([5, 7, 11]);
  const makeMat = (hex, chrome, extra = {}) => new THREE.MeshPhysicalMaterial({ color: hex, roughness: chrome ? 0.1 : 0.22, metalness: chrome ? 1 : 0.02, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.15, ...extra });
  const materials = PALETTES.light.shapes.map((hex, i) => makeMat(hex, i === 4));
  // Extra finishes: a pearly iridescent light, and flat-shaded gems in the accent and highlight.
  materials.push(
    makeMat('#ffffff', false, { iridescence: 1, iridescenceIOR: 1.4, roughness: 0.15 }),
    makeMat('#1a2ffb', false, { flatShading: true, roughness: 0.18 }),
    makeMat('#c1ff00', false, { flatShading: true, roughness: 0.2 })
  );
  const group = new THREE.Group();
  scene.add(group);
  const count = innerWidth < 700 ? 18 : 34;
  const MAX_BODIES = innerWidth < 700 ? 26 : 48;
  const bodies = [];
  const pickMaterial = (g, i) => (faceted.has(g) ? materials[9 + (i % 2)] : materials[(i * 5 + 1) % materials.length]);
  /** Add one shape. With `at`, it appears there (double-click); otherwise at a random anchor. */
  const addBody = (i, at = null) => {
    const g = at ? Math.floor(Math.random() * geometries.length) : i % geometries.length;
    const mesh = new THREE.Mesh(geometries[g], pickMaterial(g, i));
    const s = 0.55 + Math.random() * 0.5;
    mesh.scale.setScalar(at ? 0.01 : s);
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    group.add(mesh);
    // Each shape drifts around its own anchor (spread over the whole view) on a slow Lissajous path.
    const anchor = new THREE.Vector3((Math.random() * 2 - 1) * 0.9, (Math.random() * 2 - 1) * 0.85, -1.5 - Math.random() * 4.5);
    const body = {
      mesh, r: radii[g] * s, size: s, grow: at ? 0 : 1, v: new THREE.Vector3(), anchor, spawned: Boolean(at),
      fx: 0.03 + Math.random() * 0.05, fy: 0.025 + Math.random() * 0.05, px: Math.random() * 6.28, py: Math.random() * 6.28,
      spin: new THREE.Vector3((Math.random() - 0.5) * 0.008, (Math.random() - 0.5) * 0.008, (Math.random() - 0.5) * 0.008)
    };
    if (at) {
      anchor.z = -1.2 - Math.random() * 1.5;
      mesh.position.set(at.x, at.y, anchor.z);
      body.v.set((Math.random() - 0.5) * 2, 2 + Math.random() * 2, 0);
    }
    bodies.push(body);
    return body;
  };
  for (let i = 0; i < count; i += 1) addBody(i);

  /* ------------------------------ Ribbons ----------------------------- */
  const ribbons = PALETTES.light.ribbons.map((hex, r) => {
    const segments = 180;
    const geo = new THREE.PlaneGeometry(1, 1, segments, 1);
    const mat = new THREE.MeshPhysicalMaterial({ color: hex, side: THREE.DoubleSide, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.15, iridescence: 0.5, iridescenceIOR: 1.3 });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);
    mesh.position.z = -2.5; // behind the page content, so it reads as background
    return { mesh, geo, segments, phase: r * 2.1, tilt: (r - 1) * 0.9, width: 0.11 + r * 0.035 };
  });
  const pos = new THREE.Vector3(), next = new THREE.Vector3(), tangent = new THREE.Vector3(), normal = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1);
  const ribbonPoint = (t, time, rb, out) => {
    const a = t * Math.PI * 2;
    return out.set(
      Math.cos(a) * 5.6 + Math.sin(a * 2 + time * 0.3 + rb.phase) * 0.8,
      Math.sin(a * 2 + rb.phase) * 1.7 + Math.cos(time * 0.25 + a) * 0.4 + rb.tilt * 0.6,
      Math.sin(a) * 2.6 + Math.cos(a * 3 + time * 0.2) * 0.6
    );
  };
  const updateRibbon = (rb, time) => {
    const attr = rb.geo.attributes.position;
    const n = rb.segments + 1;
    for (let i = 0; i < n; i += 1) {
      const t = i / rb.segments * 0.92 + time * 0.012 + rb.phase * 0.1;
      ribbonPoint(t, time, rb, pos);
      ribbonPoint(t + 0.002, time, rb, next);
      tangent.subVectors(next, pos).normalize();
      normal.crossVectors(tangent, up).normalize().applyAxisAngle(tangent, Math.sin(t * 9 + time * 0.6) * 0.9);
      const w = rb.width * Math.sin(Math.PI * i / rb.segments);
      attr.setXYZ(i, pos.x + normal.x * w, pos.y + normal.y * w, pos.z + normal.z * w);
      attr.setXYZ(i + n, pos.x - normal.x * w, pos.y - normal.y * w, pos.z - normal.z * w);
    }
    attr.needsUpdate = true;
    rb.geo.computeVertexNormals();
  };

  /* --------------------------- Ripple targets -------------------------- */
  const halfFloat = isWebGL2 || renderer.extensions.has('OES_texture_half_float');
  const rippleOn = halfFloat && !reducedMotion();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const postScene = new THREE.Scene();
  postScene.add(quad);
  const postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  let sceneRT, simA, simB, simMat, compMat;
  // Linear filtering at half resolution keeps the ripple smooth (no visible cells). The
  // simulation samples exactly at cell centres, so filtering does not destabilise it.
  const simOpts = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
  if (rippleOn) {
    sceneRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: isWebGL2 ? 4 : 0 });
    simA = new THREE.WebGLRenderTarget(1, 1, simOpts);
    simB = new THREE.WebGLRenderTarget(1, 1, simOpts);
    simMat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: RIPPLE_SIM, blending: THREE.NoBlending, depthTest: false, depthWrite: false, uniforms: { uState: { value: null }, uTexel: { value: new THREE.Vector2() }, uPointer: { value: new THREE.Vector2(-1, -1) }, uForce: { value: 0 }, uAspect: { value: 1 } } });
    compMat = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN_VERT, fragmentShader: COMPOSITE, blending: THREE.NoBlending, depthTest: false, depthWrite: false, uniforms: { uScene: { value: null }, uRipple: { value: null }, uTexel: { value: new THREE.Vector2() }, uStrength: { value: 0.06 }, uExposure: { value: 1.05 } } });
  } else {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
  }

  /* ------------------------------ Layout ------------------------------ */
  let layoutName = 'auth';
  const target = { x: 0, y: 0, s: 1 };
  const current = { x: 0, y: 0, s: 1, init: false };
  let halfW = 1, halfH = 1, w = 1, h = 1;
  const applyLayout = () => {
    const set = (w / h < 0.9 ? LAYOUTS.tall : LAYOUTS.wide)[layoutName] || LAYOUTS.wide.page;
    target.x = set.x * halfW; target.y = set.y * halfH; target.s = set.s;
    if (!current.init) { Object.assign(current, target, { init: true }); }
  };
  const resize = () => {
    w = innerWidth; h = innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
    halfW = halfH * camera.aspect;
    if (rippleOn) {
      sceneRT.setSize(Math.floor(w * dpr), Math.floor(h * dpr));
      const scale = Math.min(0.5, 1280 / Math.max(w, h)); // half resolution, capped for big screens
      const sw = Math.max(128, Math.floor(w * scale)), sh = Math.max(128, Math.floor(h * scale));
      simA.setSize(sw, sh); simB.setSize(sw, sh);
      simMat.uniforms.uTexel.value.set(1 / sw, 1 / sh);
      simMat.uniforms.uAspect.value = w / h;
      compMat.uniforms.uTexel.value.set(1 / sw, 1 / sh);
    }
    applyLayout();
  };
  resize();
  addEventListener('resize', resize);

  /* ----------------------------- Pointer ------------------------------ */
  const pointer = new THREE.Vector2(9, 9);
  const pointerUv = new THREE.Vector2(-1, -1);
  const lastUv = new THREE.Vector2(-1, -1);
  let speed = 0, pointerActive = false;
  const pointerWorld = new THREE.Vector3(99, 99, 0);
  const raycaster = new THREE.Raycaster();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const onMove = e => {
    pointer.set((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1);
    pointerUv.set(e.clientX / w, 1 - e.clientY / h);
    pointerActive = true;
  };
  addEventListener('pointermove', onMove, { passive: true });
  document.addEventListener('pointerleave', () => { pointerActive = false; });

  /* Grab, throw, splash and spawn. Only on empty page space, never on controls or text. */
  const BUSY = 'a, button, input, textarea, select, label, summary, [contenteditable], [role="button"], .card, .play-card, .modal, .modal-backdrop, .dock, .tabbar, .ai-widget, .atlas, .topbar, form, table, .list-item, .chip, .toast, p, h1, h2, h3, h4, li, img, video, canvas:not(#bg3d)';
  const emptySpace = target => !(target instanceof Element) || !target.closest(BUSY);
  const ndc = new THREE.Vector2();
  const hitBody = e => {
    ndc.set((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(bodies.map(b => b.mesh), false);
    return hits.length ? bodies.find(b => b.mesh === hits[0].object) : null;
  };
  let grabbed = null, splash = 0, splashUv = new THREE.Vector2(-1, -1), lastGrab = new THREE.Vector3(), grabVel = new THREE.Vector3();
  const grabPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const grabPoint = new THREE.Vector3();
  const pointToWorld = (e, z, out) => {
    ndc.set((e.clientX / w) * 2 - 1, -(e.clientY / h) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    grabPlane.constant = -(z + group.position.z);
    if (!raycaster.ray.intersectPlane(grabPlane, out)) return null;
    return out.sub(group.position);
  };
  let hoverRaf = 0;
  addEventListener('pointermove', e => {
    if (grabbed) { pointToWorld(e, grabbed.mesh.position.z, grabPoint); return; }
    if (hoverRaf || e.pointerType === 'touch') return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      document.documentElement.classList.toggle('bg-can-grab', emptySpace(e.target) && Boolean(hitBody(e)));
    });
  }, { passive: true });
  addEventListener('pointerdown', e => {
    if (e.button !== 0 || !emptySpace(e.target) || reducedMotion()) return;
    const b = hitBody(e);
    if (!b) return;
    grabbed = b;
    pointToWorld(e, b.mesh.position.z, grabPoint);
    lastGrab.copy(b.mesh.position);
    document.documentElement.classList.add('bg-grabbing');
    e.preventDefault();
  });
  const release = e => {
    if (!grabbed) return;
    const b = grabbed;
    grabbed = null;
    document.documentElement.classList.remove('bg-grabbing');
    // Keep the throw: velocity from the last frames of the drag, capped.
    b.v.copy(grabVel).clampLength(0, 14);
    b.spin.set((Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.06, (Math.random() - 0.5) * 0.04);
    // It settles where it was thrown instead of springing back.
    const depthScale = (camera.position.z - b.anchor.z) / camera.position.z;
    const land = b.mesh.position.clone().addScaledVector(b.v, 0.35);
    b.anchor.x = Math.max(-0.95, Math.min(0.95, land.x / (halfW * depthScale)));
    b.anchor.y = Math.max(-0.9, Math.min(0.9, land.y / (halfH * depthScale)));
    if (e) { splashUv.set(e.clientX / w, 1 - e.clientY / h); splash = 0.55; }
  };
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  addEventListener('click', e => {
    if (!emptySpace(e.target) || e.button !== 0) return;
    splashUv.set(e.clientX / w, 1 - e.clientY / h);
    splash = Math.max(splash, 0.7);
  });
  addEventListener('dblclick', e => {
    if (!emptySpace(e.target) || reducedMotion()) return;
    const at = pointToWorld(e, -2, new THREE.Vector3());
    if (!at) return;
    // Keep the field tidy: the oldest dropped-in shape makes room for the new one.
    if (bodies.length >= MAX_BODIES) {
      const old = bodies.findIndex(b => b.spawned && b !== grabbed);
      if (old >= 0) { group.remove(bodies[old].mesh); bodies.splice(old, 1); } else return;
    }
    addBody(bodies.length, at);
    splashUv.set(e.clientX / w, 1 - e.clientY / h);
    splash = 1;
  });

  /* ---------------------------- Simulation ---------------------------- */
  const tmp = new THREE.Vector3();
  const centre = new THREE.Vector3();
  let simTime = 0;
  const step = dt => {
    simTime += dt;
    raycaster.setFromCamera(pointer, camera);
    if (pointerActive && raycaster.ray.intersectPlane(plane, pointerWorld)) pointerWorld.sub(group.position);
    else pointerWorld.set(99, 99, 0);
    if (grabbed) {
      // Follow the pointer tightly and remember the motion for the throw.
      tmp.subVectors(grabPoint, grabbed.mesh.position);
      grabbed.v.copy(tmp).multiplyScalar(18);
      grabVel.subVectors(grabbed.mesh.position, lastGrab).divideScalar(Math.max(dt, 1 / 120));
      lastGrab.copy(grabbed.mesh.position);
    }
    for (const b of bodies) {
      if (b.grow < 1) { b.grow = Math.min(1, b.grow + dt * 2.2); const k = 1 - Math.pow(1 - b.grow, 3); b.mesh.scale.setScalar(Math.max(0.01, b.size * k)); }
      if (b === grabbed) continue;
      // Where this shape wants to be right now (the view's half-size scales with depth).
      const depthScale = (camera.position.z - b.anchor.z) / camera.position.z;
      const tx = (b.anchor.x + Math.sin(simTime * b.fx + b.px) * 0.32) * halfW * depthScale;
      const ty = (b.anchor.y + Math.cos(simTime * b.fy + b.py) * 0.3) * halfH * depthScale;
      tmp.set(tx - b.mesh.position.x, ty - b.mesh.position.y, b.anchor.z - b.mesh.position.z).multiplyScalar(0.35 * dt);
      b.v.add(tmp);
      // Part around the cursor (measured on screen, ignoring depth).
      const dx = b.mesh.position.x - pointerWorld.x, dy = b.mesh.position.y - pointerWorld.y;
      const d = Math.hypot(dx, dy);
      if (d < 2.4 && d > 0.0001) { const k = (2.4 - d) * 16 * dt / d; b.v.x += dx * k; b.v.y += dy * k; }
    }
    for (let i = 0; i < bodies.length; i += 1) {
      for (let j = i + 1; j < bodies.length; j += 1) {
        const a = bodies[i], c = bodies[j];
        tmp.subVectors(a.mesh.position, c.mesh.position);
        const dist = tmp.length() || 0.0001;
        const min = a.r + c.r;
        if (dist < min) {
          tmp.multiplyScalar(((min - dist) * 0.5) / dist);
          a.mesh.position.add(tmp); c.mesh.position.sub(tmp);
          a.v.addScaledVector(tmp, 3); c.v.addScaledVector(tmp, -3);
        }
      }
    }
    for (const b of bodies) {
      b.v.multiplyScalar(Math.pow(b === grabbed ? 0.6 : 0.2, dt));
      b.spin.multiplyScalar(Math.pow(0.5, dt)).clampLength(0.002, 1);
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.spin.x + b.v.y * dt * 0.6;
      b.mesh.rotation.y += b.spin.y + b.v.x * dt * 0.6;
      b.mesh.rotation.z += b.spin.z;
    }
  };

  const render = () => {
    if (!rippleOn) { renderer.setRenderTarget(null); renderer.render(scene, camera); return; }
    // 1. advance the ripple field; drops are added along the cursor's path
    const moved = lastUv.x < 0 ? 0 : pointerUv.distanceTo(lastUv);
    speed = Math.min(1, speed * 0.85 + moved * 18);
    lastUv.copy(pointerUv);
    simMat.uniforms.uState.value = simA.texture;
    if (splash > 0.02) {
      // A click or throw sends one strong drop through the water.
      simMat.uniforms.uPointer.value.copy(splashUv);
      simMat.uniforms.uForce.value = splash;
      splash *= 0.55;
    } else {
      simMat.uniforms.uPointer.value.copy(pointerUv);
      simMat.uniforms.uForce.value = pointerActive ? speed * 0.22 : 0;
    }
    quad.material = simMat;
    renderer.setRenderTarget(simB);
    renderer.render(postScene, postCam);
    [simA, simB] = [simB, simA];
    // 2. render the 3D scene off-screen, 3. bend it through the ripple onto the canvas
    renderer.setRenderTarget(sceneRT);
    renderer.clear();
    renderer.render(scene, camera);
    compMat.uniforms.uScene.value = sceneRT.texture;
    compMat.uniforms.uRipple.value = simA.texture;
    quad.material = compMat;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(postScene, postCam);
  };

  let raf = 0, running = false, last = performance.now();
  let firstFrame;
  const ready = new Promise(r => { firstFrame = r; });
  const frame = now => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    const time = now / 1000;
    step(dt);
    // Gentle parallax: the whole field drifts a little as the page scrolls.
    const scrollShift = (scrollY / h) * halfH * 0.35;
    group.position.set(0, scrollShift, 0);
    for (const rb of ribbons) { rb.mesh.scale.setScalar(Math.max(0.8, halfW / 5.2)); updateRibbon(rb, time); }
    render();
    firstFrame();
    if (running) raf = requestAnimationFrame(frame);
  };
  const start = () => { if (running || reducedMotion()) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); };
  const pause = () => { running = false; cancelAnimationFrame(raf); };

  // Start every shape at its anchor so the first frame is already spread out.
  for (const b of bodies) {
    const depthScale = (camera.position.z - b.anchor.z) / camera.position.z;
    b.mesh.position.set(b.anchor.x * halfW * depthScale, b.anchor.y * halfH * depthScale, b.anchor.z);
  }
  for (let i = 0; i < 90; i += 1) step(1 / 60);
  for (const rb of ribbons) { rb.mesh.scale.setScalar(Math.max(0.8, halfW / 5.2)); updateRibbon(rb, 0); }
  render();
  firstFrame();
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : start()));
  start();

  return {
    ready,
    setLayout() { /* shapes now roam the whole screen on every page */ },
    /** Read-only numbers for checks and debugging. */
    stats() { return { shapes: bodies.length, grabbing: Boolean(grabbed), ripple: rippleOn }; },
    /** Recolour for a colour scheme: mostly light shapes, the accent, ink, chrome and a highlight. */
    setColors({ accent, highlight, ink, light }) {
      const shapes = [light, light, accent, ink, '#c9ccd8', light, accent, highlight];
      materials.forEach((m, i) => m.color.set(shapes[i] || [light, accent, highlight][i - 8] || light));
      [accent, ink, highlight].forEach((c, i) => ribbons[i] && ribbons[i].mesh.material.color.set(c));
      if (!running) render();
    }
  };
}
