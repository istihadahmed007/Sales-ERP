#!/usr/bin/env node
/**
 * SalesFlow ERP API Load & Latency Benchmark Runner
 * Measures throughput (RPS), p50/p95/p99 latency, and status distribution across concurrent workers.
 */

export async function runLoadBenchmark({
  baseUrl,
  paths = ['/api/health/live', '/api/v1/system/info'],
  headers = {},
  concurrency = 20,
  durationMs = 4000,
  maxRequests = 0,
}) {
  const startedAt = Date.now();
  const stopAt = startedAt + durationMs;
  const latencies = [];
  const statusCounts = {};
  let completed = 0;
  let transportErrors = 0;

  async function worker(workerIndex) {
    let seq = 0;
    while (Date.now() < stopAt) {
      if (maxRequests > 0 && completed >= maxRequests) break;
      const targetPath = paths[(workerIndex + seq) % paths.length];
      seq += 1;
      const url = `${baseUrl.replace(/\/$/, '')}${targetPath}`;
      const t0 = performance.now();
      try {
        const res = await fetch(url, { headers });
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        const key = String(res.status);
        statusCounts[key] = (statusCounts[key] ?? 0) + 1;
      } catch {
        transportErrors += 1;
      } finally {
        completed += 1;
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)));

  const totalElapsedSec = Math.max(0.001, (Date.now() - startedAt) / 1000);
  const sorted = [...latencies].sort((a, b) => a - b);
  const percentile = (p) => {
    if (sorted.length === 0) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
    return Number(sorted[idx].toFixed(2));
  };

  return {
    baseUrl,
    concurrency,
    totalRequests: completed,
    transportErrors,
    rps: Number((completed / totalElapsedSec).toFixed(2)),
    latencyMs: {
      min: sorted.length > 0 ? Number(sorted[0].toFixed(2)) : 0,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      max: sorted.length > 0 ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
    },
    statusCounts,
  };
}

function parseCliArgs(argv) {
  const opts = {
    baseUrl: process.env.LOAD_TEST_URL || 'http://127.0.0.1:4000',
    concurrency: 20,
    durationMs: 5000,
    p95BudgetMs: 500,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base-url' && argv[i + 1]) opts.baseUrl = argv[++i];
    if (argv[i] === '--concurrency' && argv[i + 1]) opts.concurrency = Number(argv[++i]);
    if (argv[i] === '--duration-ms' && argv[i + 1]) opts.durationMs = Number(argv[++i]);
    if (argv[i] === '--p95-budget-ms' && argv[i + 1]) opts.p95BudgetMs = Number(argv[++i]);
  }
  return opts;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('load-test.mjs')) {
  const args = parseCliArgs(process.argv.slice(2));
  runLoadBenchmark(args)
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      const serverErrors = Object.entries(report.statusCounts)
        .filter(([code]) => Number(code) >= 500)
        .reduce((sum, [, count]) => sum + count, 0);
      if (report.transportErrors > 0 || serverErrors > 0 || report.latencyMs.p95 > args.p95BudgetMs) {
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
