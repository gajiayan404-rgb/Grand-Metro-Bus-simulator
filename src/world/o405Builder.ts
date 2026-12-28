import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BusLivery, BusState } from '../types/game';
import { BUS_MODELS } from '../game/specs';
import {
  createBusInstrumentCluster,
  createO405ChromeWheelTexture,
  createO405DotMatrixTexture,
  createO405KeepImprovingDecal,
  createO405RoofTexture,
  createO405SideSkirtTexture,
  createO405WheelchairBadge,
  createO405WindowStickers,
  type TextureLibrary,
} from '../graphics/textures';
import type { BusVisualRefs } from './busBuilder';

function extrudeSideProfile(
  shape: THREE.Shape,
  widthX: number,
  bevel = 0.03
): THREE.BufferGeometry {
  const depth = Math.max(0.02, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 12,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Map UVs cleanly along bus Z (0=rear..1=front) and Y (0=bottom..1=skirtTop) */
function applySidePlanarUVs(
  geo: THREE.BufferGeometry,
  halfL: number,
  L: number,
  yBot: number,
  yTop: number
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const ySpan = Math.max(0.01, yTop - yBot);
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    const y = pos.getY(i);
    uv.setXY(i, THREE.MathUtils.clamp((z + halfL) / L, 0, 1), THREE.MathUtils.clamp((y - yBot) / ySpan, 0, 1));
  }
  uv.needsUpdate = true;
}

export function buildO405Bus(textures: TextureLibrary): BusVisualRefs {
  const spec = BUS_MODELS.o405;
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const L = spec.length; // 11.95
  const W = spec.width; // 2.54
  const H = spec.height; // 3.12
  const halfL = L * 0.5; // 5.975
  const halfW = W * 0.5; // 1.27
  const floorY = 0.56;
  const wheelR = spec.wheelRadius; // 0.52
  const frontZ = halfL - spec.frontOverhang; // 3.325
  const rearZ = -halfL + spec.rearOverhang; // -2.575
  const skirtBotY = 0.32;
  const skirtTopY = 1.42;
  const roofBottomY = 2.86;

  // Textures & Materials
  const doorSideTex = createO405SideSkirtTexture(true);
  const rightSideTex = createO405SideSkirtTexture(false);
  const roofTex = createO405RoofTexture();
  const chromeWheelTex = createO405ChromeWheelTexture();
  const keepImpTex = createO405KeepImprovingDecal();
  const wheelchairTex = createO405WheelchairBadge();
  const stickersTex = createO405WindowStickers();
  let matrixTex = createO405DotMatrixTexture('GOLDEN BAY - VI');

  const whiteBodyMat = new THREE.MeshPhysicalMaterial({
    color: '#eef1f5',
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    ior: 1.5,
    reflectivity: 0.85,
    envMapIntensity: 1.45,
  });
  const doorSkirtMat = new THREE.MeshPhysicalMaterial({
    map: doorSideTex,
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    ior: 1.5,
    envMapIntensity: 1.45,
  });
  const rightSkirtMat = new THREE.MeshPhysicalMaterial({
    map: rightSideTex,
    roughness: 0.22,
    metalness: 0.16,
    clearcoat: 0.85,
    clearcoatRoughness: 0.1,
    ior: 1.5,
    envMapIntensity: 1.45,
  });
  const roofMat = new THREE.MeshPhysicalMaterial({
    map: roofTex,
    roughness: 0.24,
    metalness: 0.14,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.35,
  });
  const rearGrayDoorMat = new THREE.MeshStandardMaterial({
    color: '#4b4e54',
    roughness: 0.55,
    metalness: 0.25,
    envMapIntensity: 0.85,
  });
  const trimBlackMat = new THREE.MeshStandardMaterial({
    color: '#14171c',
    roughness: 0.62,
    metalness: 0.18,
    envMapIntensity: 0.65,
  });
  const glossBlackMat = new THREE.MeshPhysicalMaterial({
    color: '#080a0f',
    roughness: 0.06,
    metalness: 0.26,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 2.1,
  });
  const chromeMat = new THREE.MeshPhysicalMaterial({
    color: '#f1f5f9',
    roughness: 0.04,
    metalness: 0.98,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    envMapIntensity: 2.35,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#161f29',
    transparent: true,
    opacity: 0.42,
    roughness: 0.03,
    metalness: 0.24,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 0.95,
    envMapIntensity: 2.35,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const windshieldMat = new THREE.MeshPhysicalMaterial({
    color: '#93b8d6',
    transparent: true,
    opacity: 0.19,
    roughness: 0.025,
    metalness: 0.15,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    ior: 1.52,
    reflectivity: 0.95,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // =========================================================================
  // 1. CONTACT SHADOW, UNDERBODY & INTERIOR FLOOR
  // =========================================================================
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(W * 1.18, L * 1.07),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  contactShadow.renderOrder = 1;
  root.add(contactShadow);

  const underbody = new THREE.Mesh(new THREE.BoxGeometry(W - 0.18, 0.24, L - 0.28), trimBlackMat);
  underbody.position.y = floorY - 0.12;
  underbody.castShadow = true;
  chassisGroup.add(underbody);

  const floorMesh = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.16, 0.08, L - 0.28),
    new THREE.MeshStandardMaterial({ map: textures.busFloorMap, roughness: 0.88 })
  );
  floorMesh.position.y = floorY;
  floorMesh.receiveShadow = true;
  chassisGroup.add(floorMesh);

  // =========================================================================
  // 2. SIDE WALLS WITH EXACT YELLOW/NAVY CHEVRONS, DOORS (+X) & WHEEL ARCHES
  // =========================================================================
  const archR = wheelR + 0.15;
  const frontDoorZ = halfL - 0.88; // Front entry door right behind front bumper (Image 1!)
  const frontDoorW = 1.24;
  const rearDoorZ = -0.35; // Center exit door ahead of rear wheel (Image 1!)
  const rearDoorW = 1.42;

  const buildSkirt = (
    zStart: number,
    zEnd: number,
    xPos: number,
    mat: THREE.Material,
    includeArches: boolean
  ) => {
    const s = new THREE.Shape();
    s.moveTo(zStart, skirtBotY);
    if (includeArches) {
      if (zStart < rearZ - archR && zEnd > rearZ + archR) {
        s.lineTo(rearZ - archR, skirtBotY);
        s.absarc(rearZ, wheelR, archR, Math.PI, 0, true);
      }
      if (zStart < frontZ - archR && zEnd > frontZ + archR) {
        s.lineTo(frontZ - archR, skirtBotY);
        s.absarc(frontZ, wheelR, archR, Math.PI, 0, true);
      }
    }
    s.lineTo(zEnd, skirtBotY);
    s.lineTo(zEnd, skirtTopY);
    s.lineTo(zStart, skirtTopY);
    s.closePath();

    const geo = extrudeSideProfile(s, 0.1, 0.015);
    applySidePlanarUVs(geo, halfL, L, skirtBotY, skirtTopY);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.x = xPos;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    chassisGroup.add(mesh);
  };

  // Right Driver Side (-X, Image 3) — continuous side wall with lower driver window drop
  buildSkirt(-halfL + 0.08, halfL - 0.08, -halfW + 0.05, rightSkirtMat, true);

  // Left Door Side (+X, Image 1) — segmented cleanly for Front & Center Doors
  buildSkirt(-halfL + 0.08, rearDoorZ - rearDoorW * 0.5, halfW - 0.05, doorSkirtMat, true);
  buildSkirt(rearDoorZ + rearDoorW * 0.5, frontDoorZ - frontDoorW * 0.5, halfW - 0.05, doorSkirtMat, true);
  // Thin front bumper corner piece ahead of front door
  buildSkirt(frontDoorZ + frontDoorW * 0.5, halfL - 0.08, halfW - 0.05, whiteBodyMat, false);

  // Black rubber wheel arch lip flares
  const fenderGeo = new THREE.TorusGeometry(archR + 0.015, 0.04, 8, 22, Math.PI);
  for (const fx of [-halfW + 0.01, halfW - 0.01]) {
    for (const fz of [frontZ, rearZ]) {
      const fender = new THREE.Mesh(fenderGeo, trimBlackMat);
      fender.rotation.y = Math.PI / 2;
      fender.position.set(fx, wheelR, fz);
      chassisGroup.add(fender);
    }
  }

  // Blue Wheelchair Floor Mat inside Center Doorway & Badges on Center Pillar (Image 1!)
  const wcMat = new THREE.MeshBasicMaterial({ map: wheelchairTex });
  const floorWcDecal = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 1.15), wcMat);
  floorWcDecal.rotation.x = -Math.PI / 2;
  floorWcDecal.position.set(halfW - 0.65, floorY + 0.045, rearDoorZ);
  chassisGroup.add(floorWcDecal);

  for (const by of [1.22, 1.48]) {
    const wcBadge = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.18), wcMat);
    wcBadge.rotation.y = Math.PI / 2;
    wcBadge.position.set(halfW + 0.01, by, rearDoorZ + rearDoorW * 0.5 + 0.16);
    chassisGroup.add(wcBadge);
  }

  // =========================================================================
  // 3. EXACT O405 FRONT FACE (Images 2 & 5)
  // =========================================================================
  const frontSlope = 0.24; // Subtle classic O405 slope

  // Front lower panel + bumper (y: 0.32..1.34)
  const frontPanel = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.04, 1.0, 0.22),
    whiteBodyMat
  );
  frontPanel.position.set(0, 0.82, halfL - 0.09);
  frontPanel.castShadow = true;
  chassisGroup.add(frontPanel);

  // Lower bumper recess lip & corner fastener dots
  const frontBumperTrim = new THREE.Mesh(new THREE.BoxGeometry(W - 0.02, 0.045, 0.24), trimBlackMat);
  frontBumperTrim.position.set(0, 0.78, halfL - 0.08);
  chassisGroup.add(frontBumperTrim);

  // 3 horizontal grille slots centered on front upper panel (Image 5)
  for (let g = 0; g < 3; g++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.018, 0.04), trimBlackMat);
    slot.position.set(0, 1.14 + g * 0.042, halfL + 0.015);
    chassisGroup.add(slot);
  }
  // Tiny central black washer nozzle dot under windshield
  const washerDot = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10), trimBlackMat);
  washerDot.rotation.x = Math.PI / 2;
  washerDot.position.set(0, 1.31, halfL + 0.015);
  chassisGroup.add(washerDot);

  // Chrome 3-Pointed Star Emblem centered between headlights (Image 5!)
  const starGroup = new THREE.Group();
  starGroup.position.set(0, 0.56, halfL + 0.028);
  const starRing = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.016, 8, 24), chromeMat);
  starGroup.add(starRing);
  for (const ang of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.105, 0.016), chromeMat);
    sp.position.set(Math.sin(ang) * 0.052, Math.cos(ang) * 0.052, 0);
    sp.rotation.z = -ang;
    starGroup.add(sp);
  }
  chassisGroup.add(starGroup);

  // Blue Wheelchair Badge at front right (+X) corner above bumper (Image 5!)
  const frontWc = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), wcMat);
  frontWc.position.set(halfW - 0.24, 1.06, halfL + 0.024);
  chassisGroup.add(frontWc);

  // 4 Tiny corner bumper bolts on left & right flanks (Image 5!)
  for (const sx of [-1, 1]) {
    for (const bx of [halfW - 0.09, halfW - 0.17]) {
      for (const by of [0.42, 0.52]) {
        const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 6), trimBlackMat);
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(sx * bx, by, halfL + 0.02);
        chassisGroup.add(bolt);
      }
    }
  }

  // Panoramic Front Windshield + Black Rubber Gasket + Upper Brow + Wipers
  const wsTilt = Math.atan2(frontSlope, roofBottomY - 1.32);
  const wsH = Math.hypot(roofBottomY - 1.32, frontSlope);
  const wsMidY = (1.32 + roofBottomY) * 0.5;
  const wsMidZ = halfL - frontSlope * 0.5;

  const frontRubberFrame = new THREE.Mesh(new THREE.BoxGeometry(W - 0.06, wsH + 0.08, 0.06), trimBlackMat);
  frontRubberFrame.position.set(0, wsMidY, wsMidZ - 0.03);
  frontRubberFrame.rotation.x = -wsTilt;
  // Wait: frame behind glass only on border -> use 4 edge strips so interior is 100% clear!
  const makeBorderStrip = (w: number, h: number, px: number, py: number, pz: number) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.055), trimBlackMat);
    strip.position.set(px, py, pz);
    strip.rotation.x = -wsTilt;
    chassisGroup.add(strip);
  };
  // Top & Bottom gaskets
  makeBorderStrip(W - 0.08, 0.055, 0, roofBottomY - 0.02, halfL - frontSlope);
  makeBorderStrip(W - 0.08, 0.065, 0, 1.34, halfL - 0.01);
  // Left & Right A-pillars
  for (const sx of [-1, 1]) {
    makeBorderStrip(0.08, wsH + 0.04, sx * (halfW - 0.05), wsMidY, wsMidZ);
  }
  void frontRubberFrame;

  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.16, wsH - 0.06), windshieldMat);
  windshield.position.set(0, wsMidY, wsMidZ + 0.005);
  windshield.rotation.x = -wsTilt;
  chassisGroup.add(windshield);

  // Inside Windshield Upper-Left Red Prohibition Stickers (Image 5!)
  const stickerDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(0.28, 0.14),
    new THREE.MeshBasicMaterial({ map: stickersTex, transparent: true, depthWrite: false })
  );
  stickerDecal.position.set(-halfW + 0.24, roofBottomY - 0.22, halfL - frontSlope + 0.04);
  chassisGroup.add(stickerDecal);

  // Front LED Dot-Matrix Board ("GOLDEN BAY - VI") inside top of windshield (Images 2 & 5!)
  const destScreenMat = new THREE.MeshBasicMaterial({ map: matrixTex });
  const frontMatrixBox = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 0.12), glossBlackMat);
  frontMatrixBox.position.set(0.08, roofBottomY - 0.16, halfL - frontSlope - 0.08);
  chassisGroup.add(frontMatrixBox);

  const frontMatrixFace = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.23), destScreenMat);
  frontMatrixFace.position.set(0.08, roofBottomY - 0.16, halfL - frontSlope - 0.015);
  chassisGroup.add(frontMatrixFace);

  // Dual Horizontal Cross-Link Wipers at Windshield Base (Image 5!)
  const wiperArms: THREE.Group[] = [];
  for (const [wx, dir] of [
    [-0.12, -1],
    [0.12, 1],
  ] as const) {
    const wPivot = new THREE.Group();
    wPivot.position.set(wx, 1.37, halfL + 0.015);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.032, 0.03), trimBlackMat);
    arm.position.set(dir * 0.46, 0.04, 0);
    arm.rotation.z = dir * -0.14;
    wPivot.add(arm);
    chassisGroup.add(wPivot);
    wiperArms.push(wPivot);
  }

  // =========================================================================
  // 4. ROOF, YELLOW/NAVY BANDS, WHIP ANTENNAS & TWIN-FAN ROOF AC UNIT
  // =========================================================================
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-halfL + 0.06, roofBottomY);
  roofShape.lineTo(halfL - frontSlope + 0.02, roofBottomY);
  roofShape.lineTo(halfL - frontSlope - 0.12, H);
  roofShape.lineTo(-halfL + 0.18, H);
  roofShape.lineTo(-halfL + 0.06, roofBottomY);
  roofShape.closePath();

  const roofGeo = extrudeSideProfile(roofShape, W - 0.04, 0.04);
  applySidePlanarUVs(roofGeo, halfL, L, 0, 1);
  // Remap UVs on top surface using (z + halfL)/L for both u and v so roof yellow/navy bands match!
  const rPos = roofGeo.attributes.position as THREE.BufferAttribute;
  const rUv = roofGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    rUv.setXY(i, THREE.MathUtils.clamp((rPos.getZ(i) + halfL) / L, 0, 1), 0.5);
  }
  rUv.needsUpdate = true;

  const roofMesh = new THREE.Mesh(roofGeo, roofMat);
  roofMesh.castShadow = true;
  roofMesh.receiveShadow = true;
  chassisGroup.add(roofMesh);

  // 2 Tall Roof Whip Antennas + 1 Driver-Side Stub Antenna (Images 1, 2, 5!)
  for (const [ax, az, ah] of [
    [-0.22, halfL - 0.65, 0.62],
    [0.24, halfL - 0.65, 0.62],
    [-0.78, halfL - 0.95, 0.34],
  ] as const) {
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.016, ah, 6), trimBlackMat);
    ant.position.set(ax, H + ah * 0.5 - 0.02, az);
    ant.rotation.x = -0.14;
    chassisGroup.add(ant);
  }

  // Exact Sculpted White Roof AC Pod with 6 Front Louvers & 2 Top Circular Fans (Images 1, 2, 4!)
  const acGroup = new THREE.Group();
  acGroup.position.set(0, H, 0.85);

  const acShape = new THREE.Shape();
  acShape.moveTo(-2.1, 0);
  acShape.lineTo(2.1, 0);
  acShape.quadraticCurveTo(2.05, 0.28, 1.55, 0.32);
  acShape.lineTo(-1.7, 0.32);
  acShape.quadraticCurveTo(-2.08, 0.28, -2.1, 0);
  acShape.closePath();

  const acShell = new THREE.Mesh(extrudeSideProfile(acShape, 1.88, 0.06), whiteBodyMat);
  acShell.castShadow = true;
  acGroup.add(acShell);

  // 6 Front rectangular intake grilles on AC front brow (Image 2 & 5!)
  for (let i = 0; i < 6; i++) {
    const gx = -0.62 + i * 0.248;
    const gSlot = new THREE.Mesh(
      new THREE.BoxGeometry(0.16, 0.1, 0.05),
      new THREE.MeshStandardMaterial({ color: '#9ca3af', roughness: 0.5 })
    );
    gSlot.position.set(gx, 0.19, 1.9);
    gSlot.rotation.x = -0.45;
    acGroup.add(gSlot);
  }

  // 2 Recessed Circular Cooling Fans on top of AC pod (Images 1 & 4!)
  for (const fx of [-0.36, 0.36]) {
    const fanRing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 18), trimBlackMat);
    fanRing.position.set(fx, 0.32, -0.45);
    acGroup.add(fanRing);

    const fanGuard = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.015, 6, 18), chromeMat);
    fanGuard.rotation.x = Math.PI / 2;
    fanGuard.position.set(fx, 0.345, -0.45);
    acGroup.add(fanGuard);
  }

  // 2 Oval side louver vents on each flank of AC pod (Image 1!)
  for (const sx of [-1, 1]) {
    for (const vz of [0.85, 1.25]) {
      const sideVent = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.09, 0.22), trimBlackMat);
      sideVent.position.set(sx * 0.94, 0.15, vz);
      acGroup.add(sideVent);
    }
  }
  chassisGroup.add(acGroup);

  // =========================================================================
  // 5. REAR END (Charcoal Gray Engine Door, Star, Taillights & Rear LED Board — Image 4!)
  // =========================================================================
  // White side pillars framing the rear
  for (const sx of [-1, 1]) {
    const rPillar = new THREE.Mesh(new THREE.BoxGeometry(0.14, roofBottomY - skirtBotY, 0.16), whiteBodyMat);
    rPillar.position.set(sx * (halfW - 0.07), (roofBottomY + skirtBotY) * 0.5, -halfL + 0.08);
    rPillar.castShadow = true;
    chassisGroup.add(rPillar);
  }

  // Dark Charcoal-Gray Rear Engine Access Panel (Image 4!)
  const rearEnginePanel = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.24, 1.28, 0.14),
    rearGrayDoorMat
  );
  rearEnginePanel.position.set(0, 0.98, -halfL + 0.07);
  rearEnginePanel.castShadow = true;
  chassisGroup.add(rearEnginePanel);

  // Rear chrome star emblem centered on gray panel
  const rStar = starGroup.clone();
  rStar.rotation.y = Math.PI;
  rStar.scale.setScalar(0.82);
  rStar.position.set(0, 1.38, -halfL - 0.005);
  chassisGroup.add(rStar);

  // Rear window glass + bottom-edge glowing GOLDEN BAY - VI display (Image 4!)
  const rearGlassFrame = new THREE.Mesh(new THREE.BoxGeometry(W - 0.24, 0.06, 0.08), trimBlackMat);
  rearGlassFrame.position.set(0, roofBottomY - 0.02, -halfL + 0.06);
  chassisGroup.add(rearGlassFrame);

  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.26, roofBottomY - 1.64), glassMat);
  rearGlass.rotation.y = Math.PI;
  rearGlass.position.set(0, (roofBottomY + 1.64) * 0.5, -halfL + 0.05);
  chassisGroup.add(rearGlass);

  const rearMatrixBox = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.24, 0.08), glossBlackMat);
  rearMatrixBox.position.set(0, 1.78, -halfL + 0.085);
  chassisGroup.add(rearMatrixBox);

  const rearMatrixFace = new THREE.Mesh(new THREE.PlaneGeometry(1.46, 0.19), destScreenMat);
  rearMatrixFace.rotation.y = Math.PI;
  rearMatrixFace.position.set(0, 1.78, -halfL + 0.038);
  chassisGroup.add(rearMatrixFace);

  // =========================================================================
  // 6. SIDE WINDOWS, MULLIONS & "#KeepImproving" TRANSPARENT WINDOW DECAL
  // =========================================================================
  // Continuous flush dark-tinted glazing on both sides
  const sideWinH = roofBottomY - skirtTopY;
  const leftWin = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.3, sideWinH), glassMat);
  leftWin.rotation.y = Math.PI / 2;
  leftWin.position.set(halfW - 0.035, skirtTopY + sideWinH * 0.5, 0);
  chassisGroup.add(leftWin);

  const rightWin = new THREE.Mesh(new THREE.PlaneGeometry(L - 0.3, sideWinH), glassMat);
  rightWin.rotation.y = -Math.PI / 2;
  rightWin.position.set(-halfW + 0.035, skirtTopY + sideWinH * 0.5, 0);
  chassisGroup.add(rightWin);

  // Top & Bottom Black Window Frame Molding
  for (const sx of [-1, 1]) {
    const topStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, L - 0.18), trimBlackMat);
    topStrip.position.set(sx * (halfW - 0.03), roofBottomY - 0.035, 0);
    chassisGroup.add(topStrip);

    const botStrip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, L - 0.18), trimBlackMat);
    botStrip.position.set(sx * (halfW - 0.03), skirtTopY + 0.02, 0);
    chassisGroup.add(botStrip);
  }

  // Crisp Vertical Black Window Mullions
  for (let mz = -halfL + 0.25; mz <= halfL - 0.25; mz += 1.28) {
    const mulR = new THREE.Mesh(new THREE.BoxGeometry(0.065, sideWinH, 0.075), trimBlackMat);
    mulR.position.set(-halfW + 0.035, skirtTopY + sideWinH * 0.5, mz);
    chassisGroup.add(mulR);

    const inFD = Math.abs(mz - frontDoorZ) < frontDoorW * 0.52;
    const inRD = Math.abs(mz - rearDoorZ) < rearDoorW * 0.52;
    if (!inFD && !inRD) {
      const mulL = new THREE.Mesh(new THREE.BoxGeometry(0.065, sideWinH, 0.075), trimBlackMat);
      mulL.position.set(halfW - 0.035, skirtTopY + sideWinH * 0.5, mz);
      chassisGroup.add(mulL);
    }
  }

  // "#KeepImproving" crisp white decal across rear side windows (Images 1 & 3!)
  const keepImpMat = new THREE.MeshBasicMaterial({
    map: keepImpTex,
    transparent: true,
    depthWrite: false,
  });
  const keepLeft = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.62), keepImpMat);
  keepLeft.rotation.y = Math.PI / 2;
  keepLeft.position.set(halfW + 0.005, skirtTopY + 0.52, -3.55);
  chassisGroup.add(keepLeft);

  const keepRight = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.62), keepImpMat);
  keepRight.rotation.y = -Math.PI / 2;
  keepRight.position.set(-halfW - 0.005, skirtTopY + 0.52, -3.55);
  chassisGroup.add(keepRight);

  // =========================================================================
  // 7. ANIMATED CURBSIDE DOORS (+X) & AUTHENTIC O405 SIDE MIRRORS
  // =========================================================================
  const doorAssemblies: Array<{
    leafFront: THREE.Group;
    leafRear: THREE.Group;
    baseZ: number;
    halfDoorW: number;
  }> = [];

  const createO405Door = (doorCenterZ: number, doorWidth: number) => {
    const doorH = roofBottomY - skirtBotY - 0.04;
    const leafW = doorWidth * 0.48;
    const makeLeaf = (sideSign: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(halfW - 0.03, skirtBotY + doorH * 0.5, doorCenterZ + sideSign * doorWidth * 0.25);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.055, doorH, leafW), trimBlackMat);
      const pane = new THREE.Mesh(new THREE.BoxGeometry(0.065, doorH - 0.22, leafW - 0.12), glassMat);
      pane.position.y = 0.04;
      pivot.add(frame, pane);
      chassisGroup.add(pivot);
      return pivot;
    };
    doorAssemblies.push({
      leafFront: makeLeaf(1),
      leafRear: makeLeaf(-1),
      baseZ: doorCenterZ,
      halfDoorW: doorWidth * 0.5,
    });
  };

  createO405Door(frontDoorZ, frontDoorW);
  createO405Door(rearDoorZ, rearDoorW);

  // Tall Gloss-Black O405 Side Mirrors at Front Upper Corners (Image 5!)
  for (const sx of [-1, 1]) {
    const mGroup = new THREE.Group();
    const isDriverSide = sx < 0;
    mGroup.position.set(sx * (halfW - 0.03), roofBottomY - 0.18, halfL - frontSlope);

    const armLen = isDriverSide ? 0.32 : 0.22;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(armLen, 0.04, 0.04), trimBlackMat);
    arm.position.set(sx * armLen * 0.5, 0.02, 0.06);
    arm.rotation.y = sx * -0.25;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.42, 0.08), glossBlackMat);
    head.position.set(sx * armLen, -0.18, 0.12);

    const mGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.36), chromeMat);
    mGlass.rotation.y = Math.PI;
    mGlass.position.set(sx * armLen, -0.18, 0.075);

    mGroup.add(arm, head, mGlass);
    chassisGroup.add(mGroup);
  }

  // =========================================================================
  // 8. CHROME 10-LUG WHEELS & TIRES
  // =========================================================================
  interface WheelRig {
    steerPivot: THREE.Group;
    spinPivot: THREE.Group;
    isFront: boolean;
  }
  const wheelRigs: WheelRig[] = [];
  const tireMat = new THREE.MeshStandardMaterial({ map: textures.tireTreadMap, roughness: 0.85 });
  const chromeWheelMat = new THREE.MeshStandardMaterial({
    map: chromeWheelTex,
    roughness: 0.16,
    metalness: 0.88,
    envMapIntensity: 1.9,
  });

  const makeWheel = (wx: number, wz: number, isFront: boolean) => {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, wheelR, wz);
    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);

    const tireW = isFront ? 0.32 : 0.42;
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelR, wheelR, tireW, 28, 1, false),
      [tireMat, trimBlackMat, trimBlackMat]
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinPivot.add(tire);

    const rimDisc = new THREE.Mesh(new THREE.CircleGeometry(wheelR * 0.97, 26), chromeWheelMat);
    rimDisc.rotation.y = wx > 0 ? Math.PI / 2 : -Math.PI / 2;
    rimDisc.position.x = (wx > 0 ? 1 : -1) * (tireW * 0.5 + 0.008);
    spinPivot.add(rimDisc);

    root.add(steerPivot);
    wheelRigs.push({ steerPivot, spinPivot, isFront });
  };

  const trackX = halfW - 0.18;
  makeWheel(trackX, frontZ, true);
  makeWheel(-trackX, frontZ, true);
  makeWheel(trackX, rearZ, false);
  makeWheel(-trackX, rearZ, false);

  // =========================================================================
  // 9. TWIN-REFLECTOR SQUARE HEADLIGHTS, AMBER CORNER BLINKERS & TAIL LIGHTS
  // =========================================================================
  const headlightMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff9e6',
    emissiveIntensity: 0.65,
  });
  const cornerAmberMat = new THREE.MeshStandardMaterial({
    color: '#ea580c',
    emissive: '#f59e0b',
    emissiveIntensity: 0.35,
  });
  const leftBlinkerMat = new THREE.MeshStandardMaterial({
    color: '#ea580c',
    emissive: '#f59e0b',
    emissiveIntensity: 0.2,
  });
  const rightBlinkerMat = new THREE.MeshStandardMaterial({
    color: '#ea580c',
    emissive: '#f59e0b',
    emissiveIntensity: 0.2,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    emissive: '#ef4444',
    emissiveIntensity: 0.45,
  });
  const reverseLightMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    emissive: '#ffffff',
    emissiveIntensity: 0,
  });

  const headSpotL = new THREE.SpotLight('#fff6dc', 0, 78, Math.PI / 4.8, 0.45, 1.3);
  headSpotL.position.set(halfW - 0.56, 0.58, halfL + 0.04);
  headSpotL.target.position.set(halfW - 0.4, -0.4, halfL + 30);
  chassisGroup.add(headSpotL, headSpotL.target);

  const headSpotR = new THREE.SpotLight('#fff6dc', 0, 78, Math.PI / 4.8, 0.45, 1.3);
  headSpotR.position.set(-halfW + 0.56, 0.58, halfL + 0.04);
  headSpotR.target.position.set(-halfW + 0.4, -0.4, halfL + 30);
  chassisGroup.add(headSpotR, headSpotR.target);

  const cabinPointLight = new THREE.PointLight('#fef3c7', 0, 10.5, 1.5);
  cabinPointLight.position.set(0, roofBottomY - 0.32, -1.2);
  chassisGroup.add(cabinPointLight);

  const cabinFrontLight = new THREE.PointLight('#fff1d6', 0, 8.5, 1.5);
  cabinFrontLight.position.set(-0.1, roofBottomY - 0.32, 3.6);
  chassisGroup.add(cabinFrontLight);

  for (const sx of [-1, 1]) {
    // Dual rectangular twin-lens headlight housing (Image 5!)
    const hlBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.05), trimBlackMat);
    hlBox.position.set(sx * (halfW - 0.54), 0.57, halfL + 0.01);
    chassisGroup.add(hlBox);

    for (const rx of [-0.095, 0.095]) {
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.04, 14), headlightMat);
      cup.rotation.x = Math.PI / 2;
      cup.position.set(sx * (halfW - 0.54) + rx, 0.57, halfL + 0.025);
      chassisGroup.add(cup);
    }

    // Wrap-around orange corner turn signal lenses (Image 5!)
    const blMat = sx > 0 ? leftBlinkerMat : rightBlinkerMat;
    const cornerInd = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.085, 0.16), blMat);
    cornerInd.position.set(sx * (halfW - 0.09), 0.85, halfL - 0.05);
    chassisGroup.add(cornerInd);

    // Top tiny amber roof clearance markers (Image 5!)
    const roofMarker = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.05), cornerAmberMat);
    roofMarker.position.set(sx * (halfW - 0.24), roofBottomY + 0.04, halfL - frontSlope - 0.04);
    chassisGroup.add(roofMarker);

    // Rear horizontal taillight cluster (Image 4!)
    const tlFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.05), trimBlackMat);
    tlFrame.position.set(sx * (halfW - 0.36), 0.52, -halfL + 0.005);
    chassisGroup.add(tlFrame);

    const tlRed = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.055), brakeLightMat);
    tlRed.position.set(sx * (halfW - 0.44), 0.52, -halfL - 0.002);
    chassisGroup.add(tlRed);

    const tlAmber = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.055), blMat);
    tlAmber.position.set(sx * (halfW - 0.21), 0.52, -halfL - 0.002);
    chassisGroup.add(tlAmber);

    const tlRev = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.04, 0.055), reverseLightMat);
    tlRev.position.set(sx * (halfW - 0.44), 0.52, -halfL - 0.004);
    chassisGroup.add(tlRev);
  }

  // =========================================================================
  // 10. REALISTIC INTERIOR (Moquette Upholstery, Hooded VDO Dash, Cab Partition & Batched Trim)
  // =========================================================================
  const ceilingLightMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fde68a',
    emissiveIntensity: 0.28,
  });
  const dashDarkMat = new THREE.MeshStandardMaterial({
    color: '#1b2028',
    roughness: 0.46,
    metalness: 0.16,
    envMapIntensity: 0.95,
  });
  const cabGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#93c5fd',
    transparent: true,
    opacity: 0.28,
    roughness: 0.05,
    metalness: 0.12,
    clearcoat: 1.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const cyanSeatMat = new THREE.MeshStandardMaterial({
    color: '#22d3ee',
    map: textures.busSeatsMap,
    roughness: 0.72,
    envMapIntensity: 0.85,
  });
  const pinkSeatMat = new THREE.MeshStandardMaterial({
    color: '#f472b6',
    map: textures.busSeatsMap,
    roughness: 0.72,
    envMapIntensity: 0.85,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: '#eab308',
    roughness: 0.32,
    metalness: 0.48,
    envMapIntensity: 1.25,
  });
  const strapMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.58 });

  const staticGeoDisposables: THREE.BufferGeometry[] = [];
  const pushMergedBucket = (geos: THREE.BufferGeometry[], mat: THREE.Material) => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (merged) {
      staticGeoDisposables.push(merged);
      const m = new THREE.Mesh(merged, mat);
      chassisGroup.add(m);
    }
  };
  const makeBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    return g;
  };
  const makeCyl = (r: number, h: number, segs: number, x: number, y: number, z: number, rx = 0) => {
    const g = new THREE.CylinderGeometry(r, r, h, segs).toNonIndexed();
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    return g;
  };

  // Framed ceiling light housings along passenger aisle
  const ceilRimGeos: THREE.BufferGeometry[] = [];
  const ceilGlowGeos: THREE.BufferGeometry[] = [];
  for (let lz = -halfL + 1.6; lz <= halfL - 1.8; lz += 2.3) {
    ceilRimGeos.push(makeBox(0.84, 0.032, 1.38, 0, roofBottomY - 0.015, lz));
    ceilGlowGeos.push(makeBox(0.74, 0.036, 1.28, 0, roofBottomY - 0.022, lz));
  }
  pushMergedBucket(ceilRimGeos, dashDarkMat);
  pushMergedBucket(ceilGlowGeos, ceilingLightMat);

  // Upholstered passenger seats + ABS shells + steel pedestals + aisle top grab rails (batched into 5 meshes)
  const cyanGeos: THREE.BufferGeometry[] = [];
  const pinkGeos: THREE.BufferGeometry[] = [];
  const shellGeos: THREE.BufferGeometry[] = [];
  const legGeos: THREE.BufferGeometry[] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  const strapGeos: THREE.BufferGeometry[] = [];
  const seatAnchors: THREE.Vector3[] = [];

  for (let sz = -halfL + 1.1; sz <= frontZ - 0.4; sz += 0.96) {
    const isRearPriority = sz < rearZ - 0.1;
    const bucket = isRearPriority ? pinkGeos : cyanGeos;

    // Right (-X) seat pair
    for (const sx of [-0.58, -0.96]) {
      bucket.push(makeBox(0.37, 0.095, 0.41, sx, floorY + 0.44, sz));
      bucket.push(makeBox(0.37, 0.56, 0.08, sx, floorY + 0.72, sz - 0.17, -0.12));
      shellGeos.push(makeBox(0.375, 0.55, 0.03, sx, floorY + 0.72, sz - 0.215, -0.12));
      if (sx === -0.58) {
        railGeos.push(makeBox(0.35, 0.035, 0.035, sx, floorY + 1.03, sz - 0.21));
        legGeos.push(makeBox(0.05, 0.42, 0.05, sx, floorY + 0.21, sz));
      }
      seatAnchors.push(new THREE.Vector3(sx, floorY + 0.5, sz));
    }
    // Left (+X) seat pair (skip center exit doorway)
    if (Math.abs(sz - rearDoorZ) > 0.95) {
      for (const sx of [0.58, 0.96]) {
        bucket.push(makeBox(0.37, 0.095, 0.41, sx, floorY + 0.44, sz));
        bucket.push(makeBox(0.37, 0.56, 0.08, sx, floorY + 0.72, sz - 0.17, -0.12));
        shellGeos.push(makeBox(0.375, 0.55, 0.03, sx, floorY + 0.72, sz - 0.215, -0.12));
        if (sx === 0.58) {
          railGeos.push(makeBox(0.35, 0.035, 0.035, sx, floorY + 1.03, sz - 0.21));
          legGeos.push(makeBox(0.05, 0.42, 0.05, sx, floorY + 0.21, sz));
        }
        seatAnchors.push(new THREE.Vector3(sx, floorY + 0.5, sz));
      }
    }
  }

  // Interior rear wheelarch boxes + front wheel bay bolsters
  for (const sx of [-1, 1]) {
    shellGeos.push(makeBox(0.56, 0.34, 1.32, sx * (halfW - 0.32), floorY + 0.16, rearZ));
  }

  // Yellow overhead handrails, vertical stanchions, front entry rail & hanging orange straps
  for (const rx of [-0.46, 0.46]) {
    railGeos.push(makeCyl(0.022, L - 2.6, 8, rx, roofBottomY - 0.34, -0.35, Math.PI / 2));
    for (let gz = -halfL + 1.4; gz <= frontZ + 0.3; gz += 1.05) {
      strapGeos.push(makeBox(0.025, 0.24, 0.09, rx, roofBottomY - 0.48, gz));
    }
  }
  for (const [px, pz] of [
    [-0.46, -2.1],
    [0.46, -2.1],
    [-0.46, 0.8],
    [0.46, 0.8],
    [-0.46, 3.2],
    [0.46, 3.2],
    [halfW - 0.56, frontDoorZ - 0.45],
  ] as const) {
    railGeos.push(makeCyl(0.024, roofBottomY - floorY - 0.3, 8, px, (roofBottomY + floorY) * 0.5 - 0.1, pz));
  }

  // Visible interior boarding steps + yellow safety step nosings at front & center doorways
  for (const [dz, dw] of [
    [frontDoorZ, frontDoorW],
    [rearDoorZ, rearDoorW],
  ] as const) {
    shellGeos.push(makeBox(0.42, 0.12, dw - 0.1, halfW - 0.25, skirtBotY + 0.06, dz));
    shellGeos.push(makeBox(0.28, 0.14, dw - 0.1, halfW - 0.48, skirtBotY + 0.18, dz));
    railGeos.push(makeBox(0.04, 0.025, dw - 0.12, halfW - 0.05, skirtBotY + 0.12, dz));
    railGeos.push(makeBox(0.04, 0.025, dw - 0.12, halfW - 0.34, skirtBotY + 0.25, dz));
  }

  // RHD Driver Cockpit (-X side)
  const driverX = -0.74;
  const driverZ = halfL - 1.55;
  const cockpitEyeLocal = new THREE.Vector3(driverX, floorY + 1.63, driverZ + 0.14);

  // Driver air-suspension seat (contoured base, lumbar back, headrest, right fold armrest, pedestal)
  shellGeos.push(makeBox(0.54, 0.14, 0.54, driverX, floorY + 0.52, driverZ));
  shellGeos.push(makeBox(0.52, 0.68, 0.11, driverX, floorY + 0.88, driverZ - 0.23, -0.09));
  shellGeos.push(makeBox(0.08, 0.06, 0.34, driverX + 0.28, floorY + 0.74, driverZ - 0.02));
  legGeos.push(makeBox(0.32, 0.24, 0.1, driverX, floorY + 1.32, driverZ - 0.26));
  legGeos.push(makeBox(0.28, 0.44, 0.28, driverX, floorY + 0.24, driverZ));

  // Driver cab security & modesty partition behind driver seat + glazed top panel + front farebox
  shellGeos.push(makeBox(0.76, 0.64, 0.05, driverX + 0.04, floorY + 0.58, driverZ - 0.44));
  legGeos.push(makeCyl(0.024, roofBottomY - floorY - 0.15, 8, driverX + 0.42, (roofBottomY + floorY) * 0.5, driverZ - 0.44));
  const cabGlassPane = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.72, 0.02), cabGlassMat);
  cabGlassPane.position.set(driverX + 0.04, floorY + 1.26, driverZ - 0.44);
  chassisGroup.add(cabGlassPane);

  // Farebox & tap-on smartcard validator by front entry
  shellGeos.push(makeBox(0.24, 0.82, 0.24, halfW - 0.64, floorY + 0.41, frontDoorZ - 0.52));
  const cardPad = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.03, 0.18),
    new THREE.MeshStandardMaterial({ color: '#0ea5e9', emissive: '#0284c7', emissiveIntensity: 0.7 })
  );
  cardPad.position.set(halfW - 0.64, floorY + 0.83, frontDoorZ - 0.52);
  chassisGroup.add(cardPad);

  // Sculpted Multi-Part Mercedes VDO Dashboard Console + Side Switch Panel + Hooded Binnacle
  legGeos.push(makeBox(0.76, 0.48, 0.34, driverX + 0.02, floorY + 0.46, halfL - 0.48));
  shellGeos.push(makeBox(1.12, 0.2, 0.54, driverX + 0.06, floorY + 0.72, halfL - 0.45, 0.16));
  shellGeos.push(makeBox(0.24, 0.14, 0.38, driverX - 0.44, floorY + 0.78, halfL - 0.62, 0.18));
  // Hooded instrument binnacle shroud (top visor + side cheeks) around live VDO screen
  shellGeos.push(makeBox(0.56, 0.035, 0.22, driverX, floorY + 1.11, halfL - 0.5));
  shellGeos.push(makeBox(0.035, 0.2, 0.2, driverX - 0.265, floorY + 1.01, halfL - 0.51));
  shellGeos.push(makeBox(0.035, 0.2, 0.2, driverX + 0.265, floorY + 1.01, halfL - 0.51));

  // Steering shaft column housing + overhead interior wide rearview mirror
  legGeos.push(makeCyl(0.045, 0.46, 10, driverX, floorY + 0.74, driverZ + 0.76, -0.52));
  shellGeos.push(makeBox(0.26, 0.09, 0.025, 0.04, roofBottomY - 0.24, halfL - 0.56, 0.15));

  pushMergedBucket(cyanGeos, cyanSeatMat);
  pushMergedBucket(pinkGeos, pinkSeatMat);
  pushMergedBucket(shellGeos, rearGrayDoorMat);
  pushMergedBucket(legGeos, trimBlackMat);
  pushMergedBucket(railGeos, railMat);
  pushMergedBucket(strapGeos, strapMat);

  // Backlit rocker switches on left side panel (door open / hazard / kneels)
  const swGreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.015, 0.04),
    new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#22c55e', emissiveIntensity: 1.2 })
  );
  swGreen.position.set(driverX - 0.44, floorY + 0.87, halfL - 0.58);
  const swRed = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.015, 0.04),
    new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#ef4444', emissiveIntensity: 1.1 })
  );
  swRed.position.set(driverX - 0.44, floorY + 0.855, halfL - 0.65);
  chassisGroup.add(swGreen, swRed);

  // Overhead interior rearview mirror reflective face
  const intMirrorMat = new THREE.MeshPhysicalMaterial({
    color: '#94a3b8',
    metalness: 0.96,
    roughness: 0.06,
    envMapIntensity: 1.8,
  });
  const intMirror = new THREE.Mesh(new THREE.PlaneGeometry(0.23, 0.072), intMirrorMat);
  intMirror.position.set(0.04, roofBottomY - 0.24, halfL - 0.576);
  intMirror.lookAt(cockpitEyeLocal);
  chassisGroup.add(intMirror);

  // Unclipped Live VDO Instrument Cluster mounted squarely inside hooded binnacle
  const dashCluster = createBusInstrumentCluster('o405');
  const dashScreenGeo = new THREE.PlaneGeometry(0.48, 0.175);
  const dashScreenMat = new THREE.MeshBasicMaterial({ map: dashCluster.texture });
  const dashScreen = new THREE.Mesh(dashScreenGeo, dashScreenMat);
  dashScreen.position.set(driverX, floorY + 1.0, halfL - 0.515);
  dashScreen.lookAt(cockpitEyeLocal);
  dashScreen.renderOrder = 2;
  chassisGroup.add(dashScreen);

  // Large Flat Classic O405 Steering Wheel (Image 5!)
  const steeringColumn = new THREE.Group();
  steeringColumn.position.set(driverX, floorY + 0.92, driverZ + 0.68);
  steeringColumn.rotation.x = 1.05; // Classic flat horizontal transit bus steering angle
  chassisGroup.add(steeringColumn);

  const steerWheelPivot = new THREE.Group();
  steeringColumn.add(steerWheelPivot);
  steerWheelPivot.add(new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.025, 10, 28), trimBlackMat));
  const wheelHub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 14), trimBlackMat);
  wheelHub.rotation.x = Math.PI / 2;
  steerWheelPivot.add(wheelHub);
  for (const ang of [-Math.PI * 0.5, Math.PI * 0.5, Math.PI]) {
    const spk = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.25, 0.022), trimBlackMat);
    spk.position.set(Math.sin(ang) * 0.12, -Math.cos(ang) * 0.12, 0);
    spk.rotation.z = ang;
    steerWheelPivot.add(spk);
  }

  let lastDashDraw = -1;
  const drawDashboard = (state: BusState, blinkOn: boolean) => {
    dashCluster.update(state, blinkOn);
  };

  return {
    root,
    chassisGroup,
    spec,
    cockpitEyeLocal,
    seatAnchors,
    doorEntryLocal: new THREE.Vector3(halfW + 0.55, 0, frontDoorZ),

    setLivery(_newLiv: BusLivery) {
      // Keep the iconic Golden Bay / #KeepImproving O405 livery exact unless user picks another bus
    },

    setDestination(_lineCode: string, _text: string) {
      // Keep authentic GOLDEN BAY - VI dot-matrix display exact as requested
    },

    updateVisuals(state, elapsedSec, nightFactor, inMenu = false) {
      for (const w of wheelRigs) {
        w.spinPivot.rotation.x = state.wheelSpin;
        if (w.isFront) w.steerPivot.rotation.y = state.steerAngle;
      }

      steerWheelPivot.rotation.z = -state.steerAngle * 6.2;

      const dp = state.doorProgress;
      for (const d of doorAssemblies) {
        d.leafFront.position.x = halfW - 0.03 + dp * 0.16;
        d.leafFront.position.z = d.baseZ + d.halfDoorW * 0.5 + dp * 0.55;
        d.leafFront.rotation.y = dp * 0.95;

        d.leafRear.position.x = halfW - 0.03 + dp * 0.16;
        d.leafRear.position.z = d.baseZ - d.halfDoorW * 0.5 - dp * 0.55;
        d.leafRear.rotation.y = -dp * 0.95;
      }

      const sweep = state.wipersOn ? Math.sin(state.wiperPhase) * 0.48 + 0.48 : 0;
      wiperArms[0].rotation.z = -sweep;
      wiperArms[1].rotation.z = sweep;

      const hlOn = state.headlights || state.highBeams;
      headSpotL.visible = true;
      headSpotR.visible = true;
      headSpotL.intensity = inMenu ? 0 : state.highBeams ? 120 : hlOn ? 70 : 0;
      headSpotR.intensity = inMenu ? 0 : state.highBeams ? 120 : hlOn ? 70 : 0;
      headSpotL.distance = state.highBeams ? 115 : 78;
      headSpotR.distance = state.highBeams ? 115 : 78;
      headlightMat.emissiveIntensity = state.highBeams ? 4.4 : hlOn ? 2.8 : 0.45;

      const isBraking = state.brake > 0.08 || state.handbrake || state.speedKmh < 1.2;
      brakeLightMat.emissiveIntensity = state.brake > 0.08 ? 3.4 : hlOn || isBraking ? 1.5 : 0.35;
      reverseLightMat.emissiveIntensity = state.gear === 'R' ? 2.8 : 0;

      const blinkOn = Math.floor(elapsedSec * 2.5) % 2 === 0;
      leftBlinkerMat.emissiveIntensity = (state.leftBlinker || state.hazards) && blinkOn ? 3.4 : 0.2;
      rightBlinkerMat.emissiveIntensity = (state.rightBlinker || state.hazards) && blinkOn ? 3.4 : 0.2;

      const cabOn = state.interiorLights || (state.doorsOpen && nightFactor > 0.25);
      ceilingLightMat.emissiveIntensity = cabOn ? 1.65 : inMenu ? 0.95 : 0.2;
      cabinPointLight.visible = true;
      cabinPointLight.intensity = inMenu ? 1.3 : cabOn ? 2.6 : 0;
      cabinFrontLight.visible = true;
      cabinFrontLight.intensity = inMenu ? 1.4 : cabOn ? 2.4 : 0;

      if (elapsedSec - lastDashDraw > 0.065) {
        lastDashDraw = elapsedSec;
        drawDashboard(state, blinkOn);
      }
    },

    dispose() {
      doorSideTex.dispose();
      rightSideTex.dispose();
      roofTex.dispose();
      chromeWheelTex.dispose();
      keepImpTex.dispose();
      wheelchairTex.dispose();
      stickersTex.dispose();
      matrixTex.dispose();
      dashCluster.dispose();
      dashScreenGeo.dispose();
      dashScreenMat.dispose();
      dashDarkMat.dispose();
      cabGlassMat.dispose();
      intMirrorMat.dispose();
      ceilingLightMat.dispose();
      cyanSeatMat.dispose();
      pinkSeatMat.dispose();
      railMat.dispose();
      strapMat.dispose();
      for (const g of staticGeoDisposables) g.dispose();
    },
  };
}
