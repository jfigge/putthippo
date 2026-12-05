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
  CUP_DEPTH,
  COLORS,
  DT,
  GRASS_Y,
} from "./constants.js";
import {
  heightAt,
  slopeAt,
  tileAt,
  gapAt,
  feltOf,
  spinnerAngle,
  gateOffset,
  sailAngle,
  SAILS,
  DOOR_W,
  STRUCT_FRONT,
  STRUCT_BACK,
  LANE_HALF,
  PLANK,
  LIGHTHOUSE,
  blimpAt,
  trackAt,
  trackFrame,
  COASTER,
  flagAt,
  lampAngle,
  BOWL,
  jawAt,
  loopTrack,
  LOOP,
} from "./course.js";
import { mulberry32 } from "./rng.js";

const BASE_Y = GRASS_Y; // how far down a tile's sides reach: the grass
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

  // The sky: a dome that pales from blue overhead to the haze's own colour
  // at the horizon (so the far grass fades into it), with the sun where
  // the light comes from. It goes where the camera goes, so it is always
  // far away. Clouds drift over the trees, well clear of the course.
  const heavens = new THREE.Group();
  {
    const g = new THREE.SphereGeometry(500, 32, 16);
    const pos = g.attributes.position;
    const low = new THREE.Color(0x9fd8ff),
      high = new THREE.Color(0x3d8fe6),
      c = new THREE.Color();
    const tint = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const up = Math.max(0, pos.getY(v) / 500);
      c.lerpColors(low, high, Math.pow(up, 0.55)).toArray(tint, v * 3);
    }
    g.setAttribute("color", new THREE.BufferAttribute(tint, 3));
    const dome = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      }),
    );
    dome.renderOrder = -2;
    const disc = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow([
          [0, "rgba(255,255,255,1)"],
          [0.16, "rgba(255,252,232,1)"],
          [0.22, "rgba(255,244,200,0.55)"],
          [1, "rgba(255,240,190,0)"],
        ]),
        fog: false,
        depthWrite: false,
      }),
    );
    disc.position.copy(sun.position).normalize().multiplyScalar(460);
    disc.scale.setScalar(150);
    disc.renderOrder = -1;
    heavens.add(dome, disc);
    scene.add(heavens);
  }
  const clouds = [];
  {
    const r = mulberry32(0xc10d);
    const puffy = new THREE.IcosahedronGeometry(1, 1);
    const white = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x7c8690,
      flatShading: true,
      fog: false,
    });
    for (let i = 0; i < 11; i++) {
      const cloud = new THREE.Group();
      const n = r.int(3, 5),
        size = r.range(7, 13);
      for (let k = 0; k < n; k++) {
        const lump = new THREE.Mesh(puffy, white);
        const s = size * r.range(0.55, 1) * (k === 0 ? 1 : 0.8);
        lump.scale.set(s * 1.25, s * 0.55, s);
        lump.position.set(
          (k - (n - 1) / 2) * size * 0.85,
          r.range(-0.1, 0.25) * size,
          r.range(-0.3, 0.3) * size,
        );
        cloud.add(lump);
      }
      // Round the course at a distance, never over it.
      const a = ((i + r.range(0, 0.7)) / 11) * Math.PI * 2,
        d = r.range(130, 240);
      cloud.position.set(Math.cos(a) * d, r.range(34, 78), Math.sin(a) * d);
      cloud.rotation.y = r.range(0, Math.PI);
      cloud.userData.drift = r.range(0.5, 1.3);
      scene.add(cloud);
      clouds.push(cloud);
    }
  }

  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(160, 48),
    new THREE.MeshLambertMaterial({ color: COLORS.grass }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = BASE_Y;
  ground.receiveShadow = true;
  scene.add(ground);

  // Sand and water are painted, not flat: grains and rake lines, ripples
  // that drift. Drawn once here from a fixed seed, so every machine paints
  // them alike (scene.js may draw randomness, but needn't).
  const sandTex = painted(sandPaint);
  const waterTex = painted(waterPaint);
  const pondTex = waterTex.clone();
  pondTex.needsUpdate = true;
  pondTex.repeat.set(5, 3);
  // A belt's rubber, chevrons pointing the way it runs; each belt its own
  // copy, to slide at its own speed (animate).
  const beltTex = painted(beltPaint);

  const mats = {
    felt: new THREE.MeshLambertMaterial({ color: COLORS.felt }),
    feltDark: new THREE.MeshLambertMaterial({ color: COLORS.feltDark }),
    side: new THREE.MeshLambertMaterial({ color: 0x7a5534 }),
    rail: new THREE.MeshLambertMaterial({ color: COLORS.rail }),
    railTop: new THREE.MeshLambertMaterial({ color: COLORS.railTop }),
    tee: new THREE.MeshLambertMaterial({ color: 0x1f7a33 }),
    cup: new THREE.MeshBasicMaterial({ color: COLORS.cup }),
    lip: new THREE.MeshBasicMaterial({ color: 0xe8efe4 }),
    // Inside the cup: the liner's white band at the top, darker down it.
    liner: new THREE.MeshLambertMaterial({
      color: 0xe8efe4,
      side: THREE.BackSide,
    }),
    well: new THREE.MeshLambertMaterial({
      color: 0x2a2f2a,
      side: THREE.BackSide,
    }),
    none: new THREE.MeshBasicMaterial({ visible: false }),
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
    sand: new THREE.MeshLambertMaterial({ map: sandTex }),
    water: new THREE.MeshLambertMaterial({
      map: waterTex,
      transparent: true,
      opacity: 0.92,
    }),
    shore: new THREE.MeshLambertMaterial({ color: COLORS.shore }),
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
    // Pipes are open tubes, seen from inside as well as out.
    pipe: new THREE.MeshLambertMaterial({
      color: 0x5f8f3a,
      side: THREE.DoubleSide,
    }),
    // A tunnel pipe (third generator), mouth and outlet alike: corrugated
    // orange, so it reads against the felt and the two are seen as one.
    tunnel: new THREE.MeshLambertMaterial({
      color: 0xe08a2c,
      side: THREE.DoubleSide,
    }),
    tunnelRib: new THREE.MeshLambertMaterial({ color: 0xa85a16 }),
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
    pond: new THREE.MeshLambertMaterial({ map: pondTex, color: 0xcfe6ff }),
    // A pirate ship's red flag: back at you.
    redFlag: new THREE.MeshLambertMaterial({
      color: 0xd8241c,
      side: THREE.DoubleSide,
    }),
    // The lighthouse: its stripes, its lamp and the beam.
    lightRed: new THREE.MeshLambertMaterial({ color: 0xc8322a }),
    lamp: new THREE.MeshBasicMaterial({ color: 0xfff2a8 }),
    beam: new THREE.MeshBasicMaterial({
      color: 0xfff3b0,
      transparent: true,
      opacity: 0.2,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    // The jump's chasm: rock, and dark below.
    chasm: new THREE.MeshLambertMaterial({
      color: 0x5b4a3a,
      flatShading: true,
    }),
    // A barn door that leads on: the faintest warm glow round its edge, and
    // a lit skylight over it, seen from above.
    hint: new THREE.MeshBasicMaterial({
      color: 0xffe7a0,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    skyLit: new THREE.MeshLambertMaterial({
      color: 0x8f9ea8,
      emissive: 0xffd27a,
      emissiveIntensity: 0.22,
    }),
    skyDark: new THREE.MeshLambertMaterial({ color: 0x77858f }),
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
    // The fourth generator's: the yawning hippo's mud bank, its gums and
    // the dark of its throat.
    mud: new THREE.MeshLambertMaterial({ color: 0x6b4a2f, flatShading: true }),
    gum: new THREE.MeshLambertMaterial({ color: 0xe08a9a }),
    throat: new THREE.MeshLambertMaterial({
      color: 0x7a2030,
      emissive: 0x2a0810,
    }),
    // The third generator's: a bowl's white lip, a volcano's crater rock,
    // the coaster's red rails, and the lava a volcano throws.
    lipLine: new THREE.MeshLambertMaterial({ color: 0xf4f1e6 }),
    crater: new THREE.MeshLambertMaterial({
      color: 0x6a3a26,
      emissive: 0x3a1206,
    }),
    track: new THREE.MeshLambertMaterial({ color: 0xd8342c }),
    lava: new THREE.MeshBasicMaterial({
      color: 0xff4d00,
      transparent: true,
      opacity: 1,
    }),
  };

  let group = null;
  let live = {
    spinners: [],
    gates: [],
    flag: null,
    sails: [],
    blimp: null,
    flags: [],
    lamps: [],
    pin: [],
    belts: [],
    jaws: [],
  };
  let blockers = []; // what may fade when it is in the way (occlude)
  let lows = []; // and what may only down the sights: rails, bumpers, gates

  // What a hole's mesh holds that the next hole won't use: its geometry, a
  // material and texture made for it alone (`own`: a belt's), and the
  // see-through copies a fade had swapped in (fade). The shared `mats` stay.
  function scrap(o) {
    o.geometry?.dispose();
    if (!o.isMesh) return;
    const mine = (m) => {
      m.map?.dispose();
      m.dispose();
    };
    if (o.userData.mat0) {
      for (const m of [].concat(o.material)) m.dispose();
      if (o.userData.own) [].concat(o.userData.mat0).forEach(mine);
    } else if (o.userData.own) [].concat(o.material).forEach(mine);
  }

  function build(hole) {
    if (group) {
      if (group.userData.extra) scene.remove(group.userData.extra);
      scene.remove(group);
      // The blimp or the coaster's car stands in the scene, not the group.
      for (const root of [group, group.userData.extra]) root?.traverse(scrap);
    }
    group = new THREE.Group();
    live = {
      spinners: [],
      gates: [],
      flag: null,
      sails: [],
      blimp: null,
      flags: [],
      lamps: [],
      pin: [],
      belts: [],
      jaws: [],
    };
    blockers = [];
    lows = [];

    hole.tiles.forEach((t, i) =>
      group.add(
        t.bridge
          ? bridgeMesh(t)
          : t.jump
            ? jumpMesh(t, i)
            : tileMesh(hole, t, i),
      ),
    );
    if (hole.blimp)
      (hole.blimp.kind === "coaster" ? coasterParts : blimpParts)(
        hole,
        hole.blimp,
      );
    hole.tiles.forEach((t) => {
      if (t.belt) group.add(beltMesh(t));
      if (t.bowl) group.add(bowlMarks(t));
    });
    for (const l of hole.loops || []) {
      const m = loopMesh(hole, l);
      group.add(m);
      blockers.push(m);
    }
    for (const p of hole.pipes || []) {
      const m = culvert(hole, p);
      group.add(m, pipeMesh(hole, p.exit, mats.tunnel));
      lows.push(m);
    }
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

    // The cup: a real hole in the last tile's felt (tileMesh), lined, a
    // ball's fall deep, with its flag and the pole's shadow-casting pennant.
    const cy = heightAt(hole, hole.cup.x, hole.cup.z);
    const band = 0.06;
    for (const [mat, y0, y1] of [
      [mats.liner, cy - band, cy],
      [mats.well, cy - CUP_DEPTH, cy - band],
    ]) {
      const wall = new THREE.Mesh(
        new THREE.CylinderGeometry(CUP_R, CUP_R, y1 - y0, 32, 1, true),
        mat,
      );
      wall.position.set(hole.cup.x, (y0 + y1) / 2, hole.cup.z);
      wall.receiveShadow = true;
      group.add(wall);
    }
    const bottom = new THREE.Mesh(
      new THREE.CircleGeometry(CUP_R, 32),
      mats.cup,
    );
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.set(hole.cup.x, cy - CUP_DEPTH, hole.cup.z);
    group.add(bottom);
    // A real cup is small: a pale edge round it so it reads from afar.
    const lip = new THREE.Mesh(
      new THREE.RingGeometry(CUP_R, CUP_R + 0.025, 32),
      mats.lip,
    );
    lip.rotation.x = -Math.PI / 2;
    lip.position.set(hole.cup.x, cy + 0.004, hole.cup.z);
    group.add(lip);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 2.3 + CUP_DEPTH, 8),
      mats.pole,
    );
    pole.position.set(hole.cup.x, cy + (2.3 - CUP_DEPTH) / 2, hole.cup.z);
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
    live.pin = [pole, flag];

    for (const s of hole.sands)
      group.add(patch(hole, s, mats.sand, 0.014, 1.6));
    for (const w of hole.waters) {
      group.add(patch(hole, w, mats.water, 0.016, 2.2));
      // A stone edge, so a pool of any size reads at a glance.
      const rim = new THREE.Mesh(
        new THREE.RingGeometry(w.r, w.r + 0.06, 40),
        mats.shore,
      );
      rim.rotation.x = -Math.PI / 2;
      rim.position.set(w.x, heightAt(hole, w.x, w.z) + 0.017, w.z);
      rim.receiveShadow = true;
      group.add(rim);
    }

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

  // A tile is a box whose top follows the felt: flat, sloping on a ramp,
  // or (finely cut, so the light shows its shape) rolled into rollers or
  // moguls. Alternate tiles take the darker felt, so the lane reads as
  // squares.
  function tileMesh(hole, t, i) {
    const n = t.moguls ? 96 : t.bowl ? 64 : t.rollers ? 56 : t.camber ? 24 : 1;
    const g = new THREE.BoxGeometry(TILE, 1, TILE, n, 1, n);
    const pos = g.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const top = pos.getY(v) > 0;
      const x = t.cx + pos.getX(v) * 0.999,
        z = t.cz + pos.getZ(v) * 0.999;
      pos.setY(v, top ? feltAt(t, x, z) : BASE_Y);
    }
    g.computeVertexNormals();
    const top = i % 2 ? mats.feltDark : mats.felt;
    // The cup's tile (always flat) has its felt laid separately, with the
    // cup cut out of it.
    const cupped = i === hole.tiles.length - 1 && !t.ramp;
    const m = new THREE.Mesh(g, [
      mats.side,
      mats.side,
      cupped ? mats.none : top,
      mats.side,
      mats.side,
      mats.side,
    ]);
    m.position.set(t.cx, 0, t.cz);
    m.receiveShadow = true;
    if (!cupped) return m;
    const H = TILE / 2;
    const felt = new THREE.Shape();
    felt.moveTo(-H, -H);
    felt.lineTo(H, -H);
    felt.lineTo(H, H);
    felt.lineTo(-H, H);
    felt.closePath();
    const hole2 = new THREE.Path();
    // Shape y runs to world −z once laid flat.
    hole2.absarc(
      hole.cup.x - t.cx,
      -(hole.cup.z - t.cz),
      CUP_R,
      0,
      Math.PI * 2,
      true,
    );
    felt.holes.push(hole2);
    const sheet = new THREE.Mesh(new THREE.ShapeGeometry(felt, 40), top);
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = t.level * STEP_H;
    sheet.receiveShadow = true;
    m.add(sheet);
    return m;
  }

  const feltAt = feltOf;

  // A jump's tile: the flat run-up, the kicker (planks, a hazard edge at the
  // lip), and the chasm from the lip to the tile's far edge: rock sides
  // dropping away and darkness below. The far cliff is the next tile's side.
  function jumpMesh(t, i) {
    const j = t.jump;
    const g = laneFrame(t.cx, 0, t.cz, j.dir);
    const y0 = t.level * STEP_H,
      foot = j.lip - j.len,
      gap = TILE / 2 - j.lip;
    g.add(slab(-TILE / 2, foot, y0, y0, i % 2 ? mats.feltDark : mats.felt));
    g.add(slab(foot, j.lip, y0, y0 + j.rise, mats.plank));
    const tilt = Math.atan2(j.rise, j.len);
    for (let k = 1; k < 6; k++) {
      const a = foot + (j.len * k) / 6;
      const slat = box(
        0.035,
        0.02,
        TILE - 0.2,
        mats.hullDark,
        a,
        y0 + (j.rise * k) / 6 + 0.01,
        0,
      );
      slat.rotation.z = tilt;
      g.add(slat);
    }
    for (let k = 0; k < 8; k++)
      g.add(
        box(
          0.05,
          0.03,
          TILE / 8 - 0.02,
          k % 2 ? mats.iron : mats.bumper,
          j.lip - 0.025,
          y0 + j.rise + 0.012,
          -TILE / 2 + (TILE / 8) * (k + 0.5),
        ),
      );
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(gap, TILE), mats.deep);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(j.lip + gap / 2, BASE_Y + 0.02, 0);
    g.add(floor);
    for (const s of [-1, 1]) {
      const rock = box(
        gap,
        y0 - 0.12 - BASE_Y,
        0.3,
        mats.chasm,
        j.lip + gap / 2,
        (y0 - 0.12 + BASE_Y) / 2,
        s * (TILE / 2 - 0.15),
      );
      g.add(rock);
    }
    return g;
  }

  // A block of lane in a lane frame, from a0 to a1 along it, rail to rail
  // across, its top rising straight from ya to yb, its sides down to BASE_Y.
  function slab(a0, a1, ya, yb, top) {
    const len = a1 - a0;
    const geo = new THREE.BoxGeometry(len, 1, TILE);
    const pos = geo.attributes.position;
    for (let v = 0; v < pos.count; v++) {
      const u = pos.getX(v) / len + 0.5;
      pos.setY(v, pos.getY(v) > 0 ? ya + (yb - ya) * u : BASE_Y);
    }
    geo.translate(a0 + len / 2, 0, 0);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, [
      mats.side,
      mats.side,
      top,
      mats.side,
      mats.side,
      mats.side,
    ]);
    m.receiveShadow = true;
    m.castShadow = true;
    return m;
  }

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
    // A doorway on the felt is cut a little below it, so the tunnel's floor
    // sits under the felt rather than level with it (where the two fought
    // to be drawn, and flickered) and the felt runs in.
    const sink = y0 === 0 ? 0.03 : 0;
    for (const c of doors)
      shape.holes.push(
        doorOutline(THREE.Path, sgn * c, w, y0 - sink, h + sink, arch),
      );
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
          y0 - sink,
          h + 0.035 + sink,
          arch,
        );
        f.holes.push(
          doorOutline(THREE.Path, sgn * c, w, y0 - sink, h + sink, arch),
        );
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
      barnHints(g, st);
      g.add(box(0.04, 0.5, 0.6, mats.door, fx, 1.25, 0));
      for (const s of [-1, 1]) {
        const x = box(0.03, 0.7, 0.03, mats.trim, fx - 0.02, 1.25, 0);
        x.rotation.x = s * 0.88;
        g.add(x);
      }
    } else if (st.kind === "hippo") {
      hippoParts(g, st, walls);
    } else if (st.kind === "ship") {
      shipParts(g, D, W, fx, bx, hole, st);
    } else if (st.kind === "lighthouse") {
      lighthouseParts(g, hole, st);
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
      hub.position.set(STRUCT_FRONT - 0.14, SAILS.hub, 0);
      const boss = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.2, 10),
        mats.hub,
      );
      boss.rotation.z = Math.PI / 2;
      hub.add(boss);
      for (let k = 0; k < 4; k++) {
        const arm = new THREE.Group();
        arm.rotation.x = (k * Math.PI) / 2;
        arm.add(...sailParts());
        hub.add(arm);
      }
      g.add(hub);
      live.sails.push({ st, hub });
    }
    return g;
  }

  // The yawning hippo: a mud bank rail to rail, and the hippo wallowing in
  // it with its head out over the door, which is its mouth. Its upper jaw
  // swings on the hole's clock (animate): shut, the muzzle lies on the felt
  // where physics.js has a bumper; open, the way in shows.
  function hippoParts(g, st, walls) {
    walls(0.5, 0.44, true, mats.mud, mats.throat, mats.hippoDark);
    const F = STRUCT_FRONT;
    const blob = (r, sx, sy, sz, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 9), mat);
      m.scale.set(sx, sy, sz);
      m.position.set(x, y, z);
      m.castShadow = true;
      return m;
    };
    g.add(blob(1, 1, 0.62, 0.85, mats.hippo, 0.25, 0.62, 0)); // its back
    g.add(blob(0.5, 1, 0.8, 1.05, mats.hippo, F + 0.05, 0.82, 0)); // its head
    for (const z of [-0.32, 0.32]) {
      g.add(blob(0.11, 1, 1, 1, mats.hippoDark, F + 0.2, 1.24, z));
      g.add(blob(0.06, 1, 1, 1, mats.cup, F - 0.26, 1.06, z * 0.85));
    }
    // The lower jaw lies on the felt; the ball rolls in over it.
    g.add(blob(0.34, 1, 0.08, 1.2, mats.gum, F - 0.12, 0.004, 0));
    const jaw = new THREE.Group();
    jaw.position.set(F + 0.08, 0.6, 0);
    jaw.add(blob(0.34, 1, 0.75, 1.25, mats.hippo, -0.2, -0.27, 0));
    jaw.add(blob(0.3, 1, 0.1, 1.15, mats.gum, -0.2, -0.5, 0));
    for (const z of [-0.15, 0.15]) {
      jaw.add(blob(0.045, 1, 1, 1, mats.hippoDark, -0.44, -0.1, z));
      const tooth = box(0.06, 0.12, 0.06, mats.lipLine, -0.42, -0.52, z * 1.2);
      jaw.add(tooth);
    }
    g.add(jaw);
    live.jaws.push({ st, jaw });
  }

  // A loop-the-loop (course.js LOOP): two low board walls rail to rail,
  // each with its mouth, and between them the track, two red rails on
  // steel ties, in at one mouth, up and over, and out of the other; a frame
  // over the top holds it up.
  function loopMesh(hole, l) {
    const t = hole.tiles[l.tile];
    const g = laneFrame(l.x, t.level * STEP_H, l.z, l.dir);
    for (const s of [-1, 1]) {
      const a = -s * LOOP.mouth,
        c = s * l.side * LOOP.aside;
      for (const [c0, c1] of [
        [-LANE_HALF, c - LOOP.half],
        [c + LOOP.half, LANE_HALF],
      ])
        g.add(
          box(0.08, LOOP.h, c1 - c0, mats.plank, a, LOOP.h / 2, (c0 + c1) / 2),
        );
      // A post each side of the mouth.
      for (const e of [-1, 1])
        g.add(
          box(
            0.1,
            LOOP.h + 0.08,
            0.1,
            mats.post,
            a,
            (LOOP.h + 0.08) / 2,
            c + e * (LOOP.half + 0.05),
          ),
        );
    }
    const N = 96;
    const at = Array.from({ length: N + 1 }, (_, i) => loopTrack(l, i / N));
    for (const off of [-0.11, 0.11]) {
      const rail = new THREE.Mesh(
        new THREE.TubeGeometry(
          new THREE.CatmullRomCurve3(
            at.map((p) => new THREE.Vector3(p.a, p.y + 0.03, p.c + off)),
          ),
          N,
          0.025,
          6,
        ),
        mats.track,
      );
      rail.castShadow = true;
      g.add(rail);
    }
    for (let i = 3; i < N; i += 6) {
      const p = at[i];
      const tie = box(0.05, 0.02, 0.3, mats.steel, p.a, p.y + 0.02, p.c);
      tie.rotation.z = Math.atan2(-p.na, p.ny);
      g.add(tie);
    }
    // The frame: a post each side of the loop and a bar over its top.
    const top = 2 * l.r + 0.12,
      wide = LOOP.aside + 0.42;
    for (const s of [-1, 1])
      g.add(box(0.08, top, 0.08, mats.steel, 0, top / 2, s * wide));
    g.add(box(0.08, 0.08, wide * 2 + 0.08, mats.steel, 0, top, 0));
    return g;
  }

  // A windmill sail (course.js SAILS), down its arm (−y) from the hub: a
  // tapered cloth on a spar, wide at the tip, which is edged red.
  function sailParts() {
    const S = SAILS,
      edge = 0.12;
    const cloth = new THREE.Shape();
    cloth.moveTo(-S.inner / 2, -S.from);
    cloth.lineTo(S.inner / 2, -S.from);
    cloth.lineTo(S.outer / 2, -(S.to - edge));
    cloth.lineTo(-S.outer / 2, -(S.to - edge));
    cloth.closePath();
    const out = [];
    const flat = (shape, mat) => {
      const m = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth: 0.025, bevelEnabled: false }),
        mat,
      );
      // The shape's width (x) across the arm (z), its thickness along x.
      m.rotation.y = Math.PI / 2;
      m.position.x = -0.0125;
      m.castShadow = true;
      out.push(m);
    };
    flat(cloth, mats.sail);
    const tip = new THREE.Shape();
    tip.moveTo(-S.outer / 2, -(S.to - edge));
    tip.lineTo(S.outer / 2, -(S.to - edge));
    tip.lineTo(S.outer / 2, -S.to);
    tip.lineTo(-S.outer / 2, -S.to);
    tip.closePath();
    flat(tip, mats.spinner);
    const spar = new THREE.Mesh(
      new THREE.BoxGeometry(0.035, S.to - 0.05, 0.035),
      mats.post,
    );
    spar.position.set(0.02, -(S.to - 0.05) / 2, 0);
    spar.castShadow = true;
    out.push(spar);
    return out;
  }

  // Which barn doors lead on, for those who look: a faint warm glow round
  // the edge of each that does (light from the way through), and a skylight
  // over every door on the roof's front slope, lit over the ones that lead
  // on and dark over the ones that send you back, plain from overhead.
  function barnHints(g, st) {
    const slope = Math.atan2(0.4, 0.72);
    for (const d of st.doors) {
      const on = d.exit.kind === "onward";
      if (on) {
        const glow = doorOutline(THREE.Shape, -d.c, DOOR_W + 0.26, 0, 0.79);
        glow.holes.push(doorOutline(THREE.Path, -d.c, DOOR_W + 0.08, 0, 0.7));
        const m = new THREE.Mesh(new THREE.ShapeGeometry(glow), mats.hint);
        m.rotation.y = Math.PI / 2;
        m.position.x = STRUCT_FRONT - 0.07;
        m.renderOrder = 3;
        g.add(m);
      }
      const sky = box(
        0.3,
        0.02,
        0.34,
        on ? mats.skyLit : mats.skyDark,
        -0.36 - Math.sin(slope) * 0.012,
        1.6 + 0.75 + Math.cos(slope) * 0.012,
        d.c,
      );
      sky.rotation.z = slope;
      sky.castShadow = false;
      g.add(sky);
    }
  }

  // A lighthouse on a harbour wall across the lane: a square stone base
  // with its door toward the tee, the wall on from its back corners to the
  // rails, a red-and-white tower, the gallery and the lamp, whose beam
  // (turning with lampAngle) reaches down to where a ball going in the
  // door now would land.
  function lighthouseParts(g, hole, st) {
    const L = LIGHTHOUSE,
      B = L.base,
      f = L.at - B,
      b = L.at + B;
    g.add(
      doorWall({
        width: 2 * B,
        height: L.baseH,
        doors: [0],
        h: 0.56,
        arch: true,
        at: f,
        mat: mats.stone,
        inner: mats.stoneIn,
        frame: mats.stoneLight,
      }),
    );
    g.add(
      box(
        2 * B - RECESS,
        L.baseH,
        2 * B,
        mats.stone,
        L.at + RECESS / 2,
        L.baseH / 2,
        0,
      ),
    );
    g.add(
      box(
        2 * B + 0.1,
        0.07,
        2 * B + 0.1,
        mats.stoneLight,
        L.at,
        L.baseH + 0.035,
        0,
      ),
    );
    const run = LANE_HALF - B;
    for (const s of [-1, 1]) {
      g.add(
        box(0.16, L.wallH, run, mats.stone, b, L.wallH / 2, s * (B + run / 2)),
      );
      g.add(
        box(
          0.22,
          0.06,
          run,
          mats.stoneLight,
          b,
          L.wallH + 0.03,
          s * (B + run / 2),
        ),
      );
    }
    // The tower, in bands, narrowing as it climbs.
    const y0 = L.baseH + 0.07,
      bands = 5,
      bh = (L.top - y0) / bands;
    for (let k = 0; k < bands; k++) {
      const r0 = 0.56 - 0.14 * (k / bands),
        r1 = 0.56 - 0.14 * ((k + 1) / bands);
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(r1, r0, bh, 16),
        k % 2 ? mats.lightRed : mats.tower,
      );
      m.position.set(L.at, y0 + bh * (k + 0.5), 0);
      m.castShadow = true;
      g.add(m);
    }
    const gallery = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.5, 0.08, 16),
      mats.iron,
    );
    gallery.position.set(L.at, L.top, 0);
    const railing = new THREE.Mesh(
      new THREE.TorusGeometry(0.6, 0.015, 4, 24),
      mats.iron,
    );
    railing.rotation.x = Math.PI / 2;
    railing.position.set(L.at, L.top + 0.2, 0);
    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, 0.42, 12),
      mats.lamp,
    );
    lantern.position.set(L.at, L.top + 0.25, 0);
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(0.4, 0.38, 12),
      mats.lightRed,
    );
    cap.position.set(L.at, L.top + 0.65, 0);
    cap.castShadow = true;
    g.add(gallery, railing, lantern, cap);
    // The beam: in the scene's own frame, so lampAngle turns it directly.
    const t = hole.tiles[st.tile];
    const drop = L.top + 0.25 - 0.05,
      reach = L.land,
      len = Math.hypot(reach, drop);
    const geo = new THREE.ConeGeometry(0.5, len, 20, 1, true);
    geo.translate(0, -len / 2, 0);
    geo.rotateZ(Math.PI / 2);
    const beam = new THREE.Mesh(geo, mats.beam);
    beam.rotation.z = -Math.atan2(drop, reach);
    beam.renderOrder = 6;
    const pivot = new THREE.Group();
    pivot.position.set(st.tower.x, t.level * STEP_H + L.top + 0.25, st.tower.z);
    pivot.add(beam);
    group.add(pivot);
    live.lamps.push({ st, pivot });
  }

  // A pirate ship lying across the lane: hull rail to rail with its bow to
  // one side, a gangplank up to the hatch, cannons along both broadsides, a
  // mast with two sails and the black flag — or, on a ship that changes its
  // flag (exit.flag), a flagstaff with the flag run up and down it.
  function shipParts(g, D, W, fx, bx, hole, st) {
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
    const fl = st.doors[0].exit.flag;
    if (!fl) {
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(0.55, 0.36),
        mats.jolly,
      );
      flag.rotation.y = Math.PI / 2;
      flag.position.set(0.1, 0.95 + 3.0, 0.38);
      const skull = new THREE.Mesh(
        new THREE.CircleGeometry(0.07, 10),
        mats.trim,
      );
      skull.rotation.y = Math.PI / 2;
      skull.position.set(0.09, 0.95 + 3.02, 0.38);
      g.add(flag, skull);
      return;
    }
    // A flagstaff on the stern castle, low enough to see from the tee, and
    // a flag on its halyard: the black (with its skull) or the red,
    // whichever flagAt says, as high as it says.
    const sx = -0.3,
      sz = -W / 2 + 0.45;
    const staff = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.035, 1.4, 8),
      mats.post,
    );
    staff.position.set(sx, 1.45 + 0.7, sz);
    staff.castShadow = true;
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.05, 8, 6),
      mats.gold,
    );
    knob.position.set(sx, 1.45 + 1.42, sz);
    g.add(staff, knob);
    // Each in a group at the staff, so it can stream round it.
    const make = (mat, skull) => {
      const o = new THREE.Group();
      const cloth = new THREE.Mesh(
        new THREE.PlaneGeometry(0.62, 0.4, 4, 1),
        mat,
      );
      cloth.rotation.y = Math.PI / 2;
      cloth.position.z = 0.33;
      cloth.castShadow = true;
      o.add(cloth);
      if (skull)
        for (const s of [-1, 1]) {
          const sk = new THREE.Mesh(
            new THREE.CircleGeometry(0.08, 10),
            mats.trim,
          );
          sk.rotation.y = (s * Math.PI) / 2;
          sk.position.set(s * 0.01, 0.04, 0.33);
          o.add(sk);
          // And the crossed bones under it.
          for (const r of [-0.6, 0.6]) {
            const bone = box(
              0.012,
              0.025,
              0.22,
              mats.trim,
              s * 0.01,
              -0.09,
              0.33,
            );
            bone.rotation.x = r;
            bone.castShadow = false;
            o.add(bone);
          }
        }
      o.position.set(sx, 0, sz);
      g.add(o);
      return o;
    };
    live.flags.push({
      f: fl,
      seed: hole.seed,
      black: make(mats.jolly, true),
      red: make(mats.redFlag, false),
      y0: 1.62,
      y1: 2.62,
    });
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
  // A volcano's eruption, at its crater (x, y, z): a column of smoke, and
  // gobbets of lava thrown up and falling back all round. Only the picture.
  function erupt(x, y, z) {
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(puffGeo, mats.smoke.clone());
      m.position.set(x, y + 0.1, z);
      const a = i * 2.4;
      m.userData = {
        v: [Math.cos(a) * 0.3, 1.6 + i * 0.25, Math.sin(a) * 0.3],
        life: 0,
      };
      scene.add(m);
      puffs.push(m);
    }
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(puffGeo, mats.lava.clone());
      m.position.set(x, y + 0.05, z);
      const a = i * 2.39996,
        out = 0.8 + (i % 4) * 0.45;
      m.userData = {
        v: [Math.cos(a) * out, 3.2 + (i % 5) * 0.5, Math.sin(a) * out],
        life: 0,
        lava: true,
      };
      m.scale.setScalar(0.5);
      scene.add(m);
      puffs.push(m);
    }
  }
  function puffTick(dt) {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const m = puffs[i],
        u = m.userData;
      u.life += dt;
      if (u.lava) u.v[1] -= 9 * dt;
      m.position.x += u.v[0] * dt;
      m.position.y += u.v[1] * dt;
      m.position.z += u.v[2] * dt;
      // Lava glows whole as it flies and fades only as it comes down.
      if (u.lava)
        m.material.opacity = Math.max(0, Math.min(1, (0.85 - u.life) / 0.3));
      else {
        m.scale.setScalar(1 + u.life * 3);
        m.material.opacity = Math.max(0, 0.8 - u.life * 1.1);
      }
      if (u.life > (u.lava ? 0.85 : 0.75)) {
        scene.remove(m);
        m.material.dispose();
        puffs.splice(i, 1);
      }
    }
  }

  // ── The blimp and the coaster ──────────────────────────────────────────────
  // The ramp up to the rail, the dock beyond it, a pond under the route,
  // and the blimp itself (animated by the timetable). The ledge needs no
  // drawing: the next tile is simply a level lower.

  // The ramp up to the blimp's dock or the coaster's station, the pier
  // beyond the rail, and the barrier across its mouth (up while the blimp or
  // the car is away).
  function rampParts(hole, b) {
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
    return bar;
  }

  function blimpParts(hole, b) {
    const bar = rampParts(hole, b);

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

  // The roller coaster: its station (rampParts) in the corner's outside
  // rail, the track out over the grass and through its loop-the-loop on
  // posts, and the car, placed by the timetable.
  function coasterParts(hole, b) {
    const bar = rampParts(hole, b);
    // Two rails either side of the track's line, ties across, and a post
    // down to the grass every few ties (none inside the loop).
    const N = 120,
      pts = [];
    for (let k = 0; k <= N; k++) {
      const f = k / N;
      pts.push({ f, p: trackAt(b, f), fr: trackFrame(b, f) });
    }
    const { span } = COASTER.loop,
      f0 = (1 - span) / 2;
    for (const s of [-0.22, 0.22]) {
      const curve = new THREE.CatmullRomCurve3(
        pts.map(
          ({ p, fr }) =>
            new THREE.Vector3(
              p.x + fr.a[0] * s,
              p.y + fr.a[1] * s,
              p.z + fr.a[2] * s,
            ),
        ),
      );
      const rail = new THREE.Mesh(
        new THREE.TubeGeometry(curve, N * 2, 0.035, 6),
        mats.track,
      );
      rail.castShadow = true;
      group.add(rail);
    }
    const basis = new THREE.Matrix4();
    const vec = (v) => new THREE.Vector3(...v);
    pts.forEach(({ f, p, fr }, k) => {
      if (k % 2) return;
      // Under the rails, square across them: x along, y up, z across.
      const tie = box(0.06, 0.04, 0.56, mats.hullDark, 0, 0, 0);
      tie.position.set(
        p.x - fr.u[0] * 0.04,
        p.y - fr.u[1] * 0.04,
        p.z - fr.u[2] * 0.04,
      );
      basis.makeBasis(vec(fr.t), vec(fr.u), vec(fr.a).negate());
      tie.quaternion.setFromRotationMatrix(basis);
      group.add(tie);
      if (k % 8 === 4 && (f < f0 - 0.02 || f > f0 + span + 0.02)) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.07, p.y - BASE_Y, 6),
          mats.steel,
        );
        post.position.set(p.x, (p.y + BASE_Y) / 2 - 0.05, p.z);
        post.castShadow = true;
        group.add(post);
      }
    });
    // The loop's own legs: two posts either side of it.
    const foot = trackAt(b, f0),
      fr0 = trackFrame(b, f0);
    for (const s of [-0.5, 0.5]) {
      const x = foot.x + fr0.a[0] * s,
        z = foot.z + fr0.a[2] * s;
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.08, foot.y - BASE_Y, 6),
        mats.steel,
      );
      leg.position.set(x, (foot.y + BASE_Y) / 2 - 0.05, z);
      group.add(leg);
    }

    // The car: modelled along +z, up +y, so the track's frame turns it.
    const car = new THREE.Group();
    car.add(box(0.62, 0.26, 0.95, mats.track, 0, 0.13, 0));
    car.add(box(0.64, 0.04, 0.97, mats.trim, 0, 0.27, 0));
    car.add(box(0.56, 0.36, 0.08, mats.hullDark, 0, 0.34, -0.36));
    for (const x of [-0.26, 0.26])
      for (const z of [-0.32, 0.32]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10),
          mats.iron,
        );
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(x, 0.0, z);
        car.add(wheel);
      }
    scene.add(car);
    group.userData.extra = car;
    blockers.push(car);
    live.blimp = { b, mesh: car, bar, coaster: true };
  }

  // A belt: dark rubber in a steel frame, a roller at each end, and
  // chevrons that slide the way it runs (animate).
  function beltMesh(t) {
    const b = t.belt;
    const g = laneFrame(t.cx, t.level * STEP_H, t.cz, t.inDir);
    const w = b.c1 - b.c0,
      len = b.a1 - b.a0,
      mid = (b.c0 + b.c1) / 2,
      at = (b.a0 + b.a1) / 2;
    const tex = beltTex.clone();
    tex.needsUpdate = true;
    tex.repeat.set(len / 0.6, 1);
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(len, w),
      new THREE.MeshLambertMaterial({ map: tex }),
    );
    strip.userData.own = true; // its material and texture are this belt's
    strip.rotation.x = -Math.PI / 2;
    // Running back toward the tee, the chevrons point the other way.
    const on = b.dir[0] === t.inDir[0] && b.dir[1] === t.inDir[1];
    if (!on) strip.rotation.z = Math.PI;
    strip.position.set(at, 0.012, mid);
    strip.receiveShadow = true;
    g.add(strip);
    // A low steel frame along its sides, and a roller at either end.
    for (const c of [b.c0, b.c1])
      g.add(box(len, 0.03, 0.05, mats.steel, at, 0.015, c));
    for (const a of [b.a0, b.a1]) {
      const roller = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, w, 10),
        mats.steel,
      );
      roller.rotation.x = Math.PI / 2;
      roller.position.set(a, 0.015, mid);
      g.add(roller);
    }
    live.belts.push({ tex, speed: b.speed });
    return g;
  }

  // A bowl's white lip where it meets the felt, so it reads from afar; a
  // volcano's crater, rock-dark and warm.
  function bowlMarks(t) {
    const b = t.bowl;
    const g = new THREE.Group();
    const lip = new THREE.Mesh(
      new THREE.RingGeometry(b.r - 0.05, b.r, 48),
      mats.lipLine,
    );
    lip.rotation.x = -Math.PI / 2;
    lip.position.set(b.x, t.level * STEP_H + 0.006, b.z);
    lip.receiveShadow = true;
    g.add(lip);
    if (b.kind === "volcano") {
      const rc = b.r * BOWL.crater;
      const geo = new THREE.CircleGeometry(rc * 1.02, 32);
      const pos = geo.attributes.position;
      // Laid on the crater's own felt, a hair above it.
      for (let v = 0; v < pos.count; v++)
        pos.setZ(
          v,
          feltOf(t, b.x + pos.getX(v), b.z - pos.getY(v)) -
            t.level * STEP_H +
            0.008,
        );
      geo.computeVertexNormals();
      const crater = new THREE.Mesh(geo, mats.crater);
      crater.rotation.x = -Math.PI / 2;
      crater.position.set(b.x, t.level * STEP_H, b.z);
      g.add(crater);
    }
    return g;
  }

  // A tunnel pipe's culvert: a green pipe lying on the felt against the
  // rail, its open mouth to the tee, dark inside, capped at the far end.
  function culvert(hole, p) {
    const t = hole.tiles[p.tile];
    const g = new THREE.Group();
    g.position.set(p.x, t.level * STEP_H + p.half, p.z);
    // Along +x, away from the tee; its mouth at x = 0 faces the tee.
    g.rotation.y = -Math.atan2(p.dir[1], p.dir[0]);
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(p.half, p.half, p.len, 18, 1, true),
      mats.tunnel,
    );
    tube.rotation.z = Math.PI / 2;
    tube.position.x = p.len / 2;
    tube.castShadow = true;
    g.add(tube);
    // Ribs round it, as a corrugated drain's.
    for (let x = 0.22; x < p.len; x += 0.22) {
      const rib = new THREE.Mesh(
        new THREE.TorusGeometry(p.half + 0.012, 0.022, 6, 18),
        mats.tunnelRib,
      );
      rib.rotation.y = Math.PI / 2;
      rib.position.x = x;
      g.add(rib);
    }
    // A flared mouth, dark inside, so it reads as a way in from any side.
    const bell = new THREE.Mesh(
      new THREE.CylinderGeometry(p.half + 0.07, p.half, 0.12, 18, 1, true),
      mats.tunnel,
    );
    bell.rotation.z = Math.PI / 2;
    bell.position.x = -0.06;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(p.half + 0.07, 0.03, 6, 18),
      mats.tunnelRib,
    );
    rim.rotation.y = Math.PI / 2;
    rim.position.x = -0.12;
    const dark = new THREE.Mesh(
      new THREE.CircleGeometry(p.half - 0.01, 18),
      mats.door,
    );
    dark.rotation.y = -Math.PI / 2;
    dark.position.x = 0.12;
    const cap = new THREE.Mesh(
      new THREE.CircleGeometry(p.half, 18),
      mats.tunnel,
    );
    cap.rotation.y = Math.PI / 2;
    cap.position.x = p.len;
    g.add(bell, rim, dark, cap);
    // Two chevrons painted on the felt in front, pointing in.
    const chev = new THREE.Shape();
    chev.moveTo(0.12, 0);
    chev.lineTo(-0.08, 0.2);
    chev.lineTo(-0.16, 0.2);
    chev.lineTo(0.04, 0);
    chev.lineTo(-0.16, -0.2);
    chev.lineTo(-0.08, -0.2);
    chev.closePath();
    const chevGeo = new THREE.ShapeGeometry(chev);
    for (const x of [-0.5, -0.95]) {
      const m = new THREE.Mesh(chevGeo, mats.lipLine);
      m.scale.setScalar(1.5);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, -p.half + 0.007, 0);
      m.receiveShadow = true;
      g.add(m);
    }
    return g;
  }

  // A drain pipe in a rail, where a back-you-go door comes out.
  function pipeMesh(hole, ex, mat = mats.pipe) {
    const t = hole.tiles[ex.tileOut];
    const y = feltOf(t, ex.x, ex.z) + 0.14;
    const g = new THREE.Group();
    g.position.set(ex.x - ex.dx * 0.3, y, ex.z - ex.dz * 0.3);
    g.rotation.y = -Math.atan2(ex.dz, ex.dx);
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.6, 14, 1, true),
      mat,
    );
    tube.rotation.z = Math.PI / 2;
    tube.castShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 16), mat);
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

  // A round patch of sand or water, its texture laid in course units
  // (`scale` to a repeat) so a small pool and a large one show the same
  // ripples, not one stretched.
  function patch(hole, c, mat, lift, scale) {
    const geo = new THREE.CircleGeometry(c.r, 32);
    const pos = geo.attributes.position,
      uv = geo.attributes.uv;
    for (let v = 0; v < pos.count; v++)
      uv.setXY(v, (c.x + pos.getX(v)) / scale, (pos.getY(v) - c.z) / scale);
    const m = new THREE.Mesh(geo, mat);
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
  // A ball's blob shadow: a soft dark disc on the felt under it, which
  // reads from any distance (the shadow map gives a ball a few texels) and,
  // under a ball in the air, shows where it will come down. Wider and
  // fainter the higher the ball is.
  const blobGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
  const blobTex = glow([
    [0, "rgba(255,255,255,1)"],
    [0.45, "rgba(255,255,255,0.8)"],
    [1, "rgba(255,255,255,0)"],
  ]);
  const UP = new THREE.Vector3(0, 1, 0),
    lean = new THREE.Vector3();
  function shade(m, hole) {
    const blob = m?.userData.blob;
    if (!blob) return;
    const { x, y, z } = m.position;
    blob.visible = false;
    if (!m.visible || !tileAt(hole, x, z) || gapAt(hole, x, z)) return;
    const felt = heightAt(hole, x, z),
      h = y - BALL_R - felt;
    if (h < -0.03) return; // down the cup
    const up = Math.max(0, h);
    const [sx, sz] = slopeAt(hole, x, z);
    lean.set(sx, 1, sz).normalize();
    blob.quaternion.setFromUnitVectors(UP, lean);
    blob.position.set(x, felt, z).addScaledVector(lean, 0.012);
    blob.scale.setScalar(BALL_R * (1.45 + up * 0.9));
    blob.material.opacity = 0.42 / (1 + up * 1.3);
    blob.visible = true;
  }

  // Bits thrown up when something happens: droplets and a ring from water,
  // grains from sand, dust where a ball lands, confetti from the cup. Only
  // the picture, so they may be as random as they like.
  const bits = [];
  const dropGeo = new THREE.SphereGeometry(1, 6, 4),
    flakeGeo = new THREE.PlaneGeometry(1, 0.6),
    ringGeo = new THREE.RingGeometry(0.82, 1, 28).rotateX(-Math.PI / 2);
  const rnd = (a, b) => a + Math.random() * (b - a);
  function bit(geo, color, x, y, z, v, o) {
    if (bits.length > 260) return;
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: o.fade ?? 1,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    m.position.set(x, y, z);
    m.scale.setScalar(o.size);
    if (o.spin) m.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    m.userData = { v, life: 0, g: 9, grow: 0, drag: 0, fade: 1, ...o };
    scene.add(m);
    bits.push(m);
  }
  function bitTick(dt) {
    for (let i = bits.length - 1; i >= 0; i--) {
      const m = bits[i],
        u = m.userData;
      u.life += dt;
      if (u.life >= u.max) {
        scene.remove(m);
        m.material.dispose();
        bits.splice(i, 1);
        continue;
      }
      u.v[1] -= u.g * dt;
      if (u.drag) {
        const k = Math.max(0, 1 - u.drag * dt);
        u.v[0] *= k;
        u.v[2] *= k;
        // Paper falls no faster than it flutters.
        u.v[1] = Math.max(u.v[1], -1.6);
      }
      m.position.x += u.v[0] * dt;
      m.position.y += u.v[1] * dt;
      m.position.z += u.v[2] * dt;
      if (u.spin) {
        m.rotation.x += u.spin * dt;
        m.rotation.z += u.spin * 0.7 * dt;
      }
      m.scale.setScalar(u.size * (1 + u.grow * u.life));
      m.material.opacity =
        u.fade * Math.min(1, (u.max - u.life) / (u.max * 0.4));
    }
  }
  // Into the water at (x, y, z): a ring spreading on it and drops thrown up.
  function splash(x, y, z, big = 1) {
    for (const [grow, max] of [
      [9, 0.55],
      [5, 0.8],
    ])
      bit(ringGeo, 0xffffff, x, y + 0.02, z, [0, 0, 0], {
        size: 0.09 * big,
        grow,
        max,
        g: 0,
        fade: 0.85,
      });
    for (let i = 0; i < 12 * big; i++) {
      const a = rnd(0, Math.PI * 2),
        out = rnd(0.3, 1.3);
      bit(
        dropGeo,
        i % 3 ? 0xcfeeff : 0xffffff,
        x,
        y + 0.03,
        z,
        [Math.cos(a) * out, rnd(1.8, 3.6) * Math.sqrt(big), Math.sin(a) * out],
        { size: rnd(0.014, 0.03), max: rnd(0.45, 0.75) },
      );
    }
  }
  // Through sand at (x, y, z), going (dx, dz): grains kicked up behind.
  function spray(x, y, z, dx, dz) {
    for (let i = 0; i < 3; i++) {
      const side = rnd(-0.7, 0.7);
      bit(
        dropGeo,
        i % 2 ? 0xe8d29a : 0xcdb271,
        x,
        y + 0.03,
        z,
        [
          -dx * rnd(0.2, 0.8) - dz * side,
          rnd(0.9, 1.9),
          -dz * rnd(0.2, 0.8) + dx * side,
        ],
        { size: rnd(0.014, 0.026), max: rnd(0.3, 0.5) },
      );
    }
  }
  // Down onto the felt at (x, y, z): a little dust, spreading.
  function dust(x, y, z) {
    for (let i = 0; i < 5; i++) {
      const a = rnd(0, Math.PI * 2);
      bit(
        dropGeo,
        0xf2f2e6,
        x,
        y + 0.04,
        z,
        [Math.cos(a) * 0.5, rnd(0.1, 0.4), Math.sin(a) * 0.5],
        { size: 0.04, grow: 4, max: 0.4, g: 0, fade: 0.45 },
      );
    }
  }
  // Out of the cup at (x, y, z) when a ball drops: confetti, and for an ace
  // (`big`) a great deal more of it, with gold rings.
  const PAPER = [0xff5a5f, 0xffc93c, 0x4cc9f0, 0x7ae582, 0xb388eb, 0xffffff];
  function confetti(x, y, z, big = false) {
    for (let i = 0; i < (big ? 110 : 40); i++) {
      const a = rnd(0, Math.PI * 2),
        out = rnd(0.3, big ? 2.6 : 1.7);
      bit(
        flakeGeo,
        PAPER[i % PAPER.length],
        x,
        y + 0.05,
        z,
        [Math.cos(a) * out, rnd(3.2, big ? 7.5 : 5.5), Math.sin(a) * out],
        {
          size: rnd(0.05, 0.09),
          max: rnd(1.6, big ? 3 : 2.3),
          g: 7,
          drag: 1.2,
          spin: rnd(5, 14),
        },
      );
    }
    if (big)
      for (const [grow, max] of [
        [14, 0.7],
        [9, 1],
        [5, 1.3],
      ])
        bit(ringGeo, 0xffd23c, x, y + 0.03, z, [0, 0, 0], {
          size: 0.12,
          grow,
          max,
          g: 0,
        });
  }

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
    if (!ghost) {
      const blob = new THREE.Mesh(
        blobGeo,
        new THREE.MeshBasicMaterial({
          color: 0x000000,
          map: blobTex,
          transparent: true,
          depthWrite: false,
        }),
      );
      blob.visible = false;
      blob.renderOrder = 1;
      scene.add(blob);
      m.userData.blob = blob;
    }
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
    if (m.userData.blob) {
      scene.remove(m.userData.blob);
      m.userData.blob.material.dispose();
    }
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
  const carBasis = new THREE.Matrix4(),
    carA = new THREE.Vector3(),
    carU = new THREE.Vector3(),
    carT = new THREE.Vector3();
  function animate(k, t) {
    const dt = Math.min(0.1, Math.max(0, t - lastT));
    lastT = t;
    puffTick(dt);
    bitTick(dt);
    heavens.position.set(camera.position.x, 0, camera.position.z);
    for (const c of clouds) {
      c.position.x += c.userData.drift * dt;
      if (c.position.x > 260) c.position.x = -260;
    }
    for (const { s, mesh } of live.spinners)
      mesh.rotation.y = -spinnerAngle(s, k, DT);
    for (const { g, mesh } of live.gates) {
      const off = gateOffset(g, k, DT);
      mesh.position.x = g.x + g.axis[0] * off;
      mesh.position.z = g.z + g.axis[1] * off;
    }
    if (live.blimp) {
      const { b, mesh, bar, coaster } = live.blimp;
      const at = blimpAt(b, k);
      if (coaster) {
        // On the rails in the track's frame: nose along it (back the way,
        // coming home), floor down to the rails, over at the loop's top.
        mesh.position.set(at.x, at.y, at.z);
        const fr = trackFrame(b, at.f);
        const back = at.leg === "back" ? -1 : 1;
        carBasis.makeBasis(
          carA.set(...fr.a).multiplyScalar(back),
          carU.set(...fr.u),
          carT.set(...fr.t).multiplyScalar(back),
        );
        mesh.quaternion.setFromRotationMatrix(carBasis);
      } else
        // The gondola's floor at the timetable's height; a gentle bob.
        mesh.position.set(at.x, at.y - 0.02 + Math.sin(t * 1.3) * 0.03, at.z);
      bar.visible = at.leg !== "dock";
    }
    // Belts slide with the hole's clock, as fast as they carry the ball.
    for (const { tex, speed } of live.belts)
      tex.offset.x = -((speed * k * DT) / 0.6) % 1;
    for (const { st, hub } of live.sails)
      hub.rotation.x = sailAngle(st.blades, k, DT);
    for (const { st, jaw } of live.jaws)
      jaw.rotation.z = -jawAt(st.jaw, k).gape;
    for (const fl of live.flags) {
      const { jolly, h } = flagAt(fl.f, fl.seed, k);
      const y = fl.y0 + (fl.y1 - fl.y0) * h;
      fl.black.visible = jolly;
      fl.red.visible = !jolly;
      for (const o of [fl.black, fl.red]) {
        o.position.y = y;
        o.rotation.y = Math.sin(t * 2.1) * 0.3;
      }
    }
    for (const { st, pivot } of live.lamps)
      pivot.rotation.y = -lampAngle(st.lamp, k, DT);
    // The water drifts; a barn's way on glows, just.
    waterTex.offset.set((t * 0.03) % 1, (t * 0.017) % 1);
    pondTex.offset.set((t * 0.05) % 1, (t * 0.02) % 1);
    mats.hint.opacity = 0.12 + 0.05 * Math.sin(t * 1.3);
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

  // The flagstick in the cup, or taken out (game.js: when the ball lies on
  // the cup's own square).
  function showPin(on) {
    for (const o of live.pin) o.visible = on;
  }

  return {
    scene,
    camera,
    sun,
    build,
    showPin,
    makeBall,
    removeBall,
    showAim,
    hideAim,
    showMark,
    hideMark,
    animate,
    puff,
    erupt,
    shade,
    splash,
    spray,
    dust,
    confetti,
    occlude,
    resize,
  };
}

// A round glow painted on a canvas: colour stops from its middle (0) to its
// edge (1).
function glow(stops) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, colour] of stops) grad.addColorStop(at, colour);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// A texture painted on a canvas, to repeat.
function painted(paint) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  paint(c.getContext("2d"), mulberry32(0x9a17));
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Sand: rake lines that wave, and grains light and dark. Everything is
// drawn so it repeats: the lines' waves fit the width, and a grain near an
// edge is drawn again across it.
function sandPaint(g, r) {
  g.fillStyle = "#e8d29a";
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    for (const [dy, col] of [
      [0, "rgba(150,118,62,0.28)"],
      [3, "rgba(255,246,214,0.35)"],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = 2.5;
      g.beginPath();
      for (let x = 0; x <= 256; x += 4)
        g.lineTo(x, y + dy + 3 * Math.sin((x / 256) * Math.PI * 4));
      g.stroke();
    }
  }
  for (let i = 0; i < 6000; i++) {
    const x = r.next() * 256,
      y = r.next() * 256,
      s = 1 + r.next() * 1.4;
    g.fillStyle =
      r.next() < 0.5 ? "rgba(122,96,52,0.35)" : "rgba(255,250,232,0.5)";
    for (const ox of [0, -256])
      for (const oy of [0, -256]) g.fillRect(x + ox, y + oy, s, s);
  }
}

// A belt: dark rubber, ribbed, with a yellow chevron pointing along +x.
function beltPaint(g) {
  g.fillStyle = "#2b2d31";
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = "rgba(255,255,255,0.05)";
  for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 256, 6);
  g.strokeStyle = "#f2c12e";
  g.lineWidth = 34;
  g.lineJoin = "miter";
  g.beginPath();
  g.moveTo(70, 20);
  g.lineTo(170, 128);
  g.lineTo(70, 236);
  g.stroke();
}

// Water: deep and shallow blues, and bright ripple lines across it.
function waterPaint(g, r) {
  g.fillStyle = "#3aa6e8";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    const x = r.next() * 256,
      y = r.next() * 256,
      rad = 20 + r.next() * 40;
    g.fillStyle =
      r.next() < 0.5 ? "rgba(20,110,190,0.16)" : "rgba(120,200,250,0.16)";
    for (const ox of [0, -256, 256])
      for (const oy of [0, -256, 256]) {
        g.beginPath();
        g.ellipse(x + ox, y + oy, rad, rad * 0.6, 0, 0, Math.PI * 2);
        g.fill();
      }
  }
  g.lineCap = "round";
  for (let i = 0; i < 70; i++) {
    const x = r.next() * 256,
      y = r.next() * 256,
      w = 10 + r.next() * 26,
      a = (r.next() - 0.5) * 0.5;
    g.strokeStyle = `rgba(235,248,255,${0.25 + r.next() * 0.35})`;
    g.lineWidth = 1.2 + r.next() * 1.6;
    for (const ox of [0, -256, 256])
      for (const oy of [0, -256, 256]) {
        g.beginPath();
        g.ellipse(x + ox, y + oy, w, w * 0.35, a, Math.PI * 1.1, Math.PI * 1.9);
        g.stroke();
      }
  }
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
