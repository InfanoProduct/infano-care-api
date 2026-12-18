import { Response } from "express";
import { MindfulService } from "./mindful.service.js";

export class MindfulController {
  static async list(req: any, res: Response) {
    try {
      const activities = await MindfulService.getActiveActivities();
      res.json({ success: true, data: activities });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e.message });
    }
  }

  static async complete(req: any, res: Response) {
    try {
      const { activityId } = req.body;
      const userId = req.user.id;
      const result = await MindfulService.completeActivity(userId, activityId);
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ success: false, message: e.message });
    }
  }

  static async create(req: any, res: Response) {
    try {
      const activity = await MindfulService.createActivity(req.body);
      res.json({ success: true, data: activity });
    } catch (e: any) {
      res.status(500).json({ success: false, message: e.message });
    }
  }
}
