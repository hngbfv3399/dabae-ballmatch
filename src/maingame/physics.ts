import type { BodyImpact, CharacterState } from '../characters/character.interface';
import { getBaseCharacterPhysics } from '../characters/characterStats';

const PHYSICS_TUNING = {
  WALL_DEFLECTION_RADIANS: 0.14,
  CHARACTER_TANGENT_DEFLECTION_RATIO: 0.12,
  INERTIA_VELOCITY_PRESERVATION: 0.88,
};

const PHYSICS_DEBUG_LOGGING = true;

type ArenaBounds = { width: number; height: number };

export function isPositionLocked(char: CharacterState): boolean {
  return char.isStunned || char.isTyping || !!char.restrainedBy || char.isPhysicsAnchored?.(char) === true;
}

export function keepBodyInsideArena(char: CharacterState, { width, height }: ArenaBounds) {
  char.x = Math.min(width - char.radius, Math.max(char.radius, char.x));
  char.y = Math.min(height - char.radius, Math.max(char.radius, char.y));
}

export function separateStartingPositions(characters: CharacterState[], bounds: ArenaBounds) {
  const fighters = characters.filter((char) => !char.isDead);
  for (const char of fighters) keepBodyInsideArena(char, bounds);
  const overlaps = fighters.some((first, index) => fighters.slice(index + 1).some((second) =>
    Math.hypot(first.x - second.x, first.y - second.y) < first.radius + second.radius));
  if (!overlaps) return;

  // Use evenly spaced rows whenever the usual ring or team formation cannot fit the roster.
  const { width, height } = bounds;
  const cellSize = 2 * Math.max(...fighters.map((char) => char.radius)) + 2;
  const maxColumns = Math.floor(width / cellSize);
  const maxRows = Math.floor(height / cellSize);
  if (maxColumns * maxRows < fighters.length) return;
  const idealColumns = Math.ceil(Math.sqrt(fighters.length * width / height));
  const columns = Math.min(maxColumns, Math.max(idealColumns, Math.ceil(fighters.length / maxRows)));
  const rows = Math.ceil(fighters.length / columns);
  fighters.forEach((char, index) => {
    const row = Math.floor(index / columns);
    const rowSize = Math.min(columns, fighters.length - row * columns);
    char.x = (index % columns + 0.5) * width / rowSize;
    char.y = (row + 0.5) * height / rows;
  });
}

function separationCapacity(char: CharacterState, dx: number, dy: number, bounds?: ArenaBounds) {
  if (!bounds) return Infinity;
  const { width, height } = bounds;
  const horizontal = dx === 0 ? Infinity : ((dx > 0 ? width - char.radius : char.radius) - char.x) / dx;
  const vertical = dy === 0 ? Infinity : ((dy > 0 ? height - char.radius : char.radius) - char.y) / dy;
  return Math.max(0, Math.min(horizontal, vertical));
}

function getVelocityDebug(char: CharacterState) {
  const speed = Math.hypot(char.vx, char.vy);
  const angle = (Math.atan2(char.vy, char.vx) * 180) / Math.PI;
  return { speed: speed.toFixed(2), angle: angle.toFixed(1) };
}

function rotateVelocity(char: CharacterState, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const vx = char.vx;
  const vy = char.vy;
  char.vx = vx * cos - vy * sin;
  char.vy = vx * sin + vy * cos;
}

/**
 * 캐릭터가 벽에 충돌했는지 감지하고 튕겨 나가도록 처리합니다.
 */
export function checkWallCollision(
  char: CharacterState,
  width: number,
  height: number,
  restitution: number = 1.0,
  debug = PHYSICS_DEBUG_LOGGING,
  random = Math.random,
): boolean {
  let collided = false;
  const rebound = restitution * getBaseCharacterPhysics(char).rebound;
  const beforeCollision = debug ? getVelocityDebug(char) : undefined;

  // 좌우 벽 충돌
  if (char.x - char.radius < 0) {
    char.x = char.radius;
    if (char.vx < 0) {
      char.vx = -char.vx * rebound;
      collided = true;
    }
  } else if (char.x + char.radius > width) {
    char.x = width - char.radius;
    if (char.vx > 0) {
      char.vx = -char.vx * rebound;
      collided = true;
    }
  }

  // 상하 벽 충돌
  if (char.y - char.radius < 0) {
    char.y = char.radius;
    if (char.vy < 0) {
      char.vy = -char.vy * rebound;
      collided = true;
    }
  } else if (char.y + char.radius > height) {
    char.y = height - char.radius;
    if (char.vy > 0) {
      char.vy = -char.vy * rebound;
      collided = true;
    }
  }

  // 완전 축 반사만 반복되면 궤적이 지나치게 직선적이므로, 벽 충돌마다 미세한 편향을 준다.
  if (collided) {
    const deflection = (random() - 0.5) * 2 * PHYSICS_TUNING.WALL_DEFLECTION_RADIANS;
    const { vx, vy } = char;
    rotateVelocity(char, deflection);
    if ((char.x <= char.radius && char.vx < 0) || (char.x >= width - char.radius && char.vx > 0) ||
        (char.y <= char.radius && char.vy < 0) || (char.y >= height - char.radius && char.vy > 0)) {
      char.vx = vx;
      char.vy = vy;
    }
    if (beforeCollision) {
      const afterCollision = getVelocityDebug(char);
      console.log(`🧱 [벽 반사] ${char.name} | 속도 ${beforeCollision.speed} → ${afterCollision.speed} | 각도 ${beforeCollision.angle}° → ${afterCollision.angle}°`);
    }
  }

  return collided;
}

/**
 * 두 캐릭터 간 탄성 충돌을 계산하고 속도와 위치를 업데이트합니다.
 * 실제 접근 충격의 방향과 크기를 반환한다. 이미 분리되는 겹침은 보정만 한다.
 */
export function resolveCollision(
  c1: CharacterState,
  c2: CharacterState,
  restitution: number = 1.0,
  debug = PHYSICS_DEBUG_LOGGING,
  random = Math.random,
  bounds?: ArenaBounds,
  firstScale = 1,
  secondScale = 1,
): BodyImpact | false {
  if (c1.isDead || c2.isDead) return false;

  const dx = c2.x - c1.x;
  const dy = c2.y - c1.y;
  const distance = Math.hypot(dx, dy);
  const minDistance = c1.radius + c2.radius;

  if (distance >= minDistance) {
    return false; // 충돌하지 않음
  }
  const c1Before = debug ? getVelocityDebug(c1) : undefined;
  const c2Before = debug ? getVelocityDebug(c2) : undefined;
  const c1VelocityBefore = { vx: c1.vx, vy: c1.vy };
  const c2VelocityBefore = { vx: c2.vx, vy: c2.vy };
  const c1HasInertia = (c1.knockbackInertiaLeft ?? 0) > 0;
  const c2HasInertia = (c2.knockbackInertiaLeft ?? 0) > 0;

  // 1. 중첩 해결 (Overlap resolution)
  // 캐릭터들이 서로 겹쳐서 끼는 현상을 방지합니다.
  const overlap = minDistance - distance;
  // 각 캐릭터를 질량의 역수에 비례해 반대 방향으로 밀어냅니다.
  const nx = distance === 0 ? 1 : dx / distance;
  const ny = distance === 0 ? 0 : dy / distance;

  const physics1 = getBaseCharacterPhysics(c1);
  const physics2 = getBaseCharacterPhysics(c2);
  const inverseMass1 = firstScale > 0 ? 1 / physics1.mass : 0;
  const inverseMass2 = secondScale > 0 ? 1 / physics2.mass : 0;
  const inverseMassSum = inverseMass1 + inverseMass2;
  if (inverseMassSum === 0) return false;

  // Transfer blocked correction to the other body so overlap resolution respects walls and anchors.
  const firstCapacity = inverseMass1 ? separationCapacity(c1, -nx, -ny, bounds) : 0;
  const secondCapacity = inverseMass2 ? separationCapacity(c2, nx, ny, bounds) : 0;
  const firstSeparation = Math.min(firstCapacity, Math.max(overlap * inverseMass1 / inverseMassSum, overlap - secondCapacity));
  const secondSeparation = Math.min(secondCapacity, overlap - firstSeparation);
  c1.x -= nx * firstSeparation;
  c1.y -= ny * firstSeparation;
  c2.x += nx * secondSeparation;
  c2.y += ny * secondSeparation;

  // 2. 탄성 충돌 물리 계산 (Elastic Collision)
  // 상대 속도 구하기
  const kx = c1.vx * firstScale - c2.vx * secondScale;
  const ky = c1.vy * firstScale - c2.vy * secondScale;

  // 충돌 벡터의 내적 구하기 (접선 성분 분리)
  const vn = kx * nx + ky * ny;

  // 두 캐릭터가 서로 다가오고 있는 경우에만 속도를 갱신 (이미 멀어지는 중이면 패스)
  if (vn > 0) {
    const rebound = restitution * Math.sqrt(physics1.rebound * physics2.rebound);
    const impulse = ((1 + rebound) * vn) / inverseMassSum;

    const tangentImpulse = (2 * vn / inverseMassSum) * PHYSICS_TUNING.CHARACTER_TANGENT_DEFLECTION_RATIO *
      (random() < 0.5 ? -1 : 1);
    const impulseX = nx * impulse + ny * tangentImpulse;
    const impulseY = ny * impulse - nx * tangentImpulse;
    if (inverseMass1) {
      c1.vx -= impulseX * inverseMass1 / firstScale;
      c1.vy -= impulseY * inverseMass1 / firstScale;
    }
    if (inverseMass2) {
      c2.vx += impulseX * inverseMass2 / secondScale;
      c2.vy += impulseY * inverseMass2 / secondScale;
    }

    if (inverseMass1 && inverseMass2 && c1HasInertia && !c2HasInertia) {
      c1.vx = c1VelocityBefore.vx * PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION + c1.vx * (1 - PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION);
      c1.vy = c1VelocityBefore.vy * PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION + c1.vy * (1 - PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION);
    } else if (inverseMass1 && inverseMass2 && c2HasInertia && !c1HasInertia) {
      c2.vx = c2VelocityBefore.vx * PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION + c2.vx * (1 - PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION);
      c2.vy = c2VelocityBefore.vy * PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION + c2.vy * (1 - PHYSICS_TUNING.INERTIA_VELOCITY_PRESERVATION);
    }

    // 속도가 지나치게 떨어지는 것을 방지 (볼게임의 흥미 유지를 위해 최소 속도 보정)
    if (inverseMass1 && !c1HasInertia) limitMinSpeed(c1);
    if (inverseMass2 && !c2HasInertia) limitMinSpeed(c2);

    if (c1Before && c2Before) {
      const c1After = getVelocityDebug(c1);
      const c2After = getVelocityDebug(c2);
      console.log(`💥 [캐릭터 충돌] ${c1.name} | 속도 ${c1Before.speed} → ${c1After.speed}, 각도 ${c1Before.angle}° → ${c1After.angle}° | ${c2.name} | 속도 ${c2Before.speed} → ${c2After.speed}, 각도 ${c2Before.angle}° → ${c2After.angle}°`);
    }

    return { closingSpeed: vn, impulse, normalX: nx, normalY: ny };
  }

  return false;
}

/**
 * 캐릭터의 속도가 너무 빠르거나 너무 느려지지 않도록 속도 제한을 둡니다.
 */
export function limitMinSpeed(char: CharacterState) {
  const currentSpeed = Math.hypot(char.vx, char.vy);
  // 속도 가중치는 캐릭터 속도 스탯(2.2, 1.1 등)에 비례
  const baseDesiredSpeed = 3.5 * char.speed; 
  const minLimit = baseDesiredSpeed * 0.8;
  const maxLimit = baseDesiredSpeed * getBaseCharacterPhysics(char).maxSpeedRatio;

  if (currentSpeed < minLimit) {
    // 최소 속도 보장
    const ratio = minLimit / (currentSpeed || 1);
    char.vx *= ratio;
    char.vy *= ratio;
  } else if (currentSpeed > maxLimit) {
    // 최대 속도 제어
    const ratio = maxLimit / currentSpeed;
    char.vx *= ratio;
    char.vy *= ratio;
  }
}


// Relax toward cruise speed without redirecting the ball or restarting a stopped fighter.
export function recoverFlightSpeed(char: CharacterState, dt: number) {
  if (char.skillActive || char.isStunned || char.isConfused || char.knockbackInertiaLeft) return;
  const { recovery } = getBaseCharacterPhysics(char);
  const speed = Math.hypot(char.vx, char.vy);
  if (!recovery || speed === 0) return;
  const cruise = 3.5 * char.speed;
  const ratio = (cruise + (speed - cruise) * Math.exp(-recovery * dt)) / speed;
  char.vx *= ratio;
  char.vy *= ratio;
}
