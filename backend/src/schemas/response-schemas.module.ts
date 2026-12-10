import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ResponseSchemasController } from "./response-schemas.controller";
import { ResponseSchemasService } from "./response-schemas.service";

@Module({
  imports: [AuthModule],
  controllers: [ResponseSchemasController],
  providers: [ResponseSchemasService],
})
export class ResponseSchemasModule {}
