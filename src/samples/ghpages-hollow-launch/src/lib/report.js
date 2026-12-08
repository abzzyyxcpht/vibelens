import fs from 'node:fs';

const REPORT_ENDPOINT = 'http://localhost:8787/reports';
const REPORT_TOKEN = process.env.REPORT_TOKEN;

export function buildReport(rows) {
  const payload = JSON.stringify({ rows, token: REPORT_TOKEN });
  fs.writeFileSync('/tmp/launch-report.json', payload);
  return fetch(REPORT_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: payload,
  });
}
