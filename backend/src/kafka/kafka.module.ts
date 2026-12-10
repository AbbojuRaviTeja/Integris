import { Global, Module } from "@nestjs/common";
import { ConsumerHeartbeats } from "./consumer-heartbeats.service";
import { KafkaService } from "./kafka.service";

@Global()
@Module({
  providers: [KafkaService, ConsumerHeartbeats],
  exports: [KafkaService, ConsumerHeartbeats],
})
export class KafkaModule {}
