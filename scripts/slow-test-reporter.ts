import { appendFileSync } from 'node:fs';
import type { Reporter } from 'vitest/node';

type Timing = { name: string; duration: number };

const slowest = (timings: Timing[]) =>
  timings
    .toSorted((a, b) => b.duration - a.duration)
    .slice(0, 5)
    .map(({ name, duration }) => `- ${(duration / 1000).toFixed(2)}s — ${name}`)
    .join('\n');

export const slowTestReporter = (summaryPath: string): Reporter => ({
  onTestRunEnd(modules) {
    const files: Timing[] = [];
    const cases: Timing[] = [];
    for (const module of modules) {
      files.push({ name: module.relativeModuleId, duration: module.diagnostic().duration });
      for (const test of module.children.allTests()) {
        const diagnostic = test.diagnostic();
        if (diagnostic) {
          cases.push({
            name: `${module.relativeModuleId} — ${test.fullName}`,
            duration: diagnostic.duration
          });
        }
      }
    }
    appendFileSync(
      summaryPath,
      `\n### Slowest Vitest files\n\n${slowest(files)}\n\n### Slowest Vitest cases\n\n${slowest(cases)}\n`
    );
  }
});
