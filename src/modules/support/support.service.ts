import crypto from "crypto";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { sendEmail } from "../../common/services/email.service.js";

const supportTicketModel = () => (prisma as any).supportTicket;
const supportMessageModel = () => (prisma as any).supportMessage;

export type SupportSource =
  | "DIGITAL_PRODUCT"
  | "PHYSICAL_PRODUCT"
  | "REFUND"
  | "CONTACT_FORM"
  | "LANDING_ENQUIRY"
  | "PARENT_CONCERN";

export type SupportProductCategory = "DIGITAL" | "PHYSICAL" | "GENERAL";
export type SupportPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export type SupportStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "WAITING_ON_CUSTOMER"
  | "RESOLVED"
  | "CLOSED";

function generateTicketCode(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const rand = crypto.randomBytes(2).toString("hex").toUpperCase();
  return `TKT-${datePart}-${rand}`;
}

export function formatOrderCode(id?: string | null): string | null {
  if (!id) return null;
  if (id.startsWith("INF-")) return id;
  const clean = String(id).replace(/-/g, "");
  return `INF-${clean.slice(-8).toUpperCase()}`;
}

export function formatProductCode(id?: string | null, type?: string | null): string | null {
  if (!id) return null;
  if (id.startsWith("PRD-")) return id;
  const t = String(type || "").toUpperCase();
  const typeCode =
    t === "COURSE" || t === "VIDEO_COURSE" || t === "VIDEO COURSE"
      ? "VDC"
      : t === "EBOOK" || t === "E-BOOK"
      ? "EBK"
      : t === "WORKBOOK"
      ? "WBK"
      : t === "COMBO"
      ? "CMB"
      : t === "PROGRAM"
      ? "PRG"
      : "BK";
  const clean = String(id).replace(/-/g, "");
  let hex4: string;
  if (/^[0-9a-f]{16,}$/i.test(clean)) {
    hex4 = clean.slice(-4).toUpperCase();
  } else {
    let hash = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
      hash ^= id.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    hex4 = ((hash >>> 0) & 0xffff).toString(16).padStart(4, "0").toUpperCase();
  }
  return `PRD-${typeCode}${hex4}`;
}

function computeSlaDueAt(priority: SupportPriority): Date {
  const hours =
    priority === "URGENT" ? 4 : priority === "HIGH" ? 24 : priority === "NORMAL" ? 48 : 72;
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

export interface CreateSupportTicketInput {
  source?: SupportSource;
  productCategory?: SupportProductCategory;
  category?: string;
  subject: string;
  description: string;
  priority?: SupportPriority;
  userId?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  orderId?: string | null;
  orderCode?: string | null;
  invoiceId?: string | null;
  productId?: string | null;
  productCode?: string | null;
  productTitle?: string | null;
  enquiryId?: string | null;
  refundRequestId?: string | null;
  issueReportId?: string | null;
  parentConcernId?: string | null;
  tags?: string[];
  attachments?: any[];
  metadata?: Record<string, any>;
}

export class SupportService {
  static async createTicket(input: CreateSupportTicketInput) {
    const priority: SupportPriority = input.priority || "NORMAL";
    let orderCode = input.orderCode || formatOrderCode(input.orderId);
    let invoiceId = input.invoiceId || null;
    let productId = input.productId || null;
    let productCode = input.productCode || null;
    let productTitle = input.productTitle || null;
    let productCategory: SupportProductCategory = input.productCategory || "GENERAL";

    if (input.orderId && (!invoiceId || !productTitle || !productCode)) {
      const order = await prisma.order.findUnique({
        where: { id: input.orderId },
        include: {
          items: {
            include: { product: true },
          },
        },
      });
      if (order) {
        orderCode = orderCode || formatOrderCode(order.id);
        invoiceId = invoiceId || (order as any).invoiceId || null;
        const firstItem = order.items?.[0];
        const prod = firstItem?.product;
        if (prod) {
          productId = productId || prod.id;
          const rawType = String((prod as any).type || "BOOK").toUpperCase();
          const normalizedType =
            String((prod as any).format || "").toUpperCase() === "DIGITAL" && rawType === "BOOK"
              ? "EBOOK"
              : rawType;
          productCode = productCode || formatProductCode(prod.id, normalizedType);
          productTitle = productTitle || prod.title;
          if (productCategory === "GENERAL") {
            const isDigital =
              String((prod as any).format || "").toUpperCase() === "DIGITAL" ||
              normalizedType === "COURSE" ||
              normalizedType === "EBOOK";
            productCategory = isDigital ? "DIGITAL" : "PHYSICAL";
          }
        }
      }
    }

    const ticket = await supportTicketModel().create({
      data: {
        ticketCode: generateTicketCode(),
        source: input.source || "CONTACT_FORM",
        productCategory,
        category: input.category || "GENERAL",
        subject: input.subject.trim(),
        description: input.description.trim(),
        status: "OPEN",
        priority,
        userId: input.userId || null,
        customerName: input.customerName || null,
        customerEmail: input.customerEmail || null,
        customerPhone: input.customerPhone || null,
        orderId: input.orderId || null,
        orderCode,
        invoiceId,
        productId,
        productCode,
        productTitle,
        enquiryId: input.enquiryId || null,
        refundRequestId: input.refundRequestId || null,
        issueReportId: input.issueReportId || null,
        parentConcernId: input.parentConcernId || null,
        tags: input.tags || [],
        metadata: input.metadata || undefined,
        slaDueAt: computeSlaDueAt(priority),
        messages: {
          create: {
            senderType: "CUSTOMER",
            senderId: input.userId || null,
            senderName: input.customerName || "Customer",
            body: input.description.trim(),
            attachments: input.attachments || undefined,
            isInternalNote: false,
          },
        },
      },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
    });

    this.notifyCustomerTicket(ticket, "CREATED").catch(() => {});

    return ticket;
  }

  static async notifyCustomerTicket(
    ticket: any,
    event: "CREATED" | "ADMIN_REPLY" | "RESOLVED",
    extraBody?: string
  ) {
    if (!ticket?.customerEmail) return;
    const subjectMap = {
      CREATED: `[Infano Support] Ticket ${ticket.ticketCode} received`,
      ADMIN_REPLY: `[Infano Support] New reply on ${ticket.ticketCode}`,
      RESOLVED: `[Infano Support] Ticket ${ticket.ticketCode} resolved`,
    };
    const introMap = {
      CREATED: `We've received your request (<strong>${ticket.ticketCode}</strong>): ${ticket.subject}. Our team will respond shortly.`,
      ADMIN_REPLY: `Our support team replied to your ticket <strong>${ticket.ticketCode}</strong>:`,
      RESOLVED: `Your support ticket <strong>${ticket.ticketCode}</strong> (${ticket.subject}) has been marked resolved.`,
    };
    const html = `
      <div style="font-family: Arial, sans-serif; color: #3D2C4A; max-width: 560px; margin: 0 auto; padding: 20px;">
        <h2 style="margin: 0 0 12px;">Infano Support</h2>
        <p style="font-size: 14px; line-height: 1.6;">Hi ${ticket.customerName || "there"},</p>
        <p style="font-size: 14px; line-height: 1.6;">${introMap[event]}</p>
        ${extraBody ? `<div style="background:#F6F0FC;border-radius:10px;padding:12px 14px;margin:12px 0;font-size:14px;">${extraBody}</div>` : ""}
        <p style="font-size: 12px; color: #6E5B7A; margin-top: 20px;">
          Track anytime at <a href="https://infano.care/contact">infano.care/contact</a> or in your Parent Space Help Centre.
        </p>
      </div>
    `;
    await sendEmail(ticket.customerEmail, subjectMap[event], html);
  }

  static async createTicketFromEnquiry(enquiry: any) {
    const type = String(enquiry.type || "school");
    const isContactProblem = type === "support" || type === "contact";
    const subjectPrefix =
      type === "school" || type === "school_health_check"
        ? `School Enquiry: ${enquiry.schoolName || enquiry.contactName || "Institution"}`
        : type === "partner"
        ? `Partnership Enquiry: ${enquiry.contactName || enquiry.ngoDetail || "Partner"}`
        : type === "peer_connect"
        ? `Peer Mentor Connect: ${enquiry.peerMentorName || enquiry.contactName || "Request"}`
        : type === "parent"
        ? `Parent Enquiry: ${enquiry.contactName || "Parent"}`
        : `Enquiry (${type}): ${enquiry.contactName || enquiry.email || "Visitor"}`;

    const detailsParts = [
      enquiry.goals ? `Goals: ${enquiry.goals}` : null,
      enquiry.details ? `Details: ${enquiry.details}` : null,
      enquiry.cityState ? `Location: ${enquiry.cityState}` : null,
      enquiry.schoolName ? `School: ${enquiry.schoolName}` : null,
      enquiry.preferredTime ? `Preferred Time: ${enquiry.preferredTime}` : null,
      enquiry.preferredWeek ? `Preferred Week: ${enquiry.preferredWeek}` : null,
    ].filter(Boolean);

    return this.createTicket({
      source: isContactProblem ? "CONTACT_FORM" : "LANDING_ENQUIRY",
      productCategory: "GENERAL",
      category: type.toUpperCase(),
      subject: subjectPrefix,
      description:
        detailsParts.join("\n") || "Submitted via website enquiry form.",
      priority: type === "school_health_check" ? "HIGH" : "NORMAL",
      customerName: enquiry.contactName || enquiry.schoolName || null,
      customerEmail: enquiry.email || null,
      customerPhone: enquiry.phone || null,
      enquiryId: enquiry.id,
      tags: [type],
      metadata: {
        schoolType: enquiry.schoolType,
        board: enquiry.board,
        studentCount: enquiry.studentCount || enquiry.totalGirls,
        wantsDemo: enquiry.wantsDemo,
      },
    });
  }

  static async createTicketFromRefund(refund: any, context: {
    userId: string;
    orderId: string;
    customerName?: string | null;
    customerEmail?: string | null;
    customerPhone?: string | null;
    productCategory?: SupportProductCategory;
  }) {
    return this.createTicket({
      source: "REFUND",
      productCategory: context.productCategory || "GENERAL",
      category: "REFUND_REQUEST",
      subject: `Refund Request (${refund.referenceCode}): ${refund.reason}`,
      description: [
        `Refund Reference: ${refund.referenceCode}`,
        `Reason: ${refund.reason}`,
        refund.feedback ? `Feedback: ${refund.feedback}` : null,
        `Amount: ${refund.amount}`,
      ]
        .filter(Boolean)
        .join("\n"),
      priority: "HIGH",
      userId: context.userId,
      customerName: context.customerName || null,
      customerEmail: context.customerEmail || null,
      customerPhone: context.customerPhone || null,
      orderId: context.orderId,
      refundRequestId: refund.id,
      tags: ["refund", refund.referenceCode],
    });
  }

  static async createTicketFromOrderIssue(report: any, context: {
    userId: string;
    orderId: string;
    customerName?: string | null;
    customerEmail?: string | null;
    customerPhone?: string | null;
    productCategory?: SupportProductCategory;
  }) {
    const isUrgent =
      report.issueType === "ACCESS_NOT_UNLOCKED" ||
      report.issueType === "PAYMENT_ISSUE" ||
      report.issueType === "DAMAGED_ITEM";
    return this.createTicket({
      source:
        context.productCategory === "DIGITAL"
          ? "DIGITAL_PRODUCT"
          : context.productCategory === "PHYSICAL"
          ? "PHYSICAL_PRODUCT"
          : "CONTACT_FORM",
      productCategory: context.productCategory || "GENERAL",
      category: report.issueType,
      subject: `Order Issue (${report.referenceCode}): ${report.issueType.replace(/_/g, " ")}`,
      description: report.notes || `Reported issue: ${report.issueType}`,
      priority: isUrgent ? "URGENT" : "HIGH",
      userId: context.userId,
      customerName: context.customerName || null,
      customerEmail: context.customerEmail || null,
      customerPhone: context.customerPhone || null,
      orderId: context.orderId,
      issueReportId: report.id,
      tags: ["order-issue", report.referenceCode],
    });
  }

  static async createTicketFromConcern(concern: any, user?: {
    displayName?: string | null;
    email?: string | null;
    phone?: string | null;
  }) {
    return this.createTicket({
      source: "PARENT_CONCERN",
      productCategory: "DIGITAL",
      category: "SAFETY_CONCERN",
      subject: "Parent Safety / Content Concern",
      description: concern.message,
      priority: "URGENT",
      userId: concern.userId,
      customerName: user?.displayName || null,
      customerEmail: user?.email || null,
      customerPhone: user?.phone || null,
      parentConcernId: concern.id,
      tags: ["safety", "parent-concern"],
    });
  }

  static async listUserTickets(userId: string, email?: string | null) {
    const orFilters: any[] = [{ userId }];
    if (email) {
      orFilters.push({ customerEmail: email });
    }
    return supportTicketModel().findMany({
      where: { OR: orFilters },
      orderBy: { updatedAt: "desc" },
      include: {
        messages: {
          where: { isInternalNote: false },
          orderBy: { createdAt: "asc" },
        },
      },
    });
  }

  static async getUserTicketById(idOrCode: string, userId: string) {
    const ticket = await supportTicketModel().findFirst({
      where: {
        AND: [
          { OR: [{ id: idOrCode }, { ticketCode: idOrCode }] },
          { userId },
        ],
      },
      include: {
        messages: {
          where: { isInternalNote: false },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!ticket) {
      throw new AppError("Support ticket not found.", 404);
    }
    return ticket;
  }

  static async addCustomerReply(
    idOrCode: string,
    userId: string,
    userName: string | null,
    body: string,
    attachments?: any[]
  ) {
    if (!body || !body.trim()) {
      throw new AppError("Reply message cannot be empty.", 400);
    }
    const ticket = await this.getUserTicketById(idOrCode, userId);
    const message = await supportMessageModel().create({
      data: {
        ticketId: ticket.id,
        senderType: "CUSTOMER",
        senderId: userId,
        senderName: userName || ticket.customerName || "Customer",
        body: body.trim(),
        attachments: attachments || undefined,
        isInternalNote: false,
      },
    });

    const nextStatus =
      ticket.status === "WAITING_ON_CUSTOMER" || ticket.status === "RESOLVED"
        ? "OPEN"
        : ticket.status;

    await supportTicketModel().update({
      where: { id: ticket.id },
      data: { status: nextStatus, updatedAt: new Date() },
    });

    return message;
  }

  static async lookupPublicTicket(ticketCode: string, contact: string) {
    const cleanContact = contact.trim().toLowerCase();
    const ticket = await supportTicketModel().findFirst({
      where: { ticketCode: ticketCode.trim().toUpperCase() },
      include: {
        messages: {
          where: { isInternalNote: false },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!ticket) {
      throw new AppError("Ticket not found.", 404);
    }
    const emailMatch =
      ticket.customerEmail &&
      String(ticket.customerEmail).toLowerCase() === cleanContact;
    const phoneDigits = cleanContact.replace(/\D/g, "").slice(-10);
    const ticketPhoneDigits = String(ticket.customerPhone || "")
      .replace(/\D/g, "")
      .slice(-10);
    const phoneMatch =
      Boolean(phoneDigits) &&
      Boolean(ticketPhoneDigits) &&
      phoneDigits === ticketPhoneDigits;

    if (!emailMatch && !phoneMatch) {
      throw new AppError("Ticket verification failed.", 403);
    }
    return ticket;
  }

  static async listAdminTickets(filters: {
    source?: string;
    productCategory?: string;
    status?: string;
    priority?: string;
    search?: string;
    limit?: number;
  }) {
    const where: any = {};
    if (filters.source && filters.source !== "ALL") {
      where.source = filters.source;
    }
    if (filters.productCategory && filters.productCategory !== "ALL") {
      where.productCategory = filters.productCategory;
    }
    if (filters.status && filters.status !== "ALL") {
      where.status = filters.status;
    }
    if (filters.priority && filters.priority !== "ALL") {
      where.priority = filters.priority;
    }
    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { ticketCode: { contains: q, mode: "insensitive" } },
        { subject: { contains: q, mode: "insensitive" } },
        { customerName: { contains: q, mode: "insensitive" } },
        { customerEmail: { contains: q, mode: "insensitive" } },
        { customerPhone: { contains: q, mode: "insensitive" } },
        { orderCode: { contains: q, mode: "insensitive" } },
        { invoiceId: { contains: q, mode: "insensitive" } },
        { productCode: { contains: q, mode: "insensitive" } },
      ];
    }

    const [tickets, total, openCount, urgentCount, digitalCount, physicalCount, enquiryCount, refundCount] =
      await Promise.all([
        supportTicketModel().findMany({
          where,
          orderBy: [{ createdAt: "desc" }],
          take: filters.limit || 100,
          include: {
            messages: {
              orderBy: { createdAt: "desc" },
              take: 1,
            },
          },
        }),
        supportTicketModel().count({ where }),
        supportTicketModel().count({ where: { status: { in: ["OPEN", "IN_PROGRESS"] } } }),
        supportTicketModel().count({ where: { priority: "URGENT", status: { notIn: ["RESOLVED", "CLOSED"] } } }),
        supportTicketModel().count({ where: { productCategory: "DIGITAL" } }),
        supportTicketModel().count({ where: { productCategory: "PHYSICAL" } }),
        supportTicketModel().count({ where: { source: "LANDING_ENQUIRY" } }),
        supportTicketModel().count({ where: { source: "REFUND" } }),
      ]);

    return {
      tickets,
      total,
      counts: {
        open: openCount,
        urgent: urgentCount,
        digital: digitalCount,
        physical: physicalCount,
        enquiries: enquiryCount,
        refunds: refundCount,
      },
    };
  }

  static async getAdminTicketDetail(idOrCode: string) {
    const ticket = await supportTicketModel().findFirst({
      where: { OR: [{ id: idOrCode }, { ticketCode: idOrCode }] },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!ticket) {
      throw new AppError("Support ticket not found.", 404);
    }

    const [order, enquiry, refundRequest, issueReport] = await Promise.all([
      ticket.orderId
        ? prisma.order.findUnique({
            where: { id: ticket.orderId },
            include: { items: { include: { product: true } } },
          })
        : null,
      ticket.enquiryId
        ? prisma.enquiry.findUnique({ where: { id: ticket.enquiryId } })
        : null,
      ticket.refundRequestId
        ? prisma.orderRefundRequest.findUnique({ where: { id: ticket.refundRequestId } })
        : null,
      ticket.issueReportId
        ? prisma.orderIssueReport.findUnique({ where: { id: ticket.issueReportId } })
        : null,
    ]);

    return {
      ticket,
      context: {
        order,
        enquiry,
        refundRequest,
        issueReport,
      },
    };
  }

  static async addAdminMessage(
    id: string,
    admin: { id?: string; name?: string },
    body: string,
    isInternalNote = false,
    attachments?: any[]
  ) {
    if (!body || !body.trim()) {
      throw new AppError("Message body cannot be empty.", 400);
    }
    const ticket = await supportTicketModel().findUnique({ where: { id } });
    if (!ticket) {
      throw new AppError("Support ticket not found.", 404);
    }

    const message = await supportMessageModel().create({
      data: {
        ticketId: ticket.id,
        senderType: "ADMIN",
        senderId: admin.id || null,
        senderName: admin.name || "Infano Support",
        body: body.trim(),
        attachments: attachments || undefined,
        isInternalNote,
      },
    });

    const updates: any = { updatedAt: new Date() };
    if (!isInternalNote) {
      if (!ticket.firstResponseAt) {
        updates.firstResponseAt = new Date();
      }
      if (ticket.status === "OPEN") {
        updates.status = "WAITING_ON_CUSTOMER";
      }
    }

    await supportTicketModel().update({
      where: { id: ticket.id },
      data: updates,
    });

    if (!isInternalNote) {
      this.notifyCustomerTicket(ticket, "ADMIN_REPLY", body.trim()).catch(() => {});
    }

    return message;
  }

  static async updateAdminTicket(
    id: string,
    patch: {
      status?: SupportStatus;
      priority?: SupportPriority;
      assignedToId?: string | null;
      assignedToName?: string | null;
      tags?: string[];
    }
  ) {
    const ticket = await supportTicketModel().findUnique({ where: { id } });
    if (!ticket) {
      throw new AppError("Support ticket not found.", 404);
    }

    const data: any = { ...patch, updatedAt: new Date() };
    if (patch.status === "RESOLVED" || patch.status === "CLOSED") {
      data.resolvedAt = ticket.resolvedAt || new Date();
    } else if (patch.status && ["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER"].includes(patch.status)) {
      data.resolvedAt = null;
    }

    const updated = await supportTicketModel().update({
      where: { id: ticket.id },
      data,
    });

    if (patch.status === "RESOLVED" && ticket.status !== "RESOLVED") {
      this.notifyCustomerTicket(updated, "RESOLVED").catch(() => {});
    }

    return updated;
  }

  static async runAdminAction(
    id: string,
    action: "SYNC_DIGITAL_ACCESS" | "APPROVE_REFUND",
    admin: { id?: string; name?: string }
  ) {
    const ticket = await supportTicketModel().findUnique({ where: { id } });
    if (!ticket) {
      throw new AppError("Support ticket not found.", 404);
    }

    let actionSummary = "";

    if (action === "SYNC_DIGITAL_ACCESS") {
      if (!ticket.userId) {
        throw new AppError("Ticket has no linked user account to sync access.", 400);
      }
      const courses = await prisma.course.findMany({ take: 5 });
      const targetCourse = courses[0];
      if (!targetCourse) {
        throw new AppError("No active course found to sync.", 404);
      }
      await prisma.courseEnrollment.upsert({
        where: {
          userId_courseId: {
            userId: ticket.userId,
            courseId: targetCourse.id,
          },
        },
        update: { status: "ACTIVE" },
        create: {
          userId: ticket.userId,
          courseId: targetCourse.id,
          status: "ACTIVE",
          pricePaid: 0,
          currency: "INR",
        },
      });
      actionSummary = `Digital course access synced and activated (${targetCourse.title}).`;
    } else if (action === "APPROVE_REFUND") {
      if (!ticket.refundRequestId) {
        throw new AppError("Ticket is not linked to a refund request.", 400);
      }
      await prisma.orderRefundRequest.update({
        where: { id: ticket.refundRequestId },
        data: { status: "APPROVED" },
      });
      actionSummary = "Refund request marked APPROVED.";
    }

    await supportMessageModel().create({
      data: {
        ticketId: ticket.id,
        senderType: "SYSTEM",
        senderId: admin.id || null,
        senderName: admin.name || "Infano Support",
        body: actionSummary,
        isInternalNote: false,
      },
    });

    const updated = await supportTicketModel().update({
      where: { id: ticket.id },
      data: {
        status: "RESOLVED",
        resolvedAt: ticket.resolvedAt || new Date(),
        updatedAt: new Date(),
      },
    });

    this.notifyCustomerTicket(updated, "RESOLVED", actionSummary).catch(() => {});
    return { ticket: updated, summary: actionSummary };
  }

  static async autoCloseStaleTickets(days = 7) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const result = await supportTicketModel().updateMany({
      where: {
        status: "WAITING_ON_CUSTOMER",
        updatedAt: { lt: cutoff },
      },
      data: {
        status: "CLOSED",
        resolvedAt: new Date(),
      },
    });
    return { closedCount: result.count || 0 };
  }
}
