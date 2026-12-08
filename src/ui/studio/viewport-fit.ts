// Keeps the 3D view's framing when the viewport gets narrow (a wider UV editor, a docked panel).

/** Vertical field of view of the studio camera when the viewport is at least as wide as it is tall. */
export const STUDIO_BASE_FOV = 45;

/**
 * Vertical FOV that keeps `baseFov` worth of view horizontally too: unchanged for landscape viewports, widened for
 * portrait ones so the model shrinks to fit instead of being cut off at the sides. Capped so the view never fish-eyes.
 */
export function containFov(aspect: number, baseFov: number = STUDIO_BASE_FOV): number {
  if (!(aspect > 0) || aspect >= 1) return baseFov;
  const half = (baseFov * Math.PI) / 360;
  const fov = (Math.atan(Math.tan(half) / aspect) * 360) / Math.PI;
  return Math.min(110, fov);
}
