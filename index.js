async function sendXD() {
    const ctx = window.SillyTavern?.getContext?.();
    if (!ctx) return;

    const cmd = '/sendas name=Assistant XD';

    if (typeof ctx.executeSlashCommandsWithOptions === 'function') {
        await ctx.executeSlashCommandsWithOptions(cmd);
    } else if (typeof ctx.executeSlashCommands === 'function') {
        await ctx.executeSlashCommands(cmd);
    }
}

function addFloatingCloud() {
    if (document.getElementById('floating-cloud-test')) {
        return;
    }

    const cloud = document.createElement('div');
    cloud.id = 'floating-cloud-test';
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
            sendXD();
        }
    }

    cloud.addEventListener('pointerup', endInteraction);
    cloud.addEventListener('pointercancel', endInteraction);
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', addFloatingCloud);
} else {
    addFloatingCloud();
}
