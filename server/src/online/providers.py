"""SMS providers. No secrets or OTPs are logged. SDK imports are intentionally lazy.

Tencent/Aliyun adapters use official SDKs; test provider must never be enabled in production.
"""
import json
import os

class SMSDeliveryError(RuntimeError):
    pass

class DisabledSMS:
    def send_code(self, phone, code, purpose):
        raise SMSDeliveryError('SMS provider not configured')
    def send_alert(self, phone, event):
        raise SMSDeliveryError('SMS provider not configured')

class CaptureSMS:
    """In-process test double; has no web endpoint and prints nothing."""
    def __init__(self): self.sent = []
    def send_code(self, phone, code, purpose):
        self.sent.append({'phone': phone, 'code': code, 'purpose': purpose})
    def send_alert(self, phone, event):
        self.sent.append({'phone': phone, 'alert': event})

class TencentSMS:
    """Tencent Cloud SMS SDK v20210111, configured through env, no network in tests."""
    def __init__(self):
        keys = ('TENCENTCLOUD_SECRET_ID','TENCENTCLOUD_SECRET_KEY','TENCENT_SMS_APP_ID',
                'TENCENT_SMS_SIGN','TENCENT_SMS_OTP_TEMPLATE','TENCENT_SMS_ALERT_TEMPLATE')
        self.cfg = {k: os.getenv(k, '') for k in keys}
        if not all(self.cfg.values()): raise SMSDeliveryError('Tencent SMS env incomplete')
    def _send(self, phone, template, params):
        try:
            from tencentcloud.common import credential
            from tencentcloud.sms.v20210111 import sms_client, models
            cred = credential.Credential(self.cfg['TENCENTCLOUD_SECRET_ID'], self.cfg['TENCENTCLOUD_SECRET_KEY'])
            client = sms_client.SmsClient(cred, os.getenv('TENCENT_SMS_REGION','ap-guangzhou'))
            req = models.SendSmsRequest()
            req.SmsSdkAppId = self.cfg['TENCENT_SMS_APP_ID']
            req.SignName = self.cfg['TENCENT_SMS_SIGN']
            req.TemplateId = template
            req.TemplateParamSet = params
            req.PhoneNumberSet = [phone]
            resp = client.SendSms(req)
            if not resp.SendStatusSet or any(s.Code != 'Ok' for s in resp.SendStatusSet):
                raise SMSDeliveryError('Tencent rejected SMS')
        except SMSDeliveryError: raise
        except Exception as exc:
            raise SMSDeliveryError('Tencent SMS SDK call failed') from exc
    def send_code(self, phone, code, purpose): self._send(phone, self.cfg['TENCENT_SMS_OTP_TEMPLATE'], [code,'5'])
    def send_alert(self, phone, event): self._send(phone, self.cfg['TENCENT_SMS_ALERT_TEMPLATE'], [event])

class AliyunSMS:
    """Aliyun Dysmsapi 2017-05-25 SDK; template params must match approved templates."""
    def __init__(self):
        keys = ('ALIBABA_CLOUD_ACCESS_KEY_ID','ALIBABA_CLOUD_ACCESS_KEY_SECRET',
                'ALIYUN_SMS_SIGN','ALIYUN_SMS_OTP_TEMPLATE','ALIYUN_SMS_ALERT_TEMPLATE')
        self.cfg = {k: os.getenv(k,'') for k in keys}
        if not all(self.cfg.values()): raise SMSDeliveryError('Aliyun SMS env incomplete')
    def _send(self, phone, template, params):
        try:
            from alibabacloud_dysmsapi20170525.client import Client
            from alibabacloud_dysmsapi20170525 import models
            from alibabacloud_tea_openapi import models as openapi_models
            config = openapi_models.Config(access_key_id=self.cfg['ALIBABA_CLOUD_ACCESS_KEY_ID'],
                 access_key_secret=self.cfg['ALIBABA_CLOUD_ACCESS_KEY_SECRET'])
            config.endpoint = 'dysmsapi.aliyuncs.com'
            response = Client(config).send_sms(models.SendSmsRequest(
                phone_numbers=phone[3:] if phone.startswith('+86') else phone,
                sign_name=self.cfg['ALIYUN_SMS_SIGN'], template_code=template,
                template_param=json.dumps(params,ensure_ascii=False)))
            if getattr(response.body, 'code', None) != 'OK':
                raise SMSDeliveryError('Aliyun rejected SMS')
        except SMSDeliveryError: raise
        except Exception as exc:
            raise SMSDeliveryError('Aliyun SMS SDK call failed') from exc
    def send_code(self, phone, code, purpose):
        if not phone.startswith('+86'): raise SMSDeliveryError('Aliyun domestic SMS adapter supports +86 only')
        self._send(phone, self.cfg['ALIYUN_SMS_OTP_TEMPLATE'], {'code':code})
    def send_alert(self, phone, event):
        if not phone.startswith('+86'): raise SMSDeliveryError('Aliyun domestic SMS adapter supports +86 only')
        self._send(phone, self.cfg['ALIYUN_SMS_ALERT_TEMPLATE'], {'event':event})

def create_provider(mode):
    if mode=='tencent': return TencentSMS()
    if mode=='aliyun': return AliyunSMS()
    if mode=='disabled': return DisabledSMS()
    if mode=='capture':
        if os.getenv('RAVENHOLDT_ENABLE_TEST_SMS') != '1':
            raise SMSDeliveryError('capture provider only available in explicitly enabled tests')
        return CaptureSMS()
    raise SMSDeliveryError('unsupported SMS provider')
