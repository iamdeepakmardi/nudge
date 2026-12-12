import { Router, type Router as ExpressRouter } from "express";
import { authMiddleware } from "../../core/middleware/auth.js";
import { createAuthRateLimitMiddleware } from "../../core/middleware/rate-limit.js";
import { validateBody } from "../../core/middleware/validate.js";
import {
  DeleteMeSchema,
  ForgotPasswordSchema,
  LoginSchema,
  LogoutSchema,
  RefreshSchema,
  ResetPasswordSchema,
  SignupSchema,
  UpdateMeSchema,
  VerifyEmailSchema,
  type DeleteMeInput,
  type ForgotPasswordInput,
  type LoginInput,
  type LogoutInput,
  type RefreshInput,
  type ResetPasswordInput,
  type SignupInput,
  type UpdateMeInput,
  type VerifyEmailInput,
} from "./auth.schema.js";
import * as authService from "./auth.service.js";

const router: ExpressRouter = Router();
const authRateLimiter = createAuthRateLimitMiddleware();

router.post("/signup", authRateLimiter, validateBody(SignupSchema), async (req, res) => {
  const result = await authService.signup(req.body as SignupInput);
  res.status(201).json(result);
});

router.post("/login", authRateLimiter, validateBody(LoginSchema), async (req, res) => {
  const result = await authService.login(req.body as LoginInput);
  res.json(result);
});

router.post("/refresh", validateBody(RefreshSchema), async (req, res) => {
  const result = await authService.refresh(req.body as RefreshInput);
  res.json(result);
});

router.post("/logout", authMiddleware, validateBody(LogoutSchema), async (req, res) => {
  const result = await authService.logout(req.user!.sub, req.body as LogoutInput);
  res.json(result);
});

router.post("/verify-email", validateBody(VerifyEmailSchema), async (req, res) => {
  const result = await authService.verifyEmail(req.body as VerifyEmailInput);
  res.json(result);
});

router.post("/resend-verification", authMiddleware, async (req, res) => {
  const result = await authService.resendVerification(req.user!.sub);
  res.json(result);
});

router.post("/forgot-password", authRateLimiter, validateBody(ForgotPasswordSchema), async (req, res) => {
  const result = await authService.forgotPassword(req.body as ForgotPasswordInput);
  res.json(result);
});

router.post("/reset-password", authRateLimiter, validateBody(ResetPasswordSchema), async (req, res) => {
  const result = await authService.resetPassword(req.body as ResetPasswordInput);
  res.json(result);
});

router.get("/me", authMiddleware, async (req, res) => {
  const result = await authService.getMe(req.user!.sub);
  res.json(result);
});

router.patch("/me", authMiddleware, validateBody(UpdateMeSchema), async (req, res) => {
  const result = await authService.updateMe(req.user!.sub, req.body as UpdateMeInput);
  res.json(result);
});

router.delete("/me", authMiddleware, validateBody(DeleteMeSchema), async (req, res) => {
  const result = await authService.deleteMe(req.user!.sub, req.body as DeleteMeInput);
  res.json(result);
});

export default router;
