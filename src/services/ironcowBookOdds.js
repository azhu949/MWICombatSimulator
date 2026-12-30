import { gamma } from '../vendor/jstatSubset.js';

// Conditional on arriving at this leg with the forecast inventory. Each positive
// player/book rate is an independent, stationary stream of single-book drops.
function enoughBooks(count, expected) {
  if (count <= 0) return 1;
  if (!(expected > 0)) return 0;
  // Gamma waiting time for the nth event. Bound work for very high target levels
  // (our local gamma implementation iterates in proportion to the shape).
  if (count <= 500) return Math.min(1, Math.max(0, gamma.cdf(expected, count, 1)));
  const z = (Math.cbrt(expected / count) - 1 + 1 / (9 * count)) * 3 * Math.sqrt(count);
  if (Math.abs(z) >= 9) return z > 0 ? 1 : 0;
  return 0.5 + Math.sign(z) * 0.5 * gamma.cdf((z * z) / 2, 0.5, 1);
}

export function bookCompletionChance(targets, hours) {
  return targets.reduce((p, t) => p * enoughBooks(t.count, t.rate * hours), 1);
}

function percentileTime(chance, high, percentile) {
  let low = 0;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (chance(mid) < percentile / 100) low = mid;
    else high = mid;
  }
  return high;
}

// A fixed timetable gives each target all the drops up to its stage boundary,
// including earlier maps. Multiplying conditional leg odds would instead treat
// unfinished, fractional forecast inventory as already collected.
export function estimateBookRoute(ledger, legs) {
  const targets = [];
  for (const entry of ledger) {
    if (!entry.goal) continue;
    const shortfall = entry.requiredStock - entry.initialStock;
    const expected = legs.reduce((sum, leg) => {
      // An unfinished automatic target has no switch point yet. Count the entire partial route.
      if (entry.stage != null && leg.stage > entry.stage) return sum;
      const member = leg.members.find((m) => m.id === entry.id);
      return sum + (member?.drops[entry.item] || 0);
    }, 0);
    const count = Math.max(0, shortfall);
    const chance = enoughBooks(count, expected);
    // E[(X-k)+] = lambda P(X>=k) - k P(X>=k+1).
    const extra = Math.max(0, -shortfall) + Math.max(0, expected * chance - count * enoughBooks(count + 1, expected));
    targets.push({ id: entry.id, ability: entry.ability, count, expected, chance, extra });
  }
  return { targets, chance: targets.reduce((p, t) => p * t.chance, 1) };
}

export function bookLegTargets(leg) {
  const targets = [];
  for (const need of leg.needs) {
    const member = leg.sample.members.find((m) => m.id === need.id);
    const rate = member?.drops[need.item] / leg.sample.hours;
    const count = Math.ceil(need.amount - 1e-8);
    // Only direct sources on this map appear under its switch condition.
    if (rate > 0 && count > 0) targets.push({ id: need.id, ability: need.ability, rate, count });
  }
  return targets;
}

export function steadyBookHours(targets) {
  const high = Math.max(...targets.map((t) => t.count / t.rate)) * 32;
  return percentileTime((h) => bookCompletionChance(targets, h), high, 90);
}

export function estimateBookLeg(leg) {
  const targets = bookLegTargets(leg);
  if (!targets.length) return null;
  const chance = (hours) => bookCompletionChance(targets, hours);
  const slowest = targets.reduce((a, b) => (a.count / a.rate >= b.count / b.rate ? a : b));
  const base = slowest.count / slowest.rate;
  let upper = base;
  while (chance(upper) < 1 - 1e-9 && upper < base * 128) upper *= 2;
  const quantiles = {};
  for (const percentile of [50, 80, 90, 95]) {
    quantiles[percentile] = percentileTime(chance, upper, percentile);
  }

  // E[max T] = integral of the joint survival curve. Adaptive subdivision also
  // resolves near-step transitions for character levels requiring millions of books.
  function integrate(a, b, fa, fb, depth) {
    const mid = (a + b) / 2;
    const fm = 1 - chance(mid);
    const area = ((fa + 4 * fm + fb) * (b - a)) / 6;
    if (depth === 0 || (fa - fb) * (b - a) < base * 1e-5) return area;
    return integrate(a, mid, fa, fm, depth - 1) + integrate(mid, b, fm, fb, depth - 1);
  }
  const mean = targets.length === 1 ? base : integrate(0, upper, 1, 1 - chance(upper), 22);
  const bottlenecks = targets.filter((t) => Math.abs(t.count / t.rate - base) <= base * 1e-8);
  return { targets, slowest, bottlenecks, mean, quantiles, chance: chance(leg.hours) };
}
