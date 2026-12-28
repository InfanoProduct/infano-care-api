import { Request, Response, NextFunction } from "express";
import { SurveyService } from "./survey.service.js";

export class SurveyController {
  static async getPublicSurvey(req: Request, res: Response, next: NextFunction) {
    try {
      const survey = await SurveyService.getPublicSurvey(req.params.slug as string);
      res.status(200).json(survey);
    } catch (err) {
      next(err);
    }
  }

  static async startOrResume(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SurveyService.startOrResumeResponse(req.params.slug as string, req.body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async saveStep(req: Request, res: Response, next: NextFunction) {
    try {
      const resumeToken = req.header("x-survey-token") || req.body?.resumeToken;
      const result = await SurveyService.saveStep(req.params.id as string, resumeToken, req.body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async recordEvent(req: Request, res: Response, next: NextFunction) {
    try {
      const resumeToken = req.header("x-survey-token") || req.body?.resumeToken;
      const result = await SurveyService.recordEvent(req.params.id as string, resumeToken, req.body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async withdrawResponse(req: Request, res: Response, next: NextFunction) {
    try {
      const resumeToken = req.header("x-survey-token") || (req.query.token as string | undefined);
      const result = await SurveyService.withdrawResponse(req.params.id as string, resumeToken);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  // ── Admin Controllers ──────────────────────────────────────────────────────

  static async adminListSurveys(_req: Request, res: Response, next: NextFunction) {
    try {
      const surveys = await SurveyService.listSurveys();
      res.status(200).json(surveys);
    } catch (err) {
      next(err);
    }
  }

  static async adminGetSurvey(req: Request, res: Response, next: NextFunction) {
    try {
      const survey = await SurveyService.getSurveyById(req.params.id as string);
      res.status(200).json(survey);
    } catch (err) {
      next(err);
    }
  }

  static async adminCreateSurvey(req: Request, res: Response, next: NextFunction) {
    try {
      const survey = await SurveyService.createSurvey(req.body);
      res.status(201).json(survey);
    } catch (err) {
      next(err);
    }
  }

  static async adminUpdateSurvey(req: Request, res: Response, next: NextFunction) {
    try {
      const survey = await SurveyService.updateSurvey(req.params.id as string, req.body);
      res.status(200).json(survey);
    } catch (err) {
      next(err);
    }
  }

  static async adminDeleteSurvey(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SurveyService.deleteSurvey(req.params.id as string);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async adminGetAnalytics(req: Request, res: Response, next: NextFunction) {
    try {
      const band = (req.query.band as string) || "all";
      const channel = (req.query.channel as string) || "all";
      const analytics = await SurveyService.getSurveyAnalytics(req.params.id as string, { band, channel });
      res.status(200).json(analytics);
    } catch (err) {
      next(err);
    }
  }

  static async adminDeleteResponse(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await SurveyService.deleteResponse(req.params.responseId as string);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async adminExportCsv(req: Request, res: Response, next: NextFunction) {
    try {
      const type = req.query.type === "calls" ? "calls" : "answers";
      const csv = await SurveyService.exportCsv(req.params.id as string, type);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="survey-${type}.csv"`);
      res.status(200).send(csv);
    } catch (err) {
      next(err);
    }
  }
}
