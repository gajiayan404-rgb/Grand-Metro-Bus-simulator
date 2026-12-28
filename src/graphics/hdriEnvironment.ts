import * as THREE from 'three';

function hash2d(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise2d(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy);
  const b = hash2d(ix + 1, iy);
  const c = hash2d(ix, iy + 1);
  const d = hash2d(ix + 1, iy + 1);
  return (a + (b - a) * ux) + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbmCloud(u: number, v: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1.0;
  for (let i = 0; i < 4; i++) {
    sum += amp * valueNoise2d(u * freq, v * freq);
    freq *= 2.08;
    amp *= 0.5;
  }
  return sum;
}

/**
 * Generates a HalfFloat/Float HDR Equirectangular Texture for the 3D Bus Stand Showroom
 * with high-contrast studio ceiling softboxes, warm crimson side wash, and cyan backlight peak
 * so bus clearcoat, windshield glass, and brushed aluminum reflect like automotive photography.
 */
export function buildShowroomHdriTexture(width = 256, height = 128): THREE.DataTexture {
  const data = new Float32Array(width * height * 4);

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const phi = (1 - v) * Math.PI; // 0 = zenith (+Y), PI = nadir (-Y)
    const dirY = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2;
      const dirX = -sinPhi * Math.sin(theta);
      const dirZ = -sinPhi * Math.cos(theta);

      // Ambient industrial hangar shell base (neutral deep slate-navy)
      let r = 0.08;
      let g = 0.11;
      let b = 0.18;

      if (dirY < 0) {
        // Dark concrete floor bounce with central cyan pool glow
        const floorFade = THREE.MathUtils.clamp(-dirY * 2.2, 0, 1);
        const cyanFloorGlow = Math.exp(-dirX * dirX * 14) * 0.22;
        r = THREE.MathUtils.lerp(0.10, 0.04, floorFade) + cyanFloorGlow * 0.08;
        g = THREE.MathUtils.lerp(0.13, 0.05, floorFade) + cyanFloorGlow * 0.72;
        b = THREE.MathUtils.lerp(0.20, 0.09, floorFade) + cyanFloorGlow * 0.95;
      } else {
        // Overhead crisp studio LED softboxes (cool neutral white streaks on coach body/glass)
        const box1 =
          Math.exp(-Math.pow((dirY - 0.86) * 6.5, 2)) *
          Math.exp(-Math.pow(dirX * 2.8, 2));
        const box2 =
          Math.exp(-Math.pow((dirY - 0.62) * 7.2, 2)) *
          Math.exp(-Math.pow((Math.abs(dirX) - 0.72) * 5.0, 2));
        const frontFill =
          Math.exp(-Math.pow((dirY - 0.42) * 4.5, 2)) *
          Math.max(0, dirZ) *
          1.35;

        // Vertical cyan terminal light blade behind the bus (-Z direction)
        const cyanBlade =
          Math.exp(-Math.pow(dirX * 10.0, 2)) *
          THREE.MathUtils.smoothstep(-dirZ, 0.42, 0.94) *
          THREE.MathUtils.smoothstep(dirY, 0.02, 0.55);

        // Subtle warm crimson accent light restricted to low side angle (-X wall)
        const magentaWash =
          Math.exp(-Math.pow((dirY - 0.18) * 5.0, 2)) *
          THREE.MathUtils.smoothstep(-dirX, 0.35, 0.95) *
          0.65;

        const softboxPeak = box1 * 7.5 + box2 * 5.2;
        r += softboxPeak * 0.96 + frontFill * 0.88 + cyanBlade * 0.85 + magentaWash * 1.45;
        g += softboxPeak * 0.98 + frontFill * 0.94 + cyanBlade * 6.8 + magentaWash * 0.25;
        b += softboxPeak * 1.04 + frontFill * 1.05 + cyanBlade * 9.2 + magentaWash * 0.62;
      }

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1;
    }
  }

  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    half[i] = THREE.DataUtils.toHalfFloat(Math.min(65500, Math.max(0, data[i])));
  }
  const tex = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export interface OutdoorHdriParams {
  sunDir: THREE.Vector3;
  elevationDeg: number;
  nightFactor: number;
  isRain: boolean;
  isOvercast: boolean;
}

/**
 * Generates an HDR equirectangular outdoor sky + clouds + sun disk + horizon bounce environment map
 * synced to time-of-day and weather so vehicle windows, clearcoat paint, chrome, and wet roads
 * reflect authentic sky gradients, HDR sun highlights, and city lights.
 */
export function buildOutdoorSkyHdriTexture(
  params: OutdoorHdriParams,
  width = 256,
  height = 128
): THREE.DataTexture {
  const data = new Float32Array(width * height * 4);
  const { sunDir, elevationDeg, nightFactor, isRain, isOvercast } = params;

  const warmFactor = THREE.MathUtils.clamp(1 - Math.abs(elevationDeg - 7) / 16, 0, 1);
  const weatherMute = isRain ? 0.62 : isOvercast ? 0.44 : 0.0;

  const zenithDay = new THREE.Color(0.24, 0.56, 1.18).lerp(new THREE.Color(0.42, 0.52, 0.64), weatherMute);
  const zenithSunset = new THREE.Color(0.22, 0.3, 0.62);
  const zenithNight = new THREE.Color(0.015, 0.028, 0.075);
  const zenithCol = zenithDay.clone().lerp(zenithSunset, warmFactor * 0.72).lerp(zenithNight, nightFactor);

  const horizonDay = new THREE.Color(0.68, 0.88, 1.18).lerp(new THREE.Color(0.55, 0.62, 0.7), weatherMute);
  const horizonSunset = new THREE.Color(1.45, 0.68, 0.38);
  const horizonNight = new THREE.Color(0.045, 0.08, 0.16);
  const horizonCol = horizonDay.clone().lerp(horizonSunset, warmFactor * 0.82).lerp(horizonNight, nightFactor);

  const groundDay = new THREE.Color(0.18, 0.21, 0.24);
  const groundNight = new THREE.Color(0.03, 0.04, 0.07);
  const groundCol = groundDay.clone().lerp(groundNight, nightFactor);

  const cloudBright = new THREE.Color(1.3, 1.32, 1.35)
    .lerp(new THREE.Color(1.55, 0.94, 0.68), warmFactor * 0.78)
    .lerp(new THREE.Color(0.55, 0.62, 0.7), weatherMute)
    .lerp(new THREE.Color(0.07, 0.1, 0.18), nightFactor);

  const sunPeakColor = new THREE.Color(18.0, 16.5, 13.5)
    .lerp(new THREE.Color(20.0, 9.5, 3.8), warmFactor * 0.85)
    .lerp(new THREE.Color(1.2, 1.6, 2.8), nightFactor);
  const sunClearMult = isRain ? 0.16 : isOvercast ? 0.28 : 1.0;

  const dir = new THREE.Vector3();

  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    const phi = (1 - v) * Math.PI;
    const dirY = Math.cos(phi);
    const sinPhi = Math.sin(phi);

    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width;
      const theta = u * Math.PI * 2;
      dir.set(-sinPhi * Math.sin(theta), dirY, -sinPhi * Math.cos(theta));

      let r: number;
      let g: number;
      let b: number;

      if (dirY >= 0) {
        const altCurve = Math.pow(dirY, 0.52);
        r = THREE.MathUtils.lerp(horizonCol.r, zenithCol.r, altCurve);
        g = THREE.MathUtils.lerp(horizonCol.g, zenithCol.g, altCurve);
        b = THREE.MathUtils.lerp(horizonCol.b, zenithCol.b, altCurve);

        // Volumetric sunlit clouds projected cleanly across mid-upper sky dome
        if (dirY > 0.04) {
          const cu = dir.x / (dirY + 0.22);
          const cv = dir.z / (dirY + 0.22);
          const n = fbmCloud(cu * 1.45 + 3.1, cv * 1.45 + 7.4);
          const coverThreshold = isRain ? 0.28 : isOvercast ? 0.34 : 0.49;
          const cloudAmt = THREE.MathUtils.smoothstep(n, coverThreshold, coverThreshold + 0.28) *
            THREE.MathUtils.smoothstep(dirY, 0.04, 0.24);
          r = THREE.MathUtils.lerp(r, cloudBright.r, cloudAmt * 0.72);
          g = THREE.MathUtils.lerp(g, cloudBright.g, cloudAmt * 0.72);
          b = THREE.MathUtils.lerp(b, cloudBright.b, cloudAmt * 0.72);
        }

        // Urban twilight & night streetlight skyline band near horizon
        if (dirY < 0.14 && (nightFactor > 0.15 || warmFactor > 0.35)) {
          const cityBand = THREE.MathUtils.smoothstep(0.14, 0.0, dirY);
          const spark = Math.pow(hash2d(Math.floor(u * 90), Math.floor(v * 35)), 4.0);
          const glowStr = (nightFactor * 1.15 + warmFactor * 0.3) * cityBand * (0.35 + spark * 1.8);
          r += glowStr * 1.05;
          g += glowStr * 0.68;
          b += glowStr * 0.34;
        }
      } else {
        const gDepth = THREE.MathUtils.clamp(-dirY * 3.0, 0, 1);
        r = THREE.MathUtils.lerp(horizonCol.r * 0.52, groundCol.r, gDepth);
        g = THREE.MathUtils.lerp(horizonCol.g * 0.52, groundCol.g, gDepth);
        b = THREE.MathUtils.lerp(horizonCol.b * 0.52, groundCol.b, gDepth);
      }

      // HDR Solar Disk + Corona Specular Peak
      const sunDot = Math.max(0, dir.dot(sunDir));
      const corona = Math.pow(sunDot, 18) * 1.4 * sunClearMult;
      const disk = Math.pow(sunDot, 360) * sunClearMult;
      r += sunPeakColor.r * disk + sunPeakColor.r * 0.09 * corona;
      g += sunPeakColor.g * disk + sunPeakColor.g * 0.09 * corona;
      b += sunPeakColor.b * disk + sunPeakColor.b * 0.09 * corona;

      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 1;
    }
  }

  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    half[i] = THREE.DataUtils.toHalfFloat(Math.min(65500, Math.max(0, data[i])));
  }
  const tex = new THREE.DataTexture(half, width, height, THREE.RGBAFormat, THREE.HalfFloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
