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

const svgRamCache = new Map();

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
            if (
                lowerVal.includes('javascript:') ||
                lowerVal.includes('http://') ||
                lowerVal.includes('https://') ||
                lowerVal.includes('data:')
            ) {
                node.removeAttribute(attr.name);
                continue;
            }
            // Allow only internal gradient references like url(#grad1)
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

export function bakeSvgIntoCache(svgMarkup, res, style, onReady) {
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
            // Keep fallback icon
        }
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(finalSvg);
    return null;
}

export function clearSvgCache() {
    svgRamCache.clear();
}