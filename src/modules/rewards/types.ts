// Rewards economy types. Shared by the Next.js app and the backend service.

export type OfferingKey = 'free' | 'course' | 'ebook' | 'book' | 'wb' | 'bubble';
export type AgeBand = 'all' | '6–8' | '8–10' | '10–14' | '15–18';

export interface Offering {
  key: OfferingKey;
  name: string;
  short: string;
  ageBand: AgeBand;
  bg: string;
  ink: string;
  isFree: boolean;
  /** Printed products only earn after the parcel is delivered. */
  requiresDelivery: boolean;
}

/** once = one time per child; per_day = once per local calendar day; per_entity = once per entity (lesson, chapter…). */
export type CapScope = 'once' | 'per_day' | 'per_entity';
export type DataStatus = 'seed' | 'proposed';

export interface RewardRule {
  id: string; // e.g. "course.step"
  offering: OfferingKey;
  eventType: EventType;
  label: string;
  petals: number;
  capScope: CapScope;
  /** Payload field(s) that identify the entity for per_entity caps, joined with ":" (e.g. "lessonId:step"). */
  entityKey: string | null;
  /** How many times this rule can pay out in total (null = unlimited, e.g. daily habits). */
  maxOccurrences: number | null;
  cadenceLabel: string;
  status: DataStatus;
}

export interface BadgeDef {
  id: string;
  offering: OfferingKey;
  name: string;
  howToEarn: string;
  icon: string;
  bg: string;
  ink: string;
  /** Extra petals paid once when the badge is earned. */
  bonusPetals: number;
  /** Counter key in child metrics; earned when metrics[metric] >= goal. */
  metric: string;
  goal: number;
  secretUntilEarned: boolean;
  showToParentDefault: boolean;
  sortOrder: number;
  status: DataStatus;
}

export type ShopCategory = 'decoration' | 'pot' | 'avatar';
export interface ShopItem {
  id: string;
  category: ShopCategory;
  name: string;
  pricePetals: number;
  requiresBadgeId: string | null;
  freeOnSignup: boolean;
  icon: string;
  sortOrder: number;
  status: DataStatus;
}

export interface GardenLevel {
  id: string;
  name: string;
  minLifetimePetals: number;
  sortOrder: number;
}

export type EventType =
  | 'onboarding.seed_planted'
  | 'diary.checkin'
  | 'journal.entry_saved'
  | 'myth.answered'
  | 'calm.session_completed'
  | 'course.step_completed'
  | 'course.lesson_completed'
  | 'course.checkin_passed'
  | 'course.checkin_perfect'
  | 'course.checkin_scored'
  | 'course.school_day_best_path'
  | 'course.world_pauses_complete'
  | 'course.gigi_tapped'
  | 'ebook.chapter_completed'
  | 'ebook.activity_completed'
  | 'ebook.book_completed'
  | 'book.chapter_ticked'
  | 'book.book_completed'
  | 'wb.page_stamped'
  | 'wb.section_completed'
  | 'wb.book_completed'
  | 'bubble.story_read'
  | 'bubble.activity_completed'
  | 'bubble.book_completed'
  | 'seasonal.bloom_challenge_completed';

/** An event sent by the learning apps. `id` is the idempotency key. */
export interface LearningEvent {
  id: string;
  childId: string;
  type: EventType;
  occurredAt: string; // ISO timestamp
  /** Child's local date (YYYY-MM-DD) for per_day caps and streaks. */
  localDate: string;
  payload?: Record<string, string | number | boolean>;
}

/** Entitlements decide which offerings can earn. */
export interface Entitlement {
  offering: OfferingKey;
  status: 'active' | 'awaiting_delivery' | 'revoked';
}

export type LedgerReason = 'rule' | 'badge_bonus' | 'shop_purchase' | 'adjustment' | 'refund_reversal';
export interface LedgerEntry {
  id: string;
  childId: string;
  delta: number; // + earn, - spend
  reason: LedgerReason;
  ruleId?: string;
  badgeId?: string;
  shopItemId?: string;
  eventId?: string;
  offering?: OfferingKey;
  createdAt: string;
}

export interface ChildRewardsState {
  childId: string;
  ageBand: AgeBand;
  entitlements: Entitlement[];
  /** Counters keyed by metric (see METRIC catalogue in engine.ts). */
  metrics: Record<string, number>;
  /** Award keys already paid: "<ruleId>|<capKey>". */
  awards: Set<string>;
  ledger: LedgerEntry[];
  earnedBadges: Record<string, string>; // badgeId -> ISO earned date
  inventory: string[]; // shop item ids
  sharedBadges: string[]; // badges shown to parent
  activeDates: string[]; // local dates with any learning, for streak badges
}

export interface EventResult {
  accepted: boolean;
  reason?: 'duplicate' | 'not_entitled' | 'capped' | 'unknown_event';
  petalsAwarded: number;
  ledger: LedgerEntry[];
  newBadges: string[];
  levelBefore: string;
  levelAfter: string;
  derivedEvents: EventType[];
}

export interface BadgeProgress {
  badge: BadgeDef;
  have: number;
  goal: number;
  earned: boolean;
  earnedAt?: string;
  available: boolean; // offering owned and usable
}

export interface WalletSummary {
  balance: number;
  lifetimeEarned: number;
  spent: number;
  byOffering: Record<OfferingKey, number>;
  level: GardenLevel;
  nextLevel: GardenLevel | null;
  toNextLevel: number;
  levelProgress: number; // 0..1
}
