// Request load on the API, through the public entry, as real clients send it.
//
// The load is an arrival rate: so many requests start every second, whether
// or not the earlier ones have been answered. That is how independent users
// behave, and it is what shows a system falling behind (a fixed number of
// looping users would simply slow down with it and hide the problem).
//
//   SCENARIO  browse  reads, mixed like a user clicking through the app (default)
//             login   logins only; each one hashes a password, so this is the
//                     CPU-heavy path
//   PROFILE   ramp    climb to RATE over RAMP, hold for HOLD, come down (default)
//             step    a low base rate, then jump to RATE at once and hold:
//                     how fast does the system react to a burst?
//   RATE      requests per second at the peak (default 50)
//   RAMP, HOLD   durations (defaults 1m, 3m)
//
//   API_URL   the system under test
//   DATA      the file prepare.py wrote: accounts, sessions, a city, a simulation
//   RESOLVE=<host>=<ip>   send requests for a host to an address, when DNS does
//                         not know the host (a local cluster)
//   INSECURE=1            accept a self-signed certificate
//   SUMMARY=<file>        where the end-of-test summary is written as JSON
//
// experiments/load/api.sh fills these in from the cluster and runs this.
import http from 'k6/http';
import { check } from 'k6';
import exec from 'k6/execution';
import { Rate } from 'k6/metrics';

const API = __ENV.API_URL;
const RATE = Number(__ENV.RATE || 50);
const RAMP = __ENV.RAMP || '1m';
const HOLD = __ENV.HOLD || '3m';
const SCENARIO = __ENV.SCENARIO || 'browse';
const PROFILE = __ENV.PROFILE || 'ramp';
const BASE_RATE = Math.max(1, Math.round(RATE / 10));

const stages = {
  ramp: [
    { target: RATE, duration: RAMP },
    { target: RATE, duration: HOLD },
    { target: 0, duration: '30s' },
  ],
  step: [
    { target: BASE_RATE, duration: RAMP },
    { target: RATE, duration: '0s' },
    { target: RATE, duration: HOLD },
    { target: BASE_RATE, duration: '0s' },
    { target: BASE_RATE, duration: RAMP },
  ],
}[PROFILE];

const hosts = {};
if (__ENV.RESOLVE) {
  const [host, address] = __ENV.RESOLVE.split('=');
  hosts[host] = address;
}

export const options = {
  hosts,
  insecureSkipTLSVerify: __ENV.INSECURE === '1',
  scenarios: {
    load: {
      executor: 'ramping-arrival-rate',
      exec: SCENARIO,
      startRate: PROFILE === 'step' ? BASE_RATE : 0,
      timeUnit: '1s',
      stages,
      // A request that is still waiting occupies a virtual user. The pool must
      // be large enough that a slow system does not throttle the load itself.
      preAllocatedVUs: Math.max(20, RATE),
      maxVUs: Math.max(200, RATE * 10),
    },
  },
  thresholds: {
    // Reported, not enforced: an experiment is allowed to find the limit.
    'http_req_failed{scenario:load}': [{ threshold: 'rate<0.01', abortOnFail: false }],
    'http_req_duration{scenario:load}': [{ threshold: 'p(95)<500', abortOnFail: false }],
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

// The share of requests the system refused because it was at capacity: 503
// with the time to come again. Such a request counts as failed like any other
// that was not served, but it was answered at once and cost the system next
// to nothing, which a request that times out does not. Other 503 answers (no
// copy of a service reachable) carry no such time and are not counted here.
const refused = new Rate('refused');
const wasRefused = (response) => response.status === 503 && response.headers['Retry-After'] !== undefined;

const json = { headers: { 'Content-Type': 'application/json' } };
const bearer = (token) => ({ headers: { Authorization: `Bearer ${token}` } });

// The accounts, the city and the finished simulation the load works on. They
// are prepared beforehand (prepare.py), so that creating them, which hashes
// many passwords, is not part of what is measured.
const data = JSON.parse(open(__ENV.DATA));

// What a user's clicks turn into, by share of requests.
const READS = [
  { weight: 35, name: 'list cities', path: () => '/api/cities/list' },
  { weight: 25, name: 'city with its network', path: (d) => `/api/cities/${d.cityId}` },
  { weight: 25, name: 'list simulations', path: (d) => `/api/simulation/jobs?city_id=${d.cityId}` },
  { weight: 10, name: 'simulation status', path: (d) => `/api/simulation/jobs/${d.jobId}` },
  { weight: 5, name: 'validate session', path: () => '/api/auth/validate' },
];
const TOTAL_WEIGHT = READS.reduce((sum, read) => sum + read.weight, 0);

export function browse() {
  let pick = Math.random() * TOTAL_WEIGHT;
  const read = READS.find((candidate) => (pick -= candidate.weight) < 0) || READS[0];
  const token = data.tokens[exec.vu.idInTest % data.tokens.length];
  const response = http.get(`${API}${read.path(data)}`, { ...bearer(token), tags: { name: read.name } });
  check(response, { 'answered 200': (r) => r.status === 200 });
  refused.add(wasRefused(response), { name: read.name });
}

export function login() {
  const account = data.accounts[Math.floor(Math.random() * data.accounts.length)];
  const response = http.post(`${API}/api/auth/login`, JSON.stringify({ email: account.email, password: account.password }), {
    ...json,
    tags: { name: 'login' },
  });
  check(response, { 'answered 200': (r) => r.status === 200 });
  refused.add(wasRefused(response), { name: 'login' });
}

export function handleSummary(data) {
  const metric = (name) => (data.metrics[name] || {}).values || {};
  const duration = metric('http_req_duration{scenario:load}');
  const failed = metric('http_req_failed{scenario:load}');
  const refusedShare = metric('refused').rate;
  const ms = (value) => (value === undefined ? 'n/a' : `${value.toFixed(0)} ms`);
  const lines = [
    `scenario ${SCENARIO}, profile ${PROFILE}, peak ${RATE} requests/s`,
    `latency   median ${ms(duration.med)}   p95 ${ms(duration['p(95)'])}   p99 ${ms(duration['p(99)'])}   max ${ms(duration.max)}`,
    `failed    ${failed.rate === undefined ? 'n/a' : (failed.rate * 100).toFixed(2) + ' %'}` +
      (refusedShare ? `, of all requests ${(refusedShare * 100).toFixed(2)} % were refused at capacity (503, come again)` : ''),
    `dropped   ${(metric('dropped_iterations').count || 0)} requests could not be started (no free virtual user)`,
    '',
  ];
  const out = { stdout: lines.join('\n') };
  if (__ENV.SUMMARY) out[__ENV.SUMMARY] = JSON.stringify(data, null, 2);
  return out;
}
