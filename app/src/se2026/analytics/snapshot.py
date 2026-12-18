"""Bounded process memoization for verified, read-only analytical snapshots."""

import os
from collections import OrderedDict
from copy import deepcopy
from threading import Event, Lock


def file_stamp(path):
    text = str(path)
    try:
        stat = os.stat(text)
    except FileNotFoundError:
        return (text, None)
    return (text, stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)


def definitions_token(root):
    root_path = os.path.abspath(str(root))
    paths = []
    for folder in ('app/config/analytics', 'app/sql/analytics'):
        base = os.path.join(root_path, folder)
        if not os.path.isdir(base):
            continue
        for dirpath, dirnames, filenames in os.walk(base):
            dirnames.sort()
            for name in sorted(filenames):
                paths.append(os.path.join(dirpath, name))
    return tuple(file_stamp(path) for path in sorted(paths))


def snapshot_token(database, root):
    db_path = os.path.abspath(str(database))
    return (file_stamp(db_path), file_stamp(db_path + '-wal'), *definitions_token(root))


class SnapshotMemo:
    """Share successful immutable results, never connections or failed checks."""

    def __init__(self, capacity):
        self.capacity = capacity
        self.entries = OrderedDict()
        self.inflight = {}
        self.lock = Lock()

    def get(self, key, build, valid):
        while True:
            with self.lock:
                if key in self.entries:
                    self.entries.move_to_end(key)
                    return deepcopy(self.entries[key])
                event = self.inflight.get(key)
                if event is None:
                    self.inflight[key] = Event()
                    break
            event.wait()
        try:
            result = build()
            # A reader can finish on its original SQLite transaction after the
            # live file changes. That result must not validate the new snapshot.
            if valid():
                with self.lock:
                    self.entries[key] = deepcopy(result)
                    while len(self.entries) > self.capacity:
                        self.entries.popitem(last=False)
            return result
        finally:
            with self.lock:
                self.inflight.pop(key).set()
