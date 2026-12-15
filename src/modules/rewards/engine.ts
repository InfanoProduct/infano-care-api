// Rewards engine: pure functions over ChildRewardsState.
// The same code runs in the browser (demo) and on the server (backend/src/service.ts).
import { BADGES, GARDEN_LEVELS, OFFERINGS, REWARD_RULES, SHOP_ITEMS } from './data.js';
import type {
  BadgeProgress, ChildRewardsState, EventResult, EventType, LearningEvent, LedgerEntry, OfferingKey, ShopItem, WalletSummary,
} from './types.js';

/** Course check-in pass mark out of 10. [CONFIRM with the course team] */
export const CHECKIN_PASS_MARK = 7;
export const COURSE_STEPS = ['watch', 'play', 'discover', 'reflect'] as const;
export const EBOOK_CHAPTERS = 9;
export const EBOOK_ACTIVITIES = 36;
export const EBOOK_RED_DOT_CHAPTERS = [5, 6, 7];
export const BOOK_CHAPTERS = 9;
export const WB_PAGES_PER_SECTION = 18;
export const WB_SECTIONS = 5;
export const BUBBLE_STORIES = 6;
export const BUBBLE_ACTIVITIES = 12;

/** Which offering an event belongs to (gates earning by entitlement). */
export const EVENT_OFFERING: Record<EventType, OfferingKey> = {
  'onboarding.seed_planted': 'free', 'diary.checkin': 'free', 'journal.entry_saved': 'free', 'myth.answered': 'free',
  'calm.session_completed': 'free', 'seasonal.bloom_challenge_completed': 'free',
  'course.step_completed': 'course', 'course.lesson_completed': 'course', 'course.checkin_passed': 'course',
  'course.checkin_perfect': 'course', 'course.checkin_scored': 'course', 'course.school_day_best_path': 'course',
  'course.world_pauses_complete': 'course', 'course.gigi_tapped': 'course',
  'ebook.chapter_completed': 'ebook', 'ebook.activity_completed': 'ebook', 'ebook.book_completed': 'ebook',
  'book.chapter_ticked': 'book', 'book.book_completed': 'book',
  'wb.page_stamped': 'wb', 'wb.section_completed': 'wb', 'wb.book_completed': 'wb',
  'bubble.story_read': 'bubble', 'bubble.activity_completed': 'bubble', 'bubble.book_completed': 'bubble',
};

export function emptyState(childId: string, ageBand: ChildRewardsState['ageBand'] = '10–14'): ChildRewardsState {
  return {
    childId, ageBand, entitlements: [], metrics: {}, awards: new Set(), ledger: [], earnedBadges: {},
    inventory: SHOP_ITEMS.filter((i) => i.freeOnSignup).map((i) => i.id), sharedBadges: [], activeDates: [],
  };
}

export function canEarn(state: ChildRewardsState, offering: OfferingKey): boolean {
  if (offering === 'free') return true;
  return state.entitlements.some((e) => e.offering === offering && e.status === 'active');
}

const inc = (s: ChildRewardsState, k: string, by = 1) => { s.metrics[k] = (s.metrics[k] || 0) + by; };
const setMax = (s: ChildRewardsState, k: string, v: number) => { s.metrics[k] = Math.max(s.metrics[k] || 0, v); };
/** Count something once per entity. Returns true the first time. */
function distinct(s: ChildRewardsState, metric: string, entity: string | number, by = 1): boolean {
  const key = 'm|' + metric + '|' + entity;
  if (s.awards.has(key)) return false;
  s.awards.add(key); inc(s, metric, by); return true;
}
const num = (e: LearningEvent, k: string) => Number(e.payload?.[k]);
const str = (e: LearningEvent, k: string) => String(e.payload?.[k] ?? '');

/** Updates counters for an event and returns follow-up events the engine derives itself. */
function applyMetrics(s: ChildRewardsState, e: LearningEvent): EventType[] {
  const derived: EventType[] = [];
  switch (e.type) {
    case 'onboarding.seed_planted': setMax(s, 'onboarding.seeds_planted', 1); break;
    case 'diary.checkin': distinct(s, 'diary.checkin_days', e.localDate); break;
    case 'journal.entry_saved': inc(s, 'journal.entries'); break;
    case 'myth.answered': if (e.payload?.correct !== false) inc(s, 'myths.correct'); break;
    case 'calm.session_completed': inc(s, 'calm.sessions'); break;
    case 'seasonal.bloom_challenge_completed': setMax(s, 'seasonal.bloom_challenge_done', 1); break;
    case 'course.step_completed': {
      const lesson = str(e, 'lessonId');
      if (distinct(s, 'course.steps_completed', lesson + ':' + str(e, 'step'))) inc(s, 'course.steps:' + lesson);
      if ((s.metrics['course.steps:' + lesson] || 0) >= COURSE_STEPS.length) derived.push('course.lesson_completed');
      break;
    }
    case 'course.lesson_completed': distinct(s, 'course.lessons_completed', str(e, 'lessonId')); break;
    case 'course.checkin_scored': {
      const score = num(e, 'score');
      setMax(s, 'course.best_checkin_score', score);
      if (score >= CHECKIN_PASS_MARK) derived.push('course.checkin_passed');
      if (score >= 10) derived.push('course.checkin_perfect');
      break;
    }
    case 'course.checkin_passed': setMax(s, 'course.checkin_passed:' + str(e, 'worldId'), 1); break;
    case 'course.checkin_perfect': break;
    case 'course.school_day_best_path': setMax(s, 'course.school_day_best_path', 1); break;
    case 'course.world_pauses_complete': setMax(s, 'course.world_pauses_complete', 1); break;
    case 'course.gigi_tapped': inc(s, 'course.gigi_taps'); break;
    case 'ebook.chapter_completed': {
      const ch = num(e, 'chapter');
      if (distinct(s, 'ebook.chapters_completed', ch)) {
        s.metrics['ebook.chapter_completed:' + ch] = 1; inc(s, 'ebook.units_done');
        if (EBOOK_RED_DOT_CHAPTERS.includes(ch)) inc(s, 'ebook.red_dot_chapters');
      }
      break;
    }
    case 'ebook.activity_completed': if (distinct(s, 'ebook.activities_completed', str(e, 'activityId'))) inc(s, 'ebook.units_done'); break;
    case 'ebook.book_completed': break;
    case 'book.chapter_ticked': distinct(s, 'book.chapters_ticked', num(e, 'chapter')); break;
    case 'book.book_completed': break;
    case 'wb.page_stamped': {
      const page = num(e, 'page'), section = Math.ceil(page / WB_PAGES_PER_SECTION);
      if (distinct(s, 'wb.pages_stamped', page)) inc(s, 'wb.pages_in_section:' + section);
      if ((s.metrics['wb.pages_in_section:' + section] || 0) >= WB_PAGES_PER_SECTION) derived.push('wb.section_completed');
      break;
    }
    case 'wb.section_completed': distinct(s, 'wb.sections_completed', e.payload?.section !== undefined ? num(e, 'section') : Math.ceil(num(e, 'page') / WB_PAGES_PER_SECTION)); break;
    case 'wb.book_completed': break;
    case 'bubble.story_read': {
      const st = num(e, 'story');
      if (distinct(s, 'bubble.stories_read', st)) { s.metrics['bubble.story_read:' + st] = 1; inc(s, 'bubble.units_done'); }
      break;
    }
    case 'bubble.activity_completed': if (distinct(s, 'bubble.activities_completed', str(e, 'activityId'))) inc(s, 'bubble.units_done'); break;
    case 'bubble.book_completed': break;
  }
  // whole-book completions
  if (e.type.startsWith('ebook.') && e.type !== 'ebook.book_completed' && (s.metrics['ebook.chapters_completed'] || 0) >= EBOOK_CHAPTERS && (s.metrics['ebook.activities_completed'] || 0) >= EBOOK_ACTIVITIES) derived.push('ebook.book_completed');
  if (e.type === 'book.chapter_ticked' && (s.metrics['book.chapters_ticked'] || 0) >= BOOK_CHAPTERS) derived.push('book.book_completed');
  if (e.type === 'wb.section_completed' && (s.metrics['wb.sections_completed'] || 0) >= WB_SECTIONS) derived.push('wb.book_completed');
  if (e.type.startsWith('bubble.') && e.type !== 'bubble.book_completed' && (s.metrics['bubble.stories_read'] || 0) >= BUBBLE_STORIES && (s.metrics['bubble.activities_completed'] || 0) >= BUBBLE_ACTIVITIES) derived.push('bubble.book_completed');
  // learning streak (any event except passive taps)
  if (e.type !== 'course.gigi_tapped' && !s.activeDates.includes(e.localDate)) s.activeDates.push(e.localDate);
  const end = new Date(e.localDate + 'T00:00:00Z').getTime();
  s.metrics['learning.active_days_7d'] = Math.max(s.metrics['learning.active_days_7d'] || 0,
    s.activeDates.filter((d) => { const t = new Date(d + 'T00:00:00Z').getTime(); return t <= end && end - t < 7 * 864e5; }).length);
  return derived;
}

function capKey(ruleId: string, scope: string, entityKey: string | null, e: LearningEvent): string {
  if (scope === 'once') return ruleId + '|once';
  if (scope === 'per_day') return ruleId + '|' + e.localDate;
  const ent = (entityKey || '').split(':').map((k) => String(e.payload?.[k] ?? '')).join(':');
  return ruleId + '|' + ent;
}

export function levelFor(lifetime: number) {
  let lv = GARDEN_LEVELS[0]!;
  for (const l of GARDEN_LEVELS) if (lifetime >= l.minLifetimePetals) lv = l;
  return lv;
}
export const lifetimeEarned = (s: ChildRewardsState) => s.ledger.reduce((a, l) => a + (l.delta > 0 ? l.delta : 0), 0);
export const balanceOf = (s: ChildRewardsState) => s.ledger.reduce((a, l) => a + l.delta, 0);

let seq = 0;
/** UUID v4 where available (matches petal_ledger.id UUID); fallback for old runtimes. */
const newId = (p: string) => (globalThis.crypto && 'randomUUID' in globalThis.crypto ? globalThis.crypto.randomUUID() : p + '_' + Date.now().toString(36) + '_' + (seq++).toString(36));

/** Evaluate badges after counters change; pays bonus petals. */
function evaluateBadges(s: ChildRewardsState, now: string, out: LedgerEntry[]): string[] {
  const got: string[] = [];
  for (const b of BADGES) {
    if (b.metric === 'diary.checkin_days' || b.metric === 'journal.entries') continue;
    if (s.earnedBadges[b.id] || !canEarn(s, b.offering)) continue;
    if ((s.metrics[b.metric] || 0) >= b.goal) {
      s.earnedBadges[b.id] = now; got.push(b.id);
      if (b.bonusPetals) {
        const l: LedgerEntry = { id: newId('led'), childId: s.childId, delta: b.bonusPetals, reason: 'badge_bonus', badgeId: b.id, offering: b.offering, createdAt: now };
        s.ledger.push(l); out.push(l);
      }
    }
  }
  return got;
}

/**
 * Process one learning event. Mutates `state` and returns what changed.
 * Server: run inside one DB transaction (see backend/src/service.ts).
 */
export function processEvent(state: ChildRewardsState, e: LearningEvent): EventResult {
  const before = levelFor(lifetimeEarned(state)).name;
  const base: EventResult = { accepted: false, petalsAwarded: 0, ledger: [], newBadges: [], levelBefore: before, levelAfter: before, derivedEvents: [] };
  if (state.awards.has('evt|' + e.id)) return { ...base, reason: 'duplicate' };
  const offering = EVENT_OFFERING[e.type];
  if (!offering) return { ...base, reason: 'unknown_event' };
  if (!canEarn(state, offering)) return { ...base, reason: 'not_entitled' };
  state.awards.add('evt|' + e.id);

  const queue: LearningEvent[] = [e];
  const out: LedgerEntry[] = [];
  const derivedAll: EventType[] = [];
  let paidAnything = false;
  while (queue.length) {
    const ev = queue.shift()!;
    const derived = applyMetrics(state, ev);
    for (const r of REWARD_RULES.filter((x) => x.eventType === ev.type)) {
      const key = capKey(r.id, r.capScope, r.entityKey, ev);
      if (state.awards.has(key)) continue;
      state.awards.add(key);
      const l: LedgerEntry = { id: newId('led'), childId: state.childId, delta: r.petals, reason: 'rule', ruleId: r.id, eventId: e.id, offering: r.offering, createdAt: e.occurredAt };
      state.ledger.push(l); out.push(l); paidAnything = true;
    }
    for (const d of derived) {
      derivedAll.push(d);
      const extra: Record<string, number> = d === 'wb.section_completed' && ev.payload?.page ? { section: Math.ceil(Number(ev.payload.page) / WB_PAGES_PER_SECTION) } : {};
      queue.push({ ...ev, id: ev.id + '>' + d, type: d, payload: { ...(ev.payload || {}), ...extra } });
    }
  }
  const newBadges = evaluateBadges(state, e.occurredAt, out);
  const after = levelFor(lifetimeEarned(state)).name;
  return {
    accepted: true, reason: paidAnything || newBadges.length ? undefined : 'capped',
    petalsAwarded: out.reduce((a, l) => a + l.delta, 0), ledger: out, newBadges, levelBefore: before, levelAfter: after, derivedEvents: derivedAll,
  };
}

export function walletSummary(s: ChildRewardsState): WalletSummary {
  const lifetime = lifetimeEarned(s), level = levelFor(lifetime);
  const idx = GARDEN_LEVELS.findIndex((l) => l.id === level.id), next = GARDEN_LEVELS[idx + 1] || null;
  const byOffering = Object.fromEntries(OFFERINGS.map((o) => [o.key, 0])) as Record<OfferingKey, number>;
  for (const l of s.ledger) if (l.delta > 0 && l.offering) byOffering[l.offering] += l.delta;
  return {
    balance: balanceOf(s), lifetimeEarned: lifetime, spent: -s.ledger.filter((l) => l.delta < 0).reduce((a, l) => a + l.delta, 0), byOffering, level, nextLevel: next,
    toNextLevel: next ? next.minLifetimePetals - lifetime : 0,
    levelProgress: next ? (lifetime - level.minLifetimePetals) / (next.minLifetimePetals - level.minLifetimePetals) : 1,
  };
}

export function badgeProgress(s: ChildRewardsState): BadgeProgress[] {
  return BADGES.filter((b) => s.earnedBadges[b.id] || (b.metric !== 'diary.checkin_days' && b.metric !== 'journal.entries')).map((b) => ({
    badge: b, goal: b.goal, have: Math.min(b.goal, s.metrics[b.metric] || 0), earned: !!s.earnedBadges[b.id], earnedAt: s.earnedBadges[b.id], available: canEarn(s, b.offering),
  }));
}

/** Max petals an offering can pay out in total (rules with a cap + badge bonuses). */
export function maxPetals(offering: OfferingKey): number {
  return REWARD_RULES.filter((r) => r.offering === offering && r.maxOccurrences).reduce((a, r) => a + r.petals * (r.maxOccurrences || 0), 0)
    + BADGES.filter((b) => b.offering === offering).reduce((a, b) => a + b.bonusPetals, 0);
}

export type ShopStatus = 'owned' | 'locked' | 'affordable' | 'short';
export function shopStatus(s: ChildRewardsState, item: ShopItem): { status: ShopStatus; short: number; lockBadgeId: string | null } {
  if (s.inventory.includes(item.id)) return { status: 'owned', short: 0, lockBadgeId: null };
  if (item.requiresBadgeId && !s.earnedBadges[item.requiresBadgeId]) return { status: 'locked', short: 0, lockBadgeId: item.requiresBadgeId };
  const bal = balanceOf(s);
  return bal >= item.pricePetals ? { status: 'affordable', short: 0, lockBadgeId: null } : { status: 'short', short: item.pricePetals - bal, lockBadgeId: null };
}

export type PurchaseError = 'unknown_item' | 'already_owned' | 'badge_required' | 'insufficient_petals';
/** Spend petals on a shop item. Server: one transaction with a row lock on the child's wallet. */
export function purchase(s: ChildRewardsState, itemId: string, now = new Date().toISOString()): { ok: true; entry: LedgerEntry } | { ok: false; error: PurchaseError } {
  const item = SHOP_ITEMS.find((i) => i.id === itemId);
  if (!item) return { ok: false, error: 'unknown_item' };
  const st = shopStatus(s, item);
  if (st.status === 'owned') return { ok: false, error: 'already_owned' };
  if (st.status === 'locked') return { ok: false, error: 'badge_required' };
  if (st.status === 'short') return { ok: false, error: 'insufficient_petals' };
  const entry: LedgerEntry = { id: newId('led'), childId: s.childId, delta: -item.pricePetals, reason: 'shop_purchase', shopItemId: item.id, createdAt: now };
  s.ledger.push(entry); s.inventory.push(item.id);
  return { ok: true, entry };
}

/** Flowers in her garden: one per finished lesson, chapter, ticked chapter or story, plus the seed. */
export function gardenFlowers(s: ChildRewardsState): number {
  const m = s.metrics;
  return (m['onboarding.seeds_planted'] || 0) + (m['course.lessons_completed'] || 0) + (m['ebook.chapters_completed'] || 0) + (m['book.chapters_ticked'] || 0) + (m['bubble.stories_read'] || 0);
}

