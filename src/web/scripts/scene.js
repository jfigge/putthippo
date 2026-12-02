/*
 * Copyright 2026 Jason Figge
 *
 * This file is part of Putt Hippo.
 *
 * Putt Hippo is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * Putt Hippo is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
 * FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
 * more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with Putt Hippo. If not, see <https://www.gnu.org/licenses/>.
 */

// scene.js — the three.js picture of a hole, built from course.js's data.
//
// Only game.js calls this, and only it owns the renderer; the course,
// physics and scoring modules never touch three.js, so the tests run them
// headless. A hole's meshes are rebuilt when the hole changes: they are few,
// and a fresh group is the simplest way to be sure nothing of the last hole
// lingers.

import * as THREE from "three";
import {
  TILE,
  STEP_H,
  WALL_H,
  BALL_R,
  CUP_R,
  COLORS,
  DT,
} from "./constants.js";
import {
  heightAt,
  feltOf,
  spinnerAngle,
  gateOffset,
  sailAngle,
  DOOR_W,
  STRUCT_FRONT,
  STRUCT_BACK,
  LANE_HALF,
  PLANK,
  blimpAt,
} from "./course.js";

const BASE_Y = -1.0; // how far below level 0 a tile's sides reach
const RAIL_FOOT = 0.1; // how far a rail reaches below the felt it guards

export function makeScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd8ff);
  scene.fog = new THREE.Fog(0x9fd8ff, 45, 110);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 600);

  scene.add(new THREE.HemisphereLight(0xdff3ff, 0x2d5a2a, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(12, 22, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -26;
  sc.right = sc.top = 26;
  sc.near = 1;
  sc.far = 70;
  scene.add(sun, sun.target);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(160, 48),
    new THREE.MeshLambertMaterial({ color: COLORS.grass }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = BASE_Y;
  ground.receiveShadow = true;
  scene.add(ground);

  const mats = {
    felt: new THREE.MeshLambertMaterial({ color: COLORS.felt }),
    feltDark: new THREE.MeshLambertMaterial({ color: COLORS.feltDark }),
    side: new THREE.MeshLambertMaterial({ color: 0x7a5534 }),
    rail: new THREE.MeshLambertMaterial({ color: COLORS.rail }),
    railTop: new THREE.MeshLambertMaterial({ color: COLORS.railTop }),
    tee: new THREE.MeshLambertMaterial({ color: 0x1f7a33 }),
    cup: new THREE.MeshBasicMaterial({ color: COLORS.cup }),
    lip: new THREE.MeshBasicMaterial({ color: 0xe8efe4 }),
    flag: new THREE.MeshLambertMaterial({
      color: COLORS.flag,
      side: THREE.DoubleSide,
    }),
    pole: new THREE.MeshLambertMaterial({ color: 0xf4f4f4 }),
    bumper: new THREE.MeshLambertMaterial({ color: COLORS.bumper }),
    bumperTop: new THREE.MeshLambertMaterial({ color: 0xff9f1c }),
    hub: new THREE.MeshLambertMaterial({ color: 0x9aa3b5 }),
    spinner: new THREE.MeshLambertMaterial({ color: COLORS.spinner }),
    gate: new THREE.MeshLambertMaterial({ color: COLORS.gate }),
    sand: new THREE.MeshLambertMaterial({ color: COLORS.sand }),
    water: new THREE.MeshLambertMaterial({
      color: COLORS.water,
      transparent: true,
      opacity: 0.9,
    }),
    trunk: new THREE.MeshLambertMaterial({ color: 0x6b4a2b }),
    plank: new THREE.MeshLambertMaterial({ color: 0x8a5a33 }),
    post: new THREE.MeshLambertMaterial({ color: 0xb07a45 }),
    rope: new THREE.MeshLambertMaterial({ color: 0xf2efe6 }),
    steel: new THREE.MeshLambertMaterial({ color: 0xb9c0c8 }),
    door: new THREE.MeshBasicMaterial({ color: 0x15110d }),
    deep: new THREE.MeshBasicMaterial({ color: 0x050403 }),
    // A tunnel's sides glow a little of their own, so they read as depth
    // even on a wall in shadow.
    plasterIn: new THREE.MeshLambertMaterial({
      color: 0x9c8a6a,
      emissive: 0x2a2014,
    }),
    barnIn: new THREE.MeshLambertMaterial({
      color: 0x7a2a20,
      emissive: 0x2a0c08,
    }),
    stoneIn: new THREE.MeshLambertMaterial({
      color: 0x6e665c,
      emissive: 0x1e1a16,
    }),
    hullIn: new THREE.MeshLambertMaterial({
      color: 0x5a3a1e,
      emissive: 0x1e1208,
    }),
    stoneLight: new THREE.MeshLambertMaterial({
      color: 0xc9c0b0,
      flatShading: true,
    }),
    plaster: new THREE.MeshLambertMaterial({ color: 0xf1e4c6 }),
    roof: new THREE.MeshLambertMaterial({ color: 0xb5523b, flatShading: true }),
    barn: new THREE.MeshLambertMaterial({ color: 0xb3261e }),
    barnRoof: new THREE.MeshLambertMaterial({
      color: 0x4b4b52,
      flatShading: true,
    }),
    trim: new THREE.MeshLambertMaterial({ color: 0xffffff }),
    glass: new THREE.MeshLambertMaterial({ color: 0x9fd3f0 }),
    stone: new THREE.MeshLambertMaterial({
      color: 0x9b9284,
      flatShading: true,
    }),
    tower: new THREE.MeshLambertMaterial({
      color: 0xeee6d2,
      flatShading: true,
    }),
    sail: new THREE.MeshLambertMaterial({ color: 0xf7f3ea }),
    pipe: new THREE.MeshLambertMaterial({ color: 0x5f8f3a }),
    hull: new THREE.MeshLambertMaterial({ color: 0x6b3f1f, flatShading: true }),
    hullDark: new THREE.MeshLambertMaterial({ color: 0x3e2410 }),
    gold: new THREE.MeshLambertMaterial({ color: 0xe0b23c }),
    iron: new THREE.MeshLambertMaterial({ color: 0x222428 }),
    canvas: new THREE.MeshLambertMaterial({
      color: 0xf4ecd8,
      side: THREE.DoubleSide,
    }),
    jolly: new THREE.MeshLambertMaterial({
      color: 0x111111,
      side: THREE.DoubleSide,
    }),
    envelope: new THREE.MeshLambertMaterial({
      color: 0xc9cbe6,
      flatShading: true,
    }),
    band: new THREE.MeshLambertMaterial({ color: COLORS.brand }),
    pond: new THREE.MeshLambertMaterial({ color: 0x2f8fd0 }),
    arrow: new THREE.MeshBasicMaterial({ color: 0xffd23f }),
    barrier: new THREE.MeshLambertMaterial({ color: 0xff5a4e }),
    smoke: new THREE.MeshLambertMaterial({
      color: 0xdedede,
      transparent: true,
      opacity: 0.8,
    }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x2e8b3a, flatShading: true }),
    leaf2: new THREE.MeshLambertMaterial({
      color: 0x3fa34d,
      flatShading: true,
    }),
    rock: new THREE.MeshLambertMaterial({ color: 0x8d939c, flatShading: true }),
    hippo: new THREE.MeshLambertMaterial({
      color: COLORS.hippo,
      flatShading: true,
    }),
    hippoDark: new THREE.MeshLambertMaterial({ color: 0x5d5d82 }),
  };

  let group = null;
  let live = { spinners: [], gates: [], flag: null, sails: [], blimp: null };
  let blockers = []; // what may fade when it is in the way (occlude)
  let lows = []; // and what may only down the sights: rails, bumpers, gates

  function build(hole) {
    if (group) {
      if (group.userData.extra) scene.remove(group.userData.extra);
      scene.remove(group);
      group.traverse((o) => o.geometry && o.geometry.dispose());
    }
    group = new THREE.Group();
    live = { spinners: [], gates: [], flag: null, sails: [], blimp: null };
    blockers = [];
    lows = [];

    hole.tiles.forEach((t, i) =>
      group.add(t.bridge ? bridgeMesh(t) : tileMesh(hole, t, i)),
    );
    if (hole.blimp) blimpParts(hole, hole.blimp);
    for (const st of hole.structures || []) {
      const sm = structureMesh(hole, st);
      group.add(sm);
      blockers.push(sm);
      for (const d of st.doors)
        if (d.exit.kind === "pipe") group.add(pipeMesh(hole, d.exit));
    }
    for (const w of hole.walls) {
      const rail = railMesh(hole, w);
      group.add(rail);
      lows.push(rail);
    }

    // The tee mat.
    const tee = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 1.0), mats.tee);
    tee.position.set(
      hole.tee.x,
      heightAt(hole, hole.tee.x, hole.tee.z) + 0.02,
      hole.tee.z,
    );
    tee.receiveShadow = true;
    group.add(tee);

    // The cup, its flag and the pole's shadow-casting pennant.
    const cy = heightAt(hole, hole.cup.x, hole.cup.z);
    const cup = new THREE.Mesh(new THREE.CircleGeometry(CUP_R, 28), mats.cup);
    cup.rotation.x = -Math.PI / 2;
    cup.position.set(hole.cup.x, cy + 0.012, hole.cup.z);
    group.add(cup);
    // A real cup is small: a pale liner's edge so it reads from afar.
    const lip = new THREE.Mesh(
      new THREE.RingGeometry(CUP_R, CUP_R + 0.025, 32),
      mats.lip,
    );
    lip.rotation.x = -Math.PI / 2;
    lip.position.set(hole.cup.x, cy + 0.013, hole.cup.z);
    group.add(lip);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 2.3, 8),
      mats.pole,
    );
    pole.position.set(hole.cup.x, cy + 1.15, hole.cup.z);
    pole.castShadow = true;
    group.add(pole);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.7, -0.22);
    shape.lineTo(0, -0.44);
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.flag);
    flag.position.set(hole.cup.x + 0.02, cy + 2.28, hole.cup.z);
    flag.castShadow = true;
    group.add(flag);
    live.flag = flag;

    for (const s of hole.sands) group.add(patch(hole, s, mats.sand, 0.014));
    for (const w of hole.waters) group.add(patch(hole, w, mats.water, 0.016));

    for (const b of hole.bumpers) {
      const y = heightAt(hole, b.x, b.z);
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r, b.r, b.hub ? 0.46 : 0.32, 18),
        b.hub ? mats.hub : [mats.bumper, mats.bumperTop, mats.bumper],
      );
      m.position.set(b.x, y + (b.hub ? 0.23 : 0.16), b.z);
      m.castShadow = true;
      group.add(m);
      lows.push(m);
    }
    for (const s of hole.spinners) {
      const y = heightAt(hole, s.x, s.z);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(s.half * 2, 0.16, s.r * 2),
        mats.spinner,
      );
      blade.position.set(s.x, y + 0.13, s.z);
      blade.castShadow = true;
      group.add(blade);
      lows.push(blade);
      live.spinners.push({ s, mesh: blade });
    }
    for (const g of hole.gates) {
      const y = heightAt(hole, g.x, g.z);
      const along = Math.abs(g.axis[0]) > 0.5;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(
          along ? g.half * 2 : g.r * 2,
          0.3,
          along ? g.r * 2 : g.half * 2,
        ),
        mats.gate,
      );
      m.position.set(g.x, y + 0.15, g.z);
      m.castShadow = true;
      group.add(m);
      lows.push(m);
      live.gates.push({ g, mesh: m, y });
    }
    for (const d of hole.scenery) {
      const pr = prop(d);
      group.add(pr);
      blockers.push(pr);
    }

    scene.add(group);
    return group;
  }

  // A tile is a box whose top follows the felt: flat, or sloping on a ramp.
  // Alternate tiles take the darker felt, so the lane reads as squares.
  function tileMesh(hole, t, i) {
    const g = new THREE.BoxGeometry(TILE, 1, TILE, 1, 1, 1);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const top = pos.getY(v) > 0;
      const x = t.cx + pos.getX(v) * 0.999,
        z = t.cz + pos.getZ(v) * 0.999;
      pos.setY(v, top ? feltAt(t, x, z) : BASE_Y);
    }
    g.computeVertexNormals();
    const top = i % 2 ? mats.feltDark : mats.felt;
    const m = new THREE.Mesh(g, [
      mats.side,
      mats.side,
      top,
      mats.side,
      mats.side,
      mats.side,
    ]);
    m.position.set(t.cx, 0, t.cz);
    m.receiveShadow = true;
    return m;
  }

  const feltAt = feltOf;

  // A group placed at (x, z) on the felt and turned so its local +x runs
  // along `dir` and local +z across the lane to the right.
  function laneFrame(x, y, z, dir) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.rotation.y = -Math.atan2(dir[1], dir[0]);
    return g;
  }
  const box = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  };
  // A roof: a profile in (along, up), run across the whole width.
  function roof(points, width, mat) {
    const shape = new THREE.Shape(
      points.map(([a, b]) => new THREE.Vector2(a, b)),
    );
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: false,
    });
    g.translate(0, 0, -width / 2);
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true;
    return m;
  }

  // ── Doorways ───────────────────────────────────────────────────────────────
  // A doorway is a tunnel into the wall, not a painted square: the wall in
  // front is extruded with the door's outline as a hole, so the opening has
  // lit sides and an arched ceiling, the felt runs in, and the back of the
  // tunnel is dark. A raised frame stands round the mouth.
  const RECESS = 0.24;

  // A door's outline in (across, up), as a shape or a hole path.
  function doorOutline(P, c, w, y0, h, arch) {
    const p = new P();
    const x0 = c - w / 2,
      x1 = c + w / 2;
    p.moveTo(x0, y0);
    p.lineTo(x1, y0);
    if (arch) {
      const r = w / 2;
      p.lineTo(x1, y0 + h - r);
      p.absarc(c, y0 + h - r, r, 0, Math.PI, false);
    } else {
      p.lineTo(x1, y0 + h);
      p.lineTo(x0, y0 + h);
    }
    p.lineTo(x0, y0);
    return p;
  }

  // A slab of wall `width` across and `height` up with doors through it,
  // `depth` thick, set at local x = `at` and running into the building
  // (toward +x when facing the tee, toward −x for a back wall).
  function doorWall({
    width,
    height,
    doors,
    w = DOOR_W,
    y0 = 0,
    h,
    arch,
    depth = RECESS,
    at,
    back = false,
    mat,
    inner,
    frame,
  }) {
    const sgn = back ? 1 : -1; // shape x → local z: mirrored for a front wall
    const shape = new THREE.Shape();
    shape.moveTo(-width / 2, y0 - 0.06);
    shape.lineTo(width / 2, y0 - 0.06);
    shape.lineTo(width / 2, height);
    shape.lineTo(-width / 2, height);
    shape.closePath();
    for (const c of doors)
      shape.holes.push(doorOutline(THREE.Path, sgn * c, w, y0, h, arch));
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: false,
      curveSegments: 10,
    });
    const m = new THREE.Mesh(geo, [mat, inner]);
    m.rotation.y = back ? -Math.PI / 2 : Math.PI / 2;
    m.position.x = at;
    m.castShadow = true;
    m.receiveShadow = true;
    const out = new THREE.Group();
    out.add(m);
    // The back of each tunnel, dark.
    const inward = back ? -1 : 1;
    for (const c of doors) {
      const shade = new THREE.Mesh(
        new THREE.PlaneGeometry(w + 0.02, h + 0.02),
        mats.deep,
      );
      shade.rotation.y = back ? Math.PI / 2 : -Math.PI / 2;
      shade.position.set(at + inward * (depth - 0.005), y0 + h / 2, c);
      out.add(shade);
    }
    // The frame round each mouth: the outline grown a little, standing proud.
    if (frame) {
      for (const c of doors) {
        const f = doorOutline(
          THREE.Shape,
          sgn * c,
          w + 0.07,
          y0,
          h + 0.035,
          arch,
        );
        f.holes.push(doorOutline(THREE.Path, sgn * c, w, y0, h, arch));
        const fm = new THREE.Mesh(
          new THREE.ExtrudeGeometry(f, {
            depth: 0.03,
            bevelEnabled: false,
            curveSegments: 10,
          }),
          frame,
        );
        fm.rotation.y = m.rotation.y;
        fm.position.x = at - inward * 0.03;
        fm.castShadow = true;
        out.add(fm);
      }
    }
    return out;
  }

  // ── Structures ─────────────────────────────────────────────────────────────
  // Built in the lane's frame: the door wall faces the tee at x = STRUCT_FRONT,
  // the back wall at STRUCT_BACK, rail to rail across z.
  function structureMesh(hole, st) {
    const t = hole.tiles[st.tile];
    const g = laneFrame(st.x, t.level * STEP_H, st.z, st.dir);
    const W = LANE_HALF * 2,
      D = STRUCT_BACK - STRUCT_FRONT;
    // The building between its two door walls, and those walls.
    const walls = (height, h, arch, mat, inner, frame, bodyMat = mat) => {
      const fIn = STRUCT_FRONT + RECESS,
        bIn = STRUCT_BACK - RECESS;
      const body = box(
        bIn - fIn,
        height,
        W,
        bodyMat,
        (fIn + bIn) / 2,
        height / 2,
        0,
      );
      body.material = [bodyMat, bodyMat, bodyMat, bodyMat, bodyMat, bodyMat];
      g.add(body);
      const common = { width: W, height, h, arch, mat, inner, frame };
      g.add(
        doorWall({
          ...common,
          doors: st.doors.map((d) => d.c),
          at: STRUCT_FRONT,
        }),
      );
      g.add(
        doorWall({ ...common, doors: onward, at: STRUCT_BACK, back: true }),
      );
    };
    const onward = st.doors
      .filter((d) => d.exit.kind === "onward")
      .map((d) => d.exit.c);
    const fx = STRUCT_FRONT - 0.016,
      bx = STRUCT_BACK + 0.016;
    if (st.kind === "house") {
      walls(1.3, 0.66, true, mats.plaster, mats.plasterIn, mats.post);
      const r = roof(
        [
          [-1.05, 0],
          [1.05, 0],
          [0, 0.95],
        ],
        W + 0.3,
        mats.roof,
      );
      r.position.y = 1.3;
      g.add(r);
      g.add(box(0.3, 0.6, 0.3, mats.stone, 0.3, 2.0, W * 0.3));
      // Windows where the doors leave room, and a round one over each door.
      for (const c of [-1.62, 0, 1.62])
        if (st.doors.every((d) => Math.abs(d.c - c) > 0.65))
          g.add(box(0.03, 0.34, 0.38, mats.glass, fx - 0.02, 0.95, c));
      for (const d of st.doors) {
        const o = new THREE.Mesh(
          new THREE.CircleGeometry(0.12, 16),
          mats.glass,
        );
        o.rotation.y = -Math.PI / 2;
        o.position.set(fx - 0.02, 1.0, d.c);
        g.add(o);
      }
    } else if (st.kind === "barn") {
      walls(1.6, 0.66, false, mats.barn, mats.barnIn, mats.trim);
      const r = roof(
        [
          [-1.0, 0],
          [1.0, 0],
          [0.72, 0.55],
          [0, 0.95],
          [-0.72, 0.55],
        ],
        W + 0.3,
        mats.barnRoof,
      );
      r.position.y = 1.6;
      g.add(r);
      // White trim round every door (the frames), and a hayloft door with
      // its X; a cross-brace on each door's lintel.
      for (const d of st.doors)
        g.add(box(0.03, 0.03, DOOR_W, mats.trim, fx - 0.03, 0.7, d.c));
      g.add(box(0.04, 0.5, 0.6, mats.door, fx, 1.25, 0));
      for (const s of [-1, 1]) {
        const x = box(0.03, 0.7, 0.03, mats.trim, fx - 0.02, 1.25, 0);
        x.rotation.x = s * 0.88;
        g.add(x);
      }
    } else if (st.kind === "ship") {
      shipParts(g, D, W, fx, bx);
    } else {
      // A windmill: a stone wall rail to rail, the tower on it, and four
      // sails turning in front of the middle door.
      walls(0.75, 0.56, true, mats.stone, mats.stoneIn, mats.stoneLight);
      const tower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.72, 0.98, 2.3, 8),
        mats.tower,
      );
      tower.position.set(0.1, 0.75 + 1.15, 0);
      tower.castShadow = true;
      const cap = new THREE.Mesh(
        new THREE.ConeGeometry(0.86, 0.85, 8),
        mats.roof,
      );
      cap.position.set(0.1, 0.75 + 2.3 + 0.42, 0);
      cap.castShadow = true;
      g.add(tower, cap);
      const hub = new THREE.Group();
      hub.position.set(STRUCT_FRONT - 0.14, 2.15, 0);
      const boss = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.2, 10),
        mats.hub,
      );
      boss.rotation.z = Math.PI / 2;
      hub.add(boss);
      for (let k = 0; k < 4; k++) {
        const arm = new THREE.Group();
        arm.rotation.x = (k * Math.PI) / 2;
        const sail = box(0.025, 1.6, 0.36, mats.sail, 0, -1.1, 0.12);
        const spar = box(0.035, 1.95, 0.035, mats.post, 0, -0.98, 0);
        const tip = box(0.03, 0.12, 0.37, mats.spinner, 0, -1.84, 0.12);
        arm.add(spar, sail, tip);
        hub.add(arm);
      }
      g.add(hub);
      live.sails.push({ st, hub });
    }
    return g;
  }

  // A pirate ship lying across the lane: hull rail to rail with its bow to
  // one side, a gangplank up to the hatch, cannons along both broadsides, a
  // mast with two sails and the black flag.
  function shipParts(g, D, W, fx, bx) {
    const hull = roof(
      [
        [-D / 2, 0.12],
        [D / 2, 0.12],
        [D / 2 + 0.08, 0.95],
        [-D / 2 - 0.08, 0.95],
      ],
      W - 0.5,
      mats.hull,
    );
    hull.position.z = -0.25;
    g.add(hull);
    g.add(box(D - 0.1, 0.14, W, mats.hullDark, 0, 0.07, 0));
    // The bow: a wedge out to the right-hand rail.
    const bow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0, D / 2 + 0.08, 0.83, 4, 1),
      mats.hull,
    );
    bow.scale.set(1, 1, 0.6);
    bow.rotation.set(0, Math.PI / 4, Math.PI / 2);
    bow.position.set(0, 0.54, W / 2 - 0.26);
    g.add(bow);
    // Stern castle, deck rail and the gold stripe.
    g.add(box(D + 0.12, 0.5, 0.9, mats.hull, 0, 1.2, -W / 2 + 0.5));
    g.add(box(D + 0.2, 0.035, W - 0.4, mats.gold, 0, 0.7, -0.15));
    for (const x of [-D / 2 - 0.05, D / 2 + 0.05])
      g.add(box(0.035, 0.16, W - 0.6, mats.hullDark, x, 1.03, -0.1));
    // The hatch: a framed porch on the hull, with the tunnel running in, and
    // its gangplank up to it.
    g.add(
      doorWall({
        width: DOOR_W + 0.4,
        height: PLANK.rise + 0.82,
        doors: [0],
        y0: PLANK.rise,
        h: 0.6,
        arch: true,
        depth: RECESS,
        at: STRUCT_FRONT - RECESS,
        mat: mats.hull,
        inner: mats.hullIn,
        frame: mats.gold,
      }),
    );
    const plank = box(
      Math.hypot(PLANK.len, PLANK.rise),
      0.05,
      DOOR_W,
      mats.plank,
      0,
      0,
      0,
    );
    plank.position.set(STRUCT_FRONT - PLANK.len / 2, PLANK.rise / 2 + 0.02, 0);
    plank.rotation.z = Math.atan2(PLANK.rise, PLANK.len);
    g.add(plank);
    for (let k = 1; k < 5; k++)
      g.add(
        box(
          0.04,
          0.03,
          DOOR_W,
          mats.hullDark,
          STRUCT_FRONT - PLANK.len * (k / 5),
          PLANK.rise * (1 - k / 5) + 0.06,
          0,
        ),
      );
    // Cannons: three on the far side, two on the near.
    for (const [x, c, s] of [
      [bx, -1.2, 1],
      [bx, 0, 1],
      [bx, 1.2, 1],
      [fx, -1.3, -1],
      [fx, 1.3, -1],
    ]) {
      g.add(box(0.03, 0.42, 0.42, mats.hullDark, x, 0.35, c));
      const gun = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.14, 0.5, 10),
        mats.iron,
      );
      gun.rotation.z = Math.PI / 2;
      gun.position.set(x + s * 0.18, 0.36, c);
      gun.castShadow = true;
      const mouth = new THREE.Mesh(
        new THREE.CircleGeometry(0.08, 10),
        mats.door,
      );
      mouth.rotation.y = (s * Math.PI) / 2;
      mouth.position.set(x + s * 0.435, 0.36, c);
      g.add(gun, mouth);
    }
    // Mast, sails, flag.
    const mast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 3.1, 8),
      mats.post,
    );
    mast.position.set(0.1, 0.95 + 1.55, 0.1);
    mast.castShadow = true;
    g.add(mast);
    for (const [y, w, h] of [
      [1.75, 2.2, 0.9],
      [2.85, 1.6, 0.7],
    ]) {
      const sail = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h, 6, 1),
        mats.canvas,
      );
      const pos = sail.geometry.attributes.position;
      for (let v = 0; v < pos.count; v++) {
        const z = pos.getX(v);
        pos.setZ(v, 0.18 * Math.cos((z / w) * Math.PI));
      }
      sail.geometry.computeVertexNormals();
      sail.rotation.y = Math.PI / 2;
      sail.position.set(0.18, 0.95 + y - 0.95, 0.1);
      sail.castShadow = true;
      g.add(sail);
    }
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(0.55, 0.36),
      mats.jolly,
    );
    flag.rotation.y = Math.PI / 2;
    flag.position.set(0.1, 0.95 + 3.0, 0.38);
    const skull = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), mats.trim);
    skull.rotation.y = Math.PI / 2;
    skull.position.set(0.09, 0.95 + 3.02, 0.38);
    g.add(flag, skull);
  }

  // Cannon smoke: a few puffs that swell and fade.
  const puffs = [];
  const puffGeo = new THREE.SphereGeometry(0.2, 8, 6);
  function puff(x, y, z, dx, dz) {
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(puffGeo, mats.smoke.clone());
      m.position.set(x - dx * 0.2, y + 0.1, z - dz * 0.2);
      m.userData = {
        v: [
          dx * (0.6 + i * 0.25) + (i % 2 ? 0.2 : -0.2) * dz,
          0.5 + i * 0.12,
          dz * (0.6 + i * 0.25) - (i % 2 ? 0.2 : -0.2) * dx,
        ],
        life: 0,
      };
      scene.add(m);
      puffs.push(m);
    }
  }
  function puffTick(dt) {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const m = puffs[i],
        u = m.userData;
      u.life += dt;
      m.position.x += u.v[0] * dt;
      m.position.y += u.v[1] * dt;
      m.position.z += u.v[2] * dt;
      m.scale.setScalar(1 + u.life * 3);
      m.material.opacity = Math.max(0, 0.8 - u.life * 1.1);
      if (u.life > 0.75) {
        scene.remove(m);
        m.material.dispose();
        puffs.splice(i, 1);
      }
    }
  }

  // ── The blimp ──────────────────────────────────────────────────────────────
  // The ramp up to the rail, the dock beyond it, a pond under the route,
  // and the blimp itself (animated by the timetable). The ledge needs no
  // drawing: the next tile is simply a level lower.
  function blimpParts(hole, b) {
    const t = hole.tiles[b.tile];
    const y0 = t.level * STEP_H;
    const g = laneFrame(t.cx, y0, t.cz, b.dir);
    const p = t.plank;
    const ramp = box(
      Math.hypot(p.len, p.rise),
      0.05,
      p.half * 2,
      mats.steel,
      0,
      0,
      0,
    );
    ramp.position.set(p.end - p.len / 2, p.rise / 2 + 0.02, p.c);
    ramp.rotation.z = Math.atan2(p.rise, p.len);
    g.add(ramp);
    for (let k = 1; k < 5; k++)
      g.add(
        box(
          0.03,
          0.02,
          p.half * 2,
          mats.hullDark,
          p.end - p.len * (k / 5),
          p.rise * (1 - k / 5) + 0.055,
          p.c,
        ),
      );
    // The dock: a little pier beyond the rail, level with the ramp's top.
    g.add(box(1.1, 0.08, 1.2, mats.plank, TILE / 2 + 0.55, p.rise - 0.04, p.c));
    for (const [x, z] of [
      [TILE / 2 + 1.0, p.c - 0.5],
      [TILE / 2 + 1.0, p.c + 0.5],
    ])
      g.add(
        box(0.1, p.rise - BASE_Y, 0.1, mats.post, x, (p.rise + BASE_Y) / 2, z),
      );
    // The barrier across the mouth: up while the blimp is away.
    const bar = box(
      0.08,
      0.08,
      p.half * 2 + 0.1,
      mats.barrier,
      TILE / 2,
      p.rise + 0.2,
      p.c,
    );
    g.add(bar);
    group.add(g);

    // A pond under the route, the hazard the blimp flies you over.
    const mx = (b.from.x + b.drop.x) / 2,
      mz = (b.from.z + b.drop.z) / 2;
    const len = Math.hypot(b.drop.x - b.from.x, b.drop.z - b.from.z);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(1, 40), mats.pond);
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(len / 2 + 1.6, 2.4, 1);
    const pg = new THREE.Group();
    pg.position.set(mx, BASE_Y + 0.02, mz);
    pg.rotation.y = -Math.atan2(b.drop.z - b.from.z, b.drop.x - b.from.x);
    pg.add(pond);
    pond.receiveShadow = true;
    group.add(pg);

    // The blimp: an envelope with fins and a band, and a gondola below.
    const bl = new THREE.Group();
    const env = new THREE.Mesh(
      new THREE.SphereGeometry(1, 18, 12),
      mats.envelope,
    );
    env.scale.set(1.9, 0.75, 0.75);
    env.position.y = 1.35;
    env.castShadow = true;
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.77, 0.77, 0.22, 18, 1, true),
      mats.band,
    );
    band.rotation.z = Math.PI / 2;
    band.position.set(0.1, 1.35, 0);
    bl.add(env, band);
    for (const [rx, ry] of [
      [0, 0],
      [Math.PI / 2, 0],
    ]) {
      const fin = new THREE.Mesh(
        new THREE.BoxGeometry(0.55, 0.9, 0.04),
        mats.band,
      );
      fin.position.set(-1.65, 1.35, 0);
      fin.rotation.set(rx, ry, 0);
      fin.castShadow = true;
      bl.add(fin);
    }
    bl.add(box(0.9, 0.3, 0.55, mats.plank, 0, 0.15, 0));
    bl.add(box(0.92, 0.04, 0.57, mats.hullDark, 0, 0.3, 0));
    for (const z of [-0.22, 0.22])
      bl.add(box(0.03, 0.75, 0.03, mats.rope, 0, 0.62, z));
    bl.rotation.y = -Math.atan2(b.drop.z - b.from.z, b.drop.x - b.from.x);
    scene.add(bl);
    group.userData.extra = bl;
    blockers.push(bl);
    live.blimp = { b, mesh: bl, bar };
  }

  // A drain pipe in a rail, where a back-you-go door comes out.
  function pipeMesh(hole, ex) {
    const t = hole.tiles[ex.tileOut];
    const y = feltOf(t, ex.x, ex.z) + 0.14;
    const g = new THREE.Group();
    g.position.set(ex.x - ex.dx * 0.3, y, ex.z - ex.dz * 0.3);
    g.rotation.y = -Math.atan2(ex.dz, ex.dx);
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.6, 14, 1, true),
      mats.pipe,
    );
    tube.rotation.z = Math.PI / 2;
    tube.material.side = THREE.DoubleSide;
    tube.castShadow = true;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.02, 6, 16),
      mats.pipe,
    );
    rim.rotation.y = Math.PI / 2;
    rim.position.x = 0.3;
    const dark = new THREE.Mesh(new THREE.CircleGeometry(0.13, 14), mats.door);
    dark.rotation.y = Math.PI / 2;
    dark.position.x = 0.05;
    g.add(tube, rim, dark);
    return g;
  }

  // ── A rope bridge ──────────────────────────────────────────────────────────
  // Two platforms with the gap between, a plank deck across it, posts and a
  // crossbar at each end, and rope rails that keep nothing in.
  function bridgeMesh(t) {
    const b = t.bridge;
    const g = laneFrame(t.cx, 0, t.cz, b.dir);
    const fromY = b.from * STEP_H,
      toY = b.to * STEP_H;
    const deckY = (a) => feltOf(t, t.cx + b.dir[0] * a, t.cz + b.dir[1] * a);
    const plen = TILE / 2 - b.span;
    for (const [x, y, top] of [
      [-(TILE / 2 + b.span) / 2, fromY, mats.felt],
      [(TILE / 2 + b.span) / 2, toY, mats.feltDark],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(plen, y - BASE_Y, TILE), [
        mats.side,
        mats.side,
        top,
        mats.side,
        mats.side,
        mats.side,
      ]);
      m.position.set(x, (y + BASE_Y) / 2, 0);
      m.receiveShadow = true;
      m.castShadow = true;
      g.add(m);
    }
    // The steel plates the deck rests on.
    g.add(
      box(0.36, 0.03, b.half * 2, mats.steel, -b.span - 0.17, fromY + 0.015, 0),
    );
    g.add(
      box(0.36, 0.03, b.half * 2, mats.steel, b.span + 0.17, toY + 0.015, 0),
    );
    // Planks.
    const n = 16,
      step = (2 * b.span) / n;
    for (let k = 0; k < n; k++) {
      const a = -b.span + step * (k + 0.5);
      const y0 = deckY(a - step / 2),
        y1 = deckY(a + step / 2);
      const p = box(
        step * 0.86,
        0.07,
        b.half * 2,
        mats.plank,
        a,
        (y0 + y1) / 2 - 0.035,
        0,
      );
      p.rotation.z = Math.atan2(y1 - y0, step);
      g.add(p);
    }
    for (const s of [-1, 1])
      g.add(
        box(
          2 * b.span,
          0.08,
          0.08,
          mats.plank,
          0,
          (fromY + toY) / 2 - 0.12,
          s * (b.half - 0.05),
        ),
      );
    // Posts, crossbars and ropes.
    const H = 1.5,
      zp = b.half + 0.1;
    const tops = [];
    for (const [a, y] of [
      [-b.span, fromY],
      [b.span, toY],
    ]) {
      for (const s of [-1, 1]) {
        g.add(box(0.12, H, 0.12, mats.post, a, y + H / 2, s * zp));
        tops.push([a, y + H, s * zp]);
      }
      g.add(box(0.14, 0.12, zp * 2 + 0.2, mats.post, a, y + H - 0.06, 0));
    }
    for (const s of [-1, 1]) {
      const zs = s * zp;
      const pts = [];
      for (let k = 0; k <= 12; k++) {
        const u = k / 12,
          a = -b.span + 2 * b.span * u;
        const sag = Math.sin(Math.PI * u) * 0.75;
        pts.push(
          new THREE.Vector3(
            a,
            deckY(a) +
              0.95 +
              (H - 0.95) * (1 - Math.sin(Math.PI * u)) -
              sag * 0.2,
            zs,
          ),
        );
      }
      pts[0].y = (s < 0 ? tops[0] : tops[1])[1];
      pts[12].y = (s < 0 ? tops[2] : tops[3])[1];
      g.add(rope(pts));
      // Down from each post top to the plate's corner.
      g.add(
        rope([
          new THREE.Vector3(-b.span, fromY + H, zs),
          new THREE.Vector3(-b.span - 0.33, fromY + 0.04, s * (b.half - 0.02)),
        ]),
      );
      g.add(
        rope([
          new THREE.Vector3(b.span, toY + H, zs),
          new THREE.Vector3(b.span + 0.33, toY + 0.04, s * (b.half - 0.02)),
        ]),
      );
    }
    return g;
  }

  function rope(points) {
    const curve = new THREE.CatmullRomCurve3(points);
    const m = new THREE.Mesh(
      new THREE.TubeGeometry(
        curve,
        Math.max(4, points.length * 4),
        0.022,
        5,
        false,
      ),
      mats.rope,
    );
    m.castShadow = true;
    return m;
  }

  // A rail: a white box along the capsule, red on top, tilted to follow a
  // ramp. Its foot is the felt just inside the edge it guards.
  function railMesh(hole, w) {
    const len = Math.hypot(w.bx - w.ax, w.bz - w.az) + w.r * 2;
    const t = hole.tiles[w.tile];
    const ya = feltAt(t, w.ax, w.az),
      yb = feltAt(t, w.bx, w.bz);
    const g = new THREE.BoxGeometry(w.r * 2, WALL_H + RAIL_FOOT, len);
    g.translate(0, (WALL_H - RAIL_FOOT) / 2, 0);
    const m = new THREE.Mesh(g, [
      mats.rail,
      mats.rail,
      mats.railTop,
      mats.rail,
      mats.rail,
      mats.rail,
    ]);
    m.position.set((w.ax + w.bx) / 2, (ya + yb) / 2, (w.az + w.bz) / 2);
    // Pitched toward B, so a rail beside a ramp climbs with it.
    m.lookAt(w.bx, yb, w.bz);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function patch(hole, c, mat, lift) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(c.r, 32), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(c.x, heightAt(hole, c.x, c.z) + lift, c.z);
    m.receiveShadow = true;
    return m;
  }

  // Scenery: low-poly trees, rocks, and the family's hippos, grazing.
  function prop(d) {
    const o = new THREE.Group();
    o.position.set(d.x, BASE_Y, d.z);
    o.rotation.y = d.rot;
    o.scale.setScalar(d.s);
    if (d.kind === "tree") {
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.25, 1.4, 6),
        mats.trunk,
      );
      trunk.position.y = 0.7;
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(1.2, 2.8, 7),
        d.s > 1.1 ? mats.leaf : mats.leaf2,
      );
      crown.position.y = 2.6;
      o.add(trunk, crown);
    } else if (d.kind === "rock") {
      const r = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.6, 0),
        mats.rock,
      );
      r.position.y = 0.3;
      r.scale.set(1.3, 0.7, 1);
      o.add(r);
    } else o.add(hippoMesh());
    o.traverse((m) => {
      if (m.isMesh) m.castShadow = true;
    });
    return o;
  }

  function hippoMesh() {
    const h = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mats.hippo);
    body.scale.set(1.5, 0.85, 0.95);
    body.position.y = 1.15;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.62, 10, 8),
      mats.hippo,
    );
    head.position.set(1.55, 1.3, 0);
    head.scale.set(1.1, 0.85, 0.95);
    const snout = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 10, 8),
      mats.hippo,
    );
    snout.position.set(2.05, 1.05, 0);
    snout.scale.set(0.8, 0.7, 1.05);
    h.add(body, head, snout);
    for (const z of [-0.32, 0.32]) {
      const ear = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 6, 5),
        mats.hippoDark,
      );
      ear.position.set(1.4, 1.85, z);
      const eye = new THREE.Mesh(
        new THREE.SphereGeometry(0.08, 6, 5),
        mats.cup,
      );
      eye.position.set(1.95, 1.5, z * 0.9);
      h.add(ear, eye);
    }
    for (const [x, z] of [
      [-0.8, -0.5],
      [-0.8, 0.5],
      [0.8, -0.5],
      [0.8, 0.5],
    ]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.28, 0.7, 7),
        mats.hippo,
      );
      leg.position.set(x, 0.35, z);
      h.add(leg);
    }
    return h;
  }

  // ── Balls ──────────────────────────────────────────────────────────────────
  const ballGeo = new THREE.SphereGeometry(BALL_R, 20, 14);
  function makeBall(color, { ghost = false, label = null } = {}) {
    const m = new THREE.Mesh(
      ballGeo,
      new THREE.MeshLambertMaterial({
        color,
        transparent: ghost,
        opacity: ghost ? 0.55 : 1,
        emissive: ghost ? color : 0x000000,
        emissiveIntensity: ghost ? 0.35 : 0,
      }),
    );
    m.castShadow = !ghost;
    if (label) {
      const tag = nameTag(label, color);
      tag.position.y = 0.5;
      m.add(tag);
    }
    scene.add(m);
    return m;
  }

  function nameTag(text, color) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 64;
    const g = c.getContext("2d");
    g.font = "600 34px system-ui, -apple-system, sans-serif";
    const w = Math.min(244, g.measureText(text).width + 28);
    g.fillStyle = "rgba(10,16,12,0.72)";
    roundRect(g, (256 - w) / 2, 8, w, 48, 22);
    g.fill();
    g.fillStyle = "#" + new THREE.Color(color).getHexString();
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 128, 33, 230);
    const tex = new THREE.CanvasTexture(c);
    const s = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, depthTest: false }),
    );
    s.scale.set(1.2, 0.3, 1);
    s.renderOrder = 10;
    return s;
  }

  function removeBall(m) {
    if (!m) return;
    scene.remove(m);
    m.material.dispose();
    m.children.forEach((c) => {
      c.material?.map?.dispose();
      c.material?.dispose();
    });
  }

  // ── The aim: an arrow from the ball, longer and redder with power ─────────
  const aim = new THREE.Group();
  const aimMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
  });
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.06), aimMat);
  shaft.rotation.x = -Math.PI / 2;
  shaft.renderOrder = 5;
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.14, 3), aimMat);
  head.rotation.x = -Math.PI / 2;
  head.renderOrder = 5;
  aim.add(shaft, head);
  aim.visible = false;
  scene.add(aim);

  function showAim(x, y, z, angle, power) {
    const len = 0.6 + power * 4.2;
    aim.visible = true;
    aim.position.set(x, y + 0.03, z);
    aim.rotation.y = -angle;
    shaft.scale.x = len;
    shaft.position.set(BALL_R + len / 2, 0, 0);
    head.position.set(BALL_R + len + 0.05, 0, 0);
    aimMat.color.setHSL(0.33 - power * 0.33, 0.95, 0.6);
  }
  const hideAim = () => (aim.visible = false);

  // A faint ring round your own ball while it waits: at real size it is a
  // small thing on a phone.
  const mark = new THREE.Mesh(
    new THREE.RingGeometry(BALL_R * 1.9, BALL_R * 2.3, 32),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    }),
  );
  mark.rotation.x = -Math.PI / 2;
  mark.renderOrder = 4;
  mark.visible = false;
  scene.add(mark);
  function showMark(x, y, z) {
    mark.visible = true;
    mark.position.set(x, y + 0.006, z);
  }
  const hideMark = () => (mark.visible = false);

  // Moving parts and the flag, at hole tick k.
  let lastT = 0;
  function animate(k, t) {
    puffTick(Math.min(0.1, Math.max(0, t - lastT)));
    lastT = t;
    for (const { s, mesh } of live.spinners)
      mesh.rotation.y = -spinnerAngle(s, k, DT);
    for (const { g, mesh } of live.gates) {
      const off = gateOffset(g, k, DT);
      mesh.position.x = g.x + g.axis[0] * off;
      mesh.position.z = g.z + g.axis[1] * off;
    }
    if (live.blimp) {
      const { b, mesh, bar } = live.blimp;
      const at = blimpAt(b, k);
      // The gondola's floor at the timetable's height; a gentle bob.
      mesh.position.set(at.x, at.y - 0.02 + Math.sin(t * 1.3) * 0.03, at.z);
      bar.visible = at.leg !== "dock";
    }
    for (const { st, hub } of live.sails)
      hub.rotation.x = sailAngle(st.blades, k, DT);
    if (live.flag) live.flag.rotation.y = Math.sin(t * 2.1) * 0.35;
    mark.material.opacity = 0.35 + 0.2 * Math.sin(t * 3);
  }

  // ── Things in the way ──────────────────────────────────────────────────────
  // The big things (buildings, the ship, the windmill, trees and hippos, the
  // blimp) fade to FADE_TO when they stand between the camera and the ball,
  // or the camera is inside one, and come back when they don't, easing at
  // FADE_RATE a second. A fading thing gets its own transparent copies of
  // its materials (the shared ones stay as they are) until it is whole again.
  // The low things (rails, bumpers, spinners, gates) fade too, but only down
  // the sights: the chase camera looks over them, where the sight is low
  // enough for one to hide the ball.
  // Only the picture: the course and the physics never see it.
  const FADE_TO = 0.15;
  const FADE_RATE = 8;
  const occRay = new THREE.Raycaster();
  const occBox = new THREE.Box3();
  const occTo = new THREE.Vector3();
  const occDir = new THREE.Vector3();

  // `at` is the ball (null: nothing to keep in sight, so all come back), and
  // `sighted` is whether the view is down the sights.
  function occlude(cam, at, dt, sighted = false) {
    for (const o of blockers) {
      occBox.setFromObject(o);
      const inWay =
        at &&
        (occBox.containsPoint(cam.position) ||
          hides(o, cam, at, 0) ||
          hides(o, cam, at, 0.35));
      fade(o, inWay ? FADE_TO : 1, dt);
    }
    // All of the ball, top to bottom, shows over them or through them.
    for (const o of lows) {
      const inWay =
        at &&
        sighted &&
        (hides(o, cam, at, -BALL_R * 0.8) || hides(o, cam, at, BALL_R));
      fade(o, inWay ? FADE_TO : 1, dt);
    }
  }
  // Whether `o` is between the camera and the point `lift` above the ball.
  function hides(o, cam, at, lift) {
    occTo.set(at.x, at.y + lift, at.z);
    occDir.subVectors(occTo, cam.position);
    const far = occDir.length() - 0.05;
    if (far <= 0) return false;
    occRay.set(cam.position, occDir.normalize());
    occRay.far = far;
    return occRay.intersectObject(o, true).length > 0;
  }
  function fade(o, want, dt) {
    const u = o.userData;
    const was = u.fade ?? 1;
    if (was === want) return;
    let f = was + (want - was) * (1 - Math.exp(-dt * FADE_RATE));
    if (Math.abs(f - want) < 0.01) f = want;
    u.fade = f;
    if (!u.faded) {
      u.faded = true;
      o.traverse((m) => {
        if (!m.isMesh) return;
        m.userData.mat0 = m.material;
        m.material = Array.isArray(m.material)
          ? m.material.map(seeThrough)
          : seeThrough(m.material);
      });
    }
    o.traverse((m) => {
      if (!m.isMesh) return;
      for (const mat of [].concat(m.material))
        mat.opacity = mat.userData.op0 * f;
    });
    if (f === 1) {
      u.faded = false;
      o.traverse((m) => {
        if (!m.isMesh || !m.userData.mat0) return;
        for (const mat of [].concat(m.material)) mat.dispose();
        m.material = m.userData.mat0;
        delete m.userData.mat0;
      });
    }
  }

  function seeThrough(mat) {
    const c = mat.clone();
    c.userData.op0 = mat.opacity;
    c.transparent = true;
    c.depthWrite = false;
    return c;
  }

  function resize(w, h) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  return {
    scene,
    camera,
    sun,
    build,
    makeBall,
    removeBall,
    showAim,
    hideAim,
    showMark,
    hideMark,
    animate,
    puff,
    occlude,
    resize,
  };
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
