import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { LedgerBalances } from '../ledger/types';
import {
  clampExploded,
  clampSpeed,
  computeStageRatios,
  goldenAnglePoint,
  type StageFinish,
  type StageMode,
} from './rtaStageMath';

export type { StageFinish, StageMode };

export interface StageConfig {
  mode: StageMode;
  finish: StageFinish;
  exploded: number;
  speed: number;
  reducedMotion: boolean;
  compact: boolean;
  theme: 'dark' | 'light' | 'classic';
}

export interface StageController {
  updateData: (balances: LedgerBalances) => void;
  updateConfig: (config: StageConfig) => void;
  resetCamera: () => void;
  dispose: () => void;
}

const PALETTE = {
  sapphire: 0x4ca9ff,
  cyan: 0x5fd0f5,
  cobalt: 0x7d9cff,
  violet: 0xb89aff,
  amber: 0xf5b841,
  copper: 0xef8f64,
  rose: 0xff7f96,
  brass: 0xe3c572,
  obsidian: 0x131d2f,
  lightBg: 0xedf2fa,
  darkBg: 0x09111f,
  classicBg: 0xf2eee4,
};

const FINISH_SPEC: Record<
  StageFinish,
  { bodyColor: number; metalness: number; roughness: number; trimColor: number; clearcoat: number; opacity: number }
> = {
  obsidian: { bodyColor: 0x182438, metalness: 0.9, roughness: 0.24, trimColor: PALETTE.brass, clearcoat: 0.55, opacity: 1 },
  sapphire: { bodyColor: 0x2a69a8, metalness: 0.25, roughness: 0.14, trimColor: PALETTE.cyan, clearcoat: 1.0, opacity: 0.9 },
  brass: { bodyColor: 0x8f6f2c, metalness: 0.94, roughness: 0.22, trimColor: PALETTE.copper, clearcoat: 0.45, opacity: 1 },
};

// Pre-allocated scratch helpers — zero garbage collection inside the frame loop.
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _color = new THREE.Color();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createHexShape(radius: number, innerRadius = 0): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  if (innerRadius > 0) {
    const hole = new THREE.Path();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = Math.cos(a) * innerRadius;
      const y = Math.sin(a) * innerRadius;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(0,0,0,0.52)');
    g.addColorStop(0.5, 'rgba(0,0,0,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Pure procedural Three.js motion graphics engine for ṚTA by KARM.
 * Zero external assets, zero DOM side-effects outside the passed mount node,
 * full GPU disposal, and software-WebGL frame pacing guard.
 */
export function mountRtaStage(
  container: HTMLElement,
  initialBalances: LedgerBalances,
  initialConfig: StageConfig,
): StageController {
  const isSoftwareGl = detectSoftwareGl();
  let config: StageConfig = { ...initialConfig };
  let ratios = computeStageRatios(initialBalances);

  const width = Math.max(container.clientWidth || 320, 1);
  const height = Math.max(container.clientHeight || 220, 1);

  const scene = new THREE.Scene();
  const bgHex =
    config.theme === 'light'
      ? PALETTE.lightBg
      : config.theme === 'classic'
        ? PALETTE.classicBg
        : PALETTE.darkBg;
  scene.background = config.compact ? null : new THREE.Color(bgHex);
  scene.fog = new THREE.FogExp2(bgHex, config.compact ? 0.045 : 0.055);

  const camera = new THREE.PerspectiveCamera(config.compact ? 38 : 36, width / height, 0.1, 80);
  const defaultCamDist = config.compact ? 6.5 : 8.2;
  camera.position.set(0.4, 0.65, defaultCamDist);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    alpha: config.compact,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height, false);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = config.compact ? 'pan-y' : 'none';
  renderer.domElement.setAttribute('aria-hidden', 'true');
  container.appendChild(renderer.domElement);

  // Mandatory procedural studio reflection map (RoomEnvironment)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  // Warm/cool balanced 3-point studio lighting (zero flat white ambient alone)
  const hemi = new THREE.HemisphereLight(0xaad0ff, 0x1b2434, 0.95);
  scene.add(hemi);

  const keyLight = new THREE.DirectionalLight(0xffe7c8, 2.35);
  keyLight.position.set(5, 6.5, 5.5);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    const d = 4.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x63b8ff, 1.35);
  rimLight.position.set(-5.5, 2.5, -4.5);
  scene.add(rimLight);

  const accentLight = new THREE.PointLight(PALETTE.violet, 1.8, 12, 1.6);
  accentLight.position.set(2.2, -1.8, 2.5);
  scene.add(accentLight);

  // Shared materials (updated smoothly when finish changes)
  const initFinish = FINISH_SPEC[config.finish];
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: initFinish.bodyColor,
    metalness: initFinish.metalness,
    roughness: initFinish.roughness,
    clearcoat: initFinish.clearcoat,
    clearcoatRoughness: 0.14,
    transparent: initFinish.opacity < 1,
    opacity: initFinish.opacity,
  });
  const trimMat = new THREE.MeshPhysicalMaterial({
    color: initFinish.trimColor,
    metalness: 0.92,
    roughness: 0.24,
    clearcoat: 0.35,
  });
  const coreGlassMat = new THREE.MeshPhysicalMaterial({
    color: PALETTE.sapphire,
    metalness: 0.12,
    roughness: 0.12,
    transmission: isSoftwareGl ? 0 : 0.72,
    transparent: true,
    opacity: isSoftwareGl ? 0.56 : 0.92,
    ior: 1.58,
    thickness: 1.1,
    clearcoat: 1.0,
    emissive: 0x163963,
    emissiveIntensity: 0.48,
  });
  const cyanMat = new THREE.MeshStandardMaterial({
    color: PALETTE.cyan,
    metalness: 0.35,
    roughness: 0.22,
    emissive: PALETTE.cyan,
    emissiveIntensity: 0.28,
  });
  const cobaltMat = new THREE.MeshStandardMaterial({
    color: PALETTE.cobalt,
    metalness: 0.42,
    roughness: 0.26,
    emissive: PALETTE.cobalt,
    emissiveIntensity: 0.22,
  });
  const violetMat = new THREE.MeshStandardMaterial({
    color: PALETTE.violet,
    metalness: 0.35,
    roughness: 0.2,
    emissive: PALETTE.violet,
    emissiveIntensity: 0.32,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: PALETTE.amber,
    metalness: 0.65,
    roughness: 0.28,
    emissive: PALETTE.amber,
    emissiveIntensity: 0.24,
  });
  const roseMat = new THREE.MeshStandardMaterial({
    color: PALETTE.rose,
    metalness: 0.45,
    roughness: 0.28,
    emissive: PALETTE.rose,
    emissiveIntensity: 0.22,
  });

  // Track disposables cleanly
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [
    bodyMat,
    trimMat,
    coreGlassMat,
    cyanMat,
    cobaltMat,
    violetMat,
    amberMat,
    roseMat,
  ];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };

  // Root group for smooth user orbit / inertia
  const root = new THREE.Group();
  scene.add(root);

  // Soft radial contact shadow plane beneath the floating sculpture
  const shadowTex = createContactShadowTexture();
  textures.push(shadowTex);
  const shadowGeo = trackGeo(new THREE.PlaneGeometry(5.6, 5.6));
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: config.compact ? 0.24 : 0.42,
  });
  materials.push(shadowMat);
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = -2.25;
  scene.add(shadowPlane);

  // ── MODE 1: CORE (Composite KARM Hexagonal Liquidity Orb) ──────────────
  const coreGroup = new THREE.Group();
  root.add(coreGroup);

  const hexFrameGeo = trackGeo(
    new THREE.ExtrudeGeometry(createHexShape(1.52, 1.24), {
      depth: 0.16,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.035,
      bevelSegments: 2,
    }),
  );
  hexFrameGeo.center();
  const hexFrame = new THREE.Mesh(hexFrameGeo, bodyMat);
  hexFrame.castShadow = !isSoftwareGl;
  coreGroup.add(hexFrame);

  const innerCoreGeo = trackGeo(new THREE.IcosahedronGeometry(0.68, 1));
  const innerCore = new THREE.Mesh(innerCoreGeo, coreGlassMat);
  coreGroup.add(innerCore);

  const nucleusGeo = trackGeo(new THREE.OctahedronGeometry(0.26, 0));
  const nucleus = new THREE.Mesh(nucleusGeo, trimMat);
  coreGroup.add(nucleus);

  const ringOuterGeo = trackGeo(new THREE.TorusGeometry(2.05, 0.022, 12, 96));
  const ringOuter = new THREE.Mesh(ringOuterGeo, cobaltMat);
  ringOuter.rotation.x = Math.PI * 0.36;
  coreGroup.add(ringOuter);

  const ringMidGeo = trackGeo(new THREE.TorusGeometry(1.66, 0.026, 12, 84));
  const ringMid = new THREE.Mesh(ringMidGeo, roseMat);
  ringMid.rotation.x = -Math.PI * 0.28;
  ringMid.rotation.z = Math.PI * 0.18;
  coreGroup.add(ringMid);

  const ringInterestGeo = trackGeo(new THREE.TorusGeometry(1.12, 0.02, 12, 64));
  const ringInterest = new THREE.Mesh(ringInterestGeo, violetMat);
  ringInterest.rotation.y = Math.PI * 0.22;
  ringInterest.rotation.x = Math.PI * 0.45;
  coreGroup.add(ringInterest);

  // Live-data-scaled liquid spheres orbiting mid ring
  const nodeGeo = trackGeo(new THREE.SphereGeometry(0.16, 18, 18));
  const cashNode = new THREE.Mesh(nodeGeo, cyanMat);
  const ucoNode = new THREE.Mesh(nodeGeo, cobaltMat);
  const axisNode = new THREE.Mesh(nodeGeo, amberMat);
  const recNodeA = new THREE.Mesh(nodeGeo, cobaltMat);
  const recNodeB = new THREE.Mesh(nodeGeo, cobaltMat);
  const payNodeA = new THREE.Mesh(nodeGeo, roseMat);
  const intNodeA = new THREE.Mesh(nodeGeo, violetMat);
  coreGroup.add(cashNode, ucoNode, axisNode, recNodeA, recNodeB, payNodeA, intNodeA);

  // ── MODE 2: HELIX (DNA Capital Flow — Outcrowd-inspired double helix) ──
  const helixGroup = new THREE.Group();
  root.add(helixGroup);

  const helixPtsA: THREE.Vector3[] = [];
  const helixPtsB: THREE.Vector3[] = [];
  const turns = 2.15;
  const segs = 48;
  const hHeight = 3.9;
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const angle = t * Math.PI * 2 * turns;
    const y = (t - 0.5) * hHeight;
    const r = 0.92 + Math.sin(t * Math.PI) * 0.26;
    helixPtsA.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
    helixPtsB.push(new THREE.Vector3(Math.cos(angle + Math.PI) * r, y, Math.sin(angle + Math.PI) * r));
  }
  const curveA = new THREE.CatmullRomCurve3(helixPtsA);
  const curveB = new THREE.CatmullRomCurve3(helixPtsB);
  const strandAGeo = trackGeo(new THREE.TubeGeometry(curveA, 72, 0.068, 12, false));
  const strandBGeo = trackGeo(new THREE.TubeGeometry(curveB, 72, 0.068, 12, false));
  helixGroup.add(new THREE.Mesh(strandAGeo, cobaltMat));
  helixGroup.add(new THREE.Mesh(strandBGeo, roseMat));

  const rungCount = 16;
  const rungGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 1, 8));
  const rungsInst = new THREE.InstancedMesh(rungGeo, trimMat, rungCount);
  const capGeo = trackGeo(new THREE.SphereGeometry(0.075, 12, 12));
  const capsInst = new THREE.InstancedMesh(capGeo, cyanMat, rungCount * 2);
  const rungPalette = [PALETTE.cyan, PALETTE.cobalt, PALETTE.violet, PALETTE.amber, PALETTE.brass, PALETTE.rose];
  for (let i = 0; i < rungCount; i++) {
    const t = (i + 0.5) / rungCount;
    const a = curveA.getPoint(t);
    const b = curveB.getPoint(t);
    const mid = _pos.copy(a).add(b).multiplyScalar(0.5);
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    _quat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    _scale.set(1, len, 1);
    _mat4.compose(mid, _quat, _scale);
    rungsInst.setMatrixAt(i, _mat4);

    _quat.identity();
    _scale.set(1, 1, 1);
    _mat4.compose(a, _quat, _scale);
    capsInst.setMatrixAt(i * 2, _mat4);
    _color.setHex(rungPalette[i % rungPalette.length]);
    capsInst.setColorAt(i * 2, _color);

    _mat4.compose(b, _quat, _scale);
    capsInst.setMatrixAt(i * 2 + 1, _mat4);
    _color.setHex(rungPalette[(i + 2) % rungPalette.length]);
    capsInst.setColorAt(i * 2 + 1, _color);
  }
  rungsInst.instanceMatrix.needsUpdate = true;
  capsInst.instanceMatrix.needsUpdate = true;
  if (capsInst.instanceColor) capsInst.instanceColor.needsUpdate = true;
  rungsInst.computeBoundingSphere();
  capsInst.computeBoundingSphere();
  helixGroup.add(rungsInst, capsInst);

  // ── MODE 3: LAYERS (Exploded Architectural Ledger Stack) ───────────────
  const layersGroup = new THREE.Group();
  root.add(layersGroup);
  const slabShape = createHexShape(1.48);
  const slabGeo = trackGeo(
    new THREE.ExtrudeGeometry(slabShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    }),
  );
  slabGeo.rotateX(Math.PI / 2);
  slabGeo.center();

  const layerMats = [bodyMat, cyanMat, cobaltMat, violetMat, roseMat];
  const layerMeshes: THREE.Mesh[] = layerMats.map((mat, i) => {
    const mesh = new THREE.Mesh(slabGeo, mat);
    mesh.scale.setScalar(1.06 - i * 0.08);
    mesh.castShadow = !isSoftwareGl;
    layersGroup.add(mesh);
    return mesh;
  });

  // Brass alignment rods connecting stacked slabs
  const rodGeo = trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 2.8, 8));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
    const rod = new THREE.Mesh(rodGeo, trimMat);
    rod.position.set(Math.cos(a) * 0.92, 0, Math.sin(a) * 0.92);
    layersGroup.add(rod);
  }

  // ── Shared Golden-Angle Instanced Particle Field (0% green) ────────────
  const particleCount = config.compact ? 140 : 280;
  const particleGeo = trackGeo(new THREE.SphereGeometry(0.024, 6, 6));
  const particleMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.72 });
  materials.push(particleMat);
  const particles = new THREE.InstancedMesh(particleGeo, particleMat, particleCount);
  const dotPalette = [PALETTE.sapphire, PALETTE.cyan, PALETTE.cobalt, PALETTE.violet, PALETTE.brass];
  for (let i = 0; i < particleCount; i++) {
    const pt = goldenAnglePoint(i, particleCount, config.compact ? 2.5 : 3.2);
    _pos.set(pt.x, pt.y, pt.z);
    _quat.identity();
    const s = 0.75 + ((i * 29) % 100) / 110;
    _scale.setScalar(s);
    _mat4.compose(_pos, _quat, _scale);
    particles.setMatrixAt(i, _mat4);
    _color.setHex(dotPalette[i % dotPalette.length]);
    particles.setColorAt(i, _color);
  }
  particles.instanceMatrix.needsUpdate = true;
  if (particles.instanceColor) particles.instanceColor.needsUpdate = true;
  particles.computeBoundingSphere();
  root.add(particles);

  // Interaction & damped kinematics state
  let targetRotY = -0.35;
  let targetRotX = 0.18;
  let curRotY = targetRotY;
  let curRotX = targetRotX;
  let targetCamZ = defaultCamDist;
  let curExploded = clampExploded(config.exploded);
  let elapsed = 0;
  let dragging = false;
  let lastPtrX = 0;
  let lastPtrY = 0;

  const onPointerDown = (e: PointerEvent) => {
    if (config.compact && e.pointerType === 'touch') return;
    dragging = true;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!dragging) {
      if (!config.reducedMotion) {
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width && rect.height) {
          const nx = (e.clientX - rect.left) / rect.width - 0.5;
          const ny = (e.clientY - rect.top) / rect.height - 0.5;
          targetRotY = -0.35 + nx * 0.65;
          targetRotX = 0.18 + ny * 0.42;
        }
      }
      return;
    }
    const dx = e.clientX - lastPtrX;
    const dy = e.clientY - lastPtrY;
    lastPtrX = e.clientX;
    lastPtrY = e.clientY;
    targetRotY += dx * 0.008;
    targetRotX = Math.max(-0.9, Math.min(0.9, targetRotX + dy * 0.007));
  };
  const onPointerUp = () => {
    dragging = false;
  };
  const onWheel = (e: WheelEvent) => {
    if (config.compact) return;
    e.preventDefault();
    targetCamZ = Math.max(4.0, Math.min(10.5, targetCamZ + e.deltaY * 0.004));
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

  const applyThemeAndFinish = () => {
    const spec = FINISH_SPEC[config.finish];
    bodyMat.color.setHex(spec.bodyColor);
    bodyMat.metalness = spec.metalness;
    bodyMat.roughness = spec.roughness;
    bodyMat.clearcoat = spec.clearcoat;
    bodyMat.transparent = spec.opacity < 1;
    bodyMat.opacity = spec.opacity;
    bodyMat.needsUpdate = true;

    trimMat.color.setHex(spec.trimColor);
    trimMat.needsUpdate = true;

    const nextBg =
      config.theme === 'light'
        ? PALETTE.lightBg
        : config.theme === 'classic'
          ? PALETTE.classicBg
          : PALETTE.darkBg;
    if (config.compact) {
      scene.background = null;
      renderer.setClearAlpha(0);
    } else {
      scene.background = new THREE.Color(nextBg);
      renderer.setClearAlpha(1);
    }
    if (scene.fog instanceof THREE.FogExp2) scene.fog.color.setHex(nextBg);
    hemi.intensity = config.theme === 'dark' ? 0.95 : 1.3;
    shadowMat.opacity = config.theme === 'dark' ? (config.compact ? 0.24 : 0.42) : 0.22;
  };

  const applyModeVisibility = () => {
    coreGroup.visible = config.mode === 'core';
    helixGroup.visible = config.mode === 'helix';
    layersGroup.visible = config.mode === 'layers';
  };

  const applyDynamicNodeScales = () => {
    cashNode.scale.setScalar(0.85 + ratios.cashRatio * 1.15);
    ucoNode.scale.setScalar(0.7 + ratios.ucoRatio * 1.0);
    axisNode.scale.setScalar(0.65 + ratios.axisRatio * 0.95);
    recNodeA.scale.setScalar(0.75 + ratios.receivableRatio * 0.9);
    recNodeB.scale.setScalar(0.62 + ratios.receivableRatio * 0.65);
    payNodeA.scale.setScalar(0.75 + ratios.payableRatio * 0.9);
    intNodeA.scale.setScalar(0.72 + ratios.interestRatio * 0.68);
  };

  applyThemeAndFinish();
  applyModeVisibility();
  applyDynamicNodeScales();

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let disposed = false;
  let frameId = 0;
  let lastNow = performance.now();

  const updateFrame = (dt: number) => {
    const motionFactor = config.reducedMotion ? 0 : clampSpeed(config.speed);
    elapsed += dt * motionFactor;

    const damp = 1 - Math.exp(-6.5 * dt);
    curRotY = THREE.MathUtils.lerp(curRotY, targetRotY, damp);
    curRotX = THREE.MathUtils.lerp(curRotX, targetRotX, damp);
    curExploded = THREE.MathUtils.damp(
      curExploded,
      config.mode === 'layers' ? clampExploded(config.exploded) : clampExploded(config.exploded) * 0.5,
      6.5,
      dt,
    );

    camera.position.z = THREE.MathUtils.damp(camera.position.z, targetCamZ, 5.5, dt);
    camera.lookAt(0, config.compact ? 0 : -0.28, 0);

    root.rotation.y = curRotY + elapsed * 0.16;
    root.rotation.x = curRotX + Math.sin(elapsed * 0.25) * 0.04;

    if (coreGroup.visible) {
      const expand = 1 + curExploded * 0.55;
      hexFrame.scale.setScalar(1 + curExploded * 0.22);
      hexFrame.rotation.z = elapsed * 0.14;
      innerCore.rotation.y = -elapsed * 0.35;
      innerCore.rotation.x = elapsed * 0.22;
      nucleus.rotation.y = elapsed * 0.6;
      ringOuter.rotation.z = elapsed * 0.22;
      ringMid.rotation.y = -elapsed * 0.3;
      ringInterest.rotation.z = elapsed * 0.38;

      ringOuter.scale.setScalar(expand);
      ringMid.scale.setScalar(1 + curExploded * 0.35);

      const aCash = elapsed * 0.55;
      cashNode.position.set(Math.cos(aCash) * 1.66 * (1 + curExploded * 0.3), Math.sin(aCash) * 0.72, Math.sin(aCash) * 1.66);
      const aUco = aCash + 2.1;
      ucoNode.position.set(Math.cos(aUco) * 1.66 * (1 + curExploded * 0.3), Math.sin(aUco) * 0.72, Math.sin(aUco) * 1.66);
      const aAxis = aCash + 4.2;
      axisNode.position.set(Math.cos(aAxis) * 1.66 * (1 + curExploded * 0.3), Math.sin(aAxis) * 0.72, Math.sin(aAxis) * 1.66);

      const aRec = -elapsed * 0.42;
      recNodeA.position.set(Math.cos(aRec) * 2.05 * expand, Math.sin(aRec * 1.4) * 0.9, Math.sin(aRec) * 2.05 * expand);
      recNodeB.position.set(Math.cos(aRec + Math.PI) * 2.05 * expand, Math.sin(aRec * 1.4 + Math.PI) * 0.9, Math.sin(aRec + Math.PI) * 2.05 * expand);

      const aPay = elapsed * 0.48 + 0.9;
      payNodeA.position.set(Math.cos(aPay) * 1.5 * expand, Math.cos(aPay) * 0.95, Math.sin(aPay) * 1.5 * expand);

      const aInt = -elapsed * 0.7;
      intNodeA.position.set(Math.cos(aInt) * 1.12, Math.sin(aInt) * 0.65, Math.sin(aInt) * 1.12);
    }

    if (helixGroup.visible) {
      helixGroup.rotation.y = elapsed * 0.32;
      const hScale = 0.84;
      helixGroup.scale.set(
        hScale * (1 + curExploded * 0.24),
        hScale * (1 + curExploded * 0.1),
        hScale * (1 + curExploded * 0.24),
      );
      helixGroup.rotation.z = ratios.balanceSkew * 0.12;
    }

    if (layersGroup.visible) {
      const gap = 0.24 + curExploded * 0.44;
      const offset = ((layerMeshes.length - 1) * gap) / 2;
      layerMeshes.forEach((mesh, i) => {
        mesh.position.y = -offset + i * gap + Math.sin(elapsed * 0.9 + i * 0.5) * 0.03;
        mesh.rotation.y = elapsed * (0.06 + i * 0.02);
      });
    }

    particles.rotation.y = -elapsed * 0.06;
    _euler.set(0, 0, 0);
    coreGlassMat.emissive.setHex(ratios.isBalanced ? 0x163963 : 0x5c3708);
  };

  function afterDraw(cb: () => void) {
    if (disposed) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync && typeof gl.deleteSync === 'function') gl.deleteSync(sync);
        return;
      }
      const state = sync && typeof gl.getSyncParameter === 'function' ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync && typeof gl.deleteSync === 'function') gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;
    updateFrame(dt);
    renderer.render(scene, camera);
    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);
  }

  // Initial synchronous frame then start paced loop
  updateFrame(0.016);
  renderer.render(scene, camera);
  if (isSoftwareGl) afterDraw(tick);
  else frameId = requestAnimationFrame(tick);

  const resizeObserver = new ResizeObserver(() => {
    if (disposed) return;
    const w = Math.max(container.clientWidth || 1, 1);
    const h = Math.max(container.clientHeight || 1, 1);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  });
  resizeObserver.observe(container);

  return {
    updateData(nextBalances) {
      ratios = computeStageRatios(nextBalances);
      applyDynamicNodeScales();
    },
    updateConfig(nextConfig) {
      config = { ...nextConfig };
      applyThemeAndFinish();
      applyModeVisibility();
    },
    resetCamera() {
      targetRotY = -0.35;
      targetRotX = 0.18;
      targetCamZ = defaultCamDist;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
