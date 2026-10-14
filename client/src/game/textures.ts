/** Canvas-drawn textures: text panels, name tags and soft glows. */
import * as THREE from 'three';

export const FONT = '"IBM Plex Mono", ui-monospace, monospace';

interface TextOptions {
  width?: number;
  height?: number;
  color?: string;
  size?: number;
}

export function textTexture(lines: string[], opts: TextOptions = {}): THREE.CanvasTexture {
  const width = opts.width ?? 1024;
  const height = opts.height ?? 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const color = opts.color ?? '#7df9ff';
  ctx.clearRect(0, 0, width, height);
  // Frame with corner ticks.
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, width - 12, height - 12);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 8;
  const t = 34;
  for (const [x, y, dx, dy] of [
    [6, 6, 1, 1],
    [width - 6, 6, -1, 1],
    [6, height - 6, 1, -1],
    [width - 6, height - 6, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(x + dx * t, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * t);
    ctx.stroke();
  }
  const size = opts.size ?? Math.floor(height / (lines.length + 1.1));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = 18;
  lines.forEach((line, i) => {
    let s = i === 0 ? size : Math.floor(size * 0.48);
    const weight = i === 0 ? 700 : 500;
    ctx.font = `${weight} ${s}px ${FONT}`;
    // Shrink long lines (circuit names) until they fit inside the frame.
    const room = width - 80;
    const w = ctx.measureText(spaced(line)).width;
    if (w > room) {
      s = Math.floor((s * room) / w);
      ctx.font = `${weight} ${s}px ${FONT}`;
    }
    const y = lines.length === 1 ? height / 2 : height * (i === 0 ? 0.42 : 0.76);
    ctx.globalAlpha = i === 0 ? 1 : 0.75;
    ctx.fillText(spaced(line), width / 2, y);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function spaced(text: string): string {
  return text.split('').join('\u200A');
}

/** Floating name tag over a ghost: "#1 NAME  1:02.345". */
export function nameTag(name: string, sub: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = 'rgba(5, 8, 16, 0.72)';
  roundRect(ctx, 8, 20, 496, 88, 10);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  roundRect(ctx, 8, 20, 496, 88, 10);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillRect(8, 20, 10, 88);
  ctx.font = `700 40px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 34, 54);
  ctx.font = `500 26px ${FONT}`;
  ctx.globalAlpha = 0.8;
  ctx.fillText(sub, 34, 88);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  sprite.scale.set(5.6, 1.4, 1);
  sprite.center.set(0.5, 0);
  return sprite;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Soft radial falloff used for underglow and spark sprites. */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
