/**
 * S4-A · Transport 接缝（State/Transport 层）
 *
 * **本文件就是接缝本身**：上层（FortressClient / Module / View）只依赖这里的类型，
 * 不依赖任何具体实现。M1 的实现是 `FortressMockServer`（本地权威内核 + 幂等表 + 注入时钟）；
 * M2 换成 HTTP 实现时，只加一个文件、不改上面任何一行——这正是 03 §A.1「FortressClient 是
 * 唯一网络出入口」与 §A.2「FortressNetClient」的落点。
 *
 * 三条硬规则：
 *   1. **幂等键由调用方给**（`dispatch(cmd, requestId)`），实现方以 `(requestId, 命令体指纹)`
 *      为幂等表主键（M1 修复轮 / QA D4：只认 requestId 会让"同键换命令"静默丢失第二条）。
 *      键在命令未获确认前不可变更（04 §2「通用约定」），所以生成器必须是**确定性**的：
 *      本文件用递增序号，不读 `Date.now()`、不用随机数——时钟唯一来源仍是 FortressModule.nowMs()。
 *   2. 回执形状**只有一种**（CommandAck）：成功/失败/传输失败都走同一形状，靠 `payload` /
 *      `retryable` 区分。多套形状会让上层写三层分支，而三层分支里必有一层没人测。
 *   3. 传输失败（离线/中断）**不是业务拒绝**：`retryable = true` + `payload = null`，
 *      调用方必须把命令留在队列里稍后重放（04 §2.8 的 5000 同族语义）。
 *
 * 纯类型 + 一个纯函数工厂：零 `cc`、零 IO、零时钟读取。
 */

import type {
    CommandAck,
    FortressCommand,
    FortressTransport,
} from '../../FortressContracts';

export type {
    CommandAck,
    FortressCommand,
    FortressCommandKind,
    FortressTransport,
} from '../../FortressContracts';

/** 请求编号前缀（便于在日志里区分通道）。命令未获确认前不得变更（04 §2）。 */
const REQUEST_ID_PREFIX = 'frq';

/**
 * 请求编号生成器（确定性、无时钟、无随机）。
 *
 * 幂等键的唯一要求是「同一命令的重试复用同一个键」——所以键在**入队时**生成一次、
 * 存在待确认队列里，重放时原样再用（见 FortressClient 的 pending 项）。
 * 反过来，新命令必须用新键，否则会被服务端当成重放而**静默不生效**。
 */
export function createRequestIdFactory(prefix: string = REQUEST_ID_PREFIX): () => string {
    let seq = 0;
    return () => {
        seq += 1;
        return `${prefix}-${seq}`;
    };
}

/**
 * 命令体指纹（幂等表的**第二半个键**，M1 修复轮 / QA D4）。
 *
 * 问题：幂等表只以 requestId 为键时，"同键换一条完全不同的命令"会返回第一条的结果，
 * 第二条命令**静默不生效**。M1 的客户端每次新命令都用新序号，不会触发；但
 * `createRequestIdFactory` 是内存序号（页面重载后从 `frq-1` 重来），M2 接 HTTP 后
 * 一旦复用键就会出现"客户端以为成功、服务端什么都没做"——这类 bug 最难查。
 *
 * 定义（**规范形 canonical form**，不做哈希）：键名按字典序、无空白、缺省字段省略。
 *   `{kind:'upgrade', buildingId:'PR01'}` → `{"buildingId":"PR01","kind":"upgrade"}`
 *   `{kind:'cancel', queueId:7}`          → `{"kind":"cancel","queueId":7}`
 * 为什么存原串而不是 digest：命令体只有 1~2 个字段，原串可直接在日志/表里读，
 * 且**跨语言可肉眼对拍**（TS 的 JSON.stringify 与 Python 的
 * `json.dumps(sort_keys=True, separators=(",",":"))` 逐字同形，见
 * `server/src/fortress/idempotency.py:command_fingerprint` 与对拍断言）。
 * 真 HTTP 侧落 `idempotency_log.cmd_fingerprint`（04 §3.8），长度上限足够。
 *
 * 纯函数：不改入参、不读时钟、不抛异常（未知 kind 也照样序列化——拒绝未知命令是
 * 执行层的事，指纹层只负责"两条命令是不是同一条"）。
 */
export function commandFingerprint(cmd: FortressCommand): string {
    // 字段顺序钉死为字典序：buildingId < kind < queueId（新增字段必须插进字典序位置，
    // 否则两端规范形分叉，指纹比对会静默变成"永远不相等"→ 幂等失效）。
    const parts: string[] = [];
    if (cmd.buildingId !== undefined) {
        parts.push('"buildingId":' + JSON.stringify(cmd.buildingId));
    }
    parts.push('"kind":' + JSON.stringify(cmd.kind));
    if (cmd.queueId !== undefined) {
        parts.push('"queueId":' + JSON.stringify(cmd.queueId));
    }
    return '{' + parts.join(',') + '}';
}

/** 一次 dispatch 的回执是否是「传输失败、需重放」（见文件头规则 3）。 */
export function isRetryableAck(ack: CommandAck): boolean {
    return ack.retryable === true;
}/** 一次 dispatch 是否被服务端接受（业务成功）。 */
export function isOkAck(ack: CommandAck): boolean {
    return ack.retryable !== true && ack.payload !== null && ack.payload.ok === true;
}

/** 命令种类 → 可读标签（日志与遥测用；端点常量唯一来源仍是 FORTRESS_ENDPOINTS）。 */
export function commandLabel(cmd: FortressCommand): string {
    const id = cmd.kind === 'upgrade'
        ? (cmd.buildingId ?? '-')
        : (cmd.queueId === undefined ? '-' : String(cmd.queueId));
    return `${cmd.kind}:${id}`;
}
