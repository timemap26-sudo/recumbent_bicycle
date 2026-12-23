// 3D 道路、躺車與風景。車子永遠往 -Z 直線前進。
import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, InstancedMesh, Object3D, Color, Vector3, Fog,
  HemisphereLight, DirectionalLight, MeshLambertMaterial, MeshBasicMaterial, SpriteMaterial, Sprite, CanvasTexture,
  RepeatWrapping, SRGBColorSpace, PlaneGeometry, BoxGeometry, CylinderGeometry, ConeGeometry, SphereGeometry,
  IcosahedronGeometry, TorusGeometry, BackSide, DoubleSide, mergeGeometries,
} from '../vendor/three.js';

const ZONE_LEN = 350, SLOT = 7, SLOTS = 40, BACK = 4; // 每個風景區長度、路邊物件間距與數量
const ZONES = [
  { sky: '#8fd0ea', haze: '#fbe6c4', left: '#8fbf5a', right: '#9ac765', kind: 'tree', leaf: ['#4f8f3a', '#6aa544', '#3f7d3c'] },
  { sky: '#a9cdf0', haze: '#ffe3e6', left: '#a5c977', right: '#9cc56f', kind: 'tree', leaf: ['#f6a9c0', '#f28fb0', '#ffc9d6'] },
  { sky: '#5fc3e4', haze: '#dff5f2', left: '#e6cf94', right: '#2f9fc0', kind: 'palm', leaf: ['#3e9a52', '#57ad4f', '#2f8a58'] },
  { sky: '#5c6fa8', haze: '#ffb287', left: '#6f7d74', right: '#76847a', kind: 'city', leaf: ['#e9dcc6', '#c9786a', '#8fa3b5', '#d9b36c'] },
];
const LANES = [-4.125, -1.375, 1.375, 4.125]; // 四個車道的中線,一人一道
const hash = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
const lambert = (color, extra) => new MeshLambertMaterial({ color, ...extra });

function canvasTexture(w, h, paint) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h });
  paint(c.getContext('2d'), w, h);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function label(text, bg, fg, scale) {
  const map = canvasTexture(384, 96, (c, w, h) => {
    c.font = '700 54px ui-rounded, "PingFang TC", "Noto Sans CJK TC", sans-serif';
    const tw = Math.min(w - 40, c.measureText(text).width);
    c.fillStyle = bg; c.beginPath(); c.roundRect((w - tw) / 2 - 20, 8, tw + 40, h - 16, 40); c.fill();
    c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 3, w - 40);
  });
  const s = new Sprite(new SpriteMaterial({ map, transparent: true, depthWrite: false }));
  s.scale.set(scale * 4, scale, 1);
  return s;
}

// ---------- 躺車 ----------
const UP = new Vector3(0, 1, 0), tmp = new Vector3();
function between(mesh, a, b) {
  tmp.subVectors(b, a);
  const len = tmp.length();
  mesh.position.copy(a).addScaledVector(tmp, 0.5);
  mesh.scale.set(1, len, 1);
  mesh.quaternion.setFromUnitVectors(UP, tmp.divideScalar(len));
}
const V = (x, y, z) => new Vector3(x, y, z);

class Trike {
  constructor(color, name) {
    this.group = new Group();
    const paint = lambert(color), dark = lambert('#20262e'), metal = lambert('#c8d0d6'), skin = lambert('#e8b48c'), pants = lambert('#27364a');
    const add = (geo, mat, parent = this.group) => { const m = new Mesh(geo, mat); m.castShadow = true; parent.add(m); return m; };
    const tube = (a, b, r, mat) => { const m = add(new CylinderGeometry(r, r, 1, 10), mat); between(m, a, b); return m; };
    const ball = (p, r, mat) => { const m = add(new SphereGeometry(r, 16, 12), mat); m.position.copy(p); return m; };

    this.wheels = [[0.95, 0.34], [-0.55, 0.25]].map(([z, r]) => {
      const w = new Group(); w.position.set(0, r, z); w.userData.r = r;
      add(new TorusGeometry(r - 0.025, 0.028, 8, 28).rotateY(Math.PI / 2), dark, w);
      for (let i = 0; i < 5; i++) add(new CylinderGeometry(0.006, 0.006, (r - 0.04) * 2, 4).rotateX(i * Math.PI / 5), metal, w);
      add(new CylinderGeometry(0.035, 0.035, 0.1, 10).rotateZ(Math.PI / 2), metal, w);
      this.group.add(w); return w;
    });
    // 車架:主樑、後叉、前叉、椅背
    tube(V(0, 0.66, -1.12), V(0, 0.44, -0.35), 0.035, paint);
    tube(V(0, 0.44, -0.35), V(0, 0.38, 0.35), 0.038, paint);
    for (const s of [-1, 1]) {
      tube(V(0, 0.38, 0.35), V(s * 0.06, 0.34, 0.95), 0.018, paint);
      tube(V(s * 0.05, 0.62, 0.62), V(s * 0.06, 0.34, 0.95), 0.014, paint);
      tube(V(s * 0.05, 0.5, -0.5), V(s * 0.05, 0.25, -0.55), 0.016, metal);
    }
    const seat = add(new BoxGeometry(0.36, 0.05, 0.36), dark); seat.position.set(0, 0.44, 0.12);
    const back = add(new BoxGeometry(0.36, 0.05, 0.86), dark); back.position.set(0, 0.7, 0.55); back.rotation.x = -0.72;
    // 騎士
    const hip = V(0, 0.56, 0.18), neck = V(0, 1.02, 0.68);
    const torso = add(new CylinderGeometry(0.17, 0.15, 1, 14), paint); between(torso, hip, neck); torso.scale.x = 1.15; torso.scale.z = 0.8;
    ball(V(0, 0.57, 0.16), 0.165, pants);
    ball(V(0, 1.2, 0.72), 0.12, skin);
    const helmet = ball(V(0, 1.245, 0.745), 0.145, paint); helmet.scale.set(0.95, 0.85, 1.15);
    const stripe = ball(V(0, 1.255, 0.745), 0.146, lambert('#fff')); stripe.scale.set(0.25, 0.88, 1.17);
    for (const s of [-1, 1]) {
      const sh = V(s * 0.21, 0.98, 0.6), el = V(s * 0.3, 0.72, 0.34), ha = V(s * 0.2, 0.8, 0.02);
      tube(sh, el, 0.05, paint); tube(el, ha, 0.038, skin); ball(el, 0.045, paint); ball(ha, 0.05, dark);
    }
    tube(V(-0.24, 0.8, 0), V(0.24, 0.8, 0), 0.016, metal); tube(V(0, 0.44, -0.4), V(0, 0.8, 0), 0.018, metal);
    // 踏板與腿(每幀用 IK 更新)
    this.bb = V(0, 0.66, -1.12);
    const ring = add(new CylinderGeometry(0.1, 0.1, 0.012, 24).rotateZ(Math.PI / 2), metal); ring.position.copy(this.bb).setX(0.05);
    const limb = (r1, r2, mat) => add(new CylinderGeometry(r1, r2, 1, 10), mat);
    this.legs = [-1, 1].map((s) => ({
      s, arm: limb(0.014, 0.014, metal), thigh: limb(0.065, 0.085, pants), shin: limb(0.042, 0.06, skin),
      knee: ball(V(0, 0, 0), 0.066, pants), shoe: add(new BoxGeometry(0.1, 0.25, 0.09), lambert('#fff')),
    }));
    // 躺車的安全旗
    tube(V(0.12, 0.5, 0.95), V(0.12, 2.05, 1.0), 0.008, metal);
    this.flag = add(new PlaneGeometry(0.42, 0.26).translate(0.21, 0, 0).rotateY(-Math.PI / 2), lambert('#ffc629', { side: DoubleSide }));
    this.flag.position.set(0.12, 1.9, 1.0);
    if (name) { this.tag = label(name, 'rgba(18,38,58,.82)', '#fff', 0.42); this.tag.position.set(0, 2.45, 0.6); this.group.add(this.tag); }
  }
  update(rider, t) {
    this.group.position.z = -rider.d;
    this.group.visible = !rider.left;
    for (const w of this.wheels) w.rotation.x = -(rider.d / w.userData.r) % (Math.PI * 2);
    this.flag.rotation.y = Math.sin(t * (5 + rider.v)) * 0.25;
    this.group.position.y = rider.v > 0.5 ? Math.sin(rider.d * 2.1) * 0.006 : 0;
    const TH = 0.7, SH = 0.72;
    for (const l of this.legs) {
      const a = rider.crank + (l.s > 0 ? Math.PI : 0), x = l.s * 0.11;
      const hub = V(x * 0.8, this.bb.y, this.bb.z);
      const foot = V(x, this.bb.y + Math.cos(a) * 0.16, this.bb.z - Math.sin(a) * 0.16);
      const hip = V(x, 0.6, 0.14), dir = foot.clone().sub(hip), D = Math.min(dir.length(), TH + SH - 0.005);
      dir.normalize();
      const along = (TH * TH - SH * SH + D * D) / (2 * D), up = Math.sqrt(Math.max(0, TH * TH - along * along));
      const knee = hip.clone().addScaledVector(dir, along).add(V(0, -dir.z, dir.y).multiplyScalar(up)); // 膝蓋朝上
      between(l.arm, hub, foot); between(l.thigh, hip, knee); between(l.shin, knee, foot); l.knee.position.copy(knee);
      l.shoe.position.copy(foot).add(V(0, 0.05, -0.05)); l.shoe.rotation.x = 0.15;
    }
  }
  dispose() {
    this.group.traverse((o) => { o.geometry?.dispose?.(); o.material?.map?.dispose(); o.material?.dispose?.(); });
    this.group.removeFromParent();
  }
}

// ---------- 風景 ----------
class Scenery {
  constructor(scene) {
    this.root = new Group(); scene.add(this.root);
    const palmLeaf = () => mergeGeometries(Array.from({ length: 7 }, (_, i) =>
      new ConeGeometry(0.42, 2.6, 4).scale(1, 1, 0.18).translate(0, 1.3, 0).rotateX(1.85).rotateY(i * Math.PI * 2 / 7)));
    const crown = mergeGeometries([[0, 0, 0, 1.5], [0.95, -0.35, 0.3, 1], [-0.85, -0.25, -0.4, 1.1], [0.1, 0.8, -0.2, 1]].map(([x, y, z, r]) => new IcosahedronGeometry(r, 1).translate(x, y, z)));
    const facade = canvasTexture(64, 128, (c) => {
      c.fillStyle = '#fff'; c.fillRect(0, 0, 64, 128);
      for (let y = 8; y < 120; y += 16) for (let x = 7; x < 60; x += 14) { c.fillStyle = hash(x * 7 + y) > 0.45 ? '#5b6b85' : '#ffe39a'; c.fillRect(x, y, 8, 9); }
    });
    const N = SLOTS * 2 * 2;
    const inst = (geo, mat, n = N) => {
      const m = new InstancedMesh(geo, mat, n); m.frustumCulled = false; m.castShadow = true; this.root.add(m); return m;
    };
    const flat = { flatShading: true };
    this.parts = {
      trunk: inst(new CylinderGeometry(0.16, 0.26, 1, 7).translate(0, 0.5, 0), lambert('#8a6246', flat)),
      crown: inst(crown, lambert('#fff', flat)),
      palm: inst(palmLeaf(), lambert('#fff', flat)),
      house: inst(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), lambert('#fff', { map: facade })),
      bush: inst(new IcosahedronGeometry(0.6, 1).scale(1.3, 0.8, 1.1), lambert('#fff', flat)),
      post: inst(new BoxGeometry(0.12, 0.9, 0.12).translate(0, 0.45, 0), lambert('#fff')),
      cap: inst(new BoxGeometry(0.13, 0.16, 0.13).translate(0, 0.76, 0), lambert('#ff5a36')),
    };
    this.base = null; this.o = new Object3D(); this.c = new Color();
  }
  put(part, x, y, z, sx, sy, sz, ry, color) {
    const m = this.parts[part], i = m.count++;
    this.o.position.set(x, y, z); this.o.scale.set(sx, sy, sz); this.o.rotation.set(0, ry, 0); this.o.updateMatrix();
    m.setMatrixAt(i, this.o.matrix); m.setColorAt(i, this.c.set(color));
  }
  update(d) {
    const base = Math.floor(d / SLOT);
    if (base === this.base) return;
    this.base = base;
    for (const m of Object.values(this.parts)) m.count = 0;
    for (let s = base - BACK; s < base - BACK + SLOTS; s++) {
      for (const side of [-1, 1]) {
        const h = (k) => hash(s * 13 + side * 5 + k * 31), z = -s * SLOT;
        this.put('post', side * 6.6, 0, z, 1, 1, 1, 0, '#fff'); this.put('cap', side * 6.6, 0, z, 1, 1, 1, 0, '#fff');
        const zone = ZONES[Math.floor(Math.max(0, s * SLOT + (h(9) - 0.5) * 60) / ZONE_LEN) % ZONES.length];
        const leaf = zone.leaf[Math.floor(h(1) * zone.leaf.length)], zz = z + h(2) * SLOT;
        const sea = zone.kind === 'palm' && side > 0;
        if (zone.kind === 'city') {
          const w = 6 + h(3) * 3, tall = 7 + h(4) ** 2 * 24;
          this.put('house', side * (15 + h(5) * 3 + w / 2), 0, z, w, tall, 6.2, 0, leaf);
          if (h(6) > 0.5) { this.put('trunk', side * 9, 0, zz, 0.6, 1.8, 0.6, 0, '#fff'); this.put('crown', side * 9, 2.4, zz, 0.7, 0.8, 0.7, h(7) * 6, '#5d8f58'); }
        } else if (zone.kind === 'palm') {
          const x = side * (sea ? 8.6 : 9 + h(3) * 14), tall = 4 + h(4) * 2.5;
          if (!sea || h(5) > 0.55) { this.put('trunk', x, 0, zz, 0.8, tall, 0.8, 0, '#e8cfae'); this.put('palm', x, tall, zz, 1, 1, 1, h(7) * 6, leaf); }
        } else {
          for (let k = 0; k < 2; k++) {
            const x = side * (k ? 17 + h(3) * 22 : 9.5 + h(8) * 3), size = 0.8 + h(4 + k) * 0.7;
            if (h(10 + k) < 0.25) { this.put('bush', x, 0.35, zz, 1.4, 1.3, 1.4, h(7) * 6, '#6b9f48'); continue; }
            this.put('trunk', x, 0, zz + k * 3, size, 2.4 * size, size, 0, '#fff');
            this.put('crown', x, 3.3 * size, zz + k * 3, size, size, size, h(7 + k) * 6, leaf);
          }
        }
      }
    }
    for (const m of Object.values(this.parts)) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}

function gate(text, bg) {
  const g = new Group();
  const map = canvasTexture(1024, 128, (c, w, h) => {
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    for (let i = 0; i < 64; i++) for (let r = 0; r < 2; r++) for (const y0 of [0, h - 32]) { c.fillStyle = (i + r) % 2 ? '#12263a' : '#fff'; c.fillRect(i * 16, y0 + r * 16, 16, 16); }
    c.fillStyle = '#fff'; c.font = '800 60px ui-rounded, "PingFang TC", "Noto Sans CJK TC", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + 2);
  });
  const banner = new Mesh(new PlaneGeometry(13.4, 1.7), new MeshBasicMaterial({ map, side: DoubleSide })); banner.position.y = 5; g.add(banner);
  for (const s of [-1, 1]) { const p = new Mesh(new CylinderGeometry(0.16, 0.16, 5.9, 10), lambert('#12263a')); p.position.set(s * 6.8, 2.95, 0); p.castShadow = true; g.add(p); }
  const line = new Mesh(new PlaneGeometry(12, 1.2).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: canvasTexture(384, 48, (c) => { for (let x = 0; x < 32; x++) for (let y = 0; y < 4; y++) { c.fillStyle = (x + y) % 2 ? '#222' : '#fff'; c.fillRect(x * 12, y * 12, 12, 12); } }) }));
  line.position.y = 0.02; line.receiveShadow = true; g.add(line);
  return g;
}

// ---------- 世界 ----------
export class World {
  constructor(canvas) {
    this.r = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true;
    const s = this.scene = new Scene();
    s.fog = new Fog('#fff', 60, 235);
    this.camera = new PerspectiveCamera(55, 1, 0.1, 900);
    s.add(this.hemi = new HemisphereLight('#ffffff', '#9aa36f', 1.9));
    const sun = this.sun = new DirectionalLight('#ffe7c2', 2.4); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
    s.add(sun, sun.target);

    // 跟著鏡頭走的背景
    this.follow = new Group(); s.add(this.follow);
    this.skyMat = new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false });
    this.skyGeo = new SphereGeometry(600, 24, 32);
    this.skyGeo.setAttribute('color', this.skyGeo.attributes.position.clone());
    this.follow.add(new Mesh(this.skyGeo, this.skyMat));
    this.hillMat = [new MeshBasicMaterial({ fog: false }), new MeshBasicMaterial({ fog: false })];
    this.hillMat.forEach((mat, layer) => {
      const cones = Array.from({ length: 26 }, (_, i) => {
        const a = -Math.PI * (i + hash(i + layer * 50)) / 26, h = 28 + hash(i * 3 + layer * 9) * (layer ? 32 : 60), R = layer ? 420 : 500;
        return new ConeGeometry(h * 1.9, h, 6).translate(Math.cos(a) * R, h / 2 - 8, Math.sin(a) * R);
      });
      this.follow.add(new Mesh(mergeGeometries(cones), mat));
    });
    this.sunDisc = new Mesh(new SphereGeometry(16, 20, 14), new MeshBasicMaterial({ color: '#fff3cf', fog: false }));
    this.sunDisc.position.set(-190, 120, -520); this.follow.add(this.sunDisc);
    this.ground = [-1, 1].map((side) => {
      const m = new Mesh(new PlaneGeometry(400, 700).rotateX(-Math.PI / 2), lambert('#fff'));
      m.position.set(side * 206.9, -0.02, -200); m.receiveShadow = true; this.follow.add(m); return m;
    });
    const TILE = 12;
    const roadMap = canvasTexture(1024, 512, (c, w, h) => {
      const X = (m) => (m / 14 + 0.5) * w;
      c.fillStyle = '#cbb98f'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#50565f'; c.fillRect(X(-6), 0, X(6) - X(-6), h);
      for (let i = 0; i < 5000; i++) { c.fillStyle = hash(i) > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.07)'; c.fillRect(hash(i + 0.3) * w, hash(i + 0.7) * h, 4, 3); }
      c.fillStyle = '#f6f1e4'; for (const m of [-5.6, 5.45]) c.fillRect(X(m), 0, 11, h);
      c.fillStyle = '#ffc629'; for (const m of [-2.75, 0, 2.75]) c.fillRect(X(m) - 5, 0, 10, h * 0.42);
    });
    roadMap.wrapT = RepeatWrapping; roadMap.repeat.set(1, 420 / TILE);
    this.road = new Mesh(new PlaneGeometry(14, 420).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map: roadMap }));
    this.road.receiveShadow = true; this.TILE = TILE; s.add(this.road);

    this.startGate = gate('START 出發', '#2f9e6e'); this.finishGate = gate('FINISH 終點', '#ff5a36');
    this.startGate.position.z = -3; s.add(this.startGate, this.finishGate);
    this.signs = Array.from({ length: 4 }, () => { const g = new Group(); s.add(g); return g; });
    this.scenery = new Scenery(s);
    this.bikes = []; this.quality = 1;
    this.resize();
  }

  resize() {
    this.w = innerWidth; this.h = innerHeight;
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75) * this.quality);
    this.r.setSize(this.w, this.h, false);
  }

  setRiders(riders, dist, mine = []) {
    this.bikes.forEach((b) => b.dispose());
        this.bikes = riders.map((r, i) => {
      const b = new Trike(r.color, mine.length === 1 && mine[0] === r ? null : r.name);
      b.rider = r; b.group.position.x = LANES[i + (riders.length < 4 ? 1 : 0)]; this.scene.add(b.group); return b;
    });
    this.finishGate.visible = Number.isFinite(dist);
    if (this.finishGate.visible) this.finishGate.position.z = -dist;
    this.dist = dist; this.fov = 52;
  }

  placeSigns(d) { // 每 100 公尺一面里程牌
    const first = Math.floor(d / 100);
    this.signs.forEach((g, i) => {
      const m = (first + i) * 100;
      if (g.userData.m !== m) {
        g.userData.m = m;
        g.children.slice().forEach((c) => { c.material.map?.dispose(); c.material.dispose(); g.remove(c); });
        const pole = new Mesh(new CylinderGeometry(0.05, 0.05, 2.4, 6), lambert('#d5dade')); pole.position.y = 1.2;
        const s = label(`${m} m`, '#1f7a54', '#fff', 0.8); s.position.y = 2.7; g.add(pole, s);
      }
      g.position.set(7.6, 0, -m); g.visible = m > 0 && !(m >= this.dist);
    });
  }

  tint(d) {
    const p = d / ZONE_LEN, i = Math.floor(p) % ZONES.length, a = ZONES[i], b = ZONES[(i + 1) % ZONES.length];
    const k = Math.max(0, Math.min(1, (p % 1 - 0.82) / 0.18));
    if (this.tinted === `${i}:${k.toFixed(2)}`) return;
    this.tinted = `${i}:${k.toFixed(2)}`;
    const mix = (key) => new Color(a[key]).lerp(new Color(b[key]), k);
    const sky = mix('sky'), haze = mix('haze'), pos = this.skyGeo.attributes.position, col = this.skyGeo.attributes.color, c = new Color();
    for (let v = 0; v < pos.count; v++) {
      c.copy(haze).lerp(sky, Math.min(1, Math.max(0, pos.getY(v) / 260)) ** 0.7);
      col.setXYZ(v, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    this.scene.fog.color.copy(haze);
    this.ground[0].material.color.copy(mix('left')); this.ground[1].material.color.copy(mix('right'));
    this.hillMat[0].color.copy(haze).lerp(sky, 0.55).multiplyScalar(0.93);
    this.hillMat[1].color.copy(haze).lerp(mix('left'), 0.45).multiplyScalar(0.92);
  }

  /** focus: 要跟拍的車手。兩位時共用一個畫面,鏡頭跟在後面那位,前面的人永遠看得到 */
  render(focus, t, dt, orbit = false) {
    this.bikes.forEach((b) => b.update(b.rider, t));
    const mine = this.bikes.filter((b) => focus.includes(b.rider));
    if (!mine.length) return;
    const duo = mine.length > 1, cam = this.camera;
    const rear = mine.reduce((a, b) => (b.rider.d < a.rider.d ? b : a)).rider;
    const x = mine.reduce((a, b) => a + b.group.position.x, 0) / mine.length;
    const d = rear.d, z = -d, speed = Math.min(1, rear.kmh / 60);
    this.fov += (52 + speed * 16 - this.fov) * Math.min(1, dt * 3);
    const aspect = this.w / this.h, far = (aspect < 1 ? 1.35 : 1) * (duo ? 1.3 : 1); // 直向或雙人時退遠一點
    if (orbit) {
      const a = t * 0.12;
      cam.position.set(x + 2.6 + Math.sin(a) * 0.7, 1.35 + Math.sin(a * 0.7) * 0.25, z - 3.6 * far);
      cam.lookAt(x + (aspect > 1 ? 1.25 : 0), aspect > 1 ? 0.85 : -0.35, z + 0.4); // 躺車讓到選單旁邊
    } else {
      cam.position.set(x + (duo ? 0 : 1.35), 2.15 * far, z + (4.1 - speed * 0.4) * far);
      cam.lookAt(x + (duo ? 0 : 0.1), 0.85, z - 3.2);
    }
    cam.fov = this.fov; cam.aspect = aspect; cam.updateProjectionMatrix();
    for (const b of this.bikes) if (b.tag) { // 離得遠名牌也看得清楚
      const k = Math.min(6, Math.max(1, (cam.position.z - b.group.position.z) / 12));
      b.tag.scale.set(1.68 * k, 0.42 * k, 1); b.tag.position.y = 2.25 + 0.2 * k;
    }
    this.follow.position.z = z; this.follow.scale.z = orbit ? -1 : 1;
    this.road.position.z = -Math.floor(d / this.TILE) * this.TILE - (orbit ? -120 : 150);
    this.sun.position.set(x - 22, 38, z - 14); this.sun.target.position.set(x, 0, z - 8);
    this.tint(d); this.placeSigns(d);
    this.scenery.update(orbit ? d - SLOT * (SLOTS - BACK * 3) : d);
    this.r.render(this.scene, cam);
    // 跑不動就降解析度
    this.slow = (this.slow ?? 0.016) * 0.97 + dt * 0.03;
    if (this.slow > 0.034 && this.quality > 0.5 && t - (this.lastDrop ?? t - 1.5) > 3) { this.quality -= 0.2; this.lastDrop = t; this.resize(); }
  }
}
