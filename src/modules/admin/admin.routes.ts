import { Router } from "express";
import { AdminController } from "./admin.controller.js";
import { authenticate } from "../../common/middleware/auth.js";
import { requireAdmin } from "../../common/middleware/requireAdmin.js";
import { upload } from "../../common/middleware/upload.js";
import { TrackerContentController } from "../tracker/tracker_content.controller.js";
import { requireRole } from "../school/requireRole.middleware.js";
import { EMAIL_TEST_SCENARIOS, renderTestEmailHtml, sendTestEmailScenario } from "./email-tester.js";

const router = Router();

// All admin routes require authentication and admin role
router.use(authenticate);
router.use(requireAdmin);

router.get("/stats", AdminController.getStats);
router.get("/users", AdminController.getUsers);
router.post("/users/test-user", AdminController.createTestUser);
router.get("/users/next-test-phone", AdminController.getNextTestPhone);
router.get("/users/:id", AdminController.getUser);
router.get("/users/:id/overview", AdminController.getUserOverview);
router.patch("/users/:id/status", AdminController.updateUserStatus);
router.delete("/users/:id", AdminController.deleteUser);
router.post("/users/:id/reset-data", AdminController.resetUserData);
router.get("/mentors", AdminController.getMentors);

// File Upload
router.post("/upload", upload.single("file"), AdminController.upload);

// Universal Assets Management
router.get("/assets", AdminController.listAssets);
router.delete("/assets/:filename", AdminController.deleteAsset);
router.patch("/assets/:filename/rename", AdminController.renameAsset);

// Order Management
router.get("/orders", AdminController.getOrders);
router.get("/orders/:id", AdminController.getOrder);
router.post("/orders/:id/resend-email", AdminController.resendOrderEmail);
router.post("/orders/:id/comments", AdminController.addOrderComment);
router.patch("/orders/:id/status", AdminController.updateOrderStatus);
router.patch("/orders/:id/awb", AdminController.updateOrderAwb);
router.patch("/orders/:id/active", AdminController.updateOrderActiveStatus);
router.post("/orders/:id/manual-payment", AdminController.verifyManualPayment);
router.post("/orders/:id/convert-to-cod", AdminController.convertToCod);

// Product & Bundle Management
router.get("/products", AdminController.getBooks);
router.get("/products/:id", AdminController.getBook);
router.post("/products", AdminController.createBook);
router.patch("/products/:id", AdminController.updateBook);
router.delete("/products/:id", AdminController.deleteBook);

// Legacy Book Management Aliases
router.get("/books", AdminController.getBooks);
router.get("/books/:id", AdminController.getBook);
router.post("/books", AdminController.createBook);
router.patch("/books/:id", AdminController.updateBook);
router.delete("/books/:id", AdminController.deleteBook);

// Enquiry Management
router.get("/enquiries", AdminController.getEnquiries);
router.get("/enquiries/:id", AdminController.getEnquiry);
router.patch("/enquiries/:id", AdminController.updateEnquiry);

// Newsletter Subscriber Management
router.get("/newsletter/subscribers", AdminController.getNewsletterSubscribers);
router.delete("/newsletter/subscribers/:id", AdminController.deleteNewsletterSubscriber);


// ─── Tracker Content Management ─────────────────────────────────────────────
// Daily Insights (cards shown in "My Daily Insights" section)
router.get("/tracker/insights", TrackerContentController.listInsights);
router.post("/tracker/insights", TrackerContentController.createInsight);
router.patch("/tracker/insights/:id", TrackerContentController.updateInsight);
router.delete("/tracker/insights/:id", TrackerContentController.deleteInsight);

// Stories within an insight (Instagram-style slides with optional image upload)
router.get("/tracker/insights/:insightId/stories", TrackerContentController.listStories);
router.post("/tracker/insights/:insightId/stories", TrackerContentController.createStory);
router.post(
  "/tracker/insights/:insightId/stories/:id/image",
  upload.single("file"),
  TrackerContentController.uploadStoryImage,
);
router.patch("/tracker/insights/:insightId/stories/:id", TrackerContentController.updateStory);
router.delete("/tracker/insights/:insightId/stories/:id", TrackerContentController.deleteStory);

// Good to Know Articles
router.get("/tracker/articles", TrackerContentController.listArticles);
router.post("/tracker/articles", TrackerContentController.createArticle);
router.patch("/tracker/articles/:id", TrackerContentController.updateArticle);
router.delete("/tracker/articles/:id", TrackerContentController.deleteArticle);

// Expert Session Schedule Management (Admin can view all & set meeting links)
router.get("/expert-sessions", AdminController.getExpertSessions);
router.patch("/expert-sessions/:id/meet-link", AdminController.updateSessionMeetLink);
router.patch("/expert-sessions/:id/status", AdminController.updateSessionStatus);
router.patch("/expert-sessions/:id/reschedule", AdminController.rescheduleSession);

// Expert Management
router.get("/experts", AdminController.getExperts);
router.post("/experts", upload.single('profilePhoto'), AdminController.createExpert);
router.patch("/experts/:id", upload.single('profilePhoto'), AdminController.updateExpert);
router.delete("/experts/:id", AdminController.deleteExpert);

// Email Template Tester (Admin only)
router.get("/email-test/templates", (_req, res) => {
  res.json(
    EMAIL_TEST_SCENARIOS.map(({ id, code, name, category, subject }) => ({
      id,
      code,
      name,
      category,
      subject,
    }))
  );
});

router.get("/email-test/preview", async (req, res, next) => {
  try {
    const id = String(req.query.template || "");
    const { html, scenario } = await renderTestEmailHtml(id);
    res.json({ id: scenario.id, subject: scenario.subject, html });
  } catch (err) {
    next(err);
  }
});

router.post("/email-test", async (req, res, next) => {
  try {
    const template = String(req.body?.template || "");
    const to = String(req.body?.to || "umesh.tandon.51@gmail.com").trim();
    if (!to || !to.includes("@")) {
      return res.status(400).json({ message: "Valid recipient email is required." });
    }
    const result = await sendTestEmailScenario(template, to);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
