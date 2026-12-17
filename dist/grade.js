"use strict";

// Preview and export share the same interpolated color grid.

const COLOR_GRID_STEPS = 16;
const COLOR_GRID_SIDE = COLOR_GRID_STEPS + 1;
const GREEN_STRIDE = 3 * COLOR_GRID_SIDE;
const BLUE_STRIDE = GREEN_STRIDE * COLOR_GRID_SIDE;

function buildColorGrid(getDelta) {
  const grid = new Float32Array(BLUE_STRIDE * COLOR_GRID_SIDE);
  let i = 0;
  for (let b = 0; b <= COLOR_GRID_STEPS; b++) {
    for (let g = 0; g <= COLOR_GRID_STEPS; g++) {
      for (let r = 0; r <= COLOR_GRID_STEPS; r++) {
        const rgb = [r, g, b].map(value => value / COLOR_GRID_STEPS);
        for (const delta of getDelta(rgb)) grid[i++] = delta;
      }
    }
  }
  return grid;
}

function mix(a, b, weight) {
  return a + weight * (b - a);
}

function interpolateDelta(grid, i, r, g, b) {
  const green = i + GREEN_STRIDE;
  const blue = i + BLUE_STRIDE;
  const cyan = blue + GREEN_STRIDE;
  const low = mix(mix(grid[i], grid[i + 3], r), mix(grid[green], grid[green + 3], r), g);
  const high = mix(mix(grid[blue], grid[blue + 3], r), mix(grid[cyan], grid[cyan + 3], r), g);
  return mix(low, high, b);
}

function applyColorGrid(pixels, strength, grid) {
  if (strength === 0) return;
  const scale = COLOR_GRID_STEPS / 255;
  const maxCell = COLOR_GRID_STEPS - 1;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] === 0) continue;

    const r = pixels[i] * scale;
    const g = pixels[i + 1] * scale;
    const b = pixels[i + 2] * scale;
    const ri = Math.min(Math.floor(r), maxCell);
    const gi = Math.min(Math.floor(g), maxCell);
    const bi = Math.min(Math.floor(b), maxCell);
    const index = bi * BLUE_STRIDE + gi * GREEN_STRIDE + ri * 3;

    pixels[i] += strength * interpolateDelta(grid, index, r - ri, g - gi, b - bi);
    pixels[i + 1] += strength * interpolateDelta(grid, index + 1, r - ri, g - gi, b - bi);
    pixels[i + 2] += strength * interpolateDelta(grid, index + 2, r - ri, g - gi, b - bi);
  }
}

function createPreset(suffix, getDelta) {
  const grid = buildColorGrid(getDelta);
  return { grade: (pixels, strength) => applyColorGrid(pixels, strength, grid), suffix };
}

const TONE_LEVELS = [0, 16, 32, 64, 96, 128, 160, 192, 224, 240, 255];

function monochromeFilmDelta(rgb, tone, chroma) {
  const [red, green, blue] = rgb;
  const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return filmColorDelta(rgb, tone, chroma).map((delta, i) => delta + 255 * (luma - rgb[i]));
}

function filmColorDelta([red, green, blue], tone, chroma) {
  const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const code = luma * 255;
  let index = 0;
  while (index < TONE_LEVELS.length - 2 && code > TONE_LEVELS[index + 1]) index++;
  const lower = TONE_LEVELS[index];
  const fraction = (code - lower) / (TONE_LEVELS[index + 1] - lower);

  // Smooth C-infinity bounded hue-harmonic basis in opponent color space.
  // Strictly zero on neutral gray (u = v = 0) and bounded across the RGB cube.
  const u = red - 0.5 * (green + blue);
  const v = 0.8660254037844386 * (green - blue);
  const c2 = u * u + v * v;
  const c = Math.sqrt(c2);
  const s0 = c2 / (c + 0.15);
  const d2 = 1 / (c + 0.20);
  const h2c = (u * u - v * v) * d2;
  const h2s = 2 * u * v * d2;
  const d3 = 1 / (c2 + 0.12);
  const h3c = u * (u * u - 3 * v * v) * d3;
  const h3s = v * (3 * u * u - v * v) * d3;
  const hi = c / (c + 0.35);
  const uhi = u * hi;
  const vhi = v * hi;
  const shi = (c2 * c) / (c2 + 0.25);

  const om = 1 - luma;
  const b0 = om * om;
  const b1 = 2 * luma * om;
  const b2 = luma * luma;

  const features = [
    u * b0, v * b0, u * b1, v * b1, u * b2, v * b2,
    s0 * b0, s0 * b1, s0 * b2,
    h2c * b0, h2s * b0, h2c * b1, h2s * b1, h2c * b2, h2s * b2,
    h3c * om, h3s * om, h3c * luma, h3s * luma,
    uhi * om, vhi * om, shi * om, uhi * luma, vhi * luma, shi * luma,
  ];

  return tone[index].map((value, channel) => {
    const offset = mix(value, tone[index + 1][channel], fraction);
    return chroma.reduce((sum, coefficient, i) => sum + features[i] * coefficient[channel], offset);
  });
}

// GR III Positive Film & Negative Film fitted to 13 aligned DNG Standard/Film renders and checked against in-camera JPEGs.
const ricohPositive = {
  tone: [
    [0.00, 0.00, 0.00],
    [-5.28, -5.66, -5.78],
    [-11.97, -11.59, -12.33],
    [-18.57, -19.30, -19.31],
    [-18.47, -19.68, -18.41],
    [-12.57, -12.37, -11.66],
    [-4.71, -5.68, -6.26],
    [1.23, -2.46, -2.01],
    [0.82, -1.71, 0.40],
    [0.28, -1.05, 0.80],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-115.06, 28.19, 37.92],
    [58.55, -22.81, 165.21],
    [135.06, -42.03, -46.64],
    [40.39, 49.02, -56.78],
    [-37.83, -5.58, 0.69],
    [40.66, 11.62, 104.05],
    [39.83, 11.33, -7.70],
    [-10.39, -10.26, 54.47],
    [-45.70, -11.61, -30.18],
    [51.31, -3.53, -19.88],
    [28.21, -1.27, 19.66],
    [30.13, 8.86, -53.18],
    [-113.93, -5.02, 20.52],
    [20.56, -1.27, -16.79],
    [-77.93, 3.10, -29.50],
    [-33.52, -0.05, 29.08],
    [-29.59, 0.84, -14.48],
    [-55.20, -7.75, -16.04],
    [65.76, -1.24, 34.18],
    [-23.06, 4.98, -21.23],
    [3.76, 2.49, -14.71],
    [60.54, -0.51, 42.44],
    [26.43, -1.44, 4.63],
    [26.19, 2.10, 7.81],
    [-0.92, -0.64, -3.03],
  ],
};

const ricohNegative = {
  tone: [
    [0.00, 0.00, 0.00],
    [2.65, 1.67, 1.76],
    [5.21, 3.48, 3.62],
    [7.98, 9.32, 8.97],
    [11.67, 12.92, 12.97],
    [14.22, 15.02, 15.27],
    [14.75, 15.47, 15.44],
    [13.03, 13.64, 13.07],
    [8.82, 8.55, 8.03],
    [4.46, 3.88, 4.21],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [55.06, 34.17, -0.70],
    [-91.33, -36.26, 18.70],
    [48.06, 56.94, 3.88],
    [-67.45, -118.25, 53.20],
    [-13.62, 17.12, 23.27],
    [-38.44, -17.37, 107.61],
    [-32.70, -17.97, -24.27],
    [0.54, 61.04, 26.92],
    [0.71, -6.59, 0.50],
    [18.65, -23.81, -5.66],
    [17.04, -7.83, -7.38],
    [-41.30, 1.65, -6.31],
    [67.16, -10.13, 7.90],
    [-0.22, 2.70, -5.88],
    [15.47, -14.29, -6.15],
    [6.21, 24.70, 14.13],
    [-0.29, -14.27, -12.58],
    [12.58, 0.71, -8.05],
    [-13.39, 9.34, 12.52],
    [-8.84, -8.74, -7.74],
    [0.02, -19.76, -10.44],
    [17.03, 33.26, 11.88],
    [-19.44, 7.29, 7.54],
    [-13.79, -0.93, 8.77],
    [20.12, 9.48, -0.49],
  ],
};

// F Series film simulations fitted across multi-photographer aligned same-RAW comparisons
// (Fujifilm official showcase, average-man X-T5, Hirophotalk, Mirai X-M5, FujiLove, Peltier, FujiFrame).
// Provia is the baseline input for all simulations; Standard uses PRO Neg. Std -> Provia.
const classicChrome = {
  tone: [
    [0.00, 0.00, 0.00],
    [-7.66, -7.08, -7.20],
    [-7.65, -7.04, -7.35],
    [-5.89, -5.58, -5.74],
    [-2.37, -2.06, -2.43],
    [2.07, 2.18, 2.31],
    [5.02, 5.40, 5.09],
    [4.29, 4.29, 4.25],
    [1.39, 2.50, 3.30],
    [-0.19, 1.35, 2.23],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-73.21, 19.47, 11.07],
    [40.21, -37.33, 106.59],
    [29.47, -7.43, -0.64],
    [20.95, 1.00, 8.08],
    [-71.12, 29.66, 19.63],
    [29.15, -39.74, 115.69],
    [35.62, 9.95, 31.35],
    [-25.67, -11.85, -23.87],
    [22.29, 5.90, -10.84],
    [23.18, 15.34, 6.11],
    [-10.47, 2.91, 16.61],
    [-13.44, -0.79, -7.75],
    [-24.45, -11.44, -8.65],
    [-8.59, 11.43, 39.66],
    [-1.76, 0.39, -18.58],
    [0.69, -15.82, -14.81],
    [10.35, 1.71, -11.16],
    [-12.74, 2.96, -6.69],
    [-1.26, -5.72, 6.23],
    [35.08, 12.83, 13.44],
    [4.62, 2.67, 7.21],
    [-1.05, 15.12, 18.00],
    [-13.29, 5.91, 10.68],
    [2.81, -1.89, 12.98],
    [-18.47, 6.79, -1.97],
  ],
};

const classicNegative = {
  tone: [
    [0.00, 0.00, 0.00],
    [-2.45, -0.21, -2.40],
    [-6.10, -1.16, -3.53],
    [-14.69, -7.97, -8.09],
    [-9.50, -6.29, -6.06],
    [10.07, 5.95, 4.24],
    [31.08, 18.12, 13.49],
    [33.19, 20.79, 17.18],
    [21.04, 13.73, 12.62],
    [10.08, 7.10, 7.03],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-148.78, 18.21, 14.26],
    [46.23, -49.38, 130.97],
    [148.30, -7.55, -135.32],
    [-100.50, -37.51, 51.37],
    [-181.48, 24.57, 40.76],
    [32.16, -27.71, 163.45],
    [35.61, -2.12, 14.02],
    [6.71, 22.36, 14.32],
    [-65.47, -33.34, -51.32],
    [18.28, -2.11, -52.50],
    [-19.63, 13.79, 62.09],
    [26.06, 13.39, 12.90],
    [34.67, 6.42, 2.03],
    [-51.95, -11.30, 55.89],
    [46.87, 3.85, -32.42],
    [31.94, 14.22, 0.60],
    [-20.23, -5.44, -26.04],
    [-53.89, -34.34, -14.36],
    [8.57, -4.99, 3.54],
    [10.39, 20.68, 35.02],
    [-6.88, 3.34, 33.77],
    [44.14, 10.36, -0.08],
    [-13.19, -13.02, 18.26],
    [-2.41, -1.53, 18.14],
    [-51.44, -12.24, 7.35],
  ],
};

const provia = {
  tone: [
    [0.00, 0.00, 0.00],
    [-2.02, -2.70, -2.48],
    [-3.10, -3.81, -3.64],
    [-2.78, -2.97, -2.99],
    [-0.64, -0.95, -0.72],
    [0.37, -0.30, -0.18],
    [0.49, -0.21, 0.22],
    [-0.04, 0.01, 0.16],
    [-0.17, 0.14, -0.32],
    [-0.03, -0.01, -0.08],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [78.12, 2.10, -29.08],
    [-32.58, 14.51, -39.54],
    [83.97, -10.08, -14.69],
    [-58.42, 0.27, -75.82],
    [11.39, 9.58, -14.57],
    [-13.40, 1.81, 8.24],
    [-25.05, -23.01, -20.89],
    [-11.55, 10.88, -10.49],
    [5.92, -7.52, 3.86],
    [-10.09, -19.42, -17.12],
    [5.43, 7.27, 12.82],
    [-14.07, -7.18, 6.21],
    [24.41, 7.24, 0.30],
    [-5.47, -6.49, 4.06],
    [19.95, -0.90, 6.70],
    [-0.41, 10.30, 6.68],
    [2.70, -8.25, -2.34],
    [4.18, 10.99, 7.92],
    [0.37, 2.13, -1.33],
    [-0.65, -7.68, -0.20],
    [-3.69, 4.12, -6.54],
    [-5.75, 3.41, -2.88],
    [0.93, 3.30, 1.61],
    [-1.44, 0.63, -2.98],
    [2.37, 1.39, 0.29],
  ],
};

const velvia = {
  tone: [
    [0.00, 0.00, 0.00],
    [-14.10, -13.15, -12.25],
    [-10.72, -11.01, -9.96],
    [-1.39, -3.85, -3.65],
    [1.52, 1.56, 1.46],
    [0.41, 1.04, 0.46],
    [-3.14, -2.72, -1.97],
    [-3.89, -4.98, -2.69],
    [0.69, 0.28, 1.29],
    [1.98, 3.22, 1.64],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [38.98, -0.20, -54.77],
    [-4.26, 22.95, -63.14],
    [46.05, -29.05, 15.08],
    [-67.55, 57.15, -146.01],
    [-4.30, 20.55, -40.75],
    [28.23, -7.75, -5.03],
    [29.12, 7.86, 56.36],
    [-46.14, -6.63, -58.07],
    [58.10, -21.66, 30.52],
    [54.85, -9.68, -5.39],
    [25.11, 11.97, 17.99],
    [-25.83, 6.60, -1.87],
    [6.77, -5.45, -26.05],
    [-0.24, 6.62, 7.55],
    [9.53, 2.75, 4.19],
    [-1.36, -0.62, -8.25],
    [24.77, -0.87, -0.47],
    [-14.43, 9.56, -0.80],
    [-13.21, 3.88, 25.33],
    [8.57, -13.35, -5.94],
    [-2.52, 8.47, -13.90],
    [-8.88, -5.93, -6.85],
    [-10.07, 10.83, 4.12],
    [-3.25, -2.73, 9.73],
    [-4.10, 9.75, -4.10],
  ],
};

const astia = {
  tone: [
    [0.00, 0.00, 0.00],
    [-3.09, -2.52, -1.74],
    [-4.34, -3.94, -4.10],
    [-1.01, -2.23, -2.26],
    [2.44, 1.64, 1.92],
    [3.05, 3.08, 2.91],
    [1.41, 1.95, 1.82],
    [-1.76, -1.89, -1.17],
    [-3.23, -3.94, -3.04],
    [-2.18, -2.79, -2.22],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [1.09, 6.40, -32.01],
    [29.41, 4.20, -4.23],
    [24.86, -13.05, -26.90],
    [24.31, 26.68, -83.59],
    [-50.66, 32.34, -4.76],
    [27.51, -18.98, 84.33],
    [30.81, 5.72, 15.92],
    [-55.57, 1.26, -11.58],
    [56.37, -9.60, -1.16],
    [21.23, 3.58, -24.37],
    [0.51, -6.67, 24.48],
    [-26.69, -7.83, 29.09],
    [-33.57, 6.21, -8.62],
    [6.10, 4.30, 6.86],
    [2.38, 5.78, -10.82],
    [2.18, 1.14, -7.51],
    [11.55, -1.41, -14.31],
    [4.98, -2.46, 11.92],
    [-5.12, 1.00, 28.00],
    [12.63, -6.55, -3.22],
    [6.58, 8.16, -10.58],
    [-11.19, -8.12, 13.41],
    [-6.97, -2.81, 20.28],
    [2.83, -4.82, 13.30],
    [-9.23, -5.46, 10.16],
  ],
};

const realaAce = {
  tone: [
    [0.00, 0.00, 0.00],
    [0.76, 0.78, 0.99],
    [5.78, 5.08, 4.57],
    [2.31, 2.37, 2.64],
    [-2.21, -2.37, -1.80],
    [1.82, 1.91, 2.80],
    [10.32, 10.07, 9.78],
    [12.16, 11.77, 12.26],
    [6.83, 6.59, 7.52],
    [2.91, 2.93, 3.18],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [20.53, 2.85, 10.82],
    [23.47, 32.47, -29.15],
    [-30.77, 0.15, 11.36],
    [42.34, -11.61, 24.64],
    [-2.80, 23.03, 16.87],
    [26.42, 22.27, 7.37],
    [-25.97, -42.76, -43.90],
    [-21.63, -13.05, -18.56],
    [-17.47, -17.24, -27.57],
    [12.24, -5.41, -2.61],
    [-3.73, 7.82, -4.35],
    [6.84, 21.23, 18.21],
    [-19.43, -10.24, 1.41],
    [3.26, 9.50, 21.27],
    [-15.44, -13.95, -11.57],
    [-8.79, -0.86, -2.86],
    [9.48, 5.34, 2.12],
    [1.59, -0.81, 6.12],
    [-3.45, -9.58, -12.86],
    [-4.58, 5.44, 5.34],
    [4.67, 2.39, 9.35],
    [0.67, 7.96, 4.05],
    [-2.11, 2.49, -2.94],
    [0.37, -0.74, -1.21],
    [6.52, 11.90, 5.44],
  ],
};

const proNegHi = {
  tone: [
    [0.00, 0.00, 0.00],
    [-10.22, -9.76, -8.62],
    [-9.14, -8.44, -8.22],
    [-4.27, -5.55, -5.67],
    [-1.07, -0.02, -1.29],
    [-0.74, -0.15, -0.38],
    [-1.57, -1.00, -0.59],
    [-0.77, -0.53, -0.38],
    [1.39, 0.80, 1.68],
    [1.84, 2.56, 1.64],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-64.32, 16.23, 4.75],
    [44.41, -13.88, 70.92],
    [-32.49, -7.94, 23.35],
    [8.74, 19.64, -41.08],
    [-21.71, 16.92, 3.68],
    [30.52, -18.48, 34.73],
    [22.74, 7.08, 30.88],
    [-13.17, -8.22, -12.25],
    [33.08, -1.47, 20.79],
    [30.42, 8.95, -1.45],
    [-2.27, 3.32, 10.24],
    [-10.12, -1.10, -4.73],
    [-6.31, -3.61, -11.71],
    [18.25, 4.56, -0.45],
    [-3.70, 5.16, -12.69],
    [9.71, -1.25, -3.40],
    [16.67, -1.43, -2.85],
    [-1.65, 8.40, -1.08],
    [-11.40, -2.08, 14.97],
    [15.39, -6.14, -2.65],
    [1.51, 3.57, -11.88],
    [-2.32, -2.05, -1.43],
    [-5.61, 6.50, 7.90],
    [-1.18, -1.65, 3.59],
    [5.56, 4.52, -0.28],
  ],
};

const proNegStd = {
  tone: [
    [0.00, 0.00, 0.00],
    [2.16, 2.71, 2.46],
    [3.69, 4.18, 3.96],
    [2.88, 2.87, 2.76],
    [0.72, 0.99, 0.72],
    [-0.47, 0.07, -0.06],
    [-0.51, -0.01, -0.39],
    [-0.18, -0.04, -0.19],
    [0.09, -0.13, 0.36],
    [0.18, 0.11, 0.26],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-67.18, 6.00, 13.59],
    [39.18, -13.95, 54.40],
    [-63.15, 5.76, 17.63],
    [28.24, -4.98, 42.73],
    [-17.01, 1.86, 11.81],
    [25.93, -3.87, 12.92],
    [11.81, -2.00, 0.83],
    [0.51, 3.61, 14.97],
    [6.59, -2.69, -4.35],
    [13.33, 9.20, 12.46],
    [-5.26, 5.45, -1.42],
    [0.00, -5.52, -15.98],
    [-15.87, -3.76, 4.59],
    [18.45, 0.06, -1.73],
    [-17.30, 7.88, -8.46],
    [1.41, 0.89, 1.56],
    [3.62, 4.04, 1.36],
    [10.76, -1.40, -5.49],
    [-4.65, -4.42, -3.22],
    [4.18, 3.67, 2.74],
    [2.64, 0.36, 0.81],
    [1.10, -3.57, -0.13],
    [3.78, -2.70, -0.41],
    [2.85, -1.14, 0.99],
    [8.23, 0.77, -0.79],
  ],
};

const nostalgicNeg = {
  tone: [
    [0.00, 0.00, 0.00],
    [11.55, 4.95, 3.68],
    [8.94, 6.36, 3.32],
    [6.42, 4.39, 3.70],
    [6.51, 2.42, 1.15],
    [6.70, 0.52, -1.32],
    [9.69, 2.10, -4.41],
    [10.23, 2.38, -5.92],
    [7.52, 0.97, -6.04],
    [4.58, 0.90, -4.38],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [128.50, -27.11, -75.48],
    [-6.77, 50.48, -119.78],
    [-118.54, 29.55, 0.43],
    [61.27, -85.93, 162.32],
    [-20.98, -12.30, -31.70],
    [31.96, 10.05, 51.67],
    [-126.11, -45.81, -77.02],
    [20.77, -8.85, -7.31],
    [-49.35, -14.83, -33.46],
    [-90.90, -3.82, 36.09],
    [10.66, -5.58, 29.26],
    [40.95, 14.48, 13.85],
    [-39.89, -3.80, -10.45],
    [-8.48, -11.02, 0.70],
    [-32.03, -15.50, 7.17],
    [-4.12, 5.04, 1.62],
    [-8.65, 1.08, 19.08],
    [17.23, -15.71, -14.10],
    [15.75, 4.14, -17.70],
    [-21.52, 4.65, 2.31],
    [-13.64, -11.82, 16.01],
    [28.15, 24.46, -9.61],
    [30.03, 6.00, -19.35],
    [7.75, 13.92, -4.43],
    [15.33, 11.88, -17.56],
  ],
};

const eterna = {
  tone: [
    [0.00, 0.00, 0.00],
    [12.62, 11.92, 10.83],
    [10.60, 10.94, 10.32],
    [4.15, 4.29, 4.98],
    [0.22, -0.30, 0.17],
    [-0.59, -0.04, -0.45],
    [-0.72, -0.15, -1.12],
    [-3.19, -2.75, -2.66],
    [-5.41, -5.50, -4.95],
    [-3.17, -4.02, -3.93],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-55.48, 6.40, 2.38],
    [48.55, -4.07, 60.99],
    [-90.79, 7.58, 9.69],
    [40.72, -29.58, 105.44],
    [-37.07, 12.29, 26.91],
    [28.23, 1.92, 56.75],
    [1.09, -5.21, -5.45],
    [15.67, 8.22, 30.12],
    [-4.02, -6.36, -39.17],
    [-8.26, 1.16, 1.38],
    [-9.95, 3.34, -7.66],
    [16.35, 4.12, -4.66],
    [-21.20, -2.55, 8.09],
    [-2.90, -1.11, -9.83],
    [-12.44, -0.58, -7.69],
    [3.86, 3.05, 0.85],
    [-7.01, 0.35, -3.65],
    [12.87, -3.55, -18.25],
    [4.53, -1.19, -14.93],
    [-8.91, 5.17, 7.19],
    [-0.15, -1.04, 17.15],
    [6.89, 3.78, -0.70],
    [11.21, -0.96, -10.20],
    [6.94, 0.33, 0.49],
    [1.38, -1.27, -23.96],
  ],
};

const eternaBleachBypass = {
  tone: [
    [0.00, 0.00, 0.00],
    [2.64, 2.81, 1.94],
    [-3.73, -3.22, -3.47],
    [-12.67, -12.85, -12.63],
    [-10.01, -10.12, -10.52],
    [4.49, 4.54, 4.02],
    [18.63, 19.40, 18.46],
    [21.42, 21.93, 21.65],
    [13.30, 13.15, 13.61],
    [6.53, 6.13, 6.29],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [-156.63, 40.42, 26.37],
    [76.29, -37.78, 180.97],
    [-93.01, -24.44, -13.30],
    [19.49, -33.99, 88.21],
    [-115.80, 59.22, 62.42],
    [68.72, -27.25, 158.85],
    [12.78, -1.09, 15.83],
    [36.92, 17.72, 42.66],
    [-29.33, -15.62, -57.50],
    [10.77, 2.43, -15.89],
    [-12.51, -0.84, 9.63],
    [21.85, 4.99, -2.86],
    [1.01, -0.25, 5.09],
    [3.13, 4.69, -15.91],
    [-1.56, -11.56, -39.31],
    [17.32, -5.40, 3.38],
    [-2.20, -8.96, -2.33],
    [-9.87, 3.99, -24.20],
    [-0.57, 4.37, -4.55],
    [5.06, 4.36, 16.80],
    [-0.92, -3.97, 21.75],
    [14.56, 8.75, 23.32],
    [-2.66, 14.35, 7.55],
    [4.63, 1.57, 11.95],
    [-17.94, 5.61, -17.28],
  ],
};

const acros = {
  tone: [
    [0.00, 0.00, 0.00],
    [-2.34, -2.34, -2.34],
    [-5.29, -5.29, -5.29],
    [-4.76, -4.76, -4.76],
    [-2.33, -2.33, -2.33],
    [-0.65, -0.65, -0.65],
    [0.84, 0.84, 0.84],
    [1.54, 1.54, 1.54],
    [2.61, 2.61, 2.61],
    [2.92, 2.92, 2.92],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [8.04, 8.04, 8.04],
    [-13.78, -13.78, -13.78],
    [-8.77, -8.77, -8.77],
    [-10.88, -10.88, -10.88],
    [14.91, 14.91, 14.91],
    [-7.57, -7.57, -7.57],
    [15.54, 15.54, 15.54],
    [3.39, 3.39, 3.39],
    [2.59, 2.59, 2.59],
    [8.69, 8.69, 8.69],
    [-0.66, -0.66, -0.66],
    [2.31, 2.31, 2.31],
    [-4.30, -4.30, -4.30],
    [5.78, 5.78, 5.78],
    [-6.43, -6.43, -6.43],
    [3.57, 3.57, 3.57],
    [-3.80, -3.80, -3.80],
    [5.91, 5.91, 5.91],
    [-1.97, -1.97, -1.97],
    [1.43, 1.43, 1.43],
    [-1.40, -1.40, -1.40],
    [4.48, 4.48, 4.48],
    [3.42, 3.42, 3.42],
    [-0.08, -0.08, -0.08],
    [7.18, 7.18, 7.18],
  ],
};

const acrosRed = {
  tone: [
    [0.00, 0.00, 0.00],
    [-2.29, -2.29, -2.29],
    [-4.97, -4.97, -4.97],
    [-4.11, -4.11, -4.11],
    [-2.08, -2.08, -2.08],
    [0.19, 0.19, 0.19],
    [1.19, 1.19, 1.19],
    [1.78, 1.78, 1.78],
    [2.39, 2.39, 2.39],
    [2.30, 2.30, 2.30],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [83.36, 83.36, 83.36],
    [5.92, 5.92, 5.92],
    [51.26, 51.26, 51.26],
    [25.83, 25.83, 25.83],
    [95.33, 95.33, 95.33],
    [10.43, 10.43, 10.43],
    [40.05, 40.05, 40.05],
    [-27.84, -27.84, -27.84],
    [1.25, 1.25, 1.25],
    [24.97, 24.97, 24.97],
    [-11.15, -11.15, -11.15],
    [25.60, 25.60, 25.60],
    [-40.06, -40.06, -40.06],
    [34.48, 34.48, 34.48],
    [-31.06, -31.06, -31.06],
    [-3.01, -3.01, -3.01],
    [-3.20, -3.20, -3.20],
    [3.26, 3.26, 3.26],
    [-10.10, -10.10, -10.10],
    [31.23, 31.23, 31.23],
    [6.62, 6.62, 6.62],
    [-6.20, -6.20, -6.20],
    [17.78, 17.78, 17.78],
    [4.39, 4.39, 4.39],
    [1.60, 1.60, 1.60],
  ],
};

const sepia = {
  tone: [
    [0.00, 0.00, 0.00],
    [12.31, -2.50, -10.21],
    [18.56, -3.54, -19.68],
    [27.35, -5.29, -27.05],
    [26.45, -4.94, -25.60],
    [26.08, -5.09, -25.20],
    [26.15, -4.85, -24.82],
    [26.10, -4.92, -25.07],
    [19.42, -3.46, -18.05],
    [9.11, -1.23, -7.99],
    [0.00, 0.00, 0.00],
  ],
  chroma: [
    [3.97, 1.55, 2.04],
    [-19.09, -10.18, -10.01],
    [-6.34, -4.73, -5.03],
    [-6.45, -10.01, -9.50],
    [5.27, 5.05, 5.55],
    [-10.54, -11.46, -13.80],
    [19.57, 11.14, 3.37],
    [0.14, 5.68, 11.96],
    [9.23, 2.39, -0.97],
    [1.39, 2.02, 1.67],
    [-4.89, -6.59, -7.61],
    [-0.72, 1.13, 0.82],
    [-7.09, -3.89, -3.38],
    [5.96, 2.92, 0.37],
    [-0.39, -3.20, -4.14],
    [2.02, 1.78, 2.07],
    [-1.31, -2.22, -2.70],
    [3.82, 3.59, 4.29],
    [-1.57, 0.34, 1.26],
    [1.56, 1.23, 1.09],
    [3.07, -0.02, -0.15],
    [0.48, 2.93, 4.56],
    [1.87, 2.13, 2.23],
    [0.44, 0.38, 0.53],
    [3.18, 4.55, 4.72],
  ],
};

// Color Chrome Effect (STRONG) fitted to 15 aligned OFF/STRONG comparisons
// across Fujifilm official samples, Hirophotalk, Iwa-maru and Mountainview Japan.
const colorChromeCoefficients = [
  [-46.59, -65.29, -37.08],
  [27.25, 60.80, -6.66],
  [45.29, 57.65, 37.63],
  [-65.15, -15.29, 48.89],
  [48.99, -29.36, -38.66],
  [-38.07, 32.19, -62.15],
  [88.18, -19.39, 111.73],
  [32.70, 9.42, -53.48],
  [50.12, -10.17, 54.71],
];

function colorEffectDelta([red, green, blue]) {
  const spread = Math.max(red, green, blue) - Math.min(red, green, blue);
  // A one-cell neutral margin prevents interpolation from tinting gray pixels.
  const neutralWeight = Math.min(1, Math.max(0, (spread - 1 / COLOR_GRID_STEPS) * 12));
  const colorWeight = Math.max(0, Math.max(red, green) - blue) * neutralWeight;
  if (colorWeight === 0) return [0, 0, 0];
  const luma = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  const rg = red - green;
  const w2 = colorWeight * spread;
  const absRg = Math.sqrt(rg * rg + 0.01) - 0.1;
  const features = [
    colorWeight,
    colorWeight * luma,
    colorWeight * luma * luma,
    w2,
    w2 * luma,
    colorWeight * rg,
    colorWeight * rg * luma,
    colorWeight * absRg,
    colorWeight * absRg * luma,
  ];
  return [0, 1, 2].map(channel =>
    colorChromeCoefficients.reduce((sum, coef, i) => sum + features[i] * coef[channel], 0)
  );
}


function createFilmPreset(suffix, { tone, chroma }, getDelta = filmColorDelta) {
  return createPreset(suffix, rgb => getDelta(rgb, tone, chroma));
}

// Preview and export use the same unedited crop. A new crop creates new ImageData.
const portraitScenes = new WeakMap();

function analyzePortraitScene({ data }) {
  const histogram = new Float64Array(256);
  let total = 0, chroma = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2], weight = data[i + 3];
    histogram[Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b)] += weight;
    chroma += weight * (Math.max(r, g, b) - Math.min(r, g, b));
    total += weight;
  }
  if (!total) return {};
  function percentile(fraction) {
    let remaining = total * fraction;
    for (let i = 0; i < 256; i++) {
      remaining -= histogram[i];
      if (remaining <= 0) return i;
    }
    return 255;
  }
  const low = percentile(0.05), mid = percentile(0.5), high = percentile(0.95);
  const clamp = x => Math.min(1, Math.max(0, x));
  return {
    // Back off contrast on images that already fill the tonal range.
    contrast: 0.88 - 0.48 * clamp((high - low - 145) / 95),
    deepen: 0.25 + 0.75 * clamp((mid - 38) / 76),
    lift: 0.25 + 0.75 * clamp((206 - mid) / 76),
    color: 0.85 - 0.48 * clamp((chroma / total - 32) / 72),
  };
}

// Score warm, moderately saturated pixels. Scale with brightness so shadowed
// skin can contribute without treating neutral shadows or vivid reds as skin.
function skinConfidence(r, g, b) {
  const scale = 1 / (r + 32);
  const rg = (r - g) * scale, gb = (g - b) * scale;
  return Math.max(0, Math.min(1, (rg - 0.025) * 13, (0.59 - rg) * 7,
    (gb + 0.1) * 12, (0.34 - gb) * 10, (rg - 0.55 * gb + 0.04) * 10,
    (r - 14) / 26, (0.75 - rg - gb) * 6));
}

// Sample a broad neighborhood from the original crop. The same field is
// interpolated at export resolution, so band boundaries never affect contrast.
function portraitLightField({ data, width, height }) {
  if (!width || !height) return null;
  const scale = 32 / Math.max(width, height);
  const cols = Math.max(1, Math.round(width * scale));
  const rows = Math.max(1, Math.round(height * scale));
  const sum = new Float64Array(cols * rows);
  const skin = new Float64Array(sum.length);
  const weights = new Float64Array(sum.length);
  for (let y = 0; y < height; y++) {
    const base = Math.floor(y * rows / height) * cols;
    for (let x = 0, i = y * width * 4; x < width; x++, i += 4) {
      const cell = base + Math.floor(x * cols / width);
      const alpha = data[i + 3];
      weights[cell] += alpha;
      skin[cell] += alpha * skinConfidence(data[i], data[i + 1], data[i + 2]);
      sum[cell] += alpha * (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
  }
  const field = new Float32Array(sum.length);
  const mask = new Float32Array(sum.length);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      let light = 0, weight = 0, confidence = 0;
      for (let y = Math.max(0, j - 2); y <= Math.min(j + 2, rows - 1); y++) {
        for (let x = Math.max(0, i - 2); x <= Math.min(i + 2, cols - 1); x++) {
          const w = (3 - Math.abs(x - i)) * (3 - Math.abs(y - j));
          light += w * sum[y * cols + x];
          confidence += w * skin[y * cols + x];
          weight += w * weights[y * cols + x];
        }
      }
      field[j * cols + i] = weight ? light / weight : 128;
      mask[j * cols + i] = weight ? Math.min(1, 2.4 * confidence / weight) : 0;
    }
  }
  return (pixels, source, amount, w, h, start) => {
    for (let row = 0; row < pixels.length / (4 * w); row++) {
      const y = Math.max(0, Math.min(rows - 1, (start + row + 0.5) * rows / h - 0.5));
      const top = Math.floor(y) * cols, bottom = Math.min(top + cols, field.length - cols);
      for (let x = 0, i = row * w * 4; x < w; x++, i += 4) {
        if (!pixels[i + 3]) continue;
        const u = Math.max(0, Math.min(cols - 1, (x + 0.5) * cols / w - 0.5));
        const a = Math.floor(u), b = Math.min(a + 1, cols - 1);
        const nearby = mix(mix(field[top + a], field[top + b], u - a),
          mix(field[bottom + a], field[bottom + b], u - a), y - Math.floor(y));
        const support = mix(mix(mask[top + a], mask[top + b], u - a),
          mix(mask[bottom + a], mask[bottom + b], u - a), y - Math.floor(y));
        const r = source[i], g = source[i + 1], blue = source[i + 2];
        const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2];
        // Extend the mask into pale highlights and cool penumbra, but stop
        // at strongly colored clothing, foliage, lips and near-black hair.
        const fringe = Math.max(0, Math.min(1, (r - 18) / 35, (r - g + 22) / 20,
          (r - blue + 28) / 25, (g - blue + 35) / 22, (0.58 * r - (r - g)) / 42,
          (0.68 * r - (r - blue)) / 40, (0.36 * r - (g - blue)) / 28));
        const protect = Math.min(0.94, skinConfidence(r, g, blue) * (0.24 + 0.68 * support)
          + 0.76 * fringe * support);
        if (protect > 0) {
          // Restore the source chroma while retaining most of the tone curve.
          const dy = 0.7 * (luma - (0.2126 * r + 0.7152 * g + 0.0722 * blue));
          pixels[i] = mix(pixels[i], r + dy, protect);
          pixels[i + 1] = mix(pixels[i + 1], g + dy, protect);
          pixels[i + 2] = mix(pixels[i + 2], blue + dy, protect);
        }
        const diff = luma - nearby;
        const room = diff > 0 ? 255 - Math.max(pixels[i], pixels[i + 1], pixels[i + 2])
          : Math.min(pixels[i], pixels[i + 1], pixels[i + 2]);
        const offset = amount * (1 - 0.55 * protect) * diff / (60 + Math.abs(diff)) * luma * (255 - luma) / 16256
          * Math.min(1, room / 24);
        pixels[i] += offset;
        pixels[i + 1] += offset;
        pixels[i + 2] += offset;
      }
    }
  };
}

// HSL hue bands with soft edges. Low-chroma colors fade out of the masks.
function portraitHues(r, g, b) {
  const max = Math.max(r, g, b), c = max - Math.min(r, g, b);
  const hue = !c ? 0 : 60 * (max === r ? (g - b) / c : max === g ? 2 + (b - r) / c : 4 + (r - g) / c);
  function band(center, radius) {
    const distance = Math.abs(hue - center);
    const t = Math.max(0, 1 - Math.min(distance, 360 - distance) / radius);
    return t * t * (3 - 2 * t) * Math.min(1, c * 5);
  }
  return {
    red: band(0, 32), amber: band(39, 35), gold: band(53, 31),
    green: band(106, 69), blue: band(218, 66), violet: band(292, 65),
    skin: band(23, 28) * Math.min(1, Math.max(0, (0.78 - c) * 4)),
  };
}

function portraitPreset(name, tone, shadows, lights, saturation, detail, accents) {
  function build({ contrast = 0.7, deepen = 1, lift = 1, color = 0.75 }, field) {
    const preset = createPreset(name, ([r, g, b]) => {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const k = Math.min(7, Math.floor(y * 8));
      const delta = mix(tone[k], tone[k + 1], y * 8 - k) - y * 255;
      const masks = portraitHues(r, g, b);
      const skin = masks.skin * Math.min(1, y * 6);
      const toneShift = delta * contrast * (delta < 0 ? deepen : lift) * (1 - 0.5 * skin);
      const dark = 9.48 * y * (1 - y) ** 3;
      const bright = 9.48 * (1 - y) * y ** 3;
      const [sat, light, dr, dg, db] = accents(masks);
      const shift = [dr, dg, db];
      const amount = color * (1 - 0.82 * skin);
      const mid = 4 * y * (1 - y);
      return [r, g, b].map((channel, i) => {
        const tint = shadows[i] * dark + lights[i] * bright;
        const chromaShift = (saturation + sat - 1) * (channel - y) * 255;
        const change = toneShift + amount * (tint + chromaShift + mid * (light + shift[i]));
        // Ease into the channel limit instead of flattening saturated reds and deep shadows.
        const room = (change > 0 ? 1 - channel : channel) * 255;
        if (!room) return 0;
        const excess = Math.abs(change) / room - 0.6;
        if (excess <= 0) return change;
        return Math.sign(change) * room * (1 - 0.4 / (1 + excess / 0.4));
      });
    });
    if (!field) return preset;
    return {
      suffix: name,
      grade(pixels, strength, width, height, start = 0) {
        if (!strength) return;
        const source = width && height ? new Uint8ClampedArray(pixels) : null;
        preset.grade(pixels, strength);
        if (source) field(pixels, source, detail * strength, width, height, start);
      },
    };
  }

  let fallback;
  return {
    suffix: name,
    grade(pixels, strength) {
      fallback ??= build({});
      fallback.grade(pixels, strength);
    },
    forPhoto(image) {
      if (!portraitScenes.has(image)) {
        portraitScenes.set(image, {
          stats: analyzePortraitScene(image), field: portraitLightField(image), presets: new Map(),
        });
      }
      const scene = portraitScenes.get(image);
      if (!scene.presets.has(name)) scene.presets.set(name, build(scene.stats, scene.field));
      return scene.presets.get(name);
    },
  };
}

// Accent callbacks return saturation adjustment, luminance and RGB offsets.
const photoPresets = {
  neon: portraitPreset("霓虹街口", [0, 16, 43, 82, 132, 182, 216, 237, 255],
    [-22, 7, 8], [13, 1, -16], 1.02, 10,
    ({ red, green, blue, violet }) =>
      [0.19 * red - 0.32 * green - 0.25 * violet, -12 * green, -13 * green, 10 * blue, 20 * green - 9 * red]),
  moss: portraitPreset("墨綠夜閃", [0, 35, 48, 67, 104, 154, 210, 238, 255],
    [-5, 9, -9], [13, -4, 4], 0.73, 13,
    ({ red, green, blue, violet }) =>
      [0.35 * red - 0.2 * violet, -17 * green - 10 * blue, 7 * red, 5 * blue, 9 * green]),
  maple: portraitPreset("楓林斜陽", [0, 32, 54, 83, 122, 164, 201, 226, 255],
    [4, 3, -5], [21, 1, -17], 0.87, 10,
    ({ red, amber, green, blue }) =>
      [0.31 * red + 0.22 * amber - 0.56 * green - 0.25 * blue, -35 * green - 10 * blue,
        25 * amber + 10 * green, -14 * amber, -12 * red - 9 * green]),
  ruby: portraitPreset("雪夜緋紅", [0, 15, 40, 79, 133, 182, 217, 238, 255],
    [-6, -1, 13], [11, -2, 0], 0.96, 9,
    ({ red, green, blue, violet }) =>
      [0.3 * red + 0.14 * blue - 0.36 * green - 0.24 * violet, -17 * blue, 14 * red, 4 * red, -36 * red]),
  honey: portraitPreset("花影午後", [0, 43, 70, 97, 126, 155, 183, 212, 255],
    [-12, 12, 6], [18, 2, -13], 0.56, 6,
    ({ gold, green, violet, blue }) =>
      [0.55 * gold, 19 * gold - 18 * green - 12 * violet - 10 * blue, 15 * gold, -4 * gold, -19 * gold]),
  "teal-orange": portraitPreset("青橙電影", [0, 28, 53, 87, 130, 170, 205, 231, 255],
    [-24, 10, 16], [24, 4, -22], 0.95, 8,
    ({ red, amber, green, blue, violet }) =>
      [0.14 * amber - 0.27 * green - 0.34 * violet, -7 * green,
        -28 * green - 18 * blue + 12 * amber, 22 * red + 24 * blue, 44 * green - 10 * blue - 13 * amber]),
  positive: createFilmPreset("紀實正片", classicChrome),
  negative: createFilmPreset("暖影負片", classicNegative),
  standard: createFilmPreset("標準通用", provia),
  "color-effect": createPreset("彩色效果", colorEffectDelta),
  velvia: createFilmPreset("濃彩風景", velvia),
  astia: createFilmPreset("柔光人像", astia),
  "reala-ace": createFilmPreset("清透日光", realaAce),
  "pro-neg-hi": createFilmPreset("深影人像", proNegHi),
  "pro-neg-std": createFilmPreset("柔階人像", proNegStd),
  "nostalgic-neg": createFilmPreset("琥珀相紙", nostalgicNeg),
  eterna: createFilmPreset("柔調電影", eterna),
  "eterna-bleach-bypass": createFilmPreset("銀灰電影", eternaBleachBypass),
  acros: createFilmPreset("銀鹽黑白", acros, monochromeFilmDelta),
  "acros-red": createFilmPreset("紅鏡黑白", acrosRed, monochromeFilmDelta),
  sepia: createFilmPreset("暖棕相紙", sepia, monochromeFilmDelta),
  "r-positive": createFilmPreset("R正片", ricohPositive),
  "r-negative": createFilmPreset("R負片", ricohNegative),
};
