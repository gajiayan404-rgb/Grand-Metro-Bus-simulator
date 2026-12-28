import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface CitizenPrimitiveTemplate {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  depthMaterial: THREE.MeshDepthMaterial;
}

export interface CitizenArchetype {
  id: string;
  height: number;
  primitives: CitizenPrimitiveTemplate[];
}

export interface CitizenInstancedPool {
  group: THREE.Group;
  meshes: THREE.InstancedMesh[];
  animAttr: THREE.InstancedBufferAttribute;
  animArray: Float32Array;
  count: number;
  beginFrame: () => void;
  pushInstance: (
    matrix: THREE.Matrix4,
    phase: number,
    walkAmp: number,
    sitWeight: number,
    waveWeight: number
  ) => void;
  commit: () => void;
}

const CITIZEN_GLB_URL = '/models/npcs/citizens.glb';

const CITIZEN_SHADER_HELPERS = /* glsl */ `
  #ifndef USE_UV1
    attribute vec2 uv1;
  #endif
  #ifdef USE_INSTANCING
    attribute vec4 aNpcAnim;
  #endif

  vec2 npcRot2D(vec2 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
  }

  void npcDeformVertex(
    inout vec3 p,
    inout vec3 n,
    vec2 rig,
    vec4 anim,
    bool doPos
  ) {
    float phase = anim.x;
    float walk = anim.y;
    float sit = anim.z;
    float wave = anim.w;

    float part = rig.x;
    float w = rig.y;

    float isLegL = step(-1.4, part) * step(part, -0.6);
    float isLegR = step(0.6, part) * step(part, 1.4);
    float isLeg = max(isLegL, isLegR);
    float isArmL = step(part, -1.6);
    float isArmR = step(1.6, part) * step(part, 2.4);
    float isHead = step(2.5, part);
    float isCore = (1.0 - isLeg) * (1.0 - max(isArmL, isArmR)) * (1.0 - isHead);

    float origY = p.y;

    // 1. Natural walking stride rhythm: 2x COM bounce, hip weight shift & forward lean
    if (doPos) {
      float strideBounce = (0.5 - 0.5 * cos(phase * 2.0)) * 0.026 * walk;
      float idleBreath = sin(phase * 0.7) * 0.005 * (1.0 - walk);
      p.y += (strideBounce + idleBreath) * (1.0 - isLeg * w);
      p.x += sin(phase) * 0.014 * walk * (1.0 - sit);
      p.z += max(0.0, origY - 0.88) * 0.055 * walk * (1.0 - sit);
      p.y -= 0.83 * sit;
    }

    // 2. Shoulder-hip counter-twist when walking
    if (isCore > 0.5) {
      float yaw = -sin(phase) * 0.075 * walk * w;
      vec2 xzP = npcRot2D(p.xz, yaw);
      vec2 xzN = npcRot2D(n.xz, yaw);
      p.xz = xzP;
      n.xz = xzN;
    }

    // 3. Subtle head look scan & gait head stabilization
    if (isHead > 0.5) {
      float lookYaw = sin(phase * 0.42) * 0.18 * (1.0 - walk * 0.65) * w;
      vec2 xzP = npcRot2D(p.xz, lookYaw);
      vec2 xzN = npcRot2D(n.xz, lookYaw);
      p.xz = xzP;
      n.xz = xzN;
    }

    // 4. Biomechanical Leg Gait: swing-phase knee lift, heel-strike extend & push-off curl
    if (isLeg > 0.5) {
      float legSide = isLegL > 0.5 ? 1.0 : -1.0;
      float strideSin = sin(phase) * legSide;
      float strideCos = cos(phase) * legSide;

      float walkHip = (strideSin > 0.0 ? strideSin * 0.46 : strideSin * 0.35) * walk;
      float hipPitch = (walkHip + 1.50 * sit) * w;
      vec2 hipRel = doPos ? vec2(p.z, origY - 0.88) : vec2(0.0);
      vec2 hipRot = doPos ? npcRot2D(hipRel, hipPitch) : vec2(0.0);
      vec2 nRot = npcRot2D(vec2(n.z, n.y), hipPitch);

      // Knee curls backward both mid-swing (foot curb clearance) & trailing push-off
      float kneeMask = smoothstep(0.52, 0.38, origY) * w;
      float swingLift = max(0.0, strideCos) * 0.54 * walk;
      float pushOff = max(0.0, -strideSin) * 0.44 * walk;
      float kneeAngle = -(swingLift + pushOff + 1.42 * sit) * kneeMask;
      if (abs(kneeAngle) > 0.001) {
        if (doPos) {
          vec2 kneePivot = npcRot2D(vec2(0.0, 0.45 - 0.88), hipPitch);
          hipRot = npcRot2D(hipRot - kneePivot, kneeAngle) + kneePivot;
        }
        nRot = npcRot2D(nRot, kneeAngle);
      }

      if (doPos) {
        p.z = hipRot.x;
        float footLift = max(0.0, strideCos) * 0.036 * walk * kneeMask;
        p.y = hipRot.y + 0.88 - 0.83 * sit + footLift;
      }
      n.z = nRot.x;
      n.y = nRot.y;
    }

    // 5. Natural Arm Pendulum + Articulated Elbow Bend + Bus-Hailing Wave
    if (max(isArmL, isArmR) > 0.5) {
      float armSide = isArmL > 0.5 ? 1.0 : -1.0;
      float armSin = -sin(phase) * armSide;
      float armPitch = (armSin * 0.34 * walk + 0.48 * sit + isArmR * 0.48 * wave) * w;
      float shX = armSide * 0.18;
      float shY = 1.44;

      if (doPos) {
        vec2 zy = npcRot2D(vec2(p.z, origY - shY), armPitch);
        p.z = zy.x;
        p.y = zy.y + shY - 0.83 * sit;
        p.x += armSide * (0.024 * walk + 0.01 * sit) * w;
      }
      vec2 nzy = npcRot2D(vec2(n.z, n.y), armPitch);
      n.z = nzy.x;
      n.y = nzy.y;

      // Forearm bends smoothly forward at elbow during swing & relaxed stance
      float elbowMask = smoothstep(1.19, 1.00, origY) * w;
      float elbowAngle = (0.18 + walk * (0.14 + max(0.0, armSin) * 0.28) + 0.62 * sit) * elbowMask * (1.0 - wave);
      if (abs(elbowAngle) > 0.001) {
        if (doPos) {
          vec2 elbowPivot = npcRot2D(vec2(0.0, 1.13 - shY), armPitch) + vec2(0.0, shY - 0.83 * sit);
          vec2 ezy = npcRot2D(vec2(p.z - elbowPivot.x, p.y - elbowPivot.y), elbowAngle);
          p.z = ezy.x + elbowPivot.x;
          p.y = ezy.y + elbowPivot.y;
        }
        vec2 enzy = npcRot2D(vec2(n.z, n.y), elbowAngle);
        n.z = enzy.x;
        n.y = enzy.y;
      }

      if (isArmR > 0.5 && wave > 0.001) {
        float waveRoll = -(1.52 + 0.18 * sin(phase * 3.4)) * wave * w;
        if (doPos) {
          vec2 xy = npcRot2D(vec2(p.x - shX, p.y - (shY - 0.83 * sit)), waveRoll);
          p.x = xy.x + shX;
          p.y = xy.y + (shY - 0.83 * sit);
        }
        vec2 nxy = npcRot2D(vec2(n.x, n.y), waveRoll);
        n.x = nxy.x;
        n.y = nxy.y;
      }
    }
  }
`;

function injectCitizenAnimShader(
  mat: THREE.Material,
  isDepth: boolean
): void {
  mat.onBeforeCompile = (shader) => {
    let vs = CITIZEN_SHADER_HELPERS + shader.vertexShader;
    if (!isDepth) {
      vs = vs.replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
         #ifdef USE_INSTANCING
           vec4 _npcAnimData = aNpcAnim;
         #else
           vec4 _npcAnimData = vec4(0.0);
         #endif
         vec3 _dummyPos = vec3(position);
         npcDeformVertex(_dummyPos, objectNormal, uv1, _npcAnimData, false);`
      );
    }
    vs = vs.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         vec4 _npcPosAnim = aNpcAnim;
       #else
         vec4 _npcPosAnim = vec4(0.0);
       #endif
       vec3 _dummyNorm = vec3(0.0, 1.0, 0.0);
       npcDeformVertex(transformed, _dummyNorm, uv1, _npcPosAnim, true);`
    );
    shader.vertexShader = vs;
  };
  mat.customProgramCacheKey = () =>
    isDepth ? 'citizen_npc_gpu_depth_v4' : 'citizen_npc_gpu_std_v4';
}

let cachedCatalogPromise: Promise<CitizenArchetype[]> | null = null;

export function loadCitizenCatalog(): Promise<CitizenArchetype[]> {
  if (cachedCatalogPromise) return cachedCatalogPromise;

  const isBrowserHttp =
    typeof window !== 'undefined' &&
    Boolean(window.location?.protocol?.startsWith('http'));

  if (!isBrowserHttp) {
    cachedCatalogPromise = Promise.resolve([]);
    return cachedCatalogPromise;
  }

  cachedCatalogPromise = new Promise((resolve) => {
    const loader = new GLTFLoader();
    loader.load(
      CITIZEN_GLB_URL,
      (gltf) => {
        const archetypes: CitizenArchetype[] = [];

        for (const child of gltf.scene.children) {
          const box = new THREE.Box3().setFromObject(child);
          const height = box.getSize(new THREE.Vector3()).y || 1.82;
          const primitives: CitizenPrimitiveTemplate[] = [];

          child.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;

            const srcMat = mesh.material as THREE.MeshStandardMaterial;
            if (srcMat.map) {
              srcMat.map.anisotropy = 4;
              srcMat.map.needsUpdate = true;
            }
            const mat = new THREE.MeshStandardMaterial({
              map: srcMat.map ?? null,
              roughness: 0.82,
              metalness: 0.04,
              envMapIntensity: 0.45,
            });
            injectCitizenAnimShader(mat, false);

            const depthMaterial = new THREE.MeshDepthMaterial({
              depthPacking: THREE.RGBADepthPacking,
            });
            injectCitizenAnimShader(depthMaterial, true);

            primitives.push({
              geometry: mesh.geometry,
              material: mat,
              depthMaterial,
            });
          });

          if (primitives.length > 0) {
            archetypes.push({ id: child.name, height, primitives });
          }
        }

        resolve(archetypes);
      },
      undefined,
      () => resolve([])
    );
  });

  return cachedCatalogPromise;
}

export function createCitizenInstancedPool(
  archetype: CitizenArchetype,
  capacity: number,
  castShadow: boolean
): CitizenInstancedPool {
  const group = new THREE.Group();
  const safeCap = Math.max(1, capacity);
  const animArray = new Float32Array(safeCap * 4);
  const animAttr = new THREE.InstancedBufferAttribute(animArray, 4);
  animAttr.setUsage(THREE.DynamicDrawUsage);

  const zeroMat = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001).setPosition(0, -500, 0);
  const meshes: THREE.InstancedMesh[] = archetype.primitives.map((prim) => {
    const geo = prim.geometry.clone();
    geo.setAttribute('aNpcAnim', animAttr);

    const inst = new THREE.InstancedMesh(geo, prim.material, safeCap);
    inst.castShadow = castShadow;
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    if (castShadow) {
      inst.customDepthMaterial = prim.depthMaterial;
    }
    for (let i = 0; i < safeCap; i++) {
      inst.setMatrixAt(i, zeroMat);
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
    return inst;
  });

  let activeCountThisFrame = 0;
  let hadVisiblePrevFrame = false;

  return {
    group,
    meshes,
    animAttr,
    animArray,
    count: safeCap,
    beginFrame() {
      activeCountThisFrame = 0;
    },
    pushInstance(matrix, phase, walkAmp, sitWeight, waveWeight) {
      const slot = activeCountThisFrame;
      if (slot >= safeCap) return;
      activeCountThisFrame++;
      for (const m of meshes) {
        m.setMatrixAt(slot, matrix);
      }
      const o = slot * 4;
      animArray[o] = phase;
      animArray[o + 1] = walkAmp;
      animArray[o + 2] = sitWeight;
      animArray[o + 3] = waveWeight;
    },
    commit() {
      const anyVisible = activeCountThisFrame > 0;
      group.visible = anyVisible;
      if (!anyVisible && !hadVisiblePrevFrame) return;
      hadVisiblePrevFrame = anyVisible;
      for (const m of meshes) {
        m.count = activeCountThisFrame;
        if (anyVisible) {
          m.instanceMatrix.needsUpdate = true;
        }
      }
      if (anyVisible) {
        animAttr.needsUpdate = true;
      }
    },
  };
}
