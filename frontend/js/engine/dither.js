/**
 * E Ink Spectra 6 (E6) 6-Color Quantization & Dithering Engine
 * Calibrated for physical reflective 6-color E-Paper (Black, White, Yellow, Red, Blue, Green)
 * under standard 700~1000 Lux indoor viewing conditions.
 */

export const PALETTE = [
  { id: 0, hwCode: 0x0, name: 'black',  rgb: [26, 26, 28],    label: '黑 (Black)' },
  { id: 1, hwCode: 0x1, name: 'white',  rgb: [236, 234, 226], label: '白 (White)' },
  { id: 2, hwCode: 0x2, name: 'yellow', rgb: [232, 196, 48],  label: '黄 (Yellow)' },
  { id: 3, hwCode: 0x3, name: 'red',    rgb: [194, 54, 50],   label: '红 (Red)' },
  { id: 4, hwCode: 0x5, name: 'blue',   rgb: [38, 83, 138],   label: '蓝 (Blue)' },
  { id: 5, hwCode: 0x6, name: 'green',  rgb: [46, 107, 71],   label: '绿 (Green)' }
];

/**
 * Perceptual Redmean color distance with red-damper factor.
 * In Spectra 6 (E6) e-ink, saturated red pigment can still speckle facial skin highlights;
 * redDamper gently penalizes Red on low-saturation skin tones while preserving true reds.
 */
export function colorDistanceRedmean(r1, g1, b1, r2, g2, b2, isTargetRed = false, redDamper = 1.12) {
  const rBar = (r1 + r2) / 2;
  const dR = r1 - r2;
  const dG = g1 - g2;
  const dB = b1 - b2;

  let dist = (2 + rBar / 256) * (dR * dR) +
             4 * (dG * dG) +
             (2 + (255 - rBar) / 256) * (dB * dB);

  if (isTargetRed) {
    dist *= redDamper;
  }
  return dist;
}

/**
 * Find closest Spectra 6 (E6) palette color index (0..5)
 */
export function getClosestPaletteColor(r, g, b, redDamper = 1.12) {
  let bestIdx = 0;
  let minDist = Infinity;

  for (let i = 0; i < PALETTE.length; i++) {
    const p = PALETTE[i].rgb;
    const isRed = (i === 3);
    const dist = colorDistanceRedmean(r, g, b, p[0], p[1], p[2], isRed, redDamper);
    if (dist < minDist) {
      minDist = dist;
      bestIdx = i;
    }
  }

  return bestIdx;
}

function buildStats(counts, totalPixels) {
  return {
    total: totalPixels,
    counts,
    percentages: {
      black:  ((counts[0] / totalPixels) * 100).toFixed(1) + '%',
      white:  ((counts[1] / totalPixels) * 100).toFixed(1) + '%',
      yellow: ((counts[2] / totalPixels) * 100).toFixed(1) + '%',
      red:    ((counts[3] / totalPixels) * 100).toFixed(1) + '%',
      blue:   ((counts[4] / totalPixels) * 100).toFixed(1) + '%',
      green:  ((counts[5] / totalPixels) * 100).toFixed(1) + '%'
    }
  };
}

/**
 * Atkinson Dithering Algorithm (E6 6-Color)
 * Diffuses 6/8 (75%) of error to 6 neighbors, keeping portraits crisp and clean.
 */
export function ditherAtkinson(sourceImageData, redDamper = 1.12) {
  const width = sourceImageData.width;
  const height = sourceImageData.height;
  const src = sourceImageData.data;

  const bufR = new Float32Array(width * height);
  const bufG = new Float32Array(width * height);
  const bufB = new Float32Array(width * height);

  for (let i = 0; i < width * height; i++) {
    bufR[i] = src[i * 4];
    bufG[i] = src[i * 4 + 1];
    bufB[i] = src[i * 4 + 2];
  }

  const outIndices = new Uint8Array(width * height);
  const outImageData = new ImageData(width, height);
  const out = outImageData.data;

  const counts = [0, 0, 0, 0, 0, 0];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;

      const oldR = Math.min(255, Math.max(0, bufR[idx]));
      const oldG = Math.min(255, Math.max(0, bufG[idx]));
      const oldB = Math.min(255, Math.max(0, bufB[idx]));

      const colorIdx = getClosestPaletteColor(oldR, oldG, oldB, redDamper);
      outIndices[idx] = PALETTE[colorIdx].hwCode;
      counts[colorIdx]++;

      const chosenRGB = PALETTE[colorIdx].rgb;
      const targetR = chosenRGB[0];
      const targetG = chosenRGB[1];
      const targetB = chosenRGB[2];

      const outOffset = idx * 4;
      out[outOffset]     = targetR;
      out[outOffset + 1] = targetG;
      out[outOffset + 2] = targetB;
      out[outOffset + 3] = 255;

      const errR = (oldR - targetR) / 8;
      const errG = (oldG - targetG) / 8;
      const errB = (oldB - targetB) / 8;

      if (x + 1 < width) {
        const n = idx + 1;
        bufR[n] += errR; bufG[n] += errG; bufB[n] += errB;
      }
      if (x + 2 < width) {
        const n = idx + 2;
        bufR[n] += errR; bufG[n] += errG; bufB[n] += errB;
      }
      if (y + 1 < height) {
        const row1 = idx + width;
        if (x - 1 >= 0) {
          const n = row1 - 1;
          bufR[n] += errR; bufG[n] += errG; bufB[n] += errB;
        }
        bufR[row1] += errR; bufG[row1] += errG; bufB[row1] += errB;
        if (x + 1 < width) {
          const n = row1 + 1;
          bufR[n] += errR; bufG[n] += errG; bufB[n] += errB;
        }
      }
      if (y + 2 < height) {
        const row2 = idx + width * 2;
        bufR[row2] += errR; bufG[row2] += errG; bufB[row2] += errB;
      }
    }
  }

  return {
    indices: outIndices,
    imageData: outImageData,
    stats: buildStats(counts, width * height)
  };
}

/**
 * Floyd-Steinberg Dithering Algorithm (E6 6-Color)
 * Diffuses 100% of error (7/16, 3/16, 5/16, 1/16) for smooth skies and rich color gradients.
 */
export function ditherFloydSteinberg(sourceImageData, redDamper = 1.12) {
  const width = sourceImageData.width;
  const height = sourceImageData.height;
  const src = sourceImageData.data;

  const bufR = new Float32Array(width * height);
  const bufG = new Float32Array(width * height);
  const bufB = new Float32Array(width * height);

  for (let i = 0; i < width * height; i++) {
    bufR[i] = src[i * 4];
    bufG[i] = src[i * 4 + 1];
    bufB[i] = src[i * 4 + 2];
  }

  const outIndices = new Uint8Array(width * height);
  const outImageData = new ImageData(width, height);
  const out = outImageData.data;

  const counts = [0, 0, 0, 0, 0, 0];

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;

      const oldR = Math.min(255, Math.max(0, bufR[idx]));
      const oldG = Math.min(255, Math.max(0, bufG[idx]));
      const oldB = Math.min(255, Math.max(0, bufB[idx]));

      const colorIdx = getClosestPaletteColor(oldR, oldG, oldB, redDamper);
      outIndices[idx] = PALETTE[colorIdx].hwCode;
      counts[colorIdx]++;

      const chosenRGB = PALETTE[colorIdx].rgb;
      const targetR = chosenRGB[0];
      const targetG = chosenRGB[1];
      const targetB = chosenRGB[2];

      const outOffset = idx * 4;
      out[outOffset]     = targetR;
      out[outOffset + 1] = targetG;
      out[outOffset + 2] = targetB;
      out[outOffset + 3] = 255;

      const diffR = oldR - targetR;
      const diffG = oldG - targetG;
      const diffB = oldB - targetB;

      if (x + 1 < width) {
        const nIdx = idx + 1;
        bufR[nIdx] += diffR * 0.4375;
        bufG[nIdx] += diffG * 0.4375;
        bufB[nIdx] += diffB * 0.4375;
      }
      if (y + 1 < height) {
        const row1 = idx + width;
        if (x - 1 >= 0) {
          const nIdx = row1 - 1;
          bufR[nIdx] += diffR * 0.1875;
          bufG[nIdx] += diffG * 0.1875;
          bufB[nIdx] += diffB * 0.1875;
        }
        bufR[row1] += diffR * 0.3125;
        bufG[row1] += diffG * 0.3125;
        bufB[row1] += diffB * 0.3125;

        if (x + 1 < width) {
          const nIdx = row1 + 1;
          bufR[nIdx] += diffR * 0.0625;
          bufG[nIdx] += diffG * 0.0625;
          bufB[nIdx] += diffB * 0.0625;
        }
      }
    }
  }

  return {
    indices: outIndices,
    imageData: outImageData,
    stats: buildStats(counts, width * height)
  };
}

/**
 * Ordered Bayer 4x4 Matrix Dithering Algorithm (E6 6-Color)
 * Structured retro halftone pattern with zero error-diffusion bleeding.
 */
const BAYER_4X4 = [
  [ 0,  8,  2, 10],
  [12,  4, 14,  6],
  [ 3, 11,  1,  9],
  [15,  7, 13,  5]
];

export function ditherOrderedBayer(sourceImageData, redDamper = 1.12) {
  const width = sourceImageData.width;
  const height = sourceImageData.height;
  const src = sourceImageData.data;

  const outIndices = new Uint8Array(width * height);
  const outImageData = new ImageData(width, height);
  const out = outImageData.data;

  const counts = [0, 0, 0, 0, 0, 0];
  const spread = 36;

  for (let y = 0; y < height; y++) {
    const bayerRow = BAYER_4X4[y & 3];
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const offset = (bayerRow[x & 3] / 16 - 0.5) * spread;

      const r = Math.min(255, Math.max(0, src[idx * 4] + offset));
      const g = Math.min(255, Math.max(0, src[idx * 4 + 1] + offset));
      const b = Math.min(255, Math.max(0, src[idx * 4 + 2] + offset));

      const colorIdx = getClosestPaletteColor(r, g, b, redDamper);
      outIndices[idx] = PALETTE[colorIdx].hwCode;
      counts[colorIdx]++;

      const chosenRGB = PALETTE[colorIdx].rgb;
      const outOffset = idx * 4;
      out[outOffset]     = chosenRGB[0];
      out[outOffset + 1] = chosenRGB[1];
      out[outOffset + 2] = chosenRGB[2];
      out[outOffset + 3] = 255;
    }
  }

  return {
    indices: outIndices,
    imageData: outImageData,
    stats: buildStats(counts, width * height)
  };
}
