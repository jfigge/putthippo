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
import { heightAt, spinnerAngle, gateOffset } from "./course.js";

const BASE_Y = -1.6; // how far below level 0 a tile's sides reach
const RAIL_FOOT = 0.18; // how far a rail reaches below the felt it guards

export function makeScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9fd8ff);
  scene.fog = new THREE.Fog(0x9fd8ff, 45, 110);

  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 300);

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
  let live = { spinners: [], gates: [], flag: null };

  function build(hole) {
    if (group) {
      scene.remove(group);
      group.traverse((o) => o.geometry && o.geometry.dispose());
    }
    group = new THREE.Group();
    live = { spinners: [], gates: [], flag: null };

    hole.tiles.forEach((t, i) => group.add(tileMesh(hole, t, i)));
    for (const w of hole.walls) group.add(railMesh(hole, w));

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
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 2.3, 8),
      mats.pole,
    );
    pole.position.set(hole.cup.x, cy + 1.15, hole.cup.z);
    pole.castShadow = true;
    group.add(pole);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0.85, -0.27);
    shape.lineTo(0, -0.54);
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(shape), mats.flag);
    flag.position.set(hole.cup.x + 0.03, cy + 2.28, hole.cup.z);
    flag.castShadow = true;
    group.add(flag);
    live.flag = flag;

    for (const s of hole.sands) group.add(patch(hole, s, mats.sand, 0.014));
    for (const w of hole.waters) group.add(patch(hole, w, mats.water, 0.016));

    for (const b of hole.bumpers) {
      const y = heightAt(hole, b.x, b.z);
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(b.r, b.r, b.hub ? 0.7 : 0.5, 18),
        b.hub ? mats.hub : [mats.bumper, mats.bumperTop, mats.bumper],
      );
      m.position.set(b.x, y + (b.hub ? 0.35 : 0.25), b.z);
      m.castShadow = true;
      group.add(m);
    }
    for (const s of hole.spinners) {
      const y = heightAt(hole, s.x, s.z);
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(s.half * 2, 0.26, s.r * 2),
        mats.spinner,
      );
      blade.position.set(s.x, y + 0.2, s.z);
      blade.castShadow = true;
      group.add(blade);
      live.spinners.push({ s, mesh: blade });
    }
    for (const g of hole.gates) {
      const y = heightAt(hole, g.x, g.z);
      const along = Math.abs(g.axis[0]) > 0.5;
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(
          along ? g.half * 2 : g.r * 2,
          0.45,
          along ? g.r * 2 : g.half * 2,
        ),
        mats.gate,
      );
      m.position.set(g.x, y + 0.23, g.z);
      m.castShadow = true;
      group.add(m);
      live.gates.push({ g, mesh: m, y });
    }
    for (const d of hole.scenery) group.add(prop(d));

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

  function feltAt(t, x, z) {
    if (!t.ramp) return t.level * STEP_H;
    const [dx, dz] = t.ramp.dir;
    const k = Math.max(
      0,
      Math.min(1, ((x - t.cx) * dx + (z - t.cz) * dz) / TILE + 0.5),
    );
    return (t.ramp.from + (t.ramp.to - t.ramp.from) * k) * STEP_H;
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
      tag.position.y = 0.75;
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
    s.scale.set(1.6, 0.4, 1);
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
  const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), aimMat);
  shaft.rotation.x = -Math.PI / 2;
  shaft.renderOrder = 5;
  const head = new THREE.Mesh(new THREE.CircleGeometry(0.22, 3), aimMat);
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
    head.position.set(BALL_R + len + 0.08, 0, 0);
    aimMat.color.setHSL(0.33 - power * 0.33, 0.95, 0.6);
  }
  const hideAim = () => (aim.visible = false);

  // Moving parts and the flag, at hole tick k.
  function animate(k, t) {
    for (const { s, mesh } of live.spinners)
      mesh.rotation.y = -spinnerAngle(s, k, DT);
    for (const { g, mesh } of live.gates) {
      const off = gateOffset(g, k, DT);
      mesh.position.x = g.x + g.axis[0] * off;
      mesh.position.z = g.z + g.axis[1] * off;
    }
    if (live.flag) live.flag.rotation.y = Math.sin(t * 2.1) * 0.35;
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
    animate,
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
