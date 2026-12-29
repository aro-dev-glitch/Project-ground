const EXT_KEY = 'cloud_rpg_inventory';
const BAG_SIZE = 12;
const TAG_REGEX = /\[(ADD_ITEM|REMOVE_ITEM):\s*([a-zA-Z0-9_]+)(?:\s*,\s*(\d+))?\]/gi;

const VALID_RESOLUTIONS = [16, 32, 64, 128];
const VALID_SLOT_TYPES = ['weapon', 'shield', 'armor', 'acc', 'consumable', 'misc'];
const FALLBACK_ICON_BY_SLOT = {
    weapon: 'sword',
    shield: 'shield',
    armor: 'ironArmor',
    acc: 'ring',
    consumable: 'hpPotion',
    misc: 'coins',
};
const DEFAULT_TYPE_LABEL = {
    weapon: 'Weapon',
    shield: 'Shield',
    armor: 'Armor',
    acc: 'Accessory',
    consumable: 'Consumable',
    misc: 'Item',
};

const DEFAULT_SYSTEM_PROMPT = [
    '{{INVENTORY}}',
    '',
    '[SYSTEM RULES]',
    'Always trust [INVENTORY] above over older chat history.',
    'Items are story-first: write clear descriptions and optional freeform traits (any key:value stats that fit the setting).',
    'When the player enters combat, read the equipped items, descriptions, and traits above, translate them into fair numeric stats, and call start_combat (you decide reasonable enemy stats from the story).',
    '',
    '[INVENTORY COMMANDS]',
    'Output tags ONLY at the very end of your reply when items actually change:',
    '- Add existing item: [ADD_ITEM: item_id, qty]',
    '- Remove existing item: [REMOVE_ITEM: item_id, qty]',
    '- Create a brand-new item and add to bag:',
    '  [CREATE_ITEM: {"id":"frost_dagger","name":"Frost Dagger","slotType":"weapon","hands":1,"color":"#78c8ff","desc":"Blade carved from glacier ice.","traits":{"Damage":"Quick cold slash","Effect":"Chills foes"},"qty":1,"icon":"sword","svg":"<svg viewBox=\\"0 0 16 16\\" xmlns=\\"http://www.w3.org/2000/svg\\">...</svg>"}]',
    'CREATE_ITEM rules:',
    '- slotType: weapon | shield | armor | acc | consumable | misc.',
    '- hands (weapons & shields only): 1 (one-handed) or 2 (two-handed; shields are almost always 1, rarely 2).',
    '- traits: optional object of freeform "Label": "Value" pairs (or omit completely).',
    '- icon (fallback if svg is omitted/invalid): sword, axe, staff, shield, towerShield, ironArmor, crimsonArmor, ring, amulet, artifact, hpPotion, coins.',
    '- svg (optional): simple clean <svg viewBox="0 0 16 16"> using polygon/rect/circle/ellipse/line/path (no script/image/text/URLs).{{RES_RULE}}',
    '- You may also call customize_ui to restyle the Cloud UI theme for this chat if appropriate.',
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

function bakeAsciiUrl(rows, palette, label) {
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
            console.warn(`[Cloud Inventory] Row ${y} mismatch in "${label}" (${row.length} vs ${w})`);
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

const SLOT_GHOSTS = {
    hand: bakeAsciiUrl([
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
    ], PAL, 'ghost:hand'),
    armor: bakeAsciiUrl([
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
    acc: bakeAsciiUrl([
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

// Default 16x16 pixelated items (story-first descriptions + optional traits)
const ITEM_TEMPLATES = {
    sword: {
        name: 'Knight Blade',
        slotType: 'weapon',
        hands: 1,
        typeLabel: 'Weapon',
        color: '#78c8ff',
        desc: 'Balanced steel sword. Light enough to pair with a shield or second blade.',
        traits: { Damage: 'Moderate (Slash)', Speed: 'Fast' },
        res: 16,
        style: 'pixel',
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
        hands: 2,
        typeLabel: 'Weapon',
        color: '#ff8a94',
        desc: 'Heavy double-bit iron axe requiring both hands to swing.',
        traits: { Damage: 'Heavy (Cleave)', Speed: 'Slow' },
        res: 16,
        style: 'pixel',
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
        hands: 2,
        typeLabel: 'Weapon',
        color: '#ffe868',
        desc: 'Tall oak staff crowned with a flickering ember orb.',
        traits: { Element: 'Fire', Type: 'Arcane Focus' },
        res: 16,
        style: 'pixel',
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
    shield: {
        name: 'Iron Kite Shield',
        slotType: 'shield',
        hands: 1,
        typeLabel: 'Shield',
        color: '#b4c2d8',
        desc: 'Sturdy forged shield built to deflect blows in one hand.',
        traits: { Guard: 'Solid block', Weight: 'Medium' },
        res: 16,
        style: 'pixel',
        grid: [
            '................',
            '..KKKKKKKKKKKK..',
            '.KLLLLSSSSLLLLK.',
            '.KLLWWSSSSSSLLK.',
            '.KLLWSSGGSSSSLK.',
            '.KLLSSGYYGSSSLK.',
            '.KLLSSSGGSSSSLK.',
            '.KLLSSSSSSSSSLK.',
            '..KLLSSSSSSLLK..',
            '..KLLSSSSSSLLK..',
            '...KLLSSSSLLK...',
            '....KLLSSLLK....',
            '.....KLLLLK.....',
            '......KLLK......',
            '.......KK.......',
            '................',
        ],
    },
    towerShield: {
        name: 'Fortress Shield',
        slotType: 'shield',
        hands: 2,
        typeLabel: 'Shield',
        color: '#ffe868',
        desc: 'Rare wall-sized greatshield. Requires both hands to brace against giants and dragonfire.',
        traits: { Guard: 'Immovable wall', Mobility: 'Slow' },
        res: 16,
        style: 'pixel',
        grid: [
            '.KKKKKKKKKKKKKK.',
            'KGGYYYYGGYYYYGGK',
            'KGLWWWWSSWWWWLGK',
            'KGLWWLLSSLLWWLGK',
            'KGLSSLLGGLLSSLGK',
            'KGLSSGGYYGGSSLGK',
            'KGLSSGGYYGGSSLGK',
            'KGLSSLLGGLLSSLGK',
            'KGLSSLLLLLLSSLGK',
            'KGLSSLLLLLLSSLGK',
            'KGLSSSSSSSSSSLGK',
            'KGLSSSSSSSSSSLGK',
            '.KGLSSSSSSSSLGK.',
            '.KGLLSSSSSSLLGK.',
            '..KGGGGGGGGGGK..',
            '...KKKKKKKKKK...',
        ],
    },
    ironArmor: {
        name: 'Iron Cuirass',
        slotType: 'armor',
        hands: 0,
        typeLabel: 'Armor',
        color: '#b4c2d8',
        desc: 'Heavy forged chestplate strapped with a brass belt.',
        traits: { Protection: 'High (Steel)' },
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Armor',
        color: '#e02838',
        desc: 'Ruby-enameled battle armor warm to the touch.',
        traits: { Protection: 'High', Ward: 'Heat resistant' },
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Accessory',
        color: '#ff8a94',
        desc: 'Gold band set with a deep crimson ruby.',
        traits: { Aura: 'Faint warmth' },
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Accessory',
        color: '#78c8ff',
        desc: 'Sapphire pendant hanging on a delicate gold chain.',
        traits: { Aura: 'Spell ward' },
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Accessory',
        color: '#8ef09c',
        desc: 'Ancient brass chalice cradling a softly humming emerald.',
        traits: {},
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Consumable',
        color: '#e8e4f0',
        desc: 'A corked vial of bright red elixir that mends wounds quickly.',
        traits: { Use: 'Restores health' },
        res: 16,
        style: 'pixel',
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
        hands: 0,
        typeLabel: 'Currency',
        color: '#ffe868',
        desc: 'Shiny minted dungeon gold.',
        traits: {},
        res: 16,
        style: 'pixel',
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
    t.dataUrl = bakeAsciiUrl(t.grid, PAL, key);
});

const EQUIP_KEYS = ['mainHand', 'offHand', 'armor', 'acc1', 'acc2'];
const EQUIP_LABEL = {
    mainHand: 'Main Hand',
    offHand: 'Off Hand',
    armor: 'Armor',
    acc1: 'Accessory 1',
    acc2: 'Accessory 2',
};

const DEFAULT_BAG = [
    { id: 'sword', qty: 1 },
    { id: 'shield', qty: 1 },
    { id: 'axe', qty: 1 },
    { id: 'staff', qty: 1 },
    { id: 'towerShield', qty: 1 },
    { id: 'ironArmor', qty: 1 },
    { id: 'ring', qty: 1 },
    { id: 'amulet', qty: 1 },
    { id: 'hpPotion', qty: 5 },
    { id: 'coins', qty: 140 },
    null,
    null,
];

// State
let customItems = {};
const equipped = { mainHand: null, offHand: null, armor: null, acc1: null, acc2: null };
const bag = new Array(BAG_SIZE).fill(null);
const svgRamCache = new Map();

let lastActionResult = '';
let selection = { area: 'bag', key: 0 };
let viewMode = 'bag'; // 'bag' | 'prompts' | 'settings'
let activePromptTab = 'system'; // 'system' | 'rp'
let toastTimer = null;
let globalToastTimer = null;

// Callbacks from index.js
let hooks = {
    onOpenArena: () => {},
    onResetTheme: () => {},
    getCurrentTitle: () => 'Equipment & Inventory',
};

// Cached DOM refs
let overlayEl = null;
let globalToastEl = null;
const equipEls = {};
const bagEls = [];
let ui = {};

// ---------- SillyTavern Helpers & Global Settings ----------

function getCtx() {
    return window.SillyTavern?.getContext?.() || null;
}

function hasActiveChat(ctx) {
    return Boolean(ctx && ctx.chatMetadata && (ctx.chatId || ctx.groupId));
}

function getExtSettings() {
    const ctx = getCtx();
    if (!ctx?.extensionSettings) return {};
    if (!ctx.extensionSettings[EXT_KEY]) ctx.extensionSettings[EXT_KEY] = {};
    return ctx.extensionSettings[EXT_KEY];
}

function saveExtSettings() {
    const ctx = getCtx();
    if (typeof ctx?.saveSettingsDebounced === 'function') ctx.saveSettingsDebounced();
}

function getSvgResSetting() {
    const val = getExtSettings().svgResolution;
    if (val === 'auto') return 'auto';
    const num = Number(val);
    return VALID_RESOLUTIONS.includes(num) ? num : 32;
}

function setSvgResSetting(val) {
    const s = getExtSettings();
    s.svgResolution = val === 'auto' ? 'auto' : (VALID_RESOLUTIONS.includes(Number(val)) ? Number(val) : 32);
    saveExtSettings();
    syncInventoryPrompt();
}

function getIconStyleSetting() {
    const val = getExtSettings().iconStyle;
    return val === 'hd' ? 'hd' : 'pixel';
}

function setIconStyleSetting(val) {
    const s = getExtSettings();
    s.iconStyle = val === 'hd' ? 'hd' : 'pixel';
    saveExtSettings();
}

function getSystemPromptTemplate() {
    const s = getExtSettings();
    return typeof s.systemPrompt === 'string' ? s.systemPrompt : DEFAULT_SYSTEM_PROMPT;
}

function getRpPromptTemplate() {
    const s = getExtSettings();
    return typeof s.rpPrompt === 'string' ? s.rpPrompt : '';
}

function savePromptTemplates(sysText, rpText) {
    const s = getExtSettings();
    s.systemPrompt = sysText;
    s.rpPrompt = rpText;
    saveExtSettings();
    syncInventoryPrompt();
}

// ---------- Safe SVG Sanitizer & RAM Bake Cache ----------

const ALLOWED_SVG_TAGS = new Set([
    'svg', 'g', 'path', 'rect', 'circle', 'ellipse',
    'line', 'polyline', 'polygon', 'defs', 'lineargradient',
    'radialgradient', 'stop',
]);

const ALLOWED_SVG_ATTRS = new Set([
    'viewbox', 'width', 'height', 'xmlns', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
    'cx', 'cy', 'r', 'rx', 'ry', 'points', 'fill', 'fill-opacity', 'stroke',
    'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-opacity',
    'opacity', 'transform', 'offset', 'stop-color', 'stop-opacity', 'id',
    'gradientunits', 'gradienttransform',
]);

export function sanitizeSvgMarkup(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed.toLowerCase().includes('<svg') || !trimmed.toLowerCase().includes('</svg>')) {
        return null;
    }

    let doc;
    try {
        doc = new DOMParser().parseFromString(trimmed, 'image/svg+xml');
    } catch {
        return null;
    }

    if (doc.querySelector('parsererror')) return null;
    const root = doc.documentElement;
    if (!root || root.tagName.toLowerCase() !== 'svg') return null;

    function cleanNode(node) {
        const tag = node.tagName.toLowerCase();
        if (!ALLOWED_SVG_TAGS.has(tag)) {
            node.remove();
            return;
        }
        const attrs = [...node.attributes];
        for (const attr of attrs) {
            const name = attr.name.toLowerCase();
            const val = attr.value || '';
            const lowerVal = val.toLowerCase();

            if (!ALLOWED_SVG_ATTRS.has(name) || name.startsWith('on')) {
                node.removeAttribute(attr.name);
                continue;
            }
            if (lowerVal.includes('javascript:') || lowerVal.includes('http://') || lowerVal.includes('https://') || lowerVal.includes('data:')) {
                node.removeAttribute(attr.name);
                continue;
            }
            // Allow url(#internalGradient) only
            if (lowerVal.includes('url(') && !/^url\(#[\w-]+\)$/i.test(val.trim())) {
                node.removeAttribute(attr.name);
            }
        }
        for (const child of [...node.children]) {
            cleanNode(child);
        }
    }

    cleanNode(root);
    if (!root.children.length) return null;

    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    if (!root.hasAttribute('viewBox')) {
        root.setAttribute('viewBox', '0 0 16 16');
    }
    return new XMLSerializer().serializeToString(root);
}

function bakeSvgIntoCache(svgMarkup, res, style, onReady) {
    const cacheKey = `${res}:${style}:${svgMarkup}`;
    if (svgRamCache.has(cacheKey)) {
        return svgRamCache.get(cacheKey);
    }

    let finalSvg = svgMarkup;
    if (style === 'pixel') {
        finalSvg = finalSvg.replace(/<svg\b/i, '<svg shape-rendering="crispEdges"');
    }

    const img = new Image();
    img.onload = () => {
        try {
            const c = document.createElement('canvas');
            c.width = res;
            c.height = res;
            const cx = c.getContext('2d');
            cx.imageSmoothingEnabled = style !== 'pixel';
            cx.clearRect(0, 0, res, res);
            cx.drawImage(img, 0, 0, res, res);
            const url = c.toDataURL('image/png');
            svgRamCache.set(cacheKey, url);
            if (typeof onReady === 'function') onReady(url);
        } catch {
            // Leave fallback icon in place
        }
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(finalSvg);
    return null;
}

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

function isHandItem(tmpl) {
    return tmpl && (tmpl.slotType === 'weapon' || tmpl.slotType === 'shield');
}

function getHands(tmpl) {
    if (!isHandItem(tmpl)) return 0;
    return Number(tmpl.hands) === 2 ? 2 : 1;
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

function sanitizeColor(raw) {
    if (typeof raw !== 'string') return '#78c8ff';
    const trimmed = raw.trim();
    return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed) ? trimmed : '#78c8ff';
}

function sanitizeTraits(rawTraits) {
    if (!rawTraits || typeof rawTraits !== 'object' || Array.isArray(rawTraits)) return {};
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(rawTraits)) {
        if (count >= 12) break;
        const cleanK = String(k).trim().slice(0, 22);
        const cleanV = String(v).trim().slice(0, 48);
        if (!cleanK || !cleanV) continue;
        out[cleanK] = cleanV;
        count++;
    }
    return out;
}

function snapRes(raw, fallback = 32) {
    const n = Number(raw);
    return VALID_RESOLUTIONS.includes(n) ? n : fallback;
}

function buildCustomItem(raw, useCurrentSettingsForNew = false) {
    if (!raw || typeof raw !== 'object') return null;

    const name = String(raw.name || 'Custom Item').trim().slice(0, 28) || 'Custom Item';
    const id = sanitizeCustomId(raw.id, name);

    const rawSlot = String(raw.slotType || 'misc').toLowerCase();
    const slotType = VALID_SLOT_TYPES.includes(rawSlot) ? rawSlot : 'misc';

    const hands = (slotType === 'weapon' || slotType === 'shield')
        ? (Number(raw.hands) === 2 ? 2 : 1)
        : 0;

    const typeLabel = typeof raw.typeLabel === 'string' && raw.typeLabel.trim()
        ? raw.typeLabel.trim().slice(0, 24)
        : DEFAULT_TYPE_LABEL[slotType];

    const color = sanitizeColor(raw.color);
    const desc = typeof raw.desc === 'string' && raw.desc.trim()
        ? raw.desc.trim().slice(0, 260)
        : 'An item discovered during your adventure.';

    const traits = sanitizeTraits(raw.traits);

    const fallbackKey = (typeof raw.icon === 'string' && ITEM_TEMPLATES[raw.icon])
        ? raw.icon
        : FALLBACK_ICON_BY_SLOT[slotType];

    // Stamp res & style at creation time so changing Settings only affects NEW items!
    let res;
    let style;
    if (useCurrentSettingsForNew) {
        const settingRes = getSvgResSetting();
        res = settingRes === 'auto' ? snapRes(raw.res, 32) : settingRes;
        style = getIconStyleSetting();
    } else {
        res = snapRes(raw.res, 32);
        style = raw.style === 'hd' ? 'hd' : 'pixel';
    }

    const svg = typeof raw.svg === 'string' ? sanitizeSvgMarkup(raw.svg) : null;

    const runtime = {
        name,
        slotType,
        hands,
        typeLabel,
        color,
        desc,
        traits,
        icon: fallbackKey,
        svg,
        res,
        style,
        dataUrl: ITEM_TEMPLATES[fallbackKey].dataUrl,
        isCustom: true,
        usedCustomArt: false,
    };

    if (svg) {
        const cached = bakeSvgIntoCache(svg, res, style, (url) => {
            runtime.dataUrl = url;
            runtime.usedCustomArt = true;
            if (overlayEl && overlayEl.classList.contains('open')) {
                renderAll();
            }
        });
        if (cached) {
            runtime.dataUrl = cached;
            runtime.usedCustomArt = true;
        }
    }

    return { id, runtime };
}

function extractCreateItemTags(text) {
    const found = [];
    const markerRegex = /\[(CREATE_ITEM|ADD_ITEM):/gi;
    let match;

    while ((match = markerRegex.exec(text)) !== null) {
        let i = match.index + match[0].length;
        while (i < text.length && /\s/.test(text[i])) i++;

        // Ignore normal [ADD_ITEM: item_id, qty] tags — only parse JSON objects { ... }
        if (text[i] !== '{') {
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
            found.push({ ok: false, error: `Unclosed JSON in ${match[1].toUpperCase()} tag.` });
            break;
        }

        let closeIdx = jsonEnd;
        while (closeIdx < text.length && /\s/.test(text[closeIdx])) closeIdx++;
        if (text[closeIdx] !== ']') {
            found.push({ ok: false, error: `Missing closing ] in ${match[1].toUpperCase()} tag.` });
            markerRegex.lastIndex = jsonEnd;
            continue;
        }

        found.push({ ok: true, rawJson: text.slice(jsonStart, jsonEnd) });
        markerRegex.lastIndex = closeIdx + 1;
    }
    return found;
}

// ---------- Prompt Building (2 Separate Prompts) ----------

function describeItemForPrompt(entry) {
    const t = getItemTemplate(entry.id);
    if (!t) return entry.id;
    const handTag = isHandItem(t) ? ` [${getHands(t)}H ${t.slotType}]` : '';
    const qtyTag = entry.qty > 1 ? ` x${entry.qty}` : '';
    const traitPairs = Object.entries(t.traits || {}).map(([k, v]) => `${k}: ${v}`);
    const traitText = traitPairs.length ? ` | ${traitPairs.join(', ')}` : '';
    return `${t.name}${qtyTag}${handTag} — ${t.desc}${traitText}`;
}

export function getInventoryPromptBlock() {
    const mainEntry = equipped.mainHand;
    const offEntry = equipped.offHand;
    const mainTmpl = mainEntry ? getItemTemplate(mainEntry.id) : null;
    const holding2H = mainTmpl && getHands(mainTmpl) === 2;

    const slotLine = (key, label) => {
        if (key === 'offHand' && holding2H) {
            return `${label}: Occupied by ${mainTmpl.name} (2H)`;
        }
        const entry = equipped[key];
        return `${label}: ${entry ? describeItemForPrompt(entry) : 'None'}`;
    };

    const usedSlots = bag.filter(Boolean).length;
    const bagLines = bag
        .filter(Boolean)
        .map((item) => `- ${describeItemForPrompt(item)}`);

    const lines = [
        '[INVENTORY]',
        slotLine('mainHand', 'Main Hand'),
        slotLine('offHand', 'Off Hand'),
        slotLine('armor', 'Armor'),
        slotLine('acc1', 'Accessory 1'),
        slotLine('acc2', 'Accessory 2'),
        `Bag (${usedSlots}/${BAG_SIZE} slots):`,
        ...(bagLines.length ? bagLines : ['- Empty']),
    ];

    if (lastActionResult) {
        lines.push(`Last Action Result: ${lastActionResult}`);
    }
    return lines.join('\n');
}

function buildItemIdList() {
    const builtIn = Object.entries(ITEM_TEMPLATES).map(([id, t]) => `${id} (${t.name})`);
    const custom = Object.entries(customItems).map(([id, t]) => `${id} (${t.name})`);
    return [...builtIn, ...custom].join(', ');
}

function buildCombinedPrompt(sysTpl = getSystemPromptTemplate(), rpTpl = getRpPromptTemplate()) {
    const resSetting = getSvgResSetting();
    const resRule = resSetting === 'auto'
        ? ' Optional "res": 16 | 32 | 64 | 128 (pick 16/32 for simple items, 64/128 for detailed ones).'
        : '';

    const compiledSys = sysTpl
        .replaceAll('{{INVENTORY}}', getInventoryPromptBlock())
        .replaceAll('{{ITEM_IDS}}', buildItemIdList())
        .replaceAll('{{RES_RULE}}', resRule);

    const trimmedRp = (rpTpl || '').trim();
    return trimmedRp ? `${compiledSys}\n\n[RP DESCRIPTION RULES]\n${trimmedRp}` : compiledSys;
}

export function syncInventoryPrompt() {
    const ctx = getCtx();
    if (typeof ctx?.setExtensionPrompt !== 'function') return;

    if (!hasActiveChat(ctx)) {
        ctx.setExtensionPrompt(EXT_KEY, '', 1, 0, false, 0);
        return;
    }

    // position 1 = IN_CHAT (hidden in prompt, invisible in chat), depth 0, role 0 = SYSTEM
    ctx.setExtensionPrompt(EXT_KEY, buildCombinedPrompt(), 1, 0, false, 0);
}

// ---------- Per-Chat Persistence ----------

function sanitizeEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const validId = resolveItemId(entry.id);
    if (!validId) return null;
    return { id: validId, qty: Math.max(1, Math.floor(Number(entry.qty) || 1)) };
}

function resetStateToDefaults() {
    customItems = {};
    EQUIP_KEYS.forEach((k) => { equipped[k] = null; });
    for (let i = 0; i < BAG_SIZE; i++) {
        const def = DEFAULT_BAG[i];
        bag[i] = def ? { id: def.id, qty: def.qty } : null;
    }
    lastActionResult = '';
}

function saveInventory() {
    const ctx = getCtx();
    if (!hasActiveChat(ctx)) {
        syncInventoryPrompt();
        return false;
    }

    const existingMeta = ctx.chatMetadata[EXT_KEY] && typeof ctx.chatMetadata[EXT_KEY] === 'object'
        ? ctx.chatMetadata[EXT_KEY]
        : {};

    const cleanEquipped = {};
    EQUIP_KEYS.forEach((k) => {
        cleanEquipped[k] = equipped[k] ? { id: equipped[k].id, qty: equipped[k].qty } : null;
    });

    const cleanCustom = {};
    Object.entries(customItems).forEach(([id, t]) => {
        cleanCustom[id] = {
            name: t.name,
            slotType: t.slotType,
            hands: t.hands,
            typeLabel: t.typeLabel,
            color: t.color,
            desc: t.desc,
            traits: { ...t.traits },
            icon: t.icon,
            svg: t.svg || null,
            res: t.res,
            style: t.style,
        };
    });

    // Preserve uiTheme managed by index.js
    ctx.chatMetadata[EXT_KEY] = {
        ...existingMeta,
        version: 4,
        customItems: cleanCustom,
        equipped: cleanEquipped,
        bag: bag.map((item) => (item ? { id: item.id, qty: item.qty } : null)),
        lastResult: lastActionResult,
    };

    if (typeof ctx.saveMetadataDebounced === 'function') ctx.saveMetadataDebounced();
    else if (typeof ctx.saveMetadata === 'function') ctx.saveMetadata();

    syncInventoryPrompt();
    return true;
}

export function loadInventoryState() {
    // Wipe previous chat's RAM icon cache so memory stays lean on mobile
    svgRamCache.clear();

    const ctx = getCtx();
    const saved = hasActiveChat(ctx) ? ctx.chatMetadata[EXT_KEY] : null;

    if (saved && typeof saved === 'object') {
        customItems = {};
        if (saved.customItems && typeof saved.customItems === 'object') {
            Object.entries(saved.customItems).forEach(([rawKey, rawDef]) => {
                const built = buildCustomItem({ ...rawDef, id: rawKey }, false);
                if (built) customItems[built.id] = built.runtime;
            });
        }

        // Migrate legacy weapon1/weapon2 saves cleanly if present
        const eqSrc = saved.equipped || {};
        equipped.mainHand = sanitizeEntry(eqSrc.mainHand ?? eqSrc.weapon1);
        equipped.offHand = sanitizeEntry(eqSrc.offHand ?? eqSrc.weapon2);
        equipped.armor = sanitizeEntry(eqSrc.armor);
        equipped.acc1 = sanitizeEntry(eqSrc.acc1);
        equipped.acc2 = sanitizeEntry(eqSrc.acc2);

        // If mainHand is 2H, ensure offHand is null
        const mainTmpl = equipped.mainHand ? getItemTemplate(equipped.mainHand.id) : null;
        if (mainTmpl && getHands(mainTmpl) === 2) {
            equipped.offHand = null;
        }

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

// ---------- AI Tag Execution (Atomic Trades + Custom SVG Items) ----------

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
        if (emptyIdx === -1) return { ok: false, message: `FAILED: Bag is full, could not add ${qty}x ${name}.` };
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

    return { ok: true, message: `Removed ${qty > 1 ? `${qty}x ` : ''}${name} (${owned - qty} left).` };
}

function createAndAddCustomItem(rawJson) {
    let parsed;
    try {
        parsed = JSON.parse(rawJson);
    } catch (err) {
        return { ok: false, message: `FAILED: Invalid CREATE_ITEM JSON (${err.message}).` };
    }

    const built = buildCustomItem(parsed, true);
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

    const artInfo = built.runtime.svg ? `${built.runtime.res}×${built.runtime.res} ${built.runtime.style === 'pixel' ? 'Pixel' : 'HD'}` : 'fallback icon';
    return {
        ok: addResult.ok,
        message: addResult.ok
            ? `Created ${built.runtime.name} (${artInfo})! ${addResult.message}`
            : addResult.message,
    };
}

export function processMessageTags(messageIndex) {
    const ctx = getCtx();
    if (!hasActiveChat(ctx) || !Array.isArray(ctx.chat)) return;

    const idx = typeof messageIndex === 'number' ? messageIndex : ctx.chat.length - 1;
    const msg = ctx.chat[idx];
    if (!msg || msg.is_user || msg.is_system || typeof msg.mes !== 'string') return;

    if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
    if (msg.extra[EXT_KEY]?.processed) return;

    const createTags = extractCreateItemTags(msg.mes);
    const matches = [...msg.mes.matchAll(TAG_REGEX)];
    if (!createTags.length && !matches.length) return;

    const removes = [];
    const adds = [];
    for (const m of matches) {
        if (m[1].toUpperCase() === 'REMOVE_ITEM') removes.push({ rawId: m[2], rawQty: m[3] ? Number(m[3]) : 1 });
        else adds.push({ rawId: m[2], rawQty: m[3] ? Number(m[3]) : 1 });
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
        if (adds.length || createTags.length) {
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
    if (typeof ctx.saveChatDebounced === 'function') ctx.saveChatDebounced();
    if (overlayEl) renderAll();
    showGlobalToast(lastActionResult, hasFailure);
}

// ---------- Equip / Unequip (Full 1H / 2H + Shield Logic) ----------

function showToast(msg, isWarn = false, target = 'bag') {
    const el = target === 'prompt' ? ui.promptToast : (target === 'settings' ? ui.settingsToast : ui.toast);
    if (!el) return;
    el.textContent = msg;
    el.className = 'st-inv-toast show' + (isWarn ? ' warn' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
        el.className = 'st-inv-toast';
    }, 2400);
}

function getCompatibleSlots(slotType) {
    if (slotType === 'weapon' || slotType === 'shield') return ['mainHand', 'offHand'];
    if (slotType === 'armor') return ['armor'];
    if (slotType === 'acc') return ['acc1', 'acc2'];
    return [];
}

function isOffHandLockedBy2H() {
    const main = equipped.mainHand ? getItemTemplate(equipped.mainHand.id) : null;
    return Boolean(main && getHands(main) === 2);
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

    if (isHandItem(tmpl) && getHands(tmpl) === 2) {
        // Equipping a 2H weapon or 2H shield occupies BOTH hands
        const prevMain = equipped.mainHand;
        const prevOff = equipped.offHand;

        // Need an extra empty slot if BOTH hands currently hold separate 1H items (and stack isn't splitting)
        if (entry.qty > 1) {
            const needed = (prevMain ? 1 : 0) + (prevOff ? 1 : 0);
            const emptySlots = bag.filter((b) => b === null).length;
            if (emptySlots < needed) {
                showToast(`Need ${needed} free bag slot(s) to equip 2H!`, true);
                return;
            }
            if (prevMain) bag[bag.findIndex((b) => b === null)] = prevMain;
            if (prevOff) bag[bag.findIndex((b) => b === null)] = prevOff;
            entry.qty--;
            equipped.mainHand = { id: entry.id, qty: 1 };
            equipped.offHand = null;
        } else {
            if (prevMain && prevOff) {
                const extraEmpty = bag.findIndex((b, i) => b === null && i !== bagIdx);
                if (extraEmpty === -1) {
                    showToast('Need 1 free bag slot to unequip both hands!', true);
                    return;
                }
                bag[bagIdx] = prevMain;
                bag[extraEmpty] = prevOff;
            } else {
                bag[bagIdx] = prevMain || prevOff || null;
            }
            equipped.mainHand = entry;
            equipped.offHand = null;
        }

        selection = { area: 'equip', key: 'mainHand' };
        lastActionResult = `Player equipped ${tmpl.name} (2H) using both hands.`;
        const saved = saveInventory();
        showToast(`Equipped ${tmpl.name} (2H)${saved ? '' : ' (open a chat to save)'}`, !saved);
        renderAll();
        return;
    }

    const compatible = getCompatibleSlots(tmpl.slotType);
    if (!compatible.length) return;

    // If holding a 2H item and equipping a 1H hand item, swap into mainHand cleanly
    if (isHandItem(tmpl) && isOffHandLockedBy2H()) {
        const prev2H = equipped.mainHand;
        const targetSlot = forcedSlot === 'offHand' ? 'offHand' : 'mainHand';
        if (entry.qty > 1) {
            const emptyIdx = bag.findIndex((b) => b === null);
            if (emptyIdx === -1) {
                showToast('Bag full — cannot swap out 2H item!', true);
                return;
            }
            bag[emptyIdx] = prev2H;
            entry.qty--;
            equipped.mainHand = null;
            equipped[targetSlot] = { id: entry.id, qty: 1 };
        } else {
            bag[bagIdx] = prev2H;
            equipped.mainHand = null;
            equipped[targetSlot] = entry;
        }
        selection = { area: 'equip', key: targetSlot };
        lastActionResult = `Player swapped to ${tmpl.name} (1H) in ${EQUIP_LABEL[targetSlot]}.`;
        const saved = saveInventory();
        showToast(`Equipped ${tmpl.name} → ${EQUIP_LABEL[targetSlot]}${saved ? '' : ' (open a chat to save)'}`, !saved);
        renderAll();
        return;
    }

    let targetSlot = forcedSlot && compatible.includes(forcedSlot) ? forcedSlot : null;
    if (!targetSlot) {
        // Smart default: shields prefer Off Hand if empty; weapons prefer Main Hand if empty
        if (tmpl.slotType === 'shield' && !equipped.offHand) targetSlot = 'offHand';
        else targetSlot = compatible.find((k) => !equipped[k]) || compatible[0];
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
    showToast(`${previous ? 'Swapped' : 'Equipped'} ${tmpl.name} → ${EQUIP_LABEL[targetSlot]}${saved ? '' : ' (open a chat to save)'}`, !saved);
    renderAll();
}

function unequipSlot(slotKey) {
    if (slotKey === 'offHand' && isOffHandLockedBy2H()) {
        unequipSlot('mainHand');
        return;
    }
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

// ---------- Rendering ----------

function applyStyleClass(imgEl, tmpl) {
    const isSmooth = tmpl?.style === 'hd' && tmpl?.usedCustomArt;
    imgEl.classList.toggle('is-pixel', !isSmooth);
    imgEl.classList.toggle('is-smooth', isSmooth);
}

function updateSlotVisual(slotRef, entry, ghostUrl, labelPrefix, isActive, isCompatible, isLocked2H = false) {
    const { btn, img, qty, hand, lock } = slotRef;
    btn.className = 'st-inv-slot'
        + (isActive ? ' active' : '')
        + (isCompatible ? ' highlight' : '')
        + (isLocked2H ? ' locked-2h' : '');

    const tmpl = entry ? getItemTemplate(entry.id) : null;
    if (entry && tmpl) {
        if (img.getAttribute('src') !== tmpl.dataUrl) img.src = tmpl.dataUrl;
        img.style.display = 'block';
        img.alt = tmpl.name;
        applyStyleClass(img, tmpl);
        btn.setAttribute('aria-label', `${labelPrefix}: ${tmpl.name}${entry.qty > 1 ? ` (x${entry.qty})` : ''}`);

        if (entry.qty > 1) {
            qty.textContent = entry.qty;
            qty.style.display = 'block';
        } else {
            qty.style.display = 'none';
        }

        if (isHandItem(tmpl) && !isLocked2H) {
            hand.textContent = `${getHands(tmpl)}H`;
            hand.style.display = 'block';
        } else {
            hand.style.display = 'none';
        }
        lock.style.display = isLocked2H ? 'flex' : 'none';
    } else if (ghostUrl) {
        if (img.getAttribute('src') !== ghostUrl) img.src = ghostUrl;
        img.style.display = 'block';
        img.alt = '';
        applyStyleClass(img, null);
        qty.style.display = 'none';
        hand.style.display = 'none';
        lock.style.display = 'none';
        btn.setAttribute('aria-label', `${labelPrefix}: Empty`);
    } else {
        img.removeAttribute('src');
        img.style.display = 'none';
        qty.style.display = 'none';
        hand.style.display = 'none';
        lock.style.display = 'none';
        btn.setAttribute('aria-label', `${labelPrefix}: Empty`);
    }
}

function renderInspector() {
    const entry = selection.area === 'bag' ? bag[selection.key] : equipped[selection.key];
    const tmpl = entry ? getItemTemplate(entry.id) : null;
    const bagFull = bag.every((b) => b !== null);

    ui.actionBtn.style.display = 'block';
    ui.altBtn.style.display = 'none';
    ui.metaRow.innerHTML = '';
    ui.traits.innerHTML = '';

    if (!entry || !tmpl) {
        ui.zoom.removeAttribute('src');
        ui.zoom.style.visibility = 'hidden';
        ui.name.textContent = 'Empty Slot';
        ui.name.style.color = 'var(--inv-muted)';
        ui.type.textContent = selection.area === 'equip' ? EQUIP_LABEL[selection.key] : 'Bag Slot';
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
    applyStyleClass(ui.zoom, tmpl);

    ui.name.textContent = tmpl.name;
    ui.name.style.color = tmpl.color;
    ui.type.textContent = entry.qty > 1 ? `${tmpl.typeLabel} (x${entry.qty})` : tmpl.typeLabel;

    // Pills: 1H/2H + texture info
    if (isHandItem(tmpl)) {
        const pill = document.createElement('span');
        pill.className = 'st-inv-pill';
        pill.textContent = `${getHands(tmpl)}H ${tmpl.slotType}`;
        ui.metaRow.appendChild(pill);
    }
    const artPill = document.createElement('span');
    artPill.className = 'st-inv-pill muted';
    artPill.textContent = tmpl.isCustom
        ? (tmpl.usedCustomArt ? `${tmpl.res}×${tmpl.res} ${tmpl.style === 'pixel' ? 'Pixel' : 'HD'}` : 'Fallback 16×16')
        : '16×16 Pixel';
    ui.metaRow.appendChild(artPill);

    // Optional freeform AI traits
    Object.entries(tmpl.traits || {}).forEach(([k, v]) => {
        const row = document.createElement('div');
        row.className = 'st-inv-trait-row';
        const kEl = document.createElement('span');
        kEl.className = 'st-inv-trait-key';
        kEl.textContent = k;
        const vEl = document.createElement('span');
        vEl.className = 'st-inv-trait-val';
        vEl.textContent = v;
        row.appendChild(kEl);
        row.appendChild(vEl);
        ui.traits.appendChild(row);
    });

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
    } else if (isHandItem(tmpl) || tmpl.slotType === 'armor' || tmpl.slotType === 'acc') {
        const is2H = isHandItem(tmpl) && getHands(tmpl) === 2;
        if (is2H) {
            ui.actionBtn.disabled = false;
            ui.actionBtn.textContent = 'Equip (Both Hands)';
            ui.actionBtn.className = 'st-inv-btn';
            ui.actionBtn.onclick = () => equipFromBag(selection.key, 'mainHand');
        } else {
            const compat = getCompatibleSlots(tmpl.slotType);
            const allFull = compat.length === 2 && !isOffHandLockedBy2H() && compat.every((k) => equipped[k] !== null);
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
        }
    } else {
        ui.actionBtn.disabled = true;
        ui.actionBtn.textContent = 'Cannot Equip';
        ui.actionBtn.className = 'st-inv-btn';
        ui.actionBtn.onclick = null;
    }
}

function renderPromptPane() {
    ui.tabSys.classList.toggle('active', activePromptTab === 'system');
    ui.tabRp.classList.toggle('active', activePromptTab === 'rp');

    const isSys = activePromptTab === 'system';
    ui.promptNote.innerHTML = isSys
        ? '<strong>Prompt 1 — System Rules:</strong> Technical SVG, 1H/2H, tags &amp; combat instructions. Placeholders: <code>{{INVENTORY}}</code>, <code>{{ITEM_IDS}}</code>, <code>{{RES_RULE}}</code>.'
        : '<strong>Prompt 2 — RP Description:</strong> Blank by default. Write your own world, tone, rarity, or loot guidelines here whenever you are ready.';

    if (document.activeElement !== ui.promptText) {
        ui.promptText.value = isSys ? getSystemPromptTemplate() : getRpPromptTemplate();
    }
    ui.promptReset.style.display = isSys ? 'block' : 'none';
    updatePromptPreview();
}

function updatePromptPreview() {
    const sysVal = activePromptTab === 'system' ? ui.promptText.value : getSystemPromptTemplate();
    const rpVal = activePromptTab === 'rp' ? ui.promptText.value : getRpPromptTemplate();
    ui.promptPreview.textContent = buildCombinedPrompt(sysVal, rpVal);
}

function renderSettingsPane() {
    const curRes = String(getSvgResSetting());
    const curStyle = getIconStyleSetting();

    ui.resBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.val === curRes);
    });
    ui.styleBtns.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.val === curStyle);
    });
}

function setViewMode(mode) {
    viewMode = mode;
    ui.body.style.display = mode === 'bag' ? 'grid' : 'none';
    ui.promptPane.style.display = mode === 'prompts' ? 'flex' : 'none';
    ui.settingsPane.style.display = mode === 'settings' ? 'flex' : 'none';

    ui.promptBtn.classList.toggle('active', mode === 'prompts');
    ui.settingsBtn.classList.toggle('active', mode === 'settings');

    ui.title.dataset.mode = mode;
    if (mode === 'prompts') {
        ui.title.textContent = 'Hidden AI Prompts';
        renderPromptPane();
    } else if (mode === 'settings') {
        ui.title.textContent = 'Inventory Settings';
        renderSettingsPane();
    } else {
        ui.title.textContent = hooks.getCurrentTitle() || 'Equipment & Inventory';
        renderAll();
    }
}

function renderAll() {
    const holding2H = isOffHandLockedBy2H();
    let selectedType = null;
    if (selection.area === 'bag' && bag[selection.key]) {
        selectedType = getItemTemplate(bag[selection.key].id)?.slotType || null;
    }

    EQUIP_KEYS.forEach((key) => {
        const isHand = key === 'mainHand' || key === 'offHand';
        const isCompat = (isHand && (selectedType === 'weapon' || selectedType === 'shield'))
            || (key === 'armor' && selectedType === 'armor')
            || ((key === 'acc1' || key === 'acc2') && selectedType === 'acc');

        const ghost = isHand ? SLOT_GHOSTS.hand : (key === 'armor' ? SLOT_GHOSTS.armor : SLOT_GHOSTS.acc);
        const locked = key === 'offHand' && holding2H;
        const entry = locked ? equipped.mainHand : equipped[key];

        updateSlotVisual(
            equipEls[key],
            entry,
            ghost,
            EQUIP_LABEL[key],
            selection.area === 'equip' && selection.key === key,
            isCompat && !locked,
            locked
        );
    });

    bag.forEach((entry, idx) => {
        updateSlotVisual(
            bagEls[idx],
            entry,
            null,
            `Bag Slot ${idx + 1}`,
            selection.area === 'bag' && selection.key === idx,
            false,
            false
        );
    });

    renderInspector();
    if (viewMode === 'prompts') updatePromptPreview();
}

function makeSlotButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'st-inv-slot';

    const img = document.createElement('img');
    img.className = 'st-inv-icon is-pixel';
    img.draggable = false;
    btn.appendChild(img);

    const hand = document.createElement('span');
    hand.className = 'st-inv-hand-badge';
    hand.style.display = 'none';
    btn.appendChild(hand);

    const qty = document.createElement('span');
    qty.className = 'st-inv-qty';
    qty.style.display = 'none';
    btn.appendChild(qty);

    const lock = document.createElement('span');
    lock.className = 'st-inv-2h-lock';
    lock.textContent = '2H';
    lock.style.display = 'none';
    btn.appendChild(lock);

    return { btn, img, qty, hand, lock };
}

function createInventoryUI() {
    if (document.getElementById('st-inv-overlay')) return;

    overlayEl = document.createElement('div');
    overlayEl.id = 'st-inv-overlay';
    overlayEl.setAttribute('aria-hidden', 'true');
    overlayEl.innerHTML = `
        <div class="st-inv-panel" role="dialog" aria-modal="true" aria-label="Inventory">
            <div class="st-inv-header">
                <span class="st-inv-title" id="st-inv-title" data-mode="bag">Equipment &amp; Inventory</span>
                <div class="st-inv-header-actions">
                    <button type="button" class="st-inv-icon-btn" id="st-inv-settings-btn" title="Settings" aria-label="Settings">&#9881;</button>
                    <button type="button" class="st-inv-icon-btn" id="st-inv-prompt-btn" title="Hidden Prompts" aria-label="Hidden Prompts">&#9998;</button>
                    <button type="button" class="st-inv-icon-btn" id="st-inv-arena-btn" title="Combat Log" aria-label="Combat Log">&#9876;</button>
                    <button type="button" class="st-inv-icon-btn close-btn" id="st-inv-close" aria-label="Close inventory">&times;</button>
                </div>
            </div>

            <div class="st-inv-body" id="st-inv-body">
                <div class="st-inv-left">
                    <div class="st-inv-equip-box">
                        <div class="st-inv-section-title">Equipment Slots</div>
                        <div class="st-inv-equip-rows">
                            <div class="st-inv-equip-group">
                                <div class="st-inv-group-label">Hands (1H / 2H)</div>
                                <div class="st-inv-group-slots" id="st-inv-g-hands"></div>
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
                    </div>

                    <div class="st-inv-section-title">Inventory Bag</div>
                    <div class="st-inv-bag-grid" id="st-inv-bag-grid"></div>
                    <div class="st-inv-hint">Story-first inventory &bull; Weapons &amp; shields support 1H/2H &bull; Saved per chat.</div>
                </div>

                <div class="st-inv-inspector">
                    <div class="st-inv-section-title">Item Inspector</div>
                    <div class="st-inv-preview">
                        <img id="st-inv-zoom" class="st-inv-zoom is-pixel" alt="" draggable="false" />
                        <div>
                            <div id="st-inv-name" class="st-inv-name"></div>
                            <div id="st-inv-type" class="st-inv-type"></div>
                        </div>
                    </div>
                    <div id="st-inv-meta" class="st-inv-meta-row"></div>
                    <div id="st-inv-traits" class="st-inv-traits"></div>
                    <div id="st-inv-desc" class="st-inv-desc"></div>
                    <div class="st-inv-actions">
                        <button type="button" id="st-inv-action" class="st-inv-btn">Equip</button>
                        <button type="button" id="st-inv-alt" class="st-inv-btn alt" style="display:none;"></button>
                    </div>
                    <div id="st-inv-toast" class="st-inv-toast" role="status" aria-live="polite"></div>
                </div>
            </div>

            <div class="st-inv-pane" id="st-inv-prompt-pane" style="display:none;">
                <div class="st-inv-prompt-tabs">
                    <button type="button" class="st-inv-tab active" id="st-inv-tab-sys">1. System Prompt</button>
                    <button type="button" class="st-inv-tab" id="st-inv-tab-rp">2. RP Description</button>
                </div>
                <div class="st-inv-prompt-note" id="st-inv-prompt-note"></div>
                <textarea id="st-inv-prompt-text" class="st-inv-prompt-text" rows="10" spellcheck="false"></textarea>
                <div class="st-inv-btn-row">
                    <button type="button" id="st-inv-prompt-save" class="st-inv-btn">Save Prompt</button>
                    <button type="button" id="st-inv-prompt-reset" class="st-inv-btn alt">Reset Default</button>
                    <button type="button" id="st-inv-prompt-back" class="st-inv-btn unequip">Back</button>
                </div>
                <div id="st-inv-prompt-toast" class="st-inv-toast" role="status" aria-live="polite"></div>
                <div class="st-inv-section-title" style="margin-top:4px;">Live Combined Preview</div>
                <pre id="st-inv-prompt-preview" class="st-inv-prompt-preview"></pre>
            </div>

            <div class="st-inv-pane" id="st-inv-settings-pane" style="display:none;">
                <div class="st-inv-settings-grid">
                    <div class="st-inv-setting-card">
                        <div class="st-inv-setting-title">SVG Icon Resolution</div>
                        <div class="st-inv-setting-desc">Applies to <strong>new AI-created items only</strong>. Existing items keep their original size.</div>
                        <div class="st-inv-seg-row" id="st-inv-res-row">
                            <button type="button" class="st-inv-seg" data-val="16">16×16</button>
                            <button type="button" class="st-inv-seg" data-val="32">32×32</button>
                            <button type="button" class="st-inv-seg" data-val="64">64×64</button>
                            <button type="button" class="st-inv-seg" data-val="128">128×128</button>
                            <button type="button" class="st-inv-seg" data-val="auto">Let AI choose</button>
                        </div>
                    </div>

                    <div class="st-inv-setting-card">
                        <div class="st-inv-setting-title">SVG Icon Style</div>
                        <div class="st-inv-setting-desc">Applies to <strong>new items only</strong>. <em>Pixel</em> uses crisp retro edges; <em>HD</em> renders smooth.</div>
                        <div class="st-inv-seg-row" id="st-inv-style-row">
                            <button type="button" class="st-inv-seg" data-val="pixel">Pixel</button>
                            <button type="button" class="st-inv-seg" data-val="hd">HD</button>
                        </div>
                    </div>
                </div>

                <div class="st-inv-setting-card">
                    <div class="st-inv-setting-title">Chat UI Theme</div>
                    <div class="st-inv-setting-desc">Restore the default fluffy white cloud and purple RPG theme for the current chat if <code>customize_ui</code> picked something hard to read.</div>
                    <div class="st-inv-btn-row">
                        <button type="button" id="st-inv-reset-theme" class="st-inv-btn unequip">Reset UI Theme</button>
                        <button type="button" id="st-inv-settings-back" class="st-inv-btn alt">Back to Bag</button>
                    </div>
                </div>
                <div id="st-inv-settings-toast" class="st-inv-toast" role="status" aria-live="polite"></div>
            </div>
        </div>
    `;

    document.body.appendChild(overlayEl);

    ui = {
        title: document.getElementById('st-inv-title'),
        body: document.getElementById('st-inv-body'),
        settingsBtn: document.getElementById('st-inv-settings-btn'),
        promptBtn: document.getElementById('st-inv-prompt-btn'),
        arenaBtn: document.getElementById('st-inv-arena-btn'),
        close: document.getElementById('st-inv-close'),
        zoom: document.getElementById('st-inv-zoom'),
        name: document.getElementById('st-inv-name'),
        type: document.getElementById('st-inv-type'),
        metaRow: document.getElementById('st-inv-meta'),
        traits: document.getElementById('st-inv-traits'),
        desc: document.getElementById('st-inv-desc'),
        actionBtn: document.getElementById('st-inv-action'),
        altBtn: document.getElementById('st-inv-alt'),
        toast: document.getElementById('st-inv-toast'),
        promptPane: document.getElementById('st-inv-prompt-pane'),
        tabSys: document.getElementById('st-inv-tab-sys'),
        tabRp: document.getElementById('st-inv-tab-rp'),
        promptNote: document.getElementById('st-inv-prompt-note'),
        promptText: document.getElementById('st-inv-prompt-text'),
        promptSave: document.getElementById('st-inv-prompt-save'),
        promptReset: document.getElementById('st-inv-prompt-reset'),
        promptBack: document.getElementById('st-inv-prompt-back'),
        promptToast: document.getElementById('st-inv-prompt-toast'),
        promptPreview: document.getElementById('st-inv-prompt-preview'),
        settingsPane: document.getElementById('st-inv-settings-pane'),
        resBtns: [...document.querySelectorAll('#st-inv-res-row .st-inv-seg')],
        styleBtns: [...document.querySelectorAll('#st-inv-style-row .st-inv-seg')],
        resetThemeBtn: document.getElementById('st-inv-reset-theme'),
        settingsBack: document.getElementById('st-inv-settings-back'),
        settingsToast: document.getElementById('st-inv-settings-toast'),
    };

    const groupMap = {
        mainHand: document.getElementById('st-inv-g-hands'),
        offHand: document.getElementById('st-inv-g-hands'),
        armor: document.getElementById('st-inv-g-armor'),
        acc1: document.getElementById('st-inv-g-acc'),
        acc2: document.getElementById('st-inv-g-acc'),
    };

    EQUIP_KEYS.forEach((key) => {
        const wrap = document.createElement('div');
        wrap.className = 'st-inv-slot-wrap';

        const slotRef = makeSlotButton();
        slotRef.btn.addEventListener('click', () => {
            const actualKey = (key === 'offHand' && isOffHandLockedBy2H()) ? 'mainHand' : key;
            selection = { area: 'equip', key: actualKey };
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

    // Header actions
    ui.settingsBtn.addEventListener('click', () => setViewMode(viewMode === 'settings' ? 'bag' : 'settings'));
    ui.promptBtn.addEventListener('click', () => setViewMode(viewMode === 'prompts' ? 'bag' : 'prompts'));
    ui.arenaBtn.addEventListener('click', () => hooks.onOpenArena());
    ui.close.addEventListener('click', closeInventory);
    overlayEl.addEventListener('click', (e) => {
        if (e.target === overlayEl) closeInventory();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && overlayEl.classList.contains('open')) closeInventory();
    });

    // Prompt editor events
    ui.tabSys.addEventListener('click', () => {
        activePromptTab = 'system';
        ui.promptText.blur();
        renderPromptPane();
    });
    ui.tabRp.addEventListener('click', () => {
        activePromptTab = 'rp';
        ui.promptText.blur();
        renderPromptPane();
    });
    ui.promptText.addEventListener('input', updatePromptPreview);
    ui.promptSave.addEventListener('click', () => {
        const sysVal = activePromptTab === 'system' ? ui.promptText.value : getSystemPromptTemplate();
        const rpVal = activePromptTab === 'rp' ? ui.promptText.value : getRpPromptTemplate();
        savePromptTemplates(sysVal, rpVal);
        updatePromptPreview();
        showToast('Saved & synced!', false, 'prompt');
    });
    ui.promptReset.addEventListener('click', () => {
        savePromptTemplates(DEFAULT_SYSTEM_PROMPT, getRpPromptTemplate());
        ui.promptText.value = DEFAULT_SYSTEM_PROMPT;
        updatePromptPreview();
        showToast('System prompt reset to default.', false, 'prompt');
    });
    ui.promptBack.addEventListener('click', () => setViewMode('bag'));

    // Settings events
    ui.resBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            setSvgResSetting(btn.dataset.val);
            renderSettingsPane();
            showToast(`New items set to: ${btn.textContent}`, false, 'settings');
        });
    });
    ui.styleBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            setIconStyleSetting(btn.dataset.val);
            renderSettingsPane();
            showToast(`New items style: ${btn.textContent}`, false, 'settings');
        });
    });
    ui.resetThemeBtn.addEventListener('click', () => {
        hooks.onResetTheme();
        showToast('UI theme reset for this chat.', false, 'settings');
    });
    ui.settingsBack.addEventListener('click', () => setViewMode('bag'));
}

export function openInventory() {
    if (!overlayEl) createInventoryUI();
    overlayEl.classList.add('open');
    overlayEl.setAttribute('aria-hidden', 'false');
    setViewMode('bag');
    loadInventoryState();
}

export function closeInventory() {
    if (!overlayEl) return;
    overlayEl.classList.remove('open');
    overlayEl.setAttribute('aria-hidden', 'true');
}

export function toggleInventory() {
    if (!overlayEl) createInventoryUI();
    if (overlayEl.classList.contains('open')) closeInventory();
    else openInventory();
}

export function initInventory(options = {}) {
    hooks = { ...hooks, ...options };
    createInventoryUI();
}
