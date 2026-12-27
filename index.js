import { initCombat, openCombatArena } from './combat.js';

(() => {
    const EXT_KEY = 'cloud_rpg_inventory';
    const BAG_SIZE = 12;
    const TAG_REGEX = /\[(ADD_ITEM|REMOVE_ITEM):\s*([a-zA-Z0-9_]+)(?:\s*,\s*(\d+))?\]/gi;

    const DEFAULT_BASE_STATS = {
        str: 10,
        dex: 10,
        int: 10,
        cha: 10,
        hp: 200,
    };

    const DEFAULT_PROMPT_TEMPLATE = [
        '{{INVENTORY}}',
        '',
        '[INVENTORY COMMANDS]',
        'Always trust [INVENTORY] above over older chat history.',
        'Output tags ONLY at the very end of your reply when items actually change:',
        '- Add existing item: [ADD_ITEM: item_id, qty]',
        '- Remove existing item: [REMOVE_ITEM: item_id, qty]',
        '- Create brand-new item and add to bag:',
        '  [CREATE_ITEM: {"id":"frost_dagger","name":"Frost Dagger","slotType":"weapon","color":"#78c8ff","stats":{"atk":12,"def":0,"mag":6},"desc":"Blade of glacier ice.","icon":"sword","qty":1,"grid":["...16 strings of 16 chars..."]}]',
        'CREATE_ITEM rules:',
        '- slotType: weapon | armor | acc | consumable | misc.',
        '- stats (0..999): atk (physical), mag (magic), def, str, dex, int, cha, hp.',
        '- icon (fallback if grid is omitted/invalid): sword, axe, staff, ironArmor, crimsonArmor, ring, amulet, artifact, hpPotion, coins.',
        '- grid (optional): 16 strings of 16 chars using .=empty, K=black outline, f=dark violet, S=dark gray, L=silver, W=white, g=dark gold, G=gold, Y=yellow, b=dark brown, B=brown, t=tan, r=dark red, R=red, p=pink, u=dark blue, U=blue, c=cyan, v=dark green, V=green, e=lime, a=pale cyan, A=ice white.',
        'Valid item_id values: {{ITEM_IDS}}.',
    ].join('\n');

    const PAL = {
        K: '#16141c', f: '#2c263d',
        S: '#6d7892', L: '#b4c2d8', W: '#f4f7ff',
        g: '#9c6414', G: '#e8a820', Y: '#ffe868',
        b: '#5a3418', B: '#8c5428', t: '#c4864b',
        r: '#8e1424', R: '#e02838', p: '#ff8a94',
        u: '#14388e', U: '#2874e0', c: '#78c8ff',
        v: '#1e6b34', V: '#34b355', e: '#8ef09c',
        a: '#88bed8', A: '#d4f2ff',
    };

    const VALID_SLOT_TYPES = ['weapon', 'armor', 'acc', 'consumable', 'misc'];
    const FALLBACK_ICON_BY_SLOT = {
        weapon: 'sword',
        armor: 'ironArmor',
        acc: 'ring',
        consumable: 'hpPotion',
        misc: 'coins',
    };
    const DEFAULT_TYPE_LABEL = {
        weapon: 'Weapon',
        armor: 'Armor',
        acc: 'Accessory',
        consumable: 'Consumable',
        misc: 'Item',
    };

    function bakeSpriteUrl(rows, palette, label) {
        if (!rows || !rows.length) return '';
        const h = rows.length;
        const w = rows[0].length;
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const cx = c.getContext('2d');

        for (let y = 0; y < h; y++) {
            const row = rows[y];
            if (row.length !== w) {
                console.warn(`[Cloud Inventory] Row ${y} length mismatch in "${label}" (${row.length} vs ${w})`);
            }
            for (let x = 0; x < row.length; x++) {
                const ch = row[x];
                if (ch === '.' || ch === ' ') continue;
                const col = palette[ch];
                if (!col) {
                    console.warn(`[Cloud Inventory] Unknown palette key "${ch}" in "${label}" at (${x},${y})`);
                    continue;
                }
                cx.fillStyle = col;
                cx.fillRect(x, y, 1, 1);
            }
        }
        return c.toDataURL('image/png');
    }

    function bakeCustomGridUrl(rawGrid, palette) {
        if (!Array.isArray(rawGrid) || rawGrid.length === 0) return null;

        const rows = rawGrid
            .filter((r) => typeof r === 'string')
            .slice(0, 16)
            .map((r) => r.slice(0, 16));

        if (!rows.length) return null;

        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 16;
        const cx = c.getContext('2d');

        const yOffset = Math.max(0, Math.floor((16 - rows.length) / 2));
        let drawnPixels = 0;

        for (let y = 0; y < rows.length; y++) {
            const row = rows[y];
            const xOffset = Math.max(0, Math.floor((16 - row.length) / 2));
            for (let x = 0; x < row.length; x++) {
                const ch = row[x];
                if (ch === '.' || ch === ' ') continue;
                const col = palette[ch];
                if (!col) continue;
                cx.fillStyle = col;
                cx.fillRect(x + xOffset, y + yOffset, 1, 1);
                drawnPixels++;
            }
        }

        if (drawnPixels < 4) return null;
        return c.toDataURL('image/png');
    }

    const SLOT_GHOSTS = {
        weapon: bakeSpriteUrl([
            '............ffff',
            '...........fffff',
            '..........fffff.',
            '.........fffff..',
            '........fffff...',
            '.......fffff....',
            '......fffff.....',
            '..ff.fffff......',
            '.ffffffff.......',
            '..ffffffff......',
            '...ffffffff.....',
            '..ffff.ffff.....',
            '.ffff...fff.....',
            'ffff............',
            'ffff............',
            '.ff.............',
        ], PAL, 'ghost:weapon'),
        armor: bakeSpriteUrl([
            '................',
            '..ffff....ffff..',
            '.ffffffffffffff.',
            'ffffffffffffffff',
            'ffffffffffffffff',
            'ffffffffffffffff',
            '.ffffffffffffff.',
            '..ffffffffffff..',
            '..ffffffffffff..',
            '..ffffffffffff..',
            '..ffffffffffff..',
            '..ffffffffffff..',
            '..ffffffffffff..',
            '...ffffffffff...',
            '................',
            '................',
        ], PAL, 'ghost:armor'),
        acc: bakeSpriteUrl([
            '................',
            '......ffff......',
            '.....ffffff.....',
            '....ffffffff....',
            '....ffffffff....',
            '...ffffffffff...',
            '..fff......fff..',
            '.fff........fff.',
            '.ff..........ff.',
            '.ff..........ff.',
            '.ff..........ff.',
            '..ff........ff..',
            '...fff....fff...',
            '....ffffffff....',
            '.....ffffff.....',
            '................',
        ], PAL, 'ghost:acc'),
    };

    const ITEM_TEMPLATES = {
        sword: {
            name: 'Knight Blade',
            slotType: 'weapon',
            typeLabel: 'Weapon',
            color: '#78c8ff',
            stats: { atk: 14, def: 1, mag: 0 },
            desc: 'Balanced steel sword. Scales with STR.',
            grid: [
                '............KKKK',
                '...........KWWWK',
                '..........KWWLSK',
                '.........KWWLSK.',
                '........KWWLSK..',
                '.......KWWLSK...',
                '......KWWLSK....',
                '..KK.KWWLSK.....',
                '.KGYKKWLSK......',
                '..KGYKLSKK......',
                '...KGYKKGYK.....',
                '..KbBKKKGYK.....',
                '.KbBK..KKK......',
                'KGYK............',
                'KggK............',
                '.KK.............',
            ],
        },
        axe: {
            name: 'Battle Axe',
            slotType: 'weapon',
            typeLabel: 'Weapon',
            color: '#ff8a94',
            stats: { atk: 19, def: 0, mag: 0 },
            desc: 'Heavy double-bit iron axe. Scales with STR.',
            grid: [
                '................',
                '......KKKKK.....',
                '....KKWWLLSK....',
                '...KWWLLSSSKK...',
                '..KWWLSSKbBKK...',
                '..KWLSSKbBKSSK..',
                '..KWLSKbBKWLSK..',
                '...KKKbBKWLSSK..',
                '....KbBK.KKK....',
                '...KbBK.........',
                '..KbBK..........',
                '.KbBK...........',
                'KGYK............',
                'KggK............',
                '.KK.............',
                '................',
            ],
        },
        staff: {
            name: 'Flame Staff',
            slotType: 'weapon',
            typeLabel: 'Weapon',
            color: '#ffe868',
            stats: { atk: 6, def: 0, mag: 18 },
            desc: 'Crowned with an ember orb. Magic damage scales with INT.',
            grid: [
                '...........KKK..',
                '..........KYRYK.',
                '.........KYRWRYK',
                '.........KYRRRYK',
                '..........KGYGK.',
                '.........KbBKK..',
                '........KbBK....',
                '.......KbBK.....',
                '......KbBK......',
                '.....KbBK.......',
                '....KbBK........',
                '...KbBK.........',
                '..KbBK..........',
                '.KbBK...........',
                '.KggK...........',
                '..KK............',
            ],
        },
        ironArmor: {
            name: 'Iron Cuirass',
            slotType: 'armor',
            typeLabel: 'Armor (Chest)',
            color: '#b4c2d8',
            stats: { atk: 0, def: 15, mag: 0 },
            desc: 'Heavy forged chestplate with a brass belt and crest.',
            grid: [
                '................',
                '..KKKK....KKKK..',
                '.KLLLLKKKKLLLLK.',
                'KLLWWLLLLLLSSLLK',
                'KLLWLLGGGGLLSSLK',
                'KLLLLLGGGGLLSSSK',
                '.KKLLSSSSSSLLKK.',
                '..KLLSSSSSSLLK..',
                '..KLLSSGGSSLLK..',
                '..KLLSSSSSSLLK..',
                '..KSSSSSSSSSSK..',
                '..KGGGGGGGGGGK..',
                '..KggGYYYYGggK..',
                '...KKKKKKKKKK...',
                '................',
                '................',
            ],
        },
        crimsonArmor: {
            name: 'Crimson Plate',
            slotType: 'armor',
            typeLabel: 'Armor (Chest)',
            color: '#e02838',
            stats: { atk: 4, def: 12, mag: 4 },
            desc: 'Ruby-enameled battle armor infused with warm magic.',
            grid: [
                '................',
                '..KKKK....KKKK..',
                '.KRRRRKKKKRRRRK.',
                'KRRppRRRRRRrrRRK',
                'KRRpRRGGGGRRrrRK',
                'KRRRRRGGGGRRrrrK',
                '.KKRRrrrrrrRRKK.',
                '..KRRrrrrrrRRK..',
                '..KRRrrGGRrRRK..',
                '..KRRrrrrrrRRK..',
                '..KrrrrrrrrrrK..',
                '..KGGGGGGGGGGK..',
                '..KggGYYYYGggK..',
                '...KKKKKKKKKK...',
                '................',
                '................',
            ],
        },
        ring: {
            name: 'Ruby Ring',
            slotType: 'acc',
            typeLabel: 'Ring (Accessory)',
            color: '#ff8a94',
            stats: { atk: 6, def: 2, mag: 3 },
            desc: 'Gold band set with a blood ruby.',
            grid: [
                '................',
                '......KKKK......',
                '.....KppRRK.....',
                '....KpWRRRrK....',
                '....KRRRRrrK....',
                '...KKKrrrrKKK...',
                '..KYYGGKKGGYYK..',
                '.KYGKK....KKGYK.',
                '.KYK........KYK.',
                '.KGK........KGK.',
                '.KGK........KGK.',
                '..KGK......KGK..',
                '...KGGKKKKGGK...',
                '....KGGGGGGK....',
                '.....KKKKKK.....',
                '................',
            ],
        },
        amulet: {
            name: 'Sun Amulet',
            slotType: 'acc',
            typeLabel: 'Necklace (Accessory)',
            color: '#78c8ff',
            stats: { atk: 0, def: 6, mag: 9 },
            desc: 'Sapphire pendant on a gold chain.',
            grid: [
                '....KK....KK....',
                '...KYYK..KYYK...',
                '...KYK....KYK...',
                '....KYK..KYK....',
                '.....KYKKYK.....',
                '......KGGK......',
                '....KKGGGGKK....',
                '...KGGYccYGGK...',
                '..KGYcWWWWcYGK..',
                '..KGYcWUUWcYGK..',
                '..KGGYcUUcYGGK..',
                '...KGGYccYGGK...',
                '....KGGGGGGK....',
                '.....KKggKK.....',
                '.......KK.......',
                '................',
            ],
        },
        artifact: {
            name: 'Emerald Relic',
            slotType: 'acc',
            typeLabel: 'Artifact (Accessory)',
            color: '#8ef09c',
            stats: { atk: 3, def: 5, mag: 12 },
            desc: 'Ancient chalice cradling a glowing emerald orb.',
            grid: [
                '................',
                '......KKKK......',
                '....KKYYYYKK....',
                '...KGYevveYGK...',
                '..KGYeWVVVeYGK..',
                '..KGeWVVVVVeGK..',
                '..KGevVVVVvvGK..',
                '..KGevvvvvvvGK..',
                '...KGYvvvvYGK...',
                '....KKGGGGKK....',
                '.....KGYGGK.....',
                '....KGGYYGGK....',
                '...KGGGGGGGGK...',
                '...KggggggggK...',
                '....KKKKKKKK....',
                '................',
            ],
        },
        hpPotion: {
            name: 'Health Potion',
            slotType: 'consumable',
            typeLabel: 'Consumable',
            color: '#e8e4f0',
            stats: { atk: 0, def: 0, mag: 0 },
            desc: 'Restores 50 HP when consumed.',
            grid: [
                '......KKKK......',
                '......KttK......',
                '......KbbK......',
                '.....KAAAAK.....',
                '......KAAK......',
                '......KAaK......',
                '....KKAAAAKK....',
                '...KAAaaaaAAK...',
                '..KAApRRRRRaaK..',
                '..KApWWRRRRRrK..',
                '..KApWRRRRRrrK..',
                '..KARRRRRRrrrK..',
                '..KAaRRRRrrrrK..',
                '...KArrrrrrrK...',
                '....KKrrrrKK....',
                '.....KKKKKK.....',
            ],
        },
        coins: {
            name: 'Gold Coins',
            slotType: 'misc',
            typeLabel: 'Currency',
            color: '#ffe868',
            stats: { atk: 0, def: 0, mag: 0 },
            desc: 'Shiny dungeon loot.',
            grid: [
                '................',
                '......KKKKK.....',
                '....KKYYYYGKK...',
                '...KYYWWWWYYGK..',
                '...KYWYGGYYWGK..',
                '..KKKWYGGYYWGK..',
                '.KYYKKYYYYGGK...',
                'KYYWWKYGGGGKK...',
                'KYWYYGKGGGGK....',
                'KYWGGYKKggKK....',
                'KYWGGYKYYYYGK...',
                'KYYGGKKYWWYYGK..',
                '.KGGGKYWGYGGGK..',
                '..KKKKYWGYGGGK..',
                '......KYYYYGGK..',
                '.......KKKKKK...',
            ],
        },
    };

    Object.entries(ITEM_TEMPLATES).forEach(([key, t]) => {
        t.dataUrl = bakeSpriteUrl(t.grid, PAL, key);
    });

    let customItems = {};
    let baseStats = { ...DEFAULT_BASE_STATS };

    const EQUIP_KEYS = ['weapon1', 'weapon2', 'armor', 'acc1', 'acc2'];
    const EQUIP_TYPE = {
        weapon1: 'weapon',
        weapon2: 'weapon',
        armor: 'armor',
        acc1: 'acc',
        acc2: 'acc',
    };
    const EQUIP_LABEL = {
        weapon1: 'Weapon 1',
        weapon2: 'Weapon 2',
        armor: 'Armor',
        acc1: 'Accessory 1',
        acc2: 'Accessory 2',
    };

    const DEFAULT_BAG = [
        { id: 'sword', qty: 1 },
        { id: 'axe', qty: 1 },
        { id: 'staff', qty: 1 },
        { id: 'ironArmor', qty: 1 },
        { id: 'crimsonArmor', qty: 1 },
        { id: 'ring', qty: 1 },
        { id: 'amulet', qty: 1 },
        { id: 'artifact', qty: 1 },
        { id: 'hpPotion', qty: 5 },
        { id: 'coins', qty: 140 },
        null,
        null,
    ];

    const equipped = {
        weapon1: null,
        weapon2: null,
        armor: null,
        acc1: null,
        acc2: null,
    };

    const bag = new Array(BAG_SIZE).fill(null);

    let lastActionResult = '';
    let selection = { area: 'bag', key: 0 };
    let promptEditorOpen = false;
    let toastTimer = null;
    let globalToastTimer = null;
    let eventsBound = false;

    let overlayEl = null;
    let cloudEl = null;
    let globalToastEl = null;
    const equipEls = {};
    const bagEls = [];
    let ui = {};

    // ---------- Item Lookup & Custom Items ----------

    function getItemTemplate(id) {
        if (!id) return null;
        return ITEM_TEMPLATES[id] || customItems[id] || null;
    }

    function resolveItemId(rawId) {
        if (!rawId) return null;
        if (ITEM_TEMPLATES[rawId] || customItems[rawId]) return rawId;
        const lower = String(rawId).toLowerCase();
        return (
            Object.keys(ITEM_TEMPLATES).find((k) => k.toLowerCase() === lower) ||
            Object.keys(customItems).find((k) => k.toLowerCase() === lower) ||
            null
        );
    }

    function isStackable(id) {
        const type = getItemTemplate(id)?.slotType;
        return type === 'consumable' || type === 'misc';
    }

    function sanitizeCustomId(rawId, fallbackName) {
        let base = String(rawId || fallbackName || 'custom_item')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '')
            .slice(0, 32);

        if (!base) base = 'custom_item';
        if (ITEM_TEMPLATES[base]) base = `${base}_custom`;
        return base;
    }

    function clampStat(val, min = 0, max = 999) {
        const n = Math.floor(Number(val));
        if (!Number.isFinite(n)) return min;
        return Math.max(min, Math.min(max, n));
    }

    function sanitizeColor(raw) {
        if (typeof raw !== 'string') return '#78c8ff';
        const trimmed = raw.trim();
        return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : '#78c8ff';
    }

    function sanitizeBaseStats(raw) {
        const src = raw && typeof raw === 'object' ? raw : {};
        return {
            str: clampStat(src.str ?? DEFAULT_BASE_STATS.str, 1, 999),
            dex: clampStat(src.dex ?? DEFAULT_BASE_STATS.dex, 1, 999),
            int: clampStat(src.int ?? DEFAULT_BASE_STATS.int, 1, 999),
            cha: clampStat(src.cha ?? DEFAULT_BASE_STATS.cha, 1, 999),
            hp: clampStat(src.hp ?? DEFAULT_BASE_STATS.hp, 1, 999999),
        };
    }

    function buildCustomItem(raw) {
        if (!raw || typeof raw !== 'object') return null;

        const name = String(raw.name || 'Custom Item').trim().slice(0, 28) || 'Custom Item';
        const id = sanitizeCustomId(raw.id, name);

        const rawSlot = String(raw.slotType || 'misc').toLowerCase();
        const slotType = VALID_SLOT_TYPES.includes(rawSlot) ? rawSlot : 'misc';

        const typeLabel = typeof raw.typeLabel === 'string' && raw.typeLabel.trim()
            ? raw.typeLabel.trim().slice(0, 24)
            : DEFAULT_TYPE_LABEL[slotType];

        const color = sanitizeColor(raw.color);
        const stats = {
            atk: clampStat(raw.stats?.atk),
            def: clampStat(raw.stats?.def),
            mag: clampStat(raw.stats?.mag),
            str: clampStat(raw.stats?.str),
            dex: clampStat(raw.stats?.dex),
            int: clampStat(raw.stats?.int),
            cha: clampStat(raw.stats?.cha),
            hp: clampStat(raw.stats?.hp, 0, 9999),
        };
        const desc = typeof raw.desc === 'string' && raw.desc.trim()
            ? raw.desc.trim().slice(0, 180)
            : 'A unique item forged during your adventure.';

        const fallbackKey = (typeof raw.icon === 'string' && ITEM_TEMPLATES[raw.icon])
            ? raw.icon
            : FALLBACK_ICON_BY_SLOT[slotType];

        const cleanGrid = Array.isArray(raw.grid)
            ? raw.grid.filter((r) => typeof r === 'string').slice(0, 16).map((r) => r.slice(0, 16))
            : null;

        const customUrl = cleanGrid ? bakeCustomGridUrl(cleanGrid, PAL) : null;
        const usedCustomArt = Boolean(customUrl);
        const dataUrl = customUrl || ITEM_TEMPLATES[fallbackKey].dataUrl;

        return {
            id,
            runtime: {
                name,
                slotType,
                typeLabel,
                color,
                stats,
                desc,
                icon: fallbackKey,
                grid: usedCustomArt ? cleanGrid : null,
                dataUrl,
                isCustom: true,
                usedCustomArt,
            },
        };
    }

    function extractCreateItemTags(text) {
        const found = [];
        const marker = '[CREATE_ITEM:';
        const upper = text.toUpperCase();
        let pos = 0;

        while (pos < text.length) {
            const start = upper.indexOf(marker, pos);
            if (start === -1) break;

            let i = start + marker.length;
            while (i < text.length && /\s/.test(text[i])) i++;
            if (text[i] !== '{') {
                pos = start + marker.length;
                continue;
            }

            let depth = 0;
            let inString = false;
            let escaped = false;
            const jsonStart = i;
            let jsonEnd = -1;

            for (; i < text.length; i++) {
                const ch = text[i];
                if (inString) {
                    if (escaped) escaped = false;
                    else if (ch === '\\') escaped = true;
                    else if (ch === '"') inString = false;
                } else {
                    if (ch === '"') inString = true;
                    else if (ch === '{') depth++;
                    else if (ch === '}') {
                        depth--;
                        if (depth === 0) {
                            jsonEnd = i + 1;
                            break;
                        }
                    }
                }
            }

            if (jsonEnd === -1) {
                found.push({ ok: false, error: 'Unclosed JSON in CREATE_ITEM tag.' });
                break;
            }

            let closeIdx = jsonEnd;
            while (closeIdx < text.length && /\s/.test(text[closeIdx])) closeIdx++;
            if (text[closeIdx] !== ']') {
                found.push({ ok: false, error: 'Missing closing ] in CREATE_ITEM tag.' });
                pos = jsonEnd;
                continue;
            }

            found.push({ ok: true, rawJson: text.slice(jsonStart, jsonEnd) });
            pos = closeIdx + 1;
        }
        return found;
    }

    // ---------- SillyTavern Helpers & Persistence ----------

    function getCtx() {
        return window.SillyTavern?.getContext?.() || null;
    }

    function hasActiveChat(ctx) {
        return Boolean(ctx && ctx.chatMetadata && (ctx.chatId || ctx.groupId));
    }

    function getPromptTemplate() {
        const ctx = getCtx();
        const saved = ctx?.extensionSettings?.[EXT_KEY]?.promptTemplate;
        return typeof saved === 'string' ? saved : DEFAULT_PROMPT_TEMPLATE;
    }

    function savePromptTemplate(newTemplate) {
        const ctx = getCtx();
        if (!ctx?.extensionSettings) return false;
        if (!ctx.extensionSettings[EXT_KEY]) {
            ctx.extensionSettings[EXT_KEY] = {};
        }
        ctx.extensionSettings[EXT_KEY].promptTemplate = newTemplate;
        if (typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        }
        syncInventoryPrompt();
        return true;
    }

    function sanitizeEntry(entry) {
        if (!entry || typeof entry !== 'object') return null;
        const validId = resolveItemId(entry.id);
        if (!validId) return null;
        const qty = Math.max(1, Math.floor(Number(entry.qty) || 1));
        return { id: validId, qty };
    }

    function resetStateToDefaults() {
        customItems = {};
        baseStats = { ...DEFAULT_BASE_STATS };
        EQUIP_KEYS.forEach((k) => {
            equipped[k] = null;
        });
        for (let i = 0; i < BAG_SIZE; i++) {
            const def = DEFAULT_BAG[i];
            bag[i] = def ? { id: def.id, qty: def.qty } : null;
        }
        lastActionResult = '';
    }

    function getTotals() {
        let gearAtk = 0, gearDef = 0, gearMag = 0;
        let gearStr = 0, gearDex = 0, gearInt = 0, gearCha = 0, gearHp = 0;

        EQUIP_KEYS.forEach((k) => {
            const entry = equipped[k];
            if (!entry) return;
            const s = getItemTemplate(entry.id)?.stats;
            if (!s) return;
            gearAtk += s.atk || 0;
            gearDef += s.def || 0;
            gearMag += s.mag || 0;
            gearStr += s.str || 0;
            gearDex += s.dex || 0;
            gearInt += s.int || 0;
            gearCha += s.cha || 0;
            gearHp += s.hp || 0;
        });

        const str = baseStats.str + gearStr;
        const dex = baseStats.dex + gearDex;
        const int = baseStats.int + gearInt;
        const cha = baseStats.cha + gearCha;
        const maxHp = Math.max(1, baseStats.hp + gearHp);

        const physMult = Math.max(0.2, 1 + 0.02 * (str - 10));
        const magMult = Math.max(0.2, 1 + 0.02 * (int - 10));
        const atkSpeed = Number(Math.min(4.0, Math.max(0.2, 1.0 * (1 + 0.02 * (dex - 10)))).toFixed(2));

        const physAtk = Math.round((5 + gearAtk) * physMult);
        const magAtk = Math.round(gearMag * magMult);
        const atk = physAtk + magAtk;
        const def = 2 + gearDef;

        return { str, dex, int, cha, maxHp, physAtk, magAtk, atk, def, atkSpeed };
    }

    function buildInventoryBlock() {
        const slotLine = (key, label) => {
            const entry = equipped[key];
            const tmpl = entry ? getItemTemplate(entry.id) : null;
            return `${label}: ${tmpl ? tmpl.name : 'None'}`;
        };

        const t = getTotals();
        const usedSlots = bag.filter(Boolean).length;
        const bagItems = bag
            .filter(Boolean)
            .map((item) => {
                const name = getItemTemplate(item.id)?.name || item.id;
                return item.qty > 1 ? `${name} x${item.qty}` : name;
            });

        const lines = [
            '[INVENTORY]',
            slotLine('weapon1', 'Weapon 1'),
            slotLine('weapon2', 'Weapon 2'),
            slotLine('armor', 'Armor'),
            slotLine('acc1', 'Accessory 1'),
            slotLine('acc2', 'Accessory 2'),
            `Stats: STR ${t.str}, DEX ${t.dex}, INT ${t.int}, CHA ${t.cha}, HP ${t.maxHp}`,
            `Combat: ATK ${t.atk} (Phys ${t.physAtk} + Mag ${t.magAtk}) | Atk/s ${t.atkSpeed.toFixed(2)} | DEF ${t.def}`,
            `Bag (${usedSlots}/${BAG_SIZE} slots): ${bagItems.length ? bagItems.join(', ') : 'Empty'}`,
        ];

        if (lastActionResult) {
            lines.push(`Last Action Result: ${lastActionResult}`);
        }
        return lines.join('\n');
    }

    function buildItemIdList() {
        const builtInIds = Object.entries(ITEM_TEMPLATES).map(([id, t]) => `${id} (${t.name})`);
        const customIds = Object.entries(customItems).map(([id, t]) => `${id} (${t.name})`);
        return [...builtInIds, ...customIds].join(', ');
    }

    function buildInventoryPrompt() {
        const template = getPromptTemplate();
        return template
            .replaceAll('{{INVENTORY}}', buildInventoryBlock())
            .replaceAll('{{ITEM_IDS}}', buildItemIdList());
    }

    function syncInventoryPrompt() {
        const ctx = getCtx();
        if (typeof ctx?.setExtensionPrompt !== 'function') return;

        if (!hasActiveChat(ctx)) {
            ctx.setExtensionPrompt(EXT_KEY, '', 1, 0, false, 0);
            return;
        }

        // position 1 = IN_CHAT (hidden in prompt, invisible in chat), depth 0, role 0 = SYSTEM
        ctx.setExtensionPrompt(EXT_KEY, buildInventoryPrompt(), 1, 0, false, 0);
    }

    function saveInventory() {
        const ctx = getCtx();
        if (!hasActiveChat(ctx)) {
            syncInventoryPrompt();
            return false;
        }

        const cleanEquipped = {};
        EQUIP_KEYS.forEach((k) => {
            cleanEquipped[k] = equipped[k] ? { id: equipped[k].id, qty: equipped[k].qty } : null;
        });

        const cleanCustom = {};
        Object.entries(customItems).forEach(([id, t]) => {
            cleanCustom[id] = {
                name: t.name,
                slotType: t.slotType,
                typeLabel: t.typeLabel,
                color: t.color,
                stats: { ...t.stats },
                desc: t.desc,
                icon: t.icon,
                grid: t.grid || null,
            };
        });

        ctx.chatMetadata[EXT_KEY] = {
            version: 3,
            baseStats: { ...baseStats },
            customItems: cleanCustom,
            equipped: cleanEquipped,
            bag: bag.map((item) => (item ? { id: item.id, qty: item.qty } : null)),
            lastResult: lastActionResult,
        };

        if (typeof ctx.saveMetadataDebounced === 'function') {
            ctx.saveMetadataDebounced();
        } else if (typeof ctx.saveMetadata === 'function') {
            ctx.saveMetadata();
        }

        syncInventoryPrompt();
        return true;
    }

    function loadInventory() {
        const ctx = getCtx();
        const saved = hasActiveChat(ctx) ? ctx.chatMetadata[EXT_KEY] : null;

        if (saved && typeof saved === 'object') {
            baseStats = sanitizeBaseStats(saved.baseStats);

            customItems = {};
            if (saved.customItems && typeof saved.customItems === 'object') {
                Object.entries(saved.customItems).forEach(([rawKey, rawDef]) => {
                    const built = buildCustomItem({ ...rawDef, id: rawKey });
                    if (built) customItems[built.id] = built.runtime;
                });
            }

            EQUIP_KEYS.forEach((k) => {
                equipped[k] = sanitizeEntry(saved.equipped?.[k]);
            });
            for (let i = 0; i < BAG_SIZE; i++) {
                bag[i] = sanitizeEntry(saved.bag?.[i]);
            }
            lastActionResult = typeof saved.lastResult === 'string' ? saved.lastResult : '';
        } else {
            resetStateToDefaults();
        }

        if (selection.area === 'bag' && (selection.key < 0 || selection.key >= BAG_SIZE)) {
            selection = { area: 'bag', key: 0 };
        }
        if (overlayEl) renderAll();
        syncInventoryPrompt();
    }

    // ---------- AI Tag Execution & Validation ----------

    function showGlobalToast(msg, isWarn = false) {
        if (!globalToastEl) {
            globalToastEl = document.createElement('div');
            globalToastEl.id = 'st-inv-global-toast';
            globalToastEl.setAttribute('role', 'status');
            globalToastEl.setAttribute('aria-live', 'polite');
            document.body.appendChild(globalToastEl);
        }
        globalToastEl.textContent = msg;
        globalToastEl.className = 'show' + (isWarn ? ' warn' : '');
        clearTimeout(globalToastTimer);
        globalToastTimer = setTimeout(() => {
            globalToastEl.className = '';
        }, 3500);
    }

    function addItemToBag(rawId, rawQty) {
        const id = resolveItemId(rawId);
        if (!id) return { ok: false, message: `FAILED: Unknown item "${rawId}".` };

        const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
        const name = getItemTemplate(id).name;

        if (isStackable(id)) {
            const existingIdx = bag.findIndex((b) => b && b.id === id);
            if (existingIdx !== -1) {
                bag[existingIdx].qty += qty;
                return { ok: true, message: `Added ${qty}x ${name} (${bag[existingIdx].qty} total).` };
            }
            const emptyIdx = bag.findIndex((b) => b === null);
            if (emptyIdx === -1) {
                return { ok: false, message: `FAILED: Bag is full, could not add ${qty}x ${name}.` };
            }
            bag[emptyIdx] = { id, qty };
            return { ok: true, message: `Added ${qty}x ${name}.` };
        }

        let added = 0;
        for (let i = 0; i < qty; i++) {
            const emptyIdx = bag.findIndex((b) => b === null);
            if (emptyIdx === -1) break;
            bag[emptyIdx] = { id, qty: 1 };
            added++;
        }

        if (added === 0) return { ok: false, message: `FAILED: Bag is full, could not add ${name}.` };
        if (added < qty) return { ok: false, message: `Added ${added}/${qty}x ${name} (bag filled up).` };
        return { ok: true, message: `Added ${added > 1 ? `${added}x ` : ''}${name}.` };
    }

    function removeItemFromBag(rawId, rawQty) {
        const id = resolveItemId(rawId);
        if (!id) return { ok: false, message: `FAILED: Unknown item "${rawId}".` };

        const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
        const name = getItemTemplate(id).name;

        const owned = bag.reduce((sum, item) => sum + (item && item.id === id ? item.qty : 0), 0);
        if (owned < qty) {
            return { ok: false, message: `FAILED: Not enough ${name} in bag (have ${owned}, need ${qty}).` };
        }

        let remaining = qty;
        for (let i = 0; i < bag.length && remaining > 0; i++) {
            const item = bag[i];
            if (!item || item.id !== id) continue;
            const take = Math.min(item.qty, remaining);
            item.qty -= take;
            remaining -= take;
            if (item.qty <= 0) bag[i] = null;
        }

        return { ok: true, message: `Removed ${qty > 1 ? `${qty}x ` : ''}${name} (${owned - qty} left in bag).` };
    }

    function createAndAddCustomItem(rawJson) {
        let parsed;
        try {
            parsed = JSON.parse(rawJson);
        } catch (err) {
            return { ok: false, message: `FAILED: Invalid CREATE_ITEM JSON (${err.message}).` };
        }

        const built = buildCustomItem(parsed);
        if (!built) return { ok: false, message: 'FAILED: Invalid custom item data.' };

        const qty = Math.max(1, Math.min(999, Math.floor(Number(parsed.qty) || 1)));
        const hadPrev = Object.prototype.hasOwnProperty.call(customItems, built.id);
        const prevRuntime = customItems[built.id];

        customItems[built.id] = built.runtime;
        const addResult = addItemToBag(built.id, qty);

        if (!addResult.ok && !hadPrev && addResult.message.includes('Bag is full')) {
            delete customItems[built.id];
            return { ok: false, message: `FAILED: Bag is full, could not create ${built.runtime.name}.` };
        }
        if (!addResult.ok && hadPrev && !addResult.message.includes('filled up')) {
            customItems[built.id] = prevRuntime;
        }

        const artNote = built.runtime.usedCustomArt ? 'custom pixel art' : 'fallback icon';
        return {
            ok: addResult.ok,
            message: addResult.ok
                ? `Created ${built.runtime.name} (${artNote})! ${addResult.message}`
                : addResult.message,
        };
    }

    function processMessageTags(messageIndex) {
        const ctx = getCtx();
        if (!hasActiveChat(ctx) || !Array.isArray(ctx.chat)) return;

        const idx = typeof messageIndex === 'number' ? messageIndex : ctx.chat.length - 1;
        const msg = ctx.chat[idx];
        if (!msg || msg.is_user || msg.is_system || typeof msg.mes !== 'string') return;

        if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
        if (msg.extra[EXT_KEY]?.processed) return;

        const createTags = extractCreateItemTags(msg.mes);
        const matches = [...msg.mes.matchAll(TAG_REGEX)];
        if (createTags.length === 0 && matches.length === 0) return;

        const removes = [];
        const adds = [];
        for (const match of matches) {
            const action = match[1].toUpperCase();
            const rawId = match[2];
            const rawQty = match[3] ? Number(match[3]) : 1;
            if (action === 'REMOVE_ITEM') removes.push({ rawId, rawQty });
            else adds.push({ rawId, rawQty });
        }

        const results = [];
        let hasFailure = false;

        const needed = {};
        for (const { rawId, rawQty } of removes) {
            const id = resolveItemId(rawId);
            if (!id) {
                results.push(`FAILED: Unknown item "${rawId}".`);
                hasFailure = true;
                continue;
            }
            const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
            needed[id] = (needed[id] || 0) + qty;
        }

        for (const [id, needQty] of Object.entries(needed)) {
            const owned = bag.reduce((sum, item) => sum + (item && item.id === id ? item.qty : 0), 0);
            if (owned < needQty) {
                results.push(`FAILED: Not enough ${getItemTemplate(id).name} (have ${owned}, need ${needQty}).`);
                hasFailure = true;
            }
        }

        if (hasFailure) {
            if (adds.length > 0 || createTags.length > 0) {
                results.push('Trade cancelled — no items were added or removed.');
            }
        } else {
            for (const { rawId, rawQty } of removes) {
                results.push(removeItemFromBag(rawId, rawQty).message);
            }
            for (const { rawId, rawQty } of adds) {
                const outcome = addItemToBag(rawId, rawQty);
                results.push(outcome.message);
                if (!outcome.ok) hasFailure = true;
            }
            for (const tag of createTags) {
                if (!tag.ok) {
                    results.push(`FAILED: ${tag.error}`);
                    hasFailure = true;
                    continue;
                }
                const outcome = createAndAddCustomItem(tag.rawJson);
                results.push(outcome.message);
                if (!outcome.ok) hasFailure = true;
            }
        }

        msg.extra[EXT_KEY] = { processed: true };
        lastActionResult = results.join(' | ');

        saveInventory();
        if (typeof ctx.saveChatDebounced === 'function') {
            ctx.saveChatDebounced();
        }
        if (overlayEl) renderAll();
        showGlobalToast(lastActionResult, hasFailure);
    }

    // ---------- Cloud Position Persistence ----------

    function clampCloudPos(left, top) {
        if (!cloudEl) return { left, top };
        const maxLeft = Math.max(0, window.innerWidth - cloudEl.offsetWidth);
        const maxTop = Math.max(24, window.innerHeight - cloudEl.offsetHeight);
        return {
            left: Math.max(0, Math.min(maxLeft, left)),
            top: Math.max(24, Math.min(maxTop, top)),
        };
    }

    function saveCloudPos(left, top) {
        const ctx = getCtx();
        if (!ctx?.extensionSettings) return;
        if (!ctx.extensionSettings[EXT_KEY]) ctx.extensionSettings[EXT_KEY] = {};
        ctx.extensionSettings[EXT_KEY].cloudPos = {
            left: Math.round(left),
            top: Math.round(top),
        };
        if (typeof ctx.saveSettingsDebounced === 'function') ctx.saveSettingsDebounced();
    }

    function applySavedCloudPos() {
        if (!cloudEl) return;
        const ctx = getCtx();
        const pos = ctx?.extensionSettings?.[EXT_KEY]?.cloudPos;
        if (!pos || typeof pos.left !== 'number' || typeof pos.top !== 'number') return;

        const clamped = clampCloudPos(pos.left, pos.top);
        cloudEl.style.left = `${clamped.left}px`;
        cloudEl.style.top = `${clamped.top}px`;
    }

    function bindSillyTavernEvents() {
        if (eventsBound) return;
        const ctx = getCtx();
        if (!ctx?.eventSource || !ctx?.event_types) return;

        if (ctx.event_types.CHAT_CHANGED) {
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, () => loadInventory());
        }
        if (ctx.event_types.APP_READY) {
            ctx.eventSource.on(ctx.event_types.APP_READY, () => {
                applySavedCloudPos();
                loadInventory();
            });
        }
        if (ctx.event_types.GENERATION_STARTED) {
            ctx.eventSource.on(ctx.event_types.GENERATION_STARTED, () => syncInventoryPrompt());
        }
        if (ctx.event_types.MESSAGE_RECEIVED) {
            ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, (idx) => processMessageTags(idx));
        }
        eventsBound = true;
    }

    // ---------- Inventory UI & Actions ----------

    function formatStats(s) {
        const parts = [];
        if (s.atk) parts.push(`+${s.atk} ATK`);
        if (s.mag) parts.push(`+${s.mag} MAG`);
        if (s.def) parts.push(`+${s.def} DEF`);
        if (s.str) parts.push(`+${s.str} STR`);
        if (s.dex) parts.push(`+${s.dex} DEX`);
        if (s.int) parts.push(`+${s.int} INT`);
        if (s.cha) parts.push(`+${s.cha} CHA`);
        if (s.hp) parts.push(`+${s.hp} HP`);
        return parts.length ? parts.join('  •  ') : 'No combat stats';
    }

    function showToast(msg, isWarn = false) {
        if (!ui.toast) return;
        ui.toast.textContent = msg;
        ui.toast.className = 'st-inv-toast show' + (isWarn ? ' warn' : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            ui.toast.className = 'st-inv-toast';
        }, 2200);
    }

    function showPromptToast(msg, isWarn = false) {
        if (!ui.promptToast) return;
        ui.promptToast.textContent = msg;
        ui.promptToast.className = 'st-inv-toast show' + (isWarn ? ' warn' : '');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            ui.promptToast.className = 'st-inv-toast';
        }, 2200);
    }

    function getCompatibleSlots(slotType) {
        if (slotType === 'weapon') return ['weapon1', 'weapon2'];
        if (slotType === 'armor') return ['armor'];
        if (slotType === 'acc') return ['acc1', 'acc2'];
        return [];
    }

    function equipFromBag(bagIdx, forcedSlot = null) {
        const entry = bag[bagIdx];
        if (!entry) return;
        const tmpl = getItemTemplate(entry.id);
        if (!tmpl) return;

        if (tmpl.slotType === 'consumable') {
            entry.qty--;
            if (entry.qty <= 0) bag[bagIdx] = null;
            lastActionResult = `Player used ${tmpl.name}.`;
            const saved = saveInventory();
            showToast(`Used ${tmpl.name}${saved ? '' : ' (open a chat to save)'}`, !saved);
            renderAll();
            return;
        }

        const compatible = getCompatibleSlots(tmpl.slotType);
        if (!compatible.length) return;

        let targetSlot = forcedSlot && compatible.includes(forcedSlot) ? forcedSlot : null;
        if (!targetSlot) {
            targetSlot = compatible.find((k) => !equipped[k]) || compatible[0];
        }

        const previous = equipped[targetSlot];

        if (entry.qty > 1) {
            if (previous) {
                const emptyIdx = bag.findIndex((b) => b === null);
                if (emptyIdx === -1) {
                    showToast('Bag full — cannot swap stack!', true);
                    return;
                }
                bag[emptyIdx] = previous;
            }
            entry.qty--;
            equipped[targetSlot] = { id: entry.id, qty: 1 };
        } else {
            equipped[targetSlot] = entry;
            bag[bagIdx] = previous || null;
        }

        selection = { area: 'equip', key: targetSlot };
        lastActionResult = `Player equipped ${tmpl.name} in ${EQUIP_LABEL[targetSlot]}.`;
        const saved = saveInventory();
        showToast(
            `${previous ? 'Swapped' : 'Equipped'} ${tmpl.name} → ${EQUIP_LABEL[targetSlot]}${saved ? '' : ' (open a chat to save)'}`,
            !saved
        );
        renderAll();
    }

    function unequipSlot(slotKey) {
        const entry = equipped[slotKey];
        if (!entry) return;
        const emptyIdx = bag.findIndex((b) => b === null);
        if (emptyIdx === -1) {
            showToast('Bag is full!', true);
            return;
        }
        const tmpl = getItemTemplate(entry.id);
        bag[emptyIdx] = entry;
        equipped[slotKey] = null;
        selection = { area: 'bag', key: emptyIdx };
        lastActionResult = `Player unequipped ${tmpl ? tmpl.name : entry.id} from ${EQUIP_LABEL[slotKey]}.`;
        const saved = saveInventory();
        showToast(`Unequipped ${tmpl ? tmpl.name : entry.id}${saved ? '' : ' (open a chat to save)'}`, !saved);
        renderAll();
    }

    function updateTotals() {
        const t = getTotals();

        // Sync editable base-stat inputs (only if user isn't actively typing in them)
        const statMap = {
            str: ui.statStr,
            dex: ui.statDex,
            int: ui.statInt,
            cha: ui.statCha,
            hp: ui.statHp,
        };
        Object.entries(statMap).forEach(([k, el]) => {
            if (el && document.activeElement !== el) {
                el.value = baseStats[k];
            }
        });

        ui.totAtk.textContent = `${t.atk}`;
        ui.totPhys.textContent = `${t.physAtk}`;
        ui.totMag.textContent = `${t.magAtk}`;
        ui.totAspd.textContent = t.atkSpeed.toFixed(2);
        ui.totDef.textContent = `${t.def}`;
        ui.totHp.textContent = `${t.maxHp}`;
    }

    function updateSlotVisual(slotRef, entry, ghostUrl, labelPrefix, isActive, isCompatible) {
        const { btn, img, qty } = slotRef;
        btn.className = 'st-inv-slot' + (isActive ? ' active' : '') + (isCompatible ? ' highlight' : '');

        const tmpl = entry ? getItemTemplate(entry.id) : null;
        if (entry && tmpl) {
            if (img.getAttribute('src') !== tmpl.dataUrl) img.src = tmpl.dataUrl;
            img.style.display = 'block';
            img.alt = tmpl.name;
            btn.setAttribute('aria-label', `${labelPrefix}: ${tmpl.name}${entry.qty > 1 ? ` (x${entry.qty})` : ''}`);
            if (entry.qty > 1) {
                qty.textContent = entry.qty;
                qty.style.display = 'block';
            } else {
                qty.style.display = 'none';
            }
        } else if (ghostUrl) {
            if (img.getAttribute('src') !== ghostUrl) img.src = ghostUrl;
            img.style.display = 'block';
            img.alt = '';
            qty.style.display = 'none';
            btn.setAttribute('aria-label', `${labelPrefix}: Empty`);
        } else {
            img.removeAttribute('src');
            img.style.display = 'none';
            qty.style.display = 'none';
            btn.setAttribute('aria-label', `${labelPrefix}: Empty`);
        }
    }

    function renderInspector() {
        const entry = selection.area === 'bag' ? bag[selection.key] : equipped[selection.key];
        const tmpl = entry ? getItemTemplate(entry.id) : null;
        const bagFull = bag.every((b) => b !== null);

        ui.actionBtn.style.display = 'block';
        ui.altBtn.style.display = 'none';

        if (!entry || !tmpl) {
            ui.zoom.removeAttribute('src');
            ui.zoom.style.visibility = 'hidden';
            ui.name.textContent = 'Empty Slot';
            ui.name.style.color = '#8f87aa';
            ui.type.textContent = selection.area === 'equip' ? EQUIP_LABEL[selection.key] : 'Bag Slot';
            ui.stat.textContent = '';
            ui.desc.textContent = 'Tap any item in your bag to inspect or equip it.';
            ui.actionBtn.disabled = true;
            ui.actionBtn.textContent = 'Equip';
            ui.actionBtn.className = 'st-inv-btn';
            ui.actionBtn.onclick = null;
            return;
        }

        if (ui.zoom.getAttribute('src') !== tmpl.dataUrl) ui.zoom.src = tmpl.dataUrl;
        ui.zoom.style.visibility = 'visible';
        ui.zoom.alt = tmpl.name;
        ui.name.textContent = tmpl.name;
        ui.name.style.color = tmpl.color;
        ui.type.textContent = entry.qty > 1 ? `${tmpl.typeLabel} (x${entry.qty})` : tmpl.typeLabel;
        ui.stat.textContent = formatStats(tmpl.stats);
        ui.desc.textContent = tmpl.desc;

        if (selection.area === 'equip') {
            ui.actionBtn.disabled = bagFull;
            ui.actionBtn.textContent = bagFull ? 'Bag Full' : 'Unequip';
            ui.actionBtn.className = 'st-inv-btn unequip';
            ui.actionBtn.onclick = () => unequipSlot(selection.key);
        } else if (tmpl.slotType === 'consumable') {
            ui.actionBtn.disabled = false;
            ui.actionBtn.textContent = 'Use';
            ui.actionBtn.className = 'st-inv-btn';
            ui.actionBtn.onclick = () => equipFromBag(selection.key);
        } else if (['weapon', 'armor', 'acc'].includes(tmpl.slotType)) {
            const compat = getCompatibleSlots(tmpl.slotType);
            const allFull = compat.length === 2 && compat.every((k) => equipped[k] !== null);

            if (allFull) {
                ui.actionBtn.disabled = false;
                ui.actionBtn.textContent = `Swap ${EQUIP_LABEL[compat[0]]}`;
                ui.actionBtn.className = 'st-inv-btn';
                ui.actionBtn.onclick = () => equipFromBag(selection.key, compat[0]);

                ui.altBtn.style.display = 'block';
                ui.altBtn.textContent = `Swap ${EQUIP_LABEL[compat[1]]}`;
                ui.altBtn.onclick = () => equipFromBag(selection.key, compat[1]);
            } else {
                ui.actionBtn.disabled = false;
                ui.actionBtn.textContent = 'Equip';
                ui.actionBtn.className = 'st-inv-btn';
                ui.actionBtn.onclick = () => equipFromBag(selection.key);
            }
        } else {
            ui.actionBtn.disabled = true;
            ui.actionBtn.textContent = 'Cannot Equip';
            ui.actionBtn.className = 'st-inv-btn';
            ui.actionBtn.onclick = null;
        }
    }

    function renderPromptEditor() {
        if (!ui.promptText) return;
        if (document.activeElement !== ui.promptText) {
            ui.promptText.value = getPromptTemplate();
        }
        ui.promptPreview.textContent = buildInventoryPrompt();
    }

    function setPromptEditorVisible(open) {
        promptEditorOpen = open;
        ui.body.style.display = open ? 'none' : 'grid';
        ui.promptPane.style.display = open ? 'flex' : 'none';
        ui.editPromptBtn.classList.toggle('active', open);
        ui.title.textContent = open ? 'Hidden AI Prompt Editor' : 'Equipment & Inventory';
        if (open) renderPromptEditor();
    }

    function renderAll() {
        let selectedSlotType = null;
        if (selection.area === 'bag' && bag[selection.key]) {
            selectedSlotType = getItemTemplate(bag[selection.key].id)?.slotType || null;
        }

        EQUIP_KEYS.forEach((key) => {
            const expected = EQUIP_TYPE[key];
            updateSlotVisual(
                equipEls[key],
                equipped[key],
                SLOT_GHOSTS[expected],
                EQUIP_LABEL[key],
                selection.area === 'equip' && selection.key === key,
                selectedSlotType === expected
            );
        });

        bag.forEach((entry, idx) => {
            updateSlotVisual(
                bagEls[idx],
                entry,
                null,
                `Bag Slot ${idx + 1}`,
                selection.area === 'bag' && selection.key === idx,
                false
            );
        });

        updateTotals();
        renderInspector();
        if (promptEditorOpen) renderPromptEditor();
    }

    function makeSlotButton() {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'st-inv-slot';

        const img = document.createElement('img');
        img.className = 'st-inv-icon';
        img.draggable = false;
        btn.appendChild(img);

        const qty = document.createElement('span');
        qty.className = 'st-inv-qty';
        qty.style.display = 'none';
        btn.appendChild(qty);

        return { btn, img, qty };
    }

    function createInventoryUI() {
        if (document.getElementById('st-inv-overlay')) return;

        overlayEl = document.createElement('div');
        overlayEl.id = 'st-inv-overlay';
        overlayEl.setAttribute('aria-hidden', 'true');
        overlayEl.innerHTML = `
            <div class="st-inv-panel" role="dialog" aria-modal="true" aria-label="Inventory">
                <div class="st-inv-header">
                    <span class="st-inv-title" id="st-inv-title">Equipment &amp; Inventory</span>
                    <div class="st-inv-header-actions">
                        <button type="button" class="st-inv-close" id="st-inv-edit-prompt" title="Edit Hidden Prompt" aria-label="Edit Hidden Prompt">&#9998;</button>
                        <button type="button" class="st-inv-close" id="st-inv-open-arena" title="Open Combat Arena" aria-label="Open Combat Arena">&#9876;</button>
                        <button type="button" class="st-inv-close" id="st-inv-close" aria-label="Close inventory">&times;</button>
                    </div>
                </div>

                <div class="st-inv-body" id="st-inv-body">
                    <div class="st-inv-left">
                        <div class="st-inv-equip-box">
                            <div class="st-inv-section-title">Equipment Slots</div>
                            <div class="st-inv-equip-rows">
                                <div class="st-inv-equip-group">
                                    <div class="st-inv-group-label">Weapons (2)</div>
                                    <div class="st-inv-group-slots" id="st-inv-g-weapons"></div>
                                </div>
                                <div class="st-inv-equip-group">
                                    <div class="st-inv-group-label">Armor (1)</div>
                                    <div class="st-inv-group-slots" id="st-inv-g-armor"></div>
                                </div>
                                <div class="st-inv-equip-group">
                                    <div class="st-inv-group-label">Accessories (2)</div>
                                    <div class="st-inv-group-slots" id="st-inv-g-acc"></div>
                                </div>
                            </div>

                            <div class="st-inv-core-stats">
                                <label class="st-inv-sfield"><span>STR</span><input type="number" id="st-inv-base-str" min="1" max="999" value="10" /></label>
                                <label class="st-inv-sfield"><span>DEX</span><input type="number" id="st-inv-base-dex" min="1" max="999" value="10" /></label>
                                <label class="st-inv-sfield"><span>INT</span><input type="number" id="st-inv-base-int" min="1" max="999" value="10" /></label>
                                <label class="st-inv-sfield"><span>CHA</span><input type="number" id="st-inv-base-cha" min="1" max="999" value="10" /></label>
                                <label class="st-inv-sfield"><span>HP</span><input type="number" id="st-inv-base-hp" min="1" max="999999" value="200" /></label>
                            </div>

                            <div class="st-inv-stats">
                                <span class="st-inv-atk">ATK: <span id="st-inv-tot-atk">5</span> <small>(<span id="st-inv-tot-phys">5</span>P+<span id="st-inv-tot-mag">0</span>M)</small></span>
                                <span class="st-inv-aspd">Atk/s: <span id="st-inv-tot-aspd">1.00</span></span>
                                <span class="st-inv-def">DEF: <span id="st-inv-tot-def">2</span></span>
                                <span class="st-inv-hp">HP: <span id="st-inv-tot-hp">200</span></span>
                            </div>
                        </div>

                        <div class="st-inv-section-title">Inventory Bag</div>
                        <div class="st-inv-bag-grid" id="st-inv-bag-grid"></div>
                        <div class="st-inv-hint">STR=Phys &bull; INT=Mag &bull; DEX=Atk/s &bull; CHA=RP/Shop &bull; Saved per chat.</div>
                    </div>

                    <div class="st-inv-inspector">
                        <div class="st-inv-section-title">Item Inspector</div>
                        <div class="st-inv-preview">
                            <img id="st-inv-zoom" class="st-inv-zoom" alt="" draggable="false" />
                            <div>
                                <div id="st-inv-name" class="st-inv-name"></div>
                                <div id="st-inv-type" class="st-inv-type"></div>
                            </div>
                        </div>
                        <div id="st-inv-stat" class="st-inv-stat"></div>
                        <div id="st-inv-desc" class="st-inv-desc"></div>
                        <div class="st-inv-actions">
                            <button type="button" id="st-inv-action" class="st-inv-btn">Equip</button>
                            <button type="button" id="st-inv-alt" class="st-inv-btn alt" style="display:none;"></button>
                        </div>
                        <div id="st-inv-toast" class="st-inv-toast" role="status" aria-live="polite"></div>
                    </div>
                </div>

                <div class="st-inv-prompt-pane" id="st-inv-prompt-pane" style="display:none;">
                    <div class="st-inv-prompt-note">
                        This hidden prompt is injected before every AI reply (invisible in chat).
                        Placeholders: <code>{{INVENTORY}}</code> (live gear, stats &amp; bag) and <code>{{ITEM_IDS}}</code> (valid item IDs).
                    </div>
                    <textarea id="st-inv-prompt-text" class="st-inv-prompt-text" rows="10" spellcheck="false"></textarea>
                    <div class="st-inv-prompt-btns">
                        <button type="button" id="st-inv-prompt-save" class="st-inv-btn">Save Prompt</button>
                        <button type="button" id="st-inv-prompt-reset" class="st-inv-btn alt">Reset Default</button>
                        <button type="button" id="st-inv-prompt-back" class="st-inv-btn unequip">Back to Bag</button>
                    </div>
                    <div id="st-inv-prompt-toast" class="st-inv-toast" role="status" aria-live="polite"></div>
                    <div class="st-inv-section-title" style="margin-top:8px;">Live Preview (Sent to AI)</div>
                    <pre id="st-inv-prompt-preview" class="st-inv-prompt-preview"></pre>
                </div>
            </div>
        `;

        document.body.appendChild(overlayEl);

        ui = {
            title: document.getElementById('st-inv-title'),
            body: document.getElementById('st-inv-body'),
            editPromptBtn: document.getElementById('st-inv-edit-prompt'),
            openArenaBtn: document.getElementById('st-inv-open-arena'),
            close: document.getElementById('st-inv-close'),
            statStr: document.getElementById('st-inv-base-str'),
            statDex: document.getElementById('st-inv-base-dex'),
            statInt: document.getElementById('st-inv-base-int'),
            statCha: document.getElementById('st-inv-base-cha'),
            statHp: document.getElementById('st-inv-base-hp'),
            totAtk: document.getElementById('st-inv-tot-atk'),
            totPhys: document.getElementById('st-inv-tot-phys'),
            totMag: document.getElementById('st-inv-tot-mag'),
            totAspd: document.getElementById('st-inv-tot-aspd'),
            totDef: document.getElementById('st-inv-tot-def'),
            totHp: document.getElementById('st-inv-tot-hp'),
            zoom: document.getElementById('st-inv-zoom'),
            name: document.getElementById('st-inv-name'),
            type: document.getElementById('st-inv-type'),
            stat: document.getElementById('st-inv-stat'),
            desc: document.getElementById('st-inv-desc'),
            actionBtn: document.getElementById('st-inv-action'),
            altBtn: document.getElementById('st-inv-alt'),
            toast: document.getElementById('st-inv-toast'),
            promptPane: document.getElementById('st-inv-prompt-pane'),
            promptText: document.getElementById('st-inv-prompt-text'),
            promptSave: document.getElementById('st-inv-prompt-save'),
            promptReset: document.getElementById('st-inv-prompt-reset'),
            promptBack: document.getElementById('st-inv-prompt-back'),
            promptToast: document.getElementById('st-inv-prompt-toast'),
            promptPreview: document.getElementById('st-inv-prompt-preview'),
        };

        // Wire editable base stats
        [
            ['str', ui.statStr, 1, 999],
            ['dex', ui.statDex, 1, 999],
            ['int', ui.statInt, 1, 999],
            ['cha', ui.statCha, 1, 999],
            ['hp', ui.statHp, 1, 999999],
        ].forEach(([key, el, min, max]) => {
            el.addEventListener('change', () => {
                baseStats[key] = clampStat(el.value, min, max);
                el.value = baseStats[key];
                const saved = saveInventory();
                updateTotals();
                if (promptEditorOpen) renderPromptEditor();
                showToast(`${key.toUpperCase()} set to ${baseStats[key]}${saved ? '' : ' (open a chat to save)'}`, !saved);
            });
        });

        // Wire hidden prompt editor
        ui.editPromptBtn.addEventListener('click', () => {
            setPromptEditorVisible(!promptEditorOpen);
        });
        ui.promptBack.addEventListener('click', () => setPromptEditorVisible(false));
        ui.promptSave.addEventListener('click', () => {
            const ok = savePromptTemplate(ui.promptText.value);
            renderPromptEditor();
            showPromptToast(ok ? 'Prompt saved & synced!' : 'Could not access SillyTavern settings.', !ok);
        });
        ui.promptReset.addEventListener('click', () => {
            ui.promptText.value = DEFAULT_PROMPT_TEMPLATE;
            savePromptTemplate(DEFAULT_PROMPT_TEMPLATE);
            renderPromptEditor();
            showPromptToast('Prompt reset to default.');
        });
        ui.promptText.addEventListener('input', () => {
            ui.promptPreview.textContent = ui.promptText.value
                .replaceAll('{{INVENTORY}}', buildInventoryBlock())
                .replaceAll('{{ITEM_IDS}}', buildItemIdList());
        });

        const groupMap = {
            weapon1: document.getElementById('st-inv-g-weapons'),
            weapon2: document.getElementById('st-inv-g-weapons'),
            armor: document.getElementById('st-inv-g-armor'),
            acc1: document.getElementById('st-inv-g-acc'),
            acc2: document.getElementById('st-inv-g-acc'),
        };

        EQUIP_KEYS.forEach((key) => {
            const wrap = document.createElement('div');
            wrap.className = 'st-inv-slot-wrap';

            const slotRef = makeSlotButton();
            slotRef.btn.addEventListener('click', () => {
                selection = { area: 'equip', key };
                renderAll();
            });
            slotRef.btn.addEventListener('dblclick', () => unequipSlot(key));

            const tag = document.createElement('span');
            tag.className = 'st-inv-slot-tag';
            tag.textContent = EQUIP_LABEL[key];

            wrap.appendChild(slotRef.btn);
            wrap.appendChild(tag);
            groupMap[key].appendChild(wrap);
            equipEls[key] = slotRef;
        });

        const bagGrid = document.getElementById('st-inv-bag-grid');
        for (let idx = 0; idx < BAG_SIZE; idx++) {
            const slotRef = makeSlotButton();
            slotRef.btn.addEventListener('click', () => {
                selection = { area: 'bag', key: idx };
                renderAll();
            });
            slotRef.btn.addEventListener('dblclick', () => equipFromBag(idx));
            bagGrid.appendChild(slotRef.btn);
            bagEls.push(slotRef);
        }

        ui.openArenaBtn.addEventListener('click', () => {
            toggleInventory(false);
            openCombatArena();
        });
        ui.close.addEventListener('click', () => toggleInventory(false));
        overlayEl.addEventListener('click', (e) => {
            if (e.target === overlayEl) toggleInventory(false);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && overlayEl.classList.contains('open')) {
                toggleInventory(false);
            }
        });
    }

    function toggleInventory(forceOpen) {
        if (!overlayEl) createInventoryUI();
        const shouldOpen = typeof forceOpen === 'boolean'
            ? forceOpen
            : !overlayEl.classList.contains('open');

        overlayEl.classList.toggle('open', shouldOpen);
        overlayEl.setAttribute('aria-hidden', String(!shouldOpen));
        if (shouldOpen) {
            setPromptEditorVisible(false);
            loadInventory();
        }
    }

    function addFloatingCloud() {
        if (document.getElementById('floating-cloud-test')) return;

        cloudEl = document.createElement('div');
        cloudEl.id = 'floating-cloud-test';
        cloudEl.setAttribute('role', 'button');
        cloudEl.setAttribute('aria-label', 'Open Inventory');
        cloudEl.title = 'Tap to open Inventory (drag to move)';
        document.body.appendChild(cloudEl);

        applySavedCloudPos();

        let isDown = false;
        let moved = false;
        let startX = 0;
        let startY = 0;
        let origLeft = 0;
        let origTop = 0;
        const DRAG_THRESHOLD = 8;

        cloudEl.addEventListener('pointerdown', (e) => {
            if (e.button && e.button !== 0) return;

            isDown = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;

            const rect = cloudEl.getBoundingClientRect();
            origLeft = rect.left;
            origTop = rect.top;

            cloudEl.style.left = `${origLeft}px`;
            cloudEl.style.top = `${origTop}px`;
            cloudEl.classList.add('dragging');
            cloudEl.setPointerCapture(e.pointerId);
        });

        cloudEl.addEventListener('pointermove', (e) => {
            if (!isDown) return;

            const dx = e.clientX - startX;
            const dy = e.clientY - startY;

            if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) moved = true;

            if (moved) {
                const clamped = clampCloudPos(origLeft + dx, origTop + dy);
                cloudEl.style.left = `${clamped.left}px`;
                cloudEl.style.top = `${clamped.top}px`;
            }
        });

        function endInteraction(e) {
            if (!isDown) return;
            isDown = false;
            cloudEl.classList.remove('dragging');

            if (cloudEl.hasPointerCapture(e.pointerId)) {
                cloudEl.releasePointerCapture(e.pointerId);
            }

            if (moved) {
                const rect = cloudEl.getBoundingClientRect();
                saveCloudPos(rect.left, rect.top);
            } else {
                cloudEl.classList.remove('tapped');
                void cloudEl.offsetWidth;
                cloudEl.classList.add('tapped');
                toggleInventory();
            }
        }

        cloudEl.addEventListener('pointerup', endInteraction);
        cloudEl.addEventListener('pointercancel', endInteraction);

        window.addEventListener('resize', () => {
            if (!cloudEl) return;
            const rect = cloudEl.getBoundingClientRect();
            const clamped = clampCloudPos(rect.left, rect.top);
            cloudEl.style.left = `${clamped.left}px`;
            cloudEl.style.top = `${clamped.top}px`;
        });
    }

    function init() {
        createInventoryUI();
        addFloatingCloud();
        bindSillyTavernEvents();
        loadInventory();
        initCombat({ getPlayerStats: getTotals });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();