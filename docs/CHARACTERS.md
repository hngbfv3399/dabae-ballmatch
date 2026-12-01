# Character Reference Map (AI Harness Document)

This document maps character-specific file paths and `#region` maps to allow AI agents to read only the required line ranges, reducing token usage significantly.

See [전체 캐릭터 상성표](MATCHUPS.md) for offensive damage types and each fighter's damage taken percentages.

## How to use this Map
1. Do NOT read the entire character file.
2. Check the character's map table below.
3. Locate the starting `#region` for the part you need to modify.
4. Call `view_file` specifying only the specific line numbers/regions.

---

## 1. Chanhwi (chanhwi)
- **File**: `src/characters/chanhwi/normal.ts`
- **Role**: Nuker | **Tier**: S
- **Region Map**:
  - `CONSTANTS`: Max HP, timing durations (17.4s), quotes, scale multiplier, blast ranges.
  - `CONFIG`: Config fields (tier, role, color).
  - `SKILL_TRIGGER`: Initial teleport setup.
  - `UPDATE`: Slide -> Cast -> Blast phase ticks.
  - `DAMAGE`: 97% incoming damage reduction.
  - `RENDER`: Screen shake, overlay dark, text rendering, portal lines.

## 2. Su (su)
- **File**: `src/characters/su/normal.ts`
- **Role**: Sniper | **Tier**: C
- **Region Map**:
  - `TYPES`: LaserTrail interface.
  - `CONSTANTS`: Invisibility duration, body parts roll multipliers.
  - `HELPERS`: Rising sound synthesis.
  - `CONFIG`: Config fields.
  - `SKILL_TRIGGER`: Target closest, roll body part, deal headshot.
  - `UPDATE`: Invisibility timer, trail decays, stun timer.
  - `DAMAGE`: Zero damage on invisible state.
  - `RENDER`: Draw laser trails, semi-transparency alpha, isTargetable check.

## 3. Jiho (jiho)
- **File**: `src/characters/jiho/normal.ts`
- **Role**: Specialist | **Tier**: A
- **Region Map**:
  - `CONSTANTS`: Cooldown (5s), Compile success rate (65%), bug chance (40%).
  - `CONFIG`: Config fields.
  - `BASIC_ATTACK`: Roll bug debuff, crash stun and splash.
  - `SKILL_TRIGGER`: Start 2.0s typing channeling.
  - `UPDATE`: Ticks, succeed compile, heal and buff speeds.
  - `DAMAGE`: 2.2x outgoing damage multiplier hook.
  - `RENDER`: Draw typing bar, green aura pre-render, stun stars.

## 4. Doyun (doyun)
- **File**: `src/characters/doyun/normal.ts`
- **Role**: Guardian | **Tier**: C
- **Region Map**:
  - `CONSTANTS`: Cooldown (5s), Shield absorption (6), scale multiplier.
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Leap scale, target tracking.
  - `UPDATE`: Homing velocities, landing timeouts.
  - `COLLISION`: Explode on collision contact.
  - `DAMAGE`: Shield absorption hook.
  - `RENDER`: Blue shield circle.
  - `HELPERS`: `executeDunkSlam` logic.

## 5. Juju (juju)
- **File**: `src/characters/juju/normal.ts`
- **Role**: Disabler | **Tier**: S
- **Region Map**:
  - `TYPES`: SwapPortalEffect interface.
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Black hole coordinate set, grant immunity.
  - `UPDATE`: Pull enemies, stun refresh, collapse visual triggers.
  - `DAMAGE`: Immunity checks, Emergency Swap passive trigger.
  - `RENDER`: Swirl black hole cores, portal circles, grid lines.

## 6. Seyeon (seyeon)
- **File**: `src/characters/seyeon/normal.ts`
- **Role**: Guardian | **Tier**: S
- **Region Map**:
  - `TYPES`: SeyeonState interface.
  - `CONSTANTS`: Base dance damage per second (6) and damage matchup percentages.
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Dance triggers, speed increase, immunity set.
  - `UPDATE`: Love ticks, pull enemies inside radius, reset charmed.
  - `DAMAGE`: Block damage from targets charmed by this caster. Incoming damage rises 50% if Seyeon herself is charmed.
  - `RENDER`: Gradient pink aura, heart head decorations.

## 7. Chanik (chanik)
- **File**: `src/characters/chanik/normal.ts`
- **Role**: Nuker | **Tier**: A
- **Region Map**:
  - `TYPES`: Projectile, ArtilleryStrike interfaces.
  - `CONSTANTS`: Warning and bombardment durations.
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Queue active strike alert.
  - `UPDATE`: Enemy slow ticks, spawn falling shells, knockback damage.
  - `DEATH`: Clear the caster’s salvo and projectiles. The alert slows enemies through a movement hook.
  - `RENDER`: Warning overlays, siren borders, missile lines.

## 8. Eunsu (eunsu)
- **File**: `src/characters/eunsu/normal.ts`
- **Role**: Summoner | **Tier**: A
- **Region Map**:
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Spawn a clone with a unique ID within the match.
  - `COLLISION`: Passive 25% double slap and stun.
  - `UPDATE`: Idle particles.
  - `DEATH`: Kill all active clones.
  - `RENDER`: Glow rings.

## 9. Dongjun (dongjun)
- **File**: `src/characters/dongjun/normal.ts`
- **Role**: Specialist | **Tier**: B
- **Region Map**:
  - `TYPES`: DongjunState interface.
  - `CONSTANTS`: Cooldown (5s), Discharge chances (3%).
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Lock promotion reroll, active speed.
  - `UPDATE`: Cooldown timers, quote timers.
  - `RENDER`: Draw rank badge names.
  - `HELPERS`: `promoteDongjun`, `getRankStats`.

## 10. Myeongseok (myeongseok)
- **File**: `src/characters/myeongseok/normal.ts`
- **Role**: Juggernaut | **Tier**: B
- **Region Map**:
  - `TYPES`: BowlingBall, MyeongseokState.
  - `CONSTANTS`: Cooldown (5s), projectile speed, size, and damage.
  - `CONFIG`: Config description.
  - `SKILL_TRIGGER`: Shoot bowling ball.
  - `UPDATE`: Physical updates, wall bounces (+4), enemy strikes (+6).
  - `BASIC_ATTACK`: Throw a single-hit bowling ball with a 22px radius.
  - `RENDER`: Draw bowling balls and holes.

## 11. Mongshil (mongshil)
- **File**: `src/characters/mongshil/normal.ts`
- **Role**: Specialist | **Tier**: B
- **Region Map**:
  - `TYPES`: Toxic bottle, residue, and scissor stack state.
  - `CONSTANTS`: Scissor stack duration, attack interval reduction, and residue tuning.
  - `SKILL_TRIGGER`: Throw toxic material at the nearest enemy.
  - `UPDATE`: Move bottles, create residues on impact, and resolve effects.
  - `BASIC_ATTACK`: Hit enemies whose circles touch the forward fan and roll one critical per swing. Build a stack if any damage lands.
  - `RENDER`: Draw the fan-shaped scissor swing and residue zones.

## 12. Jiwoo (jiwoo)
- **File**: `src/characters/jiwoo/normal.ts`
- **Role**: Disabler | **Tier**: A
- **Region Map**:
  - `TYPES`: One-time passive, return point, and attacker memory state.
  - `CONSTANTS`: Vanity duration, recovery, return damage, and confusion tuning.
  - `SKILL_TRIGGER`: Store the return point and become a phantom.
  - `UPDATE`: Return, damage, confuse, teleport a recent attacker, and expire fracture marks.
  - `BASIC_ATTACK`: Detonate a reality-fracture mark.
  - `DAMAGE`: Active damage and crowd-control reflection. Reflected damage cannot be reflected again.
  - `RENDER`: Phantom transparency and return effects.

## 13. Junseok (junseok)
- **File**: `src/characters/junseok/normal.ts`
- **Role**: Specialist | **Tier**: A
- **Region Map**:
  - `TYPES`: Operation-data stack and delayed block-point state.
  - `CONSTANTS`: Base/enhanced blast, prediction, knockback, and slow tuning.
  - `HELPERS`: Enemy filtering and nearest-target selection.
  - `CONFIG`: Character stats and skill copy.
  - `SKILL_TRIGGER`: Predict target path and queue two or three block points.
  - `UPDATE`: Resolve wall-aware delayed blasts, knockback, and caster-owned slow timers.
  - `BASIC_ATTACK`: Build operation data from basic hits.
  - `COLLISION`: Reserved no-op hook.
  - `DAMAGE`: Standard incoming damage hook.
  - `DEATH`: Clear queued block points.
  - `RENDER`: Draw operation-data ring and predicted blast telegraphs.

## 14. Gaeun (gaeun)
- **File**: `src/characters/gaeun/normal.ts`
- **Role**: Speedster
- **Region Map**:
  - `CONSTANTS`: Leap duration, height, and landing damage.
  - `HELPERS`: Keep the landing point inside the arena and clear the leap state.
  - `SKILL_TRIGGER`: Lock onto the nearest enemy and take off.
  - `UPDATE`: Follow the chosen enemy through the leap and deal landing damage.
  - `DAMAGE`: Block damage through the landing hit.
  - `RENDER`: Draw the ground shadow, landing marker, and airborne status.

## 15. Yunji (yunji)
- **File**: `src/characters/yunji/normal.ts`
- **Role**: Nuker
- **Region Map**:
  - `CONSTANTS`: Immunity duration, contact interval, and speed per wall bounce.
  - `UPDATE`: Detonate accumulated damage, expire immunity, and calculate the movement bonus.
  - `COLLISION`: Stack speed and charge up to 20 on wall bounces and record current charge × attack power on enemy contact.
  - `DAMAGE`: Block incoming damage while the skill is active.
  - `RENDER`: Draw the crescent ring and each target's mark count and stored damage.

## 16. Seunghwan (seunghwan)
- **File**: `src/characters/seunghwan/normal.ts`
- **Role**: Disabler
- **Region Map**:
  - `CONSTANTS`: Grab reach, cage clearance, duration, and hit cadence.
  - `HELPERS`: Anchor the cage at the caster and calculate the target's pull path.
  - `SKILL_TRIGGER`: Open the cage and grab the nearest enemy in range.
  - `UPDATE`: Pull the target in, deliver timed hits, and release the target immediately on applied crowd control.
  - `DEATH`: Release the target when the caster dies.
  - `RENDER`: Draw the octagonal cage, its corner posts, and the combo timer.

## 17. Hyeonkun (hyeonkun)
- **File**: `src/characters/hyeonkun/normal.ts`
- **Role**: Specialist
- **Region Map**:
  - `CONSTANTS`: Ashtray range (230px), speed, lifetime, and critical hit and smoke tuning.
  - `HELPERS`: Create and clear the CSS smoke layer.
  - `SKILL_TRIGGER`: Place smoke around an enemy.
  - `UPDATE`: Track locked targets, resolve ashtray hits and criticals, and update smoke.
  - `BASIC_ATTACK`: Launch an ashtray that tracks the selected target.
  - `RENDER`: Draw the ashtray and smoke boundary.

## 18. Yoji (yoji)
- **File**: `src/characters/yoji/normal.ts`
- **Role**: Disabler
- **Matchups**: [요지 상성표](YOJI_MATCHUPS.md)
- **Region Map**:
  - `TYPES`: Captured fighter, scheduled damage, and speech bubble state.
  - `CONSTANTS`: Cooldown, capture chance, damage interval, and purity by fighter.
  - `HELPERS`: Compute matchup damage and pin, release, or repel a fighter.
  - `CONFIG`: Baseline stats and skill descriptions.
  - `SKILL_TRIGGER`: Hold the full charge for the next eligible contact.
  - `UPDATE`: Apply each damage tick and roll to extend the hold until it expires or the target escapes.
  - `COLLISION`: Roll once to capture or repel, then start cooldown again.
  - `DEATH`: Release the captured fighter.
  - `RENDER`: Draw the whisper and the shrinking capture ring.
