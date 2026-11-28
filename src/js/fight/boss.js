import '../../styles/bug-boss.css';
import bugBossSrc from '../../assets/sprites/bug_boss.png';
import bugBossHit1Src from '../../assets/sprites/bug_boss_hit1.png';
import bugBossHit2Src from '../../assets/sprites/bug_boss_hit2.png';
import bugBossHit3Src from '../../assets/sprites/bug_boss_hit3.png';
import bugBossMissSrc from '../../assets/sprites/bug_boss_miss.png';
import { $ } from '../dom.js';
import { dust } from '../flashy.js';
import { shake } from '../effects.js';
import { GROUND } from './constants.js';
import { pick, rand, toStageY } from './util.js';

/*
 * Co-op boss mode (key T): a giant bug sits in the middle of the arena and both players attack
 * it. Every attack that would hit the opponent hits the boss instead; each hit takes a little of
 * its health. The boss doesn't fight back, but it won't sit still either: it sways left and right,
 * hops now and then, and dodges some attacks (BOSS_DODGE_CHANCE, see landHit in fight.js).
 */

export const BOSS_MAX_HEALTH = 500; // a floppy takes 8–12, so each hit is a sliver of the bar
export const BOSS_TIME = 90; // s to squash it before it ships to production
export const BOSS_X = 480; // centre of the stage
const BOSS_WIDTH = 300; // px, sprite width on the stage (578 × 432 source)
const BOSS_HALF_WIDTH = 110; // hurtbox half width (the legs stick out further)
const BOSS_HEIGHT = 190; // hurtbox height above the ground
/** Fighters keep this far from the boss's centre, one on each side. */
export const BOSS_GAP = BOSS_HALF_WIDTH + 40;
export const BOSS_DANGER = 25; // % of health: the boss gets angry
export const BOSS_COLOR = '#ff3b1f';
export const BOSS_DODGE_CHANCE = 0.3; // share of attacks the bug dodges

// Movement
const SWAY = 40; // px either side of BOSS_X
const SWAY_SPEED = 1.6; // rad/s
const JUMP_SPEED = 430; // px/s take-off (≈ 60 px high)
const DODGE_HOP = 260; // px/s take-off of the little hop when dodging
const GRAVITY = 1500; // px/s²
const JUMP_EVERY = [2.5, 5]; // s between hops
const ANGRY_JUMP_EVERY = [1.2, 2.5];
const ANGRY_SPEEDUP = 1.8; // sway speed multiplier when angry
const DODGE_SPEED = 420; // px/s sidestep away from the attacker
const DODGE_DRAG = 8; // 1/s, how fast the sidestep slows down
const DODGE_RETURN = 3; // 1/s, how fast the boss drifts back onto its sway path

// Sprite poses (ms of real time before going back to the idle sprite)
const HIT_SPRITES = [bugBossHit1Src, bugBossHit2Src, bugBossHit3Src];
const HIT_POSE_MS = 350;
const MISS_POSE_MS = 500;

// Preload the pose sprites so the first swap doesn't flicker.
for (const src of [...HIT_SPRITES, bugBossMissSrc]) new Image().src = src;

let el = null;
let poseTimer = 0;

/** The boss element in the world layer, created on first use. */
function bossEl() {
  if (!el) {
    el = document.createElement('div');
    el.id = 'bug-boss';
    el.style.left = BOSS_X + 'px';
    el.style.bottom = GROUND + 'px';
    el.style.width = BOSS_WIDTH + 'px';
    el.style.marginLeft = -BOSS_WIDTH / 2 + 'px';
    const img = document.createElement('img');
    img.src = bugBossSrc;
    img.alt = '';
    el.appendChild(img);
    $('#fx').before(el);
  }
  return el;
}

/** Show `src` on the boss; after `ms` (if given) go back to the idle sprite. */
function showSprite(src, ms) {
  const img = bossEl().firstChild;
  clearTimeout(poseTimer);
  img.src = src;
  if (ms) poseTimer = setTimeout(() => (img.src = bugBossSrc), ms);
}

/**
 * Fresh boss state. It doubles as the attack target: it has what floppies, swarms and specials
 * read from a defender (x, y, health, guard, hurtbox), plus `isBoss` so landHit can tell.
 */
export function newBoss() {
  return {
    isBoss: true,
    x: BOSS_X,
    y: 0,
    vy: 0,
    dir: 0,
    health: BOSS_MAX_HEALTH,
    guard: null,
    halfWidth: BOSS_HALF_WIDTH,
    height: BOSS_HEIGHT,
    el: bossEl(),
    hitsBy: [0, 0], // hits landed per player, for the result screen
    swayPhase: 0, // rad, drives the left/right sway
    jumpIn: rand(...JUMP_EVERY), // s until the next hop
    dodgeX: 0, // px off the sway path after a dodge
    dodgeV: 0, // px/s
  };
}

const percent = (boss) => Math.ceil((boss.health / BOSS_MAX_HEALTH) * 100);
const isAngry = (boss) => boss.health > 0 && percent(boss) <= BOSS_DANGER;

/**
 * Move the boss: sway, hops and dodge sidesteps. `active` is false outside the fight phase:
 * the boss then stops swaying and hopping, but still lands and settles from a dodge.
 */
export function updateBoss(boss, dt, active) {
  if (active && boss.health > 0) {
    const angry = isAngry(boss);
    boss.swayPhase += dt * SWAY_SPEED * (angry ? ANGRY_SPEEDUP : 1);
    boss.jumpIn -= dt;
    if (boss.jumpIn <= 0 && boss.y === 0) {
      boss.vy = JUMP_SPEED;
      boss.jumpIn = rand(...(angry ? ANGRY_JUMP_EVERY : JUMP_EVERY));
    }
  }

  boss.dodgeX += boss.dodgeV * dt;
  boss.dodgeV *= Math.exp(-DODGE_DRAG * dt);
  boss.dodgeX *= Math.exp(-DODGE_RETURN * dt);
  boss.x = BOSS_X + Math.sin(boss.swayPhase) * SWAY + boss.dodgeX;

  if (boss.y > 0 || boss.vy > 0) {
    boss.vy -= GRAVITY * dt;
    boss.y = Math.max(0, boss.y + boss.vy * dt);
    if (boss.y === 0) {
      boss.vy = 0;
      dust(boss.x, toStageY(0), 1.4);
      shake(0.5);
    }
  }
}

/** Place the boss element at its current position (called every frame). */
export function placeBoss(boss) {
  const node = bossEl();
  node.style.left = boss.x + 'px';
  node.style.bottom = GROUND + boss.y + 'px';
  // The ground shadow stays on the ground and shrinks while the boss is in the air.
  node.style.setProperty('--lift', boss.y + 'px');
  node.style.setProperty('--shadow-scale', Math.max(0.5, 1 - boss.y / 150).toFixed(3));
}

/** Show or hide the boss and its health bar, and refresh both. `boss` is null outside boss mode. */
export function renderBoss(boss) {
  const on = !!boss;
  bossEl().classList.toggle('on', on);
  $('#boss-hud').classList.toggle('on', on);
  $('#game').classList.toggle('boss-mode', on);
  if (!boss) {
    bossEl().classList.remove('hit', 'angry', 'defeated', 'escaped', 'dodge');
    showSprite(bugBossSrc);
    return;
  }
  placeBoss(boss);
  const value = percent(boss);
  $('#boss-health-fill').style.width = value + '%';
  $('#boss-health-ghost').style.width = value + '%';
  $('#boss-health-label').textContent = value + '%';
  const angry = isAngry(boss);
  bossEl().classList.toggle('angry', angry);
  $('#boss-hud').classList.toggle('danger', angry);
}

/** Restart `className`'s CSS animation on the boss for `ms`. */
function replayClass(className, ms) {
  const node = bossEl();
  node.classList.remove(className);
  void node.offsetWidth;
  node.classList.add(className);
  setTimeout(() => node.classList.remove(className), ms);
}

/** The boss takes a hit: flash and show one of the hurt sprites. */
export function flashBoss() {
  bossEl().classList.remove('dodge');
  replayClass('hit', 300);
  showSprite(pick(HIT_SPRITES), HIT_POSE_MS);
}

/** The boss dodges an attack coming from `fromX`: sidestep away from it with a little hop. */
export function dodgeBoss(boss, fromX) {
  boss.dodgeV = (boss.x >= fromX ? 1 : -1) * DODGE_SPEED;
  if (boss.y === 0) boss.vy = DODGE_HOP;
  replayClass('dodge', MISS_POSE_MS);
  showSprite(bugBossMissSrc, MISS_POSE_MS);
}

/** End of the fight: 'defeated' (squashed) or 'escaped' (time ran out, it flies away). */
export function setBossOutcome(outcome) {
  bossEl().classList.add(outcome);
  showSprite(outcome === 'defeated' ? bugBossHit3Src : bugBossMissSrc);
}
