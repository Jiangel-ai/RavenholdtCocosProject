/**
 * 体力消耗与补充的唯一算法位置（S3.5，用户口径 2026-11-08）。
 *
 * 消耗规则（内容表 `stamina.cost`，不在代码里写数字）：
 *   - 一次战斗 **5 点**（`perBattle`）；
 *   - 持有减费遗物后单场 **3 点**（`perBattleWithRelic`，后期遗物才有，本期不判遗物从哪来）；
 *   - **远征扫荡 = 所选远征的战斗数 × 单场消耗**（扫荡不是另一个价目表，只是场数不同）；
 *   - **开战即扣、战斗失败不返还**（`chargeAtStart` / `refundOnFailure=false`）——所以「够不够」
 *     必须在开战前用 `shortfallOf` 判定，扣完就没有回滚路径。
 *
 * 补充规则（内容表 `stamina.replenish`，同日用户裁定「体力不足时可用购买货币、物品来补充」）：
 *   - 差额只补到**本次出征所需**，多出来的部分不扣（不为一次远征多花一份货币）；
 *   - **不越过上限**：满体力时补不出「溢出点数」，否则等于绕开 `cap`；
 *   - 补完仍有 `remaining > 0` → 仍不可开战（可以换一条渠道再补，但不会自动扣）。
 *
 * 本期只做「算」，不做「扣」也不做「卖」：消耗/补充入口随 M4 远征与商城落地，
 * 到那时只调这里的纯函数 + 一个扣减函数，不在别处长第二套公式（02 §9.4 / §9.6）。
 *
 * 纯函数：零 `cc`、零时钟、零 IO，可直接被 tests/run-fortress-simulation.ts 驱动。
 */
import {
    StaminaCostDef,
    StaminaCharge,
    StaminaView,
    StaminaReplenish,
    StaminaReplenishDef,
    StaminaReplenishChannelDef,
} from '../FortressContracts';

/**
 * 算一次出征的体力账单。
 * @param battleCount 参战场数，必须是非负安全整数（0 = 空扫荡，返回 0，不抛——UI 预览需要）
 * @param hasRelic 是否持有减费遗物；只影响单场价，不影响场数
 */
export function chargeOf(cost: StaminaCostDef, battleCount: number, hasRelic: boolean): StaminaCharge {
    if (!Number.isSafeInteger(battleCount) || battleCount < 0) {
        throw new Error('FortressStamina: battleCount 必须是非负整数，实为 ' + String(battleCount));
    }
    const perBattle = hasRelic ? cost.perBattleWithRelic : cost.perBattle;
    if (!Number.isSafeInteger(perBattle) || perBattle < 0) {
        throw new Error('FortressStamina: 单场消耗必须是非负整数（content 校验应已拦截）');
    }
    return { battleCount, perBattle, total: battleCount * perBattle };
}

/**
 * 还差多少体力（0 = 够）。差额就是补充弹窗要报给玩家的数，也是 `replenishOf` 的输入。
 */
export function shortfallOf(view: StaminaView, charge: StaminaCharge): number {
    return Math.max(0, charge.total - view.current);
}

/**
 * 补一次体力：把 `shortfall` 用一条渠道（一次回复 `amount` 点）补掉。
 *
 * 三条硬规则（对应 02 §9.6）：
 *   1. 只补差额（`applied ≤ shortfall`）——多出来的份额不消耗，也不转化成体力；
 *   2. 不越过上限（`applied ≤ cap − current`）——满体力时什么都补不进去；
 *   3. 不自动重试：一次调用只补一条渠道的一次量，`remaining > 0` 交回调用方决定下一步。
 *
 * @param view 当前体力视图（`hudModel(now).stamina`）；上限与当前值都从它取，调用方不再减一遍
 * @param amount 该渠道一次补充的回复量；必须是正整数（null/0 的渠道由 `availableReplenishChannels` 过滤）
 */
export function replenishOf(shortfall: number, amount: number, view: StaminaView): StaminaReplenish {
    if (!Number.isSafeInteger(shortfall) || shortfall < 0) {
        throw new Error('FortressStamina: shortfall 必须是非负整数，实为 ' + String(shortfall));
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) {
        throw new Error('FortressStamina: 补充量必须是正整数（未定价的渠道不该被调用），实为 ' + String(amount));
    }
    if (!Number.isSafeInteger(view.current) || !Number.isSafeInteger(view.cap)) {
        throw new Error('FortressStamina: 体力 current/cap 必须是安全整数');
    }
    const capSlack = Math.max(0, view.cap - view.current);
    const applied = Math.min(shortfall, amount, capSlack);
    return { shortfall, applied, remaining: shortfall - applied };
}

/**
 * 当前可用的补充渠道：`enabled=false` → 空；逐条丢掉 `amount` 未定价/非正整数的渠道。
 * **不做兜底定价**——没有数值的渠道就是不可用，编一个数会让玩家点出一个不存在的价格。
 */
export function availableReplenishChannels(
    def: StaminaReplenishDef,
): StaminaReplenishChannelDef[] {
    if (!def.enabled) return [];
    return def.channels.filter(
        (c) => typeof c.amount === 'number' && Number.isSafeInteger(c.amount) && c.amount > 0,
    );
}
