const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../dist/grade.js"), "utf8");
const presets = vm.runInNewContext(`${source}\nphotoPresets;`);
const custom = ["neon", "moss", "maple", "ruby", "honey", "teal-orange"];

function scene(r, g, b) {
  return { data: new Uint8ClampedArray([r, g, b, 255, 0, 0, 0, 0]) };
}

test("teal-orange cools shadows, warms highlights and shifts blue toward teal", () => {
  const preset = presets["teal-orange"].forPhoto(scene(128, 128, 128));
  const pixels = new Uint8ClampedArray([64, 64, 64, 255, 192, 192, 192, 255, 40, 110, 200, 255]);
  preset.grade(pixels, 1);
  assert.ok(pixels[2] > pixels[1] && pixels[1] > pixels[0] + 10);
  assert.ok(pixels[4] > pixels[5] && pixels[5] > pixels[6] + 10);
  assert.ok(pixels[9] > 110 && pixels[10] < 200);
});

test("custom grades adapt to the crop and reuse one grade for all export bands", () => {
  const dark = scene(22, 22, 22), light = scene(215, 215, 215);
  for (const name of custom) {
    const preset = presets[name];
    const grade = preset.forPhoto(dark);
    assert.equal(grade, preset.forPhoto(dark));
    const sample = new Uint8ClampedArray([65, 65, 65, 255, 195, 195, 195, 255]);
    const a = sample.slice(), b = sample.slice(), bands = sample.slice();
    grade.grade(a, 1);
    preset.forPhoto(light).grade(b, 1);
    assert.notDeepEqual(a, b, name);
    grade.grade(bands.subarray(0, 4), 1);
    grade.grade(bands.subarray(4), 1);
    assert.deepEqual(bands, a);
  }
});

test("skin mask protects warm shadows and pale highlights without neutralizing blue", () => {
  const width = 48, height = 36;
  const data = new Uint8ClampedArray(width * height * 4);
  const points = [[60, 42, 38], [202, 187, 199], [40, 110, 200]];
  for (let i = 0; i < data.length; i += 4) data.set([175, 131, 115, 255], i);
  points.forEach((rgb, i) => data.set([...rgb, 255], i * 4));
  for (const name of custom) {
    const preset = presets[name].forPhoto({ data, width, height });
    const full = data.slice(), bands = data.slice();
    preset.grade(full, 1, width, height);
    for (let y = 0; y < height; y += 5) {
      preset.grade(bands.subarray(y * width * 4, (y + 5) * width * 4), 1, width, height, y);
    }
    assert.deepEqual(bands, full, name);
    for (const i of [0, 4]) {
      for (const j of [1, 2]) {
        const shift = full[i] - full[i + j] - (data[i] - data[i + j]);
        assert.ok(Math.abs(shift) <= 9, name);
      }
    }
    if (name === "teal-orange") assert.ok(full[9] > 110 && full[10] < 200);
  }
});

test("local contrast follows the crop at export scale and is seamless across bands", () => {
  const width = 64, height = 32;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const gray = x < width / 2 ? 40 : 200;
      data.set([gray, gray, gray, 255], (y * width + x) * 4);
    }
  }
  const frame = { width, height, data };
  const w = width * 2, h = height * 2;
  const flat = new Uint8ClampedArray(w * h * 4).fill(128);
  flat.set([5, 15, 25, 0]);
  for (const name of custom) {
    const preset = presets[name].forPhoto(frame);
    const full = flat.slice(), bands = flat.slice();
    preset.grade(full, 0, w, h);
    assert.deepEqual(full, flat);
    preset.grade(full, 1, w, h);
    assert.deepEqual(full.slice(0, 4), flat.slice(0, 4));
    assert.ok(full[4 * 16] > full[4 * 112], name);
    for (let y = 0; y < h; y += 7) {
      preset.grade(bands.subarray(y * w * 4, (y + 7) * w * 4), 1, w, h, y);
    }
    assert.deepEqual(bands, full, name);
  }
});

test("dark photos keep more shadow detail and vivid photos get less red enhancement", () => {
  function apply(name, image, rgb) {
    const pixel = new Uint8ClampedArray([...rgb, 255]);
    presets[name].forPhoto(image).grade(pixel, 1);
    return pixel;
  }
  const gray = scene(128, 128, 128);
  const shadow = [64, 64, 64];
  assert.ok(apply("neon", scene(20, 20, 20), shadow)[1] > apply("neon", gray, shadow)[1]);
  const red = [180, 90, 90];
  assert.ok(apply("ruby", scene(240, 105, 28), red)[0] < apply("ruby", gray, red)[0]);
});
const grayRamp = Uint8ClampedArray.from(
  Array.from({ length: 256 }, (_, value) => [value, value, value, 255]).flat(),
);

test("film presets maintain the order and endpoints of a gray ramp", () => {
  for (const [name, { grade }] of Object.entries(presets)) {
    const graded = grayRamp.slice();
    grade(graded, 1);
    assert.deepEqual(graded.slice(0, 4), grayRamp.slice(0, 4), name);
    assert.deepEqual(graded.slice(-4), grayRamp.slice(-4), name);

    let previous = 0;
    for (let i = 0; i < graded.length; i += 4) {
      const luma = 2126 * graded[i] + 7152 * graded[i + 1] + 722 * graded[i + 2];
      assert.ok(luma >= previous, `${name} reverses the ramp at ${i / 4}`);
      previous = luma;
    }
  }
});

test("color effect preserves neutral gray and blue, and deepens colorful reds and greens", () => {
  const { grade } = presets["color-effect"];
  const neutralAndBlue = new Uint8ClampedArray([...grayRamp, 40, 115, 212, 255]);
  const graded = neutralAndBlue.slice();
  grade(graded, 1);
  assert.deepEqual(graded, neutralAndBlue);

  const colors = new Uint8ClampedArray([220, 20, 20, 255, 20, 210, 20, 255]);
  grade(colors, 1);
  assert.ok(colors[0] < 220);
  assert.ok(colors[5] < 210);
});

test("all presets preserve zero strength, transparency, and monochrome neutrality", () => {
  assert.equal(Object.keys(presets).length, 23);
  const sample = new Uint8ClampedArray([
    210, 80, 60, 255,
    60, 175, 95, 255,
    55, 120, 215, 255,
    180, 145, 120, 0,
  ]);
  for (const [name, { grade }] of Object.entries(presets)) {
    const zero = sample.slice();
    grade(zero, 0);
    assert.deepEqual(zero, sample, `${name} changed pixels at 0% strength`);

    const full = sample.slice();
    grade(full, 1);
    assert.deepEqual(full.slice(12, 16), sample.slice(12, 16), `${name} changed transparent pixel`);

    if (name === "acros" || name === "acros-red") {
      for (let i = 0; i < 12; i += 4) {
        assert.equal(full[i], full[i + 1], `${name} R!=G`);
        assert.equal(full[i + 1], full[i + 2], `${name} G!=B`);
      }
    }
  }
});
