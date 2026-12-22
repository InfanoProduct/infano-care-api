import { EmailProvider } from "../../modules/notifications/providers/email.provider.js";

export const sendEmail = async (to: string, subject: string, html: string, text?: string) => {
  const result = await EmailProvider.send({ to, subject, html, text });
  if (result.skipped) {
    return;
  }
  if (!result.success) {
    throw new Error(result.error || "Failed to send email via SMTP");
  }
  return { messageId: result.providerMessageId };
};

import { compileEmailTemplate } from './template.service.js';

export const sendGigiBookOrderPlacedEmail = async (to: string, data: {
  parent_name: string;
  order_id: string;
  order_date: string;
  shipping_address: { name: string; full_address: string; };
  payment_method: string;
  order_items: { title: string; quantity: number; price: string; unit_price?: string; image_url?: string }[];
  subtotal: string;
  discount?: string;
  has_discount?: boolean;
  total: string;
  delivery_charge: string;
  has_delivery_charge?: boolean;
  is_free_delivery?: boolean;
  track_order_url: string;
  view_order_url?: string;
}) => {
  const subject = `Order #${data.order_id} - Order Confirmed! 🌸`;
  const preheaderText = "Order confirmed. Here's what happens next.";

  const isCOD = data.payment_method === 'COD' || data.payment_method === 'Cash on Delivery' || data.payment_method.toLowerCase().includes('cash on delivery');
  const total = data.total;

  const html = await compileEmailTemplate('order-placed', { 
    ...data, 
    isCOD, 
    total, 
    subject, 
    preheaderText 
  });
  return sendEmail(to, subject, html);
};

export const sendGigiBookOrderShippedEmail = async (to: string, data: {
  parent_name: string;
  order_id: string;
  courier_name: string;
  tracking_id: string;
  delivery_date: string;
  shipping_address: { name: string; full_address: string; };
  order_items: { title: string; quantity: number; image_url?: string }[];
  track_order_url: string;
  tracking_url: string;
}) => {
  const subject = `Order #${data.order_id} - Your Infano Care order has been shipped! 📦`;
  const preheaderText = 'Track your package in real-time.';
  const html = await compileEmailTemplate('order-shipped', { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendGigiBookOrderDeliveredEmail = async (to: string, data: {
  parent_name: string;
  order_id: string;
  delivery_date: string;
  order_items: { title: string; quantity: number; image_url?: string }[];
  view_order_url: string;
  explore_url: string;
}) => {
  const subject = `Order #${data.order_id} - Delivered 📦`;
  const preheaderText = 'Your order has been successfully delivered.';
  const html = await compileEmailTemplate('order-delivered', { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendDemoSessionBookedEmail = async (to: string, data: {
  parent_name: string;
  phone: string;
  email?: string;
  slot_date: string;
  slot_time: string;
  comment?: string;
  amount?: number | string;
  payment_id?: string;
  programs?: { title: string; duration: string; thumbnailUrl?: string }[];
}) => {
  const subject = `Your Demo Session at Infano Care is Confirmed! 🌟`;
  const preheaderText = 'Confirmation details for your upcoming interactive demo.';
  const html = await compileEmailTemplate('demo-session-booked', { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendProgramSessionEmail = async (to: string, data: {
  recipient_name: string;
  program_title: string;
  session_title?: string;
  batch_name?: string;
  formatted_date: string;
  formatted_time: string;
  expert_name?: string;
  meet_link?: string;
  is_rescheduled?: boolean;
}) => {
  const isRescheduled = !!data.is_rescheduled;
  const sessionLabel = data.session_title ? ` (${data.session_title})` : '';
  const subject = isRescheduled
    ? `Session Rescheduled: ${data.program_title}${sessionLabel} ⏰`
    : `Live Class Scheduled: ${data.program_title}${sessionLabel} 🎓`;
  const preheaderText = isRescheduled
    ? `Updated date, time, and meeting link for your ${data.program_title} session.`
    : `Date, time, and join details for your upcoming ${data.program_title} session.`;

  const html = await compileEmailTemplate('session-scheduled', {
    ...data,
    subject,
    preheaderText
  });
  return sendEmail(to, subject, html);
};

export const sendAuthOtpEmail = async (to: string, otp: string) => {
  const subject = `${otp} is your Infano.Care login code`;
  const html = await compileEmailTemplate("auth-otp", {
    otp,
    subject,
    preheaderText: "Your single-use Infano.Care verification code.",
  });
  return sendEmail(to, subject, html, `Your Infano verification code is: ${otp}. It expires in 10 minutes.`);
};

export const sendCartSavedEmail = async (to: string, data: {
  parent_name: string;
  cart_items: Array<{ title: string; quantity: number; price: string; image_url?: string }>;
  cart_total: string;
  cart_link: string;
  unsubscribe_url?: string;
}) => {
  const subject = "Your Infano cart is saved";
  const preheaderText = "Pick up where you left off. Nothing is charged until you pay.";
  const html = await compileEmailTemplate("cart-saved", { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendCartFaqEmail = async (to: string, data: {
  parent_name: string;
  cart_link: string;
  unsubscribe_url?: string;
}) => {
  const subject = "Three things parents ask before ordering";
  const preheaderText = "Is she ready? Who wrote it? What if it isn't right?";
  const html = await compileEmailTemplate("cart-faq", { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendWeeklyProgressEmail = async (to: string, data: {
  parent_name: string;
  child_name: string;
  units_done: number;
  units_total: number;
  progress_pct: number;
  next_lesson_label?: string;
  talk_question?: string;
  talk_hint?: string;
  progress_link: string;
}) => {
  const subject = `${data.child_name}'s week: ${data.units_done} of ${data.units_total} lessons done`;
  const preheaderText = "A gentle snapshot of her progress, and this week's Talk Tonight question.";
  const html = await compileEmailTemplate("weekly-progress", { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendHalfwayMilestoneEmail = async (to: string, data: {
  parent_name: string;
  child_name: string;
  course_title: string;
  units_done: number;
  units_total: number;
  progress_pct: number;
  dashboard_link: string;
}) => {
  const subject = `${data.child_name} is halfway through ${data.course_title}!`;
  const preheaderText = `${data.units_done} of ${data.units_total} lessons done. Preview upcoming lessons anytime.`;
  const html = await compileEmailTemplate("halfway-milestone", { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};

export const sendCertificateEarnedEmail = async (to: string, data: {
  child_name: string;
  recipient_name: string;
  course_title: string;
  certificate_code: string;
  certificate_link: string;
  verify_link: string;
}) => {
  const subject = `${data.child_name} finished ${data.course_title}!`;
  const preheaderText = "Her Certificate of Confidence is ready to download and share.";
  const html = await compileEmailTemplate("certificate-earned", { ...data, subject, preheaderText });
  return sendEmail(to, subject, html);
};



