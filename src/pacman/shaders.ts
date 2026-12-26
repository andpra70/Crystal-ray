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

// 28x31 RGBA8 texture: R = tile (0 path, 128 gate, 255 wall), G = pellet (0 none, 128 dot, 255 power)
uniform sampler2D u_mazeTex;

// Pac-Man state
uniform vec3 u_pacPos;
uniform vec2 u_pacDir;
uniform float u_pacMouth;
uniform float u_deathProgress;

// 4 Ghosts: Dinky (0), Pinky (1), Inky (2), Clyde (3)
uniform vec3 u_ghostPos[4];
uniform vec2 u_ghostDir[4];
uniform vec3 u_ghostColor[4];
uniform int u_ghostState[4]; // 0 normal, 1 fright, 2 frightFlash, 3 eaten

// Bonus cherry fruit
uniform int u_fruitActive;
uniform vec3 u_fruitPos;

// Visual feedback on level clear
uniform float u_levelFlash;

out vec4 fragColor;

const float HALF_W = 14.0;
const float HALF_H = 15.5;
const int GRID_W = 28;
const int GRID_H = 31;
const float WALL_H = 0.88;
const float GATE_H = 0.28;

// Material IDs
const int MAT_NONE = 0;
const int MAT_FLOOR = 1;
const int MAT_WALL = 2;
const int MAT_GATE = 3;
const int MAT_PELLET = 4;
const int MAT_POWER = 5;
const int MAT_PACMAN = 6;
const int MAT_PAC_INNER = 7;
const int MAT_GHOST = 8;
const int MAT_EYE_WHITE = 9;
const int MAT_EYE_PUPIL = 10;
const int MAT_FRUIT = 11;
const int MAT_STEM = 12;

struct Ray {
    vec3 origin;
    vec3 dir;
};

struct Hit {
    float t;
    vec3 pos;
    vec3 normal;
    vec3 color;
    float f0;           // Base Fresnel reflectance
    float roughness;    // Controls highlight tightness
    float emission;
    float ior;          // > 1.0 triggers true Snell glass refraction
    int mat;
    vec2 cell;
};

vec2 fetchCell(int gx, int gz) {
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_H) {
        return vec2(0.0);
    }
    return texelFetch(u_mazeTex, ivec2(gx, gz), 0).rg;
}

bool isWallCell(int gx, int gz) {
    if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_H) return false;
    return texelFetch(u_mazeTex, ivec2(gx, gz), 0).r > 0.75;
}

float schlickFresnel(float cosTheta, float f0) {
    return f0 + (1.0 - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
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
    t = -b + sq;
    return t > 0.001 ? t : -1.0;
}

void testGhost(Ray r, int idx, inout Hit best) {
    vec3 gPos = u_ghostPos[idx];
    vec2 gDir = normalize(u_ghostDir[idx] + vec2(1e-5, 0.0));
    vec2 gRight = vec2(-gDir.y, gDir.x);
    int state = u_ghostState[idx];

    vec3 bodyColor = u_ghostColor[idx];
    float f0 = 0.24;
    float emitAmt = 0.24;
    float iorVal = 1.38; // Optical crystal glass ghost shell
    if (state == 1) {
        bodyColor = vec3(0.14, 0.36, 1.0);
        emitAmt = 0.42;
    } else if (state == 2) {
        bodyColor = vec3(0.95, 0.97, 1.0);
        emitAmt = 0.55;
        iorVal = 0.0;
    }

    float bob = sin(u_time * 5.2 + float(idx) * 2.1) * 0.032;
    float headR = 0.41;
    vec3 headCenter = vec3(gPos.x, 0.50 + bob, gPos.z);

    if (state != 3) {
        // Glossy dome head
        float tHead = intersectSphere(r, headCenter, headR);
        if (tHead > 0.001 && tHead < best.t) {
            vec3 p = r.origin + r.dir * tHead;
            if (p.y >= headCenter.y - 0.02) {
                best.t = tHead;
                best.pos = p;
                best.normal = normalize(p - headCenter);
                best.color = bodyColor;
                best.f0 = f0;
                best.roughness = 0.08;
                best.emission = emitAmt;
                best.ior = iorVal;
                best.mat = MAT_GHOST;
            }
        }

        // Mirrored wavy cylindrical skirt
        vec2 oc = r.origin.xz - gPos.xz;
        float a = dot(r.dir.xz, r.dir.xz);
        if (a > 1e-6) {
            float b = dot(oc, r.dir.xz);
            float c = dot(oc, oc) - headR * headR;
            float h = b * b - a * c;
            if (h >= 0.0) {
                float sq = sqrt(h);
                float tCyl = (-b - sq) / a;
                if (tCyl > 0.001 && tCyl < best.t) {
                    vec3 p = r.origin + r.dir * tCyl;
                    float ang = atan(p.z - gPos.z, p.x - gPos.x);
                    float waveHem = 0.07 + bob + 0.055 * sin(ang * 4.0 + u_time * 10.0 + float(idx));
                    if (p.y >= waveHem && p.y <= headCenter.y) {
                        float waveNormal = 0.14 * cos(ang * 4.0 + u_time * 10.0 + float(idx));
                        vec3 baseN = normalize(vec3(p.x - gPos.x, 0.0, p.z - gPos.z));
                        vec3 tang = vec3(-baseN.z, 0.0, baseN.x);
                        best.t = tCyl;
                        best.pos = p;
                        best.normal = normalize(baseN + tang * waveNormal);
                        best.color = bodyColor;
                        best.f0 = f0;
                        best.roughness = 0.08;
                        best.emission = emitAmt;
                        best.ior = iorVal;
                        best.mat = MAT_GHOST;
                    }
                }
            }
        }
    }

    // Glossy 3D porcelain eye spheres + dark obsidian pupils
    float eyeY = headCenter.y + 0.08;
    float eyeFwd = (state == 3) ? 0.14 : 0.31;
    float eyeSep = 0.16;
    float eyeR = (state == 3) ? 0.14 : 0.125;
    float pupilR = 0.07;

    for (int s = 0; s < 2; s++) {
        float side = (s == 0) ? -1.0 : 1.0;
        vec2 eXZ = gPos.xz + gDir * eyeFwd + gRight * (eyeSep * side);
        vec3 eyeCenter = vec3(eXZ.x, eyeY, eXZ.y);

        float tEye = intersectSphere(r, eyeCenter, eyeR);
        if (tEye > 0.001 && tEye < best.t) {
            best.t = tEye;
            best.pos = r.origin + r.dir * tEye;
            best.normal = normalize(best.pos - eyeCenter);
            best.color = (state == 1) ? vec3(0.95, 0.85, 0.65) : vec3(0.98, 0.99, 1.0);
            best.f0 = 0.16;
            best.roughness = 0.06;
            best.emission = 0.45;
            best.ior = 0.0;
            best.mat = MAT_EYE_WHITE;
        }

        vec2 pXZ = eXZ + gDir * (eyeR * 0.65);
        vec3 pupilCenter = vec3(pXZ.x, eyeY - 0.01, pXZ.y);
        float tPupil = intersectSphere(r, pupilCenter, pupilR);
        if (tPupil > 0.001 && tPupil < best.t) {
            best.t = tPupil;
            best.pos = r.origin + r.dir * tPupil;
            best.normal = normalize(best.pos - pupilCenter);
            best.color = (state == 1) ? vec3(0.18, 0.25, 0.95) : vec3(0.03, 0.08, 0.25);
            best.f0 = 0.55;
            best.roughness = 0.03;
            best.emission = 0.05;
            best.ior = 0.0;
            best.mat = MAT_EYE_PUPIL;
        }
    }
}

void testPacman(Ray r, inout Hit best) {
    float scale = (u_deathProgress > 0.0) ? max(0.05, 1.0 - u_deathProgress * 0.92) : 1.0;
    float radius = 0.45 * scale;
    vec3 center = u_pacPos;
    center.y = 0.45 * scale + sin(u_deathProgress * 3.14159) * 0.35;

    vec3 oc = r.origin - center;
    float b = dot(oc, r.dir);
    float c = dot(oc, oc) - radius * radius;
    float h = b * b - c;
    if (h < 0.0) return;

    float sq = sqrt(h);
    float tFront = -b - sq;
    float tBack = -b + sq;

    vec3 fwd = normalize(vec3(u_pacDir.x, 0.0, u_pacDir.y));
    if (u_deathProgress > 0.0) {
        fwd = normalize(mix(fwd, vec3(0.0, 1.0, 0.0), min(1.0, u_deathProgress * 1.4)));
    }
    vec3 mouthColor = vec3(0.28, 0.11, 0.015);
    float mouthCos = cos(u_pacMouth);

    if (tFront > 0.001 && tFront < best.t) {
        vec3 p = r.origin + r.dir * tFront;
        vec3 n = normalize(p - center);
        if (dot(n, fwd) > mouthCos) {
            // Hollow interior wall of chomping mouth
            if (tBack > 0.001 && tBack < best.t) {
                vec3 pIn = r.origin + r.dir * tBack;
                best.t = tBack;
                best.pos = pIn;
                best.normal = -normalize(pIn - center);
                best.color = mouthColor;
                best.f0 = 0.08;
                best.roughness = 0.5;
                best.emission = 0.02;
                best.ior = 0.0;
                best.mat = MAT_PAC_INNER;
            }
        } else {
            // Iconic mirror-polished 24K chrome-gold raytracing sphere!
            best.t = tFront;
            best.pos = p;
            best.normal = n;
            best.color = vec3(1.0, 0.80, 0.12);
            best.f0 = 0.58; // Strongly mirrors the entire maze & chasing ghosts!
            best.roughness = 0.04;
            best.emission = 0.18;
            best.ior = 0.0;
            best.mat = MAT_PACMAN;

            if (u_deathProgress <= 0.01) {
                vec3 right = normalize(vec3(-u_pacDir.y, 0.0, u_pacDir.x));
                vec3 eyeL = normalize(fwd * 0.48 + vec3(0.0, 0.80, 0.0) - right * 0.36);
                vec3 eyeR = normalize(fwd * 0.48 + vec3(0.0, 0.80, 0.0) + right * 0.36);
                if (dot(n, eyeL) > 0.968 || dot(n, eyeR) > 0.968) {
                    best.color = vec3(0.03, 0.03, 0.05);
                    best.f0 = 0.88;
                    best.emission = 0.0;
                }
            }
        }
    } else if (tBack > 0.001 && tBack < best.t && b < 0.0) {
        vec3 pIn = r.origin + r.dir * tBack;
        best.t = tBack;
        best.pos = pIn;
        best.normal = -normalize(pIn - center);
        best.color = mouthColor;
        best.f0 = 0.08;
        best.roughness = 0.5;
        best.emission = 0.02;
        best.ior = 0.0;
        best.mat = MAT_PAC_INNER;
    }
}

void testFruit(Ray r, inout Hit best) {
    if (u_fruitActive == 0) return;
    float bob = sin(u_time * 4.5) * 0.05;
    vec3 c1 = u_fruitPos + vec3(-0.17, 0.25 + bob, 0.06);
    vec3 c2 = u_fruitPos + vec3(0.17, 0.23 + bob, -0.06);

    float t1 = intersectSphere(r, c1, 0.18);
    if (t1 > 0.001 && t1 < best.t) {
        best.t = t1;
        best.pos = r.origin + r.dir * t1;
        best.normal = normalize(best.pos - c1);
        best.color = vec3(0.98, 0.07, 0.18);
        best.f0 = 0.52;
        best.roughness = 0.04;
        best.emission = 0.32;
        best.ior = 1.48;
        best.mat = MAT_FRUIT;
    }
    float t2 = intersectSphere(r, c2, 0.18);
    if (t2 > 0.001 && t2 < best.t) {
        best.t = t2;
        best.pos = r.origin + r.dir * t2;
        best.normal = normalize(best.pos - c2);
        best.color = vec3(0.98, 0.07, 0.18);
        best.f0 = 0.52;
        best.roughness = 0.04;
        best.emission = 0.32;
        best.ior = 1.48;
        best.mat = MAT_FRUIT;
    }
    vec3 leafC = u_fruitPos + vec3(0.0, 0.52 + bob, 0.0);
    float tl = intersectSphere(r, leafC, 0.095);
    if (tl > 0.001 && tl < best.t) {
        best.t = tl;
        best.pos = r.origin + r.dir * tl;
        best.normal = normalize(best.pos - leafC);
        best.color = vec3(0.18, 0.96, 0.38);
        best.f0 = 0.3;
        best.roughness = 0.12;
        best.emission = 0.4;
        best.ior = 0.0;
        best.mat = MAT_STEM;
    }
}

void traceMazeDDA(Ray r, inout Hit best, bool testPellets, int maxSteps) {
    float tMin = 0.001;
    float tMax = min(best.t, 95.0);

    if (abs(r.dir.y) > 1e-6) {
        float tA = (0.0 - r.origin.y) / r.dir.y;
        float tB = (WALL_H - r.origin.y) / r.dir.y;
        tMin = max(tMin, min(tA, tB));
        tMax = min(tMax, max(tA, tB));
    } else if (r.origin.y < 0.0 || r.origin.y > WALL_H) {
        return;
    }

    if (tMin > tMax) return;

    vec3 entry = r.origin + r.dir * (tMin + 1e-4);
    float ex = entry.x + HALF_W;
    float ez = entry.z + HALF_H;

    float gxF = floor(ex);
    float gzF = floor(ez);
    int gx = int(gxF);
    int gz = int(gzF);

    int stepX = r.dir.x >= 0.0 ? 1 : -1;
    int stepZ = r.dir.z >= 0.0 ? 1 : -1;

    float tDeltaX = abs(r.dir.x) > 1e-6 ? abs(1.0 / r.dir.x) : 1e20;
    float tDeltaZ = abs(r.dir.z) > 1e-6 ? abs(1.0 / r.dir.z) : 1e20;

    float nextBoundX = (r.dir.x >= 0.0) ? (gxF + 1.0) : gxF;
    float nextBoundZ = (r.dir.z >= 0.0) ? (gzF + 1.0) : gzF;

    float tMaxX = abs(r.dir.x) > 1e-6 ? tMin + (nextBoundX - ex) / r.dir.x : 1e20;
    float tMaxZ = abs(r.dir.z) > 1e-6 ? tMin + (nextBoundZ - ez) / r.dir.z : 1e20;

    float curT = tMin;
    vec3 entryNormal = (r.dir.y < 0.0) ? vec3(0.0, 1.0, 0.0) : vec3(0.0, -1.0, 0.0);

    for (int i = 0; i < 48; i++) {
        if (i >= maxSteps || curT >= best.t || curT > tMax) break;

        if (gx >= 0 && gx < GRID_W && gz >= 0 && gz < GRID_H) {
            vec2 cell = fetchCell(gx, gz);

            if (cell.r > 0.75) {
                best.t = curT;
                best.pos = r.origin + r.dir * curT;
                best.normal = entryNormal;
                best.mat = MAT_WALL;
                best.cell = vec2(float(gx), float(gz));
                // Reflective sapphire architectural glass walls
                best.color = mix(vec3(0.06, 0.22, 0.80), vec3(0.85, 0.94, 1.0), u_levelFlash * 0.75);
                best.f0 = entryNormal.y > 0.5 ? 0.34 : 0.48; // Vertical walls strongly mirror Pac-Man & ghosts!
                best.roughness = 0.06;
                best.emission = 0.14;
                best.ior = 0.0;
                return;
            }

            if (cell.r > 0.25 && curT < best.t) {
                float gateZ = float(gz) + 0.5 - HALF_H;
                if (abs(r.dir.z) > 1e-5) {
                    float tGate = (gateZ - r.origin.z) / r.dir.z;
                    if (tGate > 0.001 && tGate < best.t) {
                        vec3 gp = r.origin + r.dir * tGate;
                        float gLocalX = gp.x + HALF_W - float(gx);
                        if (gLocalX >= 0.0 && gLocalX <= 1.0 && gp.y >= 0.16 && gp.y <= 0.16 + GATE_H) {
                            best.t = tGate;
                            best.pos = gp;
                            best.normal = vec3(0.0, 0.0, r.dir.z > 0.0 ? -1.0 : 1.0);
                            best.color = vec3(1.0, 0.38, 0.82);
                            best.f0 = 0.3;
                            best.roughness = 0.08;
                            best.emission = 1.25;
                            best.ior = 0.0;
                            best.mat = MAT_GATE;
                        }
                    }
                }
            }

            if (testPellets && cell.g > 0.25) {
                bool isPower = cell.g > 0.75;
                float pr = isPower ? (0.31 + sin(u_time * 7.0) * 0.04) : 0.13;
                vec3 pCenter = vec3(
                    float(gx) + 0.5 - HALF_W,
                    isPower ? 0.34 : 0.22,
                    float(gz) + 0.5 - HALF_H
                );
                float tp = intersectSphere(r, pCenter, pr);
                if (tp > 0.001 && tp < best.t) {
                    best.t = tp;
                    best.pos = r.origin + r.dir * tp;
                    best.normal = normalize(best.pos - pCenter);
                    best.color = isPower ? vec3(1.0, 0.92, 0.65) : vec3(1.0, 0.82, 0.48);
                    best.f0 = isPower ? 0.55 : 0.42; // Glossy chrome-pearl pellets!
                    best.roughness = 0.04;
                    best.emission = isPower ? (0.85 + 0.35 * sin(u_time * 8.5)) : 0.68;
                    // Power pellets are TRUE chromatic glass lenses!
                    best.ior = isPower ? 1.52 : 0.0;
                    best.mat = isPower ? MAT_POWER : MAT_PELLET;
                }
            }
        }

        if (tMaxX < tMaxZ) {
            curT = tMaxX;
            tMaxX += tDeltaX;
            gx += stepX;
            entryNormal = vec3(-float(stepX), 0.0, 0.0);
        } else {
            curT = tMaxZ;
            tMaxZ += tDeltaZ;
            gz += stepZ;
            entryNormal = vec3(0.0, 0.0, -float(stepZ));
        }
    }
}

Hit traceScene(Ray r, bool includeEntities, bool includePellets, int maxSteps) {
    Hit best;
    best.t = 1e20;
    best.mat = MAT_NONE;
    best.color = vec3(0.0);
    best.f0 = 0.0;
    best.roughness = 0.5;
    best.emission = 0.0;
    best.ior = 0.0;
    best.cell = vec2(-1.0);

    // Mirror-polished obsidian/graphite checkerboard studio floor at y = 0
    if (r.dir.y < -1e-5 && r.origin.y > 0.0) {
        float tFloor = -r.origin.y / r.dir.y;
        if (tFloor > 0.001 && tFloor < best.t) {
            best.t = tFloor;
            best.pos = r.origin + r.dir * tFloor;
            best.normal = vec3(0.0, 1.0, 0.0);
            best.mat = MAT_FLOOR;
            best.f0 = 0.44; // Strong iconic raytracing mirror floor!
            best.roughness = 0.04;
            best.emission = 0.0;
            best.ior = 0.0;
            best.color = vec3(0.04, 0.055, 0.095);
        }
    }

    traceMazeDDA(r, best, includePellets, maxSteps);

    if (includeEntities) {
        testPacman(r, best);
        testGhost(r, 0, best);
        testGhost(r, 1, best);
        testGhost(r, 2, best);
        testGhost(r, 3, best);
        testFruit(r, best);
    }

    return best;
}

// Crisp environment backdrop seen in high-angle reflections & refractions
vec3 sampleSky(vec3 dir) {
    float horizon = pow(1.0 - abs(dir.y), 4.0);
    vec3 zenith = vec3(0.006, 0.014, 0.045);
    vec3 glow = vec3(0.045, 0.14, 0.36);
    vec3 sky = mix(zenith, glow, horizon);

    // Subtle crisp overhead studio strip light reflected on chrome Pac-Man & glass ghosts
    float strip1 = smoothstep(0.92, 0.992, dot(normalize(vec3(dir.x, dir.y, dir.z * 0.35)), normalize(vec3(0.35, 0.92, 0.12))));
    float strip2 = smoothstep(0.94, 0.994, dot(normalize(vec3(dir.x, dir.y, dir.z * 0.4)), normalize(vec3(-0.52, 0.84, -0.18))));
    sky += vec3(1.15, 1.06, 0.92) * strip1 * 1.4;
    sky += vec3(0.35, 0.82, 1.35) * strip2 * 1.25;
    return sky;
}

// 2-tap soft area shadow ray toward light source for unmistakable raytraced penumbras
float traceSoftShadow(vec3 pos, vec3 normal, vec3 lightPos) {
    vec3 toLight = lightPos - pos;
    float lightDist = length(toLight);
    vec3 lDir = toLight / max(lightDist, 1e-4);

    // Build small tangent frame for jittered penumbra sampling
    vec3 tang = normalize(abs(lDir.y) < 0.9 ? cross(lDir, vec3(0.0, 1.0, 0.0)) : cross(lDir, vec3(1.0, 0.0, 0.0)));
    vec3 bitan = cross(lDir, tang);

    float lit = 0.0;
    for (int s = 0; s < 2; s++) {
        float offset = (s == 0) ? -0.045 : 0.045;
        vec3 jitterDir = normalize(lDir + tang * offset + bitan * (offset * 0.55));
        Ray sRay = Ray(pos + normal * 0.025, jitterDir);
        Hit sHit = traceScene(sRay, true, false, 18);
        lit += (sHit.t < lightDist) ? 0.18 : 1.0;
    }
    return lit * 0.5;
}

vec3 shadeLocal(Hit hit, Ray r, vec3 keyLightPos, vec3 rimLightPos) {
    vec3 col = hit.color;
    float emit = hit.emission;

    if (hit.mat == MAT_WALL) {
        vec2 fx = hit.pos.xz + vec2(HALF_W, HALF_H) - hit.cell;
        if (hit.normal.y > 0.5) {
            float borderDist = min(min(fx.x, 1.0 - fx.x), min(fx.y, 1.0 - fx.y));
            float outerGlow = smoothstep(0.20, 0.02, borderDist);
            float crispRim = smoothstep(0.065, 0.01, borderDist);
            vec3 coreCol = mix(vec3(0.025, 0.065, 0.24), vec3(0.28, 0.40, 0.65), u_levelFlash);
            vec3 neonCol = mix(vec3(0.18, 0.65, 1.0), vec3(1.0, 1.0, 1.0), u_levelFlash);
            col = mix(coreCol, neonCol, outerGlow * 0.65 + crispRim * 0.9);
            emit = 0.12 + outerGlow * 0.45 + crispRim * 1.15;
        } else {
            // Mirror-glass vertical architectural wall with recessed neon frame lines
            float topRim = smoothstep(WALL_H - 0.09, WALL_H - 0.008, hit.pos.y);
            float botRim = smoothstep(0.07, 0.004, hit.pos.y);
            float horizCoord = abs(hit.normal.x) > 0.5 ? fx.y : fx.x;
            float seam = smoothstep(0.04, 0.008, min(horizCoord, 1.0 - horizCoord));
            vec3 glassTint = mix(vec3(0.05, 0.18, 0.72), vec3(0.58, 0.75, 1.0), u_levelFlash);
            col = mix(glassTint, vec3(0.28, 0.80, 1.0), topRim * 0.95 + botRim * 0.45 + seam * 0.22);
            emit = 0.12 + topRim * 1.05 + botRim * 0.35;
        }
    } else if (hit.mat == MAT_FLOOR) {
        vec2 gridPos = hit.pos.xz + vec2(HALF_W, HALF_H);
        bool inBoard = gridPos.x >= 0.0 && gridPos.x <= float(GRID_W) &&
                       gridPos.y >= 0.0 && gridPos.y <= float(GRID_H);

        if (inBoard) {
            vec2 f = fract(gridPos);
            float checker = mod(floor(gridPos.x) + floor(gridPos.y), 2.0);
            float grout = smoothstep(0.04, 0.006, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));

            // High-contrast dark obsidian & slate marble checkerboard — makes mirror reflections POP!
            vec3 tileA = vec3(0.028, 0.038, 0.068);
            vec3 tileB = vec3(0.056, 0.076, 0.128);
            col = mix(tileA, tileB, checker);
            col = mix(col, vec3(0.014, 0.020, 0.038), grout * 0.65);

            // Sharp corner AO where walls meet the glossy floor
            int cx = int(floor(gridPos.x));
            int cz = int(floor(gridPos.y));
            float ao = 1.0;
            if (isWallCell(cx - 1, cz) && f.x < 0.4) ao *= mix(0.35, 1.0, f.x / 0.4);
            if (isWallCell(cx + 1, cz) && f.x > 0.6) ao *= mix(0.35, 1.0, (1.0 - f.x) / 0.4);
            if (isWallCell(cx, cz - 1) && f.y < 0.4) ao *= mix(0.35, 1.0, f.y / 0.4);
            if (isWallCell(cx, cz + 1) && f.y > 0.6) ao *= mix(0.35, 1.0, (1.0 - f.y) / 0.4);
            col *= ao;

            // Colored caustic light pools cast onto marble floor from Pac-Man & ghosts
            float dPac = length(hit.pos.xz - u_pacPos.xz);
            col += vec3(1.0, 0.78, 0.14) * (0.42 / (1.0 + dPac * dPac * 1.15));

            for (int g = 0; g < 4; g++) {
                if (u_ghostState[g] == 3) continue;
                float dg = length(hit.pos.xz - u_ghostPos[g].xz);
                vec3 gc = (u_ghostState[g] == 1)
                    ? vec3(0.16, 0.42, 1.0)
                    : (u_ghostState[g] == 2 ? vec3(0.9, 0.94, 1.0) : u_ghostColor[g]);
                col += gc * (0.36 / (1.0 + dg * dg * 1.35));
            }
        } else {
            float dOut = length(max(abs(hit.pos.xz) - vec2(HALF_W, HALF_H), 0.0));
            vec2 fOut = fract(gridPos);
            float groutOut = smoothstep(0.035, 0.005, min(min(fOut.x, 1.0 - fOut.x), min(fOut.y, 1.0 - fOut.y)));
            col = mix(vec3(0.02, 0.028, 0.05), vec3(0.006, 0.009, 0.02), smoothstep(0.0, 14.0, dOut));
            col = mix(col, vec3(0.04, 0.06, 0.11), groutOut * 0.35 * exp(-dOut * 0.18));
        }
    }

    // Dual-light studio rig (warm key + cool cyan rim)
    vec3 viewDir = normalize(-r.dir);
    vec3 toKey = keyLightPos - hit.pos;
    float keyDist = length(toKey);
    vec3 keyDir = toKey / max(keyDist, 1e-4);

    float shadow = 1.0;
    if (hit.mat == MAT_FLOOR || hit.mat == MAT_WALL) {
        shadow = traceSoftShadow(hit.pos, hit.normal, keyLightPos);
    }

    float diffKey = max(dot(hit.normal, keyDir), 0.0);
    vec3 halfKey = normalize(keyDir + viewDir);
    float shininess = clamp(2.0 / max(hit.roughness * hit.roughness, 0.002), 24.0, 260.0);
    float specKey = pow(max(dot(hit.normal, halfKey), 0.0), shininess);

    vec3 toRim = rimLightPos - hit.pos;
    vec3 rimDir = normalize(toRim);
    float diffRim = max(dot(hit.normal, rimDir), 0.0);
    vec3 halfRim = normalize(rimDir + viewDir);
    float specRim = pow(max(dot(hit.normal, halfRim), 0.0), shininess * 0.8);

    vec3 keyColor = vec3(1.12, 0.98, 0.82);
    vec3 rimColor = vec3(0.32, 0.72, 1.15);

    vec3 lit =
        col * (0.14 + emit + diffKey * 0.85 * shadow * keyColor + diffRim * 0.32 * rimColor) +
        keyColor * specKey * shadow * (hit.mat == MAT_FLOOR ? 0.32 : 1.05) +
        rimColor * specRim * (hit.mat == MAT_FLOOR ? 0.18 : 0.75);

    return lit;
}

// Compute real Snell refraction with subtle chromatic RGB dispersion for glass spheres!
vec3 traceRefraction(Hit hit, Ray r) {
    vec3 etaR = vec3(1.0 / max(1.05, hit.ior - 0.04));
    vec3 etaG = vec3(1.0 / max(1.05, hit.ior));
    vec3 etaB = vec3(1.0 / max(1.05, hit.ior + 0.05));

    vec3 refrDirG = refract(r.dir, hit.normal, etaG.x);
    if (length(refrDirG) < 0.001) {
        return sampleSky(reflect(r.dir, hit.normal));
    }

    vec3 refrDirNorm = normalize(refrDirG);
    vec3 refrOrigin = hit.pos + refrDirNorm * 0.28;
    // Trace maze walls & checkerboard floor behind the glass shell without self-intersection
    Hit bg = traceScene(Ray(refrOrigin, refrDirNorm), false, false, 20);
    vec3 baseThrough = (bg.mat == MAT_NONE)
        ? sampleSky(refrDirNorm)
        : shadeLocal(bg, Ray(refrOrigin, refrDirNorm), vec3(6.0, 15.0, 8.0), vec3(-10.0, 11.0, -9.0));

    // Chromatic prism fringe separation for Power Pellets & glass fruit
    if (hit.mat == MAT_POWER || hit.mat == MAT_FRUIT) {
        vec3 refrR = refract(r.dir, hit.normal, etaR.x);
        vec3 refrB = refract(r.dir, hit.normal, etaB.x);
        float shiftR = length(refrR - refrDirG);
        float shiftB = length(refrB - refrDirG);
        baseThrough.r += shiftR * 1.6;
        baseThrough.b += shiftB * 1.9;
    }

    // Beer-Lambert tinted internal absorption
    return baseThrough * mix(vec3(1.0), hit.color, 0.42);
}

vec3 render(Ray primaryRay) {
    vec3 keyLightPos = vec3(6.0, 15.0, 8.0);
    vec3 rimLightPos = vec3(-10.0, 11.0, -9.0);

    vec3 accum = vec3(0.0);
    vec3 throughput = vec3(1.0);
    Ray curRay = primaryRay;

    // TRUE 3-bounce Whitted/Fresnel recursive raytracer loop!
    for (int bounce = 0; bounce < 3; bounce++) {
        int maxSteps = (bounce == 0) ? 46 : (bounce == 1 ? 30 : 18);
        bool includePellets = (bounce < 2);

        Hit hit = traceScene(curRay, true, includePellets, maxSteps);
        if (hit.mat == MAT_NONE) {
            accum += throughput * sampleSky(curRay.dir);
            break;
        }

        vec3 local = shadeLocal(hit, curRay, keyLightPos, rimLightPos);
        float cosTheta = max(dot(hit.normal, -curRay.dir), 0.0);
        float fresnel = schlickFresnel(cosTheta, hit.f0);

        // Chromatic Snell refraction on Power Pellets, Glass Fruit & Crystal Ghosts (bounce 0 only for speed)
        if (bounce == 0 && hit.ior > 1.05) {
            vec3 transmitted = traceRefraction(hit, curRay);
            float glassMix = (hit.mat == MAT_POWER) ? 0.62 : 0.36;
            local = mix(local, transmitted, glassMix * (1.0 - fresnel));
        }

        // Preserve strong mirror reflection on chrome Pac-Man, mirror walls, and wet obsidian floor
        float reflectWeight = clamp(fresnel * (bounce == 0 ? 1.0 : 0.85), 0.0, 0.92);
        accum += throughput * local * (1.0 - reflectWeight * 0.82);

        throughput *= reflectWeight * (hit.mat == MAT_PACMAN ? vec3(1.0, 0.88, 0.42) : vec3(1.0));
        if (max(max(throughput.r, throughput.g), throughput.b) < 0.035) break;

        curRay.origin = hit.pos + hit.normal * 0.02;
        curRay.dir = reflect(curRay.dir, hit.normal);
    }

    // Crisp atmospheric depth fog preserving foreground mirror brilliance
    float distFactor = clamp(length(primaryRay.origin - vec3(0.0)), 0.0, 50.0);
    accum = mix(accum, vec3(0.008, 0.015, 0.04), clamp(distFactor * 0.001, 0.0, 0.12));

    // ACES Filmic tone mapping for rich high-contrast gleaming highlights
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
