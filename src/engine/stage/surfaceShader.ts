export const SURFACE_VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldPos;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

/**
 * Analytical studio floor shader:
 * - Soft rectangular contact shadow beneath the UI window
 * - Overhead Gaussian light pool falloff matching the window key light
 * - Optional subtle grid lines for Stage overview mode
 * - Packs lens distance into Alpha so the floor participates in DoF seamlessly
 */
export const SURFACE_FRAGMENT_SHADER = /* glsl */ `
precision highp float;

uniform vec2 uWindowSizePt;
uniform float uCornerRadiusPt;
uniform vec2 uLightCenterPt;
uniform float uLightSigmaPt;
uniform float uGridOpacity;
uniform float uOpacity;

varying vec3 vWorldPos;

float sdRoundedBox(vec2 p, vec2 halfSize, float radius) {
  vec2 q = abs(p) - halfSize + vec2(radius);
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
}

void main() {
  // Floor lies on Y = -1.5 pt; map world XZ onto window-local coordinates (Z inverted vs +Y UV)
  vec2 floorPt = vec2(vWorldPos.x, -vWorldPos.z);

  // Overhead Gaussian key-light pool on matte studio desk
  vec2 dLight = floorPt - uLightCenterPt;
  float pool = exp(-dot(dLight, dLight) / max(2.0 * (uLightSigmaPt * 1.45) * (uLightSigmaPt * 1.45), 1.0));

  vec3 baseSurface = vec3(0.0045, 0.0048, 0.0056) + vec3(0.016, 0.017, 0.020) * pool;

  // Soft contact shadow directly underneath and around the window footprint
  float dWin = sdRoundedBox(floorPt, uWindowSizePt * 0.5, uCornerRadiusPt);
  float contactShadow = smoothstep(-20.0, 95.0, dWin);
  baseSurface *= mix(0.12, 1.0, contactShadow);

  // Subtle architectural studio grid (enabled in Stage Overview mode)
  if (uGridOpacity > 0.001) {
    vec2 gridCoord = floorPt / 160.0;
    vec2 gridDeriv = fwidth(gridCoord);
    vec2 gridDist = abs(fract(gridCoord - 0.5) - 0.5) / max(gridDeriv, vec2(0.0001));
    float line = 1.0 - min(min(gridDist.x, gridDist.y), 1.0);
    float radialFade = exp(-dot(floorPt, floorPt) / (2.0 * 1400.0 * 1400.0));
    baseSurface += vec3(0.08, 0.085, 0.10) * line * uGridOpacity * radialFade;
  }

  float camDist = length(cameraPosition - vWorldPos);
  gl_FragColor = vec4(baseSurface * uOpacity, camDist);
}
`;
