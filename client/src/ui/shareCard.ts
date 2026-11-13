/**
 * The finish photo: the current frame of the race view with your time, your
 * Builder ID, the car and the circuit printed on it, as a 1200 x 630 PNG
 * (the size link previews and social posts use).
 */
export interface ShareCardInfo {
  frame: string;
  time: string;
  driver: string;
  car: string;
  circuit: string;
  /** "Replayed on AWS Lambda in eu-west-1", or null while the server has not answered. */
  proof: string | null;
}

const W = 1200;
const H = 630;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not read the race frame'));
    img.src = src;
  });
}

export async function shareCard(info: ShareCardInfo): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const img = await loadImage(info.frame);
  // Cover the card with the frame, cropped from the middle.
  const scale = Math.max(W / img.width, H / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

  const shade = g.createLinearGradient(0, H * 0.35, 0, H);
  shade.addColorStop(0, 'rgba(5, 7, 13, 0)');
  shade.addColorStop(1, 'rgba(5, 7, 13, 0.92)');
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(5, 7, 13, 0.55)';
  g.fillRect(0, 0, W, 78);

  const mono = '"IBM Plex Mono", monospace';
  g.textBaseline = 'alphabetic';
  g.font = `700 34px ${mono}`;
  g.fillStyle = '#e9f6ff';
  g.fillText('LAMBDA', 40, 52);
  const lw = g.measureText('LAMBDA').width;
  g.fillStyle = '#ff6a2b';
  g.fillText('LINE', 40 + lw, 52);
  g.font = `500 20px ${mono}`;
  g.fillStyle = '#9fb3c8';
  g.textAlign = 'right';
  g.fillText(info.circuit.toUpperCase(), W - 40, 50);

  g.textAlign = 'left';
  g.font = `700 112px ${mono}`;
  g.fillStyle = '#ffffff';
  g.shadowColor = 'rgba(255, 106, 43, 0.6)';
  g.shadowBlur = 28;
  g.fillText(info.time, 40, H - 120);
  g.shadowBlur = 0;
  g.font = `600 30px ${mono}`;
  g.fillStyle = '#7df9ff';
  g.fillText(`@${info.driver}`, 44, H - 70);
  g.font = `500 20px ${mono}`;
  g.fillStyle = '#9fb3c8';
  g.fillText([info.car, info.proof].filter(Boolean).join('  ·  '), 44, H - 36);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not make the image'))), 'image/png'));
}

/** Share the card where the browser can (phones), otherwise download it. */
export async function deliverCard(blob: Blob, fileName: string): Promise<'shared' | 'saved'> {
  const file = new File([blob], fileName, { type: 'image/png' });
  // Desktop browsers can share too, but there a file in Downloads is what people expect.
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'LambdaLine' });
      return 'shared';
    } catch (e) {
      // Closing the share sheet is not an error worth showing; fall through to a download.
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'saved';
}
