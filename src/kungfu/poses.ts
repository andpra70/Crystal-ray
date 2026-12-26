// Procedural 3D martial arts kinematics and exact bone/capsule packing
// Produces both world-space capsules for the analytic WebGL2 raytracer
// and exact strike tip coordinates for 1:1 hitbox matching.

export type FighterAction =
  | 'idle'
  | 'walk'
  | 'crouch'
  | 'jump'
  | 'guard'
  | 'punch'
  | 'kick'
  | 'special'
  | 'hit'
  | 'ko'
  | 'victory';

export type WeaponKind = 'none' | 'shuriken' | 'nunchaku' | 'staff' | 'chain';

export type Vec3 = [number, number, number];

export interface CapsuleBone {
  a: Vec3;
  b: Vec3;
  r: number;
  // material: 0 skin, 1 gi/primary, 2 belt/secondary, 3 accent/headband/trim, 4 weapon/metal
  mat: number;
}

export interface FighterPoseInput {
  x: number;
  y: number; // height above floor (0 = grounded)
  facing: 1 | -1; // 1 = facing right (+X), -1 = facing left (-X)
  action: FighterAction;
  actionTime: number; // seconds since action started
  actionDuration: number;
  idlePhase: number;
  isCrouching?: boolean;
  isAirborne?: boolean;
  weapon?: WeaponKind;
}

export interface FighterPose {
  head: { center: Vec3; radius: number };
  capsules: CapsuleBone[]; // fixed length: 12 capsules
  weaponCapsule: CapsuleBone | null; // optional handheld weapon (staff/nunchaku/chain)
  strikePoint: Vec3; // exact active fist/foot/weapon tip for 1:1 hit detection
  strikeRadius: number;
  sashPoints: [Vec3, Vec3]; // animated flowing headband/belt tip
}

function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// Smooth punch/kick extension envelope: fast snap out, brief hold, crisp retract
function strikeCurve(p: number): number {
  if (p < 0.24) return clamp(p / 0.24, 0, 1);
  if (p < 0.56) return 1.0;
  return clamp(1.0 - (p - 0.56) / 0.44, 0, 1);
}

/**
 * Generates an articulated 3D martial arts fighter pose directly in world space.
 * Depth axis Z is subtly staggered between left/right limbs for unmistakable 3D volume
 * and dramatic raytraced shadow casting onto the mirrored dojo floor.
 */
export function buildFighterPose(input: FighterPoseInput): FighterPose {
  const f = input.facing;
  const p =
    input.actionDuration > 0.001
      ? clamp(input.actionTime / input.actionDuration, 0, 1)
      : 0;
  const t = input.idlePhase;

  const breath = Math.sin(t * 3.8) * 0.032;
  const bob = Math.abs(Math.sin(t * 3.8)) * 0.03;

  // Base stance coordinates in fighter-local space (x = forward, y = up, z = depth toward camera)
  const local = (lx: number, ly: number, lz: number): Vec3 => [
    input.x + lx * f,
    input.y + ly,
    lz,
  ];

  // Defaults: bouncy classic martial arts fighting stance
  let hip: Vec3 = [0, 0.92 + bob * 0.7, 0];
  let chest: Vec3 = [0.06, 1.48 + breath, 0];
  let head: Vec3 = [0.1, 1.84 + breath, 0];

  // Lead (front) and rear (back) limbs
  let shL: Vec3 = [0.12, 1.44 + breath, 0.21]; // near shoulder
  let shR: Vec3 = [-0.04, 1.44 + breath, -0.21]; // far shoulder

  let elL: Vec3 = [0.34, 1.24 + breath * 0.5, 0.24];
  let haL: Vec3 = [0.58, 1.38 + breath * 0.5, 0.16];

  let elR: Vec3 = [0.18, 1.26 + breath * 0.5, -0.23];
  let haR: Vec3 = [0.44, 1.46 + breath * 0.5, -0.14];

  let hpL: Vec3 = [0.08, 0.88 + bob * 0.5, 0.14];
  let hpR: Vec3 = [-0.08, 0.88 + bob * 0.5, -0.14];

  let knL: Vec3 = [0.30, 0.48, 0.16];
  let ftL: Vec3 = [0.32, 0.09, 0.15];

  let knR: Vec3 = [-0.26, 0.47, -0.16];
  let ftR: Vec3 = [-0.36, 0.09, -0.15];

  let strikeLocal: Vec3 = haL;
  let strikeRadius = 0.22;
  let weaponCapsule: CapsuleBone | null = null;

  const isLow = !!input.isCrouching;
  const isAir = !!input.isAirborne || input.y > 0.08;

  switch (input.action) {
    case 'idle': {
      const sway = Math.sin(t * 2.1) * 0.05;
      hip = [sway * 0.5, 0.90 + bob, 0];
      chest = [0.07 + sway, 1.46 + bob * 1.1, 0];
      head = [0.11 + sway * 1.1, 1.82 + bob * 1.2, 0];
      haL = [0.58 + Math.sin(t * 3.8) * 0.04, 1.37 + breath, 0.14];
      haR = [0.42 - Math.sin(t * 3.8) * 0.04, 1.48 - breath, -0.15];
      break;
    }

    case 'walk': {
      const s = Math.sin(t * 9.5);
      const c = Math.cos(t * 9.5);
      hip = [0.04, 0.89 + Math.abs(c) * 0.045, 0];
      chest = [0.10, 1.45 + Math.abs(c) * 0.05, 0];
      head = [0.15, 1.81 + Math.abs(c) * 0.05, 0];

      knL = [0.22 + s * 0.22, 0.48 + Math.max(0, -c) * 0.08, 0.16];
      ftL = [0.24 + s * 0.34, 0.09 + Math.max(0, -s) * 0.09, 0.15];
      knR = [-0.20 - s * 0.22, 0.48 + Math.max(0, c) * 0.08, -0.16];
      ftR = [-0.24 - s * 0.34, 0.09 + Math.max(0, s) * 0.09, -0.15];

      haL = [0.56 - s * 0.08, 1.38 + Math.abs(c) * 0.04, 0.15];
      haR = [0.40 + s * 0.08, 1.46 + Math.abs(c) * 0.04, -0.15];
      break;
    }

    case 'crouch': {
      hip = [-0.04, 0.56, 0];
      chest = [0.14, 1.02, 0];
      head = [0.22, 1.36, 0];
      shL = [0.18, 0.99, 0.22];
      shR = [0.04, 0.99, -0.22];
      elL = [0.34, 0.78, 0.24];
      haL = [0.52, 0.94, 0.13];
      elR = [0.20, 0.80, -0.22];
      haR = [0.38, 1.00, -0.12];
      hpL = [0.06, 0.54, 0.16];
      hpR = [-0.10, 0.54, -0.16];
      knL = [0.36, 0.38, 0.20];
      ftL = [0.28, 0.09, 0.18];
      knR = [-0.18, 0.34, -0.20];
      ftR = [-0.42, 0.09, -0.18];
      break;
    }

    case 'jump': {
      hip = [0.0, 0.96, 0];
      chest = [0.08, 1.50, 0];
      head = [0.12, 1.85, 0];
      knL = [0.42, 0.72, 0.18];
      ftL = [0.18, 0.36, 0.16];
      knR = [-0.24, 0.62, -0.18];
      ftR = [-0.42, 0.26, -0.16];
      elL = [0.30, 1.32, 0.25];
      haL = [0.52, 1.56, 0.16];
      elR = [-0.18, 1.34, -0.24];
      haR = [-0.34, 1.58, -0.18];
      break;
    }

    case 'guard': {
      hip = [-0.10, 0.86, 0];
      chest = [-0.08, 1.40, 0];
      head = [-0.10, 1.75, 0];
      shL = [0.0, 1.38, 0.20];
      shR = [-0.14, 1.38, -0.20];
      elL = [0.32, 1.24, 0.14];
      haL = [0.36, 1.66, 0.04];
      elR = [0.28, 1.30, -0.12];
      haR = [0.38, 1.62, -0.05];
      knL = [0.22, 0.46, 0.15];
      ftL = [0.30, 0.09, 0.14];
      knR = [-0.32, 0.46, -0.15];
      ftR = [-0.46, 0.09, -0.14];
      break;
    }

    case 'punch': {
      const k = strikeCurve(p);
      if (isLow) {
        hip = [0.06 * k, 0.56, 0];
        chest = [0.24 + 0.14 * k, 1.00, 0];
        head = [0.30 + 0.14 * k, 1.33, 0];
        shL = [0.32 + 0.14 * k, 0.98, 0.19];
        elL = lerp3([0.36, 0.82, 0.22], [0.92, 0.96, 0.08], k);
        haL = lerp3([0.52, 0.92, 0.14], [1.46, 0.96, 0.04], k);
        shR = [0.06, 0.98, -0.21];
        elR = [-0.10, 0.86, -0.24];
        haR = [0.04, 1.02, -0.16];
        knL = [0.40, 0.36, 0.18];
        ftL = [0.44, 0.09, 0.18];
        knR = [-0.20, 0.34, -0.18];
        ftR = [-0.50, 0.09, -0.18];
        strikeLocal = haL;
        strikeRadius = 0.26;
      } else {
        hip = [0.10 * k, 0.90, 0];
        chest = [0.20 + 0.16 * k, 1.44, 0];
        head = [0.24 + 0.15 * k, 1.80, 0];
        shL = [0.26 + 0.16 * k, 1.42, 0.19];
        elL = lerp3([0.34, 1.24, 0.22], [0.96, 1.44, 0.07], k);
        haL = lerp3([0.56, 1.36, 0.14], [1.54, 1.46, 0.02], k);
        shR = [0.0, 1.42, -0.21];
        elR = [-0.22, 1.20, -0.25];
        haR = [-0.08, 1.18, -0.22];
        knL = [0.34, 0.46, 0.15];
        ftL = [0.48, 0.09, 0.14];
        knR = [-0.30, 0.45, -0.15];
        ftR = [-0.50, 0.09, -0.14];
        strikeLocal = haL;
        strikeRadius = 0.28;
      }
      break;
    }

    case 'kick': {
      const k = strikeCurve(p);
      if (isAir) {
        // Iconic Yie Ar Kung-Fu flying dragon jump kick!
        hip = [-0.08 * k, 0.95, 0];
        chest = [-0.22 * k, 1.44, 0];
        head = [-0.26 * k, 1.78, 0];
        knL = lerp3([0.32, 0.68, 0.16], [0.78, 0.86, 0.08], k);
        ftL = lerp3([0.22, 0.36, 0.14], [1.62, 0.78, 0.04], k);
        knR = lerp3([-0.24, 0.64, -0.16], [-0.28, 0.62, -0.14], k);
        ftR = lerp3([-0.40, 0.28, -0.15], [-0.66, 0.32, -0.14], k);
        elL = [0.14, 1.28, 0.28];
        haL = [0.36, 1.54, 0.22];
        elR = [-0.46, 1.32, -0.24];
        haR = [-0.72, 1.48, -0.18];
        strikeLocal = ftL;
        strikeRadius = 0.32;
      } else if (isLow) {
        // Low sweeping dragon kick
        hip = [-0.06, 0.48, 0];
        chest = [-0.22, 0.92, 0];
        head = [-0.26, 1.24, 0];
        shL = [-0.14, 0.88, 0.22];
        elL = [-0.24, 0.50, 0.24];
        haL = [-0.34, 0.10, 0.22]; // hand bracing on floor
        elR = [0.06, 0.78, -0.22];
        haR = [0.22, 0.96, -0.16];
        knL = lerp3([0.34, 0.30, 0.16], [0.76, 0.24, 0.06], k);
        ftL = lerp3([0.36, 0.10, 0.15], [1.58, 0.16, 0.03], k);
        knR = [-0.16, 0.28, -0.18];
        ftR = [-0.34, 0.09, -0.16];
        strikeLocal = ftL;
        strikeRadius = 0.30;
      } else {
        // Dramatic high side / roundhouse kick
        hip = [-0.08 * k, 0.94, 0];
        chest = lerp3([0.06, 1.48, 0], [-0.26, 1.38, 0], k);
        head = lerp3([0.10, 1.84, 0], [-0.32, 1.72, 0], k);
        shL = lerp3([0.12, 1.44, 0.21], [-0.18, 1.36, 0.22], k);
        shR = lerp3([-0.04, 1.44, -0.21], [-0.34, 1.36, -0.22], k);
        elL = lerp3([0.34, 1.24, 0.24], [0.08, 1.22, 0.26], k);
        haL = lerp3([0.56, 1.38, 0.16], [0.28, 1.48, 0.20], k);
        elR = lerp3([0.18, 1.26, -0.23], [-0.52, 1.26, -0.26], k);
        haR = lerp3([0.42, 1.46, -0.14], [-0.72, 1.54, -0.20], k);
        hpL = lerp3([0.08, 0.88, 0.14], [0.08, 0.96, 0.12], k);
        knL = lerp3([0.30, 0.48, 0.16], [0.80, 1.24, 0.06], k);
        ftL = lerp3([0.32, 0.09, 0.15], [1.62, 1.42, 0.02], k);
        knR = [-0.06, 0.48, -0.06];
        ftR = [-0.08, 0.09, -0.06];
        strikeLocal = ftL;
        strikeRadius = 0.30;
      }
      break;
    }

    case 'special': {
      const k = strikeCurve(p);
      const w = input.weapon ?? 'none';
      if (w === 'staff') {
        hip = [0.08 * k, 0.88, 0];
        chest = [0.22, 1.40, 0];
        head = [0.26, 1.75, 0];
        elL = [0.46, 1.24, 0.16];
        haL = [0.76 + 0.26 * k, 1.28, 0.08];
        elR = [0.0, 1.20, -0.18];
        haR = [-0.14 + 0.24 * k, 1.26, -0.06];
        const staffBack = local(-0.75 + 0.65 * k, 1.22, -0.08);
        const staffTip = local(1.65 + 0.95 * k, 1.32, 0.08);
        weaponCapsule = { a: staffBack, b: staffTip, r: 0.048, mat: 4 };
        strikeLocal = [1.65 + 0.95 * k, 1.32, 0.08];
        strikeRadius = 0.28;
      } else if (w === 'nunchaku') {
        const swing = Math.sin(p * Math.PI * 2.5);
        chest = [0.20, 1.44, 0];
        head = [0.24, 1.79, 0];
        elL = [0.48, 1.36, 0.18];
        haL = [0.84, 1.42 + swing * 0.22, 0.08];
        const tipX = 1.35 + Math.cos(swing * 1.4) * 0.55;
        const tipY = 1.38 + swing * 0.65;
        weaponCapsule = { a: local(haL[0], haL[1], haL[2]), b: local(tipX, tipY, 0.05), r: 0.055, mat: 4 };
        strikeLocal = [tipX, tipY, 0.05];
        strikeRadius = 0.30;
      } else if (w === 'chain') {
        chest = [0.16, 1.42, 0];
        head = [0.20, 1.76, 0];
        elL = [0.46, 1.34, 0.14];
        haL = [0.76, 1.36, 0.06];
        const ext = 0.9 + k * 2.35;
        const tipY = 1.28 + Math.sin(p * 18.0) * 0.16 * k;
        weaponCapsule = { a: local(haL[0], haL[1], haL[2]), b: local(ext, tipY, 0.02), r: 0.05, mat: 4 };
        strikeLocal = [ext, tipY, 0.02];
        strikeRadius = 0.32;
      } else if (w === 'shuriken') {
        // Dramatic ninja side throw!
        chest = lerp3([-0.14, 1.44, 0], [0.28, 1.42, 0], k);
        head = lerp3([-0.10, 1.80, 0], [0.30, 1.76, 0], k);
        elL = lerp3([-0.26, 1.56, 0.24], [0.78, 1.46, 0.10], k);
        haL = lerp3([-0.46, 1.66, 0.22], [1.26, 1.44, 0.04], k);
        strikeLocal = haL;
        strikeRadius = 0.24;
      } else {
        // Lunging shoulder charge (Buchu)
        hip = [0.24 * k, 0.78, 0];
        chest = [0.44 * k, 1.28, 0];
        head = [0.56 * k, 1.56, 0];
        elL = [0.68 * k, 1.20, 0.22];
        haL = [0.92 * k, 1.36, 0.14];
        elR = [0.48 * k, 1.22, -0.22];
        haR = [0.74 * k, 1.38, -0.14];
        knL = [0.46, 0.44, 0.16];
        ftL = [0.62, 0.09, 0.15];
        knR = [-0.28, 0.44, -0.16];
        ftR = [-0.66, 0.09, -0.15];
        strikeLocal = [0.68 * k, 1.24, 0];
        strikeRadius = 0.44;
      }
      break;
    }

    case 'hit': {
      const recoil = Math.sin(p * Math.PI);
      hip = [-0.14 * recoil, 0.90, 0];
      chest = [-0.36 * recoil, 1.44, 0];
      head = [-0.52 * recoil, 1.76, 0];
      elL = [-0.04, 1.42, 0.28];
      haL = [0.10, 1.72, 0.24];
      elR = [-0.38, 1.46, -0.26];
      haR = [-0.48, 1.78, -0.20];
      knL = [0.22, 0.50, 0.16];
      ftL = [0.16, 0.09, 0.15];
      knR = [-0.30, 0.46, -0.16];
      ftR = [-0.48, 0.09, -0.15];
      break;
    }

    case 'ko': {
      const fall = clamp(p * 1.45, 0, 1);
      const ease = 1 - Math.pow(1 - fall, 3);
      // Dramatically topple backward flat onto the mirrored dojo floor
      hip = [lerp(0, -0.45, ease), lerp(0.92, 0.20, ease), 0];
      chest = [lerp(0.06, -1.04, ease), lerp(1.48, 0.22, ease), 0];
      head = [lerp(0.10, -1.42, ease), lerp(1.84, 0.24, ease), 0];
      shL = [chest[0] + 0.04, chest[1] + 0.02, 0.20];
      shR = [chest[0] - 0.04, chest[1] + 0.02, -0.20];
      elL = lerp3([0.34, 1.24, 0.24], [-1.18, 0.16, 0.44], ease);
      haL = lerp3([0.58, 1.38, 0.16], [-1.42, 0.12, 0.62], ease);
      elR = lerp3([0.18, 1.26, -0.23], [-1.22, 0.16, -0.42], ease);
      haR = lerp3([0.44, 1.46, -0.14], [-1.46, 0.12, -0.58], ease);
      hpL = [hip[0] + 0.06, hip[1], 0.14];
      hpR = [hip[0] - 0.06, hip[1], -0.14];
      knL = lerp3([0.30, 0.48, 0.16], [0.06, 0.22, 0.20], ease);
      ftL = lerp3([0.32, 0.09, 0.15], [0.54, 0.14, 0.24], ease);
      knR = lerp3([-0.26, 0.47, -0.16], [0.04, 0.18, -0.20], ease);
      ftR = lerp3([-0.36, 0.09, -0.15], [0.46, 0.12, -0.22], ease);
      break;
    }

    case 'victory': {
      const wave = Math.sin(t * 4.2) * 0.05;
      hip = [0, 0.96, 0];
      chest = [0.04, 1.54, 0];
      head = [0.06, 1.90, 0];
      elL = [0.22, 1.72, 0.26];
      haL = [0.26 + wave, 2.18, 0.20];
      elR = [-0.22, 1.28, -0.22];
      haR = [-0.14, 1.06, -0.18];
      knL = [0.24, 0.50, 0.16];
      ftL = [0.28, 0.09, 0.15];
      knR = [-0.24, 0.50, -0.16];
      ftR = [-0.30, 0.09, -0.15];
      break;
    }
  }

  const wHip = local(hip[0], hip[1], hip[2]);
  const wChest = local(chest[0], chest[1], chest[2]);
  const wHead = local(head[0], head[1], head[2]);

  const wShL = local(shL[0], shL[1], shL[2]);
  const wElL = local(elL[0], elL[1], elL[2]);
  const wHaL = local(haL[0], haL[1], haL[2]);

  const wShR = local(shR[0], shR[1], shR[2]);
  const wElR = local(elR[0], elR[1], elR[2]);
  const wHaR = local(haR[0], haR[1], haR[2]);

  const wHpL = local(hpL[0], hpL[1], hpL[2]);
  const wKnL = local(knL[0], knL[1], knL[2]);
  const wFtL = local(ftL[0], ftL[1], ftL[2]);

  const wHpR = local(hpR[0], hpR[1], hpR[2]);
  const wKnR = local(knR[0], knR[1], knR[2]);
  const wFtR = local(ftR[0], ftR[1], ftR[2]);

  // Flowing headband tail fluttering behind head
  const flutter = Math.sin(t * 7.8) * 0.09;
  const flutter2 = Math.cos(t * 6.4) * 0.06;
  const sashStart = add(wHead, [-0.14 * f, 0.05, 0]);
  const sashEnd: Vec3 =
    input.action === 'ko'
      ? add(sashStart, [-0.34 * f, -0.05, 0.14])
      : add(sashStart, [-0.46 * f, -0.14 + flutter, flutter2]);

  const capsules: CapsuleBone[] = [
    // 0: Torso core (gi/tunic)
    { a: wHip, b: wChest, r: 0.21, mat: 1 },
    // 1: Belt / waist obi
    { a: add(wHip, [-0.04 * f, 0.02, -0.04]), b: add(wHip, [0.04 * f, 0.02, 0.04]), r: 0.225, mat: 2 },
    // 2: Neck / collar
    { a: add(wChest, [0, 0.06, 0]), b: add(wHead, [0, -0.12, 0]), r: 0.095, mat: 0 },
    // 3: Near upper arm (gi sleeve)
    { a: wShL, b: wElL, r: 0.095, mat: 1 },
    // 4: Near forearm + fist (skin)
    { a: wElL, b: wHaL, r: 0.082, mat: 0 },
    // 5: Far upper arm
    { a: wShR, b: wElR, r: 0.092, mat: 1 },
    // 6: Far forearm + fist
    { a: wElR, b: wHaR, r: 0.08, mat: 0 },
    // 7: Near thigh (gi pants)
    { a: wHpL, b: wKnL, r: 0.118, mat: 1 },
    // 8: Near shin + foot
    { a: wKnL, b: wFtL, r: 0.095, mat: 0 },
    // 9: Far thigh
    { a: wHpR, b: wKnR, r: 0.115, mat: 1 },
    // 10: Far shin + foot
    { a: wKnR, b: wFtR, r: 0.092, mat: 0 },
    // 11: Flowing headband / sash tail (accent)
    { a: sashStart, b: sashEnd, r: 0.036, mat: 3 },
  ];

  return {
    head: { center: wHead, radius: 0.165 },
    capsules,
    weaponCapsule,
    strikePoint: local(strikeLocal[0], strikeLocal[1], strikeLocal[2]),
    strikeRadius,
    sashPoints: [sashStart, sashEnd],
  };
}
