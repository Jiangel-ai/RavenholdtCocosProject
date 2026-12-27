/** P1-B1 SDK placeholder. No fake successful login/verification in production. */
export type DeviceHashedSignals = {
    osVersionHash: string;
    appPackageHash: string;
    appVersionHash: string;
    screenHash: string;
    networkTypeHash: string;
    firstInstallAtHash: string;
    installIdHash: string;
    fingerprintHash: string;
};

export interface PhoneLoginSdkPort {
    /** Local native bridge will ask the server to send OTP; the server owns 5-min expiry. */
    requestOtp(purpose: 'bind' | 'login' | 'device_bind' | 'password_reset', e164Phone: string): Promise<void>;
    /** Returns opaque SDK proof to be exchanged by the server. Not an OTP bypass. */
    verifyOtp(e164Phone: string, code: string): Promise<{ provider: string; signedProof: string }>;
    /** Secure Keystore / Keychain storage; do not put secret in localStorage. */
    getDeviceSignals(): Promise<DeviceHashedSignals>;
    storeRefreshCredential(refreshToken: string): Promise<void>;
    loadRefreshCredential(): Promise<string | null>;
    clearRefreshCredential(): Promise<void>;
}

export class SdkNotConfiguredError extends Error {
    constructor() { super('PHONE_DEVICE_SDK_NOT_CONFIGURED'); }
}

export class PhoneDeviceSdkPlaceholder implements PhoneLoginSdkPort {
    requestOtp(_purpose: 'bind' | 'login' | 'device_bind' | 'password_reset', _e164Phone: string): Promise<void> {
        return Promise.reject(new SdkNotConfiguredError());
    }
    verifyOtp(_e164Phone: string, _code: string): Promise<{ provider: string; signedProof: string }> {
        return Promise.reject(new SdkNotConfiguredError());
    }
    getDeviceSignals(): Promise<DeviceHashedSignals> { return Promise.reject(new SdkNotConfiguredError()); }
    storeRefreshCredential(_refreshToken: string): Promise<void> {
        return Promise.reject(new SdkNotConfiguredError());
    }
    loadRefreshCredential(): Promise<string | null> { return Promise.reject(new SdkNotConfiguredError()); }
    clearRefreshCredential(): Promise<void> { return Promise.reject(new SdkNotConfiguredError()); }
}

/** A01-02: realm-scoped passwordless contact authentication candidate.
 * Transport and platform secure credential store are injected, not implemented by this port.
 * Never persist access tokens or OTPs in localStorage; do not switch region with an active session.
 */
export type ContactChannel = 'email' | 'phone';
export type ContactPurpose = 'register' | 'login' | 'bind';
export type AuthRealm = 'cn.local-test' | 'global.local-test';
export type ContactRequest = {channel: ContactChannel; purpose: ContactPurpose; identifier: string};
export type ContactChallenge = {challengeId: string; accepted: true; expiresInSec: number; retryAfterSec: number};
export type ContactProof = ContactRequest & {challengeId: string; code: string};
export type ContactSession = {accessToken: string; refreshToken: string; expiresInSec: number;
    refreshExpiresInSec: number; riskLevel: string; deviceId?: string};
export type ContactAccountStatus = {realmId: AuthRealm; phoneBound: boolean; maskedPhone: string|null;
    emailBound: boolean; closureRequested: boolean};
export type AuthDevice = {deviceId:string; trustedAt:number; lastSeenAt:number; revoked:boolean};
export type RealmAuthWire = (request: {method: 'GET'|'POST'; path: string; headers: Readonly<Record<string,string>>;
    body: string|null}) => Promise<{status: number; body: string}>;

/** Wire must be bound to the configured region's origin, with HTTPS outside loopback.
 * The caller must serialize refresh requests and store refresh credentials in a region-specific
 * Keychain/Keystore slot. This client has no test-login fallback and no secret persistence.
 */
export class RealmContactAuthClient {
    constructor(readonly realm: AuthRealm, private readonly wire: RealmAuthWire) {}
    private async call(path: string, body: object|null, token?: string): Promise<Record<string,unknown>> {
        const headers: Record<string,string> = {'X-RH-Realm':this.realm,'Content-Type':'application/json'};
        if(token) headers.Authorization='Bearer '+token;
        const response=await this.wire({method:body===null?'GET':'POST',path,headers,body:body===null?null:JSON.stringify(body)});
        let env: Record<string,unknown>;
        try { env=JSON.parse(response.body); } catch (_) { throw new Error('AUTH_INVALID_RESPONSE'); }
        if(!env || response.status<200 || response.status>=300 || env.code!==0)
            throw new Error('AUTH_REQUEST_REJECTED_'+String(env?.code ?? 'UNKNOWN'));
        if(!env.data || typeof env.data!=='object' || Array.isArray(env.data)) throw new Error('AUTH_INVALID_RESPONSE');
        return env.data as Record<string,unknown>;
    }
    async requestCode(request: ContactRequest, accessToken?: string): Promise<ContactChallenge> {
        if(request.purpose==='bind'&&!accessToken) throw new Error('AUTH_REQUIRED');
        const d=await this.call('/v1/auth/contact/request',request,accessToken);
        if(d.accepted!==true||typeof d.challengeId!=='string'||typeof d.expiresInSec!=='number'||typeof d.retryAfterSec!=='number')
            throw new Error('AUTH_INVALID_RESPONSE');
        return d as unknown as ContactChallenge;
    }
    private session(d: Record<string,unknown>): ContactSession {
        if(typeof d.accessToken!=='string'||d.accessToken.length<32||typeof d.refreshToken!=='string'||d.refreshToken.length<32||
            typeof d.expiresInSec!=='number'||typeof d.refreshExpiresInSec!=='number'||typeof d.riskLevel!=='string')
            throw new Error('AUTH_INVALID_RESPONSE');
        return d as unknown as ContactSession;
    }
    async signIn(proof: ContactProof & {purpose:'login'|'register'}, device: DeviceHashedSignals): Promise<ContactSession> {
        return this.session(await this.call('/v1/auth/contact/verify',{...proof,device}));
    }
    async bind(proof: ContactProof & {purpose:'bind'}, accessToken:string): Promise<void> {
        const d=await this.call('/v1/auth/contact/verify',proof,accessToken);
        if(d.bound!==true||d.channel!==proof.channel) throw new Error('AUTH_INVALID_RESPONSE');
    }
    async refresh(refreshToken: string, device: DeviceHashedSignals): Promise<ContactSession> {
        return this.session(await this.call('/v1/auth/session/refresh',{refreshToken,device}));
    }
    async status(accessToken:string): Promise<ContactAccountStatus> {
        const d=await this.call('/v1/account/status',null,accessToken);
        if(d.realmId!==this.realm || typeof d.phoneBound!=='boolean'||typeof d.emailBound!=='boolean'||
            typeof d.closureRequested!=='boolean'||!(d.maskedPhone===null||typeof d.maskedPhone==='string'))
            throw new Error('AUTH_INVALID_RESPONSE');
        return d as unknown as ContactAccountStatus;
    }
    async logout(accessToken:string, allDevices=false): Promise<void> {
        const d=await this.call(allDevices?'/v1/auth/session/logout-all':'/v1/auth/session/logout',{},accessToken);
        if(d.revoked!==true) throw new Error('AUTH_INVALID_RESPONSE');
    }
    async devices(accessToken:string): Promise<AuthDevice[]> {
        const d=await this.call('/v1/account/device/list',null,accessToken);
        if(!Array.isArray(d.devices)||d.devices.some(x=>!x||typeof x.deviceId!=='string'||typeof x.trustedAt!=='number'||
            typeof x.lastSeenAt!=='number'||typeof x.revoked!=='boolean')) throw new Error('AUTH_INVALID_RESPONSE');
        return d.devices as AuthDevice[];
    }
    async revokeDevice(accessToken:string, deviceId:string): Promise<void> {
        const d=await this.call('/v1/account/device/revoke',{deviceId},accessToken);
        if(d.revoked!==true) throw new Error('AUTH_INVALID_RESPONSE');
    }
    async closure(accessToken:string, cancel=false): Promise<void> {
        const d=await this.call(cancel?'/v1/account/closure/cancel':'/v1/account/closure/request',{},accessToken);
        if(d.closureRequested!==!cancel||d.deletionPerformed!==false) throw new Error('AUTH_INVALID_RESPONSE');
    }
}
