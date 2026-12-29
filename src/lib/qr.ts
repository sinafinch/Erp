/**
 * Minimal QR Code encoder (byte mode, error correction level M, versions 1–10).
 * It is used for station labels and stock-count labels: the text is a short URL.
 * No dependencies; the output is a boolean matrix or an SVG string.
 */

type BlockSpec = [count: number, totalPerBlock: number, dataPerBlock: number];

/** Reed-Solomon block layout for error correction level M, versions 1–10. */
const BLOCKS_M: Record<number, BlockSpec[]> = {
  1: [[1, 26, 16]],
  2: [[1, 44, 28]],
  3: [[1, 70, 44]],
  4: [[2, 50, 32]],
  5: [[2, 67, 43]],
  6: [[4, 43, 27]],
  7: [[4, 49, 31]],
  8: [
    [2, 60, 38],
    [2, 61, 39],
  ],
  9: [
    [3, 58, 36],
    [2, 59, 37],
  ],
  10: [
    [4, 69, 43],
    [1, 70, 44],
  ],
};

const ALIGNMENT_POSITIONS: Record<number, number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

/** Format bits of error correction level M (L=1, M=0, Q=3, H=2). */
const ECL_FORMAT_BITS_M = 0;

// ---------- Galois field GF(256) arithmetic ----------

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let value = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = value;
    GF_LOG[value] = i;
    value <<= 1;
    if (value & 0x100) value ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  return a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/** Generator polynomial coefficients, low-to-high (the highest coefficient is 1). */
function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= gfMul(poly[j], GF_EXP[i]);
      next[j + 1] ^= poly[j];
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(data: number[], generator: number[], ecLength: number): number[] {
  // Long division of the message polynomial by the generator polynomial.
  // rem is kept high-to-low: rem[0] is the coefficient of x^(ecLength-1).
  // The message is multiplied by x^ecLength, so ecLength zero bytes follow the data.
  const rem = new Array<number>(ecLength).fill(0);
  for (let index = 0; index < data.length + ecLength; index++) {
    const byte = index < data.length ? data[index] : 0;
    const lead = rem[0];
    rem.shift();
    rem.push(byte);
    if (lead !== 0) {
      for (let j = 0; j < ecLength; j++) {
        rem[j] ^= gfMul(generator[ecLength - 1 - j], lead);
      }
    }
  }
  return rem;
}

// ---------- data encoding ----------

function charCountBits(version: number): number {
  return version <= 9 ? 8 : 16;
}

function dataCodewordCapacity(version: number): number {
  return (BLOCKS_M[version] ?? []).reduce((sum, [count, , data]) => sum + count * data, 0);
}

function encodeDataCodewords(bytes: Uint8Array, version: number): number[] {
  const capacityBits = dataCodewordCapacity(version) * 8;
  const bits: number[] = [];
  const pushBits = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  pushBits(0b0100, 4); // byte mode
  pushBits(bytes.length, charCountBits(version));
  for (const byte of bytes) pushBits(byte, 8);

  const terminator = Math.min(4, capacityBits - bits.length);
  for (let i = 0; i < terminator; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    codewords.push(byte);
  }
  const padBytes = [0xec, 0x11];
  let padIndex = 0;
  while (codewords.length < capacityBits / 8) {
    codewords.push(padBytes[padIndex % 2]);
    padIndex++;
  }
  return codewords;
}

function addErrorCorrection(data: number[], version: number): number[] {
  const specs = BLOCKS_M[version];
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let offset = 0;
  for (const [count, total, dataLength] of specs) {
    const ecLength = total - dataLength;
    const generator = rsGenerator(ecLength);
    for (let i = 0; i < count; i++) {
      const block = data.slice(offset, offset + dataLength);
      offset += dataLength;
      dataBlocks.push(block);
      ecBlocks.push(rsRemainder(block, generator, ecLength));
    }
  }

  const result: number[] = [];
  const maxData = Math.max(...dataBlocks.map((block) => block.length));
  for (let i = 0; i < maxData; i++) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i]);
  }
  const maxEc = Math.max(...ecBlocks.map((block) => block.length));
  for (let i = 0; i < maxEc; i++) {
    for (const block of ecBlocks) if (i < block.length) result.push(block[i]);
  }
  return result;
}

/** Picks the smallest version (1–10) whose data capacity fits the text. */
function chooseVersion(byteLength: number): number {
  for (let version = 1; version <= 10; version++) {
    const capacityBits = dataCodewordCapacity(version) * 8;
    const neededBits = 4 + charCountBits(version) + byteLength * 8;
    if (neededBits <= capacityBits) return version;
  }
  throw new Error("QR text is too long (maximum 10 versions / about 213 bytes).");
}

// ---------- matrix construction ----------

type Grid = { modules: boolean[][]; reserved: boolean[][] };

function makeGrid(size: number): Grid {
  return {
    modules: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
    reserved: Array.from({ length: size }, () => new Array<boolean>(size).fill(false)),
  };
}

function setFunction(grid: Grid, x: number, y: number, dark: boolean): void {
  if (y < 0 || x < 0 || y >= grid.modules.length || x >= grid.modules.length) return;
  grid.modules[y][x] = dark;
  grid.reserved[y][x] = true;
}

function drawFinder(grid: Grid, centerRow: number, centerCol: number): void {
  const size = grid.modules.length;
  for (let dr = -4; dr <= 4; dr++) {
    for (let dc = -4; dc <= 4; dc++) {
      const r = centerRow + dr;
      const c = centerCol + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      const dark = dist !== 2 && dist !== 4;
      setFunction(grid, c, r, dark);
    }
  }
}

function drawAlignment(grid: Grid, centerRow: number, centerCol: number): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      setFunction(grid, centerCol + dc, centerRow + dr, dist !== 1);
    }
  }
}

function drawFunctionPatterns(grid: Grid, version: number): void {
  const size = grid.modules.length;

  drawFinder(grid, 3, 3);
  drawFinder(grid, 3, size - 4);
  drawFinder(grid, size - 4, 3);

  // Timing patterns (row 6 and column 6).
  for (let i = 8; i < size - 8; i++) {
    setFunction(grid, 6, i, i % 2 === 0);
    setFunction(grid, i, 6, i % 2 === 0);
  }

  const positions = ALIGNMENT_POSITIONS[version] ?? [];
  const first = positions[0];
  const last = positions[positions.length - 1];
  for (const row of positions) {
    for (const col of positions) {
      // Center patterns that would overlap one of the three finder patterns are skipped.
      const overlapsFinder =
        (row === first && col === first) ||
        (row === first && col === last) ||
        (row === last && col === first);
      if (overlapsFinder) continue;
      drawAlignment(grid, row, col);
    }
  }

  // Reserve format information areas (values are written after masking).
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunction(grid, 8, i, false);
      setFunction(grid, i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunction(grid, size - 1 - i, 8, false);
    setFunction(grid, 8, size - 1 - i, false);
  }
  setFunction(grid, 8, size - 8, true); // dark module

  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunction(grid, a, b, bit);
      setFunction(grid, b, a, bit);
    }
  }
}

function placeDataBits(grid: Grid, codewords: number[]): void {
  const size = grid.modules.length;
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vert : vert;
        if (grid.reserved[y][x]) continue;
        let dark = false;
        if (bitIndex < codewords.length * 8) {
          dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) === 1;
        }
        grid.modules[y][x] = dark;
        bitIndex++;
      }
    }
  }
}

function maskBit(mask: number, x: number, y: number): boolean {
  switch (mask) {
    case 0:
      return (x + y) % 2 === 0;
    case 1:
      return y % 2 === 0;
    case 2:
      return x % 3 === 0;
    case 3:
      return (x + y) % 3 === 0;
    case 4:
      return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0;
    case 5:
      return ((x * y) % 2) + ((x * y) % 3) === 0;
    case 6:
      return (((x * y) % 2) + ((x * y) % 3)) % 2 === 0;
    default:
      return (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
  }
}

function drawFormatBits(grid: Grid, mask: number): void {
  const size = grid.modules.length;
  const data = (ECL_FORMAT_BITS_M << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;

  for (let i = 0; i <= 5; i++) setFunction(grid, 8, i, bit(i));
  setFunction(grid, 8, 7, bit(6));
  setFunction(grid, 8, 8, bit(7));
  setFunction(grid, 7, 8, bit(8));
  for (let i = 9; i < 15; i++) setFunction(grid, 14 - i, 8, bit(i));

  for (let i = 0; i < 8; i++) setFunction(grid, size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) setFunction(grid, 8, size - 15 + i, bit(i));
  setFunction(grid, 8, size - 8, true);
}

function applyMask(grid: Grid, mask: number): Grid {
  const size = grid.modules.length;
  const next = makeGrid(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      next.reserved[y][x] = grid.reserved[y][x];
      next.modules[y][x] = grid.reserved[y][x]
        ? grid.modules[y][x]
        : grid.modules[y][x] !== maskBit(mask, x, y);
    }
  }
  drawFormatBits(next, mask);
  return next;
}

function penaltyScore(modules: boolean[][]): number {
  const size = modules.length;
  let penalty = 0;

  const scoreLine = (get: (i: number) => boolean): void => {
    let runColor = get(0);
    let runLength = 1;
    for (let i = 1; i < size; i++) {
      const value = get(i);
      if (value === runColor) {
        runLength++;
      } else {
        if (runLength >= 5) penalty += 3 + (runLength - 5);
        runColor = value;
        runLength = 1;
      }
    }
    if (runLength >= 5) penalty += 3 + (runLength - 5);

    // Finder-like patterns: 1:1:3:1:1 followed or preceded by 4 light modules.
    let line = "";
    for (let i = 0; i < size; i++) line += get(i) ? "1" : "0";
    const patternA = "10111010000";
    const patternB = "00001011101";
    for (let i = 0; i + 11 <= line.length; i++) {
      const part = line.slice(i, i + 11);
      if (part === patternA || part === patternB) penalty += 40;
    }
  };

  for (let y = 0; y < size; y++) scoreLine((x) => modules[y][x]);
  for (let x = 0; x < size; x++) scoreLine((y) => modules[y][x]);

  // 2×2 blocks of the same color.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const value = modules[y][x];
      if (
        value === modules[y][x + 1] &&
        value === modules[y + 1][x] &&
        value === modules[y + 1][x + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Balance of dark and light modules.
  let dark = 0;
  for (const row of modules) for (const cell of row) if (cell) dark++;
  const total = size * size;
  const percent = (dark * 100) / total;
  const deviation = Math.floor(Math.abs(percent - 50) / 5);
  penalty += deviation * 10;

  return penalty;
}

/** Builds the QR matrix of a text. Row-major; true = dark module. */
export function qrMatrix(text: string): boolean[][] {
  return buildQr(text).modules;
}

/** Matrix with the chosen version and mask; used by tests and diagnostics. */
export function buildQr(text: string): { version: number; mask: number; modules: boolean[][] } {
  const bytes = new TextEncoder().encode(text);
  const version = chooseVersion(bytes.length);
  const size = 17 + 4 * version;

  const dataCodewords = encodeDataCodewords(bytes, version);
  const allCodewords = addErrorCorrection(dataCodewords, version);

  const grid = makeGrid(size);
  drawFunctionPatterns(grid, version);
  placeDataBits(grid, allCodewords);

  let best: Grid | null = null;
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(grid, mask);
    const score = penaltyScore(candidate.modules);
    if (score < bestPenalty) {
      bestPenalty = score;
      best = candidate;
      bestMask = mask;
    }
  }
  return { version, mask: bestMask, modules: (best ?? grid).modules };
}

export type QrSvgOptions = {
  /** Width and height in pixels. Default 160. */
  size?: number;
  /** Quiet zone in modules. Default 4. */
  margin?: number;
};

/** SVG markup of a QR code (white background, dark modules). */
export function qrSvg(text: string, options: QrSvgOptions = {}): string {
  const modules = qrMatrix(text);
  const count = modules.length;
  const margin = Math.max(0, Math.trunc(options.margin ?? 4));
  const total = count + margin * 2;
  const size = Math.max(32, Math.trunc(options.size ?? 160));

  let path = "";
  for (let y = 0; y < count; y++) {
    let x = 0;
    while (x < count) {
      if (!modules[y][x]) {
        x++;
        continue;
      }
      let run = 1;
      while (x + run < count && modules[y][x + run]) run++;
      path += `M${x + margin} ${y + margin}h${run}v1h-${run}z`;
      x += run;
    }
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img">` +
    `<rect width="${total}" height="${total}" fill="#ffffff"/>` +
    `<path d="${path}" fill="#000000"/></svg>`
  );
}

/** Data URL of the SVG, ready for an <img> src. */
export function qrDataUrl(text: string, options: QrSvgOptions = {}): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(qrSvg(text, options))}`;
}
