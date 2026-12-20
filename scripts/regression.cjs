const {readdirSync} = require('node:fs');
const {spawnSync} = require('node:child_process');
const failures = [];
for (const file of readdirSync('.').sort()) {
  if (!/^test-.*\.js$/.test(file) || file === 'test-vdl-hover-e2e.js') continue;
  const run = spawnSync(process.execPath, [file], {encoding: 'utf8', timeout: 180000});
  process.stdout.write(run.stdout || '');
  process.stderr.write(run.stderr || '');
  if (run.status !== 0 || /总计 .*场景.*FAIL/.test(run.stdout)) failures.push(file);
}
console.log('Failed suites:', failures);
if (failures.length) process.exitCode = 1;
