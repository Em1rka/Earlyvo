#!/usr/bin/python3
"""Publish a static build received by the EarlyVo SSH deployment account."""

import fcntl
import gzip
import io
import os
import re
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path, PurePosixPath


ENTRY_POINTS = {'/': 'index.html', '/partner/': 'partner/index.html'}
MAX_ARCHIVE_BYTES = 20 * 1024 * 1024
MAX_BUILD_BYTES = 50 * 1024 * 1024
MAX_BUILD_ENTRIES = 1000
MAX_TAR_BYTES = MAX_BUILD_BYTES + 4 * 1024 * 1024


def extract_build(payload, destination):
    if not payload or len(payload) > MAX_ARCHIVE_BYTES:
        raise ValueError('Empty or oversized build archive')

    with gzip.GzipFile(fileobj=io.BytesIO(payload)) as compressed:
        unpacked = compressed.read(MAX_TAR_BYTES + 1)
    if len(unpacked) > MAX_TAR_BYTES:
        raise ValueError('Decompressed archive is too large')

    with tarfile.open(fileobj=io.BytesIO(unpacked), mode='r:') as archive:
        entries = []
        total_bytes = 0
        for member in archive:
            path = PurePosixPath(member.name)
            if path.is_absolute() or '..' in path.parts or not (member.isdir() or member.isreg()):
                raise ValueError('Expected only regular build files and directories')
            total_bytes += member.size
            entries.append(member)
            if total_bytes > MAX_BUILD_BYTES or len(entries) > MAX_BUILD_ENTRIES:
                raise ValueError('Build exceeds unpacked size or file count limit')
            member.mode = 0o755 if member.isdir() else 0o644

        archive.extractall(destination, members=entries, filter='data')

    for name in ENTRY_POINTS.values():
        entry = destination / name
        if not entry.is_file() or entry.stat().st_size == 0:
            raise ValueError(f'Missing build entry point: {name}')
    destination.chmod(0o755)


def switch_release(current, target):
    with tempfile.TemporaryDirectory(dir=current.parent) as directory:
        candidate = Path(directory) / 'current'
        candidate.symlink_to(target)
        candidate.replace(current)


def verify_origin(release):
    for route, name in ENTRY_POINTS.items():
        response = subprocess.check_output([
            'curl', '--fail', '--silent', '--show-error', '--max-time', '10',
            '--resolve', 'earlyvo.org:443:127.0.0.1', 'https://earlyvo.org' + route,
        ])
        if response != (release / name).read_bytes():
            raise ValueError(f'Origin served unexpected content at {route}')


def deploy(site, release_id, payload):
    releases = site / 'releases'
    current = site / 'current'
    previous_release = site / 'previous'
    release = releases / release_id

    with tempfile.TemporaryDirectory(dir=releases) as directory:
        staged = Path(directory) / 'build'
        staged.mkdir()
        extract_build(payload, staged)

        with (site / '.deploy.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            old_current = os.readlink(current)
            old_previous = os.readlink(previous_release)
            if release.exists():
                raise ValueError('This deployment already has a release directory')
            staged.rename(release)
            switch_release(previous_release, old_current)
            try:
                switch_release(current, release.relative_to(site))
                verify_origin(release)
            except (ValueError, OSError, subprocess.CalledProcessError):
                switch_release(current, old_current)
                switch_release(previous_release, old_previous)
                raise

    print(f'Published {release_id}')


if __name__ == '__main__':
    command = os.environ.get('SSH_ORIGINAL_COMMAND', '')
    match = re.fullmatch(r'deploy ([0-9a-f]{40}-[0-9]{1,20}-[0-9]{1,10})', command)
    if not match:
        sys.exit('Expected a deployment command')
    try:
        deploy(Path('/srv/earlyvo'), match[1], sys.stdin.buffer.read(MAX_ARCHIVE_BYTES + 1))
    except (ValueError, OSError, EOFError, subprocess.CalledProcessError, tarfile.TarError) as error:
        sys.exit(f'Deployment failed: {error}')
