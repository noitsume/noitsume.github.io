"""One GitHub job, one disposable Linux runner, one local Kenangin release."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import subprocess as sp
import sys
import time
import uuid

ROOT = Path(__file__).resolve().parents[2]
REPO = "noitsume/noitsume.github.io"
WORKFLOW = ".github/workflows/ci.yml"
MODES = ("deploy-v2-demo", "deploy-v1-before", "deploy-latest", "rollback")
BASE = "mcr.microsoft.com/dotnet/runtime-deps@sha256:54c5e25d41d6df433e520750bacfa4eed1f664140cd36b37c189dd6c6df33d79"
VERSION = "2.339.1"
TARBALL = f"actions-runner-linux-x64-{VERSION}.tar.gz"
SHA256 = "54f810059f43463d2caf9d57fec2fc04fab8f57fd207c6d77be57ff7f07ba11f"
DOCKER = ["docker", "--context", "desktop-linux"]
ROLLOUT = ["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy",
           "RemoteSigned", "-File", str(ROOT / "k8s/runner/Invoke-Rollout.ps1")]


def require(ok, message):
    if not ok:
        raise RuntimeError(message)


def capture(cmd, **kwargs):
    return sp.run(cmd, check=True, stdout=sp.PIPE, **kwargs).stdout.decode().strip()


class GitHub:
    """Use the signed-in owner's login only on this host, only for this API."""
    def __init__(self):
        query = f"protocol=https\nhost=github.com\npath={REPO}.git\nusername=noitsume\n\n"
        data = capture(["git", "-c", "credential.interactive=false", "credential", "fill"],
                       input=query.encode(), cwd=Path.home(), env={**os.environ,
                       "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "Never"})
        self.token = dict(line.split("=", 1) for line in data.splitlines() if "=" in line)["password"]

    def api(self, path, data=None, method=None, missing=False):
        # Fixed HTTPS origin. Do not follow redirects with the user's authorization.
        httpc = http.client.HTTPSConnection("api.github.com", timeout=25)
        try:
            httpc.request(method or ("POST" if data is not None else "GET"),
                          f"/repos/{REPO}/{path}", json.dumps(data) if data is not None else None,
                          {"User-Agent": "Kenangin-local-CD", "Accept": "application/vnd.github+json",
                           "Authorization": "Bearer " + self.token, "Content-Type": "application/json",
                           "X-GitHub-Api-Version": "2026-03-10"})
            response = httpc.getresponse()
            raw = response.read()
            if missing and response.status == 404:
                return None
            require(response.status in (200, 201, 204), f"GitHub {path} HTTP {response.status}")
            return json.loads(raw) if raw else {}
        finally:
            httpc.close()


def prepare(cache):
    cache.mkdir(parents=True, exist_ok=True)
    archive = cache / TARBALL
    if not archive.exists():
        tmp = cache / (TARBALL + "." + uuid.uuid4().hex)
        try:
            sp.run(["curl.exe", "-fsSL", "--proto", "=https", "--retry", "2", "-o", str(tmp),
                    f"https://github.com/actions/runner/releases/download/v{VERSION}/{TARBALL}"], check=True)
            verify(tmp)
            tmp.replace(archive)
        finally:
            tmp.unlink(missing_ok=True)
    verify(archive)
    if sp.run(DOCKER + ["image", "inspect", BASE], stdout=sp.DEVNULL, stderr=sp.DEVNULL).returncode:
        sp.run(DOCKER + ["pull", BASE], check=True)
    return archive


def verify(archive):
    with archive.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == SHA256, "SHA-256 runner salah")


def validate_run(run, sha, mode, attempt=None):
    require(run["event"] == "workflow_dispatch" and run["head_branch"] == "main" and
            run["head_repository"]["full_name"] == REPO and run["head_sha"] == sha and
            run["path"] == WORKFLOW and run["display_title"] in
            (f"Kevin | {mode}", f"Both | {mode}") and run["status"] != "completed" and
            (attempt is None or attempt == run["run_attempt"]),
            "Run, target, mode atau commit tidak cocok. Tidak ada deploy.")


def await_metadata(gh, run_id, sha, mode):
    # Immediately after dispatch, the API may still show a placeholder display_title.
    # Do not register a listener until the final title and all identity checks match.
    for _ in range(20):
        run = gh.api(f"actions/runs/{run_id}", missing=True)
        if run and run.get("display_title") == f"Kevin | {mode}":
            validate_run(run, sha, mode, 1)
            return
        time.sleep(2)
    raise RuntimeError(f"Metadata belum sesuai. Periksa run {run_id} sebelum memakai --run-id.")


def read_job(gh, run_id, sha, mode, attempt=None):
    prefix = f"actions/runs/{run_id}"
    run = gh.api(prefix)
    validate_run(run, sha, mode, attempt)
    attempt = run["run_attempt"]
    jobs = gh.api(f"{prefix}/attempts/{attempt}/jobs")["jobs"]
    job = next((x for x in jobs if x["name"] == "deploy-k8s (Kevin)"), None)
    if job:
        require(job["labels"] == [f"kenangin-kevin-{run_id}-{attempt}"] and
                job["status"] != "completed", "Label salah atau job sudah selesai.")
        if mode == "deploy-latest":
            passed = {x["name"] for x in jobs if x["conclusion"] == "success"}
            require({"check-and-build", "publish-dockerhub"} <= passed, "Publikasi belum berhasil.")
    return attempt, job


def wait_for_job(gh, run_id, sha, mode):
    end = time.monotonic() + 1800
    last = None
    while time.monotonic() < end:
        attempt, job = read_job(gh, run_id, sha, mode)
        state = job["status"] if job else "waiting for CI / queue"
        if state != last:
            print(f"deploy-k8s (Kevin) | {state}", flush=True)
            last = state
        if state == "queued":
            return attempt, job
        require(state != "in_progress", "Runner sudah terhubung ke job ini.")
        time.sleep(6)
    raise RuntimeError("Batas tunggu antrean. Periksa Actions sebelum mencoba lagi.")


def validate_request(lines, run_id, attempt, sha, mode):
    require(len(lines) == 5 and lines[:4] == [str(run_id), str(attempt), sha, mode],
            "Permintaan runner tidak cocok.")
    digest = lines[4]
    require(bool(re.fullmatch("sha256:[0-9a-f]{64}", digest)) if mode == "deploy-latest"
            else digest == "", "Digest tidak sesuai mode.")
    return digest


def run_release(gh, container, runner, job, run_id, attempt, sha, mode, listener):
    # No files from the workspace, Docker socket, kubeconfig or GitHub admin token
    # enter the container. Accept a fixed request only after checking it with GitHub.
    cmd = DOCKER + ["exec", container]
    for _ in range(90):
        require(listener.poll() is None, "Listener berhenti sebelum menerima job.")
        if sp.run(cmd + ["test", "-f", "/tmp/request"]).returncode == 0:
            break
        time.sleep(2)
    else:
        raise RuntimeError("Runner belum menerima permintaan GitHub dalam 180 detik.")
    data = sp.check_output(cmd + ["head", "-c", "256", "/tmp/request"]).decode().splitlines()
    digest = validate_request(data, run_id, attempt, sha, mode)
    for _ in range(8):
        _, current = read_job(gh, run_id, sha, mode, attempt)
        if current and current["status"] == "in_progress":
            break
        time.sleep(2)
    require(current and current["id"] == job["id"] and current["status"] == "in_progress" and
            current["runner_id"] == runner["id"] and current["runner_name"] == runner["name"],
            "GitHub belum mengonfirmasi job dan runner Kevin.")
    print("Job terverifikasi, mulai rollout.", flush=True)
    release = ROLLOUT + ["-Mode", mode, "-Commit", sha, "-RunId", str(run_id)]
    if digest:
        release += ["-Digest", digest]
    result = sp.run(release, stdout=sp.PIPE, timeout=430)
    print(result.stdout.decode(errors="replace").replace("\r\n", "\n"), flush=True)
    # Never forward raw PowerShell errors or cluster configuration to public logs.
    lines = result.stdout.decode(errors="replace").splitlines()
    report = [s for s in lines if s.startswith(("Run ", "Before r", "Revision ", "Image ", "Verified digest "))]
    require(result.returncode == 0 and "ROLLOUT_OK" in lines, "Verifikasi rollout gagal.")
    return "\n\n".join(report + ["ROLLOUT_OK"]) + "\n"


def serve(gh, archive, run_id, sha, mode):
    attempt, job = wait_for_job(gh, run_id, sha, mode)
    name = f"kevin-{run_id}-{attempt}-{uuid.uuid4().hex[:8]}"
    # Bound the lifetime independently of the parent process, including Ctrl+C.
    cid = capture(DOCKER + ["run", "-d", "--rm", "--init", "--name", name, "--read-only",
                  "--user=1654:1654", "--security-opt=no-new-privileges", "--cap-drop=ALL",
                  "--tmpfs=/tmp:rw,exec,nosuid,nodev,size=660m,mode=1777", "--memory=950m",
                  "--cpus=1", "--pids-limit=160", "--env=HOME=/tmp", BASE, "sleep", "870"])
    runner = proc = None
    try:
        with archive.open("rb") as stream:
            sp.run(DOCKER + ["exec", "-i", cid, "bash", "-ec",
                   "mkdir /tmp/runner && cd /tmp/runner && tar -xzf -"], stdin=stream, check=True)
        config = gh.api("actions/runners/generate-jitconfig", {
            "name": name, "runner_group_id": 1, "labels": ["kenangin-kevin", *job["labels"]]})
        runner = config["runner"]
        print(f"JIT {runner['name']} | id {runner['id']} | {job['labels'][0]}", flush=True)
        proc = sp.Popen(DOCKER + ["exec", "-i", cid, "bash", "-ec",
                        "cd /tmp/runner; read -r ACTIONS_RUNNER_INPUT_JITCONFIG; "
                        "export ACTIONS_RUNNER_INPUT_JITCONFIG; exec ./bin/Runner.Listener run"],
                        stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.STDOUT)
        proc.stdin.write((config.pop("encoded_jit_config") + "\n").encode())
        proc.stdin.close()
        reply = "ROLLOUT_FAILED\n"
        try:
            reply = run_release(gh, cid, runner, job, run_id, attempt, sha, mode, proc)
        finally:
            sp.run(DOCKER + ["exec", "-i", cid, "bash", "-ec",
                   "cat > /tmp/result.new && mv /tmp/result.new /tmp/result"], input=reply.encode(), check=True)
            proc.wait(timeout=65)
        for _ in range(20):
            done = gh.api(f"actions/jobs/{job['id']}")
            if done["status"] == "completed":
                print(done["html_url"], done["conclusion"], flush=True)
                require(done["conclusion"] == "success", "GitHub tidak melaporkan sukses.")
                return
            time.sleep(3)
        raise RuntimeError("Periksa kesimpulan job di tab Actions.")
    finally:
        sp.run(DOCKER + ["rm", "-f", cid], stdout=sp.DEVNULL, check=False)
        if proc:
            proc.wait(timeout=20)
            if proc.returncode:
                for line in proc.stdout.read().decode(errors="replace").splitlines():
                    if any(x in line for x in ("Listening for Jobs", "Connected to GitHub", "Running job:")):
                        print(line[:110])
                print("Runner exit", proc.returncode)
        if runner:
            # JIT normally removes itself. Only remove this session's exact idle registration.
            path = f"actions/runners/{int(runner['id'])}"
            info = gh.api(path, missing=True)
            if info and info["name"] == name and not info["busy"]:
                gh.api(path, method="DELETE", missing=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=MODES)
    parser.add_argument("--run-id", type=int, help="Hubungkan ke run Kevin/Both dari tab Actions")
    parser.add_argument("--cache", type=Path, default=Path.home() / ".cache/kenangin-runner")
    parser.add_argument("--check", action="store_true", help="Periksa lingkungan, tanpa dispatch")
    args = parser.parse_args()
    sha = capture(["git", "rev-parse", "HEAD"], cwd=ROOT)
    require(re.fullmatch("[0-9a-f]{40}", sha), "HEAD tidak valid.")
    require(not capture(["git", "status", "--porcelain", "--", WORKFLOW, "k8s/runner"], cwd=ROOT),
            "Tinjau perubahan lokal pada workflow atau runner lebih dahulu.")
    gh = GitHub()
    require(gh.api("branches/main")["commit"]["sha"] == sha, "Sinkronkan HEAD dengan main GitHub.")
    archive = prepare(args.cache)
    if not args.run_id or args.check:
        # On attach the preceding job may still hold the lock. Check again inside the actual release.
        sp.run(ROLLOUT + ["-Mode", args.mode, "-Commit", sha, "-RunId", "0", "-CheckOnly"], check=True)
    if args.check:
        print("Pra-uji selesai. Tidak ada job baru.")
        return
    run_id = args.run_id
    if not run_id:
        answer = gh.api("actions/workflows/ci.yml/dispatches",
                        {"ref": "main", "inputs": {"target": "Kevin", "deploy_mode": args.mode}})
        run_id = int(answer["workflow_run_id"])
    print(f"https://github.com/{REPO}/actions/runs/{run_id}", flush=True)
    if not args.run_id:
        await_metadata(gh, run_id, sha, args.mode)
    serve(gh, archive, run_id, sha, args.mode)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, OSError, sp.SubprocessError, KeyError, ValueError, http.client.HTTPException) as exc:
        print(f"STOP: {exc}", file=sys.stderr)
        sys.exit(1)
