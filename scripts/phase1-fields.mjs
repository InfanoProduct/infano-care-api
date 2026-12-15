// Run from the API root. This is a source inventory, not verified deployment evidence.
import { readFileSync, writeFileSync } from 'node:fs';
const schema = readFileSync('prisma/schema.prisma', 'utf8');
const groups = [
  ['Account holder', 'Identity and sign-in', 'Account service', 'User Profile UserAvatar'],
  ['Account holder or learner', 'Personalization', 'Onboarding', 'PersonalizationProfile'],
  ['Parent and learner', 'Family link and authority', 'Family onboarding', 'ParentLink ConsentRequest LearnerProfile FamilyAuthority FamilyConsentEvent DeletionJob ChannelSuppression'],
  ['Account holder or learner', 'Cycle and health tracking', 'Tracker', 'CycleProfile CycleLog CycleRecord'],
  ['Account holder or learner', 'Private journal', 'Journal', 'JournalEntry JournalStreak LearnerJournalEntry'],
  ['Account holder or learner', 'Rewards and activities', 'Rewards', 'UserDailyQuest PointsLedger UserBadge UserBadgeProgress UserStreak UserLevel CoinLedger UserInventory UserWeeklyChallenge ArticleBookmark UserMindfulActivity'],
  ['Subscriber', 'Subscription access', 'Subscription operations', 'Subscription'],
  ['Recipient', 'Notification delivery and choices', 'Messaging', 'NotificationPreferences NotificationHistory'],
  ['Participant or expert', 'Consultation or booking', 'Expert services', 'ExpertChatSession ExpertChatMessage ExpertSessionSchedule ExpertCalendarSettings'],
  ['Participant', 'Conversation and safety', 'Chat and safeguarding', 'ChatSession ChatMessage EscalationEvent'],
  ['Participant', 'Community activity and moderation', 'Community', 'CommunityActivityLog CommunityBookmark CommunityPost CommunityReply ModerationLog PostReaction ModerationAppeal BlogComment'],
  ['Participant or mentor', 'Peer support and connections', 'Peer service', 'PeerLineMessage PeerLineSession FriendProfile FriendMatch FriendMessage PeerApplication'],
  ['Buyer or recipient', 'Commerce and fulfilment', 'Shop and finance', 'Order PaidOrderDispatch OrderItem OrderRefundRequest OrderIssueReport GiftCode EtsyOrderClaim'],
  ['Enquirer or subscriber', 'Contact and subscription', 'Enquiries', 'Enquiry NewsletterSubscription'],
  ['Parent learner or attendee', 'Enrollment and scheduling', 'Programs', 'ProgramEnrollment DemoSession CourseEnrollment'],
  ['School contacts or students', 'School operations', 'School portal', 'School SchoolProgramConfig SchoolSession SchoolTeacher SchoolReport SchoolKitDispatch SchoolMediaAsset SchoolBadge SchoolNoticeBoardItem'],
  ['Student', 'School participation', 'School portal', 'SchoolStudent'],
  ['Account holder or contact', 'Emergency assistance', 'Safety', 'TrustedContact SosIncident SosIncidentEvent UserSosPreference'],
  ['Learner', 'Course progress', 'Course', 'LearnerLessonProgress LearnerActivityResult LearnerCheckinAttempt LearnerBadgeAward LearnerPetalLedger'],
  ['Learner', 'Reading progress and activities', 'Reader', 'EbookReaderState EbookBadgeAward'],
  ['Learner', 'Rewards and access', 'Rewards', 'ChildEntitlement LearningEvent ChildMetric ChildMetricEntity RewardAward ChildWallet ChildBadge ChildInventory ChildActiveDay ChildWish'],
  ['Parent customer or staff', 'Support and case management', 'Support', 'ParentConcern SupportTicket SupportMessage SupportTicketEvent SupportDeadlineAlert'],
  ['Author', 'Attribution and credentials', 'Content', 'BlogAuthor'],
  ['Content or possible contributor', 'Catalog and configuration', 'Publishing', 'QuestTemplate Badge SeasonalEvent QuestWeeklyChallenge CommunityCircle CommunityEvent PeerLineTopic WeeklyChallenge BlogCTA BlogCategory BlogPost BlogStats Product DiscountCoupon TrackerInsight TrackerStory TrackerArticle Program ProgramBatch MindfulActivity PeerLineCertificationCourse PeerLineCertificationEpisode JournalPrompt Course CourseChapter CourseLesson CourseActivity CourseCheckin CourseBadge CourseShopItem CourseCopyPool Offering GardenLevel RewardRule RewardBadge ShopItem'],
];
const models = [...schema.matchAll(/^model (\w+) \{([^]*?)^\}/gm)];
const classes = new Map();
for (const [subject, purpose, area, list] of groups) {
  for (const name of list.split(' ')) classes.set(name, { subject, purpose, area });
}
function classify(model, key, type) {
  if (/password|^parentPin$|^pin$|token|signature|secret|credential|^otp$|ciphertext/i.test(key)) return 'Restricted credential or protected value';
  if (/^LearnerProfile$/.test(model) && /^(periodStatus|worries)$/.test(key)) return 'Restricted legacy profile';
  if (/^(Cycle|JournalEntry|LearnerJournal|Chat|ExpertChat|PeerLineMessage|FriendMessage|Sos|Trusted|Escalation|ParentConcern|SupportMessage|LearnerCheckin|EbookReaderState|PersonalizationProfile|DemoSession)/.test(model)) return 'Restricted private record';
  if (/email|phone|address|latitude|longitude|location|postal|pincode|recipient|birth|firstName|lastName|username|displayName/i.test(key)) return 'Contact identity or location';
  if (/^Json/.test(type) || /note|description|content|message|answer|comment|attachment|avatar|audio|video|photo|url|payload/i.test(key)) return 'Inspect text media or nested fields';
  if (/consent|optIn|accepted|privacy|sharedWith|notify|whatsapp/i.test(key)) return 'Consent or preference';
  if (classes.get(model).area === 'Publishing') return 'Catalog candidate - verify attribution';
  if (/^id$|Id$|^name$|^slug$/i.test(key)) return 'Identifier or reference';
  if (/price|payment|tax|amount|discount|total|invoice|currency|refund/i.test(key)) return 'Financial';
  return 'Linked operational data';
}
const rows = [['Model','Field','Type','Classification','Likely subject','Likely purpose','Code area','Store','Basis','Region','Access','Processor','Retention','Verification']];
for (const [,model,body] of models) {
  if (!classes.has(model)) throw Error('Review missing model ' + model);
  const {subject,purpose,area} = classes.get(model);
  for (const [,field,type] of body.matchAll(/^[ \t]+(\w+)[ \t]+([\w\[\]?]+)/gm)) {
    if (classes.has(type.replace(/[?\[\]]/g,''))) continue;
    rows.push([model,field,type,classify(model,field,type),subject,purpose,area,'PostgreSQL','Unverified','Unverified','Unverified','Unverified','Unverified','Review required']);
  }
}
writeFileSync('docs/privacy-fields.csv',rows.map(row=>row.join(',')).join('\n')+'\n');
console.log(models.length, 'models and', rows.length - 1, 'fields');
