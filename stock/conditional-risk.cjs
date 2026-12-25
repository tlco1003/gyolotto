"use strict";
// 지금의 변동성을 반영한 하루 VaR·CVaR 와 사후 검정 — GYO downsideRisk 옆에 둘 후보(원본은 바꾸지 않는다). 외부 라이브러리 없음.
// 방법: r ~ N(m, σ²_t), 정밀도의 감마 사후분포를 매일 δ 로 할인 → 다음 날 분포는 자유도 ν 의 스튜던트 t. δ 는 예측 우도가 가장 큰 값(자료에서 추정).
// 입력 returns 는 하루 수익률(오래된 것부터), 결과의 손실은 양수(downsideRisk 와 같은 부호). ADEV research/stats/bayes.py 와 같은 식이고 값이 일치한다(tests/test_research_stats_joint.py).
// 거래가 멈췄거나 거래 없는 날을 앞 종가로 채운 자료에서는 값을 내지 않고 '판단 불가(이유)' 를 낸다(staleCheck).
// 자리: engine.js 를 고치지 않고 stock/ 에 이 파일을 그대로 두면 된다(공개 함수가 정확히 32개인지 보는 enginePublicContracts 검사도 그대로 통과한다).
// 쓰는 법: const {riskReport, conditionalRisk, scaleToCurrentVolatility, staleCheck, varBacktest} = require("./conditional-risk.cjs")
//          riskReport(downsideRisk, returns, .05, {volumes}) 가 원본(장기 평균 위험)과 지금의 위험을 함께 낸다 — 화면에는 이것을 쓴다
//          node conditional-risk.cjs series.json   → {returns:[…], start, window:400, alpha:.05} 로 날마다 원본 정의와 나란히 비교
(() => { // 이름이 바깥(브라우저의 다른 스크립트)과 섞이지 않게 감싼다
const LG = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
function lgamma(x) { if (x < .5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lgamma(1 - x); x -= 1; let a = LG[0]; for (let i = 1; i < 9; i++) a += LG[i] / (x + i); const t = x + 7.5; return .5 * Math.log(2 * Math.PI) + (x + .5) * Math.log(t) - t + Math.log(a); }
function betainc(a, b, x) {
  if (x <= 0) return 0; if (x >= 1) return 1; if (x > (a + 1) / (a + b + 2)) return 1 - betainc(b, a, 1 - x);
  const f = Math.exp(a * Math.log(x) + b * Math.log1p(-x) - lgamma(a) - lgamma(b) + lgamma(a + b)) / a;
  let c = 1, d = 1 / (1 - (a + b) * x / (a + 1)), h = d;
  for (let i = 1; i < 500; i++) { let n = i * (b - i) * x / ((a + 2 * i - 1) * (a + 2 * i)); d = 1 / (1 + n * d); c = 1 + n / c; h *= d * c; n = -(a + i) * (a + b + i) * x / ((a + 2 * i) * (a + 2 * i + 1)); d = 1 / (1 + n * d); c = 1 + n / c; h *= d * c; if (Math.abs(d * c - 1) < 1e-15) break; }
  return f * h;
}
function tCdf(x, v) { if (!x) return .5; const b = .5 * betainc(v / 2, .5, v / (v + x * x)); return x > 0 ? 1 - b : b; }
const memo = new Map();
function tTail(alpha, v) { // 표준 t 의 왼쪽 꼬리: 분위와 그 아래 평균
  const k = alpha + "|" + v.toFixed(6); if (memo.has(k)) return memo.get(k);
  if (!(alpha > 0 && alpha < 1) || !Number.isFinite(v) || v <= 1) throw Error("invalid finite Student t tail");
  let lo = -1, hi = 1; while (tCdf(lo, v) > alpha) { lo *= 2; if (!Number.isFinite(lo)) throw Error("tail not finite"); } while (tCdf(hi, v) < alpha) { hi *= 2; if (!Number.isFinite(hi)) throw Error("tail not finite"); } for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (tCdf(m, v) < alpha) lo = m; else hi = m; }
  const q = (lo + hi) / 2, pdf = Math.exp(lgamma((v + 1) / 2) - lgamma(v / 2) - .5 * Math.log(v * Math.PI) - (v + 1) / 2 * Math.log1p(q * q / v)), r = { q, es: v > 1 ? -pdf * (v + q * q) / ((v - 1) * alpha) : -Infinity };
  if (memo.size > 5000) memo.clear(); memo.set(k, r); return r;
}
// --- 멈춘 자료 가려내기. 문턱의 근거(잘못 거절한 비율·놓친 비율)는 HANDOFF_TO_GYO.md 의 표. ADEV research/stats/vol.py 의 stale_check 와 같은 규칙이다.
const ZERO = 1e-8, STALE = { end: 3, window: 60, run: 5, share: 1 / 3, runAll: 20, shareAll: .25 };
const longest = (z) => { let best = 0, r = 0; for (const b of z) { r = b ? r + 1 : 0; best = Math.max(best, r); } return best; };
function staleCheck(returns, volumes = null) { // volumes: 같은 길이의 거래량(없으면 0 수익을 모두 거래 없는 날로 본다)
  if (volumes !== null && (!Array.isArray(volumes) || volumes.length !== returns.length || volumes.some(x => !Number.isFinite(x) || x < 0))) throw Error("volumes must match returns and be finite nonnegative");
  const n = returns.length, w = STALE.window, z = returns.map((x) => Math.abs(x) < ZERO), sum = (a) => a.reduce((s, b) => s + (b ? 1 : 0), 0);
  const idle = volumes ? z.map((b, i) => b && !(volumes[i] > 0 && (i === 0 || volumes[i] !== volumes[i - 1]))) : z;
  let end = 0; while (end < n && z[n - 1 - end]) end++;
  const m = { zeroRunAtEnd: end, zeroRunRecent: longest(z.slice(-w)), zeroRunLongest: longest(z), idleShareRecent: sum(idle.slice(-w)) / Math.min(w, n), idleShareAll: sum(idle) / n }, why = [];
  if (end >= STALE.end) why.push(`마지막 ${end}일의 수익이 모두 0 이다`);
  if (m.zeroRunRecent >= STALE.run) why.push(`최근 ${w}일 안에 0 수익이 ${m.zeroRunRecent}일 이어졌다`);
  if (m.zeroRunLongest >= STALE.runAll) why.push(`자료 안에 0 수익이 ${m.zeroRunLongest}일 이어진 구간이 있다`);
  if (m.idleShareRecent >= STALE.share - 1e-12) why.push(`최근 ${Math.min(w, n)}일의 ${(100 * m.idleShareRecent).toFixed(0)}% 가 거래 없는 날로 보인다`);
  if (m.idleShareAll >= STALE.shareAll - 1e-12) why.push(`전체의 ${(100 * m.idleShareAll).toFixed(0)}% 가 거래 없는 날로 보인다(휴일까지 채운 자료일 수 있다)`);
  let resumeAt = 0, r = 0; z.forEach((b, i) => { r = b ? r + 1 : 0; if (r >= STALE.end) resumeAt = i + 1; });
  return { ...m, ok: !why.length, reasons: why, resumeAt }; // resumeAt: 마지막으로 멈춘 구간 바로 뒤. 그 뒤가 60개 이상이면 returns.slice(resumeAt) 로 다시 부를 수 있다
}
const MIN_N = 60, LOW_DELTA = .88; // 지금의 위험에 필요한 최소 개수 · 이 이하면 최근 며칠이 값을 좌우한다
const DELTAS = [.8, .85, .88, .9, .92, .94, .95, .96, .97, .98, .985, .99, .995, .998];
function run(r, m, delta, burn) { // 앞의 burn 개로 처음 상태, 나머지는 하루씩 예측 → 갱신
  let s2 = 0, nu = burn, ll = 0, prev = -1, c = 0; for (let i = 0; i < burn; i++) s2 += (r[i] - m) ** 2; s2 /= burn;
  for (let i = burn; i < r.length; i++) { const f = delta * nu, e = (r[i] - m) ** 2; if (Math.abs(f - prev) > 1e-12) { c = lgamma((f + 1) / 2) - lgamma(f / 2) - .5 * Math.log(f * Math.PI); prev = f; } ll += c - .5 * Math.log(s2) - (f + 1) / 2 * Math.log1p(e / (f * s2)); nu = f + 1; s2 = (f * s2 + e) / nu; }
  return { s2, nu, ll };
}
function conditionalRisk(returns, alpha = .05, { delta = null, volumes = null, burn = Math.min(250, Math.floor(returns.length / 3)) } = {}) {
  if (!Array.isArray(returns) || returns.length < MIN_N || returns.some((x) => !Number.isFinite(x)) || !(alpha > 0 && alpha < 1) || (delta !== null && !(delta > 0 && delta < 1))) throw Error("invalid risk sample");
  const stale = staleCheck(returns, volumes); if (!stale.ok) return { status: "판단 불가", reasons: stale.reasons, varLoss: null, cvarLoss: null, alpha, observations: returns.length, stale };
  const indeterminate = reason => ({ status: "판단 불가", reasons: [reason], varLoss: null, cvarLoss: null, alpha, observations: returns.length, stale });
  if (!Number.isInteger(burn) || burn < 2 || burn >= returns.length) throw Error("invalid burn");
  if (returns.every((x) => x === returns[0])) return indeterminate("수익률 변동이 없어 현재 위험을 추정할 수 없다");
  const m = returns.reduce((s, x) => s + x, 0) / returns.length; let best = null;
  for (const d of delta === null ? DELTAS : [delta]) { const x = run(returns, m, d, burn); if (Number.isFinite(x.ll) && Number.isFinite(x.s2) && x.s2 > 0 && (!best || x.ll > best.ll)) best = { ...x, delta: d }; }
  if (!best) return indeterminate("초기 분산 또는 예측 우도가 유효하지 않다");
  const nu = best.delta * best.nu, s = Math.sqrt(best.s2);
  if (!(nu > 1) || !Number.isFinite(nu) || !Number.isFinite(s)) return indeterminate("유한한 꼬리 위험을 추정할 수 없다");
  let t; try { t = tTail(alpha, nu); } catch (_) { return indeterminate("꼬리 분포 수치 계산 실패"); }
  if (![t.q,t.es,m+s*t.q,m+s*t.es].every(Number.isFinite)) return indeterminate("꼬리 분포 수치 계산 실패");
  return { status: "계산됨", varLoss: -(m + s * t.q), cvarLoss: -(m + s * t.es), alpha, observations: returns.length, delta: best.delta, degreesOfFreedom: nu, dailyVolatility: nu > 2 ? s * Math.sqrt(nu / (nu - 2)) : null, caution: delta === null && best.delta <= LOW_DELTA ? "큰 움직임 하나나 최근 며칠이 이 값을 좌우한다. 값이 크게 흔들릴 수 있다." : null, method: "discounted-volatility Student t; one day ahead; CVaR tends to be understated in stress" };
}
// 가장 작은 고침: 과거 수익을 '그때의 변동성 → 지금 변동성' 비율로 늘리고 줄인 뒤 원본 downsideRisk 에 그대로 넣는다(Hull & White 1998). 변동성은 지수 가중 λ=0.94(RiskMetrics 관행 — 자료에서 정한 값이 아니다).
//   downsideRisk(scaleToCurrentVolatility(returns), .05)      멈춘 자료면 '판단 불가: 이유' 오류를 낸다(배열을 돌려주는 함수라 null 을 끼워 넣을 자리가 없다)
function scaleToCurrentVolatility(returns, lambda = .94, volumes = null) {
  if (!Array.isArray(returns) || returns.length < 60 || returns.some((x) => !Number.isFinite(x)) || !(lambda > 0 && lambda < 1)) throw Error("invalid risk sample");
  const stale = staleCheck(returns, volumes); if (!stale.ok) throw Object.assign(Error("판단 불가: " + stale.reasons.join(" · ")), { code: "INDETERMINATE", stale });
  if (returns.every((x) => x === returns[0])) throw Error("invalid risk sample");
  let v = returns.reduce((s, x) => s + x * x, 0) / returns.length; const sd = [];
  for (const x of returns) { sd.push(Math.sqrt(v)); v = lambda * v + (1 - lambda) * x * x; }
  return returns.map((x, i) => x * Math.sqrt(v) / sd[i]);
}
// 화면용: 원본(장기 평균 위험)과 지금의 위험을 함께 낸다. 한쪽만 보여 주지 않는다. 멈춘 자료면 지금의 위험은 null 과 이유이고, 원본 값에도 주의가 붙는다.
function riskReport(downsideRisk, returns, alpha = .05, { volumes = null } = {}) {
  const longRun = downsideRisk(returns, alpha), n = returns.length, short = n < MIN_N && staleCheck(returns, volumes);
  const current = short ? { status: "판단 불가", reasons: [`수익률이 ${n}개로 ${MIN_N}개보다 적다`, ...short.reasons], varLoss: null, cvarLoss: null, alpha, observations: n, stale: short } : conditionalRisk(returns, alpha, { volumes }), bad = current.status !== "계산됨";
  return { longRun: { varLoss: longRun.varLoss, cvarLoss: longRun.cvarLoss, observations: longRun.observations }, current,
    note: bad ? "지금의 위험은 판단할 수 없다. " + (current.stale.ok ? "장기 평균 위험도 추정 조건 및 표본을 확인해야 한다." : "장기 평균 위험도 거래 없는 날이 섞여 실제보다 작을 수 있다.") : current.caution ? current.caution : current.varLoss > longRun.varLoss ? "지금의 위험이 장기 평균보다 크다." : "지금의 위험이 장기 평균보다 크지 않다. 조용하던 값은 갑자기 커질 수 있다." };
}
// VaR 가 맞았는지 되묻기: 초과 비율(Kupiec 1995)과 초과의 뭉침(Christoffersen 1998). exceeded = 날마다 손실이 VaR 를 넘었는가.
function erfc(z) { // z>=0
  if (z < 3) { let t = z, sum = z; for (let n = 1; n < 200; n++) { t *= -z * z / n; const u = t / (2 * n + 1); sum += u; if (Math.abs(u) < 1e-17) break; } return 1 - 2 / Math.sqrt(Math.PI) * sum; }
  let f = 0; for (let k = 60; k >= 1; k--) f = k / 2 / (z + f); return Math.exp(-z * z) / Math.sqrt(Math.PI) / (z + f);
}
function varBacktest(exceeded, alpha = .05) {
  const n = exceeded.length, k = exceeded.reduce((s, x) => s + (x ? 1 : 0), 0); if (n < 100 || !(alpha > 0 && alpha < 1)) throw Error("invalid backtest sample");
  const L = (a, b, p) => (a ? a * Math.log(p) : 0) + (b - a ? (b - a) * Math.log(1 - p) : 0), S = (a, b) => (a > 0 && a < b ? L(a, b, a / b) : 0);
  const uc = Math.max(0, -2 * (L(k, n, alpha) - S(k, n))), c = [[0, 0], [0, 0]]; for (let i = 1; i < n; i++) c[+!!exceeded[i - 1]][+!!exceeded[i]]++;
  const n0 = c[0][0] + c[0][1], n1 = c[1][0] + c[1][1], hit = c[0][1] + c[1][1], ind = n1 && hit ? Math.max(0, -2 * (L(hit, n0 + n1, hit / (n0 + n1)) - S(c[0][1], n0) - S(c[1][1], n1))) : null;
  const p1 = (x) => (x > 0 ? erfc(Math.sqrt(x / 2)) : 1); // 자유도 1 카이제곱의 꼬리
  return { observations: n, exceedances: k, expected: alpha * n, pCoverage: p1(uc), pIndependence: ind === null ? null : p1(ind), rateAfterExceedance: n1 ? c[1][1] / n1 : null };
}
const api = { riskReport, staleCheck, conditionalRisk, scaleToCurrentVolatility, varBacktest, tCdf, tTail };
if (typeof module !== "undefined" && module.exports) module.exports = api;
if (typeof globalThis !== "undefined") globalThis.GYOConditionalRisk = api; // engine.js 와 같은 방식: 브라우저에서는 이 이름으로 쓴다
if (typeof require === "function" && require.main === module) {
  const fs = require("node:fs"), d = JSON.parse(fs.readFileSync(process.argv[2], "utf8")), { returns: r, start, window: w, alpha: a } = d, out = { original: [], scaled: [], conditional: [], deltas: {} };
  const orig = (x) => { const s = x.slice().sort((p, q) => p - q), n = a * s.length, k = Math.floor(n), f = n - k; return [-s[Math.ceil(n - 1e-9) - 1], -(s.slice(0, k).reduce((z, y) => z + y, 0) + (f ? s[k] * f : 0)) / n]; };
  for (let t = start; t < r.length; t++) {
    const x = r.slice(t - w, t), c = conditionalRisk(x, a); out.original.push(orig(x)); out.conditional.push([c.varLoss, c.cvarLoss]); out.deltas[c.delta] = (out.deltas[c.delta] || 0) + 1;
    out.scaled.push(c.status === "계산됨" ? orig(scaleToCurrentVolatility(x)) : [null, null]);
  }
  process.stdout.write(JSON.stringify(out) + "\n");
}
})();
