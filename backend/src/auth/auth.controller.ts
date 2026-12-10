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
import { LoginDto, RefreshTokenDto, RegisterDto } from "./auth.dto";
import type { AuthenticatedUser } from "./auth.types";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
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
}
