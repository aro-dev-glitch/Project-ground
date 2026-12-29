const MAX_TURNS = 500;
const CRIT_MULT = 2;
const BLOCK_MULT = 0.3;          // 70% damage reduction
const BLEED_BUILDUP = 40;
const BLEED_DECAY_PER_SEC = 5;
const BLEED_BURST_PCT = 0.10;    // 10% max HP burst on proc
const BLEED_DURATION = 3.0;      // seconds
const BLEED_TICK_INTERVAL = 0.25;
const BLEED_DOT_PCT = 0.0025;    // 0.25% max HP per 0.25s (1%/s)
const EPS = 1e-5;

let getInventorySummaryFn = () => '';

let overlayEl = null;
let toastEl = null;
let toastTimer = null;
let toolRegistered = false;
let lastResult = null;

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

function getCompactGearLine() {
    const raw = typeof getInventorySummaryFn === 'function' ? (getInventorySummaryFn() || '') : '';
    if (!raw) return 'Gear: open a chat to view equipped items.';

    const lines = raw.split('\n');
    const picks = [];
    for (const prefix of ['Main Hand:', 'Off Hand:', 'Armor:', 'Accessory 1:', 'Accessory 2:']) {
        const found = lines.find((l) => l.startsWith(prefix));
        if (!found) continue;
        // Strip long description after em-dash so the modal header stays compact
        const short = found.split('—')[0].trim();
        if (!short.endsWith(': None')) picks.push(short);
    }
    return picks.length ? `Equipped: ${picks.join(' • ')}` : 'Equipped: None (unarmed)';
}

function buildFighter(cfg, side, startTime) {
    const maxHp = clampNum(cfg.maxHp, 200, 1, 1000000);
    return {
        side,
        name: String(cfg.name || (side === 'A' ? 'Player' : 'Enemy')).trim().slice(0, 28) || (side === 'A' ? 'Player' : 'Enemy'),
        maxHp,
        hp: maxHp,
        atk: clampNum(cfg.atk, 15, 1, 1000000),
        atkSpeed: clampNum(cfg.atkSpeed, 1, 0.2, 10),
        crit: clampNum(cfg.crit, 5, 0, 100) / 100,
        bleedChance: clampNum(cfg.bleedChance, 0, 0, 100) / 100,
        bleedResist: clampNum(cfg.bleedResist, 0, 0, 100) / 100,
        blockChance: clampNum(cfg.blockChance, 10, 0, 100) / 100,
        dodgeChance: clampNum(cfg.dodgeChance, 5, 0, 100) / 100,
        startTime,
        scheduledCount: 0,
        nextTime: startTime,
        bleedBuildup: 0,
        bleedTimer: 0,
        bleedTickAccum: 0,
        bleedsInflicted: 0,
        crits: 0,
        blocks: 0,
        dodges: 0,
        alive: true,
    };
}

function pickAttacker(sim) {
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

function finishIfDefeated(sim, defender, attacker) {
    if (!sim.running || sim.finished || defender.hp > 0) return;
    defender.alive = false;
    sim.running = false;
    sim.finished = true;
    sim.winner = attacker;

    sim.logs.push({
        cls: 'stc-log-win',
        text:
            `Winner: ${attacker.name} in ${sim.elapsed.toFixed(2)}s ` +
            `(${Math.ceil(attacker.hp)}/${Math.ceil(attacker.maxHp)} HP left) | ` +
            `Crits ${sim.a.crits}/${sim.b.crits} • Bleeds ${sim.a.bleedsInflicted}/${sim.b.bleedsInflicted} • ` +
            `Blocks ${sim.a.blocks}/${sim.b.blocks} • Dodges ${sim.a.dodges}/${sim.b.dodges}`,
    });
}

function advanceTimeTo(sim, targetTime) {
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
                sim.logs.push({
                    cls: 'stc-log-bleed',
                    text: `[${sim.elapsed.toFixed(2)}s] ${f.name} bleeds for ${fmt(dotDmg)} → ${Math.ceil(f.hp)} HP`,
                });
                finishIfDefeated(sim, f, f === sim.a ? sim.b : sim.a);
            }
        }
    }

    if (sim.running && !sim.finished) {
        sim.elapsed = Math.max(sim.elapsed, targetTime);
    }
}

function tryInflictBleed(sim, rng, attacker, defender) {
    if (attacker.bleedChance <= 0 || defender.hp <= 0 || !sim.running) return;
    if (rng() >= attacker.bleedChance) return;

    const gain = BLEED_BUILDUP * (1 - defender.bleedResist);
    if (gain <= 0) return;

    defender.bleedBuildup = Math.min(100, defender.bleedBuildup + gain);

    if (defender.bleedBuildup >= 100) {
        defender.bleedBuildup = 0;
        attacker.bleedsInflicted++;
        defender.bleedTimer = BLEED_DURATION;
        defender.bleedTickAccum = 0;

        const burst = defender.maxHp * BLEED_BURST_PCT;
        defender.hp = Math.max(0, defender.hp - burst);
        sim.logs.push({
            cls: 'stc-log-bleed',
            text: `[${sim.elapsed.toFixed(2)}s] BLEED! ${defender.name} takes ${fmt(burst)} burst (${BLEED_DURATION}s DoT) → ${Math.ceil(defender.hp)} HP`,
        });
    } else {
        sim.logs.push({
            cls: 'stc-log-bleed',
            text: `[${sim.elapsed.toFixed(2)}s] ${attacker.name} builds bleed on ${defender.name} (+${Math.round(gain)}% → ${Math.round(defender.bleedBuildup)}%)`,
        });
    }
}

function resolveAttack(sim, rng, attacker, defender) {
    if (!sim.running || sim.finished) return;

    if (defender.dodgeChance > 0 && rng() < defender.dodgeChance) {
        defender.dodges++;
        sim.logs.push({
            cls: 'stc-log-dodge',
            text: `[${sim.elapsed.toFixed(2)}s] ${defender.name} DODGES ${attacker.name}'s attack!`,
        });
        return;
    }

    const isBlock = defender.blockChance > 0 && rng() < defender.blockChance;
    const isCrit = rng() < attacker.crit;
    if (isBlock) defender.blocks++;
    if (isCrit) attacker.crits++;

    const rawDmg = isCrit ? attacker.atk * CRIT_MULT : attacker.atk;
    const dmg = isBlock ? rawDmg * BLOCK_MULT : rawDmg;
    defender.hp = Math.max(0, defender.hp - dmg);

    const tags = [];
    if (isBlock) tags.push('BLOCK');
    if (isCrit) tags.push('CRIT');
    const tagStr = tags.length ? ` (${tags.join(' ')})` : '';
    const cls = isBlock ? 'stc-log-block' : (isCrit ? 'stc-log-crit' : '');

    sim.logs.push({
        cls,
        text: `[${sim.elapsed.toFixed(2)}s] ${attacker.name} hits ${defender.name} for ${fmt(dmg)}${tagStr} → ${Math.ceil(defender.hp)} HP`,
    });

    if (defender.hp > 0) {
        tryInflictBleed(sim, rng, attacker, defender);
    }
    finishIfDefeated(sim, defender, attacker);
}

// Pure headless text combat simulation (< 1 ms, zero graphics)
function runTextCombat(seed, configA, configB) {
    const cleanSeed = seed >>> 0;
    const rng = createRng(cleanSeed);

    const sim = {
        a: buildFighter(configA, 'A', 0),
        b: buildFighter(configB, 'B', 1 / clampNum(configB.atkSpeed, 1, 0.2, 10)),
        elapsed: 0,
        turns: 0,
        lastAttacker: null,
        streak: 0,
        running: true,
        finished: false,
        winner: null,
        logs: [],
    };

    while (sim.running && !sim.finished && sim.turns < MAX_TURNS) {
        const attacker = pickAttacker(sim);
        const defender = attacker === sim.a ? sim.b : sim.a;

        advanceTimeTo(sim, attacker.nextTime);
        if (!sim.running || sim.finished) break;

        sim.turns++;
        if (sim.lastAttacker === attacker.side) sim.streak++;
        else { sim.lastAttacker = attacker.side; sim.streak = 1; }

        attacker.scheduledCount++;
        attacker.nextTime = attacker.startTime + attacker.scheduledCount / attacker.atkSpeed;

        resolveAttack(sim, rng, attacker, defender);
    }

    if (!sim.finished) {
        sim.finished = true;
        sim.logs.push({
            cls: 'stc-log-win',
            text: `Draw: turn limit reached at ${sim.elapsed.toFixed(2)}s.`,
        });
    }

    return {
        seed: cleanSeed,
        winner: sim.winner ? sim.winner.name : 'Draw',
        winnerSide: sim.winner ? sim.winner.side : 'draw',
        durationSec: Number(sim.elapsed.toFixed(2)),
        turns: sim.turns,
        fighterA: {
            name: sim.a.name,
            hpLeft: Math.ceil(sim.a.hp),
            maxHp: Math.ceil(sim.a.maxHp),
            atk: sim.a.atk,
            atkSpeed: sim.a.atkSpeed,
            crits: sim.a.crits,
            bleedsInflicted: sim.a.bleedsInflicted,
            blocks: sim.a.blocks,
            dodges: sim.a.dodges,
        },
        fighterB: {
            name: sim.b.name,
            hpLeft: Math.ceil(sim.b.hp),
            maxHp: Math.ceil(sim.b.maxHp),
            atk: sim.b.atk,
            atkSpeed: sim.b.atkSpeed,
            crits: sim.b.crits,
            bleedsInflicted: sim.b.bleedsInflicted,
            blocks: sim.b.blocks,
            dodges: sim.b.dodges,
        },
        logs: sim.logs,
        configA: { ...configA },
        configB: { ...configB },
    };
}

function showCombatToast(msg, isLoss = false) {
    if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.id = 'stc-toast';
        toastEl.setAttribute('role', 'status');
        toastEl.setAttribute('aria-live', 'polite');
        document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.className = 'show' + (isLoss ? ' loss' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        toastEl.className = '';
    }, 3600);
}

function formatChatSummary(res) {
    const a = res.fighterA;
    const b = res.fighterB;
    const header =
        `⚔️ Combat Result: ${a.name} vs ${b.name}\n` +
        `Winner: ${res.winner} (${res.durationSec.toFixed(2)}s, ${res.turns} strikes)\n` +
        `${a.name}: ${a.hpLeft}/${a.maxHp} HP | ${b.name}: ${b.hpLeft}/${b.maxHp} HP`;
    const recent = res.logs.slice(-6).map((l) => l.text).join('\n');
    return `${header}\n---\n${recent}`;
}

async function sendLastLogToChat() {
    if (!lastResult) return;
    const stCtx = window.SillyTavern?.getContext?.();
    if (!stCtx) return;

    const text = formatChatSummary(lastResult);

    if (typeof stCtx.addOneMessage === 'function' && Array.isArray(stCtx.chat) && (stCtx.chatId || stCtx.groupId)) {
        const msg = {
            name: 'Combat Log',
            is_user: false,
            is_system: false,
            send_date: Date.now(),
            mes: text,
        };
        stCtx.chat.push(msg);
        stCtx.addOneMessage(msg);
        if (typeof stCtx.saveChatDebounced === 'function') stCtx.saveChatDebounced();
        closeCombatArena();
        return;
    }

    const run = stCtx.executeSlashCommandsWithOptions || stCtx.executeSlashCommands;
    if (typeof run === 'function') {
        const safe = text.replace(/\|/g, '•').replace(/\r?\n/g, ' / ');
        await run.call(stCtx, `/sys ${safe}`);
        closeCombatArena();
    }
}

function readUIConfigs() {
    const side = (s) => ({
        name: $(`stc-name${s}`).value.trim() || (s === 'A' ? 'Player' : 'Enemy'),
        maxHp: clampNum($(`stc-hp${s}`).value, 200, 1, 1000000),
        atk: clampNum($(`stc-atk${s}`).value, 15, 1, 1000000),
        atkSpeed: clampNum($(`stc-aspd${s}`).value, 1, 0.2, 10),
        crit: clampNum($(`stc-crit${s}`).value, 5, 0, 100),
        bleedChance: clampNum($(`stc-bleed${s}`).value, 0, 0, 100),
        bleedResist: clampNum($(`stc-resist${s}`).value, 0, 0, 100),
        blockChance: clampNum($(`stc-block${s}`).value, 10, 0, 100),
        dodgeChance: clampNum($(`stc-dodge${s}`).value, 5, 0, 100),
    });
    return { a: side('A'), b: side('B') };
}

function writeUIConfig(side, cfg) {
    $(`stc-name${side}`).value = cfg.name;
    $(`stc-hp${side}`).value = Math.round(cfg.maxHp);
    $(`stc-atk${side}`).value = fmt(cfg.atk);
    $(`stc-aspd${side}`).value = Number(cfg.atkSpeed).toFixed(2).replace(/\.00$/, '');
    $(`stc-crit${side}`).value = fmt(cfg.crit);
    $(`stc-bleed${side}`).value = fmt(cfg.bleedChance);
    $(`stc-resist${side}`).value = fmt(cfg.bleedResist);
    $(`stc-block${side}`).value = fmt(cfg.blockChance);
    $(`stc-dodge${side}`).value = fmt(cfg.dodgeChance);
}

function refreshGearLine() {
    if (!$('stc-gear-line')) return;
    $('stc-gear-line').textContent = getCompactGearLine();
}

function renderResult(res) {
    if (!overlayEl || !res) return;
    lastResult = res;

    $('stc-seed').textContent = `Seed: ${res.seed}`;
    $('stc-summary').textContent =
        `${res.winner} wins in ${res.durationSec.toFixed(2)}s (${res.turns} strikes) — ` +
        `${res.fighterA.name}: ${res.fighterA.hpLeft}/${res.fighterA.maxHp} HP • ` +
        `${res.fighterB.name}: ${res.fighterB.hpLeft}/${res.fighterB.maxHp} HP`;

    const logEl = $('stc-log');
    const frag = document.createDocumentFragment();
    for (const entry of res.logs) {
        const div = document.createElement('div');
        if (entry.cls) div.className = entry.cls;
        div.textContent = entry.text;
        frag.appendChild(div);
    }
    logEl.innerHTML = '';
    logEl.appendChild(frag);
    logEl.scrollTop = logEl.scrollHeight;

    $('stc-btnReplay').disabled = false;
    $('stc-btnSend').disabled = false;
}

function createCombatUI() {
    if (document.getElementById('st-combat-overlay')) {
        overlayEl = document.getElementById('st-combat-overlay');
        return;
    }

    overlayEl = document.createElement('div');
    overlayEl.id = 'st-combat-overlay';
    overlayEl.setAttribute('aria-hidden', 'true');
    overlayEl.innerHTML = `
        <div class="stc-panel" role="dialog" aria-modal="true" aria-label="Text Combat Log">
            <div class="stc-header">
                <span class="stc-title">⚔ Combat Log</span>
                <div class="stc-header-right">
                    <span class="stc-seed-badge" id="stc-seed">Seed: —</span>
                    <button type="button" class="stc-close" id="stc-close" aria-label="Close combat">&times;</button>
                </div>
            </div>

            <div class="stc-gear-line" id="stc-gear-line">Equipped: None</div>
            <div class="stc-summary" id="stc-summary" role="status" aria-live="polite">
                No fights yet — let the AI call start_combat during RP, or run a test fight below!
            </div>

            <div class="stc-controls">
                <button type="button" id="stc-btnFight">Fight!</button>
                <button type="button" id="stc-btnReplay" class="stc-replay" disabled>Replay Seed</button>
                <button type="button" id="stc-btnSync" class="stc-sync">Refresh Gear</button>
                <button type="button" id="stc-btnSend" class="stc-send" disabled>Send Log to Chat</button>
            </div>

            <details class="stc-details">
                <summary>Edit Fighter Stats (Manual Test)</summary>
                <div class="stc-fighters">
                    <div class="stc-card">
                        <h3>Player (A)</h3>
                        <div class="stc-grid">
                            <label>Name <input type="text" id="stc-nameA" value="Player" /></label>
                            <label>HP <input type="number" id="stc-hpA" value="200" min="1" /></label>
                            <label>ATK <input type="number" id="stc-atkA" value="20" min="1" /></label>
                            <label>Atk/s <input type="number" id="stc-aspdA" value="1" min="0.2" max="10" step="0.05" /></label>
                            <label>Crit % <input type="number" id="stc-critA" value="5" min="0" max="100" step="0.5" /></label>
                            <label>Bleed % <input type="number" id="stc-bleedA" value="15" min="0" max="100" step="0.5" /></label>
                            <label>Resist % <input type="number" id="stc-resistA" value="0" min="0" max="100" step="0.5" /></label>
                            <label>Block % <input type="number" id="stc-blockA" value="15" min="0" max="100" step="0.5" /></label>
                            <label>Dodge % <input type="number" id="stc-dodgeA" value="5" min="0" max="100" step="0.5" /></label>
                        </div>
                    </div>
                    <div class="stc-card">
                        <h3>Enemy (B)</h3>
                        <div class="stc-grid">
                            <label>Name <input type="text" id="stc-nameB" value="Goblin" /></label>
                            <label>HP <input type="number" id="stc-hpB" value="180" min="1" /></label>
                            <label>ATK <input type="number" id="stc-atkB" value="14" min="1" /></label>
                            <label>Atk/s <input type="number" id="stc-aspdB" value="1.2" min="0.2" max="10" step="0.05" /></label>
                            <label>Crit % <input type="number" id="stc-critB" value="5" min="0" max="100" step="0.5" /></label>
                            <label>Bleed % <input type="number" id="stc-bleedB" value="0" min="0" max="100" step="0.5" /></label>
                            <label>Resist % <input type="number" id="stc-resistB" value="0" min="0" max="100" step="0.5" /></label>
                            <label>Block % <input type="number" id="stc-blockB" value="10" min="0" max="100" step="0.5" /></label>
                            <label>Dodge % <input type="number" id="stc-dodgeB" value="5" min="0" max="100" step="0.5" /></label>
                        </div>
                    </div>
                </div>
            </details>

            <div class="stc-log" id="stc-log" role="log" aria-live="polite" aria-label="Combat log"></div>
        </div>
    `;

    document.body.appendChild(overlayEl);

    $('stc-close').addEventListener('click', closeCombatArena);
    overlayEl.addEventListener('click', (e) => {
        if (e.target === overlayEl) closeCombatArena();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayEl.classList.contains('open')) {
            closeCombatArena();
        }
    });

    $('stc-btnSync').addEventListener('click', refreshGearLine);
    $('stc-btnFight').addEventListener('click', () => {
        const cfgs = readUIConfigs();
        const seed = Math.floor(Math.random() * 1_000_000_000);
        renderResult(runTextCombat(seed, cfgs.a, cfgs.b));
    });
    $('stc-btnReplay').addEventListener('click', () => {
        if (!lastResult) return;
        renderResult(runTextCombat(lastResult.seed, lastResult.configA, lastResult.configB));
    });
    $('stc-btnSend').addEventListener('click', sendLastLogToChat);

    refreshGearLine();
}

export function openCombatArena() {
    createCombatUI();
    refreshGearLine();
    if (lastResult) renderResult(lastResult);
    overlayEl.classList.add('open');
    overlayEl.setAttribute('aria-hidden', 'false');
}

export function closeCombatArena() {
    if (!overlayEl) return;
    overlayEl.classList.remove('open');
    overlayEl.setAttribute('aria-hidden', 'true');
}

function registerCombatTool() {
    if (toolRegistered) return;
    const stCtx = window.SillyTavern?.getContext?.();
    if (typeof stCtx?.registerFunctionTool !== 'function') return;

    stCtx.registerFunctionTool({
        name: 'start_combat',
        displayName: 'Start Text Combat',
        description:
            'Instantly resolve a fair text-based combat between the player and an enemy. ' +
            'Read the player\'s equipped items, descriptions, and freeform traits from [INVENTORY] (plus current story condition) ' +
            'and translate them into fair numeric stats for BOTH the player and enemy without asking the user for numbers.\n' +
            'Handedness tips: 2H weapons = higher atk, slower atk/s; 1H weapon + 1H shield = balanced atk + higher block; 2H tower shield = very high block, low atk/s; fast/light weapons = higher atk/s & crit/dodge.\n' +
            'Rough enemy power guide:\n' +
            '- Weak (slime, rat): 60-120 HP, 8-14 ATK, 0.8-1.2 atk/s\n' +
            '- Normal (goblin, wolf, bandit): 150-250 HP, 14-22 ATK, 1.0-1.5 atk/s\n' +
            '- Elite (knight, assassin, ogre): 280-450 HP, 22-34 ATK, 1.0-2.0 atk/s\n' +
            '- Boss (dragon, champion): 500-900 HP, 32-50 ATK, 1.2-2.2 atk/s\n' +
            'Returns exact winner, HP remaining, duration, crits, bleeds, blocks, dodges, and battle log highlights to narrate in RP.',
        parameters: {
            type: 'object',
            properties: {
                enemy_name: { type: 'string', description: 'Enemy name.' },
                enemy_hp: { type: 'number', description: 'Enemy max HP.' },
                enemy_atk: { type: 'number', description: 'Enemy attack damage.' },
                enemy_atk_speed: { type: 'number', description: 'Enemy attacks/sec (default 1).' },
                enemy_crit: { type: 'number', description: 'Enemy crit chance 0-100 (default 5).' },
                enemy_bleed: { type: 'number', description: 'Enemy bleed chance 0-100 (default 0).' },
                enemy_bleed_resist: { type: 'number', description: 'Enemy bleed resist 0-100 (default 0).' },
                enemy_block: { type: 'number', description: 'Enemy block chance 0-100 (default 10).' },
                enemy_dodge: { type: 'number', description: 'Enemy dodge chance 0-100 (default 5).' },
                player_name: { type: 'string', description: 'Optional player name (default "Player").' },
                player_hp: { type: 'number', description: 'Player max/current HP translated from story condition & gear.' },
                player_atk: { type: 'number', description: 'Player attack translated from equipped weapon description & traits.' },
                player_atk_speed: { type: 'number', description: 'Player attacks/sec (e.g. 0.8 heavy 2H, 1.0-1.3 balanced, 1.5+ fast).' },
                player_crit: { type: 'number', description: 'Player crit chance 0-100 (default 5).' },
                player_bleed: { type: 'number', description: 'Player bleed chance 0-100 (default 10).' },
                player_bleed_resist: { type: 'number', description: 'Player bleed resist 0-100 (default 0).' },
                player_block: { type: 'number', description: 'Player block chance 0-100 translated from armor & shields.' },
                player_dodge: { type: 'number', description: 'Player dodge chance 0-100 translated from weight & agility.' },
                show_log: { type: 'boolean', description: 'Open the text log popup automatically (default false for smoother RP).' },
            },
            required: ['enemy_name', 'enemy_hp', 'enemy_atk', 'player_hp', 'player_atk'],
        },
        formatMessage: (args) => `Resolved combat vs ${args?.enemy_name || 'Enemy'}`,
        action: async (args = {}) => {
            const configA = {
                name: args.player_name || 'Player',
                maxHp: args.player_hp ?? 200,
                atk: args.player_atk ?? 20,
                atkSpeed: args.player_atk_speed ?? 1,
                crit: args.player_crit ?? 5,
                bleedChance: args.player_bleed ?? 10,
                bleedResist: args.player_bleed_resist ?? 0,
                blockChance: args.player_block ?? 15,
                dodgeChance: args.player_dodge ?? 5,
            };

            const configB = {
                name: args.enemy_name || 'Enemy',
                maxHp: args.enemy_hp ?? 180,
                atk: args.enemy_atk ?? 14,
                atkSpeed: args.enemy_atk_speed ?? 1,
                crit: args.enemy_crit ?? 5,
                bleedChance: args.enemy_bleed ?? 0,
                bleedResist: args.enemy_bleed_resist ?? 0,
                blockChance: args.enemy_block ?? 10,
                dodgeChance: args.enemy_dodge ?? 5,
            };

            const seed = Math.floor(Math.random() * 1_000_000_000);
            const result = runTextCombat(seed, configA, configB);
            lastResult = result;

            if (overlayEl) {
                writeUIConfig('A', configA);
                writeUIConfig('B', configB);
                refreshGearLine();
                renderResult(result);
            }

            if (args.show_log === true) {
                openCombatArena();
            } else {
                const won = result.winnerSide === 'A';
                showCombatToast(
                    `⚔ ${won ? 'Victory' : result.winnerSide === 'B' ? 'Defeat' : 'Draw'} vs ${configB.name} • ${result.fighterA.hpLeft}/${result.fighterA.maxHp} HP (${result.durationSec.toFixed(1)}s)`,
                    result.winnerSide === 'B'
                );
            }

            return JSON.stringify({
                seed: result.seed,
                winner: result.winner,
                winnerSide: result.winnerSide,
                durationSec: result.durationSec,
                turns: result.turns,
                fighterA: result.fighterA,
                fighterB: result.fighterB,
                highlights: result.logs.slice(-8).map((l) => l.text),
            });
        },
    });

    toolRegistered = true;
}

export function initCombat(options = {}) {
    if (typeof options.getInventorySummary === 'function') {
        getInventorySummaryFn = options.getInventorySummary;
    }
    registerCombatTool();
}