export const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

/**
 * Real-Time WebGL2 Analytic + SDF Raytracer for Crystal Castles (1983 Atari tribute).
 *
 * Highlights:
 * - 16x16 castle grid stored in RGBA8 DataTexture (exact height & ramp traversal via 2D DDA).
 * - ALL 40-100+ sparkling faceted octahedral crystal gems stored in a second 16x16 RGBA8 DataTexture,
 *   rendered inside the same DDA loop with real reflections, shadows, and jewel facet highlights!
 * - Articulated 3D Bentley Bear rendered via local bounded SDF sphere-tracing (smooth-blended fur,
 *   snout, ears, eyes, swinging arms & legs, fluffy tail, and starry Magic Wizard Hat!).
 * - Distinct raytraced silhouettes for every original enemy: Gem Eater, Crystal Ball, Nasty Tree,
 *   Skeleton, Berthilda the Witch + boiling Cauldron, Killer Bee Swarm, Magic Hat & Honey Pot.
 * - Multi-bounce Schlick Fresnel reflections + soft shadows + ACES filmic tone mapping.
 */
export const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 u_resolution;
uniform float u_time;
uniform int u_quality; // 0 = Fast, 1 = Balanced, 2 = Ultra

uniform vec3 u_camPos;
uniform vec3 u_camForward;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform float u_focalLength;

// 16x16 RGBA8 castle geometry & gem maps
uniform sampler2D u_castleTex;
uniform sampler2D u_gemTex;

// World theme palette
uniform vec3 u_skyTop;
uniform vec3 u_skyHorizon;
uniform vec3 u_sunDir;
uniform vec3 u_sunColor;
uniform vec3 u_fogColor;
uniform float u_fogDensity;
uniform vec3 u_floorA;
uniform vec3 u_floorB;
uniform vec3 u_wallColor;
uniform vec3 u_trimColor;
uniform vec3 u_accentColor;
uniform vec3 u_moatColor;
uniform float u_floorReflect;

// Bentley Bear state
uniform vec3 u_bearPos;      // feet center (x, y, z)
uniform float u_bearYaw;
uniform float u_bearWalk;
uniform float u_bearStretch;
uniform float u_bearHasHat;  // >0.5 wearing magic wizard hat
uniform float u_bearFlash;   // respawn blink / hit flash

// Elevators (max 2)
uniform int u_elevCount;
uniform vec4 u_elev0; // (gx+0.5, y, gz+0.5, 0)
uniform vec4 u_elev1;

// Pickups
uniform vec4 u_hatPos;   // (x, y, z, active)
uniform vec4 u_honeyPos; // (x, y, z, active)

// Cauldron (Berthilda's castle)
uniform vec4 u_cauldron; // (x, y, z, active)

// Enemies (max 8)
uniform int u_enemyCount;
uniform vec4 u_enemyPos[8];  // (x, y, z, kindCode: 0=eater,1=ball,2=tree,3=skel,4=witch,5=bees)
uniform vec4 u_enemyMeta[8]; // (yaw, phase, stunTimer, alive)

// Sparks (max 16)
uniform int u_sparkCount;
uniform vec4 u_sparkPos[16];
uniform vec3 u_sparkCol[16];

out vec4 fragColor;

const int MAT_NONE = 0;
const int MAT_FLOOR = 1;
const int MAT_SIDE = 2;
const int MAT_WALL = 3;
const int MAT_TURRET = 4;
const int MAT_MOAT = 5;
const int MAT_GEM = 6;
const int MAT_BEAR_FUR = 7;
const int MAT_BEAR_BELLY = 8;
const int MAT_BEAR_DARK = 9;
const int MAT_HAT = 10;
const int MAT_HAT_GOLD = 11;
const int MAT_HONEY_POT = 12;
const int MAT_HONEY = 13;
const int MAT_ELEVATOR = 14;
const int MAT_BALL = 15;
const int MAT_EATER = 16;
const int MAT_TREE_BARK = 17;
const int MAT_TREE_LEAF = 18;
const int MAT_SKEL = 19;
const int MAT_WITCH = 20;
const int MAT_WITCH_SKIN = 21;
const int MAT_BEE = 22;
const int MAT_PORTAL = 23;
const int MAT_CAULDRON = 24;
const int MAT_POTION = 25;
const int MAT_SPARK = 26;
const int MAT_EYE_GLOW = 27;

struct Ray { vec3 o; vec3 d; };

struct Hit {
    float t;
    vec3 pos;
    vec3 normal;
    vec3 albedo;
    float f0;
    float rough;
    float metal;
    float emit;
    int mat;
    int tileType;
    int tileAux;
    vec2 tileLocal;
    vec2 cell;
};

float safePow(float x, float y) {
    return pow(max(x, 0.0001), y);
}

float schlick(float cosT, float f0) {
    return f0 + (1.0 - f0) * safePow(clamp(1.0 - cosT, 0.0, 1.0), 5.0);
}

float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

float sdSphere(vec3 p, float r) {
    return length(p) - r;
}

float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
    vec3 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0.0, 1.0);
    return length(pa - ba * h) - r;
}

float sdCone(vec3 p, float h, float r1, float r2) {
    // Simple upright capped cone centered vertically from 0 to h
    vec2 q = vec2(length(p.xz), p.y);
    vec2 k1 = vec2(r2, h);
    vec2 k2 = vec2(r2 - r1, 2.0 * h);
    vec2 ca = vec2(q.x - min(q.x, (q.y < 0.0) ? r1 : r2), abs(q.y) - h);
    vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / max(dot(k2, k2), 1e-5), 0.0, 1.0);
    float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
    return s * sqrt(max(min(dot(ca, ca), dot(cb, cb)), 0.0));
}

mat2 rot2(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 gemPalette(int idx) {
    if (idx == 0) return vec3(1.0, 0.20, 0.36); // Ruby
    if (idx == 1) return vec3(0.20, 0.90, 1.0); // Diamond Cyan
    if (idx == 2) return vec3(0.18, 0.98, 0.52); // Emerald
    if (idx == 3) return vec3(1.0, 0.80, 0.16); // Amber Gold
    if (idx == 4) return vec3(0.84, 0.30, 1.0); // Amethyst
    if (idx == 5) return vec3(1.0, 0.50, 0.14); // Topaz
    return vec3(0.95, 0.97, 1.0);               // Pearl
}

vec4 fetchCastle(int gx, int gz) {
    if (gx < 0 || gz < 0 || gx >= 16 || gz >= 16) return vec4(0.0);
    vec4 raw = texelFetch(u_castleTex, ivec2(gx, gz), 0);
    return vec4(
        raw.r * 255.0 / 16.0,
        floor(raw.g * 255.0 + 0.5),
        raw.b * 255.0 / 32.0,
        floor(raw.a * 255.0 + 0.5)
    );
}

float hitSphere(Ray r, vec3 c, float rad) {
    vec3 oc = r.o - c;
    float b = dot(oc, r.d);
    float cc = dot(oc, oc) - rad * rad;
    float h = b * b - cc;
    if (h < 0.0) return -1.0;
    float sq = sqrt(max(h, 0.0));
    float t = -b - sq;
    if (t > 0.001) return t;
    return -1.0;
}

float hitBox(Ray r, vec3 bMin, vec3 bMax, out vec3 outN) {
    vec3 invD = 1.0 / mix(r.d, vec3(1e-6), vec3(lessThan(abs(r.d), vec3(1e-6))));
    vec3 t0 = (bMin - r.o) * invD;
    vec3 t1 = (bMax - r.o) * invD;
    vec3 tMin = min(t0, t1);
    vec3 tMax = max(t0, t1);
    float tNear = max(max(tMin.x, tMin.y), tMin.z);
    float tFar = min(min(tMax.x, tMax.y), tMax.z);
    if (tNear > tFar || tFar < 0.001 || tNear <= 0.001) {
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    if (tMin.x >= tMin.y && tMin.x >= tMin.z) outN = vec3(r.d.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0);
    else if (tMin.y >= tMin.z) outN = vec3(0.0, r.d.y > 0.0 ? -1.0 : 1.0, 0.0);
    else outN = vec3(0.0, 0.0, r.d.z > 0.0 ? -1.0 : 1.0);
    return tNear;
}

// =========================================================================
// Analytic Spinning Octahedral Crystal Gem intersection (Razor-sharp facets!)
// =========================================================================
void testGem(Ray r, int gx, int gz, inout Hit best) {
    vec4 gm = texelFetch(u_gemTex, ivec2(gx, gz), 0);
    if (gm.r < 0.1) return;

    bool isBonus = gm.r < 0.90;
    int colIdx = int(floor(gm.g * 255.0 + 0.5)) & 7;
    float baseH = gm.b * 255.0 / 16.0;
    float phase = gm.a * 6.28318;

    float bob = sin(u_time * 3.6 + phase) * 0.08;
    vec3 center = vec3(float(gx) + 0.5, baseH + 0.38 + bob, float(gz) + 0.5);
    float rad = isBonus ? 0.31 : 0.26;

    float ts = hitSphere(r, center, rad * 1.15);
    if (ts < 0.0 || ts >= best.t) return;

    // Intersect local spinning octahedron (|x| + |y|*0.8 + |z| <= rad)
    vec3 lo = r.o - center;
    vec3 ld = r.d;
    float spin = u_time * 2.1 + phase;
    mat2 rm = rot2(spin);
    lo.xz = rm * lo.xz;
    ld.xz = rm * ld.xz;

    // Exact 8-plane convex octahedron intersection
    float tEnter = 0.0;
    float tExit = best.t;
    vec3 bestN = vec3(0.0, 1.0, 0.0);
    for (int i = 0; i < 8; i++) {
        vec3 n = vec3(
            (i & 1) != 0 ? 1.0 : -1.0,
            (i & 2) != 0 ? 0.85 : -0.85,
            (i & 4) != 0 ? 1.0 : -1.0
        );
        n = normalize(n);
        float d = dot(n, ld);
        float p = rad * 0.72 - dot(n, lo);
        if (abs(d) < 1e-5) {
            if (p < 0.0) return;
        } else {
            float t = p / d;
            if (d < 0.0) {
                if (t > tEnter) { tEnter = t; bestN = n; }
            } else {
                if (t < tExit) tExit = t;
            }
        }
    }

    if (tEnter > 0.001 && tEnter <= tExit && tEnter < best.t) {
        best.t = tEnter;
        best.pos = r.o + r.d * tEnter;
        // Rotate normal back to world space
        mat2 rmInv = rot2(-spin);
        bestN.xz = rmInv * bestN.xz;
        best.normal = normalize(bestN);
        best.albedo = gemPalette(colIdx);
        best.mat = MAT_GEM;
        best.emit = isBonus ? 1.45 : 0.95;
    }
}

// =========================================================================
// Articulated 3D Bentley Bear SDF (Local space centered at feet!)
// Returns vec2(signedDist, matId)
// =========================================================================
vec2 mapBentley(vec3 wp, out vec3 localP) {
    vec3 p = wp - u_bearPos;
    float sy = 1.0 + u_bearStretch * 0.16;
    float sxz = 1.0 / sqrt(max(sy, 0.5));
    p.x *= sxz;
    p.z *= sxz;
    p.y /= sy;

    // Rotate into Bentley's heading space (+Z forward)
    p.xz = rot2(u_bearYaw) * p.xz;
    localP = p;

    float swing = sin(u_bearWalk) * 0.11;
    float bob = abs(sin(u_bearWalk)) * 0.045;
    p.y -= bob;

    // 1. Plump Bear Torso
    float torso = sdSphere(p - vec3(0.0, 0.36, 0.0), 0.24);
    float hips = sdSphere(p - vec3(0.0, 0.24, -0.02), 0.21);
    float d = smin(torso, hips, 0.08);
    int m = MAT_BEAR_FUR;

    // Cream Belly Patch on front
    float belly = sdSphere(p - vec3(0.0, 0.32, 0.14), 0.16);
    if (belly < d + 0.02 && p.z > 0.06 && abs(p.x) < 0.16 && p.y < 0.44 && p.y > 0.16) {
        m = MAT_BEAR_BELLY;
    }

    // 2. Round Bear Head
    vec3 hp = p - vec3(0.0, 0.64, 0.03);
    float head = sdSphere(hp, 0.22);
    d = smin(d, head, 0.06);

    // 3. Cute Rounded Ears
    float eL = sdSphere(hp - vec3(-0.16, 0.16, -0.03), 0.085);
    float eR = sdSphere(hp - vec3(0.16, 0.16, -0.03), 0.085);
    float ears = min(eL, eR);
    if (ears < d) { d = smin(d, ears, 0.025); m = MAT_BEAR_FUR; }

    // 4. Cream Snout & Glossy Black Nose
    float snout = sdSphere(hp - vec3(0.0, -0.05, 0.19), 0.095);
    if (snout < d) { d = smin(d, snout, 0.03); m = MAT_BEAR_BELLY; }
    float nose = sdSphere(hp - vec3(0.0, -0.01, 0.27), 0.042);
    if (nose < d) { d = nose; m = MAT_BEAR_DARK; }

    // 5. Sparkling Dark Eyes
    float eyeL = sdSphere(hp - vec3(-0.085, 0.05, 0.185), 0.036);
    float eyeR = sdSphere(hp - vec3(0.085, 0.05, 0.185), 0.036);
    float eyes = min(eyeL, eyeR);
    if (eyes < d) { d = eyes; m = MAT_BEAR_DARK; }

    // 6. Swinging Arms
    float armL = sdCapsule(p, vec3(-0.20, 0.42, 0.0), vec3(-0.29, 0.25 + swing * 0.5, -swing), 0.075);
    float armR = sdCapsule(p, vec3(0.20, 0.42, 0.0), vec3(0.29, 0.25 - swing * 0.5, swing), 0.075);
    float arms = min(armL, armR);
    if (arms < d) { d = smin(d, arms, 0.035); m = MAT_BEAR_FUR; }

    // 7. Swinging Stubby Legs + Dark Paws
    float legL = sdCapsule(p, vec3(-0.10, 0.19, 0.0), vec3(-0.11, 0.06, swing), 0.082);
    float legR = sdCapsule(p, vec3(0.10, 0.19, 0.0), vec3(0.11, 0.06, -swing), 0.082);
    float legs = min(legL, legR);
    if (legs < d) {
        d = smin(d, legs, 0.03);
        m = p.y < 0.11 ? MAT_BEAR_DARK : MAT_BEAR_FUR;
    }

    // 8. Fluffy Round Tail
    float tail = sdSphere(p - vec3(0.0, 0.23, -0.22), 0.072);
    if (tail < d) { d = smin(d, tail, 0.02); m = MAT_BEAR_BELLY; }

    // 9. Optional Starry Magic Wizard Hat!
    if (u_bearHasHat > 0.5) {
        vec3 wp2 = hp - vec3(0.0, 0.19, -0.02);
        wp2.yz = rot2(-0.18) * wp2.yz;
        float brim = max(length(wp2.xz) - 0.27, abs(wp2.y) - 0.026);
        float cone = sdCone(wp2 - vec3(0.0, 0.21, 0.0), 0.22, 0.17, 0.02);
        float hatD = min(brim, cone);
        if (hatD < d) {
            d = hatD;
            m = (abs(wp2.y - 0.04) < 0.032) ? MAT_HAT_GOLD : MAT_HAT;
        }
    }

    return vec2(d, float(m));
}

void testBentley(Ray r, inout Hit best, bool shadowOnly) {
    vec3 boundCenter = u_bearPos + vec3(0.0, 0.56, 0.0);
    float bs = hitSphere(r, boundCenter, 0.92);
    if (bs < 0.0 || bs >= best.t) return;

    float t = max(bs, 0.001);
    float matF = float(MAT_BEAR_FUR);
    vec3 lp = vec3(0.0);
    for (int i = 0; i < 22; i++) {
        vec3 wp = r.o + r.d * t;
        vec2 res = mapBentley(wp, lp);
        if (res.x < 0.006) {
            if (t < best.t) {
                best.t = t;
                best.pos = wp;
                matF = res.y;
                best.mat = int(matF + 0.5);
                if (!shadowOnly) {
                    vec2 e = vec2(0.004, 0.0);
                    vec3 dummy;
                    vec3 n = vec3(
                        mapBentley(wp + e.xyy, dummy).x - mapBentley(wp - e.xyy, dummy).x,
                        mapBentley(wp + e.yxy, dummy).x - mapBentley(wp - e.yxy, dummy).x,
                        mapBentley(wp + e.yyx, dummy).x - mapBentley(wp - e.yyx, dummy).x
                    );
                    best.normal = normalize(n + vec3(0.0, 0.0001, 0.0));
                }
            }
            return;
        }
        t += max(res.x * 0.9, 0.015);
        if (t > best.t || t > bs + 1.9) break;
    }
}

// =========================================================================
// Dynamic Castle Objects: Elevators, Pickups, Cauldron, Enemies & Sparks
// =========================================================================
void testDynamicObjects(Ray r, inout Hit best, bool shadowOnly) {
    // 1. Bentley Bear
    testBentley(r, best, shadowOnly);

    // 2. Oscillating Brass Elevators (max 2)
    vec3 en;
    if (u_elevCount > 0) {
        vec3 c = u_elev0.xyz;
        float t = hitBox(r, vec3(c.x - 0.46, c.y - 0.22, c.z - 0.46), vec3(c.x + 0.46, c.y, c.z + 0.46), en);
        if (t > 0.001 && t < best.t) {
            best.t = t; best.pos = r.o + r.d * t; best.normal = en; best.mat = MAT_ELEVATOR;
        }
    }
    if (u_elevCount > 1) {
        vec3 c = u_elev1.xyz;
        float t = hitBox(r, vec3(c.x - 0.46, c.y - 0.22, c.z - 0.46), vec3(c.x + 0.46, c.y, c.z + 0.46), en);
        if (t > 0.001 && t < best.t) {
            best.t = t; best.pos = r.o + r.d * t; best.normal = en; best.mat = MAT_ELEVATOR;
        }
    }

    // 3. Berthilda's Steaming Emerald Cauldron
    if (u_cauldron.w > 0.5 && !shadowOnly) {
        vec3 c = u_cauldron.xyz;
        float tPot = hitSphere(r, c + vec3(0.0, 0.34, 0.0), 0.44);
        if (tPot > 0.001 && tPot < best.t) {
            vec3 hp = r.o + r.d * tPot;
            best.t = tPot;
            best.pos = hp;
            if (hp.y > c.y + 0.56) {
                best.normal = vec3(0.0, 1.0, 0.0);
                best.mat = MAT_POTION;
            } else {
                best.normal = normalize(hp - (c + vec3(0.0, 0.34, 0.0)));
                best.mat = MAT_CAULDRON;
            }
        }
    }

    if (shadowOnly) {
        // Quick enemy shadows
        for (int i = 0; i < 8; i++) {
            if (i >= u_enemyCount) break;
            if (u_enemyMeta[i].w < 0.5) continue;
            float te = hitSphere(r, u_enemyPos[i].xyz + vec3(0.0, 0.42, 0.0), 0.36);
            if (te > 0.001 && te < best.t) {
                best.t = te; best.mat = MAT_BALL;
            }
        }
        return;
    }

    // 4. Bouncing Magic Hat Pickup
    if (u_hatPos.w > 0.5) {
        vec3 hp = u_hatPos.xyz + vec3(0.0, 0.25 + abs(sin(u_time * 4.4)) * 0.24, 0.0);
        float tb = hitSphere(r, hp, 0.42);
        if (tb > 0.001 && tb < best.t) {
            float t = tb;
            for (int k = 0; k < 12; k++) {
                vec3 p = r.o + r.d * t - hp;
                float brim = max(length(p.xz) - 0.32, abs(p.y + 0.08) - 0.032);
                float cone = sdCone(p - vec3(0.0, 0.13, 0.0), 0.23, 0.18, 0.02);
                float d = min(brim, cone);
                if (d < 0.008) {
                    if (t < best.t) {
                        best.t = t; best.pos = r.o + r.d * t;
                        best.normal = normalize(p + vec3(0.0, 0.12, 0.0));
                        best.mat = (abs(p.y + 0.02) < 0.038) ? MAT_HAT_GOLD : MAT_HAT;
                    }
                    break;
                }
                t += max(d, 0.02);
                if (t > best.t) break;
            }
        }
    }

    // 5. Golden Honey Pot Pickup
    if (u_honeyPos.w > 0.5) {
        vec3 hp = u_honeyPos.xyz + vec3(0.0, 0.24 + sin(u_time * 3.0) * 0.05, 0.0);
        float t = hitSphere(r, hp, 0.27);
        if (t > 0.001 && t < best.t) {
            vec3 p = r.o + r.d * t;
            best.t = t; best.pos = p;
            best.normal = normalize(p - hp);
            best.mat = (p.y > hp.y + 0.11) ? MAT_HONEY : MAT_HONEY_POT;
        }
    }

    // 6. Enemies (6 distinct iconic silhouettes!)
    for (int i = 0; i < 8; i++) {
        if (i >= u_enemyCount) break;
        vec4 meta = u_enemyMeta[i];
        if (meta.w < 0.5) continue;

        vec3 ep = u_enemyPos[i].xyz;
        int kind = int(u_enemyPos[i].w + 0.5);
        float ph = meta.y;
        float yaw = meta.x;
        bool stunned = meta.z > 0.01;

        if (kind == 0) {
            // Gem Eater: 3-segment undulating green caterpillar!
            vec3 dir = vec3(sin(yaw), 0.0, cos(yaw));
            for (int s = 0; s < 3; s++) {
                float off = -float(s) * 0.28;
                float wig = sin(ph * 2.0 + float(s) * 1.4) * 0.07;
                vec3 sc = ep + dir * off + vec3(cos(yaw) * wig, 0.22 + abs(sin(ph + float(s))) * 0.05, -sin(yaw) * wig);
                float rad = s == 0 ? 0.23 : 0.18;
                float ts = hitSphere(r, sc, rad);
                if (ts > 0.001 && ts < best.t) {
                    vec3 hitP = r.o + r.d * ts;
                    best.t = ts; best.pos = hitP;
                    best.normal = normalize(hitP - sc);
                    best.mat = (s == 0 && dot(best.normal, dir) > 0.65 && hitP.y > sc.y + 0.03) ? MAT_EYE_GLOW : MAT_EATER;
                }
            }
        } else if (kind == 1) {
            // Crystal Ball: mirror chrome/sapphire bouncing orb!
            vec3 bc = ep + vec3(0.0, 0.34 + abs(sin(ph * 1.2)) * 0.12, 0.0);
            float tb = hitSphere(r, bc, 0.32);
            if (tb > 0.001 && tb < best.t) {
                best.t = tb; best.pos = r.o + r.d * tb;
                best.normal = normalize(best.pos - bc);
                best.mat = MAT_BALL;
            }
        } else if (kind == 2) {
            // Nasty Tree: twisted bark trunk + jagged emerald crown + glowing eyes!
            vec3 tilt = stunned ? vec3(sin(u_time * 18.0) * 0.06, 0.0, cos(u_time * 18.0) * 0.06) : vec3(0.0);
            float tTrunk = hitBox(r, ep + vec3(-0.14, 0.0, -0.14) + tilt, ep + vec3(0.14, 0.45, 0.14) + tilt, en);
            if (tTrunk > 0.001 && tTrunk < best.t) {
                best.t = tTrunk; best.pos = r.o + r.d * tTrunk; best.normal = en;
                best.mat = MAT_TREE_BARK;
            }
            vec3 crownC = ep + vec3(0.0, 0.66, 0.0) + tilt * 1.5;
            float tLeaf = hitSphere(r, crownC, 0.36);
            if (tLeaf > 0.001 && tLeaf < best.t) {
                vec3 hitP = r.o + r.d * tLeaf;
                best.t = tLeaf; best.pos = hitP;
                best.normal = normalize(hitP - crownC);
                best.mat = (stunned && sin(u_time * 14.0) > 0.3) ? MAT_HAT_GOLD : MAT_TREE_LEAF;
            }
        } else if (kind == 3) {
            // Skeleton / Ghost: ivory skull + spectral cloak bobbing above floor
            vec3 sc = ep + vec3(0.0, 0.48 + sin(ph) * 0.10, 0.0);
            float tSk = hitSphere(r, sc, 0.23);
            if (tSk > 0.001 && tSk < best.t) {
                best.t = tSk; best.pos = r.o + r.d * tSk;
                best.normal = normalize(best.pos - sc);
                best.mat = MAT_SKEL;
            }
            float tBody = hitSphere(r, ep + vec3(0.0, 0.24, 0.0), 0.20);
            if (tBody > 0.001 && tBody < best.t) {
                best.t = tBody; best.pos = r.o + r.d * tBody;
                best.normal = normalize(best.pos - (ep + vec3(0.0, 0.24, 0.0)));
                best.mat = MAT_SKEL;
            }
        } else if (kind == 4) {
            // Berthilda the Witch: flowing cloak + emerald face + tall witch hat!
            vec3 wc = ep + vec3(0.0, 0.38, 0.0);
            float tCloak = hitSphere(r, wc, 0.30);
            if (tCloak > 0.001 && tCloak < best.t) {
                best.t = tCloak; best.pos = r.o + r.d * tCloak;
                best.normal = normalize(best.pos - wc);
                best.mat = MAT_WITCH;
            }
            vec3 headC = ep + vec3(0.0, 0.72, 0.0);
            float tH = hitSphere(r, headC, 0.19);
            if (tH > 0.001 && tH < best.t) {
                best.t = tH; best.pos = r.o + r.d * tH;
                best.normal = normalize(best.pos - headC);
                best.mat = MAT_WITCH_SKIN;
            }
            vec3 hatC = ep + vec3(0.0, 0.96, 0.0);
            float tHat = hitSphere(r, hatC, 0.22);
            if (tHat > 0.001 && tHat < best.t) {
                best.t = tHat; best.pos = r.o + r.d * tHat;
                best.normal = normalize(best.pos - hatC);
                best.mat = MAT_WITCH;
            }
        } else {
            // Killer Bee Swarm: 3 fast orbiting golden-striped bees!
            for (int b = 0; b < 3; b++) {
                float a = u_time * 9.0 + float(b) * 2.094;
                vec3 bc = ep + vec3(cos(a) * 0.28, sin(a * 1.6) * 0.16, sin(a) * 0.28);
                float tb = hitSphere(r, bc, 0.13);
                if (tb > 0.001 && tb < best.t) {
                    best.t = tb; best.pos = r.o + r.d * tb;
                    best.normal = normalize(best.pos - bc);
                    best.mat = MAT_BEE;
                }
            }
        }
    }

    // 7. Sparks
    for (int i = 0; i < 16; i++) {
        if (i >= u_sparkCount) break;
        vec4 sp = u_sparkPos[i];
        float ts = hitSphere(r, sp.xyz, sp.w);
        if (ts > 0.001 && ts < best.t) {
            best.t = ts; best.pos = r.o + r.d * ts;
            best.normal = normalize(best.pos - sp.xyz);
            best.albedo = u_sparkCol[i];
            best.mat = MAT_SPARK;
        }
    }
}

// =========================================================================
// Test one 16x16 DDA cell (stone slab, ramp staircase, wall, turret, gem!)
// =========================================================================
void testCell(Ray r, int gx, int gz, float tEnter, float tExit, inout Hit best, bool shadowOnly) {
    // Test sparkling crystal gem hovering in this cell!
    if (!shadowOnly) {
        testGem(r, gx, gz, best);
    }

    vec4 td = fetchCastle(gx, gz);
    int ty = int(td.y);
    if (ty == 0 || ty == 13) return; // void or elevator shaft pit

    float h = td.x;
    float rise = td.z;
    int aux = int(td.w);
    float baseBottom = -0.35; // Solid architectural foundations plunging into the moat!
    float topBound = (ty == 6 || ty == 7 || (ty >= 2 && ty <= 5) || ty == 14) ? (h + rise) : h;

    float yA = r.o.y + r.d.y * max(tEnter, 0.0);
    float yB = r.o.y + r.d.y * tExit;
    if (min(yA, yB) > topBound + 0.02) return;
    if (max(yA, yB) < baseBottom - 0.02) return;

    float fx = float(gx);
    float fz = float(gz);

    // Analytic Sloped Ramp / Hidden Crystal Ramp (types 2..5, or 14)
    if ((ty >= 2 && ty <= 5) || ty == 14) {
        int dir = ty == 14 ? (aux & 3) : (ty - 2); // 0=N,1=S,2=W,3=E
        vec3 rawN = dir == 0 ? vec3(0.0, 1.0, -rise) :
                    dir == 1 ? vec3(0.0, 1.0, rise) :
                    dir == 2 ? vec3(-rise, 1.0, 0.0) :
                               vec3(rise, 1.0, 0.0);
        float dOff = dir == 0 ? (h - rise * fz) :
                     dir == 1 ? (h + rise * (1.0 + fz)) :
                     dir == 2 ? (h - rise * fx) :
                                (h + rise * (1.0 + fx));
        float denom = dot(r.d, rawN);
        if (abs(denom) > 1e-6) {
            float tp = (dOff - dot(r.o, rawN)) / denom;
            if (tp > 0.001 && tp < best.t && tp >= tEnter - 0.002 && tp <= tExit + 0.002) {
                vec3 hp = r.o + r.d * tp;
                float lu = hp.x - fx;
                float lv = hp.z - fz;
                if (lu >= -0.002 && lu <= 1.002 && lv >= -0.002 && lv <= 1.002) {
                    best.t = tp; best.pos = hp;
                    best.normal = denom < 0.0 ? normalize(rawN) : -normalize(rawN);
                    best.mat = MAT_FLOOR;
                    best.tileType = ty;
                    best.tileAux = aux;
                    best.cell = vec2(fx, fz);
                    best.tileLocal = clamp(vec2(lu, lv), 0.0, 1.0);
                }
            }
        }
        // Solid side wall beneath the ramp
        vec3 bn;
        float tb = hitBox(r, vec3(fx, baseBottom, fz), vec3(fx + 1.0, topBound, fz + 1.0), bn);
        if (tb > 0.001 && tb < best.t && bn.y < 0.5) {
            vec3 hp = r.o + r.d * tb;
            float lu = clamp(hp.x - fx, 0.0, 1.0);
            float lv = clamp(hp.z - fz, 0.0, 1.0);
            float surfH = dir == 0 ? h + rise * lv :
                          dir == 1 ? h + rise * (1.0 - lv) :
                          dir == 2 ? h + rise * lu :
                                     h + rise * (1.0 - lu);
            if (hp.y <= surfH + 0.006) {
                best.t = tb; best.pos = hp; best.normal = bn;
                best.mat = MAT_SIDE; best.tileType = ty;
                best.cell = vec2(fx, fz); best.tileLocal = vec2(lu, lv);
            }
        }
        return;
    }

    // Bridge slab (thin arch span over moat)
    float slabBot = (ty == 8) ? (h - 0.38) : baseBottom;
    vec3 n;
    float tb = hitBox(r, vec3(fx, slabBot, fz), vec3(fx + 1.0, topBound, fz + 1.0), n);
    if (tb > 0.001 && tb < best.t) {
        vec3 hp = r.o + r.d * tb;
        best.t = tb; best.pos = hp; best.normal = n;
        best.tileType = ty; best.tileAux = aux;
        best.cell = vec2(fx, fz);
        best.tileLocal = clamp(vec2(hp.x - fx, hp.z - fz), 0.0, 1.0);
        if (ty == 6) best.mat = MAT_WALL;
        else if (ty == 7) best.mat = MAT_TURRET;
        else if ((ty == 9 || ty == 10) && n.y > 0.5) best.mat = MAT_PORTAL;
        else if (n.y > 0.5) best.mat = MAT_FLOOR;
        else best.mat = MAT_SIDE;
    }
}

Hit traceScene(Ray r, bool shadowOnly) {
    Hit best;
    best.t = 1e20;
    best.pos = vec3(0.0);
    best.normal = vec3(0.0, 1.0, 0.0);
    best.albedo = vec3(0.0);
    best.f0 = 0.08;
    best.rough = 0.35;
    best.metal = 0.0;
    best.emit = 0.0;
    best.mat = MAT_NONE;
    best.tileType = 0;
    best.tileAux = 0;
    best.tileLocal = vec2(0.0);
    best.cell = vec2(0.0);

    testDynamicObjects(r, best, shadowOnly);

    // 16x16 castle grid bounding box
    vec3 bMin = vec3(0.0, -0.4, 0.0);
    vec3 bMax = vec3(16.0, 8.0, 16.0);
    vec3 invD = 1.0 / mix(r.d, vec3(1e-6), vec3(lessThan(abs(r.d), vec3(1e-6))));
    vec3 t0 = (bMin - r.o) * invD;
    vec3 t1 = (bMax - r.o) * invD;
    vec3 tMin = min(t0, t1);
    vec3 tMax = max(t0, t1);

    bool inside = (r.o.x >= bMin.x && r.o.x <= bMax.x &&
                   r.o.y >= bMin.y && r.o.y <= bMax.y &&
                   r.o.z >= bMin.z && r.o.z <= bMax.z);
    float tNear = inside ? 0.0 : max(max(tMin.x, tMin.y), tMin.z);
    float tFar = min(min(tMax.x, tMax.y), tMax.z);

    if (tFar > 0.001 && tNear < best.t && tNear <= tFar) {
        float tStart = max(tNear, 0.0) + 0.0005;
        vec3 pStart = r.o + r.d * tStart;
        int gx = int(clamp(floor(pStart.x), 0.0, 15.0));
        int gz = int(clamp(floor(pStart.z), 0.0, 15.0));
        int stepX = r.d.x > 0.0 ? 1 : (r.d.x < 0.0 ? -1 : 0);
        int stepZ = r.d.z > 0.0 ? 1 : (r.d.z < 0.0 ? -1 : 0);
        float tDeltaX = (stepX != 0) ? abs(1.0 / r.d.x) : 1e20;
        float tDeltaZ = (stepZ != 0) ? abs(1.0 / r.d.z) : 1e20;
        float nextX = (stepX > 0) ? (float(gx + 1) - pStart.x) : (pStart.x - float(gx));
        float nextZ = (stepZ > 0) ? (float(gz + 1) - pStart.z) : (pStart.z - float(gz));
        float tMaxX = (stepX != 0) ? (tStart + nextX * tDeltaX) : 1e20;
        float tMaxZ = (stepZ != 0) ? (tStart + nextZ * tDeltaZ) : 1e20;

        float tCur = tStart;
        for (int i = 0; i < 32; i++) {
            if (gx < 0 || gz < 0 || gx >= 16 || gz >= 16) break;
            if (tCur > best.t || tCur > tFar) break;
            float tExit = min(min(tMaxX, tMaxZ), tFar);
            testCell(r, gx, gz, tCur, tExit, best, shadowOnly);
            if (best.t <= tExit + 0.002) break;
            if (tMaxX < tMaxZ) { tCur = tMaxX; tMaxX += tDeltaX; gx += stepX; }
            else { tCur = tMaxZ; tMaxZ += tDeltaZ; gz += stepZ; }
        }
    }

    // Mirror castle moat plane at y = 0.0
    if (!shadowOnly && r.d.y < -1e-5 && r.o.y > 0.0) {
        float tw = -r.o.y / r.d.y;
        if (tw > 0.001 && tw < best.t) {
            best.t = tw; best.pos = r.o + r.d * tw;
            best.normal = vec3(0.0, 1.0, 0.0);
            best.mat = MAT_MOAT;
        }
    }

    return best;
}

vec3 sampleSky(vec3 dir) {
    vec3 nd = normalize(dir);
    float h = clamp(nd.y * 0.85 + 0.15, 0.0, 1.0);
    vec3 sky = mix(u_skyHorizon, u_skyTop, safePow(h, 0.72));

    // Distant starry sparkle for authentic nocturnal fairy-tale castle vibe
    if (nd.y > 0.04) {
        vec2 suv = floor(nd.xz / (nd.y + 0.25) * 42.0);
        float st = fract(sin(dot(suv, vec2(127.1, 311.7))) * 43758.5453);
        if (st > 0.992) {
            float twinkle = 0.55 + 0.45 * sin(u_time * 3.0 + st * 90.0);
            sky += vec3(0.95, 0.96, 1.0) * twinkle * 0.85;
        }
    }

    // Sun / moon glow
    float sd = max(dot(nd, normalize(u_sunDir)), 0.0);
    sky += u_sunColor * (safePow(sd, 18.0) * 0.36 + smoothstep(0.993, 0.997, sd) * 1.4);
    return sky;
}

void resolveMaterial(inout Hit hit) {
    if (hit.mat == MAT_FLOOR) {
        vec2 uv = hit.tileLocal;
        float ck = mod(hit.cell.x + hit.cell.y, 2.0);
        float bevel = smoothstep(0.07, 0.0, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
        vec3 baseCol = mix(u_floorA, u_floorB, ck);
        // Ornate carved diamond inlay on every castle tile
        float dia = smoothstep(0.06, 0.0, abs(abs(uv.x - 0.5) + abs(uv.y - 0.5) - 0.36));
        baseCol = mix(baseCol, u_trimColor, dia * 0.16);
        baseCol = mix(baseCol, baseCol * 0.65, bevel * 0.42);
        hit.f0 = 0.12 + u_floorReflect * 0.45;
        hit.rough = 0.18;
        hit.metal = 0.08;
        hit.emit = 0.0;

        if (hit.tileType >= 2 && hit.tileType <= 5) {
            // Crisp painted stone staircase treads!
            float sAxis = (hit.tileType == 2 || hit.tileType == 3) ? uv.y : uv.x;
            float tread = smoothstep(0.14, 0.0, abs(fract(sAxis * 4.0) - 0.5));
            baseCol = mix(baseCol, u_trimColor, tread * 0.25);
        } else if (hit.tileType == 14) {
            // Shimmering crystal Hidden Ramp!
            float pulse = 0.55 + 0.45 * sin(u_time * 3.8 + hit.cell.x);
            baseCol = mix(baseCol, u_accentColor, 0.42 + pulse * 0.18);
            hit.emit = 0.25 + pulse * 0.2;
        } else if (hit.tileType == 11) {
            // Secret Warp Corner Rune!
            float ring = smoothstep(0.09, 0.015, abs(length(uv - 0.5) - 0.32));
            float pulse = 0.5 + 0.5 * sin(u_time * 5.2);
            baseCol = mix(baseCol, vec3(0.35, 0.96, 1.0), ring * (0.65 + pulse * 0.3));
            hit.emit = ring * (0.45 + pulse * 0.4);
        }

        // Subtle contact AO under Bentley Bear
        float dB = length(hit.pos.xz - u_bearPos.xz);
        float hB = max(0.0, u_bearPos.y - hit.pos.y);
        float ao = smoothstep(0.05, 0.58 + hB * 0.25, dB);
        baseCol *= mix(0.55, 1.0, ao);

        hit.albedo = baseCol;
    } else if (hit.mat == MAT_SIDE) {
        // Ornate masonry brick courses along castle cliff sides!
        float row = floor(hit.pos.y * 3.0);
        float mortarY = smoothstep(0.08, 0.0, abs(fract(hit.pos.y * 3.0) - 0.5));
        float brickX = (abs(hit.normal.x) > 0.5 ? hit.pos.z : hit.pos.x) * 2.0 + mod(row, 2.0) * 0.5;
        float mortarX = smoothstep(0.06, 0.0, abs(fract(brickX) - 0.5));
        vec3 baseSide = mix(u_wallColor * 0.72, u_floorB * 0.7, 0.35);
        baseSide = mix(baseSide, baseSide * 0.45, max(mortarX, mortarY) * 0.48);
        hit.albedo = baseSide;
        hit.f0 = 0.10; hit.rough = 0.42; hit.metal = 0.05; hit.emit = 0.0;
    } else if (hit.mat == MAT_WALL || hit.mat == MAT_TURRET) {
        bool top = hit.normal.y > 0.5;
        vec3 baseW = top ? mix(u_wallColor, u_trimColor, 0.45) : u_wallColor;
        // Crenellated gold trim band near parapet tops
        if (!top) {
            float merlon = smoothstep(0.05, 0.0, abs(fract(hit.pos.y * 2.5) - 0.5));
            baseW = mix(baseW, u_trimColor, merlon * 0.28);
            if (hit.mat == MAT_TURRET) {
                float spire = smoothstep(0.24, 0.0, abs(hit.tileLocal.x - 0.5)) *
                              step(0.25, fract(hit.pos.y * 1.2));
                baseW = mix(baseW, u_trimColor * 0.9, spire * 0.25);
            }
        }
        hit.albedo = baseW;
        hit.f0 = 0.24; hit.rough = 0.24; hit.metal = 0.18; hit.emit = 0.0;
    } else if (hit.mat == MAT_MOAT) {
        float r1 = sin(hit.pos.x * 1.6 + u_time * 1.4) * cos(hit.pos.z * 1.5 - u_time * 1.2);
        float r2 = sin((hit.pos.x - hit.pos.z) * 2.8 + u_time * 1.8);
        hit.normal = normalize(vec3(r1 * 0.025, 1.0, r2 * 0.025));
        hit.albedo = u_moatColor;
        hit.f0 = 0.58; hit.rough = 0.04; hit.metal = 0.06; hit.emit = 0.0;
    } else if (hit.mat == MAT_PORTAL) {
        float ring = sin(length(hit.tileLocal - 0.5) * 20.0 - u_time * 6.5) * 0.5 + 0.5;
        hit.albedo = mix(vec3(0.08, 0.24, 0.56), vec3(0.28, 0.94, 1.0), ring);
        hit.emit = 0.55 + ring * 0.85;
        hit.f0 = 0.65; hit.rough = 0.05; hit.metal = 0.1;
    } else if (hit.mat == MAT_ELEVATOR) {
        hit.albedo = mix(vec3(0.76, 0.56, 0.22), vec3(0.98, 0.88, 0.45), hit.normal.y > 0.5 ? 0.6 : 0.1);
        hit.f0 = 0.68; hit.rough = 0.14; hit.metal = 0.72; hit.emit = 0.08;
    } else if (hit.mat == MAT_GEM) {
        hit.f0 = 0.90; hit.rough = 0.02; hit.metal = 0.32;
    } else if (hit.mat == MAT_BEAR_FUR) {
        // Warm chestnut plush bear fur with subtle golden rim when wearing Magic Hat!
        hit.albedo = vec3(0.56, 0.30, 0.14);
        if (u_bearHasHat > 0.5) {
            float flash = 0.5 + 0.5 * sin(u_time * 14.0);
            hit.albedo = mix(hit.albedo, vec3(0.98, 0.84, 0.32), flash * 0.35);
            hit.emit = 0.18 + flash * 0.15;
        } else {
            hit.emit = 0.04;
        }
        hit.f0 = 0.06; hit.rough = 0.58; hit.metal = 0.02;
    } else if (hit.mat == MAT_BEAR_BELLY) {
        hit.albedo = vec3(0.90, 0.74, 0.52);
        hit.f0 = 0.05; hit.rough = 0.62; hit.metal = 0.0; hit.emit = 0.03;
    } else if (hit.mat == MAT_BEAR_DARK) {
        hit.albedo = vec3(0.06, 0.04, 0.04);
        hit.f0 = 0.48; hit.rough = 0.08; hit.metal = 0.1; hit.emit = 0.0;
    } else if (hit.mat == MAT_HAT) {
        float star = step(0.92, fract(sin(dot(floor(hit.pos.xy * 18.0), vec2(12.9, 78.2))) * 4375.5));
        hit.albedo = mix(vec3(0.18, 0.14, 0.62), vec3(1.0, 0.90, 0.35), star);
        hit.f0 = 0.32; hit.rough = 0.24; hit.metal = 0.25; hit.emit = 0.22 + star * 0.65;
    } else if (hit.mat == MAT_HAT_GOLD) {
        hit.albedo = vec3(1.0, 0.82, 0.22);
        hit.f0 = 0.88; hit.rough = 0.12; hit.metal = 0.85; hit.emit = 0.45;
    } else if (hit.mat == MAT_HONEY_POT) {
        hit.albedo = vec3(0.76, 0.38, 0.16);
        hit.f0 = 0.28; hit.rough = 0.24; hit.metal = 0.1; hit.emit = 0.05;
    } else if (hit.mat == MAT_HONEY) {
        hit.albedo = vec3(1.0, 0.72, 0.12);
        hit.f0 = 0.68; hit.rough = 0.06; hit.metal = 0.05; hit.emit = 0.38;
    } else if (hit.mat == MAT_BALL) {
        hit.albedo = vec3(0.76, 0.90, 1.0);
        hit.f0 = 0.92; hit.rough = 0.03; hit.metal = 0.95; hit.emit = 0.12;
    } else if (hit.mat == MAT_EATER) {
        hit.albedo = vec3(0.18, 0.92, 0.36);
        hit.f0 = 0.32; hit.rough = 0.22; hit.metal = 0.1; hit.emit = 0.14;
    } else if (hit.mat == MAT_TREE_BARK) {
        hit.albedo = vec3(0.36, 0.20, 0.12);
        hit.f0 = 0.05; hit.rough = 0.72; hit.metal = 0.0; hit.emit = 0.0;
    } else if (hit.mat == MAT_TREE_LEAF) {
        hit.albedo = vec3(0.14, 0.56, 0.22);
        hit.f0 = 0.08; hit.rough = 0.48; hit.metal = 0.0; hit.emit = 0.06;
    } else if (hit.mat == MAT_SKEL) {
        hit.albedo = vec3(0.92, 0.90, 0.84);
        hit.f0 = 0.22; hit.rough = 0.30; hit.metal = 0.05; hit.emit = 0.18;
    } else if (hit.mat == MAT_WITCH) {
        hit.albedo = vec3(0.32, 0.08, 0.48);
        hit.f0 = 0.28; hit.rough = 0.28; hit.metal = 0.15; hit.emit = 0.22;
    } else if (hit.mat == MAT_WITCH_SKIN) {
        hit.albedo = vec3(0.42, 0.88, 0.32);
        hit.f0 = 0.12; hit.rough = 0.42; hit.metal = 0.0; hit.emit = 0.14;
    } else if (hit.mat == MAT_BEE) {
        float stripe = step(0.48, fract(hit.pos.y * 14.0));
        hit.albedo = mix(vec3(0.08, 0.06, 0.04), vec3(1.0, 0.84, 0.14), stripe);
        hit.f0 = 0.28; hit.rough = 0.24; hit.metal = 0.15; hit.emit = stripe * 0.4;
    } else if (hit.mat == MAT_CAULDRON) {
        hit.albedo = vec3(0.14, 0.15, 0.18);
        hit.f0 = 0.42; hit.rough = 0.28; hit.metal = 0.78; hit.emit = 0.0;
    } else if (hit.mat == MAT_POTION) {
        float bub = 0.5 + 0.5 * sin(u_time * 6.0 + hit.pos.x * 12.0);
        hit.albedo = mix(vec3(0.12, 0.96, 0.36), vec3(0.68, 1.0, 0.42), bub);
        hit.emit = 1.15; hit.f0 = 0.5; hit.rough = 0.06; hit.metal = 0.0;
    } else if (hit.mat == MAT_EYE_GLOW) {
        hit.albedo = vec3(1.0, 0.92, 0.28); hit.emit = 2.0;
    } else if (hit.mat == MAT_SPARK) {
        hit.emit = 2.8;
    }
}

float traceShadow(vec3 pos, vec3 n, vec3 lDir) {
    Hit sh = traceScene(Ray(pos + n * 0.03, lDir), true);
    if (sh.mat != MAT_NONE && sh.t < 20.0) return 0.34;
    return 1.0;
}

vec3 shadeHit(Hit hit, Ray r) {
    if (hit.mat == MAT_SPARK || hit.mat == MAT_EYE_GLOW) {
        return hit.albedo * hit.emit;
    }
    vec3 lDir = normalize(u_sunDir);
    vec3 viewDir = normalize(-r.d);
    float shadow = 1.0;
    if (hit.mat == MAT_FLOOR || hit.mat == MAT_WALL || hit.mat == MAT_BEAR_FUR) {
        if (u_quality >= 2) {
            vec3 tang = normalize(cross(lDir, vec3(0.0, 1.0, 0.0)));
            shadow = 0.5 * (
                traceShadow(hit.pos, hit.normal, normalize(lDir + tang * 0.035)) +
                traceShadow(hit.pos, hit.normal, normalize(lDir - tang * 0.035))
            );
        } else {
            shadow = traceShadow(hit.pos, hit.normal, lDir);
        }
    }

    float diff = max(dot(hit.normal, lDir), 0.0);
    vec3 hv = normalize(lDir + viewDir);
    float shine = clamp(2.0 / max(hit.rough * hit.rough, 0.002), 14.0, 220.0);
    float spec = safePow(max(dot(hit.normal, hv), 0.0), shine);
    // Warm fill rim from camera-back side so Bentley & castle silhouettes pop crisply!
    float rim = safePow(1.0 - max(dot(hit.normal, viewDir), 0.0), 3.0);

    float hemi = clamp(hit.normal.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 ambient = mix(u_fogColor * 0.42, mix(u_skyHorizon, u_skyTop, 0.35) * 0.58, hemi);

    vec3 diffTint = hit.albedo * (1.0 - hit.metal * 0.58);
    vec3 specTint = mix(vec3(1.0), hit.albedo, hit.metal);
    vec3 rimCol = hit.mat == MAT_BEAR_FUR ? vec3(1.0, 0.85, 0.55) * rim * 0.32 : vec3(0.0);

    return diffTint * (ambient + hit.emit + u_sunColor * diff * shadow * 0.96) +
           specTint * u_sunColor * spec * shadow * (hit.mat == MAT_GEM ? 1.65 : 0.85) +
           rimCol;
}

vec3 render(Ray primary) {
    vec3 accum = vec3(0.0);
    vec3 throughput = vec3(1.0);
    Ray cur = primary;
    float firstT = 50.0;

    int maxBounces = (u_quality == 0) ? 1 : (u_quality == 1 ? 2 : 3);
    for (int bounce = 0; bounce < 3; bounce++) {
        if (bounce >= maxBounces) break;

        Hit hit = traceScene(cur, false);
        if (bounce == 0) firstT = hit.t;

        if (hit.mat == MAT_NONE) {
            accum += throughput * sampleSky(cur.d);
            break;
        }

        resolveMaterial(hit);
        vec3 local = shadeHit(hit, cur);

        if (hit.mat == MAT_SPARK || hit.mat == MAT_EYE_GLOW) {
            accum += throughput * local;
            break;
        }

        float cosT = max(dot(hit.normal, -cur.d), 0.0);
        float fresnel = schlick(cosT, hit.f0);
        float reflW = clamp(fresnel * (bounce == 0 ? 1.0 : 0.72), 0.0, 0.90);

        if (bounce == maxBounces - 1) {
            vec3 envCol = sampleSky(reflect(cur.d, hit.normal));
            vec3 rt = hit.metal > 0.45 ? mix(vec3(1.0), hit.albedo, 0.6) : vec3(1.0);
            accum += throughput * mix(local, envCol * rt, reflW * 0.65);
            break;
        }

        accum += throughput * local * (1.0 - reflW * 0.68);
        vec3 rt = hit.metal > 0.45 ? mix(vec3(1.0), hit.albedo, 0.6) : vec3(1.0);
        throughput *= reflW * rt;
        if (max(max(throughput.r, throughput.g), throughput.b) < 0.045) break;

        cur.o = hit.pos + hit.normal * 0.025;
        cur.d = reflect(cur.d, hit.normal);
    }

    float fogAmt = 1.0 - exp(-u_fogDensity * firstT * 0.85);
    accum = mix(accum, u_fogColor, clamp(fogAmt, 0.0, 0.72));

    // ACES Filmic Tone Mapping
    accum = max(accum, vec3(0.0));
    accum = (accum * (2.51 * accum + 0.03)) /
            (accum * (2.43 * accum + 0.59) + 0.14);

    if (u_bearFlash > 0.05) {
        accum = mix(accum, vec3(1.0, 0.96, 0.85), u_bearFlash * 0.16);
    }
    return clamp(accum, 0.0, 1.0);
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution) / max(u_resolution.y, 1.0);
    vec3 rd = normalize(u_camForward * u_focalLength + u_camRight * uv.x + u_camUp * uv.y);
    vec3 col = render(Ray(u_camPos, rd));
    col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
    fragColor = vec4(col, 1.0);
}
`;
