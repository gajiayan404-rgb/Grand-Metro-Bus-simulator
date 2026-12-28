import * as THREE from 'three';
import type { BusModelSpec, BusState } from '../types/game';

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  scale: number;
  rot: number;
  vRot: number;
  variant: number;
  colorMix: number; // 0 = thick dark diesel soot, 0.4 = light warm idle vapor, 1.0 = rain spray mist
  baseOpacity: number;
  isRainSpray: boolean;
}

export interface VehicleEffectsRefs {
  group: THREE.Group;
  update: (
    dt: number,
    bus: BusState,
    spec: BusModelSpec,
    isRaining: boolean,
    nightFactor?: number,
    inMenu?: boolean,
    wetness?: number
  ) => void;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Generates a 512x512 2x2 volumetric smoke puff atlas.
 * Each 256x256 cell layers 56 soft turbulent sub-lobes with top-lit highlight
 * and deeper underside self-shadowing, smoothly fading to 0 alpha at margins.
 */
function createVolumetricSmokeAtlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  for (let cell = 0; cell < 4; cell++) {
    const col = cell % 2;
    const row = Math.floor(cell / 2);
    const ox = col * 256;
    const oy = row * 256;
    const rand = seededRand(4100 + cell * 197);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, 256, 256);
    ctx.clip();

    const cx = ox + 128;
    const cy = oy + 128;

    // Layer bumpy fractal lobes around the cell center, staying comfortably inside margins
    for (let i = 0; i < 56; i++) {
      const ang = rand() * Math.PI * 2;
      const radialDist = Math.pow(rand(), 0.72) * 52;
      const px = cx + Math.cos(ang) * radialDist;
      const py = cy + Math.sin(ang) * radialDist;
      const rad = 26 + rand() * 38 * (1 - radialDist / 72);

      // Top billows receive brighter lighting; lower folds stay darker for 3D cloud depth
      const yRel = (py - cy) / 64;
      const topShade = Math.max(0.32, Math.min(1.0, 0.72 - yRel * 0.34 + (rand() - 0.5) * 0.14));
      const cVal = Math.round(topShade * 255);
      const peakA = 0.08 + (1 - radialDist / 58) * 0.12;

      const grad = ctx.createRadialGradient(px, py, rad * 0.06, px, py, rad);
      grad.addColorStop(0, `rgba(${cVal}, ${cVal}, ${cVal}, ${peakA.toFixed(3)})`);
      grad.addColorStop(0.52, `rgba(${cVal}, ${cVal}, ${cVal}, ${(peakA * 0.45).toFixed(3)})`);
      grad.addColorStop(1, `rgba(${cVal}, ${cVal}, ${cVal}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft radial vignette mask inside cell to guarantee 0% edge clipping
    ctx.globalCompositeOperation = 'destination-in';
    const maskGrad = ctx.createRadialGradient(cx, cy, 48, cx, cy, 122);
    maskGrad.addColorStop(0, 'rgba(255,255,255,1)');
    maskGrad.addColorStop(0.68, 'rgba(255,255,255,0.82)');
    maskGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = maskGrad;
    ctx.fillRect(ox, oy, 256, 256);

    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const SMOKE_VERT = /* glsl */ `
  attribute vec4 aParams;
  attribute float aOpacity;

  varying vec2 vAtlasUv;
  varying float vLife;
  varying float vColorMix;
  varying float vOpacity;

  void main() {
    float scale = length(instanceMatrix[0].xyz);
    vec3 worldCenter = instanceMatrix[3].xyz;

    // Camera-aligned quad billboard with smooth per-puff rotation
    float c = cos(aParams.y);
    float s = sin(aParams.y);
    vec2 rotPos = vec2(
      position.x * c - position.y * s,
      position.x * s + position.y * c
    ) * scale;

    vec4 mvCenter = viewMatrix * vec4(worldCenter, 1.0);
    mvCenter.xy += rotPos;
    gl_Position = projectionMatrix * mvCenter;

    float cell = floor(aParams.z + 0.5);
    float col = mod(cell, 2.0);
    float row = floor(cell * 0.5);
    vAtlasUv = vec2(col, row) * 0.5 + vec2(0.015) + uv * 0.47;

    vLife = aParams.x;
    vColorMix = aParams.w;
    vOpacity = aOpacity;
  }
`;

const SMOKE_FRAG = /* glsl */ `
  uniform sampler2D uSmokeMap;
  uniform float uNightFactor;

  varying vec2 vAtlasUv;
  varying float vLife;
  varying float vColorMix;
  varying float vOpacity;

  void main() {
    vec4 tex = texture2D(uSmokeMap, vAtlasUv);
    float alpha = tex.a * vOpacity;
    if (alpha < 0.004) discard;

    // Linear-space diesel soot -> pale silver vapor -> clean rain mist palette
    vec3 sootDark = vec3(0.036, 0.04, 0.048);
    vec3 sootMid = vec3(0.14, 0.155, 0.18);
    vec3 vaporLight = vec3(0.44, 0.48, 0.54);
    vec3 rainMist = vec3(0.58, 0.68, 0.80);

    float mixAir = smoothstep(0.0, 0.78, vLife);
    vec3 exhaustCol = mix(sootDark, sootMid, clamp(vColorMix * 1.9, 0.0, 1.0));
    exhaustCol = mix(exhaustCol, vaporLight, 0.18 + mixAir * 0.68);
    vec3 baseCol = mix(exhaustCol, rainMist, smoothstep(0.65, 1.0, vColorMix));

    // Self-shadowed volumetric shading from atlas brightness
    float cloudShade = clamp(dot(tex.rgb, vec3(0.3, 0.59, 0.11)), 0.34, 1.0);
    vec3 dayLit = baseCol * mix(0.64, 1.12, cloudShade);
    vec3 nightLit = baseCol * mix(0.12, 0.30, cloudShade) + vec3(0.035, 0.02, 0.015) * (1.0 - vLife);

    vec3 finalCol = mix(dayLit, nightLit, uNightFactor);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

export function createVehicleEffects(): VehicleEffectsRefs {
  const group = new THREE.Group();
  const maxCount = 200;
  const particles: Particle[] = [];

  for (let i = 0; i < maxCount; i++) {
    particles.push({
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      age: 1,
      maxAge: 1,
      scale: 0,
      rot: 0,
      vRot: 0,
      variant: i % 4,
      colorMix: 0,
      baseOpacity: 0,
      isRainSpray: false,
    });
  }

  const smokeAtlas = createVolumetricSmokeAtlas();
  const geo = new THREE.PlaneGeometry(1, 1);

  const paramsArr = new Float32Array(maxCount * 4);
  const opacityArr = new Float32Array(maxCount);
  const aParams = new THREE.InstancedBufferAttribute(paramsArr, 4);
  const aOpacity = new THREE.InstancedBufferAttribute(opacityArr, 1);
  aParams.setUsage(THREE.DynamicDrawUsage);
  aOpacity.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aParams', aParams);
  geo.setAttribute('aOpacity', aOpacity);

  const smokeMat = new THREE.ShaderMaterial({
    uniforms: {
      uSmokeMap: { value: smokeAtlas },
      uNightFactor: { value: 0.0 },
    },
    vertexShader: SMOKE_VERT,
    fragmentShader: SMOKE_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.InstancedMesh(geo, smokeMat, maxCount);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  group.add(mesh);

  // Volumetric Dual Bus Headlight Cones (soft noise-free Fresnel beam scattering in fog/night/rain/showroom)
  const beamGroup = new THREE.Group();
  const beamMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#e8f4ff') },
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vec3 nrm = normalMatrix * normal;
        vNormalView = dot(nrm, nrm) > 1e-6 ? normalize(nrm) : vec3(0.0, 0.0, 1.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float uvSafe = clamp(vUv.y, 0.001, 1.0);
        float distFade = pow(uvSafe, 1.75) * (1.0 - smoothstep(0.86, 1.0, vUv.y));
        float vnLen = length(vViewPos);
        vec3 vDir = vnLen > 0.001 ? vViewPos / vnLen : vec3(0.0, 0.0, 1.0);
        float nDot = max(abs(dot(normalize(vNormalView), vDir)), 0.001);
        float edge = pow(nDot, 1.35);
        float alpha = distFade * edge * uOpacity;
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const coneGeo = new THREE.ConeGeometry(2.35, 18.0, 20, 1, true);
  coneGeo.translate(0, -9.0, 0);
  coneGeo.rotateX(-Math.PI / 2);
  const leftCone = new THREE.Mesh(coneGeo, beamMat);
  const rightCone = new THREE.Mesh(coneGeo, beamMat);
  beamGroup.add(leftCone, rightCone);
  beamGroup.visible = false;
  group.add(beamGroup);

  const dummy = new THREE.Object3D();
  let spawnIdx = 0;
  let exhaustTimer = 0;
  let sprayTimer = 0;

  const spawn = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    scale: number,
    colorMix: number,
    baseOpacity: number,
    isRainSpray: boolean
  ) => {
    const p = particles[spawnIdx];
    spawnIdx = (spawnIdx + 1) % maxCount;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.maxAge = maxAge;
    p.scale = scale;
    p.rot = Math.random() * Math.PI * 2;
    p.vRot = (Math.random() - 0.5) * 1.35;
    p.variant = Math.floor(Math.random() * 4);
    p.colorMix = colorMix;
    p.baseOpacity = baseOpacity;
    p.isRainSpray = isRainSpray;
  };

  return {
    group,
    update(dt, bus, spec, isRaining, nightFactor = 0.08, inMenu = false, wetness = 0) {
      smokeMat.uniforms['uNightFactor'].value = nightFactor;

      // Update Volumetric Headlight Fog Cones cleanly on all bus models
      const beamStrength =
        !bus.headlights && !bus.highBeams
          ? 0
          : (inMenu ? 0.085 : Math.max(nightFactor * 0.16, wetness * 0.09)) * (bus.highBeams ? 1.55 : 1.0);
      if (beamStrength > 0.005) {
        beamGroup.visible = true;
        beamGroup.position.set(bus.x, bus.y, bus.z);
        beamGroup.rotation.set(bus.pitch, bus.heading, bus.roll, 'YXZ');
        const halfW = spec.width * 0.36;
        const frontZ = spec.length * 0.5 - 0.1;
        leftCone.position.set(-halfW, 0.72, frontZ);
        rightCone.position.set(halfW, 0.72, frontZ);
        (beamMat.uniforms['uColor'].value as THREE.Color).set(bus.highBeams ? '#f0f7ff' : '#fff5de');
        beamMat.uniforms['uOpacity'].value = beamStrength;
      } else {
        beamGroup.visible = false;
      }

      const sinH = Math.sin(bus.heading);
      const cosH = Math.cos(bus.heading);
      const busVx = sinH * bus.speedMs;
      const busVz = cosH * bus.speedMs;

      if (inMenu) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;

      // 1. Realistic Diesel Exhaust Plume (idles softly as thin vapor, billows darker soot on throttle/load)
      if (!spec.isElectric && bus.engineRunning) {
        const load = THREE.MathUtils.clamp(bus.throttle * 0.85 + bus.rpm * 0.45, 0, 1);
        const rate = 6.5 + bus.throttle * 22 + (bus.rpm > 0.65 ? 6 : 0);
        exhaustTimer += dt * rate;

        if (exhaustTimer >= 1) {
          const emits = Math.min(3, Math.floor(exhaustTimer));
          exhaustTimer -= emits;

          const halfL = spec.length * 0.5;
          const halfW = spec.width * 0.5;
          let exLocalX = halfW - 0.36;
          let exLocalY = 0.35;
          const exLocalZ = -halfL - 0.08;

          if (spec.id === 'scania_touring') {
            exLocalX = 0.68;
            exLocalY = 0.34;
          } else if (spec.id === 'o405') {
            exLocalX = halfW - 0.38;
            exLocalY = 0.34;
          } else if (spec.id.startsWith('volgren_')) {
            exLocalX = 0.72;
            exLocalY = 0.32;
          }

          const pipeX = bus.x + cosH * exLocalX + sinH * exLocalZ;
          const pipeZ = bus.z - sinH * exLocalX + cosH * exLocalZ;
          const pipeY = bus.y + exLocalY;

          for (let e = 0; e < emits; e++) {
            const jetSpeed = 2.6 + bus.throttle * 3.8 + bus.rpm * 1.4;
            const sootMix = bus.throttle > 0.25 ? Math.max(0.05, 0.32 - bus.throttle * 0.26) : 0.48;
            const alpha = bus.throttle > 0.2 ? 0.36 + load * 0.24 : 0.19;
            spawn(
              pipeX + (Math.random() - 0.5) * 0.06,
              pipeY + (Math.random() - 0.5) * 0.04,
              pipeZ + (Math.random() - 0.5) * 0.06,
              busVx * 0.32 - sinH * jetSpeed + (Math.random() - 0.5) * 0.72,
              0.24 + Math.random() * 0.42 + bus.throttle * 0.35,
              busVz * 0.32 - cosH * jetSpeed + (Math.random() - 0.5) * 0.72,
              1.15 + Math.random() * 0.55 + load * 0.35,
              0.48 + load * 0.42,
              sootMix,
              alpha,
              false
            );
          }
        }
      }

      // 2. Wet Road Tire Water Spray Mist OR Dry Road Dust / Heavy-Brake Scuff Smoke
      const heavyBrake = bus.brake > 0.65 && bus.speedKmh > 26;
      const emitTireWake = (isRaining && bus.speedKmh > 15) || heavyBrake || bus.speedKmh > 56;
      if (emitTireWake) {
        const wakeRate = isRaining ? bus.speedKmh * 0.78 : heavyBrake ? 28 : (bus.speedKmh - 50) * 0.45;
        sprayTimer += dt * Math.max(0, wakeRate);
        if (sprayTimer >= 1) {
          const emits = Math.min(2, Math.floor(sprayTimer));
          sprayTimer -= emits;
          const rearOffset = -spec.length * 0.5 + spec.rearOverhang - 0.42;

          for (let e = 0; e < emits; e++) {
            for (const side of [-1, 1]) {
              const lx = side * (spec.width * 0.45);
              const wx = bus.x + cosH * lx + sinH * rearOffset;
              const wz = bus.z - sinH * lx + cosH * rearOffset;
              const sprayMix = isRaining ? 1.0 : heavyBrake ? 0.55 : 0.74;
              const sprayAlpha = isRaining
                ? 0.28 + Math.min(0.24, bus.speedKmh / 240)
                : heavyBrake
                  ? 0.26
                  : 0.11;
              spawn(
                wx + (Math.random() - 0.5) * 0.15,
                bus.y + 0.22,
                wz + (Math.random() - 0.5) * 0.15,
                busVx * 0.2 - sinH * (1.8 + bus.speedMs * 0.22) + (Math.random() - 0.5) * 1.15,
                0.75 + Math.random() * 0.85,
                busVz * 0.2 - cosH * (1.8 + bus.speedMs * 0.22) + (Math.random() - 0.5) * 1.15,
                0.65 + Math.random() * 0.25,
                (isRaining ? 0.75 : 0.58) + (bus.speedKmh / 100) * 0.6,
                sprayMix,
                sprayAlpha,
                true
              );
            }
          }
        }
      }

      const airDrag = Math.exp(-dt * 2.8);
      for (let i = 0; i < maxCount; i++) {
        const p = particles[i];
        if (p.age >= p.maxAge) {
          dummy.position.set(0, -999, 0);
          dummy.scale.setScalar(0.001);
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
          opacityArr[i] = 0;
          continue;
        }

        p.age += dt;
        const life = Math.min(1, p.age / p.maxAge);

        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.rot += p.vRot * dt;

        if (p.isRainSpray) {
          p.vy -= 2.4 * dt;
          p.vx *= Math.exp(-dt * 2.0);
          p.vz *= Math.exp(-dt * 2.0);
        } else {
          // Real smoke slows quickly into surrounding air while drifting upward by heat buoyancy
          p.vx *= airDrag;
          p.vz *= airDrag;
          p.vy += (0.88 - life * 0.42) * dt;
        }

        const expand = p.isRainSpray
          ? 0.65 + life * 1.85
          : 0.42 + Math.pow(life, 0.7) * 2.6;
        const s = Math.max(0.01, p.scale * expand);

        const fadeIn = Math.min(1, life / 0.13);
        const fadeOut = Math.pow(Math.max(0, 1 - life), 1.55);
        opacityArr[i] = p.baseOpacity * fadeIn * fadeOut;

        const base4 = i * 4;
        paramsArr[base4 + 0] = life;
        paramsArr[base4 + 1] = p.rot;
        paramsArr[base4 + 2] = p.variant;
        paramsArr[base4 + 3] = p.colorMix;

        dummy.position.set(p.x, Math.max(0.12, p.y), p.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }

      mesh.instanceMatrix.needsUpdate = true;
      aParams.needsUpdate = true;
      aOpacity.needsUpdate = true;
    },
  };
}
