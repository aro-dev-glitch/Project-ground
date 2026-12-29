import {
    initInventory,
    openInventory,
    closeInventory,
    handleAppReady,
    handleChatChanged,
    handleMessageReceived,
    syncInventoryPrompt,
    sanitizeSvg,
} from './inventory.js';
import { initCombat, openCombatArena, closeCombatArena } from './combat.js';

(() => {
    const EXT_KEY = 'cloud_rpg_inventory';
    let cloudEl = null;
    let eventsBound = false;
    let cloudSvgCache = { raw: '', url: '' };

    function getCtx() {
        return window.SillyTavern?.getContext?.() || null;
    }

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

    function applyCloudTheme(theme) {
        if (!cloudEl) return;
        const t = theme || {};

        cloudEl.style.setProperty('--cloud-color', t.cloudColor || '#ffffff');
        cloudEl.style.setProperty('--cloud-glow', t.cloudGlow || 'rgba(0, 0, 0, 0.25)');
        cloudEl.style.setProperty('--cloud-scale', String(t.cloudSize || 1));
        cloudEl.style.setProperty('--cloud-opacity', String(t.cloudOpacity ?? 0.92));
        cloudEl.style.setProperty('--cloud-speed', `${t.cloudSpeed || 5}s`);

        const rawSvg = typeof t.cloudSvg === 'string' ? t.cloudSvg.trim() : '';
        if (rawSvg) {
            if (cloudSvgCache.raw !== rawSvg) {
                const safe = sanitizeSvg(rawSvg, { size: 64, pixel: false });
                if (safe) {
                    cloudSvgCache = {
                        raw: rawSvg,
                        url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(safe)}`,
                    };
                } else {
                    cloudSvgCache = { raw: '', url: '' };
                }
            }

            if (cloudSvgCache.url) {
                cloudEl.classList.add('has-custom-svg');
                let img = cloudEl.querySelector('.st-cloud-custom-img');
                if (!img) {
                    img = document.createElement('img');
                    img.className = 'st-cloud-custom-img';
                    img.draggable = false;
                    img.alt = '';
                    cloudEl.appendChild(img);
                }
                if (img.getAttribute('src') !== cloudSvgCache.url) {
                    img.src = cloudSvgCache.url;
                }
                return;
            }
        }

        cloudEl.classList.remove('has-custom-svg');
        const oldImg = cloudEl.querySelector('.st-cloud-custom-img');
        if (oldImg) oldImg.remove();
        cloudSvgCache = { raw: '', url: '' };
    }

    function addFloatingCloud() {
        if (document.getElementById('floating-cloud-test')) {
            cloudEl = document.getElementById('floating-cloud-test');
            return;
        }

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
                const invOpen = document.getElementById('st-inv-overlay')?.classList.contains('open');
                if (invOpen) closeInventory();
                else openInventory();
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

    function bindSillyTavernEvents() {
        if (eventsBound) return;
        const ctx = getCtx();
        if (!ctx?.eventSource || !ctx?.event_types) return;

        if (ctx.event_types.CHAT_CHANGED) {
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, () => {
                closeCombatArena();
                handleChatChanged();
            });
        }
        if (ctx.event_types.APP_READY) {
            ctx.eventSource.on(ctx.event_types.APP_READY, () => {
                applySavedCloudPos();
                handleAppReady();
            });
        }
        if (ctx.event_types.GENERATION_STARTED) {
            ctx.eventSource.on(ctx.event_types.GENERATION_STARTED, () => {
                syncInventoryPrompt();
            });
        }
        if (ctx.event_types.MESSAGE_RECEIVED) {
            ctx.eventSource.on(ctx.event_types.MESSAGE_RECEIVED, (messageIndex) => {
                handleMessageReceived(messageIndex);
            });
        }
        eventsBound = true;
    }

    function init() {
        addFloatingCloud();
        initInventory({
            onThemeChange: applyCloudTheme,
            onOpenCombat: () => {
                closeInventory();
                openCombatArena();
            },
        });
        initCombat();
        bindSillyTavernEvents();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();