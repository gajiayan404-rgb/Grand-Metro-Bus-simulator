import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { getSurfaceHeight } from './elevation';

export interface StreetLampPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface StreetLightSystemRefs {
  group: THREE.Group;
  update: (
    dt: number,
    elapsedSec: number,
    nightFactor: number,
    wetness?: number,
    focusX?: number,
    focusZ?: number
  ) => void;
}

export interface VolumetricShaftOptions {
  colorTop?: THREE.ColorRepresentation;
  colorBottom?: THREE.ColorRepresentation;
  baseOpacity?: number;
  rainOpacityBoost?: number;
  fresnelPower?: number;
  nearFadeStart?: number;
  nearFadeEnd?: number;
  farFadeStart?: number;
  farFadeEnd?: number;
  groundFadeDry?: number;
  groundFadeWet?: number;
  steepSuppression?: number;
  heightFalloffPower?: number;
}

// Actual rectangular LED lens center & dimensions extracted from highway.blend emitterGeo:
// X in [-0.175, 0.175], Y = 8.256, Z in [2.365, 3.093]
const COBRA_EMITTER_LOCAL = {
  x: 0.0,
  y: 8.256,
  z: 2.729,
};

const VOLUMETRIC_SHAFT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;

    #ifdef USE_INSTANCING
      mat3 instMat3 = mat3(instanceMatrix);
      vec3 instScaleSq = vec3(
        dot(instMat3[0], instMat3[0]),
        dot(instMat3[1], instMat3[1]),
        dot(instMat3[2], instMat3[2])
      );
      vec3 localNorm = instMat3 * (normal / max(instScaleSq, vec3(0.00001)));
      vec4 instPos = instanceMatrix * vec4(position, 1.0);
    #else
      vec3 localNorm = normal;
      vec4 instPos = vec4(position, 1.0);
    #endif

    vec4 worldPos = modelMatrix * instPos;
    vec4 mvPos = viewMatrix * worldPos;

    vWorldPos = worldPos.xyz;
    vViewPos = mvPos.xyz;

    vec3 worldNorm = mat3(modelMatrix) * localNorm;
    vViewNormal = normalize((viewMatrix * vec4(worldNorm, 0.0)).xyz);

    gl_Position = projectionMatrix * mvPos;
  }
`;

const VOLUMETRIC_SHAFT_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform float uWetness;
  uniform float uTime;
  uniform float uBaseOpacity;
  uniform float uRainBoost;
  uniform float uFresnelPower;
  uniform float uNearFadeStart;
  uniform float uNearFadeEnd;
  uniform float uFarFadeStart;
  uniform float uFarFadeEnd;
  uniform float uGroundFadeDry;
  uniform float uGroundFadeWet;
  uniform float uSteepSuppression;
  uniform float uHeightFalloffPower;
  uniform vec3 uColorTop;
  uniform vec3 uColorBottom;

  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewPos;
  varying vec3 vWorldPos;

  void main() {
    if (uIntensity <= 0.004) discard;

    vec3 N = normalize(vViewNormal);
    vec3 V = normalize(-vViewPos);

    // Smooth Fresnel edge falloff removes all geometric cone/cylinder silhouette edges
    float ndotv = clamp(abs(dot(N, V)), 0.0, 1.0);
    float silhouetteFade = pow(ndotv, uFresnelPower);

    // Softly open right beneath the lens aperture & dissolve smoothly above pavement
    float topSoft = smoothstep(1.0, 0.89, vUv.y);
    float groundCut = mix(uGroundFadeDry, uGroundFadeWet, uWetness);
    float groundFeather = smoothstep(0.0, groundCut, vUv.y);

    // Inverse-square inspired vertical scatter density: richest near the bulb, ethereal below
    float verticalScatter = pow(clamp(vUv.y, 0.0, 1.0), uHeightFalloffPower);

    // Damp steep top-down ring intensity when viewed from drone/aerial camera
    vec3 worldViewDir = normalize(cameraPosition - vWorldPos);
    float steepMask = 1.0 - smoothstep(0.55, 0.92, abs(worldViewDir.y)) * uSteepSuppression;

    // Gentle distance fade near windshield/camera & distant city horizon LOD
    float camDist = length(vViewPos);
    float nearFade = smoothstep(uNearFadeStart, uNearFadeEnd, camDist);
    float farFade = 1.0 - smoothstep(uFarFadeStart, uFarFadeEnd, camDist);

    // Subtle air moisture / atmospheric shimmer so scatter feels organic, not flat
    float mist = 0.87 + 0.13 * sin(vWorldPos.x * 1.15 + uTime * 0.42) * cos(vWorldPos.z * 1.15 - uTime * 0.31);

    float density = mix(uBaseOpacity, uBaseOpacity * (1.0 + uRainBoost), uWetness);
    float alpha = density * uIntensity * silhouetteFade * topSoft * groundFeather * verticalScatter * steepMask * nearFade * farFade * mist;

    if (alpha <= 0.002) discard;

    vec3 col = mix(uColorBottom, uColorTop, pow(clamp(vUv.y, 0.0, 1.0), 1.35));
    gl_FragColor = vec4(col, alpha);
  }
`;

const LAMP_CORONA_VERT = /* glsl */ `
  uniform float uIntensity;
  uniform float uWetness;
  uniform float uBaseScale;
  varying vec2 vUv;
  varying float vDistFade;

  void main() {
    vUv = uv;

    #ifdef USE_INSTANCING
      vec4 centerWorld = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    #else
      vec4 centerWorld = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    #endif

    // Subtle distance-reactive scale so far city lights remain crisp light points
    float camDist = length(cameraPosition - centerWorld.xyz);
    vDistFade = smoothstep(0.6, 2.0, camDist) * (1.0 - smoothstep(260.0, 520.0, camDist));

    float haloScale = uBaseScale * mix(0.45, 1.0, uIntensity) * (1.0 + uWetness * 0.48) * mix(0.85, 1.35, clamp(camDist / 120.0, 0.0, 1.0));

    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 worldPos = centerWorld.xyz + (camRight * position.x + camUp * position.y) * haloScale;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const LAMP_CORONA_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform float uWetness;
  varying vec2 vUv;
  varying float vDistFade;

  void main() {
    if (uIntensity <= 0.01) discard;

    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    if (r >= 1.0) discard;

    // Guaranteed smooth edge extinction well inside quad boundary
    float edgeMask = 1.0 - smoothstep(0.42, 0.98, r);

    // Multi-tier physical Mie atmospheric glow + warm-white diode hotspot
    float core = exp(-r * r * 36.0);
    float innerHalo = exp(-r * 5.2) * 0.55;
    float outerMist = exp(-r * 2.25) * (0.16 + uWetness * 0.22);

    // Delicate anamorphic optical streak along horizontal camera axis
    float anamorphic = exp(-abs(p.x) * 3.4) * exp(-abs(p.y) * 22.0) * (0.20 + uWetness * 0.14);

    float energy = (core * 0.85 + innerHalo + outerMist + anamorphic) * edgeMask * uIntensity * vDistFade;
    if (energy <= 0.003) discard;

    vec3 hotCol = vec3(1.0, 0.97, 0.88);
    vec3 warmCol = vec3(1.0, 0.72, 0.30);
    vec3 col = mix(warmCol, hotCol, clamp(core * 1.15 + innerHalo * 0.35, 0.0, 1.0));

    gl_FragColor = vec4(col, clamp(energy, 0.0, 1.0));
  }
`;

const GROUND_POOL_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vLampHeadWorld;

  void main() {
    vUv = uv;

    #ifdef USE_INSTANCING
      vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vec4 headWorld = modelMatrix * instanceMatrix * vec4(0.0, 8.20, 0.0, 1.0);
    #else
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vec4 headWorld = modelMatrix * vec4(0.0, 8.20, 0.0, 1.0);
    #endif

    vWorldPos = worldPos.xyz;
    vLampHeadWorld = headWorld.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GROUND_POOL_FRAG = /* glsl */ `
  uniform float uIntensity;
  uniform float uWetness;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vLampHeadWorld;

  void main() {
    if (uIntensity <= 0.01) discard;

    // vUv.y = 0 maps to local +Z (across road center); vUv.y = 1 maps to local -Z (toward pole/sidewalk)
    vec2 centered = (vUv - 0.5) * 2.0;

    // Asymmetric cobra IES optics: wider throw into roadway (+Z / vUv.y < 0.5), tighter spill behind pole
    float zNorm = centered.y; // -1 = toward road center, +1 = behind pole
    float zScaled = zNorm < 0.0 ? zNorm * 0.88 : zNorm * 1.32;
    float xScaled = centered.x * 1.02;

    float radial = length(vec2(xScaled, zScaled));
    if (radial >= 1.0) discard;

    float edgeFade = 1.0 - smoothstep(0.55, 0.99, radial);
    float d2 = radial * radial;

    // Inverse-square floor pool falloff
    float poolGlow = (exp(-d2 * 4.4) * 0.72 + exp(-d2 * 1.55) * 0.28) * edgeFade;

    // Wet-road specular sheen & asphalt puddle reflection toward camera
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(vLampHeadWorld - vWorldPos);
    vec3 H = normalize(L + V);
    vec3 tarmacN = normalize(vec3(
      sin(vWorldPos.x * 13.7 + vWorldPos.z * 3.1) * 0.032,
      1.0,
      cos(vWorldPos.z * 13.3 - vWorldPos.x * 2.9) * 0.032
    ));
    float puddle = smoothstep(0.18, 0.82, 0.5 + 0.5 * sin(vWorldPos.x * 0.34) * cos(vWorldPos.z * 0.41));
    float specPower = mix(22.0, 56.0, puddle);
    float wetSpec = pow(max(dot(tarmacN, H), 0.0), specPower) * uWetness * exp(-d2 * 2.1) * edgeFade;

    float diffuseWeight = mix(0.28, 0.21, uWetness) * poolGlow;
    float specWeight = wetSpec * mix(0.45, 0.95, puddle);
    float rawWeight = diffuseWeight + specWeight;

    float camDist = length(cameraPosition - vWorldPos);
    float distAtten = 1.0 - smoothstep(200.0, 400.0, camDist);
    float totalEnergy = rawWeight * uIntensity * distAtten;

    if (totalEnergy <= 0.002) discard;

    vec3 warmPoolCol = mix(vec3(0.95, 0.58, 0.20), vec3(1.0, 0.88, 0.66), exp(-d2 * 3.2));
    vec3 wetGlintCol = vec3(1.0, 0.93, 0.78);
    vec3 finalCol = (warmPoolCol * diffuseWeight + wetGlintCol * specWeight) / max(rawWeight, 0.0001);

    gl_FragColor = vec4(finalCol, clamp(totalEnergy, 0.0, 1.0));
  }
`;

export function createVolumetricShaftMaterial(
  opts: VolumetricShaftOptions = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0.0 },
      uWetness: { value: 0.0 },
      uTime: { value: 0.0 },
      uBaseOpacity: { value: opts.baseOpacity ?? 0.12 },
      uRainBoost: { value: opts.rainOpacityBoost ?? 0.85 },
      uFresnelPower: { value: opts.fresnelPower ?? 2.8 },
      uNearFadeStart: { value: opts.nearFadeStart ?? 2.8 },
      uNearFadeEnd: { value: opts.nearFadeEnd ?? 8.5 },
      uFarFadeStart: { value: opts.farFadeStart ?? 165.0 },
      uFarFadeEnd: { value: opts.farFadeEnd ?? 360.0 },
      uGroundFadeDry: { value: opts.groundFadeDry ?? 0.42 },
      uGroundFadeWet: { value: opts.groundFadeWet ?? 0.15 },
      uSteepSuppression: { value: opts.steepSuppression ?? 0.72 },
      uHeightFalloffPower: { value: opts.heightFalloffPower ?? 1.7 },
      uColorTop: { value: new THREE.Color(opts.colorTop ?? '#fff2d2') },
      uColorBottom: { value: new THREE.Color(opts.colorBottom ?? '#ffbe66') },
    },
    vertexShader: VOLUMETRIC_SHAFT_VERT,
    fragmentShader: VOLUMETRIC_SHAFT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    toneMapped: true,
  });
}

export function createLampCoronaMaterial(baseScale = 2.45): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0.0 },
      uWetness: { value: 0.0 },
      uBaseScale: { value: baseScale },
    },
    vertexShader: LAMP_CORONA_VERT,
    fragmentShader: LAMP_CORONA_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: true,
  });
}

function createCobraLedArrayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 128, 64);

  // Subtle recessed bezel frame
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, 122, 58);

  // 2x5 high-CRI SMD optic cells inside cobra diffuser
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 5; col++) {
      const cx = 18 + col * 23;
      const cy = 20 + row * 24;
      const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, 9);
      g.addColorStop(0, '#fffef7');
      g.addColorStop(0.55, '#ffe6aa');
      g.addColorStop(1, 'rgba(255, 196, 90, 0.18)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, 9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function assignPlanarEmitterUVs(geo: THREE.BufferGeometry): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const spanX = Math.max(0.01, bb.max.x - bb.min.x);
  const spanZ = Math.max(0.01, bb.max.z - bb.min.z);
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uvs[i * 2] = (pos.getZ(i) - bb.min.z) / spanZ;
    uvs[i * 2 + 1] = (pos.getX(i) - bb.min.x) / spanX;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

interface ResolvedLampNode {
  x: number;
  y: number;
  z: number;
  yaw: number;
  emitX: number;
  emitY: number;
  emitZ: number;
  groundY: number;
  inwardX: number;
  inwardZ: number;
}

function createLightweightHighwayLightGeometries(): {
  poleGeo: THREE.BufferGeometry;
  emitterGeo: THREE.BufferGeometry;
} {
  // Sculpted galvanized steel cobra-head highway lamp (~144 tris vs 4,462 tris raw export)
  // Matches exact height (y=8.256) and cobra overhang (z=2.729) of COBRA_EMITTER_LOCAL.
  const normalizePart = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const out = g.index ? g.toNonIndexed() : g;
    if (!out.attributes.normal) out.computeVertexNormals();
    if (!out.attributes.uv) {
      const count = out.attributes.position.count;
      out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return out;
  };

  const parts: THREE.BufferGeometry[] = [];

  // Cast steel base flange collar & stepped pedestal skirt
  const basePlate = new THREE.BoxGeometry(0.56, 0.08, 0.56);
  basePlate.translate(0, 0.04, 0);
  parts.push(normalizePart(basePlate));

  const pedestal = new THREE.CylinderGeometry(0.15, 0.23, 0.62, 8);
  pedestal.translate(0, 0.35, 0);
  parts.push(normalizePart(pedestal));

  // Tapered octagonal mast column rising smoothly to curved arm neck
  const shaft = new THREE.CylinderGeometry(0.085, 0.145, 7.15, 8);
  shaft.translate(0, 4.22, 0);
  parts.push(normalizePart(shaft));

  // 3-segment swept cantilever mast arm curving out to z = 2.48
  const armPts: Array<[number, number, number, number, number]> = [
    [0.14, 7.62, 0.0, 0.92, 0.52],
    [0.54, 7.98, 0.58, 1.05, 1.18],
    [0.98, 8.26, 1.38, 1.02, 1.44],
  ];
  for (const [lenOff, py, pz, segLen, tiltX] of armPts) {
    const seg = new THREE.CylinderGeometry(0.055, 0.068, segLen, 6);
    seg.rotateX(tiltX);
    seg.translate(0, py + (lenOff * 0.0), pz);
    parts.push(normalizePart(seg));
  }

  // Streamlined aerodynamic cobra-head luminaire body (housing around emitter at z=2.729)
  const housing = new THREE.BoxGeometry(0.46, 0.16, 0.96);
  housing.translate(0, 8.37, 2.66);
  parts.push(normalizePart(housing));

  const hoodCap = new THREE.BoxGeometry(0.38, 0.07, 0.66);
  hoodCap.translate(0, 8.47, 2.68);
  parts.push(normalizePart(hoodCap));

  const poleGeo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();

  // Rectangular recessed LED diffuser lens facing downward (-Y) at y=8.256, z=2.729
  const emitterGeo = new THREE.PlaneGeometry(0.35, 0.72);
  emitterGeo.rotateX(Math.PI / 2);
  emitterGeo.translate(0, 8.256, 2.729);

  return { poleGeo, emitterGeo };
}

export function createHighwayStreetLightSystem(
  lampPositions: StreetLampPlacement[]
): StreetLightSystemRefs {
  const group = new THREE.Group();
  const lampCount = lampPositions.length;

  const { poleGeo: hwPoleGeo, emitterGeo: hwEmitterGeo } = createLightweightHighwayLightGeometries();
  assignPlanarEmitterUVs(hwEmitterGeo);

  // 1. Galvanized Steel Cobra Poles (Realistic PBR metalness & sky/headlight reflections)
  const hwPoleMat = new THREE.MeshStandardMaterial({
    color: '#5a6678',
    metalness: 0.82,
    roughness: 0.28,
    envMapIntensity: 1.75,
  });
  const lampPoleInst = new THREE.InstancedMesh(hwPoleGeo, hwPoleMat, lampCount);
  lampPoleInst.castShadow = true;
  lampPoleInst.receiveShadow = true;

  // 2. High-CRI Multi-Diode Cobra Lens Array
  const ledTex = createCobraLedArrayTexture();
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: '#d8dee9',
    map: ledTex,
    emissive: new THREE.Color('#ffd380'),
    emissiveMap: ledTex,
    emissiveIntensity: 0.06,
    roughness: 0.16,
    metalness: 0.15,
  });
  const lampBulbInst = new THREE.InstancedMesh(hwEmitterGeo, lampBulbMat, lampCount);

  // 3. Camera-Facing Soft Mie Atmospheric Lens Corona (No square quads, scales with night + mist)
  const lampHaloMat = createLampCoronaMaterial(2.45);
  const lampHaloInst = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1.0, 1.0),
    lampHaloMat,
    lampCount
  );

  // 4. Ultra-Soft Volumetric Fresnel Air Shaft (Zero hard triangle silhouette or bottom rim!)
  const lampConeMat = createVolumetricShaftMaterial({
    colorTop: '#fff3d4',
    colorBottom: '#ffbd62',
    baseOpacity: 0.13,
    rainOpacityBoost: 0.9,
    fresnelPower: 2.65,
    nearFadeStart: 2.6,
    nearFadeEnd: 8.2,
    farFadeStart: 155.0,
    farFadeEnd: 340.0,
    groundFadeDry: 0.44,
    groundFadeWet: 0.16,
    steepSuppression: 0.75,
    heightFalloffPower: 1.8,
  });
  const baseConeHeight = 8.2;
  const lampConeGeo = new THREE.CylinderGeometry(0.32, 3.45, baseConeHeight, 32, 8, true);
  const lampConeInst = new THREE.InstancedMesh(lampConeGeo, lampConeMat, lampCount);

  // 5. Asymmetric Roadway Illumination Pool & Rain-Slicked Asphalt Specular Glint
  const lampPoolMat = new THREE.ShaderMaterial({
    uniforms: {
      uIntensity: { value: 0.0 },
      uWetness: { value: 0.0 },
    },
    vertexShader: GROUND_POOL_VERT,
    fragmentShader: GROUND_POOL_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    toneMapped: true,
  });
  const poolGeo = new THREE.PlaneGeometry(12.2, 12.2);
  poolGeo.rotateX(-Math.PI / 2);
  const lampPoolInst = new THREE.InstancedMesh(poolGeo, lampPoolMat, lampCount);

  // Resolve exact emitter coordinates and populate instance transforms
  const resolvedLamps: ResolvedLampNode[] = [];
  const dummy = new THREE.Object3D();

  for (let i = 0; i < lampCount; i++) {
    const lp = lampPositions[i];
    const sinY = Math.sin(lp.yaw);
    const cosY = Math.cos(lp.yaw);
    const emitX =
      lp.x + COBRA_EMITTER_LOCAL.x * cosY + COBRA_EMITTER_LOCAL.z * sinY;
    const emitZ =
      lp.z - COBRA_EMITTER_LOCAL.x * sinY + COBRA_EMITTER_LOCAL.z * cosY;
    const emitY = lp.y + COBRA_EMITTER_LOCAL.y;
    const groundY = getSurfaceHeight(emitX, emitZ);

    resolvedLamps.push({
      x: lp.x,
      y: lp.y,
      z: lp.z,
      yaw: lp.yaw,
      emitX,
      emitY,
      emitZ,
      groundY,
      inwardX: sinY,
      inwardZ: cosY,
    });

    // Pole & LED module matrices
    dummy.position.set(lp.x, lp.y, lp.z);
    dummy.rotation.set(0, lp.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoleInst.setMatrixAt(i, dummy.matrix);
    lampBulbInst.setMatrixAt(i, dummy.matrix);

    // Camera-facing Mie corona anchored at center of emitter diffuser
    dummy.position.set(emitX, emitY - 0.04, emitZ);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampHaloInst.setMatrixAt(i, dummy.matrix);

    // Soft volumetric shaft spanning smoothly from lens underside to road surface
    const spanH = Math.max(2.5, emitY - 0.02 - groundY);
    dummy.position.set(emitX, groundY + spanH * 0.5, emitZ);
    dummy.rotation.set(0, lp.yaw, 0);
    dummy.scale.set(0.95, spanH / baseConeHeight, 1.12);
    dummy.updateMatrix();
    lampConeInst.setMatrixAt(i, dummy.matrix);

    // Roadway light pool anchored flush above road height directly under cobra lens
    dummy.position.set(emitX, groundY + 0.042, emitZ);
    dummy.rotation.set(0, lp.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampPoolInst.setMatrixAt(i, dummy.matrix);
  }

  lampPoleInst.computeBoundingSphere();
  lampBulbInst.computeBoundingSphere();
  lampHaloInst.computeBoundingSphere();
  lampConeInst.computeBoundingSphere();
  lampPoolInst.computeBoundingSphere();

  group.add(lampPoleInst, lampBulbInst, lampHaloInst, lampConeInst, lampPoolInst);

  // 6. Dynamic 4-SpotLight PBR Pool illuminating bus roof, windshield, AI cars & wet road
  const DYNAMIC_POOL_SIZE = 4;
  const spotPool: THREE.SpotLight[] = [];
  for (let s = 0; s < DYNAMIC_POOL_SIZE; s++) {
    const spot = new THREE.SpotLight('#ffd692', 0, 32, 0.8, 0.92, 1.42);
    spot.castShadow = false;
    group.add(spot);
    group.add(spot.target);
    spotPool.push(spot);
  }

  // Pre-allocated slot buffers for allocation-free per-frame nearest-4 search
  const bestIndices = new Int32Array(DYNAMIC_POOL_SIZE);
  const bestDistSq = new Float64Array(DYNAMIC_POOL_SIZE);
  const maxActiveRadiusSq = 56 * 56;

  return {
    group,
    update(_dt, elapsedSec, nightFactor, wetness = 0, focusX = 0, focusZ = 0) {
      // Smooth activation starting around golden-hour dusk -> full night -> rainy boost
      const activeFactor = THREE.MathUtils.clamp(
        Math.max(nightFactor, wetness * 0.28),
        0,
        1
      );
      const showFx = activeFactor > 0.015;

      lampHaloInst.visible = showFx;
      lampConeInst.visible = showFx;
      lampPoolInst.visible = showFx;

      lampBulbMat.emissiveIntensity = THREE.MathUtils.lerp(0.06, 3.85, activeFactor);

      lampHaloMat.uniforms.uIntensity.value = activeFactor;
      lampHaloMat.uniforms.uWetness.value = wetness;

      lampConeMat.uniforms.uIntensity.value = activeFactor;
      lampConeMat.uniforms.uWetness.value = wetness;
      lampConeMat.uniforms.uTime.value = elapsedSec;

      lampPoolMat.uniforms.uIntensity.value = activeFactor;
      lampPoolMat.uniforms.uWetness.value = wetness;

      if (!showFx) {
        for (let s = 0; s < DYNAMIC_POOL_SIZE; s++) {
          spotPool[s].intensity = 0;
        }
        return;
      }

      // Track the 4 closest streetlights to the player bus / camera focus
      for (let s = 0; s < DYNAMIC_POOL_SIZE; s++) {
        bestIndices[s] = -1;
        bestDistSq[s] = maxActiveRadiusSq;
      }

      for (let i = 0; i < resolvedLamps.length; i++) {
        const l = resolvedLamps[i];
        const dx = l.emitX - focusX;
        const dz = l.emitZ - focusZ;
        const d2 = dx * dx + dz * dz;
        if (d2 >= bestDistSq[DYNAMIC_POOL_SIZE - 1]) continue;

        let insertAt = DYNAMIC_POOL_SIZE - 1;
        while (insertAt > 0 && d2 < bestDistSq[insertAt - 1]) {
          bestDistSq[insertAt] = bestDistSq[insertAt - 1];
          bestIndices[insertAt] = bestIndices[insertAt - 1];
          insertAt--;
        }
        bestDistSq[insertAt] = d2;
        bestIndices[insertAt] = i;
      }

      const rainDim = 1.0 - wetness * 0.14;
      for (let s = 0; s < DYNAMIC_POOL_SIZE; s++) {
        const idx = bestIndices[s];
        const spot = spotPool[s];
        if (idx < 0) {
          spot.intensity = 0;
          continue;
        }

        const lamp = resolvedLamps[idx];
        const dist = Math.sqrt(bestDistSq[s]);
        // Smooth distance attenuation (zero abrupt swap pop at the 56m boundary)
        const fade = 1.0 - THREE.MathUtils.smoothstep(dist, 24, 56);

        spot.position.set(lamp.emitX, lamp.emitY - 0.55, lamp.emitZ);
        spot.target.position.set(
          lamp.emitX + lamp.inwardX * 0.65,
          lamp.groundY,
          lamp.emitZ + lamp.inwardZ * 0.65
        );
        spot.target.updateMatrixWorld();
        spot.intensity = 42 * activeFactor * fade * rainDim;
      }
    },
  };
}
