import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evidence } from './support.mjs';

const inventory = {
  H02: [2,3,4,6,7,8,12,13,16,17,18,19,20,21,22,24,25,26,27,28,29,30,32,33],
  H12: [10,15,16,17,18,19,20,22],
  '003': [16,17,18,19], '004': [13,14,15,16], '005': [9,10,11,12]
};
const ids = Object.entries(inventory).flatMap(([milestone, tests]) =>
  tests.map((test) => `${milestone}/TC-${String(test).padStart(2,'0')}`));
const env = process.env;
const executed = await readFile(join(evidence, 'cases.ndjson'), 'utf8')
  .then((content) => content.trim().split('\n').filter(Boolean).map(JSON.parse),
    (error) => error.code === 'ENOENT' ? [] : Promise.reject(error));
const unique = new Map();
for (const row of executed) {
  if (!ids.includes(row.id) || unique.has(row.id)) throw new Error('Invalid or duplicate case evidence: ' + row.id);
  unique.set(row.id, row);
}
const status = { PASS: 0, FAIL: 0, BLOCKED_ENVIRONMENT: 0, NOT_RUN: 0 };
const workflow = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY ?? 'CrissNguyenKhanh/cloud-room-booking'}/actions/runs/${env.GITHUB_RUN_ID ?? ''}`;
const entries = ids.map((id) => {
  const item = unique.get(id) ?? { id, status: 'NOT_RUN', label: 'No complete acceptance evidence in this run',
    sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID };
  status[item.status] += 1;
  return item;
});
const text = `# Commerce runtime evidence\n\nBE: ${env.GITHUB_SHA ?? 'local'} · FE: ${env.FE_SHA ?? 'unavailable'}\n\nRun: ${workflow}\n\n`
  + Object.entries(status).map(([key, value]) => `- ${key}: ${value}`).join('\n')
  + '\n\n| Case | Status | Evidence test |\n| --- | --- | --- |\n'
  + entries.map((row) => `| ${row.id} | ${row.status} | ${row.label} |`).join('\n') + '\n';
await mkdir(evidence, { recursive: true });
await writeFile(join(evidence, 'runtime-matrix.md'), text);
await writeFile(join(evidence, 'runtime-matrix.json'), JSON.stringify({ workflow, be: env.GITHUB_SHA, fe: env.FE_SHA, status, entries }, null, 2));
if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, text);
console.log(JSON.stringify(status));
