CREATE TABLE "external_ingest_events" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"user_id" varchar(32) NOT NULL,
	"outcome" varchar(24) NOT NULL,
	"reason" varchar(40),
	"matched_by" varchar(24),
	"merchant" varchar(120),
	"card_name" varchar(120),
	"amount_cents" integer,
	"account_id" varchar(32),
	"account_name" varchar(120),
	"transaction_id" varchar(32),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "external_ingest_events" ADD CONSTRAINT "external_ingest_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_ingest_events" ADD CONSTRAINT "external_ingest_events_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "external_ingest_events" ADD CONSTRAINT "external_ingest_events_transaction_id_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "external_ingest_events_user_created_idx" ON "external_ingest_events" USING btree ("user_id","created_at");