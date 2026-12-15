"""Tests for the updater's download retry behavior (no network, no real sleeping)."""
import hashlib
import io
import json
import os
import ssl
import sys
import tempfile
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import updater  # noqa: E402

PAYLOAD = b'PersonalTracker installer bytes ' * 5000
DIGEST = hashlib.sha256(PAYLOAD).hexdigest()
TAG = 'v9.9.9'
ASSET_URL = f'https://github.com/{updater.REPOSITORY}/releases/download/{TAG}/PersonalTracker_Setup.exe'
SSL_ERROR = ssl.SSLError(1, '[SSL: DECRYPTION_FAILED_OR_BAD_RECORD_MAC] decryption failed or bad record mac')


def release_json(digest=f'sha256:{DIGEST}', size=len(PAYLOAD), url=ASSET_URL):
    asset = {'name': 'PersonalTracker_Setup.exe', 'browser_download_url': url, 'size': size}
    if digest is not None:
        asset['digest'] = digest
    return json.dumps({'tag_name': TAG, 'assets': [asset]}).encode()


class FakeResponse(io.BytesIO):
    """urlopen() result. fail_after: raise this error once that many bytes were read."""

    def __init__(self, data, url, fail_after=None, error=None):
        super().__init__(data)
        self.url, self._fail_after, self._error, self._sent = url, fail_after, error, 0

    def read(self, size=-1):
        if self._fail_after is not None and self._sent >= self._fail_after:
            raise self._error
        chunk = super().read(size)
        self._sent += len(chunk)
        return chunk


class Scenario:
    """Scripted open_url: one entry per call, either an exception or a response factory."""

    def __init__(self, api, downloads):
        self.api, self.downloads = list(api), list(downloads)
        self.api_calls = self.download_calls = 0

    def __call__(self, url):
        if url == updater.API_URL:
            self.api_calls += 1
            step = self.api.pop(0)
            if isinstance(step, BaseException):
                raise step
            return FakeResponse(step, url)
        self.download_calls += 1
        step = self.downloads.pop(0)
        if isinstance(step, BaseException):
            raise step
        return step(url)


def good(url):
    return FakeResponse(PAYLOAD, url)


def broken_midstream(url):
    # PAYLOAD is ~160 KB: the first read delivers data, the next read hits the TLS error.
    return FakeResponse(PAYLOAD, url, fail_after=64 * 1024, error=SSL_ERROR)


def corrupted(url):
    return FakeResponse(b'X' + PAYLOAD[1:], url)


class RetryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        env = mock.patch.dict(os.environ, {'LOCALAPPDATA': self.tmp.name})
        env.start()
        self.addCleanup(env.stop)
        self.sleeps = []
        sleep = mock.patch.object(updater.time, 'sleep', self.sleeps.append)
        sleep.start()
        self.addCleanup(sleep.stop)
        self.updater = updater.Updater('1.0.0')
        self.updates = Path(self.tmp.name) / 'PersonalTracker' / 'Updates'

    def run_download(self, scenario):
        with mock.patch.object(updater, 'open_url', scenario):
            self.updater._download()
        return self.updater.update_download_status()

    def leftovers(self):
        return sorted(p.name for p in self.updates.glob('*')) if self.updates.exists() else []

    # --- success paths -------------------------------------------------
    def test_first_attempt_success_no_waiting(self):
        s = Scenario([release_json()], [good])
        state = self.run_download(s)
        self.assertEqual(state['status'], 'ready')
        self.assertEqual((s.download_calls, self.sleeps), (1, []))

    def test_ssl_failure_twice_then_success_on_third_attempt(self):
        s = Scenario([release_json()], [SSL_ERROR, SSL_ERROR, good])
        state = self.run_download(s)
        self.assertEqual(state['status'], 'ready')
        self.assertEqual(s.download_calls, 3)
        self.assertEqual(self.sleeps, list(updater.RETRY_DELAYS))
        target = self.updates / f'PersonalTracker-{TAG}.exe'
        self.assertEqual(target.read_bytes(), PAYLOAD)
        self.assertEqual(self.leftovers(), [target.name], 'No .part file may remain')
        self.assertEqual(self.updater.installer, target)
        self.assertEqual(self.updater.digest, DIGEST)

    def test_midstream_ssl_failure_restarts_from_scratch(self):
        s = Scenario([release_json()], [broken_midstream, good])
        state = self.run_download(s)
        self.assertEqual(state['status'], 'ready')
        self.assertEqual(s.download_calls, 2)
        # Not appended to the partial data of the failed attempt.
        self.assertEqual((self.updates / f'PersonalTracker-{TAG}.exe').read_bytes(), PAYLOAD)

    def test_corrupted_download_is_retried_then_verified(self):
        s = Scenario([release_json()], [corrupted, good])
        self.assertEqual(self.run_download(s)['status'], 'ready')
        self.assertEqual(s.download_calls, 2)

    def test_metadata_check_is_retried_too(self):
        s = Scenario([SSL_ERROR, release_json()], [good])
        self.assertEqual(self.run_download(s)['status'], 'ready')
        self.assertEqual((s.api_calls, s.download_calls), (2, 1))

    def test_http_503_and_429_are_retried(self):
        for code in (503, 429):
            with self.subTest(code=code):
                self.updater = updater.Updater('1.0.0')
                err = urllib.error.HTTPError(ASSET_URL, code, 'busy', {}, None)
                s = Scenario([release_json()], [err, good])
                self.assertEqual(self.run_download(s)['status'], 'ready')

    # --- failure paths -------------------------------------------------
    def test_gives_up_after_exactly_three_attempts(self):
        s = Scenario([release_json()], [SSL_ERROR, SSL_ERROR, SSL_ERROR, good])
        state = self.run_download(s)
        self.assertEqual(state['status'], 'error')
        self.assertIn('Could not download update', state['message'])
        self.assertEqual(s.download_calls, 3)
        self.assertEqual(len(self.sleeps), 2)
        self.assertEqual(self.leftovers(), [], 'Failed download must leave no files')
        self.assertIsNone(self.updater.installer)

    def test_persistent_corruption_is_never_accepted(self):
        s = Scenario([release_json()], [corrupted, corrupted, corrupted])
        state = self.run_download(s)
        self.assertEqual(state['status'], 'error')
        self.assertEqual(s.download_calls, 3)
        self.assertEqual(self.leftovers(), [])
        self.assertIsNone(self.updater.installer)

    def test_permanent_errors_are_not_retried(self):
        cases = {
            '404': urllib.error.HTTPError(ASSET_URL, 404, 'missing', {}, None),
            '403': urllib.error.HTTPError(ASSET_URL, 403, 'forbidden', {}, None),
        }
        for name, err in cases.items():
            with self.subTest(name=name):
                self.sleeps.clear()
                self.updater = updater.Updater('1.0.0')
                s = Scenario([release_json()], [err, good])
                self.assertEqual(self.run_download(s)['status'], 'error')
                self.assertEqual((s.download_calls, self.sleeps), (1, []))

    def test_security_checks_are_not_retried(self):
        bad = {
            'missing checksum': release_json(digest=None),
            'foreign host': release_json(url='https://evil.example/PersonalTracker_Setup.exe'),
            'oversized': release_json(size=updater.MAX_DOWNLOAD + 1),
        }
        for name, api in bad.items():
            with self.subTest(name=name):
                self.sleeps.clear()
                self.updater = updater.Updater('1.0.0')
                s = Scenario([api], [good])
                self.assertEqual(self.run_download(s)['status'], 'error')
                self.assertEqual((s.download_calls, s.api_calls, self.sleeps), (0, 1, []))

    def test_insecure_redirect_is_not_retried(self):
        s = Scenario([release_json()], [lambda url: FakeResponse(PAYLOAD, 'http://insecure.example/x')])
        self.assertEqual(self.run_download(s)['status'], 'error')
        self.assertEqual((s.download_calls, self.sleeps), (1, []))

    def test_up_to_date_makes_no_download(self):
        self.updater = updater.Updater('99.0.0')
        s = Scenario([release_json()], [good])
        self.assertEqual(self.run_download(s)['status'], 'current')
        self.assertEqual(s.download_calls, 0)

    # --- classification and untouched behavior ---------------------------
    def test_is_transient_classification(self):
        yes = [SSL_ERROR, ConnectionResetError(), TimeoutError(), urllib.error.URLError(SSL_ERROR),
               updater.DownloadVerificationError('x'),
               urllib.error.HTTPError('u', 500, 'e', {}, None), urllib.error.HTTPError('u', 429, 'e', {}, None)]
        no = [ValueError('Unexpected update location.'), KeyError('tag_name'), PermissionError(),
              urllib.error.HTTPError('u', 404, 'e', {}, None), urllib.error.HTTPError('u', 403, 'e', {}, None)]
        for e in yes:
            self.assertTrue(updater.is_transient(e), repr(e))
        for e in no:
            self.assertFalse(updater.is_transient(e), repr(e))

    def test_retry_policy_is_three_attempts_with_short_backoff(self):
        self.assertEqual(updater.MAX_ATTEMPTS, 3)
        self.assertEqual(updater.RETRY_DELAYS, (1.0, 3.0))

    def test_paths_and_backup_locations_unchanged(self):
        self.assertEqual(self.updater.directory, Path(self.tmp.name) / 'PersonalTracker' / 'Updates')
        source = Path(updater.__file__).read_text(encoding='utf-8')
        self.assertIn("backups = self.directory.parent / 'Backups'", source)
        self.assertIn("backup = backups / f'before-update-{time.time_ns()}.json'", source)
        self.assertIn("'/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'", source)


if __name__ == '__main__':
    unittest.main(verbosity=2)
