import { sendEmail } from "../../common/services/email.service.js";
import { compileEmailTemplate } from "../../common/services/template.service.js";

export interface EmailTestScenario {
  id: string;
  code: string;
  name: string;
  category: "Orders" | "Auth & Safety" | "Course" | "Marketing" | "Support";
  template: string;
  subject: string;
  preheaderText: string;
  data: Record<string, any>;
}

export const EMAIL_TEST_SCENARIOS: EmailTestScenario[] = [
  {
    id: "order-placed-physical",
    code: "E06",
    name: "Order Confirmed (Physical Books)",
    category: "Orders",
    template: "enhanced/order-placed",
    subject: "[TEST] Order confirmed: INF-20261222",
    preheaderText: "Arrives in 6–7 days. Cancel any time before dispatch.",
    data: {
      parent_name: "Umesh",
      order_id: "INF-20261222",
      order_date: "22 December 2026",
      has_physical_items: true,
      has_discount: true,
      discount: "₹49",
      is_free_delivery: true,
      delivery_charge: "₹0",
      isCOD: false,
      payment_method: "Razorpay",
      subtotal: "₹848",
      total: "₹799",
      view_order_url: "https://infano.care/dashboard/orders",
      shipping_address: {
        name: "Umesh Tandon",
        full_address: "42, 4th Cross, Koramangala, Bengaluru, Karnataka 560034",
      },
      order_items: [
        { title: "The Awkward Age Book (Paperback)", quantity: 1, unit_price: "₹499", price: "₹499", image_url: "https://infano.care/all-products-template/img/cover-aa.webp" },
        { title: "The Awkward Age Workbook (Paperback)", quantity: 1, unit_price: "₹349", price: "₹349", image_url: "https://infano.care/Products/workbook.png" },
      ],
    },
  },
  {
    id: "order-placed-digital",
    code: "E05",
    name: "Order Confirmed (Digital Only)",
    category: "Orders",
    template: "enhanced/order-placed",
    subject: "[TEST] You're all set: INF-20261223",
    preheaderText: "Kavya can start tonight. Instant lifetime access.",
    data: {
      parent_name: "Umesh",
      order_id: "INF-20261223",
      order_date: "22 December 2026",
      has_physical_items: false,
      has_discount: false,
      is_free_delivery: true,
      isCOD: false,
      payment_method: "Razorpay",
      subtotal: "₹499",
      total: "₹499",
      view_order_url: "https://infano.care/dashboard/courses",
      order_items: [
        { title: "Girlhood: HerNext (Foundation)", quantity: 1, unit_price: "₹499", price: "₹499", image_url: "https://infano.care/all-products-template/img/hernext-course.png" },
      ],
    },
  },
  {
    id: "order-shipped",
    code: "E15",
    name: "Order Shipped",
    category: "Orders",
    template: "enhanced/order-shipped",
    subject: "[TEST] Your order INF-20261222 has shipped!",
    preheaderText: "Track your package on its way to you.",
    data: {
      parent_name: "Umesh",
      order_id: "INF-20261222",
      courier_name: "Delhivery Express",
      tracking_id: "DLV9876543210IN",
      tracking_url: "https://infano.care/dashboard/orders",
      shipping_address: {
        name: "Umesh Tandon",
        full_address: "42, 4th Cross, Koramangala, Bengaluru, Karnataka 560034",
      },
      order_items: [
        { title: "The Awkward Age Book (Paperback)", quantity: 1, image_url: "https://infano.care/all-products-template/img/cover-aa.webp" },
        { title: "The Awkward Age Workbook (Paperback)", quantity: 1, image_url: "https://infano.care/Products/workbook.png" },
      ],
    },
  },
  {
    id: "order-delivered",
    code: "E16",
    name: "Order Delivered",
    category: "Orders",
    template: "enhanced/order-delivered",
    subject: "[TEST] Your order INF-20261222 has arrived!",
    preheaderText: "We hope she loves it.",
    data: {
      parent_name: "Umesh",
      order_id: "INF-20261222",
      explore_url: "https://infano.care/all-products",
      order_items: [
        { title: "The Awkward Age Book (Paperback)", quantity: 1, image_url: "https://infano.care/all-products-template/img/cover-aa.webp" },
        { title: "The Awkward Age Workbook (Paperback)", quantity: 1, image_url: "https://infano.care/Products/workbook.png" },
      ],
    },
  },
  {
    id: "auth-otp",
    code: "E08",
    name: "Sign-in OTP Code",
    category: "Auth & Safety",
    template: "auth-otp",
    subject: "[TEST] 482913 is your Infano.Care login code",
    preheaderText: "It works for 10 minutes. Never share it.",
    data: {
      otp: "482 913",
    },
  },
  {
    id: "consent-request",
    code: "AUTH",
    name: "Parent Consent Request",
    category: "Auth & Safety",
    template: "consent-request",
    subject: "[TEST] Please confirm Kavya's space on Infano",
    preheaderText: "One quick tap keeps her account safe and compliant.",
    data: {
      display_name: "Kavya",
      approval_url: "https://infano.care/dashboard",
      privacy_url: "https://infano.care/legal",
    },
  },
  {
    id: "crisis-alert",
    code: "SAFE",
    name: "Safety / Crisis Alert",
    category: "Auth & Safety",
    template: "crisis-alert",
    subject: "[TEST] Safety Alert: Please check in with Kavya",
    preheaderText: "An alert was raised in her space.",
    data: {
      teen_name: "Kavya",
      source_label: "Trusted Help Check-in",
    },
  },
  {
    id: "support-ticket",
    code: "SUP",
    name: "Support Desk Ticket Update",
    category: "Support",
    template: "support-ticket",
    subject: "[TEST] We got your message · TKT-2026-0142",
    preheaderText: "Our team is looking into your request.",
    data: {
      customer_name: "Umesh",
      ticket_code: "TKT-2026-0142",
      intro_text: "Thank you for reaching out about order INF-20261222. We have received your message and assigned it to our care team.",
      extra_body: "Estimated reply time: within 4 business hours.",
    },
  },
  {
    id: "session-scheduled",
    code: "EXP",
    name: "Expert Session Scheduled",
    category: "Support",
    template: "session-scheduled",
    subject: "[TEST] Your expert session is confirmed",
    preheaderText: "Date, time, and join link inside.",
    data: {
      is_rescheduled: false,
      recipient_name: "Umesh",
      session_title: "1:1 Parent Guidance Consultation",
      expert_name: "Dr. Meera Iyer",
      formatted_date: "26 December 2026",
      formatted_time: "6:00 PM IST",
      meet_link: "https://meet.google.com/abc-defg-hij",
    },
  },
  {
    id: "cart-saved",
    code: "E01",
    name: "Cart Saved Reminder",
    category: "Marketing",
    template: "cart-saved",
    subject: "[TEST] Your Infano cart is saved",
    preheaderText: "Pick up where you left off. Nothing is charged until you pay.",
    data: {
      parent_name: "Umesh",
      cart_total: "₹799",
      cart_link: "https://infano.care/checkout",
      unsubscribe_url: "https://infano.care/unsubscribe",
      cart_items: [
        { title: "Paperback Reader Bundle", quantity: 1, price: "₹799", image_url: "https://infano.care/Products/book+workbook.png" },
      ],
    },
  },
  {
    id: "cart-faq",
    code: "E02",
    name: "Three Questions Parents Ask",
    category: "Marketing",
    template: "cart-faq",
    subject: "[TEST] Three things parents ask before ordering",
    preheaderText: "Is she ready? Who wrote it? What if it isn't right?",
    data: {
      parent_name: "Umesh",
      cart_link: "https://infano.care/all-products",
      unsubscribe_url: "https://infano.care/unsubscribe",
    },
  },
  {
    id: "weekly-progress",
    code: "E11",
    name: "Weekly Sunday Progress Note",
    category: "Course",
    template: "weekly-progress",
    subject: "[TEST] Kavya's week: 7 of 15 lessons done",
    preheaderText: "A gentle snapshot of her progress and this week's Talk Tonight question.",
    data: {
      parent_name: "Umesh",
      child_name: "Kavya",
      units_done: 7,
      units_total: 15,
      progress_pct: 47,
      next_lesson_label: "3.1 Understanding discomfort",
      talk_question: "Have you ever had cramps on a school day? What helped?",
      talk_hint: "Share one story of your own first. It makes it safe for her to share.",
      progress_link: "https://infano.care/dashboard/progress",
    },
  },
  {
    id: "halfway-milestone",
    code: "E12",
    name: "Halfway Milestone",
    category: "Course",
    template: "halfway-milestone",
    subject: "[TEST] Kavya is halfway through GirlHood: HerNext!",
    preheaderText: "8 of 15 lessons done. Preview upcoming lessons anytime.",
    data: {
      parent_name: "Umesh",
      child_name: "Kavya",
      course_title: "GirlHood: HerNext",
      units_done: 8,
      units_total: 15,
      progress_pct: 53,
      dashboard_link: "https://infano.care/dashboard/courses",
    },
  },
  {
    id: "certificate-earned",
    code: "E13",
    name: "Finished + Certificate Earned",
    category: "Course",
    template: "certificate-earned",
    subject: "[TEST] Kavya finished GirlHood: HerNext!",
    preheaderText: "Her Certificate of Confidence is ready to download and share.",
    data: {
      child_name: "Kavya",
      recipient_name: "Kavya Tandon",
      course_title: "GirlHood: HerNext",
      certificate_code: "INF-CERT-2026-A1B2C3",
      certificate_link: "https://infano.care/dashboard/courses/certificate",
      verify_link: "https://infano.care/verify/INF-CERT-2026-A1B2C3",
    },
  },
];

export async function renderTestEmailHtml(scenarioId: string) {
  const scenario = EMAIL_TEST_SCENARIOS.find((s) => s.id === scenarioId);
  if (!scenario) {
    throw new Error(`Unknown email scenario: ${scenarioId}`);
  }
  const html = await compileEmailTemplate(scenario.template, {
    ...scenario.data,
    subject: scenario.subject,
    preheaderText: scenario.preheaderText,
  });
  return { scenario, html };
}

export async function sendTestEmailScenario(scenarioId: string, toEmail: string) {
  const { scenario, html } = await renderTestEmailHtml(scenarioId);
  const res = await sendEmail(toEmail, scenario.subject, html);
  return {
    success: true,
    scenarioId: scenario.id,
    subject: scenario.subject,
    to: toEmail,
    result: res,
  };
}
