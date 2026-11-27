// The colours a `filter` list in React Native's object notation gives the reproducer's box, and the colour a screenshot
// shows at the box's centre.
//
//   node read-colour.mjs write <list> <file>   checks the list and writes it to the file the app imports
//   node read-colour.mjs centre <screen.raw>   prints the colour at the screen's centre
//   node read-colour.mjs verdict <list> <screen.raw> <API level>
//                                             prints the colours and the verdict, and exits 0 when the box shows the
//                                             list in the order written, 1 when it shows it in reverse order or
//                                             without the functions before a blur of 0.5 or less, and 2 otherwise
//
// <screen.raw> is `adb exec-out screencap` without `-p`: a 12- or 16-byte header (width, height, format, and from
// Android 12 a colour space), then the pixels as RGBA_8888.
//
// The colours follow CSS Filter Effects 1 (https://drafts.fxtf.org/filter-effects-1/#filter-functions): each function
// applies in turn to what the one before it gave, in sRGB, its result clamped to [0, 1], and the box is drawn over
// the white screen. A blur leaves the colour at the centre of a flat box as it is, so it applies as nothing here.
import { readFileSync, writeFileSync } from "node:fs";

// The box and the screen behind it, in 8-bit sRGB, as App.tsx draws them.
const BOX = [255, 0, 0];
const SCREEN = [255, 255, 255];
// A channel may differ by this much from a colour and still be read as it: Android composes and applies the matrices
// in floats over 8-bit channels.
const TOLERANCE = 3;

const fail = (message) => {
  console.error(message);
  process.exit(2);
};

const amount = (name, value) => {
  const number =
    typeof value === "string" && value.endsWith("%")
      ? Number(value.slice(0, -1)) / 100
      : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    fail(
      `${name}: ${JSON.stringify(
        value
      )} is not a number or a percentage of 0 or more`
    );
  }
  return number;
};

const ANGLE_UNITS = { deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
const degrees = (value) => {
  if (typeof value === "number") {
    return value;
  }
  const match = /^([+-]?\d*\.?\d+)(deg|grad|rad|turn)$/.exec(String(value));
  if (!match) {
    fail(`hueRotate: ${JSON.stringify(value)} is not an angle`);
  }
  return Number(match[1]) * ANGLE_UNITS[match[2]];
};

const length = (value) => {
  const number =
    typeof value === "string" && value.endsWith("px")
      ? Number(value.slice(0, -2))
      : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    fail(`blur: ${JSON.stringify(value)} is not a length of 0 or more`);
  }
  return number;
};

// A 3×3 matrix over the colour channels, as a function of the amount.
const linear =
  (rows) =>
  ([r, g, b, a]) =>
    [...rows.map(([x, y, z]) => x * r + y * g + z * b), a];
const perChannel =
  (slope, intercept) =>
  ([r, g, b, a]) =>
    [...[r, g, b].map((c) => slope * c + intercept), a];

const FUNCTIONS = {
  brightness: (value) => perChannel(amount("brightness", value), 0),
  contrast: (value) => {
    const c = amount("contrast", value);
    return perChannel(c, 0.5 - 0.5 * c);
  },
  grayscale: (value) => {
    const s = 1 - Math.min(amount("grayscale", value), 1);
    return linear([
      [0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s],
      [0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s],
      [0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s],
    ]);
  },
  hueRotate: (value) => {
    const angle = (degrees(value) * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return linear([
      [
        0.213 + cos * 0.787 - sin * 0.213,
        0.715 - cos * 0.715 - sin * 0.715,
        0.072 - cos * 0.072 + sin * 0.928,
      ],
      [
        0.213 - cos * 0.213 + sin * 0.143,
        0.715 + cos * 0.285 + sin * 0.14,
        0.072 - cos * 0.072 - sin * 0.283,
      ],
      [
        0.213 - cos * 0.213 - sin * 0.787,
        0.715 - cos * 0.715 + sin * 0.715,
        0.072 + cos * 0.928 + sin * 0.072,
      ],
    ]);
  },
  invert: (value) => {
    const i = Math.min(amount("invert", value), 1);
    return perChannel(1 - 2 * i, i);
  },
  opacity: (value) => {
    const o = Math.min(amount("opacity", value), 1);
    return ([r, g, b, a]) => [r, g, b, a * o];
  },
  saturate: (value) => {
    const s = amount("saturate", value);
    return linear([
      [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s],
      [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s],
    ]);
  },
  sepia: (value) => {
    const s = 1 - Math.min(amount("sepia", value), 1);
    return linear([
      [0.393 + 0.607 * s, 0.769 - 0.769 * s, 0.189 - 0.189 * s],
      [0.349 - 0.349 * s, 0.686 + 0.314 * s, 0.168 - 0.168 * s],
      [0.272 - 0.272 * s, 0.534 - 0.534 * s, 0.131 + 0.869 * s],
    ]);
  },
};

// The list as [{name, value}], refused where React Native's object notation has no such function or this harness
// cannot compute its colour.
const parse = (text) => {
  let list;
  try {
    list = JSON.parse(text);
  } catch (error) {
    fail(`the filter list is not JSON: ${error.message}`);
  }
  if (!Array.isArray(list) || list.length === 0) {
    fail("the filter list is not a non-empty array");
  }
  return list.map((entry) => {
    const keys =
      entry !== null && typeof entry === "object" ? Object.keys(entry) : [];
    if (keys.length !== 1) {
      fail(`${JSON.stringify(entry)} is not one filter function`);
    }
    const [name] = keys;
    const value = entry[name];
    if (name === "blur") {
      return { name, value, blur: length(value) };
    }
    if (!(name in FUNCTIONS)) {
      fail(
        `${name}: this harness computes the colour of ${Object.keys(
          FUNCTIONS
        ).join(", ")} and blur`
      );
    }
    return { name, value, apply: FUNCTIONS[name](value) };
  });
};

const clamp = (channels) => channels.map((c) => Math.min(Math.max(c, 0), 1));
const draw = (list) => {
  const [r, g, b, a] = list.reduce(
    (colour, { apply }) => (apply ? clamp(apply(colour)) : colour),
    [...BOX.map((c) => c / 255), 1]
  );
  return [r, g, b].map((c, i) => Math.round(255 * c * a + SCREEN[i] * (1 - a)));
};
const css = ([r, g, b]) => `rgb(${r}, ${g}, ${b})`;
const near = (x, y) => x.every((c, i) => Math.abs(c - y[i]) <= TOLERANCE);

const readScreen = (file) => {
  const raw = readFileSync(file);
  if (raw.length < 12) {
    fail(`${file} holds ${raw.length} bytes, not a screenshot`);
  }
  const width = raw.readUInt32LE(0);
  const height = raw.readUInt32LE(4);
  const format = raw.readUInt32LE(8);
  const header = raw.length - width * height * 4;
  if (format !== 1 || (header !== 12 && header !== 16)) {
    fail(
      `${file} is not an RGBA_8888 screenshot: ${width}x${height}, format ${format}, ${raw.length} bytes`
    );
  }
  const at = (x, y) => {
    const offset = header + (y * width + x) * 4;
    return [raw[offset], raw[offset + 1], raw[offset + 2]];
  };
  return { width, height, at };
};

// The colour at the screen's centre, where the app centres its box, and at four points a twentieth of the screen's
// width from it, all of which the 200-point box covers.
const readCentre = (file) => {
  const { width, height, at } = readScreen(file);
  const x = Math.floor(width / 2);
  const y = Math.floor(height / 2);
  const step = Math.floor(width / 20);
  const centre = at(x, y);
  const around = [
    at(x - step, y),
    at(x + step, y),
    at(x, y - step),
    at(x, y + step),
  ];
  return { centre, uniform: around.every((colour) => near(colour, centre)) };
};

const [command, ...args] = process.argv.slice(2);
if (command === "write" && args.length === 2) {
  parse(args[0]);
  writeFileSync(args[1], `${JSON.stringify(JSON.parse(args[0]))}\n`);
} else if (command === "centre" && args.length === 1) {
  console.log(css(readCentre(args[0]).centre));
} else if (command === "verdict" && args.length === 3) {
  const list = parse(args[0]);
  const apiLevel = Number(args[2]);
  const written = draw(list);
  // FilterHelper.parseColorMatrixFilters draws a list of colour functions alone, at every API level; a list of one
  // function has no order to reverse.
  const colourFunctionsAlone =
    list.length > 1 && list.every(({ apply }) => apply);
  // FilterHelper.createBlurEffect answers null for a blur of 0.5 or less, from Android 12 (API 31), where the list
  // goes through RenderEffect.
  const lastSmallBlur = list.findLastIndex(
    ({ blur }) => blur !== undefined && blur <= 0.5
  );
  const defects = [
    ...(colourFunctionsAlone
      ? [["in reverse order", draw([...list].reverse())]]
      : []),
    ...(apiLevel >= 31 && lastSmallBlur > 0
      ? [
          [
            `without the functions before blur(${list[lastSmallBlur].blur})`,
            draw(list.slice(lastSmallBlur + 1)),
          ],
        ]
      : []),
  ];
  const { centre, uniform } = readCentre(args[1]);
  console.log(
    `filter: ${JSON.stringify(JSON.parse(args[0]))} on a ${css(
      BOX
    )} box over ${css(SCREEN)}`
  );
  console.log(`in the order written, as CSS draws it: ${css(written)}`);
  for (const [name, colour] of defects) {
    console.log(`${name}: ${css(colour)}`);
  }
  console.log(`the box's centre on the screen: ${css(centre)}`);
  if (!uniform) {
    fail(
      "the screen around its centre is not one colour: the box is not where the app centres it"
    );
  }
  const indistinct = defects.filter(([, colour]) => near(colour, written));
  if (indistinct.length > 0) {
    fail(
      `this list draws the same colour ${indistinct
        .map(([name]) => name)
        .join(" and ")}: choose another`
    );
  }
  const shown = defects.find(([, colour]) => near(centre, colour));
  if (near(centre, written)) {
    console.log("the box draws the list in the order written");
    process.exit(0);
  } else if (shown) {
    console.log(`the box draws the list ${shown[0]}`);
    process.exit(1);
  } else {
    fail("the box draws a colour none of these is");
  }
} else {
  fail(
    "usage: node read-colour.mjs write <list> <file> | centre <screen.raw> | verdict <list> <screen.raw> <API level>"
  );
}
