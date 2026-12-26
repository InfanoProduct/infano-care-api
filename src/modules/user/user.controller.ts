import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import { UserService } from "./user.service.js";
import { prisma } from "../../db/client.js";
import { AppError } from "../../common/middleware/errorHandler.js";
import { StorageService } from "../../common/utils/storage.js";

const onboardingStepSchema = z.object({
  step: z.coerce.number().int().min(0).max(20),
});

const fcmTokenSchema = z.object({
  fcmToken: z.string().max(500).nullable().optional(),
});

const updateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(100).optional(),
  email: z.string().trim().email().max(120).or(z.literal("")).nullable().optional(),
  pronouns: z.string().trim().max(40).optional(),
  specialisation: z.string().trim().max(200).optional(),
  consultationPrice: z.coerce.number().nonnegative().nullable().optional(),
  bio: z.string().trim().max(2000).optional(),
  dateOfBirth: z.string().optional(),
  birthMonth: z.coerce.number().int().min(1).max(12).nullable().optional(),
  birthYear: z.coerce.number().int().min(1900).max(2100).nullable().optional(),
});

const SAFE_USER_SELECT = {
  id: true,
  username: true,
  phone: true,
  email: true,
  parentEmail: true,
  role: true,
  accountStatus: true,
  contentTier: true,
  onboardingStep: true,
  onboardingCompletedAt: true,
  birthMonth: true,
  birthYear: true,
  createdAt: true,
  updatedAt: true,
  profile: true,
} as const;

export class UserController {
  static async getMe(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: SAFE_USER_SELECT,
      });
      if (!user) throw new AppError("User not found", 404);

      const { onboardingCompletedAt, ...userWithoutDate } = user;
      res.status(200).json({
        ...userWithoutDate,
        onboardingCompletedAt,
        isOnboardingCompleted: onboardingCompletedAt !== null,
      });
    } catch (error) {
      next(error);
    }
  }

  static async getBootstrap(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      if (!userId) throw new AppError("Unauthorized", 401);

      const [user, cycleProfile] = await Promise.all([
        prisma.user.findUnique({
          where: { id: userId },
          select: SAFE_USER_SELECT,
        }),
        prisma.cycleProfile.findUnique({
          where: { userId },
        }),
      ]);

      if (!user) throw new AppError("User not found", 404);

      // Fast Gigi Quote computation
      const quotes = [
        "Main character energy today, bestie! 💅✨ Your body is doing magic, keep shining!",
        "No cap, you are literally glowing today! Take it easy and slay ✨🌸",
        "Friendly reminder: You're that girl! Own your day with 100% confidence 💪🔥",
        "Big brain vibes only today! Never let anyone dim your sparkle 🧠✨",
        "It's giving unstoppable! Whatever you're working on, you've got this 🚀💖",
        "Self-care check: Hydrate, breathe, and remember you're iconic 💧👑",
        "Period or no period, you are an absolute force of nature! Slay today 🌸💫",
        "Serotonin boost activated! You are stronger and smarter than you know 🌟✨",
        "Era of body confidence unlocked! Every phase of you is beautiful 💖🏆",
        "Radiating main character confidence! Go conquer your goals today 💅🔥",
        "Soft girl aesthetic + strong mindset = unstoppable you! 🌸💪",
        "Manifesting good vibes, high energy, and pure joy for you today! ✨🌈",
        "No bad vibes allowed in your space today! Stay golden, bestie ⭐💖",
        "Your timeline, your pace! You're right where you're supposed to be 🌱✨"
      ];
      const startOfYear = new Date(new Date().getFullYear(), 0, 0);
      const diff = new Date().getTime() - startOfYear.getTime();
      const oneDay = 1000 * 60 * 60 * 24;
      const dayOfYear = Math.floor(diff / oneDay);
      const quoteIndex = dayOfYear % quotes.length;

      const { onboardingCompletedAt, ...userWithoutDate } = user;

      res.status(200).json({
        user: {
          ...userWithoutDate,
          onboardingCompletedAt,
          isOnboardingCompleted: onboardingCompletedAt !== null,
        },
        cycleProfile,
        quote: {
          quote: quotes[quoteIndex],
          date: new Date().toISOString().split("T")[0],
          author: "Gigi",
        },
      });
    } catch (error) {
      next(error);
    }
  }

  static async updateOnboardingStep(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      const { step } = onboardingStepSchema.parse(req.body);
      const user = await prisma.user.update({
        where: { id: userId },
        data: { onboardingStep: step },
      });
      res.status(200).json({ success: true, onboardingStep: user.onboardingStep });
    } catch (error) {
      next(error);
    }
  }

  static async registerFcmToken(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      const { fcmToken } = fcmTokenSchema.parse(req.body);
      const tokenValue = (fcmToken === null || fcmToken === undefined || fcmToken === '') ? null : fcmToken;

      await prisma.user.update({
        where: { id: userId },
        data: { fcmToken: tokenValue },
      });
      res.status(200).json({ success: true, message: tokenValue ? "FCM token registered successfully" : "FCM token unregistered successfully" });
    } catch (error) {
      next(error);
    }
  }

  static async updateRole(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      const { role } = req.body;
      // Self-service role setup may only select standard member roles (never EXPERT/ADMIN)
      if (role && role !== "PARENT" && role !== "TEEN") {
        throw new AppError("Forbidden: privileged roles can only be assigned by an administrator.", 403);
      }
      const targetRole = role === "TEEN" ? "TEEN" : "PARENT";

      // Enforce that a user/phone number can only have one role
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true, accountStatus: true }
      });

      if (!existingUser) {
        throw new AppError("User not found", 404);
      }

      if (existingUser.accountStatus !== "PENDING_SETUP") {
        throw new AppError("Role cannot be changed after initial setup. A user/phone number can only have one role.", 400);
      }

      // Enforce status and step progression when a role is selected
      const updateData: any = { role: targetRole };
      if (targetRole === "PARENT") {
        updateData.accountStatus = "ACTIVE";
        updateData.onboardingStep = 5;
        updateData.onboardingCompletedAt = new Date();
      }

      const user = await prisma.user.update({
        where: { id: userId },
        data: updateData,
      });
      res.status(200).json({ success: true, role: user.role });
    } catch (error) {
      next(error);
    }
  }

  static async updateProfile(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      const userRole = (req as any).userRole;
      const { displayName, email, pronouns, specialisation, consultationPrice, bio, dateOfBirth, birthMonth, birthYear } = updateProfileSchema.parse(req.body);

      let bMonth = birthMonth;
      let bYear = birthYear;
      if (dateOfBirth) {
        const d = new Date(dateOfBirth);
        if (!isNaN(d.getTime())) {
          bMonth = d.getMonth() + 1;
          bYear = d.getFullYear();
        }
      }

      // Update User email and date of birth
      const userUpdateData: any = {};
      if (email !== undefined) {
        userUpdateData.email = (email === "" || email === null) ? null : email.trim().toLowerCase();
      }
      if (bMonth !== undefined) {
        userUpdateData.birthMonth = bMonth ? Number(bMonth) : null;
      }
      if (bYear !== undefined) {
        userUpdateData.birthYear = bYear ? Number(bYear) : null;
      }

      if (Object.keys(userUpdateData).length > 0) {
        await prisma.user.update({
          where: { id: userId },
          data: userUpdateData
        });
      }

      const isExpert = userRole === 'EXPERT';
      const profileData: any = {};
      if (displayName !== undefined) profileData.displayName = displayName.trim();
      if (pronouns !== undefined) profileData.pronouns = pronouns.trim();

      if (isExpert) {
        if (specialisation !== undefined) profileData.specialisation = specialisation;
        if (consultationPrice !== undefined) {
          profileData.consultationPrice = consultationPrice !== null ? Number(consultationPrice) : null;
        }
        if (bio !== undefined) profileData.bio = bio;
      }

      // Update/Upsert Profile details
      const updatedProfile = await prisma.profile.upsert({
        where: { userId },
        create: {
          userId,
          displayName: displayName || "",
          ...profileData
        },
        update: profileData
      });

      const updatedUser = await prisma.user.findUnique({
        where: { id: userId },
        select: SAFE_USER_SELECT,
      });

      res.status(200).json({
        success: true,
        user: updatedUser,
        profile: updatedProfile,
        email: updatedUser?.email
      });
    } catch (error: any) {
      if (error.code === 'P2002') {
        return res.status(400).json({ error: "Email address is already in use by another account." });
      }
      next(error);
    }
  }

  static async uploadAvatar(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = (req as any).userId || (req as any).user?.id;
      if (!req.file) {
        throw new AppError("No file uploaded", 400);
      }

      // Upload to local storage under 'avatars' folder
      const { url } = await StorageService.uploadFile(req.file.path, "avatars");

      // Update/Upsert Profile with the new avatarUrl
      const updatedProfile = await prisma.profile.upsert({
        where: { userId },
        create: {
          userId,
          displayName: "",
          avatarUrl: url
        },
        update: {
          avatarUrl: url
        }
      });

      res.status(200).json({
        success: true,
        message: "Profile photo uploaded successfully",
        avatarUrl: url,
        profile: updatedProfile
      });
    } catch (error) {
      next(error);
    }
  }
}
