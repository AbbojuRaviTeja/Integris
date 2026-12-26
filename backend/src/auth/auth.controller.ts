import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { RateLimit } from "../security/rate-limit.guard";
import { AccountSecurityService } from "./account-security.service";
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RefreshTokenDto,
  RegisterDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from "./auth.dto";
import type { AuthenticatedUser } from "./auth.types";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly accountSecurity: AccountSecurityService,
  ) {}

  @Post("register")
  @RateLimit("register")
  @ApiOperation({ summary: "Register a user and create their first workspace" })
  @ApiResponse({ status: 201, description: "Account and workspace created." })
  @ApiResponse({ status: 409, description: "An account with this email already exists." })
  register(@Body() body: RegisterDto) {
    return this.authService.register(body);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Sign in and receive a short-lived access token" })
  @ApiResponse({ status: 200, description: "Authenticated user and workspace returned." })
  @ApiResponse({ status: 401, description: "Invalid email or password." })
  @ApiResponse({ status: 429, description: "Too many wrong passwords; sign-in is paused." })
  login(@Body() body: LoginDto, @Ip() clientAddress: string) {
    return this.authService.login(body, clientAddress);
  }

  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: "Exchange a single-use refresh token for a new token pair" })
  @ApiResponse({ status: 200, description: "New access and refresh tokens returned." })
  @ApiResponse({ status: 401, description: "Refresh token is invalid, expired, or reused." })
  refresh(@Body() body: RefreshTokenDto) {
    return this.authService.refresh(body.refreshToken);
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Revoke the sign-in that a refresh token belongs to" })
  @ApiResponse({ status: 204, description: "Signed out." })
  logout(@Body() body: RefreshTokenDto) {
    return this.authService.logout(body.refreshToken);
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Return the current authenticated workspace session" })
  session(@Req() request: AuthenticatedRequest) {
    return this.authService.getSession(request.auth.userId, request.auth.organizationId);
  }

  @Post("forgot-password")
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit("passwordReset")
  @ApiOperation({ summary: "Email a password reset link (the answer never reveals whether the email has an account)" })
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    await this.accountSecurity.requestPasswordReset(body.email);
    return { message: "If that email has an account, a reset link is on its way." };
  }

  @Post("reset-password")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit("passwordReset")
  @ApiOperation({ summary: "Choose a new password with a reset link; signs out every device" })
  resetPassword(@Body() body: ResetPasswordDto) {
    return this.accountSecurity.resetPassword(body.token, body.password);
  }

  @Post("verify-email")
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit("verifyEmail")
  @ApiOperation({ summary: "Confirm an email address with the emailed link" })
  verifyEmail(@Body() body: VerifyEmailDto) {
    return this.accountSecurity.verifyEmail(body.token);
  }

  @Post("resend-verification")
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(AuthGuard)
  @RateLimit("verifyEmail")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Send the email confirmation link again" })
  async resendVerification(@Req() request: AuthenticatedRequest) {
    await this.accountSecurity.sendVerification(request.auth.userId);
    return { message: "If your email is not confirmed yet, a new link is on its way." };
  }

  @Post("change-password")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  @RateLimit("sensitive")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Change your password; every device is signed out" })
  changePassword(@Req() request: AuthenticatedRequest, @Body() body: ChangePasswordDto) {
    return this.accountSecurity.changePassword(
      request.auth.userId,
      body.currentPassword,
      body.newPassword,
    );
  }

  @Post("logout-all")
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  @RateLimit("sensitive")
  @ApiBearerAuth()
  @ApiOperation({ summary: "Sign out of every device" })
  logoutAll(@Req() request: AuthenticatedRequest) {
    return this.accountSecurity.signOutEverywhere(request.auth.userId);
  }
}
