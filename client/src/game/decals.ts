/**
 * The rear wing's paint, drawn once per livery into a canvas texture. The
 * wing is the part of the car the chase camera sees best, so each livery's
 * colors and mark go there.
 */
import * as THREE from 'three';
import { cssHex } from './palette.ts';
import type { Livery } from './liveries.ts';

const W = 512;
const H = 112;
const cache = new Map<string, THREE.CanvasTexture>();

/** Canvas left is the car's left and canvas top points forward, see wingPlane(). */
export function wingTexture(livery: Livery): THREE.CanvasTexture {
  const hit = cache.get(livery.id);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  drawWing(g, livery);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cache.set(livery.id, tex);
  // The first car is built before the web font arrives. Repaint once it has.
  if (document.fonts.status !== 'loaded') {
    void document.fonts.ready.then(() => {
      g.clearRect(0, 0, W, H);
      drawWing(g, livery);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

function drawWing(g: CanvasRenderingContext2D, l: Livery): void {
  const band = W / l.wing.length;
  l.wing.forEach((c, i) => {
    g.fillStyle = cssHex(c);
    g.fillRect(Math.floor(i * band), 0, Math.ceil(band), H);
  });
  // Leading and trailing edge in the trim color.
  g.fillStyle = cssHex(l.trim);
  g.fillRect(0, 0, W, 7);
  g.fillRect(0, H - 7, W, 7);

  const mark = cssHex(l.mark);
  g.fillStyle = mark;
  g.strokeStyle = mark;
  g.shadowColor = mark;
  g.shadowBlur = 10;
  const cx = W / 2;
  const cy = H / 2;
  switch (l.decal) {
    case 'lambda':
      g.font = '700 88px "IBM Plex Mono", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('λ', cx, cy + 4);
      break;
    case 'kiro': {
      // The Kiro ghost: a domed head, a body with a wavy hem and two eyes.
      const s = 0.82;
      g.save();
      g.translate(cx - 38 * s, cy - 44 * s);
      g.scale(s, s);
      g.beginPath();
      g.moveTo(0, 50);
      g.bezierCurveTo(0, 14, 18, 0, 38, 0);
      g.bezierCurveTo(58, 0, 76, 14, 76, 50);
      g.lineTo(76, 96);
      g.quadraticCurveTo(66, 84, 57, 96);
      g.quadraticCurveTo(47, 108, 38, 96);
      g.quadraticCurveTo(29, 84, 19, 96);
      g.quadraticCurveTo(9, 108, 0, 96);
      g.closePath();
      g.fill();
      g.shadowBlur = 0;
      g.fillStyle = cssHex(l.hull);
      g.beginPath();
      g.ellipse(26, 44, 6, 9, 0, 0, Math.PI * 2);
      g.ellipse(50, 44, 6, 9, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
      break;
    }
    case 'smile':
      g.font = '700 46px "IBM Plex Mono", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.fillStyle = '#ffffff';
      g.shadowColor = '#ffffff';
      g.fillText('aws', cx, cy + 8);
      // The smile: an arc under the word that ends in an arrowhead.
      g.lineWidth = 7;
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - 62, cy + 20);
      g.quadraticCurveTo(cx, cy + 44, cx + 58, cy + 18);
      g.stroke();
      g.beginPath();
      g.moveTo(cx + 44, cy + 12);
      g.lineTo(cx + 64, cy + 15);
      g.lineTo(cx + 56, cy + 33);
      g.stroke();
      break;
    case 'milano':
      g.font = '700 40px "IBM Plex Mono", monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('M I L A N O', cx, cy + 2);
      break;
    case 'none':
      break;
  }
}

/** A flat panel lying on the wing's top face, mapped so the canvas reads upright from behind. Shared by every car. */
let plane: THREE.BufferGeometry | null = null;
export function wingPlane(): THREE.BufferGeometry {
  if (plane) return plane;
  plane = new THREE.PlaneGeometry(2.86, 0.6);
  plane.rotateX(-Math.PI / 2);
  plane.rotateY(Math.PI);
  return plane;
}
