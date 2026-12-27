import { initCombat, openCombatArena } from './combat.js';
(() => {
    const EXT_KEY = 'cloud_rpg_inventory';
    const BAG_SIZE = 12;
    const TAG_REGEX = /\[(ADD_ITEM|REMOVE_ITEM):\s*([a-zA-Z0-9_]+)(?:\s*,\s*(\d+))?\]/gi;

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

        // Ignore blank/garbage grids so fallback icon takes over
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
            desc: 'Balanced steel sword. Fits in either Weapon slot.',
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
            desc: 'Heavy double-bit iron axe for brute melee damage.',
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
            desc: 'Crowned with an ember orb. Boosts spellcasting power.',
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
            desc: 'Gold band set with a blood ruby. Fits in Ring/Necklace/Artifact slots.',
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
            desc: 'Sapphire pendant on a gold chain. Shields the wearer from spells.',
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

    // Per-chat AI-created custom items (rebuilt on loadInventory)
    let customItems = {};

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
        // Never overwrite built-in template IDs
        if (ITEM_TEMPLATES[base]) {
            base = `${base}_custom`;
        }
        return base;
    }

    function clampStat(val) {
        const n = Math.floor(Number(val));
        if (!Number.isFinite(n)) return 0;
        return Math.max(0, Math.min(999, n));
    }

    function sanitizeColor(raw) {
        if (typeof raw !== 'string') return '#78c8ff';
        const trimmed = raw.trim();
        return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : '#78c8ff';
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
            def: {
                name,
                slotType,
                typeLabel,
                color,
                stats,
                desc,
                icon: fallbackKey,
                grid: usedCustomArt ? cleanGrid : null,
            },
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
                    if (escaped) {
                        escaped = false;
                    } else if (ch === '\\') {
                        escaped = true;
                    } else if (ch === '"') {
                        inString = false;
                    }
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

    function sanitizeEntry(entry) {
        if (!entry || typeof entry !== 'object') return null;
        const validId = resolveItemId(entry.id);
        if (!validId) return null;
        const qty = Math.max(1, Math.floor(Number(entry.qty) || 1));
        return { id: validId, qty };
    }

    function resetStateToDefaults() {
        customItems = {};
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
        let atk = 5, def = 2, mag = 0;
        EQUIP_KEYS.forEach((k) => {
            const entry = equipped[k];
            if (!entry) return;
            const tmpl = getItemTemplate(entry.id);
            if (!tmpl) return;
            atk += tmpl.stats.atk;
            def += tmpl.stats.def;
            mag += tmpl.stats.mag;
        });
        return { atk, def, mag };
    }

    function buildInventoryPrompt() {
        const slotLine = (key, label) => {
            const entry = equipped[key];
            const tmpl = entry ? getItemTemplate(entry.id) : null;
            return `${label}: ${tmpl ? tmpl.name : 'None'}`;
        };

        const { atk, def, mag } = getTotals();

        const usedSlots = bag.filter(Boolean).length;
        const bagItems = bag
            .filter(Boolean)
            .map((item) => {
                const name = getItemTemplate(item.id)?.name || item.id;
                return item.qty > 1 ? `${name} x${item.qty}` : name;
            });

        const builtInIds = Object.entries(ITEM_TEMPLATES)
            .map(([id, t]) => `${id} (${t.name})`)
            .join(', ');

        const customIds = Object.entries(customItems)
            .map(([id, t]) => `${id} (${t.name})`)
            .join(', ');

        const lines = [
            '[INVENTORY]',
            slotLine('weapon1', 'Weapon 1'),
            slotLine('weapon2', 'Weapon 2'),
            slotLine('armor', 'Armor'),
            slotLine('acc1', 'Accessory 1'),
            slotLine('acc2', 'Accessory 2'),
            `Stats: ATK ${atk}, DEF ${def}, MAG ${mag}`,
            `Bag (${usedSlots}/${BAG_SIZE} slots): ${bagItems.length ? bagItems.join(', ') : 'Empty'}`,
        ];

        if (lastActionResult) {
            lines.push(`Last Action Result: ${lastActionResult}`);
        }

        lines.push(
            '',
            '[INVENTORY COMMANDS]',
            'Always trust [INVENTORY] above over older chat history.',
            'Output tags ONLY at the very end of your reply when items actually change:',
            '- Add existing item: [ADD_ITEM: item_id, qty]',
            '- Remove existing item: [REMOVE_ITEM: item_id, qty]',
            '- Create brand-new item and add to bag:',
            '  [CREATE_ITEM: {"id":"frost_dagger","name":"Frost Dagger","slotType":"weapon","color":"#78c8ff","stats":{"atk":12,"def":0,"mag":6},"desc":"Blade of glacier ice.","icon":"sword","qty":1,"grid":["...16 strings of 16 chars..."]}]',
            'CREATE_ITEM rules:',
            '- slotType: weapon | armor | acc | consumable | misc (stats 0..999).',
            '- icon (fallback if grid is omitted/invalid): sword, axe, staff, ironArmor, crimsonArmor, ring, amulet, artifact, hpPotion, coins.',
            '- grid (optional): 16 strings of 16 chars using .=empty, K=black outline, f=dark violet, S=dark gray, L=silver, W=white, g=dark gold, G=gold, Y=yellow, b=dark brown, B=brown, t=tan, r=dark red, R=red, p=pink, u=dark blue, U=blue, c=cyan, v=dark green, V=green, e=lime, a=pale cyan, A=ice white.',
            `Valid item_id values: ${builtInIds}${customIds ? `, ${customIds}` : ''}.`
        );

        return lines.join('\n');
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
            version: 2,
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
            // 1. Rebuild custom items BEFORE restoring equipped & bag
            customItems = {};
            if (saved.customItems && typeof saved.customItems === 'object') {
                Object.entries(saved.customItems).forEach(([rawKey, rawDef]) => {
                    const built = buildCustomItem({ ...rawDef, id: rawKey });
                    if (built) {
                        customItems[built.id] = built.runtime;
                    }
                });
            }

            // 2. Restore equipped & bag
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
        if (!id) {
            return { ok: false, message: `FAILED: Unknown item "${rawId}".` };
        }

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

        if (added === 0) {
            return { ok: false, message: `FAILED: Bag is full, could not add ${name}.` };
        }
        if (added < qty) {
            return { ok: false, message: `Added ${added}/${qty}x ${name} (bag filled up).` };
        }
        return { ok: true, message: `Added ${added > 1 ? `${added}x ` : ''}${name}.` };
    }

    function removeItemFromBag(rawId, rawQty) {
        const id = resolveItemId(rawId);
        if (!id) {
            return { ok: false, message: `FAILED: Unknown item "${rawId}".` };
        }

        const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
        const name = getItemTemplate(id).name;

        const owned = bag.reduce((sum, item) => sum + (item && item.id === id ? item.qty : 0), 0);
        if (owned < qty) {
            return {
                ok: false,
                message: `FAILED: Not enough ${name} in bag (have ${owned}, need ${qty}).`,
            };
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

        const left = owned - qty;
        return {
            ok: true,
            message: `Removed ${qty > 1 ? `${qty}x ` : ''}${name} (${left} left in bag).`,
        };
    }

    function createAndAddCustomItem(rawJson) {
        let parsed;
        try {
            parsed = JSON.parse(rawJson);
        } catch (err) {
            return { ok: false, message: `FAILED: Invalid CREATE_ITEM JSON (${err.message}).` };
        }

        const built = buildCustomItem(parsed);
        if (!built) {
            return { ok: false, message: 'FAILED: Invalid custom item data.' };
        }

        const qty = Math.max(1, Math.min(999, Math.floor(Number(parsed.qty) || 1)));
        const hadPrev = Object.prototype.hasOwnProperty.call(customItems, built.id);
        const prevRuntime = customItems[built.id];

        customItems[built.id] = built.runtime;
        const addResult = addItemToBag(built.id, qty);

        // If bag was full and it was brand new, don't leave unused custom data behind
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

        if (!msg.extra || typeof msg.extra !== 'object') {
            msg.extra = {};
        }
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

        // 1. Atomic check: verify every REMOVE_ITEM can be paid BEFORE mutating anything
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

        // 2. Execute all-or-nothing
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
        if (!ctx.extensionSettings[EXT_KEY]) {
            ctx.extensionSettings[EXT_KEY] = {};
        }
        ctx.extensionSettings[EXT_KEY].cloudPos = {
            left: Math.round(left),
            top: Math.round(top),
        };
        if (typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        }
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
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, () => {
                loadInventory();
            });
        }
        if (ctx.event_types.APP_READY) {
            ctx.eventSource.on(ctx.event_types.APP_READY, () => {
                applySavedCloudPos();
                loadInventory();
            });
        }
        if (ctx.event_types.GENERATION_STARTED) {
            ctx.eventSource.on(ctx.event_types.GENERATION_STARTED, () => {
                syncInventoryPrompt();
            });
        }
        if (ctx.event_types.MESSAGE_RECEIVED) {
            ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, (messageIndex) => {
                processMessageTags(messageIndex);
            });
        }
        eventsBound = true;
    }

    // ---------- Inventory UI & Actions ----------

    function formatStats(s) {
        const parts = [];
        if (s.atk) parts.push(`+${s.atk} ATK`);
        if (s.def) parts.push(`+${s.def} DEF`);
        if (s.mag) parts.push(`+${s.mag} MAG`);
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
        const { atk, def, mag } = getTotals();
        ui.totAtk.textContent = atk;
        ui.totDef.textContent = def;
        ui.totMag.textContent = mag;
    }

    function updateSlotVisual(slotRef, entry, ghostUrl, labelPrefix, isActive, isCompatible) {
        const { btn, img, qty } = slotRef;
        btn.className = 'st-inv-slot' + (isActive ? ' active' : '') + (isCompatible ? ' highlight' : '');

        const tmpl = entry ? getItemTemplate(entry.id) : null;
        if (entry && tmpl) {
            if (img.getAttribute('src') !== tmpl.dataUrl) {
                img.src = tmpl.dataUrl;
            }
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
            if (img.getAttribute('src') !== ghostUrl) {
                img.src = ghostUrl;
            }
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

        if (ui.zoom.getAttribute('src') !== tmpl.dataUrl) {
            ui.zoom.src = tmpl.dataUrl;
        }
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
                    <span class="st-inv-title">Equipment &amp; Inventory</span>
                    <button type="button" class="st-inv-close" id="st-inv-close" aria-label="Close inventory">&times;</button>
                </div>

                <div class="st-inv-body">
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
                            <div class="st-inv-stats">
                                <span class="st-inv-atk">ATK: <span id="st-inv-tot-atk">5</span></span>
                                <span class="st-inv-def">DEF: <span id="st-inv-tot-def">2</span></span>
                                <span class="st-inv-mag">MAG: <span id="st-inv-tot-mag">0</span></span>
                            </div>
                        </div>

                        <div class="st-inv-section-title">Inventory Bag</div>
                        <div class="st-inv-bag-grid" id="st-inv-bag-grid"></div>
                        <div class="st-inv-hint">Saved per chat &bull; Synced to AI prompt &bull; Supports AI-created pixel art items.</div>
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
            </div>
        `;

        document.body.appendChild(overlayEl);

        ui = {
            close: document.getElementById('st-inv-close'),
            totAtk: document.getElementById('st-inv-tot-atk'),
            totDef: document.getElementById('st-inv-tot-def'),
            totMag: document.getElementById('st-inv-tot-mag'),
            zoom: document.getElementById('st-inv-zoom'),
            name: document.getElementById('st-inv-name'),
            type: document.getElementById('st-inv-type'),
            stat: document.getElementById('st-inv-stat'),
            desc: document.getElementById('st-inv-desc'),
            actionBtn: document.getElementById('st-inv-action'),
            altBtn: document.getElementById('st-inv-alt'),
            toast: document.getElementById('st-inv-toast'),
        };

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

            if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
                moved = true;
            }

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
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init(function init() {
        createInventoryUI();
        addFloatingCloud();
        bindSillyTavernEvents();
        loadInventory();
        initCombat({ getPlayerStats: getTotals });
        });
    }
})();
