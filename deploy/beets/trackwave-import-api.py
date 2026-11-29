#!/usr/bin/env python3
"""Small HTTP API that lets Trackwave run `beet import` inside the beets container.

Runs as a linuxserver custom service next to ttyd (see the `trackwave-import-api` run file).
It only imports paths below IMPORT_API_ROOT and only against a given MusicBrainz release id,
so it can't be used to run arbitrary commands. Imports run one at a time and use the beets
config as is; whether a release was imported is told by its audio files having left the
folder, so this expects `import.move: yes`.

  GET  /health                       -> {"ok": true, "busy": false}
  POST /import {"path", "mbid"}      -> {"imported", "exitCode", "remainingFiles", "output"}
"""

import json
import os
import re
import shlex
import subprocess
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("IMPORT_API_PORT", "8338"))
IMPORT_ROOT = os.path.realpath(os.environ.get("IMPORT_API_ROOT", "/downloads"))
IMPORT_TIMEOUT_S = int(os.environ.get("IMPORT_API_TIMEOUT", "1800"))
BEET_COMMAND = shlex.split(os.environ.get("IMPORT_API_BEET", "beet"))
OUTPUT_LIMIT = 4000
AUDIO_EXTENSIONS = {".mp3", ".flac", ".m4a", ".ogg", ".opus", ".wav", ".aac", ".aiff", ".wma"}
MBID_PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")

import_lock = threading.Lock()


def is_audio_file(name):
    return os.path.splitext(name)[1].lower() in AUDIO_EXTENSIONS


def count_audio_files(path):
    if not os.path.exists(path):
        return 0

    if os.path.isfile(path):
        return 1 if is_audio_file(path) else 0

    return sum(1 for _root, _dirs, files in os.walk(path) for name in files if is_audio_file(name))


def resolve_import_path(raw):
    if not isinstance(raw, str) or not raw.strip():
        return None

    path = os.path.realpath(raw)

    if path == IMPORT_ROOT or os.path.commonpath([path, IMPORT_ROOT]) != IMPORT_ROOT:
        return None

    return path


def run_import(path, mbid):
    command = [*BEET_COMMAND, "import", "--quiet", "--search-id", mbid, path]

    try:
        result = subprocess.run(
            command, capture_output=True, text=True, timeout=IMPORT_TIMEOUT_S, stdin=subprocess.DEVNULL
        )
        exit_code, output = result.returncode, result.stdout + result.stderr
    except subprocess.TimeoutExpired:
        exit_code, output = None, f"beet import timed out after {IMPORT_TIMEOUT_S}s"

    # In quiet mode beets skips releases without a confident match and still exits with 0.
    remaining = count_audio_files(path)

    return {
        "imported": exit_code == 0 and remaining == 0,
        "exitCode": exit_code,
        "remainingFiles": remaining,
        "output": output[-OUTPUT_LIMIT:],
    }


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, body):
        data = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path != "/health":
            self.send_json(404, {"error": "Not found."})
            return

        self.send_json(200, {"ok": True, "busy": import_lock.locked()})

    def do_POST(self):
        if self.path != "/import":
            self.send_json(404, {"error": "Not found."})
            return

        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            self.send_json(400, {"error": "Body must be JSON."})
            return

        if not isinstance(body, dict):
            self.send_json(400, {"error": "Body must be a JSON object."})
            return

        path = resolve_import_path(body.get("path"))
        mbid = str(body.get("mbid") or "").strip().lower()

        if not path:
            self.send_json(400, {"error": f"path must be below {IMPORT_ROOT}."})
            return

        if not MBID_PATTERN.match(mbid):
            self.send_json(400, {"error": "mbid must be a MusicBrainz release id."})
            return

        # Also catches a folder that is already empty, which would otherwise look like a success.
        if count_audio_files(path) == 0:
            self.send_json(404, {"error": f"{path} has no audio files to import."})
            return

        with import_lock:
            print(f"Importing {path} as {mbid}", flush=True)
            result = run_import(path, mbid)

        print(f"Import of {path}: imported={result['imported']} exitCode={result['exitCode']}", flush=True)
        self.send_json(200, result)

    def log_message(self, format, *args):
        print(f"{self.address_string()} - {format % args}", flush=True)


if __name__ == "__main__":
    print(f"Trackwave import API listening on port {PORT}, importing below {IMPORT_ROOT}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", PORT), Handler).serve_forever()
