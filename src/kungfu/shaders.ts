export const VERTEX_SHADER_SOURCE = `#version 300 es
in vec2 a_position;
void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

export const FRAGMENT_SHADER_SOURCE = `#version 300 es
precision highp float;
precision highp int;

uniform vec2 u_resolution;
uniform float u_time;

uniform vec3 u_camPos;
uniform vec3 u_camForward;
uniform vec3 u_camRight;
uniform vec3 u_camUp;
uniform float u_focalLength;

// Arena atmosphere (shifts per opponent stage)
uniform vec3 u_skyTop;
uniform vec3 u_skyHorizon;
uniform vec3 u_moonColor;
uniform float u_gongPulse;

// Fighter 0 = Player (Oolong), Fighter 1 = Opponent
// 12 capsules per fighter = 24 total: a = (x,y,z,radius), b = (x,y,z,materialId)
uniform vec4 u_pCapA[12];
uniform vec4 u_pCapB[12];
uniform vec4 u_pHead; // (x,y,z,radius)
uniform vec3 u_pBoundCenter;
uniform float u_pBoundRadius;
uniform vec3 u_pColors[4]; // 0 skin, 1 gi, 2 belt, 3 accent
uniform float u_pHitFlash;
uniform float u_pGuardGlow;

uniform vec4 u_eCapA[12];
uniform vec4 u_eCapB[12];
uniform vec4 u_eHead;
uniform vec3 u_eBoundCenter;
uniform float u_eBoundRadius;
uniform vec3 u_eColors[4];
uniform float u_eHitFlash;
uniform float u_eGuardGlow;

// Optional handheld weapon capsule (w > 0 active)
uniform vec4 u_eWeaponA;
uniform vec4 u_eWeaponB;

// Spinning chrome shuriken projectiles (up to 4)
uniform int u_projCount;
uniform vec4 u_projPosSpin[4]; // (x,y,z,spin)

// Volumetric glowing impact sparks (up to 16)
uniform int u_sparkCount;
uniform vec4 u_sparkPosR[16]; // (x,y,z,radius)
uniform vec3 u_sparkCol[16];

out vec4 fragColor;

const int MAT_NONE = 0;
const int MAT_FLOOR = 1;
const int MAT_WALL = 2;
const int MAT_PILLAR = 3;
const int MAT_GONG = 4;
const int MAT_LANTERN = 5;
const int MAT_FIGHTER = 6;
const int MAT_WEAPON = 7;
const int MAT_SPARK = 8;
const int MAT_WATER = 9;
const int MAT_STEP = 10;

struct Ray {
    vec3 origin;
    vec3 dir;
};

struct Hit {
    float t;
    vec3 pos;
    vec3 normal;
    vec3 color;
    float f0;
    float roughness;
    float emission;
    float metallic;
    int mat;
    int fighterIdx;
};

float schlickFresnel(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

// Fast sphere early-out / intersection
bool hitsBound(Ray r, vec3 center, float radius, float maxT) {
    vec3 oc = r.origin - center;
    float b = dot(oc, r.dir);
    float c = dot(oc, oc) - radius * radius;
    if (c < 0.0) return true;
    float disc = b * b - c;
    if (disc < 0.0) return false;
    float t = -b - sqrt(disc);
    return (t < maxT && -b + sqrt(disc) > 0.0);
}

float intersectSphere(Ray r, vec3 center, float radius) {
    vec3 oc = r.origin - center;
    float b = dot(oc, r.dir);
    float c = dot(oc, oc) - radius * radius;
    float h = b * b - c;
    if (h < 0.0) return -1.0;
    float sq = sqrt(h);
    float t = -b - sq;
    if (t > 0.001) return t;
    return -1.0;
}

// Exact analytic ray-capsule intersection (Inigo Quilez formulation)
// Returns distance t (>0) or -1.0, outputs unit normal
float intersectCapsule(Ray r, vec3 pa, vec3 pb, float ra, out vec3 outN) {
    vec3 ba = pb - pa;
    vec3 oa = r.origin - pa;
    float baba = dot(ba, ba);
    if (baba < 1e-6) {
        float ts = intersectSphere(r, pa, ra);
        if (ts > 0.0) {
            outN = normalize((r.origin + r.dir * ts) - pa);
            return ts;
        }
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    float bard = dot(ba, r.dir);
    float baoa = dot(ba, oa);
    float rdoa = dot(r.dir, oa);
    float oaoa = dot(oa, oa);

    float a = baba - bard * bard;
    float b = baba * rdoa - baoa * bard;
    float c = baba * oaoa - baoa * baoa - ra * ra * baba;
    float h = b * b - a * c;

    if (h >= 0.0) {
        float t = (-b - sqrt(h)) / max(a, 1e-6);
        float y = baoa + t * bard;
        // Cylindrical body hit
        if (y > 0.0 && y < baba && t > 0.001) {
            vec3 p = r.origin + r.dir * t;
            vec3 proj = pa + ba * (y / baba);
            outN = normalize(p - proj);
            return t;
        }
        // End-cap spheres
        vec3 oc = (y <= 0.0) ? oa : (r.origin - pb);
        float b2 = dot(r.dir, oc);
        float c2 = dot(oc, oc) - ra * ra;
        float h2 = b2 * b2 - c2;
        if (h2 > 0.0) {
            float tc = -b2 - sqrt(h2);
            if (tc > 0.001) {
                vec3 p = r.origin + r.dir * tc;
                vec3 capC = (y <= 0.0) ? pa : pb;
                outN = normalize(p - capC);
                return tc;
            }
        }
    }
    outN = vec3(0.0, 1.0, 0.0);
    return -1.0;
}

// Vertical finite cylinder intersection for dojo pillars
float intersectVertCyl(Ray r, vec2 centerXZ, float rad, float yMin, float yMax, out vec3 outN) {
    vec2 oc = r.origin.xz - centerXZ;
    float a = dot(r.dir.xz, r.dir.xz);
    if (a < 1e-6) {
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    float b = dot(oc, r.dir.xz);
    float c = dot(oc, oc) - rad * rad;
    float h = b * b - a * c;
    if (h < 0.0) {
        outN = vec3(0.0, 1.0, 0.0);
        return -1.0;
    }
    float t = (-b - sqrt(h)) / a;
    if (t > 0.001) {
        float py = r.origin.y + r.dir.y * t;
        if (py >= yMin && py <= yMax) {
            vec3 p = r.origin + r.dir * t;
            outN = normalize(vec3(p.x - centerXZ.x, 0.0, p.z - centerXZ.y));
            return t;
        }
    }
    outN = vec3(0.0, 1.0, 0.0);
    return -1.0;
}

void applyFighterMat(int matId, vec3 c0, vec3 c1, vec3 c2, vec3 c3, float flash, float guard, out vec3 col, out float f0, out float rough, out float emit, out float metal) {
    if (matId == 0) {
        col = c0; f0 = 0.08; rough = 0.42; emit = 0.02; metal = 0.0;
    } else if (matId == 1) {
        col = c1; f0 = 0.14; rough = 0.34; emit = 0.04; metal = 0.05;
    } else if (matId == 2) {
        col = c2; f0 = 0.24; rough = 0.22; emit = 0.03; metal = 0.2;
    } else if (matId == 3) {
        col = c3; f0 = 0.28; rough = 0.20; emit = 0.18; metal = 0.15;
    } else {
        // Polished metallic weapon (bo staff / nunchaku / steel chain)
        col = vec3(0.84, 0.80, 0.72); f0 = 0.82; rough = 0.09; emit = 0.08; metal = 0.92;
    }
    if (flash > 0.01) {
        col = mix(col, vec3(1.0, 0.95, 0.80), flash * 0.68);
        emit += flash * 0.85;
    }
    if (guard > 0.01) {
        col = mix(col, vec3(0.45, 0.90, 1.0), guard * 0.22);
        emit += guard * 0.20;
    }
}

void testFighterPlayer(Ray r, inout Hit best, bool shadowOnly) {
    if (!hitsBound(r, u_pBoundCenter, u_pBoundRadius, best.t)) return;

    // Head with crisp headband band & hair cap
    float th = intersectSphere(r, u_pHead.xyz, u_pHead.w);
    if (th > 0.001 && th < best.t) {
        vec3 p = r.origin + r.dir * th;
        vec3 n = normalize(p - u_pHead.xyz);
        best.t = th;
        best.pos = p;
        best.normal = n;
        best.mat = MAT_FIGHTER;
        best.fighterIdx = 0;
        if (!shadowOnly) {
            vec3 col = u_pColors[0];
            float f0 = 0.10;
            float rough = 0.36;
            float emit = 0.04;
            if (n.y > 0.42) {
                col = vec3(0.06, 0.06, 0.08); f0 = 0.28; rough = 0.18; // Glossy black hair
            } else if (n.y > 0.16 && n.y <= 0.42) {
                col = u_pColors[3]; f0 = 0.26; rough = 0.20; emit = 0.22; // Vermilion headband
            }
            if (u_pHitFlash > 0.01) {
                col = mix(col, vec3(1.0, 0.94, 0.78), u_pHitFlash * 0.65);
                emit += u_pHitFlash * 0.8;
            }
            best.color = col;
            best.f0 = f0;
            best.roughness = rough;
            best.emission = emit;
            best.metallic = 0.05;
        }
    }

    vec3 cn;
    for (int i = 0; i < 12; i++) {
        float tc = intersectCapsule(r, u_pCapA[i].xyz, u_pCapB[i].xyz, u_pCapA[i].w, cn);
        if (tc > 0.001 && tc < best.t) {
            best.t = tc;
            best.pos = r.origin + r.dir * tc;
            best.normal = cn;
            best.mat = MAT_FIGHTER;
            best.fighterIdx = 0;
            if (!shadowOnly) {
                int mId = int(u_pCapB[i].w + 0.5);
                applyFighterMat(
                    mId, u_pColors[0], u_pColors[1], u_pColors[2], u_pColors[3],
                    u_pHitFlash, u_pGuardGlow,
                    best.color, best.f0, best.roughness, best.emission, best.metallic
                );
            }
        }
    }
}

void testFighterEnemy(Ray r, inout Hit best, bool shadowOnly) {
    if (!hitsBound(r, u_eBoundCenter, u_eBoundRadius, best.t)) return;

    float th = intersectSphere(r, u_eHead.xyz, u_eHead.w);
    if (th > 0.001 && th < best.t) {
        vec3 p = r.origin + r.dir * th;
        vec3 n = normalize(p - u_eHead.xyz);
        best.t = th;
        best.pos = p;
        best.normal = n;
        best.mat = MAT_FIGHTER;
        best.fighterIdx = 1;
        if (!shadowOnly) {
            vec3 col = u_eColors[0];
            float f0 = 0.10;
            float rough = 0.36;
            float emit = 0.04;
            if (n.y > 0.42) {
                col = vec3(0.08, 0.06, 0.07); f0 = 0.28; rough = 0.18;
            } else if (n.y > 0.16 && n.y <= 0.42) {
                col = u_eColors[3]; f0 = 0.28; rough = 0.20; emit = 0.24;
            }
            if (u_eHitFlash > 0.01) {
                col = mix(col, vec3(1.0, 0.94, 0.78), u_eHitFlash * 0.65);
                emit += u_eHitFlash * 0.8;
            }
            best.color = col;
            best.f0 = f0;
            best.roughness = rough;
            best.emission = emit;
            best.metallic = 0.05;
        }
    }

    vec3 cn;
    for (int i = 0; i < 12; i++) {
        float tc = intersectCapsule(r, u_eCapA[i].xyz, u_eCapB[i].xyz, u_eCapA[i].w, cn);
        if (tc > 0.001 && tc < best.t) {
            best.t = tc;
            best.pos = r.origin + r.dir * tc;
            best.normal = cn;
            best.mat = MAT_FIGHTER;
            best.fighterIdx = 1;
            if (!shadowOnly) {
                int mId = int(u_eCapB[i].w + 0.5);
                applyFighterMat(
                    mId, u_eColors[0], u_eColors[1], u_eColors[2], u_eColors[3],
                    u_eHitFlash, u_eGuardGlow,
                    best.color, best.f0, best.roughness, best.emission, best.metallic
                );
            }
        }
    }

    // Optional handheld steel/lacquer weapon (bo staff, nunchaku, chain)
    if (u_eWeaponA.w > 0.001) {
        float tw = intersectCapsule(r, u_eWeaponA.xyz, u_eWeaponB.xyz, u_eWeaponA.w, cn);
        if (tw > 0.001 && tw < best.t) {
            best.t = tw;
            best.pos = r.origin + r.dir * tw;
            best.normal = cn;
            best.mat = MAT_WEAPON;
            best.fighterIdx = 1;
            best.color = vec3(0.95, 0.86, 0.66);
            best.f0 = 0.86;
            best.roughness = 0.08;
            best.emission = 0.14;
            best.metallic = 0.94;
        }
    }
}

void testProjectiles(Ray r, inout Hit best) {
    for (int i = 0; i < 4; i++) {
        if (i >= u_projCount) break;
        vec4 ps = u_projPosSpin[i];
        vec3 c = ps.xyz;
        float spin = ps.w;
        float ts = intersectSphere(r, c, 0.28);
        if (ts > 0.001 && ts < best.t) {
            vec3 p = r.origin + r.dir * ts;
            vec3 lp = p - c;
            // Carve spinning 4-blade chrome shuriken star silhouette
            float cs = cos(spin);
            float sn = sin(spin);
            vec2 rot = vec2(lp.x * cs - lp.y * sn, lp.x * sn + lp.y * cs);
            float blade = max(
                abs(rot.x) < 0.075 && abs(rot.y) < 0.27 ? 1.0 : 0.0,
                abs(rot.y) < 0.075 && abs(rot.x) < 0.27 ? 1.0 : 0.0
            );
            float disk = (abs(lp.z) < 0.095 && length(rot) < 0.13) ? 1.0 : 0.0;
            if (blade > 0.5 || disk > 0.5) {
                best.t = ts;
                best.pos = p;
                best.normal = normalize(vec3(lp.x * 0.4, lp.y * 0.4, lp.z * 2.2));
                best.color = vec3(0.92, 0.96, 1.0);
                best.f0 = 0.94;
                best.roughness = 0.03;
                best.emission = 0.55;
                best.metallic = 0.98;
                best.mat = MAT_WEAPON;
            }
        }
    }
}

void testSparks(Ray r, inout Hit best) {
    for (int i = 0; i < 16; i++) {
        if (i >= u_sparkCount) break;
        vec4 sp = u_sparkPosR[i];
        float ts = intersectSphere(r, sp.xyz, sp.w);
        if (ts > 0.001 && ts < best.t) {
            best.t = ts;
            best.pos = r.origin + r.dir * ts;
            best.normal = normalize(best.pos - sp.xyz);
            best.color = u_sparkCol[i];
            best.f0 = 0.2;
            best.roughness = 0.05;
            best.emission = 3.2;
            best.metallic = 0.0;
            best.mat = MAT_SPARK;
        }
    }
}

Hit traceScene(Ray r, bool includeEntities, bool shadowOnly) {
    Hit best;
    best.t = 1e20;
    best.mat = MAT_NONE;
    best.fighterIdx = -1;
    best.color = vec3(0.0);
    best.f0 = 0.0;
    best.roughness = 0.5;
    best.emission = 0.0;
    best.metallic = 0.0;

    // 1. Imperial mirrored obsidian/lacquered slate floor at y = 0
    if (r.dir.y < -1e-5 && r.origin.y > 0.0) {
        float tf = -r.origin.y / r.dir.y;
        if (tf > 0.001 && tf < best.t) {
            vec3 fp = r.origin + r.dir * tf;
            best.t = tf;
            best.pos = fp;
            best.normal = vec3(0.0, 1.0, 0.0);
            // Reflective water moat border outside the stone dojo platform
            bool inWater = abs(fp.x) > 7.6 || fp.z > 4.2;
            best.mat = inWater ? MAT_WATER : MAT_FLOOR;
            best.f0 = inWater ? 0.68 : 0.42;
            best.roughness = inWater ? 0.025 : 0.045;
        }
    }

    // 2. Rear dojo wall & backlit shoji screens at z = -4.2
    if (r.dir.z < -1e-5 && r.origin.z > -4.2) {
        float tw = (-4.2 - r.origin.z) / r.dir.z;
        if (tw > 0.001 && tw < best.t) {
            vec3 wp = r.origin + r.dir * tw;
            if (wp.y >= 0.0 && wp.y <= 4.6 && abs(wp.x) <= 7.8) {
                best.t = tw;
                best.pos = wp;
                best.normal = vec3(0.0, 0.0, 1.0);
                best.mat = MAT_WALL;
                best.f0 = 0.22;
                best.roughness = 0.14;
            }
        }
    }

    // 3. Central mirror-polished bronze temple gong suspended behind the duel
    vec3 gongC = vec3(0.0, 2.75, -3.96);
    float tg = (-3.96 - r.origin.z) / (abs(r.dir.z) > 1e-5 ? r.dir.z : 1e-5);
    if (r.dir.z < -1e-5 && tg > 0.001 && tg < best.t) {
        vec3 gp = r.origin + r.dir * tg;
        float gd = length(gp.xy - gongC.xy);
        if (gd <= 1.18) {
            best.t = tg;
            best.pos = gp;
            // Subtle curved bronze dome normal for iconic curved reflections!
            vec2 off = (gp.xy - gongC.xy) / 1.18;
            float dome = exp(-gd * gd * 3.8) * 0.45;
            best.normal = normalize(vec3(off.x * (0.28 + dome), off.y * (0.28 + dome), 1.0));
            best.mat = MAT_GONG;
            best.color = vec3(0.92, 0.68, 0.28);
            best.f0 = 0.86;
            best.roughness = 0.09;
            best.emission = 0.08 + u_gongPulse * 0.75;
            best.metallic = 0.94;
        }
    }

    // 4. Two glossy vermilion lacquer temple pillars flanking the dojo
    vec3 pn;
    float tpL = intersectVertCyl(r, vec2(-5.95, -3.45), 0.36, 0.0, 4.9, pn);
    if (tpL > 0.001 && tpL < best.t) {
        best.t = tpL; best.pos = r.origin + r.dir * tpL; best.normal = pn;
        best.mat = MAT_PILLAR; best.f0 = 0.48; best.roughness = 0.09; best.metallic = 0.15;
    }
    float tpR = intersectVertCyl(r, vec2(5.95, -3.45), 0.36, 0.0, 4.9, pn);
    if (tpR > 0.001 && tpR < best.t) {
        best.t = tpR; best.pos = r.origin + r.dir * tpR; best.normal = pn;
        best.mat = MAT_PILLAR; best.f0 = 0.48; best.roughness = 0.09; best.metallic = 0.15;
    }

    // 5. Glowing paper temple lanterns swinging gently beside pillars
    float sway = sin(u_time * 1.4) * 0.06;
    vec3 lPosL = vec3(-5.05 + sway, 3.62, -3.05);
    vec3 lPosR = vec3(5.05 - sway, 3.62, -3.05);
    float tlL = intersectSphere(r, lPosL, 0.36);
    if (tlL > 0.001 && tlL < best.t) {
        best.t = tlL; best.pos = r.origin + r.dir * tlL; best.normal = normalize(best.pos - lPosL);
        best.mat = MAT_LANTERN; best.color = vec3(1.0, 0.32, 0.12);
        best.f0 = 0.1; best.roughness = 0.4; best.emission = 2.6;
    }
    float tlR = intersectSphere(r, lPosR, 0.36);
    if (tlR > 0.001 && tlR < best.t) {
        best.t = tlR; best.pos = r.origin + r.dir * tlR; best.normal = normalize(best.pos - lPosR);
        best.mat = MAT_LANTERN; best.color = vec3(1.0, 0.32, 0.12);
        best.f0 = 0.1; best.roughness = 0.4; best.emission = 2.6;
    }

    if (includeEntities) {
        testFighterPlayer(r, best, shadowOnly);
        testFighterEnemy(r, best, shadowOnly);
        if (!shadowOnly) {
            testProjectiles(r, best);
            testSparks(r, best);
        }
    }

    return best;
}

vec3 sampleSky(vec3 dir) {
    float h = clamp(dir.y * 0.85 + 0.15, 0.0, 1.0);
    vec3 sky = mix(u_skyHorizon, u_skyTop, pow(h, 0.62));

    // Dramatic low harvest moon behind the dojo silhouette
    vec3 moonDir = normalize(vec3(-0.18, 0.28, -0.94));
    float md = dot(normalize(dir), moonDir);
    float moonDisk = smoothstep(0.992, 0.9955, md);
    float moonHalo = pow(max(md, 0.0), 18.0) * 0.48;
    sky += u_moonColor * (moonHalo + moonDisk * 2.1);

    // Subtle soft drifting night clouds catching moon glow
    float cloud = sin(dir.x * 6.5 + u_time * 0.08) * cos(dir.z * 3.5 - u_time * 0.04);
    sky += u_skyHorizon * smoothstep(0.2, 0.9, cloud) * smoothstep(0.0, 0.35, dir.y) * 0.12;

    // Crisp overhead studio rim strip for gorgeous metallic reflections on weapons & hair
    float strip = smoothstep(0.94, 0.992, dot(normalize(vec3(dir.x * 0.45, dir.y, dir.z)), normalize(vec3(0.15, 0.96, 0.22))));
    sky += vec3(1.15, 1.06, 0.95) * strip * 0.65;
    return sky;
}

// 2-tap soft area shadow toward warm key light
float traceSoftShadow(vec3 pos, vec3 normal, vec3 lightPos) {
    vec3 toLight = lightPos - pos;
    float lightDist = length(toLight);
    vec3 lDir = toLight / max(lightDist, 1e-4);
    vec3 tang = normalize(cross(lDir, vec3(0.0, 1.0, 0.0)));
    float lit = 0.0;
    for (int s = 0; s < 2; s++) {
        float off = (s == 0) ? -0.055 : 0.055;
        vec3 jDir = normalize(lDir + tang * off);
        Hit sh = traceScene(Ray(pos + normal * 0.028, jDir), true, true);
        lit += (sh.t < lightDist) ? 0.22 : 1.0;
    }
    return lit * 0.5;
}

vec3 shadeLocal(Hit hit, Ray r, vec3 keyPos, vec3 rimPos) {
    vec3 col = hit.color;
    float emit = hit.emission;

    if (hit.mat == MAT_FLOOR) {
        vec2 fp = hit.pos.xz;
        float distC = length(fp);
        // Dark polished obsidian/slate stone tiles with warm bronze hairline seams
        vec2 grid = fract(fp * 0.65);
        float seam = smoothstep(0.028, 0.005, min(min(grid.x, 1.0 - grid.x), min(grid.y, 1.0 - grid.y)));
        float checker = mod(floor(fp.x * 0.65) + floor(fp.y * 0.65), 2.0);
        vec3 stoneA = vec3(0.045, 0.042, 0.052);
        vec3 stoneB = vec3(0.068, 0.062, 0.074);
        col = mix(stoneA, stoneB, checker);
        col = mix(col, vec3(0.32, 0.22, 0.11), seam * 0.52);

        // Iconic central golden dojo circle + subtle Yin-Yang inlay
        float ringOuter = smoothstep(0.08, 0.015, abs(distC - 2.35));
        float ringInner = smoothstep(0.06, 0.015, abs(distC - 1.15));
        col = mix(col, vec3(0.84, 0.58, 0.20), (ringOuter + ringInner * 0.7) * 0.85);
        emit += ringOuter * 0.16;

        if (distC < 1.12) {
            float ang = atan(fp.y, fp.x);
            float yy = smoothstep(-0.04, 0.04, fp.x + sin(ang) * 0.18 * (1.12 - distC));
            vec3 yyCol = mix(vec3(0.025, 0.028, 0.036), vec3(0.24, 0.22, 0.19), yy);
            col = mix(col, yyCol, 0.68);
        }

        // Ground contact AO beneath both fighters
        float aoP = smoothstep(0.1, 1.15, length(fp - vec2(u_pBoundCenter.x, 0.0)));
        float aoE = smoothstep(0.1, 1.15, length(fp - vec2(u_eBoundCenter.x, 0.0)));
        col *= mix(0.45, 1.0, aoP) * mix(0.45, 1.0, aoE);

        // Warm lantern bounce light pools reflected across the stone tiles
        float dLanL = length(fp - vec2(-5.05, -3.05));
        float dLanR = length(fp - vec2(5.05, -3.05));
        col += vec3(1.0, 0.36, 0.12) * (0.42 / (1.0 + dLanL * dLanL * 0.22));
        col += vec3(1.0, 0.36, 0.12) * (0.42 / (1.0 + dLanR * dLanR * 0.22));

        // Spark illumination bounce pools on the wet floor
        for (int i = 0; i < 6; i++) {
            if (i >= u_sparkCount) break;
            float ds = length(hit.pos - u_sparkPosR[i].xyz);
            col += u_sparkCol[i] * (0.28 / (1.0 + ds * ds * 2.4));
        }

        // Arena rim bevel border
        float edge = max(abs(fp.x) - 7.35, fp.y - 3.95);
        if (edge > 0.0) {
            col = mix(col, vec3(0.42, 0.16, 0.10), smoothstep(0.0, 0.12, edge));
        }
    } else if (hit.mat == MAT_WATER) {
        // Rippling dark reflective moat surrounding the dojo platform
        float rip = sin(hit.pos.x * 5.0 + u_time * 2.6) * cos(hit.pos.z * 5.0 - u_time * 2.0) * 0.018;
        hit.normal = normalize(vec3(rip, 1.0, rip * 0.8));
        col = vec3(0.02, 0.04, 0.075);
    } else if (hit.mat == MAT_WALL) {
        vec2 wp = hit.pos.xy;
        // Basalt stone dado base
        if (wp.y < 0.72) {
            col = vec3(0.07, 0.065, 0.075);
            float bevel = smoothstep(0.04, 0.0, abs(wp.y - 0.72));
            col = mix(col, vec3(0.55, 0.32, 0.16), bevel);
        } else if (wp.y > 4.18) {
            // Lacquered crimson temple roof beam
            col = vec3(0.38, 0.07, 0.06);
            emit = 0.06;
        } else {
            // Warm backlit Japanese Shoji screen panels
            vec2 g = fract(vec2(wp.x * 0.55, (wp.y - 0.72) * 0.9));
            float frame = step(g.x, 0.07) + step(0.93, g.x) + step(g.y, 0.07) + step(0.93, g.y);
            bool inPanel = abs(wp.x) > 1.85 && abs(wp.x) < 5.55;
            if (inPanel) {
                if (frame > 0.5) {
                    col = vec3(0.11, 0.06, 0.04);
                    emit = 0.0;
                } else {
                    float warmGrad = 1.0 - abs((wp.y - 2.3) * 0.32);
                    col = mix(u_skyHorizon * 0.9, vec3(0.98, 0.62, 0.24), clamp(warmGrad, 0.15, 0.85));
                    emit = 0.68;
                }
            } else {
                // Dark sculpted temple wall framing the central bronze gong
                col = vec3(0.085, 0.065, 0.068);
                float trim = smoothstep(0.06, 0.01, abs(abs(wp.x) - 1.85));
                col = mix(col, vec3(0.62, 0.38, 0.16), trim);
            }
        }
    } else if (hit.mat == MAT_PILLAR) {
        // Vermilion lacquered pillar with bronze bands
        float band = smoothstep(0.08, 0.02, abs(hit.pos.y - 0.85)) +
                     smoothstep(0.08, 0.02, abs(hit.pos.y - 3.85));
        col = mix(vec3(0.46, 0.07, 0.06), vec3(0.92, 0.68, 0.26), clamp(band, 0.0, 1.0));
        emit = band * 0.12;
    } else if (hit.mat == MAT_GONG) {
        float d = length(hit.pos.xy - vec2(0.0, 2.75));
        float ring = smoothstep(0.06, 0.01, abs(d - 0.98)) + smoothstep(0.08, 0.01, abs(d - 0.28));
        col = mix(vec3(0.82, 0.56, 0.20), vec3(1.0, 0.86, 0.42), ring * 0.7);
        emit = 0.12 + ring * 0.22 + u_gongPulse * 0.85;
    } else if (hit.mat == MAT_SPARK || hit.mat == MAT_LANTERN) {
        return col * emit;
    }

    vec3 viewDir = normalize(-r.dir);
    vec3 toKey = keyPos - hit.pos;
    vec3 keyDir = normalize(toKey);
    float shadow = 1.0;
    if (hit.mat == MAT_FLOOR || hit.mat == MAT_FIGHTER || hit.mat == MAT_WALL) {
        shadow = traceSoftShadow(hit.pos, hit.normal, keyPos);
    }

    float diffKey = max(dot(hit.normal, keyDir), 0.0);
    vec3 halfKey = normalize(keyDir + viewDir);
    float shine = clamp(2.0 / max(hit.roughness * hit.roughness, 0.002), 18.0, 220.0);
    float specKey = pow(max(dot(hit.normal, halfKey), 0.0), shine);

    vec3 toRim = rimPos - hit.pos;
    vec3 rimDir = normalize(toRim);
    float diffRim = max(dot(hit.normal, rimDir), 0.0);
    vec3 halfRim = normalize(rimDir + viewDir);
    float specRim = pow(max(dot(hit.normal, halfRim), 0.0), shine * 0.75);

    vec3 keyCol = vec3(1.18, 0.96, 0.72);
    vec3 rimCol = mix(vec3(0.45, 0.72, 1.15), u_moonColor, 0.5);

    vec3 diffuseTint = col * (1.0 - hit.metallic * 0.55);
    vec3 specTint = mix(vec3(1.0), col, hit.metallic);

    vec3 lit =
        diffuseTint * (0.19 + emit + diffKey * 0.92 * shadow * keyCol + diffRim * 0.36 * rimCol) +
        specTint * keyCol * specKey * shadow * (hit.mat == MAT_FLOOR ? 0.42 : 0.95) +
        specTint * rimCol * specRim * (hit.mat == MAT_FLOOR ? 0.24 : 0.70);

    return lit;
}

vec3 render(Ray primaryRay) {
    vec3 keyPos = vec3(4.5, 9.2, 6.8);
    vec3 rimPos = vec3(-5.8, 6.4, -3.5);

    vec3 accum = vec3(0.0);
    vec3 throughput = vec3(1.0);
    Ray curRay = primaryRay;

    // TRUE 3-bounce Whitted/Fresnel recursive raytracer
    for (int bounce = 0; bounce < 3; bounce++) {
        Hit hit = traceScene(curRay, true, false);
        if (hit.mat == MAT_NONE) {
            accum += throughput * sampleSky(curRay.dir);
            break;
        }

        vec3 local = shadeLocal(hit, curRay, keyPos, rimPos);
        if (hit.mat == MAT_SPARK || hit.mat == MAT_LANTERN) {
            accum += throughput * local;
            break;
        }

        float cosTheta = max(dot(hit.normal, -curRay.dir), 0.0);
        float fresnel = schlickFresnel(cosTheta, hit.f0);
        float reflW = clamp(fresnel * (bounce == 0 ? 1.0 : 0.82), 0.0, 0.90);

        accum += throughput * local * (1.0 - reflW * 0.78);
        vec3 reflTint = hit.metallic > 0.5 ? mix(vec3(1.0), hit.color, 0.65) : vec3(1.0);
        throughput *= reflW * reflTint;

        if (max(max(throughput.r, throughput.g), throughput.b) < 0.04) break;

        curRay.origin = hit.pos + hit.normal * 0.022;
        curRay.dir = reflect(curRay.dir, hit.normal);
    }

    // Gentle distance fog matching horizon glow
    accum = mix(accum, u_skyHorizon * 0.24, clamp(length(primaryRay.origin) * 0.008, 0.0, 0.10));

    // ACES Filmic tone mapping
    accum = (accum * (2.51 * accum + 0.03)) /
            (accum * (2.43 * accum + 0.59) + 0.14);
    return clamp(accum, 0.0, 1.0);
}

void main() {
    vec2 uv = (gl_FragCoord.xy * 2.0 - u_resolution) / u_resolution.y;
    vec3 rayDir = normalize(u_camForward * u_focalLength + u_camRight * uv.x + u_camUp * uv.y);
    vec3 color = render(Ray(u_camPos, rayDir));
    color = pow(max(color, vec3(0.0)), vec3(1.0 / 2.2));
    fragColor = vec4(color, 1.0);
}
`;
