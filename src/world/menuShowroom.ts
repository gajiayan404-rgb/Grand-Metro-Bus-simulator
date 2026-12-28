import * as THREE from 'three';
import { createPlanarReflector, type PlanarReflectorHandle } from '../graphics/planarReflection';

export const MENU_STAGE_POS = new THREE.Vector3(9000, 0, 9000);

export interface MenuShowroomRefs {
  group: THREE.Group;
  reflector: PlanarReflectorHandle;
  update: (elapsedSec: number) => void;
  setQualityReflection: (enabled: boolean) => void;
}

function createStudioFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#252b36';
  ctx.fillRect(0, 0, 512, 512);

  // Brushed showroom concrete sheen & subtle grid seams
  for (let i = 0; i < 4000; i++) {
    const x = ((i * 73) % 512);
    const y = ((i * 137) % 512);
    const v = 32 + ((i * 19) % 20);
    ctx.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
    ctx.fillRect(x, y, 3, 2);
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 2;
  for (let g = 0; g <= 512; g += 128) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, 512);
    ctx.moveTo(0, g);
    ctx.lineTo(512, g);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createHangarWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#1b202b';
  ctx.fillRect(0, 0, 512, 256);

  // Corrugated industrial steel ribbing matching moody coach hangar backdrop
  for (let x = 0; x < 512; x += 16) {
    const grad = ctx.createLinearGradient(x, 0, x + 16, 0);
    grad.addColorStop(0, '#141923');
    grad.addColorStop(0.45, '#2b3342');
    grad.addColorStop(0.55, '#2d3646');
    grad.addColorStop(1, '#141923');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 16, 256);
  }

  ctx.fillStyle = 'rgba(10, 14, 22, 0.55)';
  ctx.fillRect(0, 124, 512, 6);
  ctx.fillRect(0, 240, 512, 16);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCyanFloorGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.clearRect(0, 0, 256, 512);
  const g = ctx.createRadialGradient(128, 220, 16, 128, 250, 220);
  g.addColorStop(0, 'rgba(56, 242, 255, 0.72)');
  g.addColorStop(0.35, 'rgba(14, 165, 233, 0.34)');
  g.addColorStop(0.7, 'rgba(14, 165, 233, 0.1)');
  g.addColorStop(1, 'rgba(14, 165, 233, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createOverheadSignTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#070c17';
  ctx.fillRect(0, 0, 1024, 192);

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 1008, 176);

  ctx.fillStyle = '#0d1b36';
  ctx.fillRect(16, 16, 992, 160);

  // Amber Bay badge left
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(36, 36, 210, 120);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 56px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BAY 01', 141, 98);

  // LED Header Text
  ctx.textAlign = 'left';
  ctx.fillStyle = '#93c5fd';
  ctx.font = '700 24px "Segoe UI", sans-serif';
  ctx.fillText('CENTRAL TERMINAL · CONCOURSE A1–H8', 274, 62);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText('COACH STAND · READY TO BOARD', 274, 126);

  // Live green status beacon right
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(956, 56, 12, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBayStripesTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Clean Bus Stand floor perimeter frame around parked coach
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 16]);
  ctx.strokeRect(24, 24, 464, 464);

  // Bold front wheel stop bar + BUS BAY 01 floor stencil
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
  ctx.fillRect(64, 42, 384, 12);

  ctx.fillStyle = 'rgba(226, 232, 240, 0.42)';
  ctx.font = '900 32px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CENTRAL TERMINAL · BAY P1', 256, 464);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createMenuShowroom(): MenuShowroomRefs {
  const group = new THREE.Group();
  group.position.copy(MENU_STAGE_POS);

  const floorTex = createStudioFloorTexture();
  const wallTex = createHangarWallTexture();
  const cyanPoolTex = createCyanFloorGlowTexture();

  // 1. Dark Polished Concrete Showroom Floor + True Planar Reflection Overlay
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex,
    color: '#464e5c',
    roughness: 0.72,
    metalness: 0.14,
    envMapIntensity: 0.24,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(52, 52), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.renderOrder = 0;
  group.add(floor);

  const floorReflector = createPlanarReflector({
    width: 48,
    height: 48,
    textureSize: 256,
    reflectStrength: 0.34,
    fresnelPower: 2.0,
    blurRadiusPx: 1.5,
    puddleMode: false,
    edgeFade: true,
    tintColor: '#d0e2ff',
    intervalFrames: 3,
  });
  floorReflector.reflector.position.set(0, 0.003, 0);
  floorReflector.reflector.renderOrder = 1;
  group.add(floorReflector.reflector);

  // 2. Corrugated Industrial Hangar Walls (Back, Left, Right & Ceiling)
  const wallMat = new THREE.MeshLambertMaterial({
    map: wallTex,
    emissive: '#0a1220',
    emissiveIntensity: 0.35,
  });

  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(52, 16), wallMat);
  backWall.position.set(0, 8, -14);
  backWall.receiveShadow = true;
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(52, 16), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-16, 8, 2);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(52, 16), wallMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(16, 8, 2);
  rightWall.receiveShadow = true;
  group.add(rightWall);

  const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(52, 16), wallMat);
  frontWall.rotation.y = Math.PI;
  frontWall.position.set(0, 8, 26);
  frontWall.receiveShadow = true;
  group.add(frontWall);

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(52, 52),
    new THREE.MeshLambertMaterial({ color: '#111620' })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 15.6, 0);
  group.add(ceiling);

  // Structural Hangar Truss Beams & Wall Columns
  const beamMat = new THREE.MeshLambertMaterial({ color: '#1e2636' });
  for (let bz = -10; bz <= 12; bz += 7) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(32, 0.48, 0.42), beamMat);
    truss.position.set(0, 14.2, bz);
    group.add(truss);
  }
  for (let bx = -12; bx <= 12; bx += 6) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(0.42, 15.5, 0.45), beamMat);
    pil.position.set(bx, 7.75, -13.75);
    group.add(pil);
  }

  // 3. Signature Vertical Cyan Light Portal Strip Behind Bus + Overhead Bus Stand Terminal Gantry + Bay Floor Markings
  const cyanBarMat = new THREE.MeshLambertMaterial({
    color: '#c4fbff',
    emissive: '#22e3ff',
    emissiveIntensity: 2.35,
  });
  const cyanBar = new THREE.Mesh(new THREE.BoxGeometry(1.15, 10.6, 0.14), cyanBarMat);
  cyanBar.position.set(-0.6, 5.4, -13.65);
  group.add(cyanBar);

  const overheadTex = createOverheadSignTexture();
  const overheadSignMat = new THREE.MeshLambertMaterial({
    map: overheadTex,
    emissiveMap: overheadTex,
    emissive: '#ffffff',
    emissiveIntensity: 0.92,
  });
  const overheadSign = new THREE.Mesh(new THREE.BoxGeometry(6.8, 1.32, 0.22), overheadSignMat);
  overheadSign.position.set(-5.6, 4.45, -13.1);
  group.add(overheadSign);

  const overheadSignRight = new THREE.Mesh(new THREE.BoxGeometry(5.6, 1.15, 0.22), overheadSignMat);
  overheadSignRight.position.set(5.4, 4.45, -13.1);
  group.add(overheadSignRight);

  const hangerRodMat = new THREE.MeshLambertMaterial({ color: '#334155' });
  for (const hx of [-8.2, -3.0, 3.2, 7.6]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 6.2, 8), hangerRodMat);
    rod.position.set(hx, 8.1, -13.1);
    group.add(rod);
  }

  const bayFloorMat = new THREE.MeshBasicMaterial({
    map: createBayStripesTexture(),
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
  });
  const bayFloorDecal = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 15.2), bayFloorMat);
  bayFloorDecal.rotation.x = -Math.PI / 2;
  bayFloorDecal.rotation.z = 0.56;
  bayFloorDecal.position.set(0, 0.009, 0);
  bayFloorDecal.renderOrder = 2;
  group.add(bayFloorDecal);

  const floorGlowMat = new THREE.MeshBasicMaterial({
    map: cyanPoolTex,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const floorGlow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 17.5), floorGlowMat);
  floorGlow.rotation.x = -Math.PI / 2;
  floorGlow.position.set(-0.4, 0.015, 0.6);
  floorGlow.renderOrder = 3;
  group.add(floorGlow);

  // 4. Studio Key + Rim Fill + Warm Backdrop Lighting (optimized light count for smooth showroom FPS)
  const keySpot = new THREE.SpotLight('#eef6ff', 42, 48, 0.75, 0.58, 0.72);
  keySpot.position.set(6.5, 10.5, 11.5);
  keySpot.target.position.set(0, 1.4, 0);
  keySpot.castShadow = true;
  keySpot.shadow.mapSize.set(1024, 1024);
  keySpot.shadow.camera.near = 2;
  keySpot.shadow.camera.far = 48;
  keySpot.shadow.bias = -0.00028;
  keySpot.shadow.normalBias = 0.018;
  keySpot.shadow.radius = 3.0;
  group.add(keySpot, keySpot.target);

  // Cool Cyan Backlight Fill (single PointLight + keySpot + PMREM Studio HDRI keeps Showroom HLSL shader compile tiny)
  const cyanRimLight = new THREE.PointLight('#38bdf8', 15, 32, 1.05);
  cyanRimLight.position.set(-0.5, 4.2, -9.0);
  group.add(cyanRimLight);

  return {
    group,
    reflector: floorReflector,
    setQualityReflection(enabled: boolean) {
      floorReflector.reflector.visible = enabled;
    },
    update(elapsedSec: number) {
      const pulse = 1 + Math.sin(elapsedSec * 1.4) * 0.06;
      cyanBarMat.emissiveIntensity = 2.25 * pulse;
      floorGlowMat.opacity = 0.68 + Math.sin(elapsedSec * 1.4) * 0.05;
      floorReflector.setTime(elapsedSec);
    },
  };
}
