# Redis event-detail latency experiment

| Metric | Cache disabled (ms) | Redis hit (ms) |
| --- | ---: | ---: |
| Minimum | 2.386 | 1.539 |
| Maximum | 2.835 | 1.773 |
| Mean | 2.574 | 1.626 |
| Median | 2.532 `########################` | 1.604 `###############` |

Median bars share a scale from 0 to 2.532 ms. Each character represents about 0.105 ms.

Median latency was 0.928 ms lower with caching (36.7%).

## Method

- Requested `GET /events/105` for **AI and Data Science Conference** on 2026-12-04T01:50:53+00:00.
- Collected 30 measurements with the event cache disabled and 30 Redis hits. Block order was disabled, cached, cached, then disabled. Each block used 5 untimed warm-up requests and 15 sequential measurements over one HTTP connection.
- Used one disposable Docker Compose project. Its PostgreSQL, MongoDB, and Redis containers stayed up for all four blocks. The API process was recreated at each block with the chosen cache setting.
- Measured elapsed wall time from sending the HTTP request through reading the full response body. Each measured request returned HTTP 200, the expected cache status, and the same event data. The Trending counter recorded all 80 requests across both conditions.
- Ran the client on Windows 11 (AMD64, 16 logical CPUs) with Python 3.12.0, Docker Engine 29.9.3, and Compose 5.7.1. Git base `a79cd2a` plus working-tree changes.

## Interpretation

With the event cache disabled, PostgreSQL provides the event, venue, and ticket data, and MongoDB provides the event content. A Redis hit reuses the assembled event from memory. Both conditions still update the Redis Trending counter and send the same JSON response. These figures describe repeated, sequential requests for one event on this machine after warm-up. They measure the warm-hit benefit under those conditions.

Caching is useful for frequently viewed events whose details can be reused. A stale entry could show an outdated price, ticket count, or review. The app invalidates the affected entry after checkout, a review, or an admin edit. The 60-second TTL limits the lifetime of a cached copy if invalidation fails and still gives repeat views time to reuse it.

Raw timings are in [samples.csv](samples.csv). To rerun from the repository root, use `python experiments/run_benchmark.py` with Docker Desktop running. A successful run replaces the CSV and this summary.
