// Pixel grid on the 3D model while painting: a faint line along every texel edge, so a brush stroke can be placed
// pixel by pixel on the model. An overlay mesh shares the model's geometry; its shader draws the lines from the UVs and
// the texture size with screen-space derivatives, so a line stays about one screen pixel wide at any zoom and the grid
// fades out where texels get too small to see.

import * as THREE from 'three';
import { findTextureSlot } from '../../core/model-studio';
import { requestStudioRender } from './viewport-3d';
import type { StudioContext } from './studio-state-and-shell';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform vec2 texSize;
uniform float opacity;
varying vec2 vUv;
void main() {
  vec2 p = vUv * texSize;
  vec2 d = max(fwidth(p), vec2(1e-5));
  // Distance to the nearest texel edge, in screen pixels.
  vec2 g = abs(fract(p - 0.5) - 0.5) / d;
  float line = 1.0 - clamp(min(g.x, g.y), 0.0, 1.0);
  // Screen pixels per texel: no grid below ~4 px, full strength from ~8 px.
  float fade = smoothstep(4.0, 8.0, 1.0 / max(d.x, d.y));
  float a = line * fade * opacity;
  if (a < 0.01) discard;
  gl_FragColor = vec4(vec3(0.0), a);
}`;

/** Grid material for a texture of `width` x `height` texels. */
export function createPaintGridMaterial(width: number, height: number, opacity = 0.32): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { texSize: { value: new THREE.Vector2(width, height) }, opacity: { value: opacity } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    depthWrite: false,
    // Drawn just in front of the model's surface so it never flickers through it.
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
}

/** Should the grid show: the Paint 3D tool is active and the grid is switched on. */
export function paintGridVisible(ctx: Pick<StudioContext, 'vpTool' | 'showPaintGrid3d'>): boolean {
  return ctx.vpTool === 'paint3d' && ctx.showPaintGrid3d;
}

function disposeGrid(ctx: StudioContext): void {
  const mesh = ctx.paintGridMesh;
  if (!mesh) return;
  mesh.parent?.remove(mesh);
  // The geometry belongs to the model; only the grid's own materials are freed.
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
  ctx.paintGridMesh = null;
}

/** Adds, rebuilds or removes the grid to match the model, its texture slots and the current tool. */
export function syncPaintGrid(ctx: StudioContext): void {
  disposeGrid(ctx);
  const main = ctx.mainMesh;
  if (!main || !paintGridVisible(ctx)) {
    requestStudioRender(ctx);
    return;
  }
  const proj = ctx.store.project;
  // One grid material per texture slot, in the same order as the model's materials (meshMaterials), so each part of
  // the model gets the grid of the texture it shows.
  const slots = proj.textures && proj.textures.length >= 2 ? proj.textures : [findTextureSlot(proj)];
  const mats = slots.map((s) => createPaintGridMaterial(s.width, s.height));
  ctx.paintGridMesh = new THREE.Mesh(main.geometry, Array.isArray(main.material) ? mats : mats[0]!);
  ctx.paintGridMesh.renderOrder = 2;
  ctx.paintGridMesh.raycast = () => {}; // painting hits the model, never the grid
  main.parent?.add(ctx.paintGridMesh);
  requestStudioRender(ctx);
}
