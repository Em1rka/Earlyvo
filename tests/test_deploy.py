import importlib.util
import io
import os
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


script = Path(__file__).resolve().parents[1] / 'scripts' / 'deploy-earlyvo.py'
spec = importlib.util.spec_from_file_location('deploy_earlyvo', script)
deployment = importlib.util.module_from_spec(spec)
spec.loader.exec_module(deployment)


def build_archive(extra=None):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w:gz') as archive:
        for name in ('./index.html', './partner/index.html'):
            content = name.encode()
            member = tarfile.TarInfo(name)
            member.size = len(content)
            archive.addfile(member, io.BytesIO(content))
        if extra is not None:
            archive.addfile(extra)
    return buffer.getvalue()


class DeploymentTest(unittest.TestCase):
    def setUp(self):
        self.site = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.current = self.site / 'current'
        self.previous = self.site / 'previous'
        (self.site / 'releases/live/assets').mkdir(parents=True)
        (self.site / 'releases/live/assets/old.js').write_text('old build')
        (self.site / 'releases/older').mkdir()
        self.current.symlink_to('releases/live')
        self.previous.symlink_to('releases/older')

    def test_switches_to_the_complete_build(self):
        def verify(release):
            self.assertEqual(self.current.resolve(), release)
            self.assertTrue((release / 'partner/index.html').is_file())
            self.assertEqual((self.previous / 'assets/old.js').read_text(), 'old build')

        with patch.object(deployment, 'verify_origin', side_effect=verify):
            deployment.deploy(self.site, 'new', build_archive())

        self.assertEqual(os.readlink(self.current), 'releases/new')
        self.assertEqual(os.readlink(self.previous), 'releases/live')

    def test_restores_the_previous_release_when_origin_check_fails(self):
        with patch.object(deployment, 'verify_origin', side_effect=ValueError('bad origin')):
            with self.assertRaisesRegex(ValueError, 'bad origin'):
                deployment.deploy(self.site, 'new', build_archive())

        self.assertEqual(os.readlink(self.current), 'releases/live')
        self.assertEqual(os.readlink(self.previous), 'releases/older')

    def test_rejects_an_archive_with_a_link_or_a_path_outside_the_release(self):
        link = tarfile.TarInfo('./assets/link')
        link.type = tarfile.SYMTYPE
        link.linkname = '/etc/passwd'
        for extra in (link, tarfile.TarInfo('../outside')):
            with self.subTest(name=extra.name), self.assertRaises(ValueError):
                deployment.deploy(self.site, 'new', build_archive(extra))

        self.assertEqual(os.readlink(self.current), 'releases/live')
        self.assertFalse((self.site / 'releases/new').exists())
