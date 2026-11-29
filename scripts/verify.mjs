import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const timings = [];
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

try {
  for (const phase of ['typecheck', 'lint', 'test:coverage']) {
    const startedAt = performance.now();
    const result = spawnSync(process.execPath, [process.env.npm_execpath, 'run', phase], {
      stdio: 'inherit'
    });

    const seconds = ((performance.now() - startedAt) / 1000).toFixed(2);
    timings.push(`- ${phase}: ${seconds}s`);
    process.stdout.write(`\nVerify ${phase}: ${seconds}s\n`);

    if (result.error) throw result.error;
    if (result.status !== 0) {
      process.exitCode = result.status ?? 1;
      break;
    }
  }
} finally {
  if (summaryPath) {
    appendFileSync(summaryPath, `\n### Verify phase timings\n\n${timings.join('\n')}\n`);
  }
}
