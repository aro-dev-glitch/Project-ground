import {
import {
    initInventory,
    toggleInventory,
    closeInventory,
    loadInventoryState,
    syncInventoryPrompt,
    processMessageTags,
    getInventoryPromptBlock,
} from './inventory.js';
import { sanitizeSvgMarkup } from './svg.js';
import { initCombat, openCombatArena } from './combat.js';

const EXT_KEY = 'cloud_rpg_inventory';
const DEFAULT_TITLE = 'Equipment & Inventory';

const FONT_STACKS = {
    mono: "'Courier New', Courier, monospace",
    serif: "Georgia, 'Times New Roman', serif",
    sans: "system-ui, -apple-system, sans-serif",
};

const DEFAULT_THEME = {
    title: DEFAULT_TITLE,
    bg: '#1b1824',
    surface: '#14121c',
    slotBg: '#100e17',
    border: '#3c3552',
    borderSoft: '#322c46',
    accent: '#ffe868',
    text: '#e8e4f0',
    muted: '#9c94b8',
    font: 'mono',
    radius: 10,
    cloudColor: '#ffffff',
    cloudGlow: 'rgba(0, 0, 0, 0.25)',
    cloudOpacity: 0.92,
    cloudScale: 1,
    cloudFloatSpeed: 5,
    cloudSvg: null,
};

let cloudEl = null;
let cloudImgEl = null;
let eventsBound = false;
let themeToolRegistered = false;
let currentTheme = { ...DEFAULT_THEME };
let cloudSvgCache = { svg: null, url: '' };

function getCtx() {
    return window.SillyTavern?.getContext?.() || null;
}

function hasActiveChat(ctx) {
    return Boolean(ctx && ctx.chatMetadata && (ctx.chatId || ctx.groupId));
}

// ---------- Theme Sanitization & Application ----------

function sanitizeCssColor(val, fallback) {
    if (typeof val !== 'string') return fallback;
    const s = val.trim();
    if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s)) return s;
    if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(s)) return s;
    return fallback;
}

function clampNumber(val, fallback, min, max) {
    const n = Number(val);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

function sanitizeTheme(raw, base = DEFAULT_THEME) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const fontKey = typeof src.font === 'string' && FONT_STACKS[src.font.toLowerCase()]
        ? src.font.toLowerCase()
        : base.font;

    let cloudSvg = base.cloudSvg;
    if (src.cloudSvg === null || src.cloudSvg === '') {
        cloudSvg = null;
    } else if (typeof src.cloudSvg === 'string') {
        const cleaned = sanitizeSvgMarkup(src.cloudSvg);
        if (cleaned) cloudSvg = cleaned;
    }

    const title = typeof src.title === 'string' && src.title.trim()
        ? src.title.trim().slice(0, 32)
        : base.title;

    return {
        title,
        bg: sanitizeCssColor(src.bg, base.bg),
        surface: sanitizeCssColor(src.surface, base.surface),
        slotBg: sanitizeCssColor(src.slotBg, base.slotBg),
        border: sanitizeCssColor(src.border, base.border),
        borderSoft: sanitizeCssColor(src.borderSoft, base.borderSoft),
        accent: sanitizeCssColor(src.accent, base.accent),
        text: sanitizeCssColor(src.text, base.text),
        muted: sanitizeCssColor(src.muted, base.muted),
        font: fontKey,
        radius: Math.round(clampNumber(src.radius, base.radius, 0, 24)),
        cloudColor: sanitizeCssColor(src.cloudColor, base.cloudColor),
        cloudGlow: sanitizeCssColor(src.cloudGlow, base.cloudGlow),
        cloudOpacity: clampNumber(src.cloudOpacity, base.cloudOpacity, 0.3, 1),
        cloudScale: clampNumber(src.cloudScale, base.cloudScale, 0.6, 1.6),
        cloudFloatSpeed: clampNumber(src.cloudFloatSpeed, base.cloudFloatSpeed, 0, 12),
        cloudSvg,
    };
}

function bakeCloudSvgToUrl(svgMarkup) {
    return new Promise((resolve) => {
        if (!svgMarkup) return resolve('');
        if (cloudSvgCache.svg === svgMarkup && cloudSvgCache.url) {
            return resolve(cloudSvgCache.url);
        }

        const img = new Image();
        img.onload = () => {
            try {
                const c = document.createElement('canvas');
                c.width = 96;
                c.height = 96;
                const cx = c.getContext('2d');
                cx.clearRect(0, 0, 96, 96);
                cx.drawImage(img, 0, 0, 96, 96);
                const url = c.toDataURL('image/png');
                cloudSvgCache = { svg: svgMarkup, url };
                resolve(url);
            } catch {
                resolve('');
            }
        };
        img.onerror = () => resolve('');
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgMarkup);
    });
}

async function applyTheme(theme) {
    currentTheme = theme;
    const fontStack = FONT_STACKS[theme.font] || FONT_STACKS.mono;

    // Apply to Inventory overlay
    const invEl = document.getElementById('st-inv-overlay');
    if (invEl) {
        invEl.style.setProperty('--inv-bg', theme.bg);
        invEl.style.setProperty('--inv-surface', theme.surface);
        invEl.style.setProperty('--inv-slot-bg', theme.slotBg);
        invEl.style.setProperty('--inv-border', theme.border);
        invEl.style.setProperty('--inv-border-soft', theme.borderSoft);
        invEl.style.setProperty('--inv-accent', theme.accent);
        invEl.style.setProperty('--inv-text', theme.text);
        invEl.style.setProperty('--inv-muted', theme.muted);
        invEl.style.setProperty('--inv-font', fontStack);
        invEl.style.setProperty('--inv-radius', `${theme.radius}px`);
    }

    const invTitle = document.getElementById('st-inv-title');
    if (invTitle && invTitle.dataset.mode !== 'prompts' && invTitle.dataset.mode !== 'settings') {
        invTitle.textContent = theme.title;
    }

    // Apply matching theme to Text Combat overlay
    const combatEl = document.getElementById('st-combat-overlay');
    if (combatEl) {
        combatEl.style.setProperty('--stc-bg', theme.bg);
        combatEl.style.setProperty('--stc-surface', theme.surface);
        combatEl.style.setProperty('--stc-border', theme.border);
        combatEl.style.setProperty('--stc-border-soft', theme.borderSoft);
        combatEl.style.setProperty('--stc-accent', theme.accent);
        combatEl.style.setProperty('--stc-text', theme.text);
        combatEl.style.setProperty('--stc-muted', theme.muted);
        combatEl.style.setProperty('--stc-radius', `${theme.radius}px`);
        combatEl.style.setProperty('--stc-font', fontStack);
    }

    // Apply to Floating Cloud
    if (cloudEl) {
        cloudEl.style.setProperty('--cloud-color', theme.cloudColor);
        cloudEl.style.setProperty('--cloud-glow', theme.cloudGlow);
        cloudEl.style.setProperty('--cloud-opacity', String(theme.cloudOpacity));
        cloudEl.style.setProperty('--cloud-scale', String(theme.cloudScale));

        if (theme.cloudFloatSpeed <= 0) {
            cloudEl.classList.add('still');
        } else {
            cloudEl.classList.remove('still');
            cloudEl.style.setProperty('--cloud-speed', `${Math.max(1.5, theme.cloudFloatSpeed)}s`);
        }

        if (theme.cloudSvg && cloudImgEl) {
            const url = await bakeCloudSvgToUrl(theme.cloudSvg);
            if (url) {
                cloudImgEl.src = url;
                cloudEl.classList.add('has-custom-svg');
            } else {
                cloudEl.classList.remove('has-custom-svg');
                cloudImgEl.removeAttribute('src');
            }
        } else if (cloudImgEl) {
            cloudEl.classList.remove('has-custom-svg');
            cloudImgEl.removeAttribute('src');
        }

        const clamped = clampCloudPos(
            parseFloat(cloudEl.style.left) || cloudEl.getBoundingClientRect().left,
            parseFloat(cloudEl.style.top) || cloudEl.getBoundingClientRect().top
        );
        cloudEl.style.left = `${clamped.left}px`;
        cloudEl.style.top = `${clamped.top}px`;
    }
}

function saveChatTheme(theme) {
    const ctx = getCtx();
    if (!hasActiveChat(ctx)) return false;
    if (!ctx.chatMetadata[EXT_KEY] || typeof ctx.chatMetadata[EXT_KEY] !== 'object') {
        ctx.chatMetadata[EXT_KEY] = {};
    }
    ctx.chatMetadata[EXT_KEY].uiTheme = { ...theme };
    if (typeof ctx.saveMetadataDebounced === 'function') {
        ctx.saveMetadataDebounced();
    } else if (typeof ctx.saveMetadata === 'function') {
        ctx.saveMetadata();
    }
    return true;
}

function loadChatTheme() {
    const ctx = getCtx();
    const saved = hasActiveChat(ctx) ? ctx.chatMetadata[EXT_KEY]?.uiTheme : null;
    const theme = saved ? sanitizeTheme(saved, DEFAULT_THEME) : { ...DEFAULT_THEME };
    applyTheme(theme);
}

function resetChatTheme() {
    const ctx = getCtx();
    if (hasActiveChat(ctx) && ctx.chatMetadata[EXT_KEY]) {
        delete ctx.chatMetadata[EXT_KEY].uiTheme;
        if (typeof ctx.saveMetadataDebounced === 'function') ctx.saveMetadataDebounced();
    }
    applyTheme({ ...DEFAULT_THEME });
}

// ---------- Native Function Calling Tool: customize_ui ----------

function registerCustomizeUiTool() {
    if (themeToolRegistered) return;
    const ctx = getCtx();
    if (typeof ctx?.registerFunctionTool !== 'function') return;

    ctx.registerFunctionTool({
        name: 'customize_ui',
        displayName: 'Customize Cloud UI Theme',
        description:
            'Restyle the floating Cloud button and Inventory UI for the CURRENT chat only to match the story genre/vibe ' +
            '(e.g. gothic crimson reliquary, cyberpunk cyan cyberdeck, warm medieval leather satchel). ' +
            'Only pass fields you want to change. Pass reset:true to restore default white cloud.',
        parameters: {
            type: 'object',
            properties: {
                reset: { type: 'boolean', description: 'Set true to reset this chat back to the default UI theme.' },
                title: { type: 'string', description: 'Panel header title (max 32 chars, e.g. "Cyberdeck", "Reliquary").' },
                bg: { type: 'string', description: 'Main panel background color (hex or rgb/rgba).' },
                surface: { type: 'string', description: 'Card/box background color.' },
                slotBg: { type: 'string', description: 'Item slot background color.' },
                border: { type: 'string', description: 'Main border color.' },
                borderSoft: { type: 'string', description: 'Inner soft border color.' },
                accent: { type: 'string', description: 'Highlight/heading accent color.' },
                text: { type: 'string', description: 'Primary readable text color.' },
                muted: { type: 'string', description: 'Secondary label text color.' },
                font: { type: 'string', enum: ['mono', 'serif', 'sans'], description: 'Font style.' },
                radius: { type: 'number', description: 'Corner roundness in px (0-24).' },
                cloudColor: { type: 'string', description: 'Floating cloud fill color (default cloud mode).' },
                cloudGlow: { type: 'string', description: 'Shadow/glow color under the cloud or SVG.' },
                cloudOpacity: { type: 'number', description: 'Cloud opacity (0.3-1).' },
                cloudScale: { type: 'number', description: 'Cloud size multiplier (0.6-1.6).' },
                cloudFloatSpeed: { type: 'number', description: 'Float cycle seconds (1.5-12), or 0 for still.' },
                cloudSvg: {
                    type: 'string',
                    description: 'Optional sanitized <svg viewBox="0 0 32 32">...</svg> to replace the cloud shape for this chat. Pass empty string "" to restore the cloud shape.',
                },
            },
        },
        formatMessage: (args) => (args?.reset ? 'Reset Cloud UI theme' : `Updated Cloud UI theme: ${args?.title || 'custom style'}`),
        action: async (args = {}) => {
            if (args.reset) {
                resetChatTheme();
                return 'UI theme reset to default for this chat.';
            }

            const merged = sanitizeTheme(args, currentTheme);
            await applyTheme(merged);
            const saved = saveChatTheme(merged);

            return saved
                ? `Cloud UI updated and saved for this chat ("${merged.title}").`
                : `Cloud UI updated in memory ("${merged.title}"), open a chat to save it permanently.`;
        },
    });

    themeToolRegistered = true;
}

// ---------- Floating Cloud Creation & Dragging ----------

function clampCloudPos(left, top) {
    if (!cloudEl) return { left, top };
    const w = cloudEl.offsetWidth || 110;
    const h = cloudEl.offsetHeight || 36;
    const maxLeft = Math.max(0, window.innerWidth - w);
    const maxTop = Math.max(24, window.innerHeight - h);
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

function addFloatingCloud() {
    if (document.getElementById('floating-cloud-test')) {
        cloudEl = document.getElementById('floating-cloud-test');
        cloudImgEl = cloudEl.querySelector('.st-cloud-img');
        return;
    }

    cloudEl = document.createElement('div');
    cloudEl.id = 'floating-cloud-test';
    cloudEl.setAttribute('role', 'button');
    cloudEl.setAttribute('aria-label', 'Open Inventory');
    cloudEl.title = 'Tap to open Inventory (drag to move)';

    cloudImgEl = document.createElement('img');
    cloudImgEl.className = 'st-cloud-img';
    cloudImgEl.alt = '';
    cloudImgEl.draggable = false;
    cloudEl.appendChild(cloudImgEl);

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

// ---------- SillyTavern Events & Boot ----------

function bindSillyTavernEvents() {
    if (eventsBound) return;
    const ctx = getCtx();
    if (!ctx?.eventSource || !ctx?.event_types) return;

    if (ctx.event_types.CHAT_CHANGED) {
        ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, () => {
            loadInventoryState();
            loadChatTheme();
        });
    }
    if (ctx.event_types.APP_READY) {
        ctx.eventSource.on(ctx.event_types.APP_READY, () => {
            applySavedCloudPos();
            loadInventoryState();
            loadChatTheme();
        });
    }
    if (ctx.event_types.GENERATION_STARTED) {
        ctx.eventSource.on(ctx.event_types.GENERATION_STARTED, () => {
            syncInventoryPrompt();
        });
    }
    if (ctx.event_types.MESSAGE_RECEIVED) {
        ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, (idx) => {
            processMessageTags(idx);
        });
    }
    eventsBound = true;
}

function init() {
    initInventory({
        onOpenArena: () => {
            closeInventory();
            openCombatArena();
        },
        onResetTheme: () => resetChatTheme(),
        getCurrentTitle: () => currentTheme.title,
    });
    addFloatingCloud();
    initCombat({ getInventorySummary: getInventoryPromptBlock });
    registerCustomizeUiTool();
    bindSillyTavernEvents();
    loadInventoryState();
    loadChatTheme();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}
