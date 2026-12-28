import * as THREE from 'three';
import type { TextureLibrary } from './textures';

export interface AnimatedWaterRefs {
  material: THREE.MeshPhysicalMaterial;
  update: (elapsedSec: number, nightFactor: number, wetness: number) => void;
}

/**
 * Creates a real-time animated coastal & harbor water PBR material using MeshPhysicalMaterial
 * enhanced with multi-directional world-space GLSL harmonic wave normals, subtle crest shimmer,
 * solar/lunar sparkle highlights, and day-to-night depth color transitions.
 * Preserves HDRI reflections, directional shadows, and FogExp2 horizon blending while clamping
 * specular values cleanly for ANGLE D3D11 compatibility.
 */
export function createAnimatedWaterMaterial(textures: TextureLibrary): AnimatedWaterRefs {
  const uniforms = {
    uTime: { value: 0 },
    uNightFactor: { value: 0 },
    uWetness: { value: 0 },
  };

  const material = new THREE.MeshPhysicalMaterial({
    color: '#0a4a66',
    normalMap: textures.waterNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.09,
    metalness: 0.36,
    clearcoat: 0.92,
    clearcoatRoughness: 0.075,
    ior: 1.333,
    reflectivity: 0.94,
    envMapIntensity: 1.68,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uNightFactor = uniforms.uNightFactor;
    shader.uniforms.uWetness = uniforms.uWetness;

    shader.vertexShader =
      'varying vec3 vWaterWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

    shader.fragmentShader =
      `uniform float uTime;
       uniform float uNightFactor;
       uniform float uWetness;
       varying vec3 vWaterWorldPos;\n` +
      shader.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
           // Natural domain-warped multi-directional ocean swells + wind capillary waves (no checkerboard grid!)
           vec2 wp = vWaterWorldPos.xz;
           float p1 = dot(wp, vec2(0.115, 0.068)) + uTime * 1.15;
           float p2 = dot(wp, vec2(-0.072, 0.158)) + uTime * 1.42;
           float warp = sin(p1) * 1.85 + cos(p2) * 1.45;
           float p3 = dot(wp, vec2(0.41, -0.14)) + warp * 0.55 - uTime * 2.15;
           float p4 = dot(wp, vec2(0.24, -0.78)) + warp * 0.42 + uTime * 2.75;
           float p5 = dot(wp, vec2(-1.45, -1.18)) + uTime * 3.40;
           vec2 grad =
             vec2(0.115, 0.068) * cos(p1) * 0.36 +
             vec2(-0.072, 0.158) * sin(p2) * 0.32 +
             vec2(0.41, -0.14) * cos(p3) * 0.14 +
             vec2(0.24, -0.78) * sin(p4) * 0.09 +
             vec2(-1.45, -1.18) * cos(p5) * 0.025;
           float rainChop = mix(1.0, 1.48, clamp(uWetness, 0.0, 1.0));
           vec3 ripplePerturb = vec3(-grad.x, 0.0, -grad.y) * rainChop;
           normal = normalize(normal + (viewMatrix * vec4(ripplePerturb, 0.0)).xyz);`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           // Realistic harbor turquoise-to-pelagic-navy depth transition + fine wind-streak whitecaps
           vec2 wuv = vWaterWorldPos.xz;
           float streakA = sin(dot(wuv, vec2(0.095, 0.055)) + uTime * 1.1 + sin(wuv.x * 0.035 - wuv.y * 0.028) * 2.4);
           float streakB = sin(dot(wuv, vec2(-0.062, 0.135)) + uTime * 1.35 + cos(wuv.y * 0.042) * 1.8);
           float crestRidge = max(0.0, (streakA + streakB) * 0.5);
           float foamMask = pow(clamp((crestRidge - 0.78) / 0.22, 0.0, 1.0), 2.2);
           float shoreBand = 1.0 - smoothstep(380.0, 740.0, abs(wuv.y - 520.0));
           vec3 shallowTurquoise = vec3(0.052, 0.32, 0.42);
           vec3 deepOcean = vec3(0.018, 0.125, 0.215);
           vec3 nightOcean = vec3(0.008, 0.034, 0.078);
           float openDepth = smoothstep(0.0, 1.0, clamp(abs(wuv.x) / 1350.0, 0.0, 1.0));
           vec3 waterTint = mix(shallowTurquoise, deepOcean, clamp(openDepth * 0.65 + (1.0 - shoreBand) * 0.28, 0.0, 1.0));
           waterTint = mix(waterTint, nightOcean, clamp(uNightFactor, 0.0, 1.0));
           vec3 foamColor = mix(vec3(0.70, 0.86, 0.92), vec3(0.14, 0.22, 0.34), clamp(uNightFactor, 0.0, 1.0));
           diffuseColor.rgb = mix(waterTint, foamColor, foamMask * mix(0.16, 0.07, clamp(uNightFactor, 0.0, 1.0)));`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           // Clean Fresnel atmospheric grazing water sheen (no fake glowing dots; HDRI/Clearcoat handles specular!)
           float viewDot = abs(dot(normalize(normal), normalize(vViewPosition)));
           float fresnel = pow(clamp(1.0 - clamp(viewDot, 0.0, 1.0), 0.0001, 1.0), 3.8);
           float nightClamp = clamp(uNightFactor, 0.0, 1.0);
           vec3 horizonBounce = mix(vec3(0.018, 0.055, 0.085), vec3(0.014, 0.038, 0.088), nightClamp);
           totalEmissiveRadiance += clamp(horizonBounce * fresnel * 0.55, vec3(0.0), vec3(0.16));`
        );
  };
  material.customProgramCacheKey = () => 'animated_coastal_water_v3';

  return {
    material,
    update(elapsedSec: number, nightFactor: number, wetness: number) {
      uniforms.uTime.value = elapsedSec;
      uniforms.uNightFactor.value = nightFactor;
      uniforms.uWetness.value = wetness;
      material.roughness = THREE.MathUtils.lerp(0.085, 0.14, wetness);
      material.envMapIntensity = THREE.MathUtils.lerp(1.68, 1.12, nightFactor);
      textures.waterNormal.offset.x = (elapsedSec * 0.022) % 1;
      textures.waterNormal.offset.y = (elapsedSec * 0.015) % 1;
    },
  };
}
