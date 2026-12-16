// Unified 3-roast stainless-steel rotisserie renderer (WebGL1 + Canvas 2D fallback):
// 1st (left): 3D Lechon Manok · 2nd (center): 60-view Whole Lechon sheet · 3rd (right): 3D Lechon Belly.

const W = 960;
const H = 480;
const SHAFT_Y = 236;
const CHAIN_PITCH = 14;

const BAY = {
  chicken: { cx: 196, cy: SHAFT_Y, w: 224, h: 206 },
  lechon: { cx: 480, cy: SHAFT_Y, w: 392, h: 164.64, tilt: 0.054 },
  belly: { cx: 760, cy: SHAFT_Y, w: 224, h: 206 },
};

type Vec3 = [number, number, number];
type GridPoint = { x: number; y: number; z: number; mat: number; char?: number; ao?: number };
type TubeNode = { p: Vec3; rx: number; ry?: number; mat: number; char?: number; ao?: number };
type MeshData = {
  pos: Float32Array<ArrayBuffer>;
  nor: Float32Array<ArrayBuffer>;
  attr: Float32Array<ArrayBuffer>;
  idx: Uint16Array<ArrayBuffer>;
};

function norm3(x: number, y: number, z: number): Vec3 {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}
function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function createBuilder() {
  const pos: number[] = [];
  const nor: number[] = [];
  const attr: number[] = [];
  const idx: number[] = [];

  function addGrid(
    rows: number,
    cols: number,
    wrapV: boolean,
    evalPoint: (u: number, v: number) => GridPoint,
  ) {
    const base = pos.length / 3;
    const pts: GridPoint[][] = [];
    for (let i = 0; i <= rows; i++) {
      const u = i / rows;
      const row: GridPoint[] = [];
      for (let j = 0; j <= cols; j++) {
        const v = j / cols;
        const p = evalPoint(u, v);
        row.push(p);
        pos.push(p.x, p.y, p.z);
        nor.push(0, 0, 0);
        attr.push(p.mat, p.char ?? 0, p.ao ?? 1);
      }
      pts.push(row);
    }
    const stride = cols + 1;
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = base + i * stride + j;
        const b = a + stride;
        const c = b + 1;
        const d = a + 1;
        idx.push(a, b, d, b, c, d);
      }
    }
    for (let i = 0; i <= rows; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(rows, i + 1);
      for (let j = 0; j <= cols; j++) {
        const j0 = wrapV ? (j - 1 + cols) % cols : Math.max(0, j - 1);
        const j1 = wrapV ? (j + 1) % cols : Math.min(cols, j + 1);
        const pI1 = pts[i1]![j]!;
        const pI0 = pts[i0]![j]!;
        const pJ1 = pts[i]![j1]!;
        const pJ0 = pts[i]![j0]!;
        const du = sub3([pI1.x, pI1.y, pI1.z], [pI0.x, pI0.y, pI0.z]);
        const dv = sub3([pJ1.x, pJ1.y, pJ1.z], [pJ0.x, pJ0.y, pJ0.z]);
        let n = cross3(du, dv);
        if (Math.hypot(n[0], n[1], n[2]) < 1e-6) {
          const p = pts[i]![j]!;
          n = [p.x * 0.25, p.y, p.z];
        }
        n = norm3(n[0], n[1], n[2]);
        const k = (base + i * stride + j) * 3;
        nor[k] = n[0];
        nor[k + 1] = n[1];
        nor[k + 2] = n[2];
      }
    }
  }

  function addTube(points: TubeNode[], radialSegs: number) {
    const rows = points.length - 1;
    const frames: Array<{ t: Vec3; n: Vec3; b: Vec3 }> = [];
    let prevN: Vec3 | null = null;
    for (let i = 0; i <= rows; i++) {
      const pPrev = points[Math.max(0, i - 1)]!.p;
      const pNext = points[Math.min(rows, i + 1)]!.p;
      const t = norm3(pNext[0] - pPrev[0], pNext[1] - pPrev[1], pNext[2] - pPrev[2]);
      const ref: Vec3 = prevN ?? (Math.abs(t[1]) < 0.85 ? [0, 1, 0] : [1, 0, 0]);
      let b = cross3(t, ref);
      if (Math.hypot(b[0], b[1], b[2]) < 1e-4) b = cross3(t, [0, 0, 1]);
      b = norm3(b[0], b[1], b[2]);
      const n = norm3(...cross3(b, t));
      prevN = n;
      frames.push({ t, n, b });
    }
    addGrid(rows, radialSegs, true, (u, v) => {
      const i = Math.round(u * rows);
      const pt = points[i]!;
      const f = frames[i]!;
      const a = -v * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rx = pt.rx;
      const ry = pt.ry ?? pt.rx;
      return {
        x: pt.p[0] + f.n[0] * ca * rx + f.b[0] * sa * ry,
        y: pt.p[1] + f.n[1] * ca * rx + f.b[1] * sa * ry,
        z: pt.p[2] + f.n[2] * ca * rx + f.b[2] * sa * ry,
        mat: pt.mat,
        char: pt.char ?? 0,
        ao: pt.ao ?? 1,
      };
    });
  }

  function addTwineLoop(
    x: number,
    centerFn: (th: number) => { y: number; z: number },
    tubeR = 0.016,
    segs = 44,
  ) {
    const rings = 8;
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const pt = centerFn(th);
      const nOut = norm3(0, Math.sin(th), Math.cos(th));
      for (let j = 0; j <= rings; j++) {
        const ph = (j / rings) * Math.PI * 2;
        const cp = Math.cos(ph);
        const sp = Math.sin(ph);
        pos.push(x + sp * tubeR, pt.y + nOut[1] * cp * tubeR, pt.z + nOut[2] * cp * tubeR);
        const nn = norm3(sp, nOut[1] * cp, nOut[2] * cp);
        nor.push(nn[0], nn[1], nn[2]);
        attr.push(1, 0, 0.96);
      }
    }
    const stride = rings + 1;
    for (let i = 0; i < segs; i++) {
      for (let j = 0; j < rings; j++) {
        const a = base + i * stride + j;
        const b = a + stride;
        idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }

  function addSpitForks(xLeft: number, xRight: number, spread = 0.2) {
    for (const side of [-1, 1]) {
      const xHub = side < 0 ? xLeft : xRight;
      const dir = -side;
      addTube(
        [
          { p: [xHub - dir * 0.09, 0, 0], rx: 0.052, mat: 4, ao: 0.9 },
          { p: [xHub - dir * 0.07, 0, 0], rx: 0.088, mat: 4, ao: 1.0 },
          { p: [xHub + dir * 0.03, 0, 0], rx: 0.088, mat: 4, ao: 1.0 },
          { p: [xHub + dir * 0.05, 0, 0], rx: 0.052, mat: 4, ao: 0.85 },
        ],
        14,
      );
      for (const s of [-1, 1]) {
        addTube(
          [
            { p: [xHub + dir * 0.01, s * 0.055, 0], rx: 0.022, mat: 4, ao: 0.95 },
            { p: [xHub + dir * 0.08, s * spread * 0.78, 0], rx: 0.021, mat: 4, ao: 1.0 },
            { p: [xHub + dir * 0.22, s * spread, 0], rx: 0.019, mat: 4, ao: 0.95 },
            { p: [xHub + dir * 0.4, s * spread * 0.95, 0], rx: 0.01, mat: 4, ao: 0.78 },
          ],
          10,
        );
      }
    }
  }

  return {
    addGrid,
    addTube,
    addTwineLoop,
    addSpitForks,
    finish(): MeshData {
      return {
        pos: new Float32Array(pos),
        nor: new Float32Array(nor),
        attr: new Float32Array(attr),
        idx: new Uint16Array(idx),
      };
    },
  };
}

function buildChickenMesh(): MeshData {
  const b = createBuilder();

  function torsoAt(u: number, th: number) {
    const s = Math.sin(u * Math.PI);
    const env = Math.max(0.0001, s) ** 0.56 * (1.02 - 0.1 * u);
    const sy = Math.sin(th);
    const cz = Math.cos(th);
    const breastSpan = Math.exp(-(((u - 0.4) / 0.32) ** 2));
    const breastLift = Math.max(0, sy) * (0.17 * breastSpan);
    const keelGroove = -0.02 * breastSpan * Math.exp(-((cz / 0.25) ** 2)) * Math.max(0, sy);
    const backFlat = Math.max(0, -sy) * (-0.075 * (0.5 + 0.5 * s));
    const widthBoost = 1.05 + 0.08 * Math.exp(-(((u - 0.46) / 0.3) ** 2));
    const cinch =
      -0.016 * Math.exp(-(((u - 0.32) / 0.032) ** 2)) -
      0.016 * Math.exp(-(((u - 0.68) / 0.032) ** 2));
    const organic = 0.012 * Math.sin(th * 3 + u * 5.2) + 0.008 * Math.cos(th * 2 - u * 7.5);
    const ry = Math.max(0.055, env * 0.53 + breastLift + backFlat + keelGroove + cinch + organic);
    const rz = Math.max(0.055, env * 0.52 * widthBoost + cinch + organic * 0.8);
    const yOffset = 0.025 * Math.sin(u * Math.PI);
    return { y: yOffset + sy * ry, z: cz * rz };
  }

  b.addGrid(44, 40, true, (u, v) => {
    const th = v * Math.PI * 2;
    const x = -0.96 + u * 1.92;
    const t = torsoAt(u, th);
    const keelChar = Math.max(0, Math.sin(th)) * Math.exp(-(((u - 0.38) / 0.3) ** 2)) * 0.38;
    const endChar = (Math.exp(-((u / 0.14) ** 2)) + Math.exp(-(((1 - u) / 0.16) ** 2))) * 0.56;
    const ao =
      1 -
      0.14 * Math.exp(-(((u - 0.32) / 0.03) ** 2)) -
      0.14 * Math.exp(-(((u - 0.68) / 0.03) ** 2));
    return { x, y: t.y, z: t.z, mat: 0, char: Math.min(1, keelChar + endChar), ao };
  });

  b.addTube(
    [
      { p: [0.8, 0.04, 0], rx: 0.2, ry: 0.18, mat: 0, char: 0.4, ao: 0.88 },
      { p: [0.95, 0.07, 0], rx: 0.13, ry: 0.14, mat: 0, char: 0.68, ao: 0.96 },
      { p: [1.05, 0.12, 0], rx: 0.065, ry: 0.07, mat: 0, char: 0.88, ao: 1.0 },
      { p: [1.09, 0.14, 0], rx: 0.015, ry: 0.015, mat: 0, char: 0.96, ao: 1.0 },
    ],
    16,
  );
  b.addTube(
    [
      { p: [-0.84, 0.02, 0], rx: 0.22, ry: 0.21, mat: 0, char: 0.48, ao: 0.88 },
      { p: [-0.96, 0.01, 0], rx: 0.14, ry: 0.14, mat: 0, char: 0.74, ao: 0.94 },
      { p: [-1.03, 0.01, 0], rx: 0.065, ry: 0.065, mat: 0, char: 0.88, ao: 0.8 },
    ],
    16,
  );

  for (const s of [-1, 1]) {
    b.addTube(
      [
        { p: [0.0, -0.07, s * 0.32], rx: 0.23, ry: 0.21, mat: 0, char: 0.18, ao: 0.72 },
        { p: [0.22, -0.25, s * 0.48], rx: 0.28, ry: 0.24, mat: 0, char: 0.34, ao: 0.9 },
        { p: [0.48, -0.37, s * 0.49], rx: 0.24, ry: 0.2, mat: 0, char: 0.46, ao: 0.96 },
        { p: [0.72, -0.35, s * 0.38], rx: 0.17, ry: 0.15, mat: 0, char: 0.58, ao: 0.98 },
        { p: [0.92, -0.27, s * 0.26], rx: 0.11, ry: 0.105, mat: 0, char: 0.78, ao: 0.98 },
        { p: [1.05, -0.22, s * 0.19], rx: 0.068, ry: 0.068, mat: 0, char: 0.92, ao: 0.96 },
        { p: [1.11, -0.2, s * 0.16], rx: 0.088, ry: 0.08, mat: 3, char: 0.42, ao: 0.98 },
        { p: [1.15, -0.19, s * 0.15], rx: 0.028, ry: 0.028, mat: 3, char: 0.3, ao: 1.0 },
      ],
      20,
    );
    b.addTube(
      [
        { p: [-0.62, 0.14, s * 0.32], rx: 0.14, ry: 0.11, mat: 0, char: 0.32, ao: 0.72 },
        { p: [-0.34, 0.07, s * 0.55], rx: 0.17, ry: 0.12, mat: 0, char: 0.48, ao: 0.92 },
        { p: [-0.08, -0.07, s * 0.6], rx: 0.14, ry: 0.1, mat: 0, char: 0.66, ao: 0.96 },
        { p: [-0.26, -0.18, s * 0.56], rx: 0.12, ry: 0.09, mat: 0, char: 0.74, ao: 0.95 },
        { p: [-0.54, -0.17, s * 0.46], rx: 0.1, ry: 0.075, mat: 0, char: 0.84, ao: 0.94 },
        { p: [-0.74, -0.08, s * 0.32], rx: 0.055, ry: 0.042, mat: 0, char: 0.94, ao: 0.92 },
        { p: [-0.8, -0.04, s * 0.25], rx: 0.015, ry: 0.015, mat: 0, char: 0.98, ao: 0.9 },
      ],
      16,
    );
  }

  for (const uTie of [0.32, 0.68]) {
    const xTie = -0.96 + uTie * 1.92;
    b.addTwineLoop(
      xTie,
      (th) => {
        const t = torsoAt(uTie, th);
        return { y: t.y + Math.sin(th) * 0.01, z: t.z + Math.cos(th) * 0.01 };
      },
      0.016,
      44,
    );
  }

  b.addSpitForks(-1.2, 1.18, 0.18);
  return b.finish();
}

function buildBellyMesh(): MeshData {
  const b = createBuilder();
  const halfLen = 0.96;
  const ties = [-0.63, -0.21, 0.21, 0.63];

  function bellyProfile(x: number, th: number) {
    let cinch = 0;
    let ao = 1;
    for (const tx of ties) {
      const d = (x - tx) / 0.042;
      const g = Math.exp(-d * d);
      cinch -= 0.02 * g;
      ao -= 0.22 * g;
    }
    const uEnd = Math.abs(x) / halfLen;
    const endTaper = uEnd > 0.86 ? 1 - 0.1 * ((uEnd - 0.86) / 0.14) ** 2 : 1;
    const pillow = 0.008 * Math.cos(((x - 0.21) * Math.PI) / 0.21);
    const seam =
      0.018 * Math.exp(-((Math.sin(th - 0.85) / 0.26) ** 2)) * (Math.cos(th - 0.85) > 0 ? 1 : 0);
    const organic = 0.012 * Math.sin(th * 2 + x * 2.1) + 0.009 * Math.cos(th * 3 - x * 3.4);
    const r = (0.5 + pillow + cinch + seam + organic) * endTaper;
    return { r, ao: Math.max(0.7, ao) };
  }

  b.addGrid(64, 48, true, (u, v) => {
    const x = -halfLen + u * (halfLen * 2);
    const th = v * Math.PI * 2;
    const { r, ao } = bellyProfile(x, th);
    const ridgeChar = 0.28 + 0.22 * Math.sin(th * 2 + x * 1.8);
    return {
      x,
      y: Math.sin(th) * r,
      z: Math.cos(th) * r,
      mat: 2,
      char: Math.max(0, ridgeChar),
      ao,
    };
  });

  for (const side of [-1, 1]) {
    b.addGrid(14, 48, true, (u, v) => {
      const radFrac = 0.06 + u * 0.94;
      const th = v * Math.PI * 2 * (side < 0 ? 1 : -1);
      const { r: outerR } = bellyProfile(side * halfLen, th);
      const r = outerR * radFrac;
      const dome = side * (halfLen + 0.045 * (1 - radFrac * radFrac));
      return {
        x: dome,
        y: Math.sin(th) * r,
        z: Math.cos(th) * r,
        mat: 5,
        char: radFrac > 0.88 ? 0.5 : 0,
        ao: 0.88 + 0.12 * radFrac,
      };
    });
  }

  for (const tx of ties) {
    b.addTwineLoop(
      tx,
      (th) => {
        const { r } = bellyProfile(tx, th);
        const rr = r + 0.008;
        return { y: Math.sin(th) * rr, z: Math.cos(th) * rr };
      },
      0.015,
      44,
    );
  }

  b.addSpitForks(-1.16, 1.16, 0.22);
  return b.finish();
}

const VS = `
  attribute vec3 aPos;
  attribute vec3 aNor;
  attribute vec3 aAttr;
  uniform float uAngle;
  uniform vec3 uCam;
  uniform float uAspect;
  uniform float uScale;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vNor;
  varying vec3 vAttr;
  void main() {
    float c = cos(uAngle), s = sin(uAngle);
    vec3 p = vec3(aPos.x, aPos.y * c - aPos.z * s, aPos.y * s + aPos.z * c);
    vec3 n = vec3(aNor.x, aNor.y * c - aNor.z * s, aNor.y * s + aNor.z * c);
    vLocal = aPos;
    vWorld = p;
    vNor = normalize(n);
    vAttr = aAttr;
    vec3 fwd = normalize(-uCam);
    vec3 right = normalize(cross(fwd, vec3(0.0, 1.0, 0.0)));
    vec3 up = cross(right, fwd);
    vec3 rel = p - uCam;
    vec3 view = vec3(dot(rel, right), dot(rel, up), dot(rel, fwd));
    gl_Position = vec4(view.x * uScale / uAspect, view.y * uScale, (view.z - 4.5) * 0.15, view.z);
  }
`;

const FS = `
  precision highp float;
  varying vec3 vLocal;
  varying vec3 vWorld;
  varying vec3 vNor;
  varying vec3 vAttr;
  uniform vec3 uCam;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
          mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
          mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z
    );
  }
  float fbm(vec3 p) {
    float v = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }
  float blister(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    float d1 = 8.0;
    for (int x = -1; x <= 1; x++)
      for (int y = -1; y <= 1; y++)
        for (int z = -1; z <= 1; z++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 o = vec3(hash(i + g), hash(i + g + 31.7), hash(i + g + 67.3));
          vec3 r = g + o * 0.78 - f;
          d1 = min(d1, dot(r, r));
        }
    return 1.0 - smoothstep(0.02, 0.62, d1);
  }

  void main() {
    float mat = vAttr.x;
    float charMask = vAttr.y;
    float ao = vAttr.z;
    vec3 N = normalize(vNor);
    vec3 V = normalize(uCam - vWorld);

    vec3 col = vec3(0.45, 0.20, 0.06);
    float specPow = 32.0;
    float specStr = 0.42;
    float sssStr = 0.16;

    if (mat < 0.5) {
      float n1 = fbm(vLocal * 3.8);
      float n2 = fbm(vLocal * 9.5 + 3.1);
      float mottlePatch = fbm(vLocal * 2.4 + vec3(2.1, 4.7, 1.3));
      float pore = noise(vLocal * 36.0);
      vec3 bump = vec3(
        fbm(vLocal * 10.0 + vec3(0.07, 0.0, 0.0)) - fbm(vLocal * 10.0 - vec3(0.07, 0.0, 0.0)),
        fbm(vLocal * 10.0 + vec3(0.0, 0.07, 0.0)) - fbm(vLocal * 10.0 - vec3(0.0, 0.07, 0.0)),
        fbm(vLocal * 10.0 + vec3(0.0, 0.0, 0.07)) - fbm(vLocal * 10.0 - vec3(0.0, 0.0, 0.07))
      );
      N = normalize(N + bump * 0.26);
      vec3 amberGlaze = vec3(0.58, 0.27, 0.075);
      vec3 mahogany   = vec3(0.34, 0.125, 0.028);
      vec3 deepChar   = vec3(0.09, 0.032, 0.008);
      col = mix(mahogany, amberGlaze, smoothstep(0.26, 0.74, n1 * 0.65 + n2 * 0.35));
      float smoke = smoothstep(0.50, 0.78, mottlePatch) * 0.65;
      float charAmt = clamp(charMask * 0.74 + smoke + smoothstep(0.66, 0.88, n2) * 0.42, 0.0, 1.0);
      col = mix(col, deepChar, charAmt * 0.78);
      col *= 0.90 + 0.16 * pore;
      specPow = 40.0; specStr = 0.54; sssStr = 0.18;
    } else if (mat < 1.5) {
      float twist = 0.5 + 0.5 * sin((vLocal.y * 42.0 + vLocal.z * 42.0) + vLocal.x * 95.0);
      col = mix(vec3(0.62, 0.53, 0.39), vec3(0.84, 0.77, 0.63), twist * 0.7 + 0.3);
      specPow = 8.0; specStr = 0.05; sssStr = 0.03;
    } else if (mat < 2.5) {
      vec3 bp = vLocal * 15.5;
      float b1 = blister(bp);
      float b2 = blister(vLocal * 28.0 + 4.3);
      float m = fbm(vLocal * 3.2 + vec3(5.2, 1.4, 2.7));
      float m2 = fbm(vLocal * 9.0 + 7.1);
      float eps = 0.05;
      float hx = blister(bp + vec3(eps, 0.0, 0.0)) - blister(bp - vec3(eps, 0.0, 0.0));
      float hy = blister(bp + vec3(0.0, eps, 0.0)) - blister(bp - vec3(0.0, eps, 0.0));
      float hz = blister(bp + vec3(0.0, 0.0, eps)) - blister(bp - vec3(0.0, 0.0, eps));
      N = normalize(N + vec3(hx, hy, hz) * 0.88);
      vec3 roastBronze = vec3(0.56, 0.25, 0.065);
      vec3 mahogany    = vec3(0.32, 0.11, 0.024);
      vec3 crispGold   = vec3(0.70, 0.38, 0.11);
      vec3 charBlotch  = vec3(0.095, 0.030, 0.008);
      col = mix(mahogany, roastBronze, smoothstep(0.24, 0.74, m));
      col = mix(col, crispGold, b1 * 0.38 + b2 * 0.22);
      float blotch = smoothstep(0.54, 0.82, m * 0.65 + m2 * 0.35) * (0.55 + 0.45 * charMask);
      col = mix(col, charBlotch, blotch * 0.82);
      specPow = 48.0; specStr = 0.58; sssStr = 0.16;
    } else if (mat < 3.5) {
      float n = fbm(vLocal * 14.0);
      col = mix(vec3(0.54, 0.36, 0.20), vec3(0.76, 0.64, 0.46), n);
      col = mix(col, vec3(0.20, 0.08, 0.03), charMask * 0.55);
      specPow = 16.0; specStr = 0.18; sssStr = 0.05;
    } else if (mat < 4.5) {
      float brush = 0.5 + 0.5 * noise(vec3(vLocal.x * 4.0, vLocal.y * 45.0, vLocal.z * 45.0));
      col = mix(vec3(0.46, 0.50, 0.54), vec3(0.82, 0.86, 0.90), brush);
      specPow = 64.0; specStr = 0.90; sssStr = 0.0;
    } else {
      float r = length(vLocal.yz) / 0.49;
      float th = atan(vLocal.y, vLocal.z);
      float n = fbm(vLocal * 16.0);
      float spiral = sin(r * 18.0 - th * 2.0 + n * 1.2);
      vec3 roastMeat = vec3(0.52, 0.26, 0.15);
      vec3 darkMeat  = vec3(0.32, 0.14, 0.07);
      vec3 creamFat  = vec3(0.82, 0.70, 0.52);
      col = mix(mix(darkMeat, roastMeat, n), creamFat, smoothstep(0.10, 0.60, spiral) * 0.78);
      float herbCore = 1.0 - smoothstep(0.24, 0.44, r);
      float herbTex = noise(vLocal * 28.0);
      vec3 herbs = mix(vec3(0.14, 0.34, 0.09), vec3(0.44, 0.60, 0.20), herbTex);
      herbs = mix(herbs, vec3(0.82, 0.74, 0.52), smoothstep(0.72, 0.88, noise(vLocal * 36.0 + 5.0)));
      col = mix(col, herbs, herbCore * 0.94);
      col = mix(col, vec3(0.40, 0.15, 0.04), smoothstep(0.84, 0.96, r));
      specPow = 22.0; specStr = 0.26; sssStr = 0.10;
    }

    vec3 Lkey  = normalize(vec3(-0.22, 0.74, 0.64));
    vec3 Lcoal = normalize(vec3(0.0, -0.94, 0.34));
    vec3 Lrim  = normalize(vec3(0.42, 0.48, -0.62));
    float ndl = dot(N, Lkey);
    float diffKey = max(0.0, ndl);
    float wrap = max(0.0, (ndl + 0.36) / 1.36);
    vec3 sss = vec3(0.62, 0.18, 0.03) * pow(wrap * (1.0 - diffKey), 1.5) * sssStr;
    float coalFace = max(0.0, dot(N, Lcoal));
    vec3 coalGlow = vec3(1.0, 0.30, 0.05) * pow(coalFace, 1.45) * 0.52;
    float rimFace = max(0.0, dot(N, Lrim)) * pow(1.0 - max(0.0, dot(N, V)), 2.0);
    vec3 rimLight = vec3(0.70, 0.64, 0.58) * rimFace * 0.34;
    vec3 Hkey = normalize(Lkey + V);
    float spSharp = pow(max(0.0, dot(N, Hkey)), specPow);
    float spBroad = pow(max(0.0, dot(N, Hkey)), 10.0) * 0.18;
    vec3 Hcoal = normalize(Lcoal + V);
    float spCoal = pow(max(0.0, dot(N, Hcoal)), 20.0) * 0.22;

    vec3 ambient = col * vec3(0.20, 0.14, 0.10);
    vec3 lit = ambient
      + col * vec3(1.02, 0.94, 0.85) * diffKey * 0.94
      + sss
      + col * coalGlow + coalGlow * 0.10
      + rimLight
      + vec3(1.0, 0.93, 0.84) * (spSharp + spBroad) * specStr
      + vec3(1.0, 0.42, 0.10) * spCoal * specStr;

    lit *= ao;
    lit = lit / (lit + vec3(0.55)) * 1.48;
    gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
  }
`;

function initWebGL() {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  let gl: WebGLRenderingContext | null = null;
  try {
    gl = c.getContext("webgl", {
      alpha: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
    });
  } catch {
    return null;
  }
  if (!gl) return null;

  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return null;
    return sh;
  };
  const vs = compile(gl.VERTEX_SHADER, VS);
  const fs = compile(gl.FRAGMENT_SHADER, FS);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;

  const upload = (mesh: MeshData) => {
    const buf = (data: BufferSource, target: number) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, data, gl.STATIC_DRAW);
      return b;
    };
    return {
      pos: buf(mesh.pos, gl.ARRAY_BUFFER),
      nor: buf(mesh.nor, gl.ARRAY_BUFFER),
      attr: buf(mesh.attr, gl.ARRAY_BUFFER),
      idx: buf(mesh.idx, gl.ELEMENT_ARRAY_BUFFER),
      count: mesh.idx.length,
    };
  };

  const chicken = upload(buildChickenMesh());
  const belly = upload(buildBellyMesh());
  const loc = {
    aPos: gl.getAttribLocation(prog, "aPos"),
    aNor: gl.getAttribLocation(prog, "aNor"),
    aAttr: gl.getAttribLocation(prog, "aAttr"),
    uAngle: gl.getUniformLocation(prog, "uAngle"),
    uCam: gl.getUniformLocation(prog, "uCam"),
    uAspect: gl.getUniformLocation(prog, "uAspect"),
    uScale: gl.getUniformLocation(prog, "uScale"),
  };

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.clearColor(0, 0, 0, 0);

  const drawMesh = (
    gpu: ReturnType<typeof upload>,
    bay: { cx: number; cy: number; w: number; h: number },
    rad: number,
    cam: Vec3,
    scale: number,
  ) => {
    gl.viewport(Math.round(bay.cx - bay.w / 2), Math.round(H - bay.cy - bay.h / 2), bay.w, bay.h);
    gl.uniform1f(loc.uAngle, rad);
    gl.uniform3f(loc.uCam, cam[0], cam[1], cam[2]);
    gl.uniform1f(loc.uAspect, bay.w / bay.h);
    gl.uniform1f(loc.uScale, scale);

    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.pos);
    gl.enableVertexAttribArray(loc.aPos);
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.nor);
    gl.enableVertexAttribArray(loc.aNor);
    gl.vertexAttribPointer(loc.aNor, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.attr);
    gl.enableVertexAttribArray(loc.aAttr);
    gl.vertexAttribPointer(loc.aAttr, 3, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gpu.idx);
    gl.drawElements(gl.TRIANGLES, gpu.count, gl.UNSIGNED_SHORT, 0);
  };

  return {
    canvas: c,
    render(rad: number) {
      gl.viewport(0, 0, W, H);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      // biome-ignore lint/correctness/useHookAtTopLevel: WebGL API for selecting the shader program.
      gl.useProgram(prog);
      drawMesh(chicken, BAY.chicken, rad, [0.46, 0.28, 4.75], 3.12);
      drawMesh(belly, BAY.belly, rad, [-1.18, 0.28, 4.65], 3.36);
    },
    dispose() {
      gl.deleteBuffer(chicken.pos);
      gl.deleteBuffer(chicken.nor);
      gl.deleteBuffer(chicken.attr);
      gl.deleteBuffer(chicken.idx);
      gl.deleteBuffer(belly.pos);
      gl.deleteBuffer(belly.nor);
      gl.deleteBuffer(belly.attr);
      gl.deleteBuffer(belly.idx);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

function drawFallbackRoasts(ctx: CanvasRenderingContext2D, rad: number) {
  const c = Math.cos(rad);
  ctx.save();
  ctx.translate(BAY.chicken.cx, BAY.chicken.cy);
  const cg = ctx.createLinearGradient(0, -48, 0, 48);
  cg.addColorStop(0, "#9f4a16");
  cg.addColorStop(0.45, "#682508");
  cg.addColorStop(0.82, "#351003");
  cg.addColorStop(1, "#9c360c");
  ctx.fillStyle = cg;
  ctx.beginPath();
  ctx.ellipse(-4, -c * 4, 62, 38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#521a05";
  ctx.beginPath();
  ctx.ellipse(42, c * 26, 28, 12, c * 0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d8c5a0";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(-22, -37);
  ctx.lineTo(-22, 37);
  ctx.moveTo(22, -35);
  ctx.lineTo(22, 35);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(BAY.belly.cx, BAY.belly.cy);
  const bg = ctx.createLinearGradient(0, -40, 0, 40);
  bg.addColorStop(0, "#a64d16");
  bg.addColorStop(0.48, "#662308");
  bg.addColorStop(0.84, "#341003");
  bg.addColorStop(1, "#a0370c");
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(-68, -36, 136, 72, 22);
  ctx.fill();
  ctx.fillStyle = "#9a5f3c";
  ctx.beginPath();
  ctx.ellipse(-64, 0, 14, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#3f6a20";
  ctx.beginPath();
  ctx.ellipse(-64, 0, 5, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#d8c5a0";
  ctx.lineWidth = 2.5;
  for (const tx of [-44, -15, 15, 44]) {
    ctx.beginPath();
    ctx.moveTo(tx, -35);
    ctx.lineTo(tx, 35);
    ctx.stroke();
  }
  ctx.restore();
}

export type FarmRotisserieRenderer = {
  paint: (angle: number) => void;
  dispose: () => void;
};

export function createFarmRotisserieRenderer(
  canvas: HTMLCanvasElement,
  sheet: HTMLImageElement,
  machineRoot: HTMLElement | null,
): FarmRotisserieRenderer {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  const gl = initWebGL();
  const pigLayer = document.createElement("canvas");
  pigLayer.width = 600;
  pigLayer.height = 252;
  const pigCtx = pigLayer.getContext("2d");

  const sprockets = machineRoot
    ? Array.from(machineRoot.querySelectorAll<SVGElement>("[data-sprocket]"))
    : [];
  const chainFront = machineRoot?.querySelector<SVGElement>('[data-chain="front"]');
  const chainBack = machineRoot?.querySelector<SVGElement>('[data-chain="back"]');

  function syncMachine(angle: number) {
    const a = ((angle % 360) + 360) % 360;
    for (const el of sprockets) {
      const cx = el.dataset.cx ?? "76";
      const cy = el.dataset.cy ?? "236";
      el.setAttribute("transform", `rotate(${a.toFixed(2)} ${cx} ${cy})`);
    }
    const offset = (a / 360) * (CHAIN_PITCH * 12);
    chainFront?.setAttribute("stroke-dashoffset", (-offset).toFixed(2));
    chainBack?.setAttribute("stroke-dashoffset", offset.toFixed(2));
  }

  function paint(angle: number) {
    const a = ((angle % 360) + 360) % 360;
    syncMachine(a);
    if (!ctx) return;
    const rad = (a * Math.PI) / 180;
    ctx.clearRect(0, 0, W, H);

    // Continuous brushed stainless spit shaft
    const shimmer = 0.08 * Math.sin((a * Math.PI) / 45);
    const g = ctx.createLinearGradient(0, SHAFT_Y - 5, 0, SHAFT_Y + 5);
    g.addColorStop(0, "#444b52");
    g.addColorStop(0.28 + shimmer, "#eef3f7");
    g.addColorStop(0.55, "#9ea7b0");
    g.addColorStop(0.84, "#363b40");
    g.addColorStop(1, "#a95524");
    ctx.fillStyle = g;
    ctx.fillRect(74, SHAFT_Y - 4.2, 812, 8.4);

    for (const cx of [306, 652]) {
      const cg = ctx.createLinearGradient(0, SHAFT_Y - 7.5, 0, SHAFT_Y + 7.5);
      cg.addColorStop(0, "#505860");
      cg.addColorStop(0.35, "#f2f6fa");
      cg.addColorStop(0.75, "#464d54");
      cg.addColorStop(1, "#8c441e");
      ctx.fillStyle = cg;
      ctx.fillRect(cx - 4.5, SHAFT_Y - 7.5, 9, 15);
    }

    // Center Whole Lechon (60-view turn sheet, leveled onto shaft)
    if (pigCtx && sheet.complete && sheet.naturalWidth > 0) {
      const tile = a / 6;
      const i0 = Math.floor(tile);
      const i1 = (i0 + 1) % 60;
      const frac = tile - i0;
      pigCtx.clearRect(0, 0, 600, 252);
      pigCtx.globalAlpha = 1;
      pigCtx.drawImage(sheet, (i0 % 6) * 600, Math.floor(i0 / 6) * 252, 600, 252, 0, 0, 600, 252);
      if (frac > 0.001) {
        pigCtx.globalAlpha = frac;
        pigCtx.drawImage(sheet, (i1 % 6) * 600, Math.floor(i1 / 6) * 252, 600, 252, 0, 0, 600, 252);
        pigCtx.globalAlpha = 1;
      }
      ctx.save();
      ctx.translate(BAY.lechon.cx, BAY.lechon.cy);
      ctx.rotate(BAY.lechon.tilt);
      ctx.beginPath();
      ctx.rect(
        -BAY.lechon.w * 0.445,
        -BAY.lechon.h * 0.54,
        BAY.lechon.w * 0.89,
        BAY.lechon.h * 1.08,
      );
      ctx.clip();
      ctx.drawImage(pigLayer, -BAY.lechon.w / 2, -BAY.lechon.h / 2, BAY.lechon.w, BAY.lechon.h);
      ctx.restore();
    }

    // Flanking 3D Lechon Manok (left) & Lechon Belly (right)
    if (gl) {
      gl.render(rad);
      ctx.drawImage(gl.canvas, 0, 0, W, H);
    } else {
      drawFallbackRoasts(ctx, rad);
    }
  }

  return {
    paint,
    dispose() {
      gl?.dispose();
    },
  };
}
