import { expect, test } from 'bun:test';
import { relative } from 'node:path';

const root = Bun.fileURLToPath(new URL('..', import.meta.url));

function checkPureProgram(...args: string[]) {
  const result = Bun.spawnSync(
    [process.execPath, 'run', '--bun', 'tsc', '-p', 'tsconfig.pure.json', ...args],
    { cwd: root, stdout: 'pipe', stderr: 'pipe' },
  );
  if (result.exitCode !== 0) {
    throw new Error(result.stdout.toString() + result.stderr.toString());
  }
  return result.stdout.toString();
}

test('state and layout compile with no ambient browser globals', () => {
  checkPureProgram();
});

test('the complete state/layout program only uses those modules and ECMAScript types', () => {
  const files = checkPureProgram('--listFilesOnly')
    .trim().split(/\r?\n/).map((file) => relative(root, file).replaceAll('\\', '/'));
  expect(files).toContain('src/math/villageLayout.ts');
  expect(files).toContain('src/state/villageState.ts');
  const forbidden = files.filter((file) =>
    !/^src\/(math|state)\//.test(file) &&
    !/^node_modules\/@typescript\/typescript-[\w-]+\/lib\/lib\.(es[\d\w.]+|decorators(?:\.legacy)?)\.d\.ts$/.test(file),
  );
  expect(forbidden).toEqual([]);
});
