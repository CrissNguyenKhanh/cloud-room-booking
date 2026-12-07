import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { evidence, record } from './support.mjs';

const inventory = {
  H02: [2,3,4,6,7,8,12,13,16,17,18,19,20,21,22,24,25,26,27,28,29,30,32,33],
  H12: [10,15,16,17,18,19,20,22],
  '003': [16,17,18,19], '004': [13,14,15,16], '005': [9,10,11,12], '006': [1,2,3,4,5,6,7,8], '007': [1,2,3,4,5,6,7,8,9], '008': [1,2,3,4,5,6,7,8,9,10,11], '009': [1,2,3,4,5,6], '010': [1,2,3,4,5,6,7], '011': [1,2,3,4,5,6,7], '012': [1,2,3,4,5,6,7], '013': [1,2,3,4,5,6,7,8]
};
if (process.env.COMMERCE_TRACK === 'candidate') inventory['014'] = [1,2,3,4,5];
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
const regressionId = '006/TC-08';
const legacyIds = ids.filter((id) => /^(H02|H12|003|004|005)\//.test(id));
const regressionStatus = (legacyIds.every((id) => unique.get(id)?.status === 'PASS') &&
  env.BACKEND_REGRESSION === 'success' && env.FRONTEND_REGRESSION === 'success' &&
  env.POSTGRES_HARNESSES === 'success') ? 'PASS' : 'FAIL';
const regressionLabel = '44 prior runtime cases, BE syntax and full suites, FE full suite and production build';
await record([regressionId], regressionStatus, regressionLabel);
unique.set(regressionId, { id: regressionId, status: regressionStatus, label: regressionLabel,
  sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT });
const membershipId = '007/TC-09';
const priorIds = [...legacyIds,...ids.filter((id) => id.startsWith('006/'))];
const membershipRegression = priorIds.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const membershipLabel = '52 prior runtime cases, BE/FE full suites, syntax and production build';
await record([membershipId], membershipRegression, membershipLabel);
unique.set(membershipId, { id:membershipId, status:membershipRegression, label:membershipLabel,
  sha:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT });
const loyaltyId = '008/TC-11';
const previous = [...priorIds,...ids.filter((id) => id.startsWith('007/'))];
const loyaltyRegression = previous.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const loyaltyLabel = '61 prior runtime cases, full suites, syntax and production build';
await record([loyaltyId], loyaltyRegression, loyaltyLabel);
unique.set(loyaltyId, { id:loyaltyId, status:loyaltyRegression, label:loyaltyLabel,
  sha:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT });
const tierId = '009/TC-06';
const earlier = [...previous,...ids.filter((id) => id.startsWith('008/'))];
const tierRegression = earlier.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const tierLabel = '72 prior runtime cases, full suites, syntax and production build';
await record([tierId], tierRegression, tierLabel);
unique.set(tierId, { id:tierId, status:tierRegression, label:tierLabel,
  sha:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT });
const refundId = '010/TC-07';
const preRefunds = [...earlier,...ids.filter((id) => id.startsWith('009/'))];
const refundRegression = preRefunds.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const refundLabel = '78 prior runtime cases, full suites, syntax and production build';
await record([refundId], refundRegression, refundLabel);
unique.set(refundId, { id:refundId, status:refundRegression, label:refundLabel,
  sha:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT });
const invoiceId = '011/TC-07';
const preInvoices = [...preRefunds,...ids.filter((id) => id.startsWith('010/'))];
const invoiceRegression = preInvoices.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const invoiceLabel = '85 prior runtime cases, full suites, syntax and production build';
await record([invoiceId], invoiceRegression, invoiceLabel);
unique.set(invoiceId, { id:invoiceId, status:invoiceRegression, label:invoiceLabel,
  sha:env.GITHUB_SHA, runId:env.GITHUB_RUN_ID, attempt:env.GITHUB_RUN_ATTEMPT });
const promoId='012/TC-07';
const prePromos=[...preInvoices,...ids.filter((id)=>id.startsWith('011/'))];
const promoRegression=prePromos.every((id)=>unique.get(id)?.status==='PASS') ? 'PASS' : 'FAIL';
const promoLabel='92 prior runtime cases, full suites, syntax and production build';
await record([promoId],promoRegression,promoLabel);
unique.set(promoId,{id:promoId,status:promoRegression,label:promoLabel,
  sha:env.GITHUB_SHA,runId:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT});
const revenueId = '013/TC-08';
const preRevenue = [...prePromos, ...ids.filter((id) => id.startsWith('012/'))];
const revenueRegression = preRevenue.every((id) => unique.get(id)?.status === 'PASS') ? 'PASS' : 'FAIL';
const revenueLabel = '99 prior runtime cases, full suites, syntax and production build';
await record([revenueId], revenueRegression, revenueLabel);
unique.set(revenueId, { id: revenueId, status: revenueRegression, label: revenueLabel,
  sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT });
const status = { PASS: 0, FAIL: 0, BLOCKED_ENVIRONMENT: 0, NOT_RUN: 0 };
const workflow = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY ?? 'CrissNguyenKhanh/cloud-room-booking'}/actions/runs/${env.GITHUB_RUN_ID ?? ''}`;
const entries = ids.map((id) => {
  const item = unique.get(id) ?? { id, status: 'NOT_RUN', label: 'No complete acceptance evidence in this run',
    sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID };
  status[item.status] += 1;
  return item;
});
const text = `# Commerce runtime evidence\n\nTrack: ${env.COMMERCE_TRACK ?? 'standalone'}\n\nBE: ${env.GITHUB_SHA ?? 'local'} · FE: ${env.FE_SHA ?? 'unavailable'} · BE source: ${env.BE_REVENUE_SOURCE ?? 'unavailable'}\n\nRun: ${workflow}\n\n`
  + Object.entries(status).map(([key, value]) => `- ${key}: ${value}`).join('\n')
  + '\n\n| Case | Status | Evidence test |\n| --- | --- | --- |\n'
  + entries.map((row) => `| ${row.id} | ${row.status} | ${row.label} |`).join('\n') + '\n';
await mkdir(evidence, { recursive: true });
await writeFile(join(evidence, 'runtime-matrix.md'), text);
await writeFile(join(evidence, 'runtime-matrix.json'), JSON.stringify({ workflow, be: env.GITHUB_SHA, fe: env.FE_SHA, status, entries }, null, 2));
if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, text);
const legacyPass = legacyIds.filter((id) => unique.get(id)?.status === 'PASS').length;
const billingPass = entries.filter((item) => item.id.startsWith('006/') && item.status === 'PASS').length;
const priorPass = priorIds.filter((id) => unique.get(id)?.status === 'PASS').length;
const membershipPass = entries.filter((item) => item.id.startsWith('007/') && item.status === 'PASS').length;
const previousPass = previous.filter((id) => unique.get(id)?.status === 'PASS').length;
const loyaltyPass = entries.filter((entry) => entry.id.startsWith('008/') && entry.status === 'PASS').length;
const earlierPass = earlier.filter((id) => unique.get(id)?.status === 'PASS').length;
const tierPass = entries.filter((entry) => entry.id.startsWith('009/') && entry.status === 'PASS').length;
console.log(JSON.stringify({ ...status, legacyPass, billingPass, priorPass, membershipPass, previousPass, loyaltyPass, earlierPass, tierPass, preRefundPass:preRefunds.filter((id) => unique.get(id)?.status === 'PASS').length, preInvoicePass:preInvoices.filter((id) => unique.get(id)?.status === 'PASS').length, prePromoPass:prePromos.filter((id)=>unique.get(id)?.status==='PASS').length, preRevenuePass:preRevenue.filter((id)=>unique.get(id)?.status==='PASS').length }));
if (status.PASS !== ids.length) process.exitCode = 1;
