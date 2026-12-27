/** Content table shapes only. Runtime constants and public compatibility exports remain in FortressContracts. */
export interface ResourceDef {
    id: string;
    name: string;
    capBase: number;
    capIncPerKeepLevel: number;
    visible: boolean;
}

/**
 * 体力规则（S3.5 新增，内容表 `stamina` 块）。
 * 体力是**独立数值**：不占 resources[] 的仓储上限，也不进 storageCap。
 * 上限 = capBase + capBonusPerCard × (持有的卡种类数)，卡种类由 cards[] 声明
 * （weekly / monthly，各 +50；同时持有则叠加）。
 * 回复按 `regenSecPerPoint` 秒 1 点，满后不再累积（不留溢出池）。
 */
export interface StaminaDef {
    regenSecPerPoint: number;
    capBase: number;
    capBonusPerCard: number;
    /** 能提升上限的卡种类 id；顺序无关，数量决定上限的叠加份数 */
    cards: readonly string[];
    /** 用途说明（手工远征 / 远征扫荡），仅供文档与 UI 提示，不参与计算 */
    uses?: readonly string[];
    /** 消耗口径（S3.5 追加，用户 2026-11-08）：一次战斗 5 点 / 遗物减至 3 点 / 失败不返还 */
    cost: StaminaCostDef;
    /** 补充口径（S3.5 追加，用户 2026-11-08）：不足时可用购买货币 / 物品补足差额 */
    replenish: StaminaReplenishDef;
}

/**
 * 体力消耗规则（内容表 `stamina.cost`）。
 * 「扫荡按所选远征战斗数计算」不是独立字段：扫荡消耗 = 战斗数 × 单场消耗，
 * 算法只有一处（Simulation/FortressStamina.ts 的 costOfBattles），不在数据里再存一份。
 */
export interface StaminaCostDef {
    /** 单场战斗基础消耗（用户口径：5 点） */
    perBattle: number;
    /** 持有减费遗物后的单场消耗（用户口径：后期可减至 3 点） */
    perBattleWithRelic: number;
    /** true = 开战即扣；与 refundOnFailure 一起表达「先扣不退」 */
    chargeAtStart: boolean;
    /** 战斗失败是否返还；用户口径 false（失败不退） */
    refundOnFailure: boolean;
}

/** 一次远征 / 一次扫荡的体力账单（Simulation/FortressStamina.ts 的返回值）。 */
export interface StaminaCharge {
    /** 参战场数：手工远征 = 1；扫荡 = 所选远征的战斗数 */
    battleCount: number;
    /** 本次实际单场消耗（含遗物减费） */
    perBattle: number;
    /** 总消耗 = battleCount × perBattle */
    total: number;
}

/** 补充渠道类型：货币（去商城买）或物品（用背包里的药）。 */
export type StaminaReplenishKind = 'currency' | 'item';

/**
 * 一条补充渠道（内容表 `stamina.replenish.channels[]`）。
 * 只声明「用哪种资源补」，**不含价格**：价格与单次回复量属 M4 商城/背包数值。
 * amount 为 null = 该渠道尚未定价，`availableReplenishChannels` 会把它过滤掉——
 * 宁可少一条渠道，也不按 1 点/次 之类的臆造数字算账。
 */
export interface StaminaReplenishChannelDef {
    /** 渠道键：currency 渠道与顶栏扩充位同键（premiumCurrency）；item 渠道即背包物品键 */
    key: string;
    label: string;
    kind: StaminaReplenishKind;
    /** 单次补充回复多少点；null = 未定价（M4 落地时填） */
    amount: number | null;
}

/** 补充规则（内容表 `stamina.replenish`）。enabled=false → 不展示补充入口。 */
export interface StaminaReplenishDef {
    enabled: boolean;
    channels: readonly StaminaReplenishChannelDef[];
    /** 说明文案（数据侧留痕用，不参与计算） */
    note?: string;
}

/**
 * 一次补充的结果。
 * 口径：只补到**本次出征所需**（applied ≤ shortfall），且**不越过上限**（最多补到 cap）；
 * remaining > 0 = 还差，仍不允许开战（可以换一条渠道再补）。
 */
export interface StaminaReplenish {
    shortfall: number;
    applied: number;
    remaining: number;
}

/** 百分比一律 bp（万分比）；与 resolveNumericPropertyV11 的 10000+percentBp 一致。 */
export interface ModifierDef {
    propertyId: string;
    operation: 'add_flat' | 'add_percent_bp';
    value: number;
}

/** 产出率曲线的 bp 系数（内容表 `fortress.productionCurve`，02 §3.1）。 */
export interface ProductionCurveDef {
    constantBp: number;
    linearBp: number;
    quadraticBp: number;
    note?: string;
}

export interface BuildingLevelDef {
    level: number;
    /** Lv1 可省略（模型 1：解锁即免费建成、不占队列）；Lv>=2 必填。 */
    buildDurationSec?: number;
    cost?: Record<string, number>;
    /**
     * 每小时产量（点/小时，可含两位小数）。
     * **内容文件里不写这一项**——它由 `BuildingDef.production × fortress.productionCurve`
     * 在加载时算出来（02 §3.1：rate = base × K(Lv) / 10000），`parseFortressContent` 负责展开。
     * 之所以不在 JSON 里逐级存 30 个绝对值：30 级 × 5 资源的表一旦手抄就再也证明不了对不对。
     */
    produces?: Record<string, number>;
    bonus?: { modifiers: ModifierDef[] };
}

export interface BuildingDef {
    id: string;                  // 机器键：HL01 / PR01 / ...（见文件头裁定 3）
    name: string;
    maxLevel: number;
    unlockRequires: {
        fortressLevel?: number;
        buildingId?: string;
        level?: number;
    };
    /**
     * 挂机产出**基础率**（点/小时，Lv1 的值）。只有 5 座生产建筑有：PR01 木材 / PR02 石料 /
     * PR03 建材 / PR04 灵魂结晶 / PR05 金币（02 §3.1）。PR06 粮仓是容器、其余 10 座不产出。
     * 逐级产量由 `production × K(Lv)` 展开，见 `BuildingLevelDef.produces`。
     */
    production?: Record<string, number>;
    levels: BuildingLevelDef[];
}

export interface TechNodeDef {
    id: string;
    /** 面板显示名（01 §4.2「名称」列）。2B 起**必填**：面板文案一律取内容表，不拼中文。 */
    name: string;
    tree: string;
    tier: number;
    requires: string[];
    researchDurationSec: number;
    cost: Record<string, number>;
    /** 效果描述（01 §4.2「效果」列原文）。2C 的 `modifiers` 是它的机器可读版；
     *  2B 面板只展示这段文案，不做数值解析（解析文案 = 把中文当接口）。 */
    effect: string;
    /**
     * 建筑资格（01 §4.1 总则「职业强化线 T4/T5 另需黯蚀实验室 Lv10」、
     * §4.2 EF-09 效果列「需炼金花园 Lv10」）。
     * 不给 = 只需要塞等级与前置科技。校验失败归 `2011 TECH_PREREQ_NOT_MET`，
     * message 里点名缺哪座建筑——04 没有为"建筑资格"单开错误码，也不该开（玩家处置一致：去升那座楼）。
     */
    requiresBuilding?: { buildingId: string; level: number };
    productionBonus?: ReadonlyArray<{
        resourceIds: string[];
        percentBp: number;
    }>;
    modifiers?: ModifierDef[];
    /** 遗物统御等跨模块收益的机器可读增量；数值均为增量，百分比单位 bp。 */
    gameplayBonus?: {
        relicSlots?: number;
        relicCarryLimit?: number;
        expeditionRewardPercentBp?: number;
        relicSalvagePercentBp?: number;
    };
}

export interface FortressContent {
    version: number;             // 单调递增；server/client 一致才允许操作
    resources: ResourceDef[];
    /** 体力规则（S3.5，02 §?：5 分钟 1 点，上限 150，月卡/周卡各 +50）。 */
    stamina: StaminaDef;
    fortress: {
        buildingSlots: ReadonlyArray<{ keepLevel: number; slots: number }>;
        queueSlots: { base: number; paidExtMax: number; monthlyCardBonus: number };
        /** 产出率曲线（02 §3.1）。K(Lv) = (constantBp + linearBp×(Lv−1) + quadraticBp×(Lv−1)²) / 10000 */
        productionCurve: ProductionCurveDef;
    };
    buildings: BuildingDef[];
    tech: {
        trees: ReadonlyArray<{ id: string; name: string }>;
        /** 层级 → 图书馆等级（01 §4.1）。阈值表，tier 与 libraryLevel 双严格升序。 */
        tierUnlock: ReadonlyArray<{ tier: number; libraryLevel: number }>;
        /** 研发槽位阈值表（图书馆 Lv1~9 一槽 / Lv10 起两槽）：取 `libraryLevel <= 当前等级` 的最后一档。 */
        researchSlotsByLibraryLevel: ReadonlyArray<{ libraryLevel: number; slots: number }>;
        nodes: TechNodeDef[];
    };
    cancel: {
        fullWindowSec: number;
        refundFullBp: number;
        refundPartialBp: number;
    };
    /** M3+ 才启用。04 §2.4b 正文用 `freeAcceleratePerDay`、内容块用 `freePerDay`，
     *  两处键名不一致；M0 骨架只做可选占位，不实现、不校验，待 S2 裁定后统一。 */
    accelerate?: {
        freePerDay: number;
        freeMinutesPerUse: number;
        monthlyCardExempt: boolean;
        items: Record<string, number>;
        itemEntryAction?: 'consume' | 'navigate';
    };
}

