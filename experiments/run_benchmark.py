"""Measure event-detail latency with and without the Redis cache in Docker."""

import csv
import json
import os
import platform
import statistics
import subprocess
from datetime import datetime, timezone
from http.client import HTTPConnection
from pathlib import Path
from time import perf_counter_ns
from uuid import uuid4

EXPERIMENTS = Path(__file__).resolve().parent
ROOT = EXPERIMENTS.parent
EVENT_ID = 105
BLOCK_SIZE = 15
WARM_UPS = 5
BLOCKS = ("BYPASS", "HIT", "HIT", "BYPASS")
BAR_WIDTH = 24
CSV_FIELDS = ("block", "condition", "trial", "latency_ms", "http_status", "cache_status")


def command(*args, env=None, capture=False, check=True):
    """Run a repo command and capture only its stdout when needed."""
    result = subprocess.run(
        args, cwd=ROOT, env=env, check=check, text=True,
        stdout=subprocess.PIPE if capture else None,
    )
    return result.stdout.strip() if capture else result.returncode


def measure(connection, expected_status, reference):
    """Time a full HTTP response and validate it after stopping the timer."""
    started = perf_counter_ns()
    connection.request("GET", f"/events/{EVENT_ID}")
    with connection.getresponse() as response:
        body = response.read()
        elapsed_ms = (perf_counter_ns() - started) / 1_000_000
        cache_status = response.getheader("X-Event-Cache")
        if response.status != 200 or cache_status != expected_status:
            raise RuntimeError(f"Expected HTTP 200/{expected_status}, got {response.status}/{cache_status}.")
    payload = json.loads(body)
    if payload.get("id") != EVENT_ID or (reference is not None and payload != reference):
        raise RuntimeError("The event response changed during the benchmark.")
    return payload, elapsed_ms


def collect():
    """Run both conditions against the same disposable database containers."""
    project = f"comp642-experiment-{uuid4().hex[:12]}"
    env = os.environ.copy()
    for port in ("APP_PORT", "POSTGRES_PORT", "MONGO_PORT", "REDIS_PORT"):
        env[port] = "0"  # Let Docker pick free loopback ports for this project.

    def compose(*args, capture=False, check=True):
        return command(
            "docker", "compose", "--progress", "quiet", "--file", "compose.yaml",
            "--project-name", project, *args, env=env, capture=capture, check=check,
        )

    def redis(*args):
        return compose("exec", "-T", "redis", "redis-cli", "--raw", *args, capture=True)

    rows = []
    reference = None
    counts = dict.fromkeys(BLOCKS, 0)
    cache_key = f"event:{EVENT_ID}"
    try:
        for block, condition in enumerate(BLOCKS, 1):
            print(f"Block {block}/{len(BLOCKS)} | {condition}", flush=True)
            env["EVENT_DETAIL_CACHE_ENABLED"] = "0" if condition == "BYPASS" else "1"
            startup = ("--build",) if block == 1 else ("--no-deps", "--force-recreate")
            compose("up", "-d", "--wait", "--wait-timeout", "60", *startup, "app")
            port = int(compose("port", "app", "8000", capture=True).rsplit(":", 1)[1])
            if condition == "HIT":
                redis("DEL", cache_key)  # Start each cached block with an unmeasured miss.

            connection = HTTPConnection("127.0.0.1", port, timeout=10)
            try:
                connection.connect()
                for trial in range(WARM_UPS):
                    expected = "MISS" if condition == "HIT" and trial == 0 else condition
                    reference, _ = measure(connection, expected, reference)
                for _ in range(BLOCK_SIZE):
                    _, elapsed_ms = measure(connection, condition, reference)
                    counts[condition] += 1
                    rows.append((block, condition, counts[condition], f"{elapsed_ms:.6f}", 200, condition))
            finally:
                connection.close()

            if block == 1 and redis("EXISTS", cache_key) != "0":
                raise RuntimeError("The bypass condition populated the event cache.")

        if float(redis("ZSCORE", "events:trending", cache_key)) != len(rows) + WARM_UPS * len(BLOCKS):
            raise RuntimeError("The Trending counter did not record every request in both conditions.")
    finally:
        if compose("down", "--volumes", "--rmi", "local", check=False):
            print(f"Docker could not finish cleaning up the experiment project {project}.", flush=True)

    return rows, reference["title"]


def table(disabled, cached):
    """Build a single comparison table with the median bars on one scale."""
    medians = [statistics.median(disabled), statistics.median(cached)]
    scale = max(medians)
    bars = ["#" * max(1, round(BAR_WIDTH * value / scale)) for value in medians]
    lines = ["| Metric | Cache disabled (ms) | Redis hit (ms) |", "| --- | ---: | ---: |"]
    for label, operation in (("Minimum", min), ("Maximum", max), ("Mean", statistics.mean)):
        lines.append(f"| {label} | {operation(disabled):.3f} | {operation(cached):.3f} |")
    lines.append(f"| Median | {medians[0]:.3f} `{bars[0]}` | {medians[1]:.3f} `{bars[1]}` |")
    return "\n".join(lines), scale


def main():
    """Save the validated measurements and print the report table."""
    revision = command("git", "rev-parse", "--short", "HEAD", capture=True)
    changes = command(
        "git", "status", "--porcelain", "--", "app", "db", "compose.yaml", "experiments/run_benchmark.py", capture=True,
    )
    docker = command("docker", "version", "--format", "{{.Server.Version}}", capture=True)
    compose_version = command("docker", "compose", "version", "--short", capture=True)
    rows, title = collect()
    disabled = [float(row[3]) for row in rows if row[1] == "BYPASS"]
    cached = [float(row[3]) for row in rows if row[1] == "HIT"]
    comparison, bar_scale = table(disabled, cached)
    difference = statistics.median(cached) - statistics.median(disabled)
    percent = 100 * difference / statistics.median(disabled)
    direction = "lower" if difference < 0 else "higher"
    conclusion = (
        f"Median latency was {abs(difference):.3f} ms {direction} with caching ({abs(percent):.1f}%)."
        if difference else "The median latencies were equal."
    )
    date = datetime.now(timezone.utc).isoformat(timespec="seconds")
    source = f"Git base `{revision}` plus working-tree changes" if changes else f"Git revision `{revision}`"
    results = f"""# Redis event-detail latency experiment

{comparison}

Median bars share a scale from 0 to {bar_scale:.3f} ms. Each character represents about {bar_scale / BAR_WIDTH:.3f} ms.

{conclusion}

## Method

- Requested `GET /events/{EVENT_ID}` for **{title}** on {date}.
- Collected {len(disabled)} measurements with the event cache disabled and {len(cached)} Redis hits. Block order was disabled, cached, cached, then disabled. Each block used {WARM_UPS} untimed warm-up requests and {BLOCK_SIZE} sequential measurements over one HTTP connection.
- Used one disposable Docker Compose project. Its PostgreSQL, MongoDB, and Redis containers stayed up for all four blocks. The API process was recreated at each block with the chosen cache setting.
- Measured elapsed wall time from sending the HTTP request through reading the full response body. Each measured request returned HTTP 200, the expected cache status, and the same event data. The Trending counter recorded all {len(rows) + WARM_UPS * len(BLOCKS)} requests across both conditions.
- Ran the client on {platform.system()} {platform.release()} ({platform.machine()}, {os.cpu_count()} logical CPUs) with Python {platform.python_version()}, Docker Engine {docker}, and Compose {compose_version}. {source}.

## Interpretation

With the event cache disabled, PostgreSQL provides the event, venue, and ticket data, and MongoDB provides the event content. A Redis hit reuses the assembled event from memory. Both conditions still update the Redis Trending counter and send the same JSON response. These figures describe repeated, sequential requests for one event on this machine after warm-up. They measure the warm-hit benefit under those conditions.

Caching is useful for frequently viewed events whose details can be reused. A stale entry could show an outdated price, ticket count, or review. The app invalidates the affected entry after checkout, a review, or an admin edit. The 60-second TTL limits the lifetime of a cached copy if invalidation fails and still gives repeat views time to reuse it.

Raw timings are in [samples.csv](samples.csv). To rerun from the repository root, use `python experiments/run_benchmark.py` with Docker Desktop running. A successful run replaces the CSV and this summary.
"""
    with (EXPERIMENTS / "samples.csv").open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(CSV_FIELDS)
        writer.writerows(rows)
    (EXPERIMENTS / "results.md").write_text(results, encoding="utf-8")
    print(f"\n{comparison}\n\n{conclusion}")
    print("\nSaved experiments/results.md and experiments/samples.csv.")


if __name__ == "__main__":
    main()
