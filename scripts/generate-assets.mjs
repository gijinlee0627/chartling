import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = join(SCRIPT_DIR, "..");
const CHARACTERS_DIR = join(PROJECT_ROOT, "public", "characters");
const CHARACTER_DIR = join(CHARACTERS_DIR, "default");
const ICON_DIR = join(PROJECT_ROOT, "public", "icons");

const LOGICAL_FRAME_SIZE = 48;
const FRAME_SCALE = 2;
const FRAME_SIZE = LOGICAL_FRAME_SIZE * FRAME_SCALE;
const COLUMNS = 8;
const ROWS = 3;

const palette = {
  outline: "#153247",
  outlineSoft: "#244a5c",
  tealDark: "#207f78",
  teal: "#39bba3",
  mint: "#82e4c5",
  mintLight: "#c0f4d9",
  face: "#ffe5ad",
  faceShade: "#efbd82",
  blush: "#ef7f83",
  scarf: "#ffc857",
  scarfShade: "#e99635",
  white: "#fffbed",
  boot: "#294f68",
  hammerDark: "#7d3f54",
  hammer: "#e85c5f",
  hammerLight: "#ff9b72",
  woodDark: "#7c4a32",
  wood: "#c98548",
  liftDark: "#25708a",
  lift: "#4ed6d0",
  liftLight: "#b8fff1",
  shadow: "#102b3a55",
};

const animalPacks = [
  {
    folder: "cat",
    id: "cat",
    name: "Marmalade",
    description: "A cream-and-orange tabby chart cat with pointy ears, whiskers, and a swishing tail.",
    species: "cat",
    colors: {
      outline: "#4a2b2b",
      fur: "#f3a64a",
      furLight: "#ffe1a1",
      furShade: "#ce6d32",
      patch: "#fff2ce",
      innerEar: "#ef8f83",
      blush: "#ee7c78",
      eye: "#234f43",
      collar: "#55c8ba",
      collarShade: "#27897f",
    },
  },
  {
    folder: "guinea-pig",
    id: "guinea-pig",
    name: "Biscuit",
    description: "A round caramel-and-white guinea pig with tiny ears, soft cheeks, and no tail.",
    species: "guinea-pig",
    colors: {
      outline: "#4b3028",
      fur: "#c97942",
      furLight: "#e8a961",
      furShade: "#9a4f32",
      patch: "#fff0d2",
      innerEar: "#d77c78",
      blush: "#e9877c",
      eye: "#302823",
      collar: "#70c36b",
      collarShade: "#3e8c50",
    },
  },
  {
    folder: "dog",
    id: "dog",
    name: "Waffles",
    description: "A golden-brown puppy with floppy ears, a bright muzzle, and a wagging tail.",
    species: "dog",
    colors: {
      outline: "#493126",
      fur: "#d8923f",
      furLight: "#f1bd69",
      furShade: "#9d572f",
      patch: "#ffe1a3",
      innerEar: "#8d4e37",
      blush: "#e48076",
      eye: "#292621",
      collar: "#5a9ee2",
      collarShade: "#3268a8",
    },
  },
];

function parseHex(color) {
  const hex = color.slice(1);
  if (hex.length !== 6 && hex.length !== 8) {
    throw new Error(`Unsupported color ${color}`);
  }
  return [
    Number.parseInt(hex.slice(0, 2), 16),
    Number.parseInt(hex.slice(2, 4), 16),
    Number.parseInt(hex.slice(4, 6), 16),
    hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) : 255,
  ];
}

class PixelSurface {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height * 4);
  }

  pixel(x, y, color) {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px < 0 || py < 0 || px >= this.width || py >= this.height) return;
    const [r, g, b, a] = typeof color === "string" ? parseHex(color) : color;
    const index = (py * this.width + px) * 4;
    if (a === 255) {
      this.pixels[index] = r;
      this.pixels[index + 1] = g;
      this.pixels[index + 2] = b;
      this.pixels[index + 3] = 255;
      return;
    }

    const oldAlpha = this.pixels[index + 3] / 255;
    const sourceAlpha = a / 255;
    const resultAlpha = sourceAlpha + oldAlpha * (1 - sourceAlpha);
    if (resultAlpha === 0) return;
    this.pixels[index] = Math.round(
      (r * sourceAlpha + this.pixels[index] * oldAlpha * (1 - sourceAlpha)) /
        resultAlpha,
    );
    this.pixels[index + 1] = Math.round(
      (g * sourceAlpha + this.pixels[index + 1] * oldAlpha * (1 - sourceAlpha)) /
        resultAlpha,
    );
    this.pixels[index + 2] = Math.round(
      (b * sourceAlpha + this.pixels[index + 2] * oldAlpha * (1 - sourceAlpha)) /
        resultAlpha,
    );
    this.pixels[index + 3] = Math.round(resultAlpha * 255);
  }

  rect(x, y, width, height, color) {
    for (let py = y; py < y + height; py += 1) {
      for (let px = x; px < x + width; px += 1) this.pixel(px, py, color);
    }
  }

  polygon(points, color) {
    const minX = Math.floor(Math.min(...points.map(([x]) => x)));
    const maxX = Math.ceil(Math.max(...points.map(([x]) => x)));
    const minY = Math.floor(Math.min(...points.map(([, y]) => y)));
    const maxY = Math.ceil(Math.max(...points.map(([, y]) => y)));
    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        if (pointInPolygon(x + 0.5, y + 0.5, points)) this.pixel(x, y, color);
      }
    }
  }

  blitNearest(source, destinationX, destinationY, scale = 1) {
    for (let y = 0; y < source.height; y += 1) {
      for (let x = 0; x < source.width; x += 1) {
        const index = (y * source.width + x) * 4;
        const color = source.pixels.slice(index, index + 4);
        if (color[3] === 0) continue;
        for (let sy = 0; sy < scale; sy += 1) {
          for (let sx = 0; sx < scale; sx += 1) {
            this.pixel(destinationX + x * scale + sx, destinationY + y * scale + sy, color);
          }
        }
      }
    }
  }
}

function pointInPolygon(x, y, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    const crosses = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (crosses) inside = !inside;
  }
  return inside;
}

function drawPixelLine(surface, x0, y0, x1, y1, thickness, color) {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let error = dx + dy;
  while (true) {
    surface.rect(x - Math.floor(thickness / 2), y - Math.floor(thickness / 2), thickness, thickness, color);
    if (x === x1 && y === y1) break;
    const doubled = 2 * error;
    if (doubled >= dy) {
      error += dy;
      x += sx;
    }
    if (doubled <= dx) {
      error += dx;
      y += sy;
    }
  }
}

function drawRoundedPixelBox(surface, x, y, width, height, color, corner = 2) {
  surface.rect(x + corner, y, width - corner * 2, height, color);
  surface.rect(x, y + corner, width, height - corner * 2, color);
  surface.rect(x + 1, y + 1, width - 2, height - 2, color);
}

function drawShadow(surface, y = 44, width = 20) {
  const x = Math.round((LOGICAL_FRAME_SIZE - width) / 2);
  surface.rect(x + 3, y - 1, width - 6, 1, palette.shadow);
  surface.rect(x, y, width, 2, palette.shadow);
  surface.rect(x + 4, y + 2, width - 8, 1, palette.shadow);
}

function drawAntenna(surface, yShift) {
  surface.rect(23, 7 + yShift, 3, 5, palette.outline);
  surface.rect(24, 7 + yShift, 1, 4, palette.mint);
  surface.rect(21, 5 + yShift, 7, 3, palette.outline);
  surface.rect(22, 4 + yShift, 5, 5, palette.outline);
  surface.rect(23, 5 + yShift, 3, 2, palette.scarf);
  surface.pixel(24, 4 + yShift, palette.white);
}

function drawHead(surface, yShift, expression = "smile", showAntenna = true) {
  if (showAntenna) drawAntenna(surface, yShift);

  drawRoundedPixelBox(surface, 11, 11 + yShift, 26, 19, palette.outline, 3);
  surface.rect(12, 14 + yShift, 24, 11, palette.teal);
  surface.rect(14, 11 + yShift, 20, 3, palette.mint);
  surface.rect(13, 14 + yShift, 3, 10, palette.mint);
  surface.rect(32, 15 + yShift, 3, 7, palette.tealDark);
  surface.rect(9, 17 + yShift, 4, 7, palette.outline);
  surface.rect(10, 18 + yShift, 2, 4, palette.mint);
  surface.rect(36, 17 + yShift, 3, 7, palette.outline);
  surface.rect(36, 18 + yShift, 2, 4, palette.teal);

  drawRoundedPixelBox(surface, 15, 14 + yShift, 18, 13, palette.face, 2);
  surface.rect(16, 15 + yShift, 16, 2, palette.white);
  surface.rect(15, 23 + yShift, 18, 2, palette.faceShade);
  surface.rect(16, 25 + yShift, 16, 1, palette.faceShade);

  const eyeY = 19 + yShift;
  if (expression === "blink") {
    surface.rect(18, eyeY + 1, 4, 1, palette.outline);
    surface.rect(27, eyeY + 1, 4, 1, palette.outline);
  } else if (expression === "strain") {
    surface.rect(18, eyeY, 4, 1, palette.outline);
    surface.pixel(18, eyeY + 1, palette.outline);
    surface.rect(27, eyeY, 4, 1, palette.outline);
    surface.pixel(30, eyeY + 1, palette.outline);
  } else if (expression === "impact") {
    surface.rect(18, eyeY, 4, 1, palette.outline);
    surface.pixel(19, eyeY + 1, palette.outline);
    surface.rect(27, eyeY, 4, 1, palette.outline);
    surface.pixel(29, eyeY + 1, palette.outline);
  } else {
    const lookOffset = expression === "look-left" ? -1 : expression === "look-right" ? 1 : 0;
    surface.rect(18 + lookOffset, eyeY, 3, 3, palette.outline);
    surface.rect(28 + lookOffset, eyeY, 3, 3, palette.outline);
    surface.pixel(19 + lookOffset, eyeY, palette.white);
    surface.pixel(29 + lookOffset, eyeY, palette.white);
  }

  surface.rect(16, 22 + yShift, 2, 2, palette.blush);
  surface.rect(31, 22 + yShift, 2, 2, palette.blush);
  if (expression === "strain") {
    surface.rect(23, 23 + yShift, 4, 1, palette.outline);
  } else if (expression === "impact") {
    surface.rect(23, 22 + yShift, 4, 3, palette.outline);
    surface.rect(24, 23 + yShift, 2, 2, palette.face);
  } else {
    surface.rect(23, 22 + yShift, 1, 2, palette.outline);
    surface.rect(24, 23 + yShift, 3, 2, palette.outline);
    surface.pixel(27, 22 + yShift, palette.outline);
    surface.rect(24, 23 + yShift, 3, 1, palette.blush);
  }
}

function drawBody(surface, yShift, options = {}) {
  const { squash = 0, scarfFlip = false, arms = "down" } = options;
  const bodyTop = 29 + yShift;
  const bodyBottom = 40 + yShift - squash;

  if (arms === "down") {
    surface.rect(11, bodyTop + 2, 5, 9 - squash, palette.outline);
    surface.rect(12, bodyTop + 3, 3, 6 - squash, palette.tealDark);
    surface.rect(33, bodyTop + 2, 5, 9 - squash, palette.outline);
    surface.rect(34, bodyTop + 3, 3, 6 - squash, palette.tealDark);
    surface.rect(12, bodyTop + 9 - squash, 4, 3, palette.face);
    surface.rect(33, bodyTop + 9 - squash, 4, 3, palette.face);
  }

  drawRoundedPixelBox(surface, 14, bodyTop, 21, bodyBottom - bodyTop + 1, palette.outline, 2);
  surface.rect(16, bodyTop + 1, 17, bodyBottom - bodyTop - 1, palette.teal);
  surface.rect(17, bodyTop + 1, 5, bodyBottom - bodyTop - 2, palette.mint);
  surface.rect(31, bodyTop + 3, 2, bodyBottom - bodyTop - 4, palette.tealDark);
  surface.rect(15, bodyTop, 19, 3, palette.scarf);
  surface.rect(17, bodyTop + 1, 15, 1, palette.white);
  if (scarfFlip) {
    surface.rect(34, bodyTop + 1, 5, 3, palette.outline);
    surface.rect(36, bodyTop + 2, 5, 3, palette.outline);
    surface.rect(35, bodyTop + 2, 5, 1, palette.scarf);
    surface.rect(38, bodyTop + 3, 2, 1, palette.scarfShade);
  } else {
    surface.rect(31, bodyTop + 2, 4, 7, palette.outline);
    surface.rect(32, bodyTop + 2, 2, 5, palette.scarf);
    surface.pixel(32, bodyTop + 7, palette.scarfShade);
  }

  const legY = bodyBottom;
  surface.rect(16, legY, 8, 5, palette.outline);
  surface.rect(26, legY, 8, 5, palette.outline);
  surface.rect(17, legY, 5, 3, palette.tealDark);
  surface.rect(28, legY, 5, 3, palette.tealDark);
  surface.rect(14, legY + 3, 10, 3, palette.boot);
  surface.rect(26, legY + 3, 10, 3, palette.boot);
  surface.rect(16, legY + 3, 6, 1, palette.liftLight);
  surface.rect(28, legY + 3, 6, 1, palette.liftLight);
}

function drawIdleFrame(index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const yShift = [0, -1, -1, 0, 1, 0, -1, 0][index];
  const expressions = ["smile", "smile", "blink", "look-left", "smile", "blink", "look-right", "smile"];
  drawShadow(surface, 44, yShift === -1 ? 18 : 20);
  drawBody(surface, yShift, { scarfFlip: index === 4 || index === 5 });
  drawHead(surface, yShift, expressions[index]);

  if (index === 4) {
    surface.pixel(39, 16, palette.scarf);
    surface.rect(41, 13, 2, 2, palette.scarf);
    surface.pixel(43, 17, palette.scarf);
  }
  if (index === 6) {
    surface.rect(5, 25, 3, 1, palette.liftLight);
    surface.rect(6, 24, 1, 3, palette.liftLight);
  }
  return surface;
}

const longContactY = [13, 12, 10, 7, 5, 6, 8, 11];

function drawLiftPlatform(surface, topY, index) {
  const impact = index === 4;
  if (impact) {
    surface.rect(8, topY + 1, 3, 1, palette.liftLight);
    surface.rect(6, topY + 3, 3, 1, palette.lift);
    surface.rect(38, topY + 1, 3, 1, palette.liftLight);
    surface.rect(40, topY + 3, 3, 1, palette.lift);
  }
  surface.rect(14, topY, 20, 1, palette.liftLight);
  surface.rect(12, topY + 1, 24, 2, palette.outline);
  surface.rect(14, topY + 1, 20, 1, palette.lift);
  surface.rect(15, topY + 3, 18, 2, palette.outlineSoft);
  surface.rect(17, topY + 3, 14, 1, palette.liftDark);
  surface.rect(22, topY + 5, 5, Math.max(2, 15 - topY), palette.woodDark);
  surface.rect(23, topY + 5, 3, Math.max(2, 15 - topY), palette.wood);
}

function drawLongArms(surface, topY, bodyShift) {
  const shoulderY = 31 + bodyShift;
  const handY = Math.min(shoulderY - 3, topY + 7);
  drawPixelLine(surface, 15, shoulderY, 15, handY, 4, palette.outline);
  drawPixelLine(surface, 34, shoulderY, 33, handY, 4, palette.outline);
  drawPixelLine(surface, 15, shoulderY, 15, handY, 2, palette.tealDark);
  drawPixelLine(surface, 34, shoulderY, 33, handY, 2, palette.tealDark);
  surface.rect(13, handY - 1, 5, 4, palette.outline);
  surface.rect(14, handY, 3, 2, palette.face);
  surface.rect(31, handY - 1, 5, 4, palette.outline);
  surface.rect(32, handY, 3, 2, palette.face);
}

function drawLongFrame(index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const topY = longContactY[index];
  const bodyShift = [2, 3, 3, 1, -1, 0, 1, 2][index];
  const squash = index === 1 || index === 2 ? 2 : index === 5 ? 1 : 0;
  drawShadow(surface, 44, index === 4 ? 17 : 21);
  drawLongArms(surface, topY, bodyShift);
  drawBody(surface, bodyShift, { squash, arms: "up", scarfFlip: index >= 3 && index <= 5 });
  drawHead(surface, bodyShift, index >= 2 && index <= 5 ? "strain" : "smile", false);
  drawLiftPlatform(surface, topY, index);

  if (index === 4) {
    surface.rect(4, 10, 3, 1, palette.scarf);
    surface.rect(5, 9, 1, 3, palette.scarf);
    surface.rect(41, 10, 3, 1, palette.scarf);
    surface.rect(42, 9, 1, 3, palette.scarf);
  }
  return surface;
}

const shortContactY = [33, 21, 10, 34, 45, 44, 38, 31];

function drawHammer(surface, contactY, index) {
  const handY = 29;
  const raised = contactY < handY;
  const headTop = contactY - 6;
  const handleStart = raised ? contactY : handY - 1;
  const handleEnd = raised ? handY + 2 : headTop + 1;
  surface.rect(22, Math.min(handleStart, handleEnd), 5, Math.abs(handleEnd - handleStart) + 1, palette.outline);
  surface.rect(24, Math.min(handleStart, handleEnd), 2, Math.abs(handleEnd - handleStart) + 1, palette.wood);
  surface.rect(24, Math.min(handleStart, handleEnd), 1, Math.abs(handleEnd - handleStart) + 1, palette.faceShade);

  surface.rect(15, headTop + 1, 18, 5, palette.outline);
  surface.rect(13, headTop + 2, 22, 3, palette.outline);
  surface.rect(17, headTop, 14, 1, palette.outline);
  surface.rect(16, headTop + 2, 17, 3, palette.hammer);
  surface.rect(18, headTop + 1, 11, 2, palette.hammerLight);
  surface.rect(14, headTop + 3, 3, 1, palette.hammerDark);
  surface.rect(31, headTop + 2, 3, 3, palette.hammerDark);
  // `contactY` is the geometric lower edge of the hammer, not a filled pixel
  // row. At 2x scale logical y=45 therefore ends on source row 89 and makes
  // the authored SHORT socket land exactly on the y=90 pixel boundary.
  surface.rect(22, contactY - 1, 5, 1, palette.outline);
  surface.pixel(24, contactY - 1, index === 4 ? palette.white : palette.hammerLight);
}

function drawShortArms(surface, bodyShift) {
  const handY = 28 + bodyShift;
  drawPixelLine(surface, 14, 32 + bodyShift, 22, handY, 4, palette.outline);
  drawPixelLine(surface, 35, 32 + bodyShift, 26, handY, 4, palette.outline);
  drawPixelLine(surface, 15, 32 + bodyShift, 22, handY, 2, palette.tealDark);
  drawPixelLine(surface, 34, 32 + bodyShift, 26, handY, 2, palette.tealDark);
  surface.rect(21, handY - 2, 4, 4, palette.face);
  surface.rect(24, handY - 2, 4, 4, palette.face);
  surface.rect(23, handY - 2, 3, 4, palette.outline);
  surface.rect(24, handY - 1, 1, 2, palette.faceShade);
}

function drawShortFrame(index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const contactY = shortContactY[index];
  const bodyShift = [1, 1, 2, 0, -2, -1, 0, 1][index];
  const squash = index === 4 ? 2 : index === 5 ? 1 : 0;
  drawShadow(surface, index === 4 ? 46 : 44, index === 4 ? 25 : 20);
  drawShortArms(surface, bodyShift);
  drawBody(surface, bodyShift, { squash, arms: "up", scarfFlip: index >= 3 && index <= 5 });
  drawHead(
    surface,
    bodyShift,
    index === 4 || index === 5 ? "impact" : index >= 1 && index <= 3 ? "strain" : "smile",
    index === 0 || index >= 6,
  );
  drawHammer(surface, contactY, index);

  if (index === 4) {
    surface.rect(5, 43, 4, 1, palette.scarf);
    surface.rect(7, 41, 1, 4, palette.scarf);
    surface.rect(39, 43, 4, 1, palette.scarf);
    surface.rect(40, 41, 1, 4, palette.scarf);
    surface.pixel(11, 45, palette.hammerLight);
    surface.pixel(37, 45, palette.hammerLight);
  }
  return surface;
}

function drawAnimalTail(surface, pack, yShift, index, action) {
  const { colors, species } = pack;
  if (species === "guinea-pig") return;

  const direction = [0, -1, -2, 0, 2, 1, -1, 0][index];
  const actionLift = action === "long" ? -2 : action === "short" ? 1 : 0;
  if (species === "cat") {
    const points = [
      [34, 35 + yShift],
      [40, 34 + yShift],
      [43, 29 + yShift + actionLift],
      [41 + direction, 25 + yShift + actionLift],
    ];
    for (let point = 0; point < points.length - 1; point += 1) {
      drawPixelLine(surface, ...points[point], ...points[point + 1], 5, colors.outline);
    }
    for (let point = 0; point < points.length - 1; point += 1) {
      drawPixelLine(surface, ...points[point], ...points[point + 1], 3, colors.fur);
    }
    surface.rect(40 + direction, 24 + yShift + actionLift, 3, 2, colors.furLight);
    return;
  }

  drawPixelLine(
    surface,
    34,
    35 + yShift,
    42,
    30 + yShift + actionLift + direction,
    6,
    colors.outline,
  );
  drawPixelLine(
    surface,
    35,
    34 + yShift,
    42,
    30 + yShift + actionLift + direction,
    3,
    colors.fur,
  );
  surface.rect(41, 28 + yShift + actionLift + direction, 3, 3, colors.furLight);
}

function drawAnimalBody(surface, pack, yShift, options = {}) {
  const { species, colors } = pack;
  const { squash = 0, arms = "down" } = options;
  const wide = species === "guinea-pig";
  const x = wide ? 10 : 13;
  const width = wide ? 29 : 23;
  const top = 28 + yShift;
  const height = (wide ? 14 : 13) - squash;

  drawRoundedPixelBox(surface, x, top, width, height, colors.outline, 3);
  drawRoundedPixelBox(surface, x + 2, top + 1, width - 4, height - 2, colors.fur, 2);
  surface.rect(x + 3, top + 2, species === "cat" ? 7 : 9, height - 4, colors.furLight);
  surface.rect(x + width - 5, top + 3, 2, Math.max(2, height - 6), colors.furShade);

  if (species === "guinea-pig") {
    surface.rect(21, top + 1, 9, height - 2, colors.patch);
    surface.rect(19, top + 3, 3, height - 5, colors.patch);
  } else if (species === "dog") {
    surface.rect(20, top + 1, 9, height - 2, colors.patch);
  } else {
    surface.rect(18, top + 2, 3, height - 4, colors.furShade);
    surface.rect(27, top + 2, 3, height - 4, colors.furShade);
  }

  surface.rect(x + 1, top, width - 2, 3, colors.collar);
  surface.rect(x + width - 6, top + 2, 4, 2, colors.collarShade);
  surface.pixel(24, top + 3, palette.scarf);
  surface.pixel(25, top + 3, palette.scarf);

  const pawY = top + height - 1;
  surface.rect(wide ? 11 : 14, pawY, 10, 4, colors.outline);
  surface.rect(wide ? 29 : 26, pawY, 10, 4, colors.outline);
  surface.rect(wide ? 13 : 16, pawY, 7, 2, colors.patch);
  surface.rect(wide ? 29 : 27, pawY, 7, 2, colors.patch);
  surface.pixel(wide ? 16 : 19, pawY + 1, colors.furShade);
  surface.pixel(wide ? 32 : 30, pawY + 1, colors.furShade);

  if (arms === "down") {
    const armX = wide ? 9 : 11;
    const rightArmX = wide ? 36 : 34;
    surface.rect(armX, top + 2, 5, Math.max(5, height - 3), colors.outline);
    surface.rect(armX + 1, top + 3, 3, Math.max(3, height - 5), colors.fur);
    surface.rect(rightArmX, top + 2, 5, Math.max(5, height - 3), colors.outline);
    surface.rect(rightArmX + 1, top + 3, 3, Math.max(3, height - 5), colors.furShade);
    surface.rect(armX + 1, top + height - 2, 4, 3, colors.patch);
    surface.rect(rightArmX, top + height - 2, 4, 3, colors.patch);
  }
}

function drawAnimalEyes(surface, y, expression, colors) {
  if (expression === "blink") {
    surface.rect(17, y + 1, 5, 1, colors.outline);
    surface.rect(28, y + 1, 5, 1, colors.outline);
    return;
  }
  if (expression === "strain") {
    drawPixelLine(surface, 17, y + 1, 21, y, 1, colors.outline);
    drawPixelLine(surface, 28, y, 32, y + 1, 1, colors.outline);
    return;
  }
  if (expression === "impact") {
    drawPixelLine(surface, 18, y, 21, y + 3, 1, colors.outline);
    drawPixelLine(surface, 21, y, 18, y + 3, 1, colors.outline);
    drawPixelLine(surface, 29, y, 32, y + 3, 1, colors.outline);
    drawPixelLine(surface, 32, y, 29, y + 3, 1, colors.outline);
    return;
  }

  const lookOffset = expression === "look-left" ? -1 : expression === "look-right" ? 1 : 0;
  surface.rect(18 + lookOffset, y, 3, 4, colors.eye);
  surface.rect(29 + lookOffset, y, 3, 4, colors.eye);
  surface.pixel(18 + lookOffset, y, palette.white);
  surface.pixel(29 + lookOffset, y, palette.white);
}

function drawCatHead(surface, colors, yShift, expression) {
  surface.polygon([[10, 16 + yShift], [11, 7 + yShift], [19, 13 + yShift]], colors.outline);
  surface.polygon([[38, 16 + yShift], [37, 7 + yShift], [29, 13 + yShift]], colors.outline);
  surface.polygon([[12, 13 + yShift], [13, 9 + yShift], [17, 13 + yShift]], colors.innerEar);
  surface.polygon([[36, 13 + yShift], [35, 9 + yShift], [31, 13 + yShift]], colors.innerEar);
  drawRoundedPixelBox(surface, 10, 12 + yShift, 29, 19, colors.outline, 4);
  drawRoundedPixelBox(surface, 12, 13 + yShift, 25, 16, colors.fur, 3);
  surface.rect(13, 15 + yShift, 5, 11, colors.furLight);
  surface.rect(33, 16 + yShift, 3, 9, colors.furShade);
  surface.rect(22, 13 + yShift, 3, 5, colors.furShade);
  surface.rect(17, 14 + yShift, 3, 3, colors.furShade);
  surface.rect(28, 14 + yShift, 3, 3, colors.furShade);
  drawAnimalEyes(surface, 19 + yShift, expression, colors);
  surface.rect(21, 23 + yShift, 8, 5, colors.patch);
  surface.pixel(24, 23 + yShift, colors.outline);
  surface.pixel(25, 23 + yShift, colors.outline);
  surface.pixel(23, 25 + yShift, colors.outline);
  surface.pixel(26, 25 + yShift, colors.outline);
  surface.pixel(17, 25 + yShift, colors.blush);
  surface.pixel(32, 25 + yShift, colors.blush);
  drawPixelLine(surface, 9, 23 + yShift, 16, 24 + yShift, 1, colors.outline);
  drawPixelLine(surface, 8, 26 + yShift, 16, 26 + yShift, 1, colors.outline);
  drawPixelLine(surface, 33, 24 + yShift, 40, 23 + yShift, 1, colors.outline);
  drawPixelLine(surface, 33, 26 + yShift, 41, 26 + yShift, 1, colors.outline);
}

function drawGuineaPigHead(surface, colors, yShift, expression) {
  drawRoundedPixelBox(surface, 8, 13 + yShift, 9, 8, colors.outline, 3);
  drawRoundedPixelBox(surface, 32, 13 + yShift, 9, 8, colors.outline, 3);
  surface.rect(10, 15 + yShift, 5, 4, colors.innerEar);
  surface.rect(34, 15 + yShift, 5, 4, colors.innerEar);
  drawRoundedPixelBox(surface, 8, 14 + yShift, 33, 18, colors.outline, 5);
  drawRoundedPixelBox(surface, 10, 15 + yShift, 29, 15, colors.fur, 4);
  surface.rect(11, 17 + yShift, 8, 11, colors.furLight);
  surface.rect(31, 17 + yShift, 6, 10, colors.furShade);
  surface.polygon(
    [[20, 15 + yShift], [29, 15 + yShift], [31, 29 + yShift], [18, 29 + yShift]],
    colors.patch,
  );
  drawAnimalEyes(surface, 20 + yShift, expression, colors);
  surface.rect(21, 24 + yShift, 8, 5, colors.patch);
  surface.rect(24, 24 + yShift, 2, 2, colors.outline);
  surface.pixel(23, 27 + yShift, colors.outline);
  surface.pixel(26, 27 + yShift, colors.outline);
  surface.rect(14, 26 + yShift, 3, 2, colors.blush);
  surface.rect(33, 26 + yShift, 3, 2, colors.blush);
}

function drawDogHead(surface, colors, yShift, expression) {
  drawRoundedPixelBox(surface, 7, 14 + yShift, 9, 17, colors.outline, 3);
  drawRoundedPixelBox(surface, 34, 14 + yShift, 9, 17, colors.outline, 3);
  surface.rect(9, 16 + yShift, 5, 12, colors.innerEar);
  surface.rect(36, 16 + yShift, 5, 12, colors.innerEar);
  surface.rect(10, 26 + yShift, 4, 4, colors.furShade);
  surface.rect(36, 26 + yShift, 4, 4, colors.furShade);
  drawRoundedPixelBox(surface, 11, 11 + yShift, 28, 21, colors.outline, 4);
  drawRoundedPixelBox(surface, 13, 13 + yShift, 24, 17, colors.fur, 3);
  surface.rect(14, 15 + yShift, 6, 11, colors.furLight);
  surface.rect(32, 16 + yShift, 3, 10, colors.furShade);
  surface.polygon([[22, 13 + yShift], [29, 13 + yShift], [28, 20 + yShift], [23, 20 + yShift]], colors.patch);
  drawAnimalEyes(surface, 19 + yShift, expression, colors);
  drawRoundedPixelBox(surface, 19, 22 + yShift, 12, 8, colors.patch, 2);
  surface.rect(23, 22 + yShift, 4, 3, colors.outline);
  surface.pixel(24, 26 + yShift, colors.outline);
  surface.pixel(27, 26 + yShift, colors.outline);
  surface.rect(16, 25 + yShift, 2, 2, colors.blush);
  surface.rect(32, 25 + yShift, 2, 2, colors.blush);
}

function drawAnimalHead(surface, pack, yShift, expression) {
  if (pack.species === "cat") {
    drawCatHead(surface, pack.colors, yShift, expression);
  } else if (pack.species === "guinea-pig") {
    drawGuineaPigHead(surface, pack.colors, yShift, expression);
  } else {
    drawDogHead(surface, pack.colors, yShift, expression);
  }
}

function drawAnimalLongArms(surface, pack, topY, bodyShift) {
  const { colors } = pack;
  const shoulderY = 31 + bodyShift;
  const handY = Math.min(shoulderY - 3, topY + 7);
  drawPixelLine(surface, 14, shoulderY, 15, handY, 5, colors.outline);
  drawPixelLine(surface, 35, shoulderY, 33, handY, 5, colors.outline);
  drawPixelLine(surface, 14, shoulderY, 15, handY, 3, colors.fur);
  drawPixelLine(surface, 35, shoulderY, 33, handY, 3, colors.furShade);
  surface.rect(13, handY - 1, 5, 4, colors.outline);
  surface.rect(14, handY, 3, 2, colors.patch);
  surface.rect(31, handY - 1, 5, 4, colors.outline);
  surface.rect(32, handY, 3, 2, colors.patch);
}

function drawAnimalShortArms(surface, pack, bodyShift) {
  const { colors } = pack;
  const handY = 28 + bodyShift;
  drawPixelLine(surface, 14, 32 + bodyShift, 22, handY, 5, colors.outline);
  drawPixelLine(surface, 35, 32 + bodyShift, 26, handY, 5, colors.outline);
  drawPixelLine(surface, 15, 32 + bodyShift, 22, handY, 3, colors.fur);
  drawPixelLine(surface, 34, 32 + bodyShift, 26, handY, 3, colors.furShade);
  surface.rect(20, handY - 2, 5, 4, colors.patch);
  surface.rect(24, handY - 2, 5, 4, colors.patch);
  surface.rect(23, handY - 2, 3, 4, colors.outline);
}

function drawAnimalIdleFrame(pack, index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const yShift = [0, -1, -1, 0, 1, 0, -1, 0][index];
  const expressions = ["smile", "smile", "blink", "look-left", "smile", "blink", "look-right", "smile"];
  drawShadow(surface, 44, pack.species === "guinea-pig" ? 27 : 22);
  drawAnimalTail(surface, pack, yShift, index, "idle");
  drawAnimalBody(surface, pack, yShift);
  drawAnimalHead(surface, pack, yShift, expressions[index]);

  if (index === 4) {
    surface.pixel(43, 12, palette.scarf);
    surface.pixel(45, 15, palette.scarf);
  }
  return surface;
}

function drawAnimalLongFrame(pack, index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const topY = longContactY[index];
  const bodyShift = [2, 3, 3, 1, -1, 0, 1, 2][index];
  const squash = index === 1 || index === 2 ? 2 : index === 5 ? 1 : 0;
  drawShadow(surface, 44, pack.species === "guinea-pig" ? 27 : index === 4 ? 18 : 22);
  drawAnimalTail(surface, pack, bodyShift, index, "long");
  drawAnimalLongArms(surface, pack, topY, bodyShift);
  drawAnimalBody(surface, pack, bodyShift, { squash, arms: "up" });
  drawAnimalHead(surface, pack, bodyShift, index >= 2 && index <= 5 ? "strain" : "smile");
  drawLiftPlatform(surface, topY, index);
  return surface;
}

function drawAnimalShortFrame(pack, index) {
  const surface = new PixelSurface(LOGICAL_FRAME_SIZE, LOGICAL_FRAME_SIZE);
  const contactY = shortContactY[index];
  const bodyShift = [1, 1, 2, 0, -2, -1, 0, 1][index];
  const squash = index === 4 ? 2 : index === 5 ? 1 : 0;
  drawShadow(surface, index === 4 ? 46 : 44, index === 4 ? 27 : 22);
  drawAnimalTail(surface, pack, bodyShift, index, "short");
  drawAnimalShortArms(surface, pack, bodyShift);
  drawAnimalBody(surface, pack, bodyShift, { squash, arms: "up" });
  drawAnimalHead(
    surface,
    pack,
    bodyShift,
    index === 4 || index === 5 ? "impact" : index >= 1 && index <= 3 ? "strain" : "smile",
  );
  drawHammer(surface, contactY, index);
  if (index === 4) {
    surface.pixel(8, 44, palette.hammerLight);
    surface.pixel(40, 44, palette.hammerLight);
  }
  return surface;
}

function renderAnimalSpriteSheet(pack) {
  const sheet = new PixelSurface(FRAME_SIZE * COLUMNS, FRAME_SIZE * ROWS);
  const factories = [drawAnimalIdleFrame, drawAnimalLongFrame, drawAnimalShortFrame];
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const frame = factories[row](pack, column);
      sheet.blitNearest(frame, column * FRAME_SIZE, row * FRAME_SIZE, FRAME_SCALE);
    }
  }
  return sheet;
}

function renderSpriteSheet() {
  const sheet = new PixelSurface(FRAME_SIZE * COLUMNS, FRAME_SIZE * ROWS);
  const factories = [drawIdleFrame, drawLongFrame, drawShortFrame];
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      const frame = factories[row](column);
      sheet.blitNearest(frame, column * FRAME_SIZE, row * FRAME_SIZE, FRAME_SCALE);
    }
  }
  return sheet;
}

function drawIcon16() {
  const icon = new PixelSurface(16, 16);
  icon.rect(6, 0, 4, 1, palette.outline);
  icon.rect(7, 0, 2, 2, palette.scarf);
  icon.rect(3, 2, 10, 2, palette.outline);
  icon.rect(2, 4, 12, 7, palette.outline);
  icon.rect(3, 3, 10, 7, palette.teal);
  icon.rect(4, 2, 8, 2, palette.mint);
  icon.rect(4, 5, 8, 5, palette.face);
  icon.rect(5, 6, 2, 2, palette.outline);
  icon.rect(9, 6, 2, 2, palette.outline);
  icon.pixel(5, 6, palette.white);
  icon.pixel(9, 6, palette.white);
  icon.rect(6, 9, 4, 1, palette.blush);
  icon.rect(4, 10, 8, 4, palette.outline);
  icon.rect(5, 10, 6, 3, palette.scarf);
  icon.rect(6, 12, 4, 3, palette.tealDark);
  icon.rect(3, 14, 4, 2, palette.boot);
  icon.rect(9, 14, 4, 2, palette.boot);
  return icon;
}

function scaleSurface(source, scale) {
  const result = new PixelSurface(source.width * scale, source.height * scale);
  result.blitNearest(source, 0, 0, scale);
  return result;
}

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let k = 0; k < 8; k += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const value of buffer) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuffer = Buffer.from(type, "ascii");
  const payload = Buffer.concat([typeBuffer, data]);
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  typeBuffer.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(crc32(payload), data.length + 8);
  return chunk;
}

function encodePng(surface) {
  const scanlines = Buffer.alloc((surface.width * 4 + 1) * surface.height);
  for (let y = 0; y < surface.height; y += 1) {
    const rowStart = y * (surface.width * 4 + 1);
    scanlines[rowStart] = 0;
    Buffer.from(
      surface.pixels.buffer,
      surface.pixels.byteOffset + y * surface.width * 4,
      surface.width * 4,
    ).copy(scanlines, rowStart + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(surface.width, 0);
  ihdr.writeUInt32BE(surface.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function validateCharacterDefinition(definition) {
  const { sprite, animations } = definition;
  if (
    sprite.frameWidth !== FRAME_SIZE ||
    sprite.frameHeight !== FRAME_SIZE ||
    sprite.columns !== COLUMNS ||
    sprite.rows !== ROWS
  ) {
    throw new Error("character.json sprite grid does not match the generator constants");
  }

  for (const [name, animation] of Object.entries(animations)) {
    if (animation.frames.length !== COLUMNS) {
      throw new Error(`${name} must contain exactly ${COLUMNS} ordered frames`);
    }
    animation.frames.forEach((frame, index) => {
      if (frame.sprite.column !== index) throw new Error(`${name} frame ${index} must use column ${index}`);
      if (!Number.isInteger(frame.durationMs) || frame.durationMs <= 0) {
        throw new Error(`${name} frame ${index} has an invalid durationMs`);
      }
      for (const [anchorName, anchor] of Object.entries(frame.anchors ?? {})) {
        if (anchor.x < 0 || anchor.y < 0 || anchor.x > FRAME_SIZE || anchor.y > FRAME_SIZE) {
          throw new Error(`${name} frame ${index} ${anchorName} is outside sprite-local bounds`);
        }
      }
    });
  }

  const longAttachment = animations.long.frames[animations.long.attachmentFrame].anchors.longContact;
  const shortAttachment = animations.short.frames[animations.short.attachmentFrame].anchors.shortContact;
  if (longAttachment.x !== 48 || longAttachment.y !== 10) {
    throw new Error("LONG attachment frame must contact at sprite-local (48, 10)");
  }
  if (shortAttachment.x !== 48 || shortAttachment.y !== 90) {
    throw new Error("SHORT attachment frame must contact at sprite-local (48, 90)");
  }
}

function alphaAt(surface, x, y) {
  return surface.pixels[(y * surface.width + x) * 4 + 3];
}

function validateRenderedCharacter(name, sheet) {
  if (sheet.width !== FRAME_SIZE * COLUMNS || sheet.height !== FRAME_SIZE * ROWS) {
    throw new Error(`${name} rendered at an unexpected sprite-sheet size`);
  }

  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column < COLUMNS; column += 1) {
      let opaquePixels = 0;
      const startX = column * FRAME_SIZE;
      const startY = row * FRAME_SIZE;
      for (let y = startY; y < startY + FRAME_SIZE; y += 1) {
        for (let x = startX; x < startX + FRAME_SIZE; x += 1) {
          if (alphaAt(sheet, x, y) > 0) opaquePixels += 1;
        }
      }
      if (opaquePixels < 100) throw new Error(`${name} frame (${column}, ${row}) is unexpectedly empty`);
    }
  }

  const contactColumn = 4 * FRAME_SIZE + 48;
  const longRow = FRAME_SIZE + 10;
  const shortLastPixelRow = FRAME_SIZE * 2 + 89;
  const shortBoundaryRow = FRAME_SIZE * 2 + 90;
  if (alphaAt(sheet, contactColumn, longRow) === 0 || alphaAt(sheet, contactColumn, longRow - 1) !== 0) {
    throw new Error(`${name} LONG tool no longer starts at the canonical y=10 contact`);
  }
  if (
    alphaAt(sheet, contactColumn, shortLastPixelRow) === 0 ||
    alphaAt(sheet, contactColumn, shortBoundaryRow) === 255
  ) {
    throw new Error(`${name} SHORT hammer no longer ends at the canonical y=90 boundary`);
  }
}

function writePng(path, surface) {
  writeFileSync(path, encodePng(surface));
  console.log(`generated ${path.replace(`${PROJECT_ROOT}\\`, "")}`);
}

mkdirSync(CHARACTER_DIR, { recursive: true });
mkdirSync(ICON_DIR, { recursive: true });

const definition = JSON.parse(readFileSync(join(CHARACTER_DIR, "character.json"), "utf8"));
validateCharacterDefinition(definition);
const defaultSpriteSheet = renderSpriteSheet();
validateRenderedCharacter("default", defaultSpriteSheet);
writePng(join(CHARACTER_DIR, "sprite.png"), defaultSpriteSheet);

for (const pack of animalPacks) {
  const characterDirectory = join(CHARACTERS_DIR, pack.folder);
  const animalDefinition = structuredClone(definition);
  animalDefinition.id = pack.id;
  animalDefinition.name = pack.name;
  animalDefinition.version = "1.0.0";
  animalDefinition.author = "Chartling";
  animalDefinition.description = pack.description;
  validateCharacterDefinition(animalDefinition);
  mkdirSync(characterDirectory, { recursive: true });
  writeFileSync(
    join(characterDirectory, "character.json"),
    `${JSON.stringify(animalDefinition, null, 2)}\n`,
    "utf8",
  );
  const spriteSheet = renderAnimalSpriteSheet(pack);
  validateRenderedCharacter(pack.folder, spriteSheet);
  writePng(join(characterDirectory, "sprite.png"), spriteSheet);
}

const icon16 = drawIcon16();
for (const size of [16, 32, 48, 128]) {
  writePng(join(ICON_DIR, `icon-${size}.png`), scaleSurface(icon16, size / 16));
}
