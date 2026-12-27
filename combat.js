const W = 760;
const H = 340;
const FLOOR_Y = 232;
const HOME_X_A = 165;
const HOME_X_B = W - 165;

// Combat constants
const MAX_TURNS = 500;
const CRIT_MULT = 2;
const BLOCK_MULT = 0.3;          // 70% damage reduction
const BLEED_BUILDUP = 40;
const BLEED_DECAY_PER_SEC = 5;
const BLEED_BURST_PCT = 0.10;    // 10% max HP on proc
const BLEED_DURATION = 3.0;      // seconds
const BLEED_TICK_INTERVAL = 0.25;
const BLEED_DOT_PCT = 0.0025;    // 0.25% max HP every 0.25s = 1%/s
const EPS = 1e-5;

// Strict 30 FPS render & animation constants
const TARGET_FPS = 30;
const FRAME_INTERVAL = 1000 / TARGET_FPS;
const JUMP_DURATION = 0.62;
const IMPACT_PROGRESS = 0.40;
const MAX_PARTICLES = 40;

let getPlayerStatsFn = () => ({ atk: 5, def: 2, mag: 0 });
let overlayEl = null;
let canvas = null;
let ctx2d = null;
let toolRegistered = false;

let sim = null;
let simRng = null;
let lastSeed = null;
let lastConfig = null;

// Visual-only state
let activeAction = null;
let particles = [];
let floatingTexts = [];
let shakeTime = 0;
let shakePower = 0;
let paused = false;
let rafId = null;
let lastFrameTime = 0;
let fpsFrames = 0;
let fpsTime = 0;

const $ = (id) => document.getElementById(id);

function fmt(n) {
    return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

function clampNum(val, fallback, min, max) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function createRng(seed) {
    let s = seed >>> 0;
    return () => {
        s = (s + 0x6D2B79F5) >>> 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function readConfig() {
    const readSide = (side, homeX, color) => ({
        side,
        name: $(`stc-name${side}`).value.trim().slice(0, 24) || `Fighter ${side}`,
        shape: $(`stc-shape${side}`).value === 'square' ? 'square' : 'circle',
        maxHp: clampNum($(`stc-hp${side}`).value, 200, 1, 1000000),
        atk: clampNum($(`stc-atk${side}`).value, 10, 1, 1000000),
        crit: clampNum($(`stc-crit${side}`).value, 0, 0, 100) / 100,
        atkSpeed: clampNum($(`stc-aspd${side}`).value, 1, 0.2, 10),
        bleedChance: clampNum($(`stc-bleed${side}`).value, 0, 0, 100) / 100,
        bleedResist: clampNum($(`stc-resist${side}`).value, 0, 0, 100) / 100,
        blockChance: clampNum($(`stc-block${side}`).value, 0, 0, 100) / 100,
        dodgeChance: clampNum($(`stc-dodge${side}`).value, 0, 0, 100) / 100,
        homeX,
        homeY: FLOOR_Y - 28,
        color,
    });
    return {
        a: readSide('A', HOME_X_A, '#f97316'),
        b: readSide('B', HOME_X_B, '#3b82f6'),
    };
}

function writeConfigToUI(cfg) {
    for (const side of ['A', 'B']) {
        const f = side === 'A' ? cfg.a : cfg.b;
        $(`stc-name${side}`).value = f.name;
        $(`stc-shape${side}`).value = f.shape;
        $(`stc-hp${side}`).value = Math.round(f.maxHp);
        $(`stc-atk${side}`).value = fmt(f.atk);
        $(`stc-crit${side}`).value = fmt(f.crit * 100);
        $(`stc-aspd${side}`).value = fmt(f.atkSpeed);
        $(`stc-bleed${side}`).value = fmt(f.bleedChance * 100);
        $(`stc-resist${side}`).value = fmt(f.bleedResist * 100);
        $(`stc-block${side}`).value = fmt(f.blockChance * 100);
        $(`stc-dodge${side}`).value = fmt(f.dodgeChance * 100);
    }
}

function buildFighter(cfg, startTime) {
    return {
        ...cfg,
        hp: cfg.maxHp,
        x: cfg.homeX,
        y: cfg.homeY,
        r: 28,
        scaleX: 1,
        scaleY: 1,
        angle: 0,
        startTime,
        scheduledCount: 0,
        nextTime: startTime,
        hitFlash: 0,
        hitColor: '#ffffff',
        recoilX: 0,
        dodgeOffset: 0,
        bleedBuildup: 0,
        bleedTimer: 0,
        bleedTickAccum: 0,
        bleedProcs: 0,
        bleedsInflicted: 0,
        crits: 0,
        blocks: 0,
        dodges: 0,
        alive: true,
    };
}

function resetFighterVisuals(f) {
    f.x = f.homeX;
    f.y = f.homeY;
    f.angle = 0;
    f.scaleX = 1;
    f.scaleY = 1;
    f.recoilX = 0;
    f.dodgeOffset = 0;
    f.hitFlash = 0;
}

function initFight(seed, config, startRunning, updateDom = true) {
    lastSeed = seed >>> 0;
    lastConfig = { a: { ...config.a }, b: { ...config.b } };
    simRng = createRng(lastSeed);

    sim = {
        a: buildFighter(lastConfig.a, 0),
        b: buildFighter(lastConfig.b, 1 / lastConfig.b.atkSpeed),
        elapsed: 0,
        turns: 0,
        lastAttacker: null,
        streak: 0,
        running: startRunning,
        finished: false,
        winner: null,
        logs: [],
    };

    if (!updateDom) return;

    activeAction = null;
    particles = [];
    floatingTexts = [];
    shakeTime = 0;
    shakePower = 0;
    paused = false;

    $('stc-btnPause').textContent = 'Pause';
    $('stc-btnReplay').disabled = false;
    $('stc-seed').textContent = `Seed: ${lastSeed}`;
    $('stc-log').innerHTML = '';
    $('stc-banner').textContent = startRunning
        ? `${sim.a.name} vs ${sim.b.name} — FIGHT!`
        : 'Click New Fight or Skip Battle!';

    updateHUD();
    draw();

    if (startRunning) {
        beginNextTurn(true);
        startLoop();
    }
}

function pickAttacker() {
    const { a, b, lastAttacker, streak } = sim;
    if (Math.abs(a.nextTime - b.nextTime) < EPS) {
        if (Math.abs(a.atkSpeed - b.atkSpeed) < EPS) {
            return lastAttacker === 'A' ? b : a;
        }
        const faster = a.atkSpeed > b.atkSpeed ? a : b;
        const slower = faster === a ? b : a;
        const ratio = Math.max(1, Math.round(faster.atkSpeed / slower.atkSpeed));
        if (lastAttacker === faster.side && streak < ratio) return faster;
        if (lastAttacker !== faster.side) return faster;
        return slower;
    }
    return a.nextTime < b.nextTime ? a : b;
}

function hasPendingEffects() {
    return particles.length > 0 || floatingTexts.length > 0 || shakeTime > 0;
}

function shouldKeepLooping() {
    if (paused || !overlayEl?.classList.contains('open')) return false;
    return Boolean(sim && (sim.running || hasPendingEffects()));
}

function startLoop() {
    if (!rafId && shouldKeepLooping()) {
        lastFrameTime = 0;
        fpsFrames = 0;
        fpsTime = 0;
        rafId = requestAnimationFrame(loop);
    }
}

function spawnParticles(x, y, color, count, speed) {
    for (let i = 0; i < count && particles.length < MAX_PARTICLES; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = (0.35 + Math.random() * 0.85) * speed;
        particles.push({
            x, y,
            vx: Math.cos(a) * s,
            vy: Math.sin(a) * s - 35,
            life: 0.35 + Math.random() * 0.25,
            maxLife: 0.6,
            size: 3 + Math.random() * 3,
            color,
        });
    }
}

function spawnText(x, y, text, color, big = false) {
    floatingTexts.push({
        x: x + (Math.random() - 0.5) * 14,
        y,
        vy: big ? -85 : -62,
        text,
        color,
        big,
        life: 0.85,
        maxLife: 0.85,
    });
}

function appendLogLine(text, cls) {
    const logEl = $('stc-log');
    if (!logEl) return;
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    logEl.appendChild(div);
    logEl.scrollTop = logEl.scrollHeight;
}

function renderAllLogs() {
    const logEl = $('stc-log');
    if (!logEl) return;
    const frag = document.createDocumentFragment();
    for (const entry of sim.logs) {
        const div = document.createElement('div');
        if (entry.cls) div.className = entry.cls;
        div.textContent = entry.text;
        frag.appendChild(div);
    }
    logEl.innerHTML = '';
    logEl.appendChild(frag);
    logEl.scrollTop = logEl.scrollHeight;
}

function pushLog(text, cls, withVisuals) {
    sim.logs.push({ text, cls });
    if (withVisuals) appendLogLine(text, cls);
}

function updateHUD() {
    if (!sim || !overlayEl) return;
    $('stc-hudNameA').textContent = sim.a.name;
    $('stc-hudNameB').textContent = sim.b.name;
    $('stc-hudHpA').textContent = `${Math.ceil(sim.a.hp)}/${Math.ceil(sim.a.maxHp)}`;
    $('stc-hudHpB').textContent = `${Math.ceil(sim.b.hp)}/${Math.ceil(sim.b.maxHp)}`;
    $('stc-hudBarA').style.width = `${Math.max(0, (sim.a.hp / sim.a.maxHp) * 100)}%`;
    $('stc-hudBarB').style.width = `${Math.max(0, (sim.b.hp / sim.b.maxHp) * 100)}%`;
}

function finishIfDefeated(defender, attacker, withVisuals, updateBanner = true) {
    if (!sim.running || sim.finished || defender.hp > 0) return;

    defender.alive = false;
    sim.running = false;
    sim.finished = true;
    sim.winner = attacker;

    const winMsg =
        `${attacker.name} WINS in ${sim.elapsed.toFixed(2)}s! ` +
        `(Crits: ${sim.a.crits}/${sim.b.crits} | ` +
        `Bleeds: ${sim.a.bleedsInflicted}/${sim.b.bleedsInflicted} | ` +
        `Blocks: ${sim.a.blocks}/${sim.b.blocks} | ` +
        `Dodges: ${sim.a.dodges}/${sim.b.dodges})`;

    pushLog(winMsg, 'stc-log-win', withVisuals);
    if (updateBanner && $('stc-banner')) {
        $('stc-banner').textContent = winMsg;
    }

    if (withVisuals) {
        spawnParticles(defender.x, defender.y, defender.color, 28, 250);
        shakeTime = 0.26;
        shakePower = 8;
    }
}

function advanceTimeTo(targetTime, withVisuals, updateBanner = true) {
    if (targetTime <= sim.elapsed) return;

    while (sim.elapsed < targetTime - EPS && sim.running && !sim.finished) {
        let nextEventTime = targetTime;
        for (const f of [sim.a, sim.b]) {
            if (f.alive && f.bleedTimer > 0) {
                const timeToNextTick = BLEED_TICK_INTERVAL - f.bleedTickAccum;
                const tickTime = sim.elapsed + Math.max(EPS, timeToNextTick);
                if (tickTime < nextEventTime && tickTime <= sim.elapsed + f.bleedTimer + EPS) {
                    nextEventTime = tickTime;
                }
            }
        }

        const dt = Math.max(0, nextEventTime - sim.elapsed);
        if (dt <= 0) break;
        sim.elapsed = nextEventTime;

        for (const f of [sim.a, sim.b]) {
            if (!f.alive) continue;
            if (f.bleedBuildup > 0) {
                f.bleedBuildup = Math.max(0, f.bleedBuildup - BLEED_DECAY_PER_SEC * dt);
            }
            if (f.bleedTimer > 0) {
                const activeDt = Math.min(dt, f.bleedTimer);
                f.bleedTimer = Math.max(0, f.bleedTimer - dt);
                f.bleedTickAccum += activeDt;
            }
        }

        for (const f of [sim.a, sim.b]) {
            if (!sim.running || sim.finished || !f.alive) break;
            if (f.bleedTickAccum >= BLEED_TICK_INTERVAL - EPS) {
                f.bleedTickAccum = Math.max(0, f.bleedTickAccum - BLEED_TICK_INTERVAL);
                if (f.bleedTimer <= 0) f.bleedTickAccum = 0;

                const dotDmg = f.maxHp * BLEED_DOT_PCT;
                f.hp = Math.max(0, f.hp - dotDmg);
                f.hitFlash = 0.08;
                f.hitColor = '#fb7185';

                const opp = f === sim.a ? sim.b : sim.a;
                pushLog(
                    `[${sim.elapsed.toFixed(2)}s] ${f.name} bleeds for ${fmt(dotDmg)} → HP: ${Math.ceil(f.hp)}`,
                    'stc-log-bleed',
                    withVisuals
                );
                if (withVisuals) {
                    spawnParticles(f.x, f.y, '#fb7185', 4, 100);
                    spawnText(f.x, f.y - f.r - 18, `-${fmt(dotDmg)}`, '#fb7185', false);
                }
                finishIfDefeated(f, opp, withVisuals, updateBanner);
            }
        }
    }
    if (sim.running && !sim.finished) {
        sim.elapsed = Math.max(sim.elapsed, targetTime);
    }
}

function tryInflictBleed(attacker, defender, withVisuals) {
    if (attacker.bleedChance <= 0 || defender.hp <= 0 || !sim.running) return;
    if (simRng() >= attacker.bleedChance) return;

    const buildupGain = BLEED_BUILDUP * (1 - defender.bleedResist);
    if (buildupGain <= 0) return;

    defender.bleedBuildup = Math.min(100, defender.bleedBuildup + buildupGain);

    if (defender.bleedBuildup >= 100) {
        defender.bleedBuildup = 0;
        defender.bleedProcs++;
        attacker.bleedsInflicted++;
        defender.bleedTimer = BLEED_DURATION;
        defender.bleedTickAccum = 0;

        const burst = defender.maxHp * BLEED_BURST_PCT;
        defender.hp = Math.max(0, defender.hp - burst);
        defender.hitFlash = 0.18;
        defender.hitColor = '#f43f5e';

        pushLog(
            `[${sim.elapsed.toFixed(2)}s] BLEED! ${defender.name} bursts for ${fmt(burst)} & bleeds ${BLEED_DURATION}s → HP: ${Math.ceil(defender.hp)}`,
            'stc-log-bleed',
            withVisuals
        );

        if (withVisuals) {
            spawnParticles(defender.x, defender.y, '#f43f5e', 16, 240);
            spawnText(defender.x, defender.y - defender.r - 36, `BLEED! -${fmt(burst)}`, '#fb7185', true);
            shakeTime = Math.max(shakeTime, 0.16);
            shakePower = Math.max(shakePower, 7);
        }
    } else {
        pushLog(
            `[${sim.elapsed.toFixed(2)}s] ${attacker.name} builds BLEED on ${defender.name} (+${Math.round(buildupGain)}%) — ${Math.round(defender.bleedBuildup)}%`,
            'stc-log-bleed',
            withVisuals
        );
        if (withVisuals) {
            spawnParticles(defender.x, defender.y, '#fb7185', 4, 105);
        }
    }
}

function resolveAttack(attacker, defender, withVisuals, updateBanner = true) {
    if (!sim.running || sim.finished) return;

    const dir = attacker.side === 'A' ? 1 : -1;

    if (defender.dodgeChance > 0 && simRng() < defender.dodgeChance) {
        defender.dodges++;
        defender.dodgeOffset = -28;
        pushLog(
            `[${sim.elapsed.toFixed(2)}s] ${defender.name} DODGES ${attacker.name}'s attack!`,
            'stc-log-dodge',
            withVisuals
        );
        if (withVisuals) {
            spawnParticles(defender.x, defender.y, '#67e8f9', 8, 150);
            spawnText(defender.x, defender.y - defender.r - 18, 'DODGE!', '#67e8f9', true);
        }
        if (updateBanner) updateHUD();
        return;
    }

    const isBlock = defender.blockChance > 0 && simRng() < defender.blockChance;
    const isCrit = simRng() < attacker.crit;
    if (isBlock) defender.blocks++;
    if (isCrit) attacker.crits++;

    const rawDmg = isCrit ? attacker.atk * CRIT_MULT : attacker.atk;
    const dmg = isBlock ? rawDmg * BLOCK_MULT : rawDmg;
    const dmgText = fmt(dmg);

    defender.hp = Math.max(0, defender.hp - dmg);
    defender.hitFlash = 0.14;
    defender.hitColor = isBlock ? '#93c5fd' : '#ffffff';
    defender.recoilX = dir * (isCrit ? 22 : isBlock ? 8 : 14);

    const tags = [];
    if (isBlock) tags.push('BLOCK!');
    if (isCrit) tags.push('CRIT!');
    const tagStr = tags.length ? ` (${tags.join(' ')})` : '';
    const logCls = isBlock ? 'stc-log-block' : (isCrit ? 'stc-log-crit' : '');

    pushLog(
        `[${sim.elapsed.toFixed(2)}s] ${attacker.name} hits ${defender.name} for ${dmgText}${tagStr} → HP: ${Math.ceil(defender.hp)}`,
        logCls,
        withVisuals
    );

    if (withVisuals) {
        const hitX = defender.homeX - dir * defender.r;
        const hitY = defender.homeY - 4;
        const hitColor = isBlock ? '#93c5fd' : (isCrit ? '#fbbf24' : '#ffffff');
        const hitLabel = `${isBlock ? 'BLOCK! ' : ''}${isCrit ? 'CRIT! ' : ''}-${dmgText}`;

        spawnParticles(hitX, hitY, hitColor, isCrit ? 12 : 6, isCrit ? 220 : 140);
        spawnText(defender.homeX, defender.homeY - defender.r - 18, hitLabel, hitColor, isCrit || isBlock);
        shakeTime = isCrit ? 0.14 : 0.06;
        shakePower = isCrit ? 6 : (isBlock ? 2 : 3);
    }

    if (defender.hp > 0) {
        tryInflictBleed(attacker, defender, withVisuals);
    }

    finishIfDefeated(defender, attacker, withVisuals, updateBanner);
    if (updateBanner) updateHUD();
}

function beginNextTurn(withVisuals, updateBanner = true) {
    if (!sim.running || sim.finished) return;

    if (sim.turns >= MAX_TURNS) {
        sim.running = false;
        sim.finished = true;
        const msg = `Fight limit reached (${sim.elapsed.toFixed(2)}s) — Draw!`;
        pushLog(msg, 'stc-log-win', withVisuals);
        if (updateBanner && $('stc-banner')) {
            $('stc-banner').textContent = msg;
        }
        return;
    }

    const attacker = pickAttacker();
    const defender = attacker === sim.a ? sim.b : sim.a;

    advanceTimeTo(attacker.nextTime, withVisuals, updateBanner);
    if (!sim.running || sim.finished) {
        if (updateBanner) updateHUD();
        return;
    }

    sim.turns++;
    if (sim.lastAttacker === attacker.side) sim.streak++;
    else { sim.lastAttacker = attacker.side; sim.streak = 1; }

    attacker.scheduledCount++;
    attacker.nextTime = attacker.startTime + attacker.scheduledCount / attacker.atkSpeed;

    if (withVisuals) {
        activeAction = { attacker, defender, progress: 0, hitApplied: false };
    } else {
        resolveAttack(attacker, defender, false, updateBanner);
    }
}

// Instant deterministic fight summary for AI Function Calling
function runHeadlessFight(seed, config) {
    const prevSim = sim;
    const prevRng = simRng;
    const prevSeed = lastSeed;
    const prevConfig = lastConfig;

    initFight(seed, config, true, false);
    while (sim.running && !sim.finished && sim.turns < MAX_TURNS) {
        beginNextTurn(false, false);
    }

    const summary = {
        seed: seed >>> 0,
        winner: sim.winner ? sim.winner.name : 'Draw',
        winnerSide: sim.winner ? sim.winner.side : 'draw',
        durationSec: Number(sim.elapsed.toFixed(2)),
        turns: sim.turns,
        fighterA: {
            name: sim.a.name,
            hpLeft: Math.ceil(sim.a.hp),
            maxHp: Math.ceil(sim.a.maxHp),
            crits: sim.a.crits,
            bleedsInflicted: sim.a.bleedsInflicted,
            blocks: sim.a.blocks,
            dodges: sim.a.dodges,
        },
        fighterB: {
            name: sim.b.name,
            hpLeft: Math.ceil(sim.b.hp),
            maxHp: Math.ceil(sim.b.maxHp),
            crits: sim.b.crits,
            bleedsInflicted: sim.b.bleedsInflicted,
            blocks: sim.b.blocks,
            dodges: sim.b.dodges,
        },
        highlights: sim.logs.slice(-10).map((l) => l.text),
    };

    sim = prevSim;
    simRng = prevRng;
    lastSeed = prevSeed;
    lastConfig = prevConfig;
    return summary;
}

function skipBattle() {
    if (!sim || sim.finished) {
        initFight(Math.floor(Math.random() * 1_000_000_000), readConfig(), false);
        sim.running = true;
    }

    if (activeAction && !activeAction.hitApplied) {
        resolveAttack(activeAction.attacker, activeAction.defender, false);
        activeAction.hitApplied = true;
    }
    activeAction = null;
    resetFighterVisuals(sim.a);
    resetFighterVisuals(sim.b);

    const startMs = performance.now();
    while (sim.running && !sim.finished && sim.turns < MAX_TURNS) {
        beginNextTurn(false);
    }
    const tookMs = (performance.now() - startMs).toFixed(2);

    paused = false;
    $('stc-btnPause').textContent = 'Pause';
    $('stc-banner').textContent += `  [Skipped in ${tookMs} ms]`;

    const loser = sim.a.alive ? sim.b : sim.a;
    if (!loser.alive) {
        spawnParticles(loser.homeX, loser.homeY, loser.color, 26, 250);
    }

    renderAllLogs();
    updateHUD();
    draw();
    startLoop();
}

function updateVisuals(dt) {
    if (shakeTime > 0) shakeTime = Math.max(0, shakeTime - dt);

    for (const f of [sim.a, sim.b]) {
        f.hitFlash = Math.max(0, f.hitFlash - dt);
        f.recoilX *= Math.pow(0.001, dt);
        f.dodgeOffset *= Math.pow(0.002, dt);
        f.scaleX += (1 - f.scaleX) * Math.min(1, dt * 14);
        f.scaleY += (1 - f.scaleY) * Math.min(1, dt * 14);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        if (p.life <= 0) { particles.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
    }

    for (let i = floatingTexts.length - 1; i >= 0; i--) {
        const t = floatingTexts[i];
        t.life -= dt;
        if (t.life <= 0) { floatingTexts.splice(i, 1); continue; }
        t.y += t.vy * dt;
        t.vy *= 0.94;
    }
}

function updateActiveAction(dt) {
    if (!sim.running || paused) return;

    if (!activeAction) {
        beginNextTurn(true);
        return;
    }

    const speed = Number($('stc-speed').value) || 1;
    activeAction.progress += (dt * speed) / JUMP_DURATION;

    const a = activeAction.attacker;
    const d = activeAction.defender;
    const dir = a.side === 'A' ? 1 : -1;
    const strikeX = d.homeX - dir * (a.r + d.r + 4);
    const p = Math.min(1, activeAction.progress);

    if (p < IMPACT_PROGRESS) {
        const t = p / IMPACT_PROGRESS;
        a.x = a.homeX + (strikeX - a.homeX) * t;
        a.y = a.homeY - Math.sin(t * Math.PI) * 76;
        a.angle = dir * Math.sin(t * Math.PI) * 0.25;
        a.scaleX = 1.08;
        a.scaleY = 0.92;
    } else {
        if (!activeAction.hitApplied) {
            activeAction.hitApplied = true;
            a.x = strikeX;
            a.y = a.homeY;
            a.scaleX = 1.2;
            a.scaleY = 0.82;
            resolveAttack(a, d, true);
        }

        const t = (p - IMPACT_PROGRESS) / (1 - IMPACT_PROGRESS);
        a.x = strikeX + (a.homeX - strikeX) * t;
        a.y = a.homeY - Math.sin(t * Math.PI) * 52;
        a.angle = -dir * Math.sin(t * Math.PI) * 0.16;
    }

    if (p >= 1) {
        a.x = a.homeX;
        a.y = a.homeY;
        a.angle = 0;
        activeAction = null;
        if (sim.running && !sim.finished) {
            beginNextTurn(true);
        }
    }
}

function drawFighter(f) {
    if (!f.alive) return;

    const drawX = f.x + f.recoilX + (f.side === 'A' ? f.dodgeOffset : -f.dodgeOffset);
    const drawY = f.y;

    const heightRatio = Math.max(0.45, 1 - (f.homeY - drawY) / 140);
    ctx2d.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx2d.beginPath();
    ctx2d.ellipse(drawX, FLOOR_Y + 4, f.r * heightRatio, 7 * heightRatio, 0, 0, Math.PI * 2);
    ctx2d.fill();

    ctx2d.save();
    ctx2d.translate(drawX, drawY);

    if (f.bleedTimer > 0) {
        ctx2d.strokeStyle = 'rgba(244, 63, 94, 0.9)';
        ctx2d.lineWidth = 4;
        ctx2d.beginPath();
        ctx2d.arc(0, 0, f.r + 10, 0, Math.PI * 2);
        ctx2d.stroke();
    } else if (f.bleedBuildup > 0) {
        ctx2d.strokeStyle = 'rgba(251, 113, 133, 0.78)';
        ctx2d.lineWidth = 3.5;
        ctx2d.beginPath();
        ctx2d.arc(0, 0, f.r + 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (f.bleedBuildup / 100));
        ctx2d.stroke();
    }

    ctx2d.rotate(f.angle);
    ctx2d.scale(f.scaleX, f.scaleY);

    ctx2d.fillStyle = f.hitFlash > 0 ? f.hitColor : f.color;
    ctx2d.strokeStyle = '#ffffff';
    ctx2d.lineWidth = 2.2;

    if (f.shape === 'circle') {
        ctx2d.beginPath();
        ctx2d.arc(0, 0, f.r, 0, Math.PI * 2);
        ctx2d.fill();
        ctx2d.stroke();
    } else {
        const s = f.r * 1.82;
        ctx2d.beginPath();
        ctx2d.roundRect(-s / 2, -s / 2, s, s, 8);
        ctx2d.fill();
        ctx2d.stroke();
    }
    ctx2d.restore();

    const bw = 58;
    const bx = drawX - bw / 2;
    const by = drawY - f.r - 22;
    ctx2d.fillStyle = 'rgba(0, 0, 0, 0.68)';
    ctx2d.fillRect(bx, by, bw, 6);
    ctx2d.fillStyle = f.bleedTimer > 0 ? '#f43f5e' : f.color;
    ctx2d.fillRect(bx, by, bw * Math.max(0, f.hp / f.maxHp), 6);

    ctx2d.fillStyle = '#e2e8f0';
    ctx2d.font = 'bold 12px system-ui, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.fillText(f.name, drawX, by - 6);

    if (f.bleedTimer > 0 || f.bleedBuildup > 0) {
        ctx2d.fillStyle = '#fda4af';
        ctx2d.font = 'bold 11px ui-monospace, monospace';
        ctx2d.fillText(
            f.bleedTimer > 0 ? `BLEED ${f.bleedTimer.toFixed(1)}s` : `BUILDUP ${Math.round(f.bleedBuildup)}%`,
            f.homeX,
            FLOOR_Y + 26
        );
    }
}

function draw() {
    if (!ctx2d || !sim) return;
    ctx2d.save();
    ctx2d.clearRect(0, 0, W, H);

    if (shakeTime > 0) {
        ctx2d.translate(
            (Math.random() - 0.5) * shakePower * 2,
            (Math.random() - 0.5) * shakePower * 2
        );
    }

    ctx2d.fillStyle = 'rgba(15, 23, 42, 0.65)';
    ctx2d.fillRect(0, FLOOR_Y, W, H - FLOOR_Y);
    ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx2d.lineWidth = 2;
    ctx2d.beginPath();
    ctx2d.moveTo(0, FLOOR_Y);
    ctx2d.lineTo(W, FLOOR_Y);
    ctx2d.stroke();

    for (const f of [sim.a, sim.b]) {
        ctx2d.strokeStyle = f.side === 'A' ? 'rgba(249,115,22,0.28)' : 'rgba(59,130,246,0.28)';
        ctx2d.lineWidth = 2;
        ctx2d.beginPath();
        ctx2d.ellipse(f.homeX, FLOOR_Y + 4, 38, 9, 0, 0, Math.PI * 2);
        ctx2d.stroke();
    }

    if (activeAction && activeAction.attacker === sim.a) {
        drawFighter(sim.b);
        drawFighter(sim.a);
    } else {
        drawFighter(sim.a);
        drawFighter(sim.b);
    }

    for (const p of particles) {
        ctx2d.globalAlpha = Math.max(0, p.life / p.maxLife);
        ctx2d.fillStyle = p.color;
        ctx2d.beginPath();
        ctx2d.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx2d.fill();
    }

    ctx2d.textAlign = 'center';
    for (const t of floatingTexts) {
        ctx2d.globalAlpha = Math.max(0, t.life / t.maxLife);
        ctx2d.font = t.big ? 'bold 18px system-ui, sans-serif' : 'bold 14px system-ui, sans-serif';
        ctx2d.fillStyle = '#000';
        ctx2d.fillText(t.text, t.x + 1, t.y + 1);
        ctx2d.fillStyle = t.color;
        ctx2d.fillText(t.text, t.x, t.y);
    }
    ctx2d.globalAlpha = 1;
    ctx2d.restore();
}

function loop(now) {
    if (!shouldKeepLooping()) {
        rafId = null;
        return;
    }

    if (!lastFrameTime) lastFrameTime = now;
    const elapsedMs = now - lastFrameTime;

    if (elapsedMs < FRAME_INTERVAL) {
        rafId = requestAnimationFrame(loop);
        return;
    }

    const rawDt = Math.min(0.08, elapsedMs / 1000);
    lastFrameTime = now - (elapsedMs % FRAME_INTERVAL);

    fpsFrames++;
    fpsTime += rawDt;
    if (fpsTime >= 0.5) {
        $('stc-fps').textContent = `FPS: ${Math.round(fpsFrames / fpsTime)} / ${TARGET_FPS}`;
        fpsFrames = 0;
        fpsTime = 0;
    }

    updateActiveAction(rawDt);
    updateVisuals(rawDt);
    draw();

    rafId = shouldKeepLooping() ? requestAnimationFrame(loop) : null;
}

function syncPlayerStatsToUI() {
    const stats = getPlayerStatsFn();
    $('stc-atkA').value = fmt(Math.max(1, stats.atk || 5));
    // Give DEF a small boost to player Block % (capped at 60%)
    const blockPct = Math.min(60, 10 + Math.floor((stats.def || 0) / 2));
    $('stc-blockA').value = blockPct;
    if (!sim?.running) {
        initFight(lastSeed ?? 123456, readConfig(), false);
    }
}

function createCombatUI() {
    if (document.getElementById('st-combat-overlay')) {
        overlayEl = document.getElementById('st-combat-overlay');
        canvas = $('stc-arena');
        ctx2d = canvas.getContext('2d');
        return;
    }

    overlayEl = document.createElement('div');
    overlayEl.id = 'st-combat-overlay';
    overlayEl.setAttribute('aria-hidden', 'true');
    overlayEl.innerHTML = `
        <div class="stc-panel" role="dialog" aria-modal="true" aria-label="Combat Arena">
            <div class="stc-header">
                <span class="stc-title">Combat Arena (30 FPS)</span>
                <button type="button" class="stc-close" id="stc-close" aria-label="Close combat arena">&times;</button>
            </div>

            <div class="stc-arena-wrap">
                <div class="stc-canvas-box">
                    <canvas id="stc-arena"></canvas>
                    <div class="stc-seed-badge" id="stc-seed">Seed: —</div>
                    <div class="stc-stats-badge" id="stc-fps">FPS: — / 30</div>
                </div>

                <div class="stc-hud">
                    <div class="stc-hud-side">
                        <div class="stc-hud-name">
                            <span id="stc-hudNameA">Player</span>
                            <span id="stc-hudHpA">200/200</span>
                        </div>
                        <div class="stc-hp-wrap"><div class="stc-hp-bar a" id="stc-hudBarA"></div></div>
                    </div>
                    <div class="stc-vs-box">VS</div>
                    <div class="stc-hud-side">
                        <div class="stc-hud-name right">
                            <span id="stc-hudNameB">Square</span>
                            <span id="stc-hudHpB">400/400</span>
                        </div>
                        <div class="stc-hp-wrap"><div class="stc-hp-bar b" id="stc-hudBarB"></div></div>
                    </div>
                </div>
            </div>

            <div class="stc-controls">
                <button type="button" id="stc-btnStart">New Fight</button>
                <button type="button" id="stc-btnSkip" class="stc-skip">Skip Battle</button>
                <button type="button" id="stc-btnReplay" class="stc-replay" disabled>Replay Same Fight</button>
                <button type="button" id="stc-btnPause" class="stc-warn">Pause</button>
                <button type="button" id="stc-btnSync" class="stc-sync">Sync Gear</button>
                <button type="button" id="stc-btnReset" class="stc-secondary">Reset</button>
                <div class="stc-speed-group">
                    <span>Speed</span>
                    <select id="stc-speed">
                        <option value="1">1x</option>
                        <option value="2">2x</option>
                        <option value="4">4x</option>
                    </select>
                </div>
            </div>

            <div class="stc-banner" id="stc-banner" role="status" aria-live="polite">Click New Fight or let the AI start a battle!</div>

            <div class="stc-fighters">
                <div class="stc-card">
                    <h3><span class="stc-dot"></span> Fighter A (Player)</h3>
                    <div class="stc-grid">
                        <label>Name <input type="text" id="stc-nameA" value="Player" /></label>
                        <label>Shape
                            <select id="stc-shapeA">
                                <option value="circle" selected>Circle</option>
                                <option value="square">Square</option>
                            </select>
                        </label>
                        <label>HP <input type="number" id="stc-hpA" value="200" min="1" /></label>
                        <label>ATK <input type="number" id="stc-atkA" value="26" min="1" /></label>
                        <label>Crit % <input type="number" id="stc-critA" value="5" min="0" max="100" step="0.1" /></label>
                        <label>Atk/sec <input type="number" id="stc-aspdA" value="1" min="0.2" max="10" step="0.1" /></label>
                        <label>Bleed % <input type="number" id="stc-bleedA" value="25" min="0" max="100" step="0.1" /></label>
                        <label>Bleed Resist % <input type="number" id="stc-resistA" value="0" min="0" max="100" step="0.1" /></label>
                        <label>Block % <input type="number" id="stc-blockA" value="10" min="0" max="100" step="0.1" /></label>
                        <label>Dodge % <input type="number" id="stc-dodgeA" value="5" min="0" max="100" step="0.1" /></label>
                    </div>
                </div>

                <div class="stc-card">
                    <h3><span class="stc-sq"></span> Fighter B (Enemy)</h3>
                    <div class="stc-grid">
                        <label>Name <input type="text" id="stc-nameB" value="Square" /></label>
                        <label>Shape
                            <select id="stc-shapeB">
                                <option value="circle">Circle</option>
                                <option value="square" selected>Square</option>
                            </select>
                        </label>
                        <label>HP <input type="number" id="stc-hpB" value="400" min="1" /></label>
                        <label>ATK <input type="number" id="stc-atkB" value="13" min="1" /></label>
                        <label>Crit % <input type="number" id="stc-critB" value="10" min="0" max="100" step="0.1" /></label>
                        <label>Atk/sec <input type="number" id="stc-aspdB" value="2" min="0.2" max="10" step="0.1" /></label>
                        <label>Bleed % <input type="number" id="stc-bleedB" value="25" min="0" max="100" step="0.1" /></label>
                        <label>Bleed Resist % <input type="number" id="stc-resistB" value="0" min="0" max="100" step="0.1" /></label>
                        <label>Block % <input type="number" id="stc-blockB" value="10" min="0" max="100" step="0.1" /></label>
                        <label>Dodge % <input type="number" id="stc-dodgeB" value="5" min="0" max="100" step="0.1" /></label>
                    </div>
                </div>
            </div>

            <div class="stc-log" id="stc-log" role="log" aria-live="polite" aria-label="Battle event log"></div>
        </div>
    `;

    document.body.appendChild(overlayEl);
    canvas = $('stc-arena');
    canvas.width = W;
    canvas.height = H;
    ctx2d = canvas.getContext('2d');

    $('stc-close').addEventListener('click', closeCombatArena);
    overlayEl.addEventListener('click', (e) => {
        if (e.target === overlayEl) closeCombatArena();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayEl.classList.contains('open')) {
            closeCombatArena();
        }
    });

    $('stc-btnStart').addEventListener('click', () => {
        initFight(Math.floor(Math.random() * 1_000_000_000), readConfig(), true);
    });
    $('stc-btnSkip').addEventListener('click', skipBattle);
    $('stc-btnReplay').addEventListener('click', () => {
        if (lastSeed !== null && lastConfig !== null) {
            initFight(lastSeed, lastConfig, true);
        }
    });
    $('stc-btnPause').addEventListener('click', () => {
        if (!sim?.running) return;
        paused = !paused;
        $('stc-btnPause').textContent = paused ? 'Resume' : 'Pause';
        $('stc-banner').textContent = paused ? 'Paused' : `${sim.a.name} vs ${sim.b.name} — FIGHT!`;
        if (!paused) startLoop();
    });
    $('stc-btnSync').addEventListener('click', syncPlayerStatsToUI);
    $('stc-btnReset').addEventListener('click', () => {
        initFight(lastSeed ?? 123456, readConfig(), false);
    });

    [
        'nameA', 'shapeA', 'hpA', 'atkA', 'critA', 'aspdA', 'bleedA', 'resistA', 'blockA', 'dodgeA',
        'nameB', 'shapeB', 'hpB', 'atkB', 'critB', 'aspdB', 'bleedB', 'resistB', 'blockB', 'dodgeB',
    ].forEach((suffix) => {
        $(`stc-${suffix}`).addEventListener('change', () => {
            if (!sim?.running) initFight(lastSeed ?? 123456, readConfig(), false);
        });
    });

    initFight(123456, readConfig(), false);
}

export function openCombatArena() {
    createCombatUI();
    overlayEl.classList.add('open');
    overlayEl.setAttribute('aria-hidden', 'false');
    paused = false;
    draw();
    startLoop();
}

export function closeCombatArena() {
    if (!overlayEl) return;
    overlayEl.classList.remove('open');
    overlayEl.setAttribute('aria-hidden', 'true');
    if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
}

// Register SillyTavern Native Function Calling Tool: start_combat
function registerCombatTool() {
    if (toolRegistered) return;
    const stCtx = window.SillyTavern?.getContext?.();
    if (typeof stCtx?.registerFunctionTool !== 'function') return;

    stCtx.registerFunctionTool({
        name: 'start_combat',
        displayName: 'Start Combat Arena',
        description:
            'Run a deterministic combat simulation between the player and an enemy. ' +
            'Immediately returns the exact winner, remaining HP, duration, crits, bleeds, blocks, dodges, and battle log highlights, ' +
            'while also opening the 30 FPS arena replay on screen for the user to watch. ' +
            'Player ATK and Block % automatically default to the player\'s equipped inventory stats if omitted.',
        parameters: {
            type: 'object',
            properties: {
                enemy_name: { type: 'string', description: 'Enemy display name (e.g. "Goblin Knight").' },
                enemy_hp: { type: 'number', description: 'Enemy max HP.' },
                enemy_atk: { type: 'number', description: 'Enemy attack damage.' },
                enemy_atk_speed: { type: 'number', description: 'Enemy attacks per second (default 1).' },
                enemy_crit: { type: 'number', description: 'Enemy crit chance 0-100 (default 5).' },
                enemy_bleed: { type: 'number', description: 'Enemy bleed chance 0-100 (default 0).' },
                enemy_bleed_resist: { type: 'number', description: 'Enemy bleed resist 0-100 (default 0).' },
                enemy_block: { type: 'number', description: 'Enemy block chance 0-100 (default 10).' },
                enemy_dodge: { type: 'number', description: 'Enemy dodge chance 0-100 (default 5).' },
                enemy_shape: { type: 'string', enum: ['circle', 'square'], description: 'Enemy shape.' },
                player_name: { type: 'string', description: 'Optional player name (default "Player").' },
                player_hp: { type: 'number', description: 'Optional player HP (default 200).' },
                player_atk: { type: 'number', description: 'Optional override for player ATK (defaults to inventory ATK).' },
                player_atk_speed: { type: 'number', description: 'Optional player attacks/sec (default 1).' },
                player_crit: { type: 'number', description: 'Optional player crit chance 0-100 (default 5).' },
                player_bleed: { type: 'number', description: 'Optional player bleed chance 0-100 (default 25).' },
                player_bleed_resist: { type: 'number', description: 'Optional player bleed resist 0-100 (default 0).' },
                player_block: { type: 'number', description: 'Optional player block chance 0-100 (defaults from inventory DEF).' },
                player_dodge: { type: 'number', description: 'Optional player dodge chance 0-100 (default 5).' },
                show_arena: { type: 'boolean', description: 'Open the visual 30 FPS arena modal (default true).' },
            },
            required: ['enemy_name', 'enemy_hp', 'enemy_atk'],
        },
        formatMessage: (args) => `Combat started vs ${args?.enemy_name || 'Enemy'}`,
        action: async (args = {}) => {
            createCombatUI();

            const inv = getPlayerStatsFn();
            const defaultPlayerAtk = Math.max(1, inv.atk || 5);
            const defaultPlayerBlock = Math.min(60, 10 + Math.floor((inv.def || 0) / 2));

            const config = {
                a: {
                    side: 'A',
                    name: String(args.player_name || 'Player').trim().slice(0, 24) || 'Player',
                    shape: 'circle',
                    maxHp: clampNum(args.player_hp, 200, 1, 1000000),
                    atk: clampNum(args.player_atk, defaultPlayerAtk, 1, 1000000),
                    crit: clampNum(args.player_crit, 5, 0, 100) / 100,
                    atkSpeed: clampNum(args.player_atk_speed, 1, 0.2, 10),
                    bleedChance: clampNum(args.player_bleed, 25, 0, 100) / 100,
                    bleedResist: clampNum(args.player_bleed_resist, 0, 0, 100) / 100,
                    blockChance: clampNum(args.player_block, defaultPlayerBlock, 0, 100) / 100,
                    dodgeChance: clampNum(args.player_dodge, 5, 0, 100) / 100,
                    homeX: HOME_X_A,
                    homeY: FLOOR_Y - 28,
                    color: '#f97316',
                },
                b: {
                    side: 'B',
                    name: String(args.enemy_name || 'Enemy').trim().slice(0, 24) || 'Enemy',
                    shape: args.enemy_shape === 'circle' ? 'circle' : 'square',
                    maxHp: clampNum(args.enemy_hp, 200, 1, 1000000),
                    atk: clampNum(args.enemy_atk, 15, 1, 1000000),
                    crit: clampNum(args.enemy_crit, 5, 0, 100) / 100,
                    atkSpeed: clampNum(args.enemy_atk_speed, 1, 0.2, 10),
                    bleedChance: clampNum(args.enemy_bleed, 0, 0, 100) / 100,
                    bleedResist: clampNum(args.enemy_bleed_resist, 0, 0, 100) / 100,
                    blockChance: clampNum(args.enemy_block, 10, 0, 100) / 100,
                    dodgeChance: clampNum(args.enemy_dodge, 5, 0, 100) / 100,
                    homeX: HOME_X_B,
                    homeY: FLOOR_Y - 28,
                    color: '#3b82f6',
                },
            };

            const seed = Math.floor(Math.random() * 1_000_000_000);
            const result = runHeadlessFight(seed, config);

            writeConfigToUI(config);
            if (args.show_arena !== false) {
                openCombatArena();
                initFight(seed, config, true, true);
            } else {
                initFight(seed, config, false, true);
            }

            return JSON.stringify(result);
        },
    });

    toolRegistered = true;
}

export function initCombat(options = {}) {
    if (typeof options.getPlayerStats === 'function') {
        getPlayerStatsFn = options.getPlayerStats;
    }
    createCombatUI();
    registerCombatTool();
}