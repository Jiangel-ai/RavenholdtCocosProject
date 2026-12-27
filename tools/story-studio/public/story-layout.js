(function(){const exports={};
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dialogueRect = dialogueRect;
exports.fitImage = fitImage;
exports.figureRect = figureRect;
exports.isDimmed = isDimmed;
function dialogueRect(width, combat) {
    return { x: 0, y: combat ? 245 : -250, width: Math.max(1, width - 20), height: combat ? 155 : 205 };
}
function fitImage(width, height, sourceWidth, sourceHeight, fit = 'contain') {
    if (fit === 'stretch' || !(sourceWidth > 0 && sourceHeight > 0))
        return { width, height };
    const r = fit === 'cover' ? Math.max(width / sourceWidth, height / sourceHeight) : Math.min(width / sourceWidth, height / sourceHeight);
    return { width: sourceWidth * r, height: sourceHeight * r };
}
function figureRect(width, combat, pos, sourceWidth = 330, sourceHeight = 400, legacyStretch = false) {
    const scale = Math.max(.3, Math.min(2, pos.scale ?? 1));
    const ratio = Math.max(.05, Math.min(1.5, pos.sizeRatio ?? .5));
    const aspect = sourceWidth > 0 && sourceHeight > 0 ? sourceWidth / sourceHeight : 330 / 400;
    const size = pos.sizeMode === 'viewportWidth' ? { width: width * ratio, height: width * ratio / aspect } : pos.sizeMode === 'viewportHeight' ? { width: 720 * ratio * aspect, height: 720 * ratio } : fitImage(330 * scale, 400 * scale, sourceWidth, sourceHeight, legacyStretch && !pos.anchor ? 'stretch' : 'contain');
    const a = pos.anchor;
    if (!a)
        return { x: Math.max(-1, Math.min(1, pos.x)) * 730, y: Math.max(-1, Math.min(1, pos.y)) * 310, ...size };
    const box = dialogueRect(width, combat);
    const x = a.horizontal === 'left' ? -width / 2 + size.width / 2 + a.offsetX : a.horizontal === 'right' ? width / 2 - size.width / 2 - a.offsetX : a.offsetX;
    const y = a.vertical === 'top' ? 360 - size.height / 2 - a.offsetY : a.vertical === 'bottom' ? -360 + size.height / 2 + a.offsetY : a.vertical === 'dialogueTop' ? box.y + box.height / 2 + size.height / 2 + a.offsetY : a.vertical === 'dialogueBottom' ? box.y - box.height / 2 - size.height / 2 - a.offsetY : a.offsetY;
    return { x, y, ...size };
}
function isDimmed(line, characterId) {
    return line.dimAll === true || !!(characterId && line.speakerCharacterId && line.speakerCharacterId !== characterId);
}
globalThis.StoryLayout=exports;})();
