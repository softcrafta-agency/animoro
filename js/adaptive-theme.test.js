import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeColors, contrastRatio, createAdaptivePalette, parseColor } from './adaptive-theme.js';

function blend(foreground, background, opacity) {
  return foreground.map((channel, index) => channel * opacity + background[index] * (1 - opacity));
}

test('adaptive palette recognizes dark, bright, and colorful image samples', () => {
  const dark = analyzeColors([[10, 12, 20], [18, 20, 28], [12, 14, 22]]);
  const bright = analyzeColors([[245, 240, 230], [252, 248, 242], [238, 235, 228]]);
  const colorful = analyzeColors([[240, 45, 120], [20, 210, 90], [35, 80, 245]]);

  assert.equal(dark.mode, 'dark');
  assert.equal(bright.mode, 'light');
  assert.equal(colorful.colorful, true);
  assert.ok(colorful.saturation > 0.38);
  assert.equal(analyzeColors([[0, 0, 0, 0], [250, 250, 250, 255]]).mode, 'light');
  assert.equal(analyzeColors([]), null);
  assert.deepEqual(parseColor('rgb(255, 0, 0)'), [255, 0, 0]);
  assert.equal(parseColor('rgba(0, 0, 0, 0)'), null);
});

test('normal and secondary hero text keep AA contrast over representative anime artwork', () => {
  const backgrounds = [
    [[12, 15, 22], [22, 24, 30], [8, 10, 18]],
    [[238, 242, 248], [250, 252, 255], [220, 226, 236]],
    [[246, 190, 210], [250, 220, 230], [180, 88, 125]],
    [[20, 65, 42], [75, 130, 75], [148, 170, 113]],
    [[248, 110, 50], [255, 198, 100], [109, 55, 95]],
  ];

  for (const colors of backgrounds) {
    const analysis = analyzeColors(colors);
    assert.ok(analysis);
    const palette = createAdaptivePalette(analysis);
    const overlay = palette.mode === 'light' ? [250, 248, 252] : [8, 10, 16];
    for (const artworkColor of [[0, 0, 0], [255, 255, 255]]) {
      const protectedBackground = blend(overlay, artworkColor, 0.68);
      assert.ok(contrastRatio(palette.foreground, protectedBackground) >= 4.5);
      assert.ok(contrastRatio(palette.muted, protectedBackground) >= 4.5);
    }
  }
});

test('mobile adaptive overlay reveals artwork while retaining image-aware text contrast', () => {
  const backgrounds = [
    [[12, 15, 22], [22, 24, 30], [8, 10, 18]],
    [[238, 242, 248], [250, 252, 255], [220, 226, 236]],
    [[246, 190, 210], [250, 220, 230], [180, 88, 125]],
  ];

  for (const colors of backgrounds) {
    const palette = createAdaptivePalette(analyzeColors(colors));
    const alphaStops = [...palette.mobileOverlay.matchAll(/rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\)/g)]
      .map(match => Number(match[1]));
    assert.equal(alphaStops.length, 4);
    assert.ok(alphaStops[0] < 0.72);
    assert.ok(alphaStops[1] < 0.85);
    assert.ok(alphaStops[2] > alphaStops[1]);

    const base = palette.mode === 'light' ? [250, 248, 252] : [8, 10, 16];
    const overlayAlpha = alphaStops[0] + alphaStops[3] * (1 - alphaStops[0]);
    for (const artworkColor of [[0, 0, 0], [255, 255, 255]]) {
      const wallPixel = blend(artworkColor, [10, 12, 18], 0.52);
      const protectedBackground = blend(base, wallPixel, overlayAlpha);
      assert.ok(contrastRatio(palette.foreground, protectedBackground) >= 4.5);
      assert.ok(contrastRatio(palette.muted, protectedBackground) >= 4.5);
      assert.ok((1 - overlayAlpha) * 0.52 > 0.1);
    }
  }
});
