import { createClient, type ClickHouseClient } from "@clickhouse/client";
import { Injectable, OnModuleDestroy } from "@nestjs/common";
import type { AnalyticsEvent } from "./analytics-event";
import { createStatements } from "./tables";

/** The connection to ClickHouse. Creates the tables the first time it is used. */
@Injectable()
export class ClickHouseService implements OnModuleDestroy {
  private ready: Promise<ClickHouseClient> | undefined;

  async insertEvents(events: AnalyticsEvent[]): Promise<void> {
    const client = await this.connect();
    await client.insert({ table: "events", values: events, format: "JSONEachRow" });
  }

  /** Values go in `params` and are written in the SQL as {name:Type}, never pasted in. */
  async query<Row>(sql: string, params: Record<string, unknown>): Promise<Row[]> {
    const client = await this.connect();
    const result = await client.query({
      query: sql,
      query_params: params,
      format: "JSONEachRow",
      clickhouse_settings: { output_format_json_quote_64bit_integers: 0 },
    });
    return result.json<Row>();
  }

  async onModuleDestroy() {
    await (await this.ready?.catch(() => undefined))?.close();
  }

  private connect(): Promise<ClickHouseClient> {
    this.ready ??= this.open().catch((error) => {
      // Try afresh next time.
      this.ready = undefined;
      throw error;
    });
    return this.ready;
  }

  private async open(): Promise<ClickHouseClient> {
    const url = process.env.CLICKHOUSE_URL;
    if (!url) throw new Error("CLICKHOUSE_URL is not set.");
    const client = createClient({ url, request_timeout: 10_000 });
    try {
      for (const query of createStatements) await client.command({ query });
    } catch (error) {
      await client.close();
      throw error;
    }
    return client;
  }
}
