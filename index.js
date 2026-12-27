(() => {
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

    // Pre-bake every item once into a lightweight PNG data URL
    Object.entries(ITEM_TEMPLATES).forEach(([key, t]) => {
        t.dataUrl = bakeSpriteUrl(t.grid, PAL, key);
    });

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
        armor: 'Chest Armor',
        acc1: 'Accessory 1',
        acc2: 'Accessory 2',
    };

    const equipped = {
        weapon1: null,
        weapon2: null,
        armor: null,
        acc1: null,
        acc2: null,
    };

    const bag = [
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

    let selection = { area: 'bag', key: 0 };
    let toastTimer = null;

    // Cached DOM elements (no recreation on click!)
    let overlayEl = null;
    const equipEls = {};
    const bagEls = [];
    let ui = {};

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
        }, 2000);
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
        const tmpl = ITEM_TEMPLATES[entry.id];

        if (tmpl.slotType === 'consumable') {
            entry.qty--;
            if (entry.qty <= 0) bag[bagIdx] = null;
            showToast(`Drank ${tmpl.name} (+50 HP)`);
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

        // Stack-safe equip: only move 1 item if stack has qty > 1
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
        showToast(`${previous ? 'Swapped' : 'Equipped'} ${tmpl.name} → ${EQUIP_LABEL[targetSlot]}`);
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
        const tmpl = ITEM_TEMPLATES[entry.id];
        bag[emptyIdx] = entry;
        equipped[slotKey] = null;
        selection = { area: 'bag', key: emptyIdx };
        showToast(`Unequipped ${tmpl.name}`);
        renderAll();
    }

    function updateTotals() {
        let atk = 5, def = 2, mag = 0;
        EQUIP_KEYS.forEach((k) => {
            const entry = equipped[k];
            if (!entry) return;
            const s = ITEM_TEMPLATES[entry.id].stats;
            atk += s.atk;
            def += s.def;
            mag += s.mag;
        });
        ui.totAtk.textContent = atk;
        ui.totDef.textContent = def;
        ui.totMag.textContent = mag;
    }

    function updateSlotVisual(slotRef, entry, ghostUrl, labelPrefix, isActive, isCompatible) {
        const { btn, img, qty } = slotRef;
        btn.className = 'st-inv-slot' + (isActive ? ' active' : '') + (isCompatible ? ' highlight' : '');

        if (entry) {
            const tmpl = ITEM_TEMPLATES[entry.id];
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
        const bagFull = bag.every((b) => b !== null);

        ui.actionBtn.style.display = 'block';
        ui.altBtn.style.display = 'none';

        if (!entry) {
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

        const tmpl = ITEM_TEMPLATES[entry.id];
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
            ui.actionBtn.textContent = 'Drink (+50 HP)';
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
            selectedSlotType = ITEM_TEMPLATES[bag[selection.key].id].slotType;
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
                        <div class="st-inv-hint">Tap to inspect &bull; Double-tap (or button) to Equip / Unequip.</div>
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

        // Mount equipment slot buttons once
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

        // Mount 12 bag slot buttons once
        const bagGrid = document.getElementById('st-inv-bag-grid');
        bag.forEach((_, idx) => {
            const slotRef = makeSlotButton();
            slotRef.btn.addEventListener('click', () => {
                selection = { area: 'bag', key: idx };
                renderAll();
            });
            slotRef.btn.addEventListener('dblclick', () => equipFromBag(idx));
            bagGrid.appendChild(slotRef.btn);
            bagEls.push(slotRef);
        });

        // Close handlers
        ui.close.addEventListener('click', () => toggleInventory(false));
        overlayEl.addEventListener('click', (e) => {
            if (e.target === overlayEl) toggleInventory(false);
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && overlayEl.classList.contains('open')) {
                toggleInventory(false);
            }
        });

        renderAll();
    }

    function toggleInventory(forceOpen) {
        if (!overlayEl) createInventoryUI();
        const shouldOpen = typeof forceOpen === 'boolean'
            ? forceOpen
            : !overlayEl.classList.contains('open');

        overlayEl.classList.toggle('open', shouldOpen);
        overlayEl.setAttribute('aria-hidden', String(!shouldOpen));
        if (shouldOpen) renderAll();
    }

    function addFloatingCloud() {
        if (document.getElementById('floating-cloud-test')) return;

        const cloud = document.createElement('div');
        cloud.id = 'floating-cloud-test';
        cloud.setAttribute('role', 'button');
        cloud.setAttribute('aria-label', 'Open Inventory');
        cloud.title = 'Tap to open Inventory (drag to move)';
        document.body.appendChild(cloud);

        let isDown = false;
        let moved = false;
        let startX = 0;
        let startY = 0;
        let origLeft = 0;
        let origTop = 0;
        const DRAG_THRESHOLD = 8;

        cloud.addEventListener('pointerdown', (e) => {
            if (e.button && e.button !== 0) return;

            isDown = true;
            moved = false;
            startX = e.clientX;
            startY = e.clientY;

            const rect = cloud.getBoundingClientRect();
            origLeft = rect.left;
            origTop = rect.top;

            cloud.style.left = `${origLeft}px`;
            cloud.style.top = `${origTop}px`;
            cloud.classList.add('dragging');
            cloud.setPointerCapture(e.pointerId);
        });

        cloud.addEventListener('pointermove', (e) => {
            if (!isDown) return;

            const dx = e.clientX - startX;
            const dy = e.clientY - startY;

            if (!moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
                moved = true;
            }

            if (moved) {
                const maxLeft = window.innerWidth - cloud.offsetWidth;
                const maxTop = window.innerHeight - cloud.offsetHeight;
                const newLeft = Math.max(0, Math.min(maxLeft, origLeft + dx));
                const newTop = Math.max(24, Math.min(maxTop, origTop + dy));

                cloud.style.left = `${newLeft}px`;
                cloud.style.top = `${newTop}px`;
            }
        });

        function endInteraction(e) {
            if (!isDown) return;
            isDown = false;
            cloud.classList.remove('dragging');

            if (cloud.hasPointerCapture(e.pointerId)) {
                cloud.releasePointerCapture(e.pointerId);
            }

            if (!moved) {
                cloud.classList.remove('tapped');
                void cloud.offsetWidth;
                cloud.classList.add('tapped');
                toggleInventory();
            }
        }

        cloud.addEventListener('pointerup', endInteraction);
        cloud.addEventListener('pointercancel', endInteraction);
    }

    function init() {
        createInventoryUI();
        addFloatingCloud();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();