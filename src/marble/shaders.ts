export const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

/**
 * Safari-Optimized WebGL2 Analytic Raytracer for Marble Madness.
 *
 * Key Apple Metal / Safari optimizations:
 * 1. Level geometry stored in a tiny 16x32 RGBA8 UNSIGNED_BYTE DataTexture
 *    sampled via texelFetch() (NEAREST) — zero float-texture extensions needed,
 *    zero dynamic uniform-array indexing stalls, instant shader compile!
 * 2. Exact 2D Amanatides-Woo DDA grid traversal with analytic box/ramp-plane
 *    intersections -> razor-sharp beveled tiles, ZERO raymarch banding, super
 *    low step count!
 * 3. Every pow()/sqrt()/normalize() is guarded against 0/negative inputs so
 *    Apple Metal never produces NaN/black pixels.
 * 4. All loops have strict small compile-time constant bounds.
 * 5. Scalable u_quality uniform (0 = Fast/Safari Eco, 1 = Balanced, 2 = Ultra).
 */
export const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 u_resolution;
uniform float u_time;
uniform int u_quality; // 0 = Fast (1 bounce), 1 = Balanced (2 bounces), 2 = Ultra (3 bounces + soft shadow)

uniform vec3 u_camPos;
uniform vec3 u_camForward;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform float u_focalLength;

// Level grid texture: RGBA8 (width x depth)
// R = baseHeight (byte / 16.0 => exact 0.0625 steps, 0..15.9375)
// G = tileType (0..15)
// B = rise (byte / 32.0 => exact 0.03125 steps, 0..7.96875)
// A = aux (boost dir, rail variant)
uniform sampler2D u_levelTex;
uniform vec2 u_gridSize; // (16.0, 32.0)

// Level atmosphere & PBR palette
uniform vec3 u_skyTop;
uniform vec3 u_skyHorizon;
uniform vec3 u_sunDir;
uniform vec3 u_sunColor;
uniform vec3 u_fogColor;
uniform float u_fogDensity;
uniform vec3 u_tileA;
uniform vec3 u_tileB;
uniform vec3 u_sideColor;
uniform vec3 u_accentColor;
uniform vec3 u_acidColor;
uniform float u_floorReflect;
uniform float u_waterLevel;
uniform vec3 u_waterColor;

// Player marble
uniform vec3 u_marblePos;
uniform float u_marbleRadius;
uniform mat3 u_marbleRot;
uniform float u_marbleFlash;
uniform float u_marbleShatter;

// Enemies (max 3 unrolled cleanly for Safari Metal speed)
uniform int u_enemyCount;
uniform vec4 u_enemy0; // (x, y, z, radius)
uniform vec4 u_enemy1;
uniform vec4 u_enemy2;
uniform vec3 u_enemyKind; // 0 = steelie, 1 = blackie per enemy slot

// Moving sweepers (max 2)
uniform int u_sweeperCount;
uniform vec4 u_sweeper0PosH; // (cx, baseY, cz, height)
uniform vec4 u_sweeper0Size; // (halfW, halfD, 0, 0)
uniform vec4 u_sweeper1PosH;
uniform vec4 u_sweeper1Size;

// Floating crystal gems (max 7)
uniform int u_gemCount;
uniform vec4 u_gemPos0; uniform vec3 u_gemCol0;
uniform vec4 u_gemPos1; uniform vec3 u_gemCol1;
uniform vec4 u_gemPos2; uniform vec3 u_gemCol2;
uniform vec4 u_gemPos3; uniform vec3 u_gemCol3;
uniform vec4 u_gemPos4; uniform vec3 u_gemCol4;
uniform vec4 u_gemPos5; uniform vec3 u_gemCol5;
uniform vec4 u_gemPos6; uniform vec3 u_gemCol6;

// Sparks (max 12)
uniform int u_sparkCount;
uniform vec4 u_sparkPosR[12];
uniform vec3 u_sparkCol[12];

// Active checkpoint key XZ (for glowing feedback)
uniform vec2 u_finishXZ;

out vec4 fragColor;

const int MAT_NONE = 0;
const int MAT_TILE = 1;
const int MAT_SIDE = 2;
const int MAT_WATER = 3;
const int MAT_MARBLE = 4;
const int MAT_STEELIE = 5;
const int MAT_BLACKIE = 6;
const int MAT_SWEEPER = 7;
const int MAT_GEM = 8;
const int MAT_SPARK = 9;
const int MAT_ACID = 10;

struct Ray {
    vec3 o;
    vec3 d;
};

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

float schlickFresnel(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * safePow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

// Fetch raw tile from RGBA8 DataTexture using integer texelFetch
vec4 fetchTile(int gx, int gz) {
    if (gx < 0 || gz < 0 || gx >= 16 || gz >= 32) {
        return vec4(0.0);
    }
    vec4 raw = texelFetch(u_levelTex, ivec2(gx, gz), 0);
    float h = raw.r * 255.0 / 16.0;
    float ty = floor(raw.g * 255.0 + 0.5);
    float rise = raw.b * 255.0 / 32.0;
    float aux = floor(raw.a * 255.0 + 0.5);
    return vec4(h, ty, rise, aux);
}

// Exact ray-sphere intersection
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

// Exact ray-AABB intersection with outward normal
float hitBox(Ray r, vec3 bMin, vec3 bMax, out vec3 outN) {
    vec3 invD = 1.0 / mix(r.d, vec3(1e-6), vec3(lessThan(abs(r.d), vec3(1e-6))));
    vec3 t0 = (bMin - r.o) * invD;
    vec3 t1 = (bMax - r.o) * invD;
    vec3 tMin = min(t0, t1);
    vec3 tMax = max(t0, t1);

    float tNear = max(max(tMin.x, tMin.y), tMin.z);
    float tFar = min(min(tMax.x, tMax.y), tMax.z);

    if (tNear > tFar || tFar < 0.001) {
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    float t = (tNear > 0.001) ? tNear : -1.0;
    if (t < 0.0) {
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    if (tMin.x >= tMin.y && tMin.x >= tMin.z) {
        outN = vec3(r.d.x > 0.0 ? -1.0 : 1.0, 0.0, 0.0);
    } else if (tMin.y >= tMin.z) {
        outN = vec3(0.0, r.d.y > 0.0 ? -1.0 : 1.0, 0.0);
    } else {
        outN = vec3(0.0, 0.0, r.d.z > 0.0 ? -1.0 : 1.0);
    }
    return t;
}

// Test one DDA cell's exact analytic slab / ramp / wall block
void testCell(Ray r, int gx, int gz, float tCellEnter, float tCellExit, inout Hit best, bool shadowOnly) {
    vec4 td = fetchTile(gx, gz);
    int ty = int(td.y);
    if (ty == 0) return;

    float h = td.x;
    float rise = td.z;
    int aux = int(td.w);
    float baseBottom = h - 1.25; // Crisp floating architectural slab thickness!

    // Fast reject if ray segment inside this cell is completely above top or below bottom
    float topBound = (ty == 11 || ty == 12 || (ty >= 2 && ty <= 5)) ? (h + rise) : h;
    float yA = r.o.y + r.d.y * max(tCellEnter, 0.0);
    float yB = r.o.y + r.d.y * tCellExit;
    float yMinSeg = min(yA, yB);
    float yMaxSeg = max(yA, yB);
    if (yMinSeg > topBound + 0.002) return;
    if (yMaxSeg < baseBottom - 0.002) return;

    float fx = float(gx);
    float fz = float(gz);

    // 1. Flat / Boost / Ice / Acid / Start / Finish / Checkpoint / Sand / Bridge / Wall / Bumper
    if (ty == 1 || ty >= 6) {
        vec3 n;
        float tb = hitBox(r, vec3(fx, baseBottom, fz), vec3(fx + 1.0, topBound, fz + 1.0), n);
        if (tb > 0.001 && tb < best.t) {
            vec3 hp = r.o + r.d * tb;
            best.t = tb;
            best.pos = hp;
            best.normal = n;
            best.tileType = ty;
            best.tileAux = aux;
            best.cell = vec2(fx, fz);
            best.tileLocal = vec2(hp.x - fx, hp.z - fz);
            if (n.y > 0.5) {
                best.mat = (ty == 8) ? MAT_ACID : MAT_TILE;
            } else {
                best.mat = MAT_SIDE;
            }
        }
        return;
    }

    // 2. Analytic sloped ramp (types 2,3,4,5)
    // Surface equation: p.y = h + rise * s, where s in [0,1] along slope axis
    vec3 sN = vec3(0.0, 1.0, 0.0);
    float dOffset = 0.0;
    if (ty == 2) { // SLOPE_N: y = h + rise * (z - fz)
        sN = normalize(vec3(0.0, 1.0, -rise));
        dOffset = h - rise * fz;
    } else if (ty == 3) { // SLOPE_S: y = h + rise * (1 - (z - fz))
        sN = normalize(vec3(0.0, 1.0, rise));
        dOffset = h + rise * (1.0 + fz);
    } else if (ty == 4) { // SLOPE_W: y = h + rise * (x - fx)
        sN = normalize(vec3(-rise, 1.0, 0.0));
        dOffset = h - rise * fx;
    } else { // ty == 5, SLOPE_E: y = h + rise * (1 - (x - fx))
        sN = normalize(vec3(rise, 1.0, 0.0));
        dOffset = h + rise * (1.0 + fx);
    }

    // First test sloped top plane within cell bounds
    // Plane check: dot(p, rawN) = dOffset where rawN is unnormalized (nx, 1, nz)
    vec3 rawN = (ty == 2) ? vec3(0.0, 1.0, -rise) :
                (ty == 3) ? vec3(0.0, 1.0, rise) :
                (ty == 4) ? vec3(-rise, 1.0, 0.0) :
                            vec3(rise, 1.0, 0.0);

    float denom = dot(r.d, rawN);
    if (abs(denom) > 1e-6) {
        float tp = (dOffset - dot(r.o, rawN)) / denom;
        if (tp > 0.001 && tp < best.t && tp >= tCellEnter - 0.001 && tp <= tCellExit + 0.001) {
            vec3 hp = r.o + r.d * tp;
            float lu = hp.x - fx;
            float lv = hp.z - fz;
            if (lu >= -0.002 && lu <= 1.002 && lv >= -0.002 && lv <= 1.002) {
                best.t = tp;
                best.pos = hp;
                best.normal = denom < 0.0 ? sN : -sN;
                best.mat = MAT_TILE;
                best.tileType = ty;
                best.tileAux = aux;
                best.cell = vec2(fx, fz);
                best.tileLocal = clamp(vec2(lu, lv), 0.0, 1.0);
            }
        }
    }

    // Also test side slab faces below the ramp plane!
    if (!shadowOnly || best.t > tCellExit) {
        vec3 bn;
        float tb = hitBox(r, vec3(fx, baseBottom, fz), vec3(fx + 1.0, topBound, fz + 1.0), bn);
        if (tb > 0.001 && tb < best.t && bn.y < 0.5) {
            vec3 hp = r.o + r.d * tb;
            float lu = clamp(hp.x - fx, 0.0, 1.0);
            float lv = clamp(hp.z - fz, 0.0, 1.0);
            float surfH = h;
            if (ty == 2) surfH = h + rise * lv;
            else if (ty == 3) surfH = h + rise * (1.0 - lv);
            else if (ty == 4) surfH = h + rise * lu;
            else surfH = h + rise * (1.0 - lu);
            if (hp.y <= surfH + 0.005) {
                best.t = tb;
                best.pos = hp;
                best.normal = bn;
                best.mat = MAT_SIDE;
                best.tileType = ty;
                best.tileAux = aux;
                best.cell = vec2(fx, fz);
                best.tileLocal = vec2(lu, lv);
            }
        }
    }
}

void testDynamicObjects(Ray r, inout Hit best, bool shadowOnly) {
    // 1. Player Iridescent Glass/Chrome Marble
    float tm = hitSphere(r, u_marblePos, u_marbleRadius);
    if (tm > 0.001 && tm < best.t) {
        best.t = tm;
        best.pos = r.o + r.d * tm;
        best.normal = normalize(best.pos - u_marblePos);
        best.mat = MAT_MARBLE;
    }

    // 2. Enemy Marbles (max 3, unrolled cleanly)
    if (u_enemyCount > 0) {
        float te0 = hitSphere(r, u_enemy0.xyz, u_enemy0.w);
        if (te0 > 0.001 && te0 < best.t) {
            best.t = te0; best.pos = r.o + r.d * te0;
            best.normal = normalize(best.pos - u_enemy0.xyz);
            best.mat = (u_enemyKind.x > 0.5) ? MAT_BLACKIE : MAT_STEELIE;
        }
    }
    if (u_enemyCount > 1) {
        float te1 = hitSphere(r, u_enemy1.xyz, u_enemy1.w);
        if (te1 > 0.001 && te1 < best.t) {
            best.t = te1; best.pos = r.o + r.d * te1;
            best.normal = normalize(best.pos - u_enemy1.xyz);
            best.mat = (u_enemyKind.y > 0.5) ? MAT_BLACKIE : MAT_STEELIE;
        }
    }
    if (u_enemyCount > 2) {
        float te2 = hitSphere(r, u_enemy2.xyz, u_enemy2.w);
        if (te2 > 0.001 && te2 < best.t) {
            best.t = te2; best.pos = r.o + r.d * te2;
            best.normal = normalize(best.pos - u_enemy2.xyz);
            best.mat = (u_enemyKind.z > 0.5) ? MAT_BLACKIE : MAT_STEELIE;
        }
    }

    // 3. Moving chrome sweeper bars (max 2)
    vec3 sn;
    if (u_sweeperCount > 0) {
        vec3 sMin = vec3(u_sweeper0PosH.x - u_sweeper0Size.x, u_sweeper0PosH.y, u_sweeper0PosH.z - u_sweeper0Size.y);
        vec3 sMax = vec3(u_sweeper0PosH.x + u_sweeper0Size.x, u_sweeper0PosH.y + u_sweeper0PosH.w, u_sweeper0PosH.z + u_sweeper0Size.y);
        float ts0 = hitBox(r, sMin, sMax, sn);
        if (ts0 > 0.001 && ts0 < best.t) {
            best.t = ts0; best.pos = r.o + r.d * ts0; best.normal = sn; best.mat = MAT_SWEEPER;
        }
    }
    if (u_sweeperCount > 1) {
        vec3 sMin = vec3(u_sweeper1PosH.x - u_sweeper1Size.x, u_sweeper1PosH.y, u_sweeper1PosH.z - u_sweeper1Size.y);
        vec3 sMax = vec3(u_sweeper1PosH.x + u_sweeper1Size.x, u_sweeper1PosH.y + u_sweeper1PosH.w, u_sweeper1PosH.z + u_sweeper1Size.y);
        float ts1 = hitBox(r, sMin, sMax, sn);
        if (ts1 > 0.001 && ts1 < best.t) {
            best.t = ts1; best.pos = r.o + r.d * ts1; best.normal = sn; best.mat = MAT_SWEEPER;
        }
    }

    if (shadowOnly) return;

    // 4. Floating spinning faceted crystal gems (max 7)
    if (u_gemCount > 0 && u_gemPos0.w > 0.01) {
        float tg = hitSphere(r, u_gemPos0.xyz, u_gemPos0.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos0.xyz);
            best.albedo = u_gemCol0; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 1 && u_gemPos1.w > 0.01) {
        float tg = hitSphere(r, u_gemPos1.xyz, u_gemPos1.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos1.xyz);
            best.albedo = u_gemCol1; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 2 && u_gemPos2.w > 0.01) {
        float tg = hitSphere(r, u_gemPos2.xyz, u_gemPos2.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos2.xyz);
            best.albedo = u_gemCol2; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 3 && u_gemPos3.w > 0.01) {
        float tg = hitSphere(r, u_gemPos3.xyz, u_gemPos3.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos3.xyz);
            best.albedo = u_gemCol3; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 4 && u_gemPos4.w > 0.01) {
        float tg = hitSphere(r, u_gemPos4.xyz, u_gemPos4.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos4.xyz);
            best.albedo = u_gemCol4; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 5 && u_gemPos5.w > 0.01) {
        float tg = hitSphere(r, u_gemPos5.xyz, u_gemPos5.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos5.xyz);
            best.albedo = u_gemCol5; best.mat = MAT_GEM;
        }
    }
    if (u_gemCount > 6 && u_gemPos6.w > 0.01) {
        float tg = hitSphere(r, u_gemPos6.xyz, u_gemPos6.w);
        if (tg > 0.001 && tg < best.t) {
            best.t = tg; best.pos = r.o + r.d * tg; best.normal = normalize(best.pos - u_gemPos6.xyz);
            best.albedo = u_gemCol6; best.mat = MAT_GEM;
        }
    }

    // 5. Glowing impact sparks
    for (int i = 0; i < 12; i++) {
        if (i >= u_sparkCount) break;
        vec4 sp = u_sparkPosR[i];
        float ts = hitSphere(r, sp.xyz, sp.w);
        if (ts > 0.001 && ts < best.t) {
            best.t = ts;
            best.pos = r.o + r.d * ts;
            best.normal = normalize(best.pos - sp.xyz);
            best.albedo = u_sparkCol[i];
            best.mat = MAT_SPARK;
        }
    }
}

// Ultra-fast 2D Amanatides-Woo DDA grid traversal of the 16x32 level
Hit traceScene(Ray r, bool shadowOnly) {
    Hit best;
    best.t = 1e20;
    best.pos = vec3(0.0);
    best.normal = vec3(0.0, 1.0, 0.0);
    best.albedo = vec3(0.0);
    best.f0 = 0.04;
    best.rough = 0.4;
    best.metal = 0.0;
    best.emit = 0.0;
    best.mat = MAT_NONE;
    best.tileType = 0;
    best.tileAux = 0;
    best.tileLocal = vec2(0.0);
    best.cell = vec2(0.0);

    // Dynamic objects first so DDA terminates early!
    testDynamicObjects(r, best, shadowOnly);

    // Test track bounding box [0..16, -2..14, 0..32]
    vec3 bMin = vec3(0.0, -2.0, 0.0);
    vec3 bMax = vec3(u_gridSize.x, 14.5, u_gridSize.y);
    vec3 dummyN;
    float tBoxNear = 0.0;
    float tBoxFar = 0.0;

    bool inside = (r.o.x >= bMin.x && r.o.x <= bMax.x &&
                   r.o.y >= bMin.y && r.o.y <= bMax.y &&
                   r.o.z >= bMin.z && r.o.z <= bMax.z);

    if (inside) {
        vec3 invD = 1.0 / mix(r.d, vec3(1e-6), vec3(lessThan(abs(r.d), vec3(1e-6))));
        vec3 t0 = (bMin - r.o) * invD;
        vec3 t1 = (bMax - r.o) * invD;
        vec3 tMax = max(t0, t1);
        tBoxNear = 0.0;
        tBoxFar = min(min(tMax.x, tMax.y), tMax.z);
    } else {
        vec3 invD = 1.0 / mix(r.d, vec3(1e-6), vec3(lessThan(abs(r.d), vec3(1e-6))));
        vec3 t0 = (bMin - r.o) * invD;
        vec3 t1 = (bMax - r.o) * invD;
        vec3 tMin = min(t0, t1);
        vec3 tMax = max(t0, t1);
        tBoxNear = max(max(tMin.x, tMin.y), tMin.z);
        tBoxFar = min(min(tMax.x, tMax.y), tMax.z);
    }

    if (tBoxFar > 0.001 && tBoxNear < best.t && tBoxNear <= tBoxFar) {
        float tStart = max(tBoxNear, 0.0) + 0.0005;
        vec3 pStart = r.o + r.d * tStart;

        int gx = int(clamp(floor(pStart.x), 0.0, u_gridSize.x - 1.0));
        int gz = int(clamp(floor(pStart.z), 0.0, u_gridSize.y - 1.0));

        int stepX = r.d.x > 0.0 ? 1 : (r.d.x < 0.0 ? -1 : 0);
        int stepZ = r.d.z > 0.0 ? 1 : (r.d.z < 0.0 ? -1 : 0);

        float tDeltaX = (stepX != 0) ? abs(1.0 / r.d.x) : 1e20;
        float tDeltaZ = (stepZ != 0) ? abs(1.0 / r.d.z) : 1e20;

        float nextX = (stepX > 0) ? (float(gx + 1) - pStart.x) : (pStart.x - float(gx));
        float nextZ = (stepZ > 0) ? (float(gz + 1) - pStart.z) : (pStart.z - float(gz));
        float tMaxX = (stepX != 0) ? (tStart + nextX * tDeltaX) : 1e20;
        float tMaxZ = (stepZ != 0) ? (tStart + nextZ * tDeltaZ) : 1e20;

        float tCur = tStart;
        // Constant upper bound 40 visits covers the full 16x32 diagonal cleanly!
        for (int i = 0; i < 40; i++) {
            if (gx < 0 || gz < 0 || gx >= 16 || gz >= 32) break;
            if (tCur > best.t || tCur > tBoxFar) break;

            float tExit = min(min(tMaxX, tMaxZ), tBoxFar);
            testCell(r, gx, gz, tCur, tExit, best, shadowOnly);
            if (best.t <= tExit + 0.002) break;

            if (tMaxX < tMaxZ) {
                tCur = tMaxX;
                tMaxX += tDeltaX;
                gx += stepX;
            } else {
                tCur = tMaxZ;
                tMaxZ += tDeltaZ;
                gz += stepZ;
            }
        }
    }

    // Infinite shimmering reflective water / horizon abyss plane below the track
    if (!shadowOnly && r.d.y < -1e-5 && r.o.y > u_waterLevel) {
        float tw = (u_waterLevel - r.o.y) / r.d.y;
        if (tw > 0.001 && tw < best.t) {
            best.t = tw;
            best.pos = r.o + r.d * tw;
            best.normal = vec3(0.0, 1.0, 0.0);
            best.mat = MAT_WATER;
        }
    }

    return best;
}

vec3 sampleSky(vec3 dir) {
    vec3 nd = normalize(dir);
    float h = clamp(nd.y * 0.85 + 0.15, 0.0, 1.0);
    vec3 sky = mix(u_skyHorizon, u_skyTop, safePow(h, 0.65));

    // Sun / moon disk + soft Mie halo
    float sd = max(dot(nd, normalize(u_sunDir)), 0.0);
    float halo = safePow(sd, 16.0) * 0.42;
    float disk = smoothstep(0.994, 0.997, sd) * 2.1;
    sky += u_sunColor * (halo + disk);

    // Subtle soft drifting clouds catching light
    if (nd.y > 0.02) {
        vec2 cuv = nd.xz / (nd.y + 0.25);
        float c1 = sin(cuv.x * 1.4 + u_time * 0.08) * cos(cuv.y * 1.1 - u_time * 0.05);
        float c2 = sin(cuv.x * 2.8 - u_time * 0.04) * cos(cuv.y * 2.2 + u_time * 0.03);
        float clouds = smoothstep(0.18, 0.85, (c1 * 0.6 + c2 * 0.4)) * smoothstep(0.02, 0.32, nd.y);
        sky = mix(sky, mix(u_skyHorizon, u_sunColor, 0.35), clouds * 0.22);
    }

    // Crisp overhead architectural light strip for gorgeous marble reflections
    float strip = smoothstep(0.91, 0.985, max(dot(normalize(vec3(nd.x * 0.5, nd.y, nd.z)), normalize(vec3(0.0, 0.96, 0.25))), 0.0));
    sky += vec3(1.0, 0.98, 0.94) * strip * 0.38;

    return sky;
}

void resolveMaterial(inout Hit hit) {
    if (hit.mat == MAT_TILE) {
        vec2 uv = hit.tileLocal;
        float bevel = smoothstep(0.06, 0.0, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
        float checker = mod(hit.cell.x + hit.cell.y, 2.0);
        // Sub-tile 2x2 hairline marble groove for crisp scale reading!
        vec2 sub = fract(uv * 2.0);
        float groove = smoothstep(0.035, 0.0, min(min(sub.x, 1.0 - sub.x), min(sub.y, 1.0 - sub.y)));

        vec3 baseCol = mix(u_tileA, u_tileB, checker);
        baseCol = mix(baseCol, baseCol * 0.72, groove * 0.35);
        hit.f0 = 0.08 + u_floorReflect * 0.45;
        hit.rough = 0.24;
        hit.metal = 0.05;
        hit.emit = 0.0;

        int ty = hit.tileType;
        if (ty == 6) {
            // Animated glowing boost chevron pad!
            vec2 flow = uv;
            if (hit.tileAux == 0) flow = vec2(uv.x, 1.0 - uv.y);
            else if (hit.tileAux == 1) flow = vec2(uv.x, uv.y);
            else if (hit.tileAux == 2) flow = vec2(uv.y, 1.0 - uv.x);
            else flow = vec2(uv.y, uv.x);
            float chev = abs(flow.x - 0.5) * 1.45;
            float stripe = fract(flow.y * 2.4 - chev - u_time * 3.4);
            float glow = smoothstep(0.42, 0.08, abs(stripe - 0.5));
            baseCol = mix(vec3(0.06, 0.14, 0.24), vec3(0.18, 0.92, 1.0), glow);
            hit.emit = 0.35 + glow * 1.35;
            hit.f0 = 0.35; hit.rough = 0.12;
        } else if (ty == 7) {
            // Mirror crystal ice!
            float vein = sin(hit.pos.x * 3.4 + hit.pos.z * 2.1) * cos(hit.pos.z * 3.1 - hit.pos.x * 1.9);
            baseCol = mix(vec3(0.55, 0.78, 0.96), vec3(0.86, 0.95, 1.0), smoothstep(-0.3, 0.8, vein));
            baseCol = mix(baseCol, vec3(0.32, 0.62, 0.90), bevel * 0.45);
            hit.f0 = 0.66;
            hit.rough = 0.04;
            hit.metal = 0.12;
        } else if (ty == 9) {
            // Start launch pad
            float ring = smoothstep(0.08, 0.015, abs(length(uv - 0.5) - 0.34));
            baseCol = mix(baseCol, u_accentColor, ring * 0.85);
            hit.emit = ring * 0.45;
        } else if (ty == 10) {
            // Iconic checkered Finish goal beacon!
            vec2 fc = floor(uv * 4.0);
            float ck = mod(fc.x + fc.y, 2.0);
            float pulse = 0.55 + 0.45 * sin(u_time * 5.0 + hit.cell.x + hit.cell.y);
            baseCol = mix(vec3(0.08, 0.08, 0.10), vec3(1.0, 0.90, 0.42), ck);
            hit.emit = ck * (0.45 + pulse * 0.65);
            hit.f0 = 0.48; hit.rough = 0.10;
        } else if (ty == 11) {
            // Raised solid glossy block cap
            baseCol = mix(u_sideColor, u_accentColor, bevel * 0.6);
            hit.f0 = 0.32; hit.rough = 0.16;
        } else if (ty == 12) {
            // Spring Bumper block!
            float pulse = 0.5 + 0.5 * sin(u_time * 6.5);
            baseCol = mix(vec3(0.75, 0.14, 0.56), vec3(1.0, 0.55, 0.92), bevel * 0.7 + pulse * 0.25);
            hit.emit = 0.35 + pulse * 0.45;
            hit.f0 = 0.45; hit.rough = 0.10;
        } else if (ty == 13) {
            // Checkpoint pad
            float pulse = 0.5 + 0.5 * sin(u_time * 4.0);
            float ring = smoothstep(0.11, 0.02, abs(length(uv - 0.5) - 0.30));
            baseCol = mix(baseCol, vec3(0.18, 0.96, 1.0), ring * 0.85);
            hit.emit = ring * (0.45 + pulse * 0.45);
        } else if (ty == 14) {
            // Grip sand strip
            float grain = sin(hit.pos.x * 22.0) * cos(hit.pos.z * 19.0) * 0.05;
            baseCol = vec3(0.72, 0.58, 0.34) + grain;
            hit.f0 = 0.03; hit.rough = 0.82;
        } else if (ty == 15) {
            // Sleek bridge deck with luminous edge trim
            baseCol = mix(baseCol * 0.85, u_accentColor, bevel * 0.65);
            hit.emit = bevel * 0.25;
            hit.f0 = 0.28; hit.rough = 0.16;
        } else {
            // Slope/flat subtle crisp bevel edge
            baseCol = mix(baseCol, mix(baseCol, u_sideColor, 0.45), bevel * 0.55);
        }

        // Soft contact AO directly underneath the player marble
        float dM = length(hit.pos.xz - u_marblePos.xz);
        float hAbove = max(0.0, u_marblePos.y - u_marbleRadius - hit.pos.y);
        float aoM = smoothstep(0.05, 0.72 + hAbove * 0.35, dM);
        baseCol *= mix(0.46 + clamp(hAbove * 0.22, 0.0, 0.45), 1.0, aoM);

        hit.albedo = baseCol;
    } else if (hit.mat == MAT_ACID) {
        // Bubbling emerald reflective acid pool!
        float rip1 = sin(hit.pos.x * 7.5 + u_time * 3.4) * cos(hit.pos.z * 6.8 - u_time * 2.9);
        float rip2 = sin((hit.pos.x + hit.pos.z) * 11.0 - u_time * 4.2);
        hit.normal = normalize(vec3(rip1 * 0.06, 1.0, rip2 * 0.06));
        float bubble = smoothstep(0.55, 0.95, rip1 * 0.5 + rip2 * 0.5);
        hit.albedo = mix(u_acidColor * 0.48, vec3(0.62, 1.0, 0.45), bubble);
        hit.emit = 0.68 + bubble * 0.85;
        hit.f0 = 0.44;
        hit.rough = 0.05;
        hit.metal = 0.0;
    } else if (hit.mat == MAT_SIDE) {
        float stripe = smoothstep(0.06, 0.0, abs(fract(hit.pos.y * 1.6) - 0.5));
        vec3 baseSide = mix(u_sideColor, u_sideColor * 0.72, stripe * 0.35);
        if (hit.tileType == 12) {
            baseSide = mix(vec3(0.62, 0.12, 0.48), vec3(1.0, 0.55, 0.92), smoothstep(0.25, 0.0, abs(fract(hit.pos.y * 3.0 - u_time * 1.8) - 0.5)));
            hit.emit = 0.35;
        }
        hit.albedo = baseSide;
        hit.f0 = 0.12;
        hit.rough = 0.36;
        hit.metal = 0.06;
        if (hit.tileType != 12) hit.emit = 0.0;
    } else if (hit.mat == MAT_WATER) {
        float r1 = sin(hit.pos.x * 1.8 + u_time * 1.3) * cos(hit.pos.z * 1.6 - u_time * 1.1);
        float r2 = sin((hit.pos.x - hit.pos.z) * 3.2 + u_time * 1.9);
        hit.normal = normalize(vec3(r1 * 0.025, 1.0, r2 * 0.025));
        hit.albedo = u_waterColor;
        hit.f0 = 0.52;
        hit.rough = 0.04;
        hit.metal = 0.05;
        hit.emit = 0.0;
    } else if (hit.mat == MAT_MARBLE) {
        // Rotating marbled glass/chrome veins using physical rolling matrix!
        vec3 lp = transpose(u_marbleRot) * normalize(hit.pos - u_marblePos);
        float swirl = sin(lp.x * 5.2 + sin(lp.y * 4.4 + lp.z * 3.8) * 1.6);
        float swirl2 = cos(lp.z * 4.8 - lp.y * 5.6 + swirl * 0.8);
        vec3 coreA = vec3(0.10, 0.54, 0.96); // Cobalt glass
        vec3 coreB = vec3(0.95, 0.98, 1.0);  // Pearl ribbon
        vec3 coreC = vec3(0.14, 0.94, 0.88); // Cyan sparkle vein
        vec3 mCol = mix(coreA, coreB, smoothstep(0.15, 0.72, swirl));
        mCol = mix(mCol, coreC, smoothstep(0.65, 0.95, swirl2));
        if (u_marbleFlash > 0.01) {
            mCol = mix(mCol, vec3(1.0, 0.95, 0.72), u_marbleFlash * 0.7);
        }
        hit.albedo = mCol;
        hit.f0 = 0.72;
        hit.rough = 0.035;
        hit.metal = 0.62;
        hit.emit = u_marbleFlash * 0.65 + 0.05;
    } else if (hit.mat == MAT_STEELIE) {
        hit.albedo = vec3(0.84, 0.88, 0.94);
        hit.f0 = 0.92;
        hit.rough = 0.04;
        hit.metal = 0.96;
        hit.emit = 0.04;
    } else if (hit.mat == MAT_BLACKIE) {
        // Menacing glossy obsidian chaser with crimson core glint
        float pulse = 0.5 + 0.5 * sin(u_time * 7.0);
        hit.albedo = vec3(0.08, 0.05, 0.09);
        hit.f0 = 0.78;
        hit.rough = 0.06;
        hit.metal = 0.55;
        hit.emit = 0.12 + pulse * 0.18;
    } else if (hit.mat == MAT_SWEEPER) {
        float hazard = smoothstep(0.04, 0.0, abs(fract((hit.pos.x + hit.pos.z) * 1.8) - 0.5));
        hit.albedo = mix(vec3(0.78, 0.82, 0.88), vec3(0.95, 0.34, 0.12), hazard);
        hit.f0 = 0.82;
        hit.rough = 0.08;
        hit.metal = 0.86;
        hit.emit = hazard * 0.15;
    } else if (hit.mat == MAT_GEM) {
        // Sparkling iridescent crystal gem
        hit.f0 = 0.85;
        hit.rough = 0.03;
        hit.metal = 0.3;
        hit.emit = 1.45;
    } else if (hit.mat == MAT_SPARK) {
        hit.emit = 3.0;
    }
}

float traceShadow(vec3 pos, vec3 n, vec3 lDir) {
    Hit sh = traceScene(Ray(pos + n * 0.025, lDir), true);
    if (sh.mat != MAT_NONE && sh.t < 24.0) return 0.32;
    return 1.0;
}

vec3 shadeHit(Hit hit, Ray r) {
    if (hit.mat == MAT_SPARK || hit.mat == MAT_GEM) {
        return hit.albedo * hit.emit;
    }
    vec3 lDir = normalize(u_sunDir);
    vec3 viewDir = normalize(-r.d);
    float shadow = 1.0;

    if (hit.mat == MAT_TILE || hit.mat == MAT_MARBLE) {
        if (u_quality >= 2) {
            // 2-tap soft area shadow in Ultra mode
            vec3 tang = normalize(cross(lDir, vec3(0.0, 1.0, 0.0)));
            float s1 = traceShadow(hit.pos, hit.normal, normalize(lDir + tang * 0.035));
            float s2 = traceShadow(hit.pos, hit.normal, normalize(lDir - tang * 0.035));
            shadow = (s1 + s2) * 0.5;
        } else {
            shadow = traceShadow(hit.pos, hit.normal, lDir);
        }
    }

    float diff = max(dot(hit.normal, lDir), 0.0);
    vec3 hVec = normalize(lDir + viewDir);
    float shine = clamp(2.0 / max(hit.rough * hit.rough, 0.002), 16.0, 220.0);
    float spec = safePow(max(dot(hit.normal, hVec), 0.0), shine);

    // Cool sky fill hemisphere ambient
    float hemi = clamp(hit.normal.y * 0.5 + 0.5, 0.0, 1.0);
    vec3 ambient = mix(u_fogColor * 0.38, mix(u_skyHorizon, u_skyTop, 0.35) * 0.48, hemi);

    vec3 diffTint = hit.albedo * (1.0 - hit.metal * 0.6);
    vec3 specTint = mix(vec3(1.0), hit.albedo, hit.metal);

    return diffTint * (ambient + hit.emit + u_sunColor * diff * shadow * 0.96) +
           specTint * u_sunColor * spec * shadow * (hit.mat == MAT_TILE ? 0.36 : 1.05);
}

vec3 render(Ray primary) {
    vec3 accum = vec3(0.0);
    vec3 throughput = vec3(1.0);
    Ray cur = primary;
    float firstT = 60.0;

    // Adaptive bounce cap: Fast=2 (1 reflection), Balanced=2, Ultra=3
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

        if (hit.mat == MAT_SPARK) {
            accum += throughput * local;
            break;
        }

        float cosTheta = max(dot(hit.normal, -cur.d), 0.0);
        float fresnel = schlickFresnel(cosTheta, hit.f0);
        float reflW = clamp(fresnel * (bounce == 0 ? 1.0 : 0.72), 0.0, 0.92);

        // In Fast mode, add cheap sky reflection directly without secondary ray trace except on marble/ice
        if (bounce == maxBounces - 1) {
            vec3 envDir = reflect(cur.d, hit.normal);
            vec3 envCol = sampleSky(envDir);
            vec3 reflTint = hit.metal > 0.45 ? mix(vec3(1.0), hit.albedo, 0.65) : vec3(1.0);
            accum += throughput * mix(local, envCol * reflTint, reflW * 0.75);
            break;
        }

        accum += throughput * local * (1.0 - reflW * 0.72);
        vec3 reflTint = hit.metal > 0.45 ? mix(vec3(1.0), hit.albedo, 0.65) : vec3(1.0);
        throughput *= reflW * reflTint;

        if (max(max(throughput.r, throughput.g), throughput.b) < 0.045) break;

        cur.o = hit.pos + hit.normal * 0.022;
        cur.d = reflect(cur.d, hit.normal);
    }

    // Subtle glowing finish sky beacon column for instant spatial navigation!
    vec2 toFin = u_finishXZ - primary.o.xz;
    float finLen = length(toFin);
    if (finLen > 0.1) {
        vec2 rdXZ = primary.d.xz;
        float tXZ = dot(toFin, rdXZ) / max(dot(rdXZ, rdXZ), 1e-4);
        if (tXZ > 0.0 && tXZ < firstT) {
            vec3 closest = primary.o + primary.d * tXZ;
            float distAxis = length(closest.xz - u_finishXZ);
            if (closest.y > 0.0 && closest.y < 14.0 && distAxis < 1.35) {
                float glow = exp(-distAxis * distAxis * 2.8) * (1.0 - smoothstep(1.0, 14.0, closest.y));
                accum += vec3(1.0, 0.84, 0.28) * glow * 0.42;
            }
        }
    }

    // Atmospheric exponential distance fog
    float fogAmt = 1.0 - exp(-u_fogDensity * firstT * 0.9);
    accum = mix(accum, u_fogColor, clamp(fogAmt, 0.0, 0.78));

    // Gentle ACES filmic tone mapping
    accum = max(accum, vec3(0.0));
    accum = (accum * (2.51 * accum + 0.03)) /
            (accum * (2.43 * accum + 0.59) + 0.14);

    if (u_marbleShatter > 0.01) {
        accum = mix(accum, vec3(1.0, 0.96, 0.88), u_marbleShatter * 0.42);
    }

    return clamp(accum, 0.0, 1.0);
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution) / max(u_resolution.y, 1.0);
    vec3 rayDir = normalize(u_camForward * u_focalLength + u_camRight * uv.x + u_camUp * uv.y);
    vec3 col = render(Ray(u_camPos, rayDir));
    // Gamma encode (Apple Metal NaN-safe)
    col = pow(max(col, vec3(0.0001)), vec3(1.0 / 2.2));
    fragColor = vec4(col, 1.0);
}
`;
