/** Minimal affine UITransform for headless Creator touch tests.
 * Unlike the old mock, node/world conversion never silently subtracts half a
 * viewport. That subtraction belongs exclusively to UI->Canvas conversion.
 */
module.exports = function makeUITransform(Vec3) {
    return class UITransform {
        constructor() {
            this.contentSize = { width: 0, height: 0 };
            this.anchorX = .5;
            this.anchorY = .5;
        }
        setContentSize(width, height) { this.contentSize = { width, height }; }
        convertToWorldSpaceAR(point) {
            let x = point.x, y = point.y;
            for (let node = this.node; node; node = node.parent) {
                x = x * (node.scale?.x ?? 1) + node.position.x;
                y = y * (node.scale?.y ?? 1) + node.position.y;
            }
            return new Vec3(x, y, point.z);
        }
        convertToNodeSpaceAR(point) {
            const ancestors = [];
            for (let node = this.node; node; node = node.parent) ancestors.unshift(node);
            let x = point.x, y = point.y;
            for (const node of ancestors) {
                x = (x - node.position.x) / (node.scale?.x ?? 1);
                y = (y - node.position.y) / (node.scale?.y ?? 1);
            }
            return new Vec3(x, y, point.z);
        }
    };
};
