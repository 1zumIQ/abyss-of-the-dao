/** The first half of a shader that paints a whole picture. `at` runs from its upper left corner to its lower right one. */
export const WHOLE = `
struct Between { @builtin(position) position: vec4f, @location(0) at: vec2f }
/** One triangle that reaches beyond the picture on two sides. */
@vertex fn vertex(@builtin(vertex_index) index: u32) -> Between {
  let at = vec2f(vec2u((index << 1u) & 2u, index & 2u));
  return Between(vec4f(at.x * 2. - 1., 1. - at.y * 2., 0., 1.), at);
}
`;
