import { spawn } from 'node:child_process';
import { globSync } from 'node:fs';
import { isAbsolute, matchesGlob, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tsx = fileURLToPath(import.meta.resolve('tsx/cli'));
const tsc = fileURLToPath(import.meta.resolve('typescript/bin/tsc'));
const [mode, ...selectors] = process.argv.slice(2);

async function run(label, command, args, env = process.env) {
  const started = performance.now();
  console.log(`[verify] ${label} started`);
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      const seconds = ((performance.now() - started) / 1000).toFixed(2);
      if (code === 0) {
        console.log(`[verify] ${label} passed in ${seconds}s`);
        resolve();
      } else {
        reject(new Error(`${label} failed in ${seconds}s (${signal ?? `exit ${code}`})`));
      }
    });
  });
}

async function together(...checks) {
  // Let independent checks finish on failure, including disposable DB teardown.
  const results = await Promise.allSettled(checks);
  const failures = results.filter((result) => result.status === 'rejected');
  if (failures.length) {
    throw new Error(failures.map(({ reason }) => reason.message).join('\n'));
  }
}

function testFiles() {
  const files = globSync(['apps/api/src/**/*.test.ts', 'apps/web/src/**/*.test.{ts,tsx}'], {
    cwd: root,
    exclude: ['**/generated/**'],
  }).sort();
  if (!files.length) throw new Error('No test files found in the API or web workspace.');
  return files;
}

function selectTests(patterns) {
  if (!patterns.length) {
    throw new Error('Pass a test file or quoted glob to npm run test:files -- <path>.');
  }
  const eligible = testFiles().filter((file) => !file.endsWith('database.integration.test.ts'));
  const matches = patterns.flatMap((input) => {
    const pattern = isAbsolute(input) ? relative(root, input) : input.replace(/^\.\//, '');
    const files = eligible.filter((file) => matchesGlob(file, pattern));
    if (!files.length) {
      throw new Error(`No offline tests match "${input}". Use npm run test:db for PostgreSQL integration tests.`);
    }
    return files;
  });
  return [...new Set(matches)];
}

function offlineTests(files, config = 'apps/web/tsconfig.json') {
  return run('offline tests', process.execPath, [tsx, '--tsconfig', config, '--test', ...files], {
    ...process.env,
    FUZL_DISPOSABLE_DATABASE: '',
    FUZL_TEST_DATABASE_URL: '',
  });
}

const planning = () => run('planning build', 'npm', ['run', 'build', '--workspace', '@fuzl/planning']);
const prisma = () => run('Prisma generation', 'npm', ['run', 'db:generate']);
const entryTypes = () => run('function entry types', process.execPath, [tsc, '--project', 'tsconfig.json', '--noEmit']);

// Both workspace commands are called only after the shared Prisma generation.
const api = (script) => run(`API ${script}`, 'npm', ['run', script, '--workspace', '@fuzl/api', '--ignore-scripts']);
const web = (script) => run(`web ${script}`, 'npm', ['run', script, '--workspace', '@fuzl/web']);

async function releaseBuild() {
  await run('lint', 'npm', ['run', 'lint']);
  await web('build');
  await api('build');
  await entryTypes();
}

try {
  if (mode !== 'files' && selectors.length) {
    throw new Error('Use npm run test:files to select a subset.');
  }
  switch (mode) {
    case 'test':
      await planning();
      await offlineTests(testFiles());
      break;
    case 'files':
      await offlineTests(selectTests(selectors), 'scripts/tsconfig.test.json');
      break;
    case 'typecheck':
      await together(planning(), prisma());
      await together(web('typecheck'), api('typecheck'), entryTypes());
      break;
    case 'release':
      await together(planning(), prisma());
      await together(
        run('disposable database tests', process.execPath, ['scripts/test-database.mjs']),
        offlineTests(testFiles()),
        releaseBuild(),
      );
      break;
    default:
      throw new Error('Use npm test, npm run test:files, npm run typecheck, or npm run verify:release.');
  }
} catch (error) {
  console.error(`[verify] ${error.message}`);
  process.exitCode = 1;
}
