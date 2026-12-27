/**
 * 主城五区常驻名称牌（1560×720 设计坐标）。
 * 这只是美术落位，不增减/移动 hotspots.regions[].hit；裁掉左右 140px 的 16:9
 * 可见框内五块牌子仍全部可见。
 * HomeView 与 ArtRuntime 共用此唯一落位表，避免 PNG 边框和文字错位。
 */
import { RegionDef } from '../FortressContracts';

export type NameplateRect = readonly [number, number, number, number];
const PLATE_W = 166;
const PLATE_H = 46;
const CENTERS: Readonly<Record<string, readonly [number, number]>> = {
    R01: [920, 142], // 城堡偏右上方的后广场，绕开主塔与中央大门
    R02: [305, 320], // 生产区房顶上方的山崖平台
    R03: [1225, 334], // 军事工坊上方的空白台地
    R04: [408, 126], // 研究区观测装置右上方
    R05: [1150, 142], // 指挥区塔楼左侧天空
};

export function regionDisplayName(def: RegionDef): string {
    return def.id === 'R01' ? '主城区' : def.name;
}

export function regionNameplateRect(def: RegionDef): NameplateRect {
    const point = CENTERS[def.id] ?? [def.hit.x + def.hit.w / 2, def.hit.y + def.hit.h / 2];
    return [point[0] - PLATE_W / 2, point[1] - PLATE_H / 2, PLATE_W, PLATE_H];
}
