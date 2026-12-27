/**
 * S5-B · XHR 通道（产品侧的 `HttpChannel` 实现）
 *
 * 为什么单开一个文件：`FortressHttpTransport` 必须能在 headless 里被驱动，所以它只认抽象的
 * `HttpChannel`（零 IO、零全局对象）；真正的 IO 只有这里一处。e2e 用 Node 的 http 模块实现
 * 同一个接口，产品侧用本文件——两条通道跑同一套 transport 代码，才不会出现"测的和跑的不是一份"。
 *
 * 三条硬规则：
 *   1. **非 2xx 不 reject**：HTTP 状态码是服务端说的话，交给 transport 判业务拒绝；
 *      只有网络错误 / 超时才 reject（那是"没说成话"，语义完全不同）。
 *   2. **超时必须设**：没有超时的 XHR 在弱网下会挂到 TCP 超时（数十秒），表现为"点了没反应"，
 *      玩家会连点 → 同一条命令排 N 次。默认 8s，取值在 `DEFAULT_TIMEOUT_MS`。
 *   3. **不解析 JSON**：解析归 transport（形状守卫只有一处）。这里只负责把 responseText 带回。
 *
 * 运行时依赖：`XMLHttpRequest` 是 Cocos Creator 的 JS 运行时（浏览器 / JSB）都提供的全局对象。
 * 缺它（例如某些原生精简环境）→ 立刻 reject 并给出明确错误，不静默降级成"永远成功"。
 */

import type { HttpChannel, HttpExchange } from './FortressHttpTransport';

/** 弱网容忍上限：8s。低于这个值会在 2G/电梯场景误报失败；高于它玩家已经开始连点了。 */
const DEFAULT_TIMEOUT_MS = 8000;

export interface XhrChannelOptions {
    timeoutMs?: number;
}

export function createXhrHttpChannel(o: XhrChannelOptions = {}): HttpChannel {
    const timeoutMs = o.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : o.timeoutMs;
    return {
        send(method: 'GET' | 'POST', url: string, body: string | null): Promise<HttpExchange> {
            return new Promise<HttpExchange>((resolve, reject) => {
                if (typeof XMLHttpRequest === 'undefined') {
                    reject(new Error('XHR_UNAVAILABLE: 运行环境没有 XMLHttpRequest'));
                    return;
                }
                const xhr = new XMLHttpRequest();
                xhr.open(method, url, true);
                xhr.timeout = timeoutMs;
                if (body !== null) {
                    xhr.setRequestHeader('Content-Type', 'application/json; charset=utf-8');
                }
                xhr.onload = (): void => {
                    resolve({ status: xhr.status, body: xhr.responseText });
                };
                xhr.onerror = (): void => {
                    reject(new Error('XHR_NETWORK_ERROR'));
                };
                xhr.ontimeout = (): void => {
                    reject(new Error('XHR_TIMEOUT'));
                };
                xhr.send(body);
            });
        },
    };
}
