import {
  abilityBookInfoByAbilityHrid,
  EQUIPMENT_SLOT_KEYS,
  groupZoneHrids,
  soloZoneHrids,
  itemDetailIndex,
  LEVEL_KEYS,
} from '../shared/gameDataIndex.js';
import { readJsonStorage, setJsonStorage, removeStorageItem } from './simulatorStorage.js';
import { addIroncowBook, createIroncowDraft, ironcowValidation, normalizeIroncowInput } from './ironcowOptimizer.js';
import { ironcowPools } from './ironcowCandidates.js';
import { validGrowthGoal } from './ironcowGrowth.js';
import { ironcowGrowthItems } from './ironcowSupply.js';

const key = 'mwi.ironcow.plan.v1';
const fields = [
  'goal',
  'scope',
  'zones',
  'minTier',
  'maxTier',
  'quick',
  'top',
  'refine',
  'sampleHours',
  'hours',
  'strict',
  'serial',
  'minKills',
  'minXp',
  'maxDeaths',
  'noManaLoss',
  'maxManaPercent',
  'maxXpLoss',
  'maxDeathIncrease',
  'extraRounds',
  'pairBudget',
  'bookRoute',
  'bookPreference',
  'items',
  'weights',
  'quantity',
  'itemMode',
  'xpSkill',
  'deadline',
];
const settings = (draft) => Object.fromEntries(fields.filter((k) => Object.hasOwn(draft, k)).map((k) => [k, draft[k]]));
const identity = (id, sources) => (sources[id]?.owner ? 'character/' + sources[id].owner : 'slot/' + id);

export function hasIroncowPlan() {
  return readJsonStorage(key).version === 1;
}

export function deleteIroncowPlan() {
  return removeStorageItem(key);
}

// One explicit local preset. Never persist an imported inventory, forecast, or character payload.
export function saveIroncowPlan(draft, sources) {
  const members = draft.memberIds.map((id) => {
    const p = draft.profiles[id];
    return {
      owner: identity(id, sources),
      subject: draft.subject === id,
      batch: p.batch,
      personal: p.personal,
      useTea: p.useTea,
      temporary: p.temporary,
      forbidden: p.forbidden,
      autoSupply: p.autoSupply,
      removeSupply: p.removeSupply,
      gear: p.gear,
      required: p.required,
      loadouts: p.loadouts,
      slots: p.slots,
      triggers: p.triggers,
      pools: p.pools,
      supplies: p.supplies
        .filter((s) => s.seconds > 0)
        .map(({ itemHrid, seconds, inclusive }) => ({ itemHrid, seconds, inclusive })),
    };
  });
  if (!members.length || new Set(members.map((m) => m.owner)).size !== members.length) return 'planMismatch';
  const books = draft.books.map(({ ability, stage, progress }) => ({
    ability,
    stage,
    goals: draft.memberIds.map((id) => progress[id].goal),
  }));
  const growthGoals = draft.growthGoals
    .filter((g) => draft.memberIds.includes(g.id))
    .map(({ kind, key, goal, id }) => ({ kind, key, goal, member: draft.memberIds.indexOf(id) }));
  return setJsonStorage(key, { version: 1, settings: settings(draft), members, books, growthGoals })
    ? 'savedPlan'
    : 'planUnavailable';
}

export function restoreIroncowPlan(players, sources, current) {
  const saved = readJsonStorage(key);
  const invalid = { error: 'planUnavailable' };
  const mismatch = { error: 'planMismatch' };
  if (saved.version !== 1 || !Array.isArray(saved.members) || !Array.isArray(saved.books)) return invalid;
  const draft = createIroncowDraft(players, sources);
  const allowed = (values, list) => Array.isArray(values) && values.every((v) => list.includes(v));
  const s = saved.settings;
  if (
    !s ||
    !['supply', 'items', 'xp', 'books', 'growth'].includes(s.goal) ||
    !['group', 'solo', 'both'].includes(s.scope) ||
    !allowed(s.zones, [...groupZoneHrids, ...soloZoneHrids]) ||
    !Array.isArray(s.items) ||
    !s.items.every((id) => Object.hasOwn(itemDetailIndex, id)) ||
    !s.weights ||
    typeof s.weights !== 'object' ||
    !['net', 'mix'].includes(s.itemMode) ||
    !['', ...LEVEL_KEYS].includes(s.xpSkill) ||
    !Number.isFinite(s.quantity) ||
    s.quantity < 0 ||
    s.quantity > 100
  )
    return invalid;
  Object.assign(draft, settings(s));
  draft.memberIds = [];
  for (const member of saved.members) {
    if (!member) return invalid;
    const matches = players.filter((p) => identity(p.id, sources) === member.owner);
    if (matches.length !== 1 || draft.memberIds.includes(matches[0].id)) return mismatch;
    const player = matches[0];
    const id = player.id;
    draft.memberIds.push(id);
    if (member.subject) draft.subject = id;
    const p = draft.profiles[id];
    if (
      !allowed(member.gear, [...EQUIPMENT_SLOT_KEYS, 'talismans']) ||
      !Array.isArray(member.supplies) ||
      !Array.isArray(member.required) ||
      !Array.isArray(member.loadouts)
    )
      return invalid;
    p.batch = member.batch === true;
    p.personal = member.personal === true && Boolean(sources[id]?.skilling);
    if (!Array.isArray(member.forbidden ?? []) || member.forbidden?.some((k) => !ironcowGrowthItems().has(k)))
      return invalid;
    p.forbidden = member.forbidden ?? [];
    for (const k of ['useTea', 'temporary', 'autoSupply', 'removeSupply']) p[k] = member[k] === true;
    p.gear = member.gear;
    p.loadouts = member.loadouts;
    p.required = member.required;
    for (const kind of Object.keys(ironcowPools)) {
      if (!allowed(member.slots?.[kind], p.slots[kind]) || !allowed(member.pools?.[kind], ironcowPools[kind]))
        return invalid;
      p.slots[kind] = member.slots[kind];
      p.pools[kind] = member.pools[kind];
      p.triggers[kind] = member.triggers?.[kind] === true;
    }
    // Keep edits made since the most recent import. A re-import resets the draft first.
    const manual = current?.profiles[id]?.supplies || [];
    p.supplies = manual.map(({ itemHrid, stock }) => ({ itemHrid, stock, seconds: '', inclusive: false }));
    for (const entry of member.supplies) {
      if (!entry || !ironcowGrowthItems().has(entry.itemHrid)) return invalid;
      const row = p.supplies.find((r) => r.itemHrid === entry.itemHrid);
      const override = { itemHrid: entry.itemHrid, seconds: entry.seconds, inclusive: entry.inclusive === true };
      if (row) Object.assign(row, override);
      else p.supplies.push({ ...override, stock: p.inventory?.[entry.itemHrid] ?? 0 });
    }
  }
  if (!Array.isArray(saved.growthGoals ?? [])) return invalid;
  for (const g of saved.growthGoals ?? []) {
    if (!g || !Number.isInteger(g.member)) return invalid;
    const goal = { kind: g.kind, key: g.key, goal: g.goal, id: draft.memberIds[g.member] };
    // Validate references even for inactive goals. Only the growth page needs a
    // finished numeric target, just as when saving the shared draft.
    if ((g.goal !== '' && !Number.isFinite(g.goal)) || !validGrowthGoal({ ...goal, goal: 1 }, draft.memberIds))
      return invalid;
    draft.growthGoals.push(goal);
  }
  for (const book of saved.books) {
    if (
      !book ||
      !Object.hasOwn(abilityBookInfoByAbilityHrid, book.ability) ||
      !Array.isArray(book.goals) ||
      draft.books.some((b) => b.ability === book.ability)
    )
      return invalid;
    addIroncowBook(draft, players, book.ability);
    const target = draft.books.at(-1);
    target.stage = book.stage;
    const existing = current?.books.find((b) => b.ability === book.ability);
    draft.memberIds.forEach((id, i) => {
      target.progress[id] = { ...(existing?.progress[id] ?? target.progress[id]), goal: book.goals[i] };
    });
  }
  const error = ironcowValidation(normalizeIroncowInput(players, draft, sources));
  return error ? { error } : { draft };
}
