import { issueTrackingKey } from "./workflow.js";
import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { prisma } from "../../db/client.js";
import { SupportService } from "./support.service.js";

const createPublicTicketSchema = z.object({
  source: z
    .enum([
      "DIGITAL_PRODUCT",
      "PHYSICAL_PRODUCT",
      "REFUND",
      "CONTACT_FORM",
      "LANDING_ENQUIRY",
      "PARENT_CONCERN",
    ])
    .optional(),
  productCategory: z.enum(["DIGITAL", "PHYSICAL", "GENERAL"]).optional(),
  category: z.string().min(1).max(64).optional(),
  subject: z.string().min(3).max(200),
  description: z.string().min(5).max(5000),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  customerName: z.string().max(120).optional().nullable(),
  customerEmail: z.string().email().optional().or(z.literal("")).nullable(),
  customerPhone: z.string().max(30).optional().nullable(),
  orderId: z.string().optional().nullable(),
  orderCode: z.string().optional().nullable(),
  invoiceId: z.string().optional().nullable(),
  productId: z.string().optional().nullable(),
  productCode: z.string().optional().nullable(),
  productTitle: z.string().optional().nullable(),
  tags: z.array(z.string()).optional(),
  attachments: z.array(z.any()).optional(),
  metadata: z.record(z.any()).optional(),
});

const replySchema = z.object({
  body: z.string().min(1).max(5000),
  attachments: z.array(z.any()).optional(),
});

const adminReplySchema = z.object({
  body: z.string().min(1).max(5000),
  isInternalNote: z.boolean().optional().default(false),
  attachments: z.array(z.any()).optional(),
});

const adminUpdateSchema = z.object({
  status: z
    .enum(["OPEN", "IN_PROGRESS", "WAITING_ON_CUSTOMER", "RESOLVED", "CLOSED"])
    .optional(),
  priority: z.enum(["LOW", "NORMAL", "HIGH", "URGENT"]).optional(),
  assignedToId: z.string().nullable().optional(),
  assignedToName: z.string().nullable().optional(),
  acknowledge: z.literal(true).optional(),
  tags: z.array(z.string()).optional(),
});

function getUserId(req: Request): string | undefined {
  const r = req as any;
  return r.userId || r.user?.id || r.user?.userId;
}

export class SupportController {
  // Public / authenticated ticket creation (Contact page, Order Support, etc.)
  static async createTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const data = createPublicTicketSchema.parse(req.body);
      const userId = getUserId(req) || null;

      let customerName = data.customerName || null;
      let customerEmail = data.customerEmail || null;
      let customerPhone = data.customerPhone || null;

      if (userId && (!customerName || !customerEmail || !customerPhone)) {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          include: { profile: { select: { displayName: true } } },
        });
        if (user) {
          customerName = customerName || user.profile?.displayName || null;
          customerEmail = customerEmail || user.email || null;
          customerPhone = customerPhone || user.phone || null;
        }
      }

      const ownedOrder = userId && data.orderId ? await prisma.order.findFirst({
        where:{id:data.orderId,userId},select:{id:true},
      }) : null;
      const {statusKey,trackingHash} = issueTrackingKey();
      const ticket = await SupportService.createTicket({
        source:data.source,
        productCategory:data.productCategory,
        category:data.category,
        subject:data.subject,
        description:data.description,
        orderId:ownedOrder?.id,
        orderCode:data.orderCode?.slice(0,80),
        trackingHash,
        userId,
        customerName,
        customerEmail,
        customerPhone,
      });

      res.set("Cache-Control","no-store").status(201).json({ticket:{id:ticket.id,ticketCode:ticket.ticketCode,status:ticket.status,statusKey}});
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res
          .status(400)
          .json({ message: error.errors[0]?.message || "Invalid support ticket", errors: error.errors });
      }
      next(error);
    }
  }

  // Public lookup by ticketCode + email/phone
  static async lookupPublicTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = z.object({ticketCode:z.string().min(1).max(64),statusKey:z.string().trim().length(32)}).safeParse(req.body);
      if (!parsed.success) return res.status(400).json({error:"Enter a ticket reference and tracking key."});
      const ticket = await SupportService.lookupPublicTicket(parsed.data.ticketCode,parsed.data.statusKey);
      res.set("Cache-Control","no-store").json({ticket});
    } catch (error) {
      next(error);
    }
  }

  // Authenticated customer: list my tickets
  static async listMyTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = getUserId(req)!;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      const tickets = await SupportService.listUserTickets(userId, user?.email);
      res.json({ tickets });
    } catch (error) {
      next(error);
    }
  }

  // Authenticated customer: get single ticket
  static async getMyTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = getUserId(req)!;
      const ticket = await SupportService.getUserTicketById(req.params.id as string, userId);
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  }

  // Authenticated customer: reply to ticket
  static async replyToMyTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = getUserId(req)!;
      const parsed = replySchema.parse(req.body);
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { profile: { select: { displayName: true } } },
      });
      const message = await SupportService.addCustomerReply(
        req.params.id as string,
        userId,
        user?.profile?.displayName || null,
        parsed.body,
        parsed.attachments
      );
      res.status(201).json({ message });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: error.errors[0]?.message || "Invalid reply" });
      }
      next(error);
    }
  }

  // Admin: list tickets with filters & counts
  static async adminListTickets(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SupportService.listAdminTickets({
        restricted:res.locals.supportRestricted,
        source: req.query.source as string | undefined,
        productCategory: req.query.productCategory as string | undefined,
        status: req.query.status as string | undefined,
        priority: req.query.priority as string | undefined,
        search: req.query.search as string | undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  // Admin: get full ticket detail + hydrated order/enquiry/refund/issue context
  static async adminGetTicketDetail(req: Request, res: Response, next: NextFunction) {
    try {
      const data = await SupportService.getAdminTicketDetail(req.params.id as string);
      res.json(data);
    } catch (error) {
      next(error);
    }
  }

  // Admin: add reply or internal note
  static async adminAddMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = adminReplySchema.parse(req.body);
      const adminId = getUserId(req);
      let adminName = "Infano Support";
      if (adminId) {
        const user = await prisma.user.findUnique({
          where: { id: adminId },
          include: { profile: { select: { displayName: true } } },
        });
        adminName = user?.profile?.displayName || adminName;
      }
      const message = await SupportService.addAdminMessage(
        req.params.id as string,
        { id: adminId, name: adminName },
        parsed.body,
        parsed.isInternalNote,
        parsed.attachments
      );
      res.status(201).json({ message });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: error.errors[0]?.message || "Invalid message" });
      }
      next(error);
    }
  }

  // Admin: update status, priority, assignee, tags
  static async adminUpdateTicket(req: Request, res: Response, next: NextFunction) {
    try {
      const parsed = adminUpdateSchema.parse(req.body);
      const ticket = await SupportService.updateAdminTicket(req.params.id as string, parsed, res.locals.supportActorId);
      res.json({ ticket });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: error.errors[0]?.message || "Invalid update" });
      }
      next(error);
    }
  }

  // Admin: 1-click resolution action
  static async adminRunAction(req: Request, res: Response, next: NextFunction) {
    try {
      const action = z.enum(["SYNC_DIGITAL_ACCESS", "APPROVE_REFUND"]).parse(req.body?.action);
      const adminId = getUserId(req);
      const result = await SupportService.runAdminAction(req.params.id as string, action, {
        id: adminId,
        name: "Infano Support",
      });
      res.json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: "Unsupported action" });
      }
      next(error);
    }
  }

  // Admin: auto-close stale WAITING_ON_CUSTOMER tickets
  static async adminAutoClose(_req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SupportService.autoCloseStaleTickets(7);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
}
