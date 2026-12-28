import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { buildOutdoorSkyHdriTexture, buildShowroomHdriTexture } from './hdriEnvironment';
import type { GraphicsQuality, TimeOfDay, WeatherMode } from '../types/game';

/**
 * Strips NaN / Inf and extreme HalfFloat specular spikes before UnrealBloomPass
 * mip blurs so no single pixel can ever poison a bloom blur kernel.
 */
const HdrSanitizeShader = {
  uniforms: {
    tDiffuse: { value: null },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    float sanitizeChan(float v) {
      return (v >= 0.0 && v <= 65000.0) ? min(v, 18.0) : 0.0;
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(
        sanitizeChan(c.r),
        sanitizeChan(c.g),
        sanitizeChan(c.b),
        clamp(c.a, 0.0, 1.0)
      );
    }
  `,
};

/**
 * Combined Filmic Color Grading (Lift/Gamma/Gain, S-curve Contrast, Vibrance, Saturation),
 * Screen-Space Volumetric Sun Shafts (Crepuscular Rays), Edge-Clarity Unsharp Filter,
 * High-Speed Radial Blur, and Subtle Optical Vignette.
 */
const CinematicVolumetricGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurAmount: { value: 0.0 },
    uVignette: { value: 0.08 },
    uSharpness: { value: 0.16 },
    uTexelSize: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.72) },
    uVolumetricIntensity: { value: 0.0 },
    uVolumetricColor: { value: new THREE.Vector3(1.0, 0.85, 0.62) },
    uLift: { value: new THREE.Vector3(-0.004, -0.001, 0.006) },
    uGamma: { value: new THREE.Vector3(1.0, 1.0, 1.0) },
    uGain: { value: new THREE.Vector3(1.02, 1.01, 1.0) },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.04 },
    uVibrance: { value: 0.12 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uBlurAmount;
    uniform float uVignette;
    uniform float uSharpness;
    uniform vec2 uTexelSize;
    uniform vec2 uSunScreenPos;
    uniform float uVolumetricIntensity;
    uniform vec3 uVolumetricColor;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrance;
    varying vec2 vUv;

    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      vec3 rgb = max(base.rgb, vec3(0.0));

      // 1. Subtle luminance-clamped unsharp clarity filter when cruising calmly
      if (uSharpness > 0.001 && uBlurAmount < 0.08) {
        vec3 n = texture2D(tDiffuse, clamp(vUv + vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb;
        vec3 s = texture2D(tDiffuse, clamp(vUv - vec2(0.0, uTexelSize.y), 0.001, 0.999)).rgb;
        vec3 e = texture2D(tDiffuse, clamp(vUv + vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
        vec3 w = texture2D(tDiffuse, clamp(vUv - vec2(uTexelSize.x, 0.0), 0.001, 0.999)).rgb;
        vec3 blurTap = (n + s + e + w) * 0.25;
        vec3 detail = clamp(rgb - blurTap, vec3(-0.075), vec3(0.075));
        float sharpMix = uSharpness * (1.0 - smoothstep(0.0, 0.08, uBlurAmount));
        rgb = max(rgb + detail * sharpMix, vec3(0.0));
      }

      vec2 center = vec2(0.5, 0.5);
      vec2 delta = vUv - center;
      float dist = length(delta);

      // 2. Gentle high-speed outer rim radial motion sense
      float edgeMask = smoothstep(0.46, 0.96, dist);
      float strength = uBlurAmount * edgeMask;
      if (strength > 0.0015) {
        vec2 stepVec = delta * strength * 0.028;
        vec3 accum = rgb;
        accum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.4, 0.001, 0.999)).rgb;
        accum += texture2D(tDiffuse, clamp(vUv - stepVec * 0.8, 0.001, 0.999)).rgb;
        accum += texture2D(tDiffuse, clamp(vUv + stepVec * 0.4, 0.001, 0.999)).rgb;
        accum += texture2D(tDiffuse, clamp(vUv + stepVec * 0.8, 0.001, 0.999)).rgb;
        rgb = accum / 5.0;
      }

      // 3. Screen-Space Volumetric Sun Shafts (Crepuscular Rays occluded by buildings/bus roof)
      if (uVolumetricIntensity > 0.002) {
        vec2 toSun = uSunScreenPos - vUv;
        float sunDist = length(toSun);
        float radialFalloff = 1.0 - smoothstep(0.05, 1.15, sunDist);
        if (radialFalloff > 0.001) {
          vec2 rayStep = toSun * 0.145;
          vec2 sampleUv = vUv;
          float rayAccum = 0.0;
          float weight = 1.0;
          for (int i = 0; i < 3; i++) {
            sampleUv += rayStep;
            vec3 tap = texture2D(tDiffuse, clamp(sampleUv, 0.002, 0.998)).rgb;
            float luma = dot(tap, vec3(0.2126, 0.7152, 0.0722));
            float skyOcc = smoothstep(0.46, 0.98, luma);
            rayAccum += skyOcc * weight;
            weight *= 0.76;
          }
          rgb += uVolumetricColor * (rayAccum / 2.25) * uVolumetricIntensity * radialFalloff;
        }
      }

      // 4. Filmic Color Grading (Lift / Gamma / Gain + S-Curve Contrast + Vibrance + Saturation)
      vec3 graded = max((rgb + uLift) * uGain, vec3(0.0));
      graded = pow(max(graded, vec3(0.0001)), 1.0 / max(uGamma, vec3(0.5)));

      // Smooth highlight-safe contrast curve around mid-grey pivot
      float lumaVal = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      float contrastPivot = 0.18;
      vec3 contrasted = contrastPivot + (graded - contrastPivot) * uContrast;
      graded = mix(graded, max(contrasted, vec3(0.0)), 1.0 - smoothstep(0.05, 1.6, lumaVal));

      // Perceptual Vibrance (boosts muted paints without clipping already-saturated neon signs)
      float maxC = max(graded.r, max(graded.g, graded.b));
      float minC = min(graded.r, min(graded.g, graded.b));
      float sat = maxC - minC;
      float vibAmt = uVibrance * (1.0 - clamp(sat * 1.4, 0.0, 1.0));
      float luma2 = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      graded = mix(vec3(luma2), graded, clamp(uSaturation + vibAmt, 0.4, 1.45));

      // 5. Gentle optical vignette without darkening the driving road
      float vig = 1.0 - smoothstep(0.68, 1.25, dist) * uVignette;
      rgb = max(graded * vig, vec3(0.0));
      gl_FragColor = vec4(rgb, base.a);
    }
  `,
};

// Scale Preetham Sky output luminance so daylight sky stays vibrant azure instead of clipping into whiteout bloom
function attachSkyGainControl(mat: THREE.ShaderMaterial): { uSkyGain: { value: number } } {
  const skyGainUniform = { value: 0.44 };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyGain = skyGainUniform;
    shader.fragmentShader =
      'uniform float uSkyGain;\n' +
      shader.fragmentShader.replace(
        'gl_FragColor = vec4( retColor, 1.0 );',
        'gl_FragColor = vec4( clamp(retColor * uSkyGain, vec3(0.0), vec3(16.0)), 1.0 );'
      );
  };
  mat.customProgramCacheKey = () => 'calibrated_sky_v2';
  return { uSkyGain: skyGainUniform };
}

export interface AtmosphereRefs {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  ambientLight: THREE.AmbientLight;
  sky: Sky;
  fog: THREE.FogExp2;
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
  speedBlurPass: ShaderPass;
  sunElevationDeg: number;
  nightFactor: number;
  wetness: number;
  clockHours: number;
  update: (
    dt: number,
    timeMode: TimeOfDay,
    weather: WeatherMode,
    busX: number,
    busY: number,
    busZ: number,
    speedKmh: number,
    inMenu: boolean,
    onNightFactorChange?: (nightFactor: number, wetness: number) => void
  ) => void;
  setQuality: (quality: GraphicsQuality) => void;
  resize: (width: number, height: number) => void;
}

export function createAtmospherePipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  initialQuality: GraphicsQuality
): AtmosphereRefs {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const sky = new Sky();
  sky.scale.setScalar(3800);
  const skyGainCtrl = attachSkyGainControl(sky.material);
  scene.add(sky);

  const fog = new THREE.FogExp2('#8eb8de', 0.00018);
  scene.fog = fog;

  const ambientLight = new THREE.AmbientLight('#9cb8d8', 0.14);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight('#c4e0ff', '#455142', 0.42);
  scene.add(hemiLight);

  // Tightly quantized high-density Soft Shadow Cascade around the bus for smooth penumbra
  const sunLight = new THREE.DirectionalLight('#fff5e6', 1.82);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.near = 4;
  sunLight.shadow.camera.far = 300;
  const shadowSpan = 48;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00028;
  sunLight.shadow.normalBias = 0.02;
  sunLight.shadow.radius = 2.6;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  let activeEnvRT: THREE.WebGLRenderTarget | null = null;
  let showroomEnvRT: THREE.WebGLRenderTarget | null = null;
  let lastHdriKey = '';

  const initPr = Math.min(window.devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(initPr);

  // Single-sampled HalfFloat HDR target avoids ANGLE D3D11 RGBA16F MSAA resolve NaN tiles;
  // FXAAPass after OutputPass delivers crisp anti-aliased edges on all GPUs.
  const hdrTarget = new THREE.WebGLRenderTarget(
    Math.max(1, Math.floor(window.innerWidth * initPr)),
    Math.max(1, Math.floor(window.innerHeight * initPr)),
    {
      type: THREE.HalfFloatType,
      samples: 0,
    }
  );
  const composer = new EffectComposer(renderer, hdrTarget);
  composer.setPixelRatio(initPr);
  composer.setSize(window.innerWidth, window.innerHeight);

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const sanitizePass = new ShaderPass(HdrSanitizeShader);
  composer.addPass(sanitizePass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth * initPr, window.innerHeight * initPr),
    0.09,
    0.26,
    1.38
  );
  composer.addPass(bloomPass);

  const speedBlurPass = new ShaderPass(CinematicVolumetricGradeShader);
  composer.addPass(speedBlurPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const fxaaPass = new ShaderPass(FXAAShader);
  composer.addPass(fxaaPass);

  let cycleHours = 9.8;
  let smoothBlur = 0;
  let smoothVolIntensity = 0;
  let currentQuality: GraphicsQuality = initialQuality;
  const sunVec = new THREE.Vector3();
  const lightDirScratch = new THREE.Vector3();
  const sunWorldProj = new THREE.Vector3();
  const camForward = new THREE.Vector3();
  const scratchColA = new THREE.Color();
  const scratchColB = new THREE.Color();
  const scratchColC = new THREE.Color();
  const colDaySun = new THREE.Color('#fff6ea');
  const colWarmSun = new THREE.Color('#ff8e4d');
  const colNightMoon = new THREE.Color('#80a4e8');
  const colSkyDay = new THREE.Color('#b6d6f6');
  const colSkyWarm = new THREE.Color('#f7a278');
  const colSkyNight = new THREE.Color('#13223d');
  const colGndDay = new THREE.Color('#5a6b54');
  const colGndNight = new THREE.Color('#0c1424');

  const updateTexelUniform = (w: number, h: number, pr: number) => {
    const invW = 1 / Math.max(1, w * pr);
    const invH = 1 / Math.max(1, h * pr);
    speedBlurPass.uniforms['uTexelSize'].value.set(invW, invH);
    fxaaPass.uniforms['resolution'].value.set(invW, invH);
  };

  const applyStudioHdri = () => {
    if (!showroomEnvRT) {
      const studioTex = buildShowroomHdriTexture(256, 128);
      showroomEnvRT = pmrem.fromEquirectangular(studioTex);
      studioTex.dispose();
    }
    if (scene.environment !== showroomEnvRT.texture) {
      scene.environment = showroomEnvRT.texture;
    }
    scene.environmentIntensity = 0.72;
  };

  const applyOutdoorHdri = (
    elevationDeg: number,
    azimuthDeg: number,
    turbidity: number,
    rayleigh: number,
    mieCoefficient: number,
    mieG: number,
    skyGain: number,
    nightFactor: number,
    isRain: boolean,
    isOvercast: boolean
  ) => {
    skyGainCtrl.uSkyGain.value = skyGain;

    const uniforms = sky.material.uniforms;
    uniforms['turbidity'].value = turbidity;
    uniforms['rayleigh'].value = rayleigh;
    uniforms['mieCoefficient'].value = mieCoefficient;
    uniforms['mieDirectionalG'].value = mieG;

    const phi = THREE.MathUtils.degToRad(90 - elevationDeg);
    const theta = THREE.MathUtils.degToRad(azimuthDeg);
    sunVec.setFromSphericalCoords(1, phi, theta);
    uniforms['sunPosition'].value.copy(sunVec);

    const elevBucket = Math.round(elevationDeg / 4);
    const azimBucket = Math.round(azimuthDeg / 8);
    const nightBucket = Math.round(nightFactor * 5);
    const key = `${elevBucket}_${azimBucket}_${nightBucket}_${isRain ? 1 : 0}_${isOvercast ? 1 : 0}`;
    if (key !== lastHdriKey || scene.environment === showroomEnvRT?.texture || !scene.environment) {
      lastHdriKey = key;
      const hdriTex = buildOutdoorSkyHdriTexture(
        {
          sunDir: sunVec,
          elevationDeg,
          nightFactor,
          isRain,
          isOvercast,
        },
        256,
        128
      );
      const nextRT = pmrem.fromEquirectangular(hdriTex);
      hdriTex.dispose();
      if (activeEnvRT) {
        activeEnvRT.dispose();
      }
      activeEnvRT = nextRT;
      scene.environment = activeEnvRT.texture;
    }

    scene.environmentIntensity = THREE.MathUtils.lerp(
      isRain ? 0.56 : isOvercast ? 0.62 : 0.72,
      0.34,
      nightFactor
    );
  };

  const refs: AtmosphereRefs = {
    sunLight,
    hemiLight,
    ambientLight,
    sky,
    fog,
    composer,
    bloomPass,
    speedBlurPass,
    sunElevationDeg: 42,
    nightFactor: 0,
    wetness: 0,
    clockHours: 9.8,

    setQuality(quality: GraphicsQuality) {
      currentQuality = quality;
      let maxPr = 1.25;
      if (quality === 'low') {
        maxPr = 1.0;
        sunLight.castShadow = false;
        bloomPass.enabled = false;
        fxaaPass.enabled = false;
        speedBlurPass.enabled = true;
        speedBlurPass.uniforms['uSharpness'].value = 0.0;
      } else if (quality === 'medium') {
        maxPr = 1.0;
        sunLight.castShadow = true;
        if (sunLight.shadow.mapSize.x !== 1024) {
          sunLight.shadow.mapSize.set(1024, 1024);
          sunLight.shadow.map?.dispose();
          sunLight.shadow.map = null;
        }
        bloomPass.enabled = true;
        fxaaPass.enabled = true;
        speedBlurPass.enabled = true;
        speedBlurPass.uniforms['uSharpness'].value = 0.0;
      } else if (quality === 'high') {
        maxPr = 1.15;
        sunLight.castShadow = true;
        if (sunLight.shadow.mapSize.x !== 1024) {
          sunLight.shadow.mapSize.set(1024, 1024);
          sunLight.shadow.map?.dispose();
          sunLight.shadow.map = null;
        }
        bloomPass.enabled = true;
        fxaaPass.enabled = true;
        speedBlurPass.enabled = true;
        speedBlurPass.uniforms['uSharpness'].value = 0.0;
      } else {
        maxPr = 1.5;
        sunLight.castShadow = true;
        if (sunLight.shadow.mapSize.x !== 2048) {
          sunLight.shadow.mapSize.set(2048, 2048);
          sunLight.shadow.map?.dispose();
          sunLight.shadow.map = null;
        }
        bloomPass.enabled = true;
        fxaaPass.enabled = true;
        speedBlurPass.enabled = true;
        speedBlurPass.uniforms['uSharpness'].value = 0.16;
      }

      const pr = Math.min(window.devicePixelRatio || 1, maxPr);
      renderer.setPixelRatio(pr);
      composer.setPixelRatio(pr);
      composer.setSize(window.innerWidth, window.innerHeight);
      updateTexelUniform(window.innerWidth, window.innerHeight, pr);
    },

    resize(width: number, height: number) {
      const pr = renderer.getPixelRatio();
      renderer.setSize(width, height);
      composer.setPixelRatio(pr);
      composer.setSize(width, height);
      updateTexelUniform(width, height, pr);
    },

    update(dt, timeMode, weather, busX, busY, busZ, speedKmh, inMenu, onNightFactorChange) {
      if (timeMode === 'cycle') {
        cycleHours = (cycleHours + dt * 0.06) % 24;
      } else if (timeMode === 'morning') {
        cycleHours = 9.8;
      } else if (timeMode === 'noon') {
        cycleHours = 13.4;
      } else if (timeMode === 'sunset') {
        cycleHours = 17.85;
      } else if (timeMode === 'night') {
        cycleHours = 22.3;
      }
      refs.clockHours = cycleHours;

      const dayAngle = ((cycleHours - 6) / 24) * Math.PI * 2;
      const elevationDeg = Math.sin(dayAngle) * 62;
      const azimuthDeg = 120 + (cycleHours / 24) * 180;
      refs.sunElevationDeg = elevationDeg;

      const isRain = weather === 'rain';
      const isOvercast = weather === 'overcast' || isRain;
      const wetness = inMenu ? 0 : isRain ? 1.0 : isOvercast ? 0.28 : 0.0;
      refs.wetness = wetness;

      const nightFactor = inMenu
        ? 0.22
        : THREE.MathUtils.clamp((6 - elevationDeg) / 14, 0, 1);
      refs.nightFactor = nightFactor;

      sky.visible = !inMenu;

      const u = speedBlurPass.uniforms;

      if (inMenu) {
        fog.color.set('#0e131e');
        fog.density = 0.0085;
        sunLight.visible = false;
        sunLight.castShadow = false;
        sunLight.intensity = 0.24;
        sunLight.position.set(busX + 18, busY + 34, busZ + 22);
        sunLight.target.position.set(busX, busY, busZ);
        sunLight.target.updateMatrixWorld();
        hemiLight.color.set('#b8d4ff');
        hemiLight.groundColor.set('#1e2433');
        hemiLight.intensity = 0.36;
        ambientLight.intensity = 0.24;
        renderer.toneMappingExposure = 0.94;
        bloomPass.threshold = 1.15;
        bloomPass.strength = 0.16;
        bloomPass.radius = 0.32;
        smoothBlur = 0;
        smoothVolIntensity = 0;
        u['uBlurAmount'].value = 0;
        u['uVignette'].value = 0.08;
        u['uVolumetricIntensity'].value = 0.0;
        // Showroom Luxury Bus Showcase Color Grade
        (u['uLift'].value as THREE.Vector3).set(-0.006, -0.002, 0.007);
        (u['uGamma'].value as THREE.Vector3).set(1.0, 1.0, 1.02);
        (u['uGain'].value as THREE.Vector3).set(1.03, 1.02, 1.04);
        u['uContrast'].value = 1.09;
        u['uSaturation'].value = 1.04;
        u['uVibrance'].value = 0.14;

        applyStudioHdri();
        onNightFactorChange?.(nightFactor, 0);
        return;
      }

      sunLight.visible = true;
      sunLight.castShadow = currentQuality !== 'low';
      const turbidity = isOvercast
        ? 9.5
        : THREE.MathUtils.lerp(1.6, 6.2, THREE.MathUtils.clamp(1 - Math.abs(elevationDeg) / 32, 0, 1));
      const rayleigh = isOvercast
        ? 0.72
        : THREE.MathUtils.lerp(1.85, 2.9, THREE.MathUtils.clamp(1 - elevationDeg / 45, 0, 1));
      const warmFactor = THREE.MathUtils.clamp(1 - Math.abs(elevationDeg - 7) / 16, 0, 1);
      const skyGain = THREE.MathUtils.lerp(
        isRain ? 0.34 : isOvercast ? 0.38 : THREE.MathUtils.lerp(0.38, 0.50, warmFactor),
        0.86,
        nightFactor
      );

      applyOutdoorHdri(
        Math.max(elevationDeg, -5),
        azimuthDeg,
        turbidity,
        rayleigh,
        isOvercast ? 0.005 : 0.0024,
        0.8,
        skyGain,
        nightFactor,
        isRain,
        isOvercast
      );

      const lightDir = lightDirScratch.copy(sunVec);
      if (elevationDeg < 2) {
        lightDir.set(-0.35, 0.65, -0.55).normalize();
      }
      const texelSize = (shadowSpan * 2) / (sunLight.shadow.mapSize.x || 1536);
      const snapX = Math.round(busX / texelSize) * texelSize;
      const snapZ = Math.round(busZ / texelSize) * texelSize;
      sunLight.target.position.set(snapX, busY, snapZ);
      sunLight.position.set(
        snapX + lightDir.x * 165,
        busY + Math.max(lightDir.y, 0.12) * 165,
        snapZ + lightDir.z * 165
      );
      sunLight.target.updateMatrixWorld();

      const dayIntensity = isRain ? 0.92 : isOvercast ? 1.18 : 1.84;
      const nightMoonIntensity = 0.42;
      sunLight.intensity = THREE.MathUtils.lerp(dayIntensity, nightMoonIntensity, nightFactor);

      sunLight.color
        .copy(colDaySun)
        .lerp(colWarmSun, warmFactor * (1 - nightFactor))
        .lerp(colNightMoon, nightFactor);

      hemiLight.color
        .copy(colSkyDay)
        .lerp(colSkyWarm, warmFactor * 0.55)
        .lerp(colSkyNight, nightFactor);
      hemiLight.groundColor.copy(colGndDay).lerp(colGndNight, nightFactor);
      hemiLight.intensity = THREE.MathUtils.lerp(isOvercast ? 0.58 : 0.56, 0.28, nightFactor);
      ambientLight.intensity = 0.24;

      // Height-modulated Volumetric Fog Density (thinner crystal alpine peak air vs lush valley mist)
      scratchColA.set(isRain ? '#5b6c7d' : isOvercast ? '#8496a8' : '#8bb7e0');
      scratchColB.set(isOvercast ? '#6d626e' : '#cc8464');
      scratchColC.set('#070e1b');
      fog.color
        .copy(scratchColA)
        .lerp(scratchColB, warmFactor * 0.78)
        .lerp(scratchColC, nightFactor);

      const altAtten = Math.exp(-Math.max(0, busY - 15) * 0.0045);
      const baseFog = isRain ? 0.00086 : isOvercast ? 0.00046 : THREE.MathUtils.lerp(0.00018, 0.00028, warmFactor);
      const qualityFogBump = currentQuality === 'low' ? 1.15 : 1.0;
      fog.density = THREE.MathUtils.lerp(baseFog, baseFog * 1.15, nightFactor) * altAtten * qualityFogBump;

      renderer.toneMappingExposure = THREE.MathUtils.lerp(
        isRain ? 0.84 : 0.88,
        1.06,
        nightFactor
      );

      bloomPass.threshold = THREE.MathUtils.lerp(1.48, 0.94, nightFactor);
      bloomPass.strength = THREE.MathUtils.lerp(0.07, 0.26, nightFactor);
      bloomPass.radius = THREE.MathUtils.lerp(0.22, 0.36, nightFactor);

      // Project sun direction onto camera screen space for dynamic Volumetric Sun Shafts
      sunWorldProj.copy(camera.position).addScaledVector(sunVec, 4000).project(camera);
      u['uSunScreenPos'].value.set(sunWorldProj.x * 0.5 + 0.5, sunWorldProj.y * 0.5 + 0.5);
      camera.getWorldDirection(camForward);
      const lookAlign = THREE.MathUtils.smoothstep(camForward.dot(sunVec), 0.18, 0.88);
      const dayShaftAllow = (1 - nightFactor) * (isRain ? 0.08 : isOvercast ? 0.22 : 1.0);
      const targetShafts =
        currentQuality === 'low'
          ? 0
          : lookAlign * dayShaftAllow * THREE.MathUtils.lerp(0.11, 0.34, warmFactor);
      smoothVolIntensity += (targetShafts - smoothVolIntensity) * Math.min(1, dt * 6);
      u['uVolumetricIntensity'].value = smoothVolIntensity;
      (u['uVolumetricColor'].value as THREE.Vector3).set(
        THREE.MathUtils.lerp(0.92, 1.12, warmFactor),
        THREE.MathUtils.lerp(0.95, 0.78, warmFactor),
        THREE.MathUtils.lerp(1.0, 0.50, warmFactor)
      );

      // Real-time Filmic Color Grading LUT blend across Day / Golden Sunset / Rain / Night
      const rShift = warmFactor * 0.015;
      const liftR = THREE.MathUtils.lerp(0.002, -0.002, nightFactor);
      const liftG = THREE.MathUtils.lerp(0.002, 0.001, nightFactor);
      const liftB = THREE.MathUtils.lerp(0.004, 0.012, Math.max(nightFactor, warmFactor * 0.6));
      (u['uLift'].value as THREE.Vector3).set(liftR, liftG, liftB);

      const gainR = THREE.MathUtils.lerp(1.03 + rShift * 4.5, 0.96, nightFactor) - (isRain ? 0.04 : 0);
      const gainG = THREE.MathUtils.lerp(1.01, 0.98, nightFactor);
      const gainB = THREE.MathUtils.lerp(0.98 - warmFactor * 0.09, 1.08, Math.max(nightFactor, isRain ? 0.55 : 0));
      (u['uGain'].value as THREE.Vector3).set(gainR, gainG, gainB);
      (u['uGamma'].value as THREE.Vector3).set(1.02, 1.01, 1.01);

      u['uContrast'].value = THREE.MathUtils.lerp(isOvercast ? 1.05 : 1.08, 1.11, Math.max(warmFactor, nightFactor));
      u['uSaturation'].value = isRain ? 0.89 : isOvercast ? 0.93 : THREE.MathUtils.lerp(1.03, 1.07, warmFactor);
      u['uVibrance'].value = isRain ? 0.08 : THREE.MathUtils.lerp(0.11, 0.16, Math.max(warmFactor, nightFactor));

      const targetBlur = THREE.MathUtils.clamp((speedKmh - 52) / 55, 0, 1) * 0.22;
      smoothBlur += (targetBlur - smoothBlur) * Math.min(1, dt * 6);
      u['uBlurAmount'].value = smoothBlur;
      u['uVignette'].value = 0.09;

      onNightFactorChange?.(nightFactor, wetness);
    },
  };

  refs.setQuality(initialQuality);
  return refs;
}
