CREATE TABLE "admin_users" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"password_hash" text NOT NULL,
	"must_change_password" boolean DEFAULT true NOT NULL,
	"session_version" integer DEFAULT 1 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "site_access_daily" (
	"day" date NOT NULL,
	"route" varchar(64) NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_access_daily_day_route_pk" PRIMARY KEY("day","route")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "site_access_daily_day_idx" ON "site_access_daily" USING btree ("day");--> statement-breakpoint
INSERT INTO "admin_users" ("id", "username", "password_hash", "must_change_password", "session_version", "active")
VALUES ('adm_seed_initial_000000000000001', 'admin', '$2b$10$pF88dwsepxY7g3WA1nAGMuG723NkfJPiHPgvxqo.p/bLuk7MOw5Fi', true, 1, true)
ON CONFLICT ("username") DO NOTHING;
