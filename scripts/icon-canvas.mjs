// Pixel maths for the icon pipeline (pure: raw RGB buffers in, raw buffers out; no file system, no sharp).
//
// The owner's icon (brand/source/fawxzzy-finance-icon-v2.png) is a rounded dark tile drawn on OPAQUE pure black: it has
// no transparent pixels at all, and its corners are superellipse curves (continuous-curvature, like iOS), not circular
// arcs. Every output needs something the file does not carry:
//   - full-bleed squares (apple-touch, maskable) need the tile's dark fill where the black corners are;
//   - "any" icons need transparent corners, which means an alpha channel the source never had.
// So the pipeline rebuilds the tile from measurements instead of cropping it:
//   1. fitFill: a smooth model of the tile's own fill (a cubic in x and y, fitted on art-free interior pixels);
//   2. measureRim: the thin light rim along the tile edge, per half-degree of angle and px of depth, relative to a
//      baseline measured just inside it (so removing it leaves no step);
//   3. fullBleed: source pixels with the rim subtracted inside the tile, the fill model outside it (no black, no rim);
//   4. tiledRgba: the full-bleed canvas cut to a square tile with the rim added back along the new edge and an alpha
//      channel from the exact tile coverage (so no black fringe: the edge pixels carry the rim colour, not black).
// Nothing here enlarges the picture: every output pixel maps to one source pixel (scale 1); the callers only shrink.

/** Rec. 709 luma of 8-bit sRGB values (only used to find features, never for colour maths). */
export const lumaOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Signed distance (px, positive inside) from point (x, y) to the edge of a rectangle with superellipse corners.
 * `tile` = { left, top, right, bottom } are edge coordinates (a pixel centre sits at an integer, so the first pixel
 * inside a tile whose left edge is 14.5 is x = 15), `radius` the corner extent and `exponent` the superellipse power
 * (2 = circular arc). Inside a corner the distance is the first-order estimate value / |gradient|: exact for a circle,
 * within a few percent for the measured exponent, which is all the rim and the blends need.
 */
export function tileDistance(x, y, tile) {
  const { left, top, right, bottom, radius: r, exponent: n } = tile;
  const ex = Math.min(x - left, right - x);
  const ey = Math.min(y - top, bottom - y);
  const ax = r - ex;
  const ay = r - ey;
  if (ax > 0 && ay > 0) {
    const u = ax / r;
    const v = ay / r;
    const rho = (u ** n + v ** n) ** (1 / n);
    if (rho === 0) return r;
    const grad = Math.hypot(u ** (n - 1), v ** (n - 1)) * rho ** (1 - n);
    return (r * (1 - rho)) / grad;
  }
  return Math.min(ex, ey);
}

/** Fraction of the pixel at (x, y) covered by the tile: 4 x 4 supersampling near the edge, 0 or 1 elsewhere. */
export function tileCoverage(x, y, tile) {
  const d = tileDistance(x, y, tile);
  if (d >= 1) return 1;
  if (d <= -1) return 0;
  let inside = 0;
  for (let sy = 0; sy < 4; sy += 1) {
    for (let sx = 0; sx < 4; sx += 1) {
      if (tileDistance(x - 0.375 + sx * 0.25, y - 0.375 + sy * 0.25, tile) > 0) inside += 1;
    }
  }
  return inside / 16;
}

// ---------- the fill model ----------

const TERMS = 10; // cubic in (u, v): 1, u, v, u2, uv, v2, u3, u2v, uv2, v3
function basis(u, v, out) {
  out[0] = 1;
  out[1] = u;
  out[2] = v;
  out[3] = u * u;
  out[4] = u * v;
  out[5] = v * v;
  out[6] = u * u * u;
  out[7] = u * u * v;
  out[8] = u * v * v;
  out[9] = v * v * v;
  return out;
}

/** Solves the symmetric system A x = b (Gaussian elimination with partial pivoting). A is TERMS x TERMS. */
function solve(a, b) {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let row = col + 1; row < n; row += 1) {
      const f = m[row][col] / m[col][col];
      for (let k = col; k <= n; k += 1) m[row][k] -= f * m[col][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let row = n - 1; row >= 0; row -= 1) {
    let s = m[row][n];
    for (let k = row + 1; k < n; k += 1) s -= m[row][k] * x[k];
    x[row] = s / m[row][row];
  }
  return x;
}

/**
 * Fits the tile's fill (the dark field behind the art) as a cubic per channel. Samples: interior pixels (at least
 * `rimDepth` px inside the edge) that are neutral and close to the fill (pass 1: low chroma and mid luma; pass 2:
 * within `tolerance` of the pass-1 fit), every second pixel. Returns `{ at(x, y) -> [r, g, b], residual }`; outside
 * the fitted interior the model is evaluated at the nearest interior point, so it never runs away.
 */
export function fitFill(raw, width, tile, { rimDepth, tolerance = 4, step = 2 } = {}) {
  const cx = (tile.left + tile.right) / 2;
  const cy = (tile.top + tile.bottom) / 2;
  const hw = (tile.right - tile.left) / 2;
  const hh = (tile.bottom - tile.top) / 2;
  const inner = { left: tile.left + rimDepth, right: tile.right - rimDepth, top: tile.top + rimDepth, bottom: tile.bottom - rimDepth };
  const phi = new Array(TERMS);
  const height = raw.length / (width * 3);

  const fit = (accept) => {
    const ata = Array.from({ length: TERMS }, () => new Array(TERMS).fill(0));
    const atb = [new Array(TERMS).fill(0), new Array(TERMS).fill(0), new Array(TERMS).fill(0)];
    let count = 0;
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        if (tileDistance(x, y, tile) < rimDepth) continue;
        const i = (y * width + x) * 3;
        if (!accept(raw[i], raw[i + 1], raw[i + 2], x, y)) continue;
        basis((x - cx) / hw, (y - cy) / hh, phi);
        for (let p = 0; p < TERMS; p += 1) {
          for (let q = p; q < TERMS; q += 1) ata[p][q] += phi[p] * phi[q];
          for (let c = 0; c < 3; c += 1) atb[c][p] += phi[p] * raw[i + c];
        }
        count += 1;
      }
    }
    for (let p = 0; p < TERMS; p += 1) for (let q = 0; q < p; q += 1) ata[p][q] = ata[q][p];
    return { coef: atb.map((b) => solve(ata, b)), count };
  };

  const evaluate = (coef, x, y) => {
    const ux = (Math.min(inner.right, Math.max(inner.left, x)) - cx) / hw;
    const vy = (Math.min(inner.bottom, Math.max(inner.top, y)) - cy) / hh;
    basis(ux, vy, phi);
    return coef.map((k) => k.reduce((s, kp, p) => s + kp * phi[p], 0));
  };

  const pass1 = fit((r, g, b) => {
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const l = lumaOf(r, g, b);
    return chroma <= 4 && l >= 6 && l <= 34;
  });
  const pass2 = fit((r, g, b, x, y) => {
    const m = evaluate(pass1.coef, x, y);
    return Math.abs(r - m[0]) <= tolerance && Math.abs(g - m[1]) <= tolerance && Math.abs(b - m[2]) <= tolerance;
  });

  // residual: RMS of accepted samples against the final model (reported, and tested to stay small)
  let sq = 0;
  let n = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (tileDistance(x, y, tile) < rimDepth) continue;
      const i = (y * width + x) * 3;
      const m = evaluate(pass2.coef, x, y);
      const d = [raw[i] - m[0], raw[i + 1] - m[1], raw[i + 2] - m[2]];
      if (d.some((v) => Math.abs(v) > tolerance)) continue;
      sq += d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      n += 3;
    }
  }
  return { at: (x, y) => evaluate(pass2.coef, x, y), residual: Math.sqrt(sq / Math.max(1, n)), samples: pass2.count };
}

// ---------- the rim ----------

const ANGLE_BINS = 720; // 0.5 degree: about 2.6 px of tile edge per bin

const angleOf = (x, y, centre) => {
  const a = Math.atan2(y - centre.cy, x - centre.cx) / (2 * Math.PI);
  return (a < 0 ? a + 1 : a) * ANGLE_BINS; // continuous bin coordinate in [0, ANGLE_BINS)
};

/**
 * The light rim (and any edge shading) along the tile edge, measured where it is: for each half-degree of angle
 * around the tile centre and each px of depth (0 .. rimDepth - 1), the median of (pixel - fill) per channel over
 * the neutral pixels there. The half-covered edge pixels are un-premultiplied by their coverage (the outside is pure
 * black, so pixel = coverage x colour). Angles where the art reaches the band (the coin at the bottom, with its drop
 * shadow) are not measured but interpolated from their neighbours, so the art is never mistaken for rim; then each
 * depth row is smoothed along the edge (two passes of a +-`smooth` bin box filter).
 * Returns { depth, centre, table: Float32Array(ANGLE_BINS * depth * 3) }.
 */
export function measureRim(raw, width, tile, fill, rimDepth, { smooth = 6, artChroma = 8, guard = 12, dilate = 6 } = {}) {
  const height = raw.length / (width * 3);
  const centre = { cx: (tile.left + tile.right) / 2, cy: (tile.top + tile.bottom) / 2 };
  const rows = rimDepth + 1;
  const bins = Array.from({ length: ANGLE_BINS * rows }, () => [[], [], []]);
  const contaminated = new Uint8Array(ANGLE_BINS);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const d = tileDistance(x, y, tile);
      if (d <= -1 || d >= rimDepth + guard) continue;
      const i = (y * width + x) * 3;
      const a = Math.floor(angleOf(x, y, centre)) % ANGLE_BINS;
      const chroma = Math.max(raw[i], raw[i + 1], raw[i + 2]) - Math.min(raw[i], raw[i + 1], raw[i + 2]);
      if (chroma > artChroma && d > 0) contaminated[a] = 1;
      const coverage = d >= 1 ? 1 : tileCoverage(x, y, tile);
      if (coverage < 0.25 || chroma > artChroma) continue;
      const m = fill.at(x, y);
      // depth rows 0 .. rimDepth - 1 are the rim; row rimDepth (d in [rimDepth, rimDepth + guard)) is the baseline
      const k = Math.min(rimDepth, Math.max(0, Math.floor(d)));
      const bin = bins[a * rows + k];
      for (let c = 0; c < 3; c += 1) bin[c].push(raw[i + c] / coverage - m[c]);
    }
  }
  const blocked = new Uint8Array(ANGLE_BINS);
  for (let a = 0; a < ANGLE_BINS; a += 1) {
    if (!contaminated[a]) continue;
    for (let o = -dilate; o <= dilate; o += 1) blocked[(a + o + ANGLE_BINS) % ANGLE_BINS] = 1;
  }
  const median = (values) => {
    const s = [...values].sort((p, q) => p - q);
    return s[s.length >> 1];
  };
  const smoothed = [];
  for (let k = 0; k < rows; k += 1) {
    const row = Array.from({ length: ANGLE_BINS }, (_, a) => {
      const bin = bins[a * rows + k];
      return blocked[a] || bin[0].length < 3 ? null : bin.map(median);
    });
    // fill the gaps: circular linear interpolation between the nearest measured bins
    const known = row.map((v, a) => (v ? a : -1)).filter((a) => a >= 0);
    if (known.length === 0) {
      smoothed.push(Array.from({ length: ANGLE_BINS }, () => [0, 0, 0]));
      continue;
    }
    const filled = row.map((v, a) => {
      if (v) return v;
      let prev = known[known.length - 1] - ANGLE_BINS;
      let next = known[0] + ANGLE_BINS;
      for (const q of known) {
        if (q < a) prev = q;
        else if (q > a) {
          next = q;
          break;
        }
      }
      const pv = row[(prev + ANGLE_BINS) % ANGLE_BINS];
      const nv = row[next % ANGLE_BINS];
      const t = (a - prev) / (next - prev);
      return [0, 1, 2].map((c) => pv[c] + (nv[c] - pv[c]) * t);
    });
    let cur = filled;
    for (let pass = 0; pass < 2; pass += 1) {
      cur = cur.map((_, a) => {
        const s = [0, 0, 0];
        for (let o = -smooth; o <= smooth; o += 1) {
          const v = cur[(a + o + ANGLE_BINS) % ANGLE_BINS];
          for (let c = 0; c < 3; c += 1) s[c] += v[c];
        }
        return s.map((v) => v / (2 * smooth + 1));
      });
    }
    smoothed.push(cur);
  }
  // The rim rows are stored relative to the baseline row, so removing the rim leaves the band at the same level as
  // the interior just inside it (no step at d = rimDepth: the fill model's own small bias near the edge, ~0.8 of a
  // level, is carried by the baseline instead of being cut off there; seen as a seam in a 6x amplified view).
  const table = new Float32Array(ANGLE_BINS * rimDepth * 3);
  const base = new Float32Array(ANGLE_BINS * 3);
  for (let a = 0; a < ANGLE_BINS; a += 1) {
    for (let c = 0; c < 3; c += 1) {
      base[a * 3 + c] = smoothed[rimDepth][a][c];
      for (let k = 0; k < rimDepth; k += 1) table[(a * rimDepth + k) * 3 + c] = smoothed[k][a][c] - smoothed[rimDepth][a][c];
    }
  }
  // The rim as it is DRAWN along a new edge (tiledRgba): the measured rows made non-increasing inward, per channel.
  // Where the pinned edge sits up to ~0.7 px outside the true edge (the top edge and the top-left corner), depth row 0
  // averages in the outside black and comes out darker than the fill (luma down to -17); drawing that as-is put a
  // dark fringe on the "any" icons' top edge (icon-v2 failure 14). Removal (fullBleedAt) keeps the measured table,
  // because that IS what the source pixels carry.
  const drawn = new Float32Array(table.length);
  for (let a = 0; a < ANGLE_BINS; a += 1) {
    for (let c = 0; c < 3; c += 1) {
      let inner = 0; // the baseline: the rim fades to it
      for (let k = rimDepth - 1; k >= 0; k -= 1) {
        const at = (a * rimDepth + k) * 3 + c;
        inner = Math.max(table[at], inner);
        drawn[at] = inner;
      }
    }
  }
  return { depth: rimDepth, centre, table, drawn, base, blockedBins: blocked.reduce((s, v) => s + v, 0) };
}

/** The baseline (fill-model bias just inside the rim) at the angle of (x, y) seen from the source tile centre. */
export function baseAt(rim, x, y) {
  const ac = angleOf(x, y, rim.centre) - 0.5;
  const a0f = Math.floor(ac);
  const fa = ac - a0f;
  const a0 = (a0f + ANGLE_BINS) % ANGLE_BINS;
  const a1 = (a0 + 1) % ANGLE_BINS;
  return [0, 1, 2].map((c) => rim.base[a0 * 3 + c] + (rim.base[a1 * 3 + c] - rim.base[a0 * 3 + c]) * fa);
}

/** The fill as the full-bleed canvas uses it: the smooth model plus the measured baseline at that angle. */
export function fillAt(fill, rim, x, y) {
  const m = fill.at(x, y);
  const b = baseAt(rim, x, y);
  return [m[0] + b[0], m[1] + b[1], m[2] + b[2]];
}

/**
 * The rim colour offset at distance d (px inside the edge) at point (x, y). `centre` is the centre the angle is
 * measured from: the source tile's for the source, the output tile's when the rim is drawn along a new edge.
 * `drawn` picks the drawn (non-increasing inward) table instead of the measured one.
 */
export function rimAt(rim, d, x, y, centre = rim.centre, drawn = false) {
  const { depth } = rim;
  const table = drawn ? rim.drawn : rim.table;
  if (d >= depth) return [0, 0, 0];
  const t = Math.max(0, d - 0.5); // depth bin k is centred at d = k + 0.5
  const k0 = Math.min(depth - 1, Math.floor(t));
  const fk = Math.min(1, t - k0);
  const k1 = k0 + 1;
  const ac = angleOf(x, y, centre) - 0.5;
  const a0f = Math.floor(ac);
  const fa = ac - a0f;
  const a0 = (a0f + ANGLE_BINS) % ANGLE_BINS;
  const a1 = (a0 + 1) % ANGLE_BINS;
  const at = (a, k, c) => (k >= depth ? 0 : table[(a * depth + k) * 3 + c]);
  return [0, 1, 2].map((c) => {
    const v0 = at(a0, k0, c) + (at(a0, k1, c) - at(a0, k0, c)) * fk;
    const v1 = at(a1, k0, c) + (at(a1, k1, c) - at(a1, k0, c)) * fk;
    return v0 + (v1 - v0) * fa;
  });
}

// ---------- canvases ----------

const clamp8 = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v));

/**
 * The full-bleed canvas value at integer source coordinates (x, y), which may lie outside the source image: inside
 * the tile the source minus its rim, outside it the fill model, blended over the outermost EDGE_BLEND px. No black,
 * no rim, no seam (the fill model matches the source fill at the edge within its residual).
 * Why a 3 px blend and not 1: the rim is steep there (about 24 levels per px) and the fitted corner shape is good to
 * 0.5 - 1 px rms, so rim removal leaves +-2.5 levels of noise in the first 3 px (measured rms 2.46 at d 0.5..1.5,
 * 1.90 at 1.5..3, against 0.8 grain inside), which showed as a thin line in an amplified view. Nothing but fill
 * lives there (the closest art, the coin's drop shadow, ends 5 px inside the edge).
 */
export const EDGE_BLEND = 3;
export function fullBleedAt(raw, width, tile, fill, rim, x, y) {
  const height = raw.length / (width * 3);
  const d = tileDistance(x, y, tile);
  const m = fillAt(fill, rim, x, y);
  if (d <= 0.5 || x < 0 || y < 0 || x >= width || y >= height) return m;
  const i = (y * width + x) * 3;
  const r = rimAt(rim, d, x, y);
  const clean = [raw[i] - r[0], raw[i + 1] - r[1], raw[i + 2] - r[2]];
  if (d >= 0.5 + EDGE_BLEND) return clean;
  const t = (d - 0.5) / EDGE_BLEND;
  return [0, 1, 2].map((c) => m[c] + (clean[c] - m[c]) * t);
}

/** Square full-bleed RGB crop: `size` px from source origin (ox, oy). Opaque, 1:1 with the source pixels. */
export function fullBleedSquare(raw, width, tile, fill, rim, ox, oy, size) {
  const out = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const v = fullBleedAt(raw, width, tile, fill, rim, ox + x, oy + y);
      const o = (y * size + x) * 3;
      out[o] = clamp8(v[0]);
      out[o + 1] = clamp8(v[1]);
      out[o + 2] = clamp8(v[2]);
    }
  }
  return out;
}

/**
 * Square RGBA tile: the full-bleed canvas from source origin (ox, oy), `size` px, cut to `outTile` (in output px)
 * with the source rim added back along the new edge and alpha = exact coverage. Edge pixels carry the rim colour
 * (never black), so the icon has no dark fringe on any background.
 */
export function tiledRgba(raw, width, tile, fill, rim, ox, oy, size, outTile) {
  const out = Buffer.alloc(size * size * 4);
  const outCentre = { cx: (outTile.left + outTile.right) / 2, cy: (outTile.top + outTile.bottom) / 2 };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const o = (y * size + x) * 4;
      const a = tileCoverage(x, y, outTile);
      if (a === 0) continue; // fully transparent: colour 0 (premultiplied-safe)
      const base = fullBleedAt(raw, width, tile, fill, rim, ox + x, oy + y);
      const d = Math.max(0.5, tileDistance(x, y, outTile));
      const r = rimAt(rim, d, x, y, outCentre, true);
      out[o] = clamp8(base[0] + r[0]);
      out[o + 1] = clamp8(base[1] + r[1]);
      out[o + 2] = clamp8(base[2] + r[2]);
      out[o + 3] = clamp8(a * 255);
    }
  }
  return out;
}

// ---------- art extent ----------

/**
 * The art (ring, glow, fox, coin): pixels at least 2 px inside the tile whose 5 x 5 box-averaged colour differs from
 * the fill model by more than `threshold` on some channel, after the rim is removed. Returns the convex hull points.
 */
export function artHull(raw, width, tile, fill, rim, threshold) {
  const height = raw.length / (width * 3);
  const dev = new Float32Array(width * height * 3);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const v = fullBleedAt(raw, width, tile, fill, rim, x, y);
      const m = fillAt(fill, rim, x, y);
      const i = (y * width + x) * 3;
      for (let c = 0; c < 3; c += 1) dev[i + c] = v[c] - m[c];
    }
  }
  const points = [];
  for (let y = 2; y < height - 2; y += 1) {
    for (let x = 2; x < width - 2; x += 1) {
      if (tileDistance(x, y, tile) < 2) continue;
      let hit = false;
      for (let c = 0; c < 3 && !hit; c += 1) {
        let s = 0;
        for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) s += dev[((y + dy) * width + x + dx) * 3 + c];
        if (Math.abs(s / 25) > threshold) hit = true;
      }
      if (hit) points.push([x, y]);
    }
  }
  return convexHull(points);
}

/** Andrew's monotone chain. */
export function convexHull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i -= 1) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/**
 * Smallest enclosing circle of the hull, on a half-pixel grid (deterministic, no randomised Welzl): coarse search
 * around the bounding-box centre, then refine. Returns { cx, cy, r } in source px (r includes the pixel half-width).
 */
export function enclosingCircle(hull) {
  const far = (cx, cy) => hull.reduce((m, [x, y]) => Math.max(m, Math.hypot(x - cx, y - cy)), 0);
  const xs = hull.map((p) => p[0]);
  const ys = hull.map((p) => p[1]);
  let best = { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cy: (Math.min(...ys) + Math.max(...ys)) / 2 };
  best.r = far(best.cx, best.cy);
  for (const [span, step] of [[64, 4], [8, 0.5]]) {
    const c0 = { ...best };
    for (let dy = -span; dy <= span; dy += step) {
      for (let dx = -span; dx <= span; dx += step) {
        const r = far(c0.cx + dx, c0.cy + dy);
        if (r < best.r - 1e-9) best = { cx: c0.cx + dx, cy: c0.cy + dy, r };
      }
    }
  }
  return { cx: best.cx, cy: best.cy, r: best.r + 0.5 };
}
