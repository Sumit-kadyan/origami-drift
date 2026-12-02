import * as THREE from 'three';

export interface PaperTextureSet {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  albedoNoiseMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
}

let cachedTextures: PaperTextureSet | null = null;

/**
 * Generates procedural paper-fiber grain textures on offscreen HTML5 canvases
 * for bumpMap, roughnessMap, subtle albedo fiber variation, and radial contact shadows.
 */
export function getPaperTextures(maxAnisotropy = 4): PaperTextureSet {
  if (cachedTextures) {
    return cachedTextures;
  }

  const size = 512;

  // 1. Bump & Fiber Grain Canvas (Linear data space)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Pixel-level micro-grain noise using deterministic PRNG so texture is crisp and consistent
  const imgData = bCtx.getImageData(0, 0, size, size);
  const data = imgData.data;
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < data.length; i += 4) {
    const grain = 112 + Math.floor((rand() - 0.5) * 44);
    data[i] = grain;
    data[i + 1] = grain;
    data[i + 2] = grain;
    data[i + 3] = 255;
  }
  bCtx.putImageData(imgData, 0, 0);

  // Draw crisscrossing organic cotton/washi paper fibers
  bCtx.lineCap = 'round';
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 6 + rand() * 24;
    const angle = rand() * Math.PI * 2;
    const bright = rand() > 0.45 ? 168 + Math.floor(rand() * 50) : 75 + Math.floor(rand() * 35);
    const alpha = 0.08 + rand() * 0.14;

    bCtx.strokeStyle = `rgba(${bright}, ${bright}, ${bright}, ${alpha})`;
    bCtx.lineWidth = 0.6 + rand() * 1.3;
    bCtx.beginPath();
    const cx = x + Math.cos(angle + 0.3) * (len * 0.5);
    const cy = y + Math.sin(angle + 0.3) * (len * 0.5);
    const ex = x + Math.cos(angle) * len;
    const ey = y + Math.sin(angle) * len;
    bCtx.moveTo(x, y);
    bCtx.quadraticCurveTo(cx, cy, ex, ey);
    bCtx.stroke();
  }

  // Subtle laid-paper grid lines (classic craft cardstock texture)
  bCtx.strokeStyle = 'rgba(205, 205, 205, 0.07)';
  bCtx.lineWidth = 1;
  for (let y = 0; y < size; y += 6) {
    bCtx.beginPath();
    bCtx.moveTo(0, y);
    bCtx.lineTo(size, y);
    bCtx.stroke();
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.anisotropy = maxAnisotropy;
  bumpMap.needsUpdate = true;

  // 2. Roughness Map Canvas (centered around high roughness ~0.85)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;
  rCtx.fillStyle = '#d8d8d8';
  rCtx.fillRect(0, 0, size, size);
  rCtx.globalAlpha = 0.35;
  rCtx.drawImage(bumpCanvas, 0, 0);
  rCtx.globalAlpha = 1.0;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAnisotropy;
  roughnessMap.needsUpdate = true;

  // 3. Subtle warm paper speck albedo map (multiplies gently with base color)
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;
  aCtx.fillStyle = '#ffffff';
  aCtx.fillRect(0, 0, size, size);

  // Subtle natural pulp flecks
  for (let i = 0; i < 650; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.5 + rand() * 1.4;
    aCtx.fillStyle = rand() > 0.5 ? 'rgba(225, 212, 195, 0.28)' : 'rgba(255, 252, 245, 0.35)';
    aCtx.beginPath();
    aCtx.arc(x, y, r, 0, Math.PI * 2);
    aCtx.fill();
  }

  // Faint fiber overlay
  aCtx.globalAlpha = 0.08;
  aCtx.drawImage(bumpCanvas, 0, 0);
  aCtx.globalAlpha = 1.0;

  const albedoNoiseMap = new THREE.CanvasTexture(albedoCanvas);
  albedoNoiseMap.wrapS = THREE.RepeatWrapping;
  albedoNoiseMap.wrapT = THREE.RepeatWrapping;
  albedoNoiseMap.repeat.set(2, 2);
  albedoNoiseMap.colorSpace = THREE.SRGBColorSpace;
  albedoNoiseMap.anisotropy = maxAnisotropy;
  albedoNoiseMap.needsUpdate = true;

  // 4. Soft Radial Contact Shadow Texture
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d')!;
  const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, 'rgba(42, 26, 16, 0.48)');
  grad.addColorStop(0.55, 'rgba(42, 26, 16, 0.22)');
  grad.addColorStop(1, 'rgba(42, 26, 16, 0.0)');
  sCtx.fillStyle = grad;
  sCtx.fillRect(0, 0, 128, 128);

  const contactShadowMap = new THREE.CanvasTexture(shadowCanvas);
  contactShadowMap.colorSpace = THREE.SRGBColorSpace;
  contactShadowMap.needsUpdate = true;

  cachedTextures = {
    bumpMap,
    roughnessMap,
    albedoNoiseMap,
    contactShadowMap,
  };

  return cachedTextures;
}

export interface PaperMaterialOptions {
  color: string | number;
  roughness?: number;
  metalness?: number;
  bumpScale?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  side?: THREE.Side;
  polygonOffset?: boolean;
}

/**
 * Creates a tactile flat-shaded origami cardstock material with procedural fiber bumpMap and roughnessMap.
 */
export function createPaperMaterial(
  textures: PaperTextureSet,
  options: PaperMaterialOptions
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(options.color),
    map: textures.albedoNoiseMap,
    bumpMap: textures.bumpMap,
    bumpScale: options.bumpScale ?? 0.038,
    roughnessMap: textures.roughnessMap,
    roughness: options.roughness ?? 0.85,
    metalness: options.metalness ?? 0.04,
    flatShading: true,
    side: options.side ?? THREE.FrontSide,
  });

  if (options.emissive !== undefined) {
    mat.emissive = new THREE.Color(options.emissive);
    mat.emissiveIntensity = options.emissiveIntensity ?? 0.25;
  }

  if (options.polygonOffset) {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -1;
    mat.polygonOffsetUnits = -1;
  }

  return mat;
}
