import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ExpectedResponseController } from "./expected-response.controller";
import { ResponseSchemasController } from "./response-schemas.controller";
import { ResponseSchemasService } from "./response-schemas.service";

@Module({
  imports: [AuthModule],
  controllers: [ResponseSchemasController, ExpectedResponseController],
  providers: [ResponseSchemasService],
})
export class ResponseSchemasModule {}
