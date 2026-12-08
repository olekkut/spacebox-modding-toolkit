// Inspector warning for box parts whose texel density does not match the rest of the model.
import { boxFaceDensities, type StudioElement } from '../../core/model-studio';

/** How far a face may differ from the reference before it is reported. */
const OFF_RATIO = 1.5;
/** How unequal a face's width and height densities may be before it counts as stretched. */
const STRETCH_RATIO = 1.25;

const fmt = (n: number): string => String(Math.round(n * 10) / 10);

/** A one-line warning for the part, or '' when its faces match the reference. */
export function texelDensityWarning(el: StudioElement, reference: number | null): string {
  if (el.kind !== 'box' || !reference) return '';
  const off: string[] = [];
  const stretched: string[] = [];
  for (const d of boxFaceDensities(el)) {
    if (Math.max(d.u, d.v) / Math.min(d.u, d.v) > STRETCH_RATIO) stretched.push(`${d.face} ${fmt(d.u)}×${fmt(d.v)}`);
    else {
      const r = (d.u + d.v) / 2 / reference;
      if (r > OFF_RATIO || r < 1 / OFF_RATIO) off.push(`${d.face} ${fmt((d.u + d.v) / 2)}`);
    }
  }
  const parts: string[] = [];
  if (off.length) parts.push(`${off.join(', ')} px/block (model: ${fmt(reference)})`);
  if (stretched.length) parts.push(`stretched: ${stretched.join(', ')}`);
  return parts.join(' · ');
}
