import * as THREE from 'three';
import type { WeatherMode } from '../types/game';

export interface WeatherParticlesUpdateOpts {
  dt: number;
  elapsedSec: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  weather: WeatherMode;
  isAlps: boolean;
  nightFactor: number;
  inMenu: boolean;
}

export interface WeatherParticlesRefs {
  group: THREE.Group;
  update: (opts: WeatherParticlesUpdateOpts) => void;
}

function createSoftGlowSprite(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
  g.addColorStop(0, 'rgba(255, 255, 255, 1)');
  g.addColorStop(0.42, 'rgba(230, 244, 255, 0.55)');
  g.addColorStop(1, 'rgba(220, 240, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Multi-layer atmospheric particle system:
 * 1. Slanted rain streaks + ground wet-road splash droplets
 * 2. Alpine curl-wind snowflakes in Alps mountain biome
 * 3. Low-lying Volumetric Fog/Mist cloud drifts across harbor/mountains/rain
 * 4. Floating sunlight & showroom dust motes
 */
export function createWeatherParticles(): WeatherParticlesRefs {
  const group = new THREE.Group();
  const spriteTex = createSoftGlowSprite();

  // 1. Rain Streaks
  const dropCount = 950;
  const rainPositions = new Float32Array(dropCount * 6);
  const rainOffsets: Array<{ x: number; y: number; z: number; speed: number }> = [];
  const spreadX = 56;
  const spreadY = 30;
  const spreadZ = 56;

  for (let i = 0; i < dropCount; i++) {
    const x = (Math.random() - 0.5) * spreadX;
    const y = Math.random() * spreadY;
    const z = (Math.random() - 0.5) * spreadZ;
    rainOffsets.push({ x, y, z, speed: 25 + Math.random() * 12 });
    const idx = i * 6;
    rainPositions[idx] = x;
    rainPositions[idx + 1] = y;
    rainPositions[idx + 2] = z;
    rainPositions[idx + 3] = x - 0.16;
    rainPositions[idx + 4] = y - 1.25;
    rainPositions[idx + 5] = z - 0.12;
  }

  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
  const rainMat = new THREE.LineBasicMaterial({
    color: '#dbeafe',
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  group.add(rainLines);

  // 2. Ground Asphalt Rain Splash Rings / Droplets
  const splashCount = 260;
  const splashPos = new Float32Array(splashCount * 3);
  const splashAge = new Float32Array(splashCount);
  for (let i = 0; i < splashCount; i++) {
    splashPos[i * 3] = (Math.random() - 0.5) * 44;
    splashPos[i * 3 + 1] = 0.08 + Math.random() * 0.25;
    splashPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
    splashAge[i] = Math.random();
  }
  const splashGeo = new THREE.BufferGeometry();
  splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPos, 3));
  const splashMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: '#bae6fd',
    size: 0.24,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const splashPoints = new THREE.Points(splashGeo, splashMat);
  splashPoints.frustumCulled = false;
  splashPoints.visible = false;
  group.add(splashPoints);

  // 3. Alpine Falling Snowflakes (active in Alps snow biome)
  const snowCount = 720;
  const snowPos = new Float32Array(snowCount * 3);
  const snowMeta: Array<{ x: number; y: number; z: number; fall: number; phase: number }> = [];
  for (let i = 0; i < snowCount; i++) {
    const x = (Math.random() - 0.5) * 64;
    const y = Math.random() * 28;
    const z = (Math.random() - 0.5) * 64;
    snowMeta.push({ x, y, z, fall: 2.2 + Math.random() * 2.2, phase: Math.random() * Math.PI * 2 });
    snowPos[i * 3] = x;
    snowPos[i * 3 + 1] = y;
    snowPos[i * 3 + 2] = z;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: '#f8fafc',
    size: 0.34,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.visible = false;
  group.add(snowPoints);

  // 4. Low-Lying Volumetric Fog / Mist Wisps
  const mistCount = 38;
  const mistPos = new Float32Array(mistCount * 3);
  const mistSeeds: Array<{ x: number; y: number; z: number; speedX: number; speedZ: number }> = [];
  for (let i = 0; i < mistCount; i++) {
    const x = (Math.random() - 0.5) * 140;
    const y = 1.6 + Math.random() * 6.5;
    const z = (Math.random() - 0.5) * 140;
    mistSeeds.push({
      x,
      y,
      z,
      speedX: (Math.random() - 0.5) * 1.4,
      speedZ: (Math.random() - 0.5) * 1.4,
    });
    mistPos[i * 3] = x;
    mistPos[i * 3 + 1] = y;
    mistPos[i * 3 + 2] = z;
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPos, 3));
  const mistMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: '#cbd5e1',
    size: 28,
    transparent: true,
    opacity: 0.055,
    depthWrite: false,
  });
  const mistPoints = new THREE.Points(mistGeo, mistMat);
  mistPoints.frustumCulled = false;
  mistPoints.renderOrder = 3;
  group.add(mistPoints);

  // 5. Floating Warm Sunlight & Showroom Air Motes
  const moteCount = 180;
  const motePos = new Float32Array(moteCount * 3);
  const moteSeeds: Array<{ x: number; y: number; z: number; phase: number }> = [];
  for (let i = 0; i < moteCount; i++) {
    const x = (Math.random() - 0.5) * 26;
    const y = 0.4 + Math.random() * 8.5;
    const z = (Math.random() - 0.5) * 26;
    moteSeeds.push({ x, y, z, phase: Math.random() * Math.PI * 2 });
    motePos[i * 3] = x;
    motePos[i * 3 + 1] = y;
    motePos[i * 3 + 2] = z;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({
    map: spriteTex,
    color: '#fde68a',
    size: 0.14,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);

  return {
    group,
    update({ dt, elapsedSec, centerX, centerY, centerZ, weather, isAlps, nightFactor, inMenu }) {
      group.position.set(centerX, centerY, centerZ);

      const isRain = !inMenu && weather === 'rain';
      const showSnow = !inMenu && (isAlps || (centerY > 28 && weather !== 'clear'));
      const showMist = !inMenu && (weather !== 'clear' || isAlps || nightFactor > 0.35);
      const showMotes = inMenu || (weather === 'clear' && nightFactor < 0.45);

      rainLines.visible = isRain;
      splashPoints.visible = isRain;
      snowPoints.visible = showSnow;
      mistPoints.visible = showMist;
      motePoints.visible = showMotes;

      if (isRain) {
        const pos = rainGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < dropCount; i++) {
          const d = rainOffsets[i];
          d.y -= d.speed * dt;
          if (d.y < -2) d.y += spreadY;
          const idx = i * 6;
          pos.array[idx] = d.x;
          pos.array[idx + 1] = d.y;
          pos.array[idx + 2] = d.z;
          pos.array[idx + 3] = d.x - 0.16;
          pos.array[idx + 4] = d.y - 1.25;
          pos.array[idx + 5] = d.z - 0.12;
        }
        pos.needsUpdate = true;

        const sp = splashGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < splashCount; i++) {
          splashAge[i] += dt * 3.8;
          if (splashAge[i] >= 1) {
            splashAge[i] -= 1;
            sp.array[i * 3] = (Math.random() - 0.5) * 44;
            sp.array[i * 3 + 2] = (Math.random() - 0.5) * 44;
          }
          sp.array[i * 3 + 1] = 0.06 + Math.sin(splashAge[i] * Math.PI) * 0.28;
        }
        sp.needsUpdate = true;
      }

      if (showSnow) {
        const sp = snowGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < snowCount; i++) {
          const d = snowMeta[i];
          d.y -= d.fall * dt;
          d.x += Math.sin(elapsedSec * 0.9 + d.phase) * 1.15 * dt;
          d.z += Math.cos(elapsedSec * 0.7 + d.phase) * 0.9 * dt;
          if (d.y < -2) d.y += 28;
          sp.array[i * 3] = d.x;
          sp.array[i * 3 + 1] = d.y;
          sp.array[i * 3 + 2] = d.z;
        }
        sp.needsUpdate = true;
      }

      if (showMist) {
        mistMat.opacity = isRain ? 0.075 : isAlps ? 0.06 : 0.042;
        mistMat.color.set(nightFactor > 0.5 ? '#1e3a5f' : '#cbd5e1');
        const mp = mistGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < mistCount; i++) {
          const m = mistSeeds[i];
          m.x += m.speedX * dt;
          m.z += m.speedZ * dt;
          if (m.x > 70) m.x -= 140;
          if (m.x < -70) m.x += 140;
          if (m.z > 70) m.z -= 140;
          if (m.z < -70) m.z += 140;
          mp.array[i * 3] = m.x;
          mp.array[i * 3 + 1] = m.y;
          mp.array[i * 3 + 2] = m.z;
        }
        mp.needsUpdate = true;
      }

      if (showMotes) {
        moteMat.color.set(inMenu ? '#7dd3fc' : '#fde68a');
        moteMat.opacity = inMenu ? 0.32 : 0.24;
        const mp = moteGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < moteCount; i++) {
          const m = moteSeeds[i];
          mp.array[i * 3] = m.x + Math.sin(elapsedSec * 0.45 + m.phase) * 0.45;
          mp.array[i * 3 + 1] = m.y + Math.sin(elapsedSec * 0.35 + m.phase * 1.4) * 0.35;
          mp.array[i * 3 + 2] = m.z + Math.cos(elapsedSec * 0.42 + m.phase) * 0.45;
        }
        mp.needsUpdate = true;
      }
    },
  };
}
