"""P1-B2+C live loopback HTTP: catalog auth, local Creator CORS, feature gate."""
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import test_p1b2_fortress as fortress_harness  # installs server/src on sys.path
import test_p1b2_http as harness
from online.http_server import Handler

class CatalogHttpTests(unittest.TestCase):
    def setUp(self):
        self.h=harness.TestHTTP('test_http_auth_lock_mutations_replay')
        self.h.setUp()
    def tearDown(self):
        Handler.allowed_dev_cors_origin=None
        self.h.tearDown()
    def test_catalog_authorized_even_when_player_locked(self):
        status,data=self.h.call('/v1/fortress/catalog')
        self.assertEqual(status,200)
        self.assertEqual(data['data']['contentVersion'],2)
        self.assertEqual(len(data['data']['resources']),len(self.h.harness.content['resources']))
        self.assertEqual(len(data['data']['buildings']),len(self.h.harness.content['buildings']))
        status,_=self.h.call('/v1/fortress/catalog',token='x'*48)
        self.assertEqual(status,401)
        self.assertEqual(self.h.call('/v1/fortress/snapshot')[0],403)
    def test_cors_preflight_exact_local_origin(self):
        Handler.allowed_dev_cors_origin='http://localhost:7456'
        request=Request(self.h.url+'/v1/player/bootstrap',method='OPTIONS',
                headers={'Origin':'http://localhost:7456',
                         'Access-Control-Request-Headers':'authorization,content-type'})
        with urlopen(request,timeout=3) as response:
            self.assertEqual(response.status,204)
            self.assertEqual(response.headers['Access-Control-Allow-Origin'],'http://localhost:7456')
        forbidden=Request(self.h.url+'/v1/player/bootstrap',method='OPTIONS',
                headers={'Origin':'https://attacker.example'})
        try:
            with urlopen(forbidden,timeout=3) as response:self.fail('cross-site preflight allowed')
        except HTTPError as e:
            self.assertEqual(e.code,403)

if __name__=='__main__':unittest.main()
