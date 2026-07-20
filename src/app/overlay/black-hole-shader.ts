export const VERTEX_SHADER = `#version 300 es
void main() {
  vec2 pos[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  gl_Position = vec4(pos[gl_VertexID], 0.0, 1.0);
}
`;

// Renders a wandering black hole that gravitationally lenses a screenshot of
// the desktop (u_screen): content bends into circular arcs around the photon
// ring, swirls inward over time and ripples far from the hole. Emissive
// layers (photon ring, orbiting hot spot, infall glow, faint disk haze) sit
// on top. Output is premultiplied alpha: the horizon and swallowed space
// (u_dark) are opaque black, light is additive.
export const FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_center;  // hole position in pixels
uniform float u_radius; // event horizon radius in pixels
uniform float u_dark;   // 0..1 how much of surrounding space is blacked out
uniform float u_fade;   // global fade used for the final evaporation
uniform sampler2D u_screen;
uniform float u_hasScreen;

out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) {
    v += amp * noise2(p);
    p = m * p;
    amp *= 0.5;
  }
  return v;
}

float stars(vec2 frag) {
  vec2 g = frag / 90.0;
  vec2 cell = floor(g);
  vec2 f = fract(g);
  float h = hash21(cell);
  vec2 pos = vec2(hash21(cell + 7.13), hash21(cell + 3.71)) * 0.8 + 0.1;
  float d = length(f - pos);
  float twinkle = 0.55 + 0.45 * sin(u_time * (0.6 + 2.4 * h) + h * 40.0);
  return smoothstep(0.05, 0.0, d) * step(0.35, h) * twinkle;
}

vec3 sampleScreen(vec2 px) {
  vec2 uv = px / u_res;
  vec3 c = texture(u_screen, clamp(uv, 0.0, 1.0)).rgb;
  // fade samples pulled from beyond the screen edges
  vec2 over = max(abs(uv - 0.5) - 0.5, 0.0) * u_res;
  return c * exp(-(over.x + over.y) * 0.02);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 p = frag - u_center;
  float dist = length(p);
  float rh = max(u_radius, 1.0);
  float x = dist / rh; // 1.0 at the event horizon
  float ang = atan(p.y, p.x);
  vec2 dir = p / max(dist, 1e-3);

  float horizon = 1.0 - smoothstep(0.99, 1.01, x);
  float outside = 1.0 - horizon;

  vec3 col = vec3(0.0);
  float alpha = horizon;

  // ---- lensed screen content being fed into the hole ----
  if (u_hasScreen > 0.5) {
    // Light bending: sample farther out near the hole, so content compresses
    // into arcs around the photon ring (Einstein-ring look).
    float pull = 1.0 + 3.2 / (x * x + 0.15);

    // Content slowly spirals into the hole over time ("feeding").
    float wind = min(0.3 * u_time, 24.0);
    float swirl = (1.4 + wind * 0.35) / (x * x + 0.4);

    // Concentric gravitational ripples warping the surroundings.
    float ripple = 0.035 * sin(x * 5.5 - u_time * 0.9) / (0.6 + 0.4 * x);

    float sa = ang + swirl;
    float sd = dist * pull * (1.0 + ripple);
    vec2 spx = u_center + vec2(cos(sa), sin(sa)) * sd;

    // Chromatic aberration, strongest near the ring.
    float ca = 3.0 * exp(-(x - 1.0) * 1.2);
    vec3 scr;
    scr.r = sampleScreen(spx + dir * ca).r;
    scr.g = sampleScreen(spx).g;
    scr.b = sampleScreen(spx - dir * ca).b;

    // Light loses the fight close to the horizon.
    scr *= mix(0.1, 1.0, smoothstep(1.0, 1.6, x));

    col += scr * (1.0 - u_dark) * outside;
    alpha = max(alpha, outside);
  }

  // ---- dark space + stars (break phase) ----
  float space = u_dark * outside;
  col += vec3(0.85, 0.88, 1.0) * stars(frag) * space * smoothstep(1.3, 2.4, x);

  // ---- emissive layers ----
  // thick white photon ring
  float ring = exp(-pow((x - 1.06) * 14.0, 2.0));
  vec3 ringCol = vec3(1.5, 1.42, 1.25) * ring * 2.1;

  // hot spot slowly orbiting the ring (the bright blob in the reference)
  float hotAng = -2.2 + u_time * 0.11;
  float dAng = mod(ang - hotAng + 3.14159265, 6.2831853) - 3.14159265;
  float hot = exp(-dAng * dAng * 2.2) * exp(-pow((x - 1.18) * 5.5, 2.0));
  vec3 hotCol = vec3(1.6, 1.5, 1.3) * hot * 2.4;

  // infall glow hugging the horizon
  float glow = exp(-(x - 1.0) * 4.5) * step(1.0, x);
  vec3 glowCol = vec3(1.0, 0.62, 0.25) * glow * 0.7;

  // faint turbulent disk haze so the hole feels alive without hiding the
  // lensed content
  float phi = ang + u_time * 0.18 + 2.4 / pow(max(x, 0.4), 0.8);
  vec2 sw = vec2(cos(phi), sin(phi)) * (1.0 + 1.8 * log(max(x, 0.05) + 1.0));
  float turb = fbm(sw * 2.1 + vec2(0.0, u_time * 0.045));
  float disk = smoothstep(0.98, 1.2, x) * (1.0 - smoothstep(1.6, 2.8, x));
  vec3 diskCol = vec3(1.1, 0.62, 0.25) * turb * disk * 0.5;
  float diskAlpha = disk * clamp(turb, 0.0, 1.0) * 0.35;

  col += (ringCol + hotCol + glowCol + diskCol) * outside;
  alpha = clamp(alpha + max(space, diskAlpha) * outside, 0.0, 1.0);

  outColor = vec4(col * u_fade, alpha * u_fade);
}
`;
