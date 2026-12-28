import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface PlanarReflectorOptions {
  width: number;
  height: number;
  textureSize: number;
  reflectStrength: number;
  fresnelPower?: number;
  blurRadiusPx?: number;
  puddleMode?: boolean;
  edgeFade?: boolean;
  tintColor?: THREE.ColorRepresentation;
  intervalFrames?: number;
  onBeforePass?: () => (() => void) | void;
}

export interface PlanarReflectorHandle {
  reflector: Reflector;
  setStrength: (strength: number) => void;
  setTint: (color: THREE.ColorRepresentation) => void;
  setTime: (sec: number) => void;
  dispose: () => void;
}

/**
 * Linear-HDR Fresnel Planar Reflector Shader.
 * Outputs linear scene color without premature toneMapping/colorspace so EffectComposer's
 * HalfFloat buffer + ACES Filmic OutputPass preserve exact specular dynamic range, soft blur,
 * Schlick Fresnel grazing intensity, and optional procedural rain puddles.
 */
const FresnelPlanarReflectorShader = {
  name: 'FresnelPlanarReflectorShader',
  uniforms: {
    color: { value: new THREE.Color('#dbeafe') },
    tDiffuse: { value: null },
    textureMatrix: { value: new THREE.Matrix4() },
    uReflectStrength: { value: 0.28 },
    uFresnelPower: { value: 2.6 },
    uBlurStep: { value: 0.0018 },
    uPuddleMode: { value: 0.0 },
    uEdgeFade: { value: 0.0 },
    uTime: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vProjUv;
    varying vec2 vPlaneUv;
    varying vec3 vWorldPos;

    void main() {
      vPlaneUv = uv;
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      vProjUv = textureMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float uReflectStrength;
    uniform float uFresnelPower;
    uniform float uBlurStep;
    uniform float uPuddleMode;
    uniform float uEdgeFade;
    uniform float uTime;

    varying vec4 vProjUv;
    varying vec2 vPlaneUv;
    varying vec3 vWorldPos;

    float hash2(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
    }

    float vnoise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash2(i);
      float b = hash2(i + vec2(1.0, 0.0));
      float c = hash2(i + vec2(0.0, 1.0));
      float d = hash2(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbmPuddle(vec2 p) {
      return 0.58 * vnoise(p) + 0.30 * vnoise(p * 2.17 + 4.3) + 0.12 * vnoise(p * 4.41 + 9.7);
    }

    void main() {
      vec2 uv = vProjUv.xy / max(0.0001, vProjUv.w);

      // Gentle water-ripple UV micro-perturbation when rendering wet puddles or harbor mirror
      float ripple = 0.0;
      if (uPuddleMode > 0.25) {
        ripple = (vnoise(vWorldPos.xz * 2.6 + vec2(uTime * 1.6, -uTime * 1.1)) - 0.5) * 0.0028;
      }

      // 5-tap softened glossy reflection sample
      vec2 b = vec2(uBlurStep);
      vec3 refl = texture2D(tDiffuse, clamp(uv + vec2(ripple), 0.001, 0.999)).rgb * 0.36;
      refl += texture2D(tDiffuse, clamp(uv + vec2( b.x,  b.y) + vec2(ripple), 0.001, 0.999)).rgb * 0.16;
      refl += texture2D(tDiffuse, clamp(uv + vec2(-b.x,  b.y) + vec2(ripple), 0.001, 0.999)).rgb * 0.16;
      refl += texture2D(tDiffuse, clamp(uv + vec2( b.x, -b.y) + vec2(ripple), 0.001, 0.999)).rgb * 0.16;
      refl += texture2D(tDiffuse, clamp(uv + vec2(-b.x, -b.y) + vec2(ripple), 0.001, 0.999)).rgb * 0.16;

      vec3 toCam = cameraPosition - vWorldPos;
      float toCamLen = length(toCam);
      vec3 viewDir = toCamLen > 0.001 ? toCam / toCamLen : vec3(0.0, 1.0, 0.0);
      float ndv = clamp(abs(viewDir.y), 0.0, 0.999);
      float fresnel = mix(0.26, 1.0, pow(max(1.0 - ndv, 0.001), uFresnelPower));
      refl = clamp(max(refl, vec3(0.0)), vec3(0.0), vec3(10.0));

      float mask = uReflectStrength * fresnel;

      if (uPuddleMode > 0.5) {
        // Organic rain-soaked tire-track & puddle patch modulation along asphalt
        float pNoise = fbmPuddle(vWorldPos.xz * 0.075);
        float puddle = smoothstep(0.32, 0.62, pNoise);
        mask *= mix(0.28, 1.15, puddle);
      }

      if (uEdgeFade > 0.5) {
        vec2 centered = vPlaneUv * 2.0 - 1.0;
        float dist = length(centered);
        mask *= 1.0 - smoothstep(0.48, 0.98, dist);
      }

      if (mask < 0.01) discard;
      gl_FragColor = vec4(refl * color, clamp(mask, 0.0, 0.86));
    }
  `,
};

export function createPlanarReflector(opts: PlanarReflectorOptions): PlanarReflectorHandle {
  const geo = new THREE.PlaneGeometry(opts.width, opts.height);
  const reflector = new Reflector(geo, {
    color: opts.tintColor ?? '#e2e8f0',
    textureWidth: opts.textureSize,
    textureHeight: opts.textureSize,
    clipBias: 0.003,
    shader: FresnelPlanarReflectorShader,
    multisample: 0,
  });

  reflector.rotation.x = -Math.PI / 2;
  const mat = reflector.material as THREE.ShaderMaterial;
  mat.transparent = true;
  mat.depthWrite = false;
  mat.uniforms.uReflectStrength.value = opts.reflectStrength;
  mat.uniforms.uFresnelPower.value = opts.fresnelPower ?? 2.6;
  mat.uniforms.uBlurStep.value = (opts.blurRadiusPx ?? 1.8) / Math.max(128, opts.textureSize);
  mat.uniforms.uPuddleMode.value = opts.puddleMode ? 1.0 : 0.0;
  mat.uniforms.uEdgeFade.value = opts.edgeFade ? 1.0 : 0.0;

  // Throttle heavy mirror re-renders smoothly & allow scene distance-culling hooks
  const intervalFrames = Math.max(1, opts.intervalFrames ?? 1);
  let frameCounter = 1;
  const origBeforeRender = reflector.onBeforeRender;
  reflector.onBeforeRender = function (renderer, scene, camera, geometry, material, group) {
    if (frameCounter % intervalFrames !== 0) {
      frameCounter++;
      return;
    }
    frameCounter++;
    const restore = opts.onBeforePass?.();
    origBeforeRender.call(this, renderer, scene, camera, geometry, material, group);
    restore?.();
  };

  return {
    reflector,
    setStrength(strength: number) {
      mat.uniforms.uReflectStrength.value = strength;
    },
    setTint(color: THREE.ColorRepresentation) {
      (mat.uniforms.color.value as THREE.Color).set(color);
    },
    setTime(sec: number) {
      mat.uniforms.uTime.value = sec;
    },
    dispose() {
      geo.dispose();
      reflector.dispose();
    },
  };
}
