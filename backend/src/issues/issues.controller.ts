import { BadRequestException, Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import type { Request } from "express";
import { AuthGuard } from "../auth/auth.guard";
import type { AuthenticatedUser } from "../auth/auth.types";
import { RateLimit } from "../security/rate-limit.guard";
import { IssuesService, type Provider } from "./issues.service";

type AuthenticatedRequest = Request & { auth: AuthenticatedUser };

class ConnectDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  project!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(500)
  token!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  baseUrl?: string;

  @IsOptional()
  @IsEmail()
  accountEmail?: string;
}

class CreateIssueDto {
  @IsIn(["GITHUB", "JIRA"])
  provider!: Provider;
}

const providerPattern = /^(github|jira)$/;

@ApiTags("issues")
@ApiBearerAuth()
@UseGuards(AuthGuard)
@Controller()
export class IssuesController {
  constructor(private readonly issues: IssuesService) {}

  @Get("issue-trackers")
  @ApiOperation({ summary: "Connected GitHub and Jira projects (tokens are never returned)" })
  list(@Req() request: AuthenticatedRequest) {
    return this.issues.list(request.auth);
  }

  @Put("issue-trackers/:provider")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Connect GitHub (owner/repo) or Jira with a token (owners and admins)" })
  async connect(@Req() request: AuthenticatedRequest, @Param("provider") provider: string, @Body() body: ConnectDto) {
    if (!providerPattern.test(provider)) throw new BadRequestException("Use github or jira.");
    await this.issues.connect(request.auth, provider.toUpperCase() as Provider, body);
  }

  @Delete("issue-trackers/:provider")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Disconnect and forget the token" })
  async disconnect(@Req() request: AuthenticatedRequest, @Param("provider") provider: string) {
    if (!providerPattern.test(provider)) throw new BadRequestException("Use github or jira.");
    await this.issues.disconnect(request.auth, provider.toUpperCase() as Provider);
  }

  @Get("incidents/:id/issues")
  @ApiOperation({ summary: "Issues already created for an incident" })
  links(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string) {
    return this.issues.linksFor(request.auth, id);
  }

  @Post("incidents/:id/issues")
  @HttpCode(HttpStatus.OK)
  @RateLimit("sensitive")
  @ApiOperation({ summary: "Create a GitHub or Jira issue for an incident (once only)" })
  create(@Req() request: AuthenticatedRequest, @Param("id", ParseUUIDPipe) id: string, @Body() body: CreateIssueDto) {
    return this.issues.createIssue(request.auth, id, body.provider);
  }
}
