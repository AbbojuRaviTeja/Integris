import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { AuthGuard } from "./auth.guard";
import { AuthService } from "./auth.service";
import { LoginDto, RegisterDto } from "./auth.dto";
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
  login(@Body() body: LoginDto) {
    return this.authService.login(body);
  }

  @Get("me")
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Return the current authenticated workspace session" })
  session(@Req() request: AuthenticatedRequest) {
    return this.authService.getSession(request.auth.userId, request.auth.organizationId);
  }
}
