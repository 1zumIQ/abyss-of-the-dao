import { SHEETS, type Part } from '../../art/films';
import { float } from './numbers';

/** How a shader reads the pictures of a film: with a function for each part of its sheet, such as `colourIn` or `coverIn`, that takes a picture and a spot of the ground on which the film lies, in shares of that from its north-west corner. */
export const readsOf = (sheet: keyof typeof SHEETS) => `
fn partOf(film: texture_2d<f32>, at: vec2f, from_: vec2f, size: vec2f) -> vec3f {
  // Nothing of a part may show at the edge of another.
  let rim = 1.5 / (size * vec2f(textureDimensions(film)));
  return textureSampleLevel(film, clamped, from_ + clamp(at, rim, 1. - rim) * size, 0.).rgb;
}
${Object.entries<Part>(SHEETS[sheet]).map(([name, [x, y, width, height]]) => {
    const [kind, all] = name === 'colour' ? ['vec3f', ''] : ['f32', '.g'];
    return `fn ${name}In(film: texture_2d<f32>, at: vec2f) -> ${kind} { return partOf(film, at, vec2f(${float(x)}, ${float(y)}), vec2f(${float(width)}, ${float(height)}))${all}; }`;
  }).join('\n')}`;
