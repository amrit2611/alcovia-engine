-- CreateEnum
CREATE TYPE "Stage" AS ENUM ('FORM_PENDING', 'APP_LOGIN_PENDING', 'ACTIVE');

-- CreateEnum
CREATE TYPE "TriggerSource" AS ENUM ('RAZORPAY', 'TRIAL');

-- CreateEnum
CREATE TYPE "RecipientRole" AS ENUM ('PARENT', 'STUDENT', 'CRO');

-- CreateEnum
CREATE TYPE "Channel" AS ENUM ('WHATSAPP', 'SMS', 'EMAIL');

-- CreateEnum
CREATE TYPE "Lane" AS ENUM ('PHONE', 'EMAIL');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('STARTED', 'DELIVERED', 'FAILED', 'ABANDONED');

-- CreateTable
CREATE TABLE "system_clock" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "offset_ms" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "system_clock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engine_config" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "quiet_start_minute" INTEGER NOT NULL DEFAULT 1200,
    "quiet_end_minute" INTEGER NOT NULL DEFAULT 480,
    "reminder_gap_minutes" INTEGER NOT NULL DEFAULT 240,
    "max_reminders" INTEGER NOT NULL DEFAULT 3,

    CONSTRAINT "engine_config_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "escalation_rules" (
    "id" TEXT NOT NULL,
    "stage" "Stage" NOT NULL,
    "after_reminders" INTEGER NOT NULL,
    "notify_role" "RecipientRole",
    "template_key" TEXT,
    "flag_attention" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "escalation_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_templates" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "channel" "Channel" NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,

    CONSTRAINT "message_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cros" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT NOT NULL,

    CONSTRAINT "cros_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "students" (
    "id" TEXT NOT NULL,
    "stage" "Stage" NOT NULL DEFAULT 'FORM_PENDING',
    "stage_entered_at" TIMESTAMPTZ(3) NOT NULL,
    "parent_name" TEXT,
    "parent_phone" TEXT NOT NULL,
    "parent_email" TEXT,
    "student_name" TEXT,
    "student_phone" TEXT,
    "student_email" TEXT,
    "grade" TEXT,
    "form_data" JSONB,
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "needs_attention" BOOLEAN NOT NULL DEFAULT false,
    "attention_reason" TEXT,
    "cro_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "triggers" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" "TriggerSource" NOT NULL,
    "payload" JSONB NOT NULL,
    "student_id" TEXT,
    "received_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "triggers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "student_events" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "from_stage" "Stage",
    "to_stage" "Stage",
    "actor" TEXT NOT NULL DEFAULT 'system',
    "data" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "student_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "form_tokens" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "form_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "jobs" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "run_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" TEXT,
    "last_error" TEXT,
    "student_id" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "recipient" "RecipientRole" NOT NULL,
    "lane" "Lane" NOT NULL,
    "channel" "Channel" NOT NULL,
    "to_address" TEXT NOT NULL,
    "template_key" TEXT NOT NULL,
    "variables" JSONB NOT NULL DEFAULT '{}',
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "next_attempt_at" TIMESTAMPTZ(3) NOT NULL,
    "locked_at" TIMESTAMPTZ(3),
    "locked_by" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "delivery_attempts" (
    "id" TEXT NOT NULL,
    "notification_id" TEXT NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "channel" "Channel" NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'STARTED',
    "error" TEXT,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mock_provider_deliveries" (
    "notification_id" TEXT NOT NULL,
    "channel" "Channel" NOT NULL,
    "to_address" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "delivered_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "mock_provider_deliveries_pkey" PRIMARY KEY ("notification_id")
);

-- CreateTable
CREATE TABLE "question_sets" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "questions" JSONB NOT NULL,
    "rules" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "question_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "question_responses" (
    "id" TEXT NOT NULL,
    "student_id" TEXT NOT NULL,
    "question_set_id" TEXT NOT NULL,
    "answers" JSONB NOT NULL,
    "result" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "question_responses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_templates_key_channel_key" ON "message_templates"("key", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "cros_email_key" ON "cros"("email");

-- CreateIndex
CREATE INDEX "students_stage_idx" ON "students"("stage");

-- CreateIndex
CREATE UNIQUE INDEX "triggers_key_key" ON "triggers"("key");

-- CreateIndex
CREATE INDEX "triggers_student_id_idx" ON "triggers"("student_id");

-- CreateIndex
CREATE INDEX "student_events_student_id_created_at_idx" ON "student_events"("student_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "form_tokens_token_hash_key" ON "form_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "form_tokens_student_id_idx" ON "form_tokens"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "jobs_dedupe_key_key" ON "jobs"("dedupe_key");

-- CreateIndex
CREATE INDEX "jobs_status_run_at_idx" ON "jobs"("status", "run_at");

-- CreateIndex
CREATE INDEX "jobs_student_id_idx" ON "jobs"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupe_key_key" ON "notifications"("dedupe_key");

-- CreateIndex
CREATE INDEX "notifications_status_next_attempt_at_idx" ON "notifications"("status", "next_attempt_at");

-- CreateIndex
CREATE INDEX "notifications_student_id_idx" ON "notifications"("student_id");

-- CreateIndex
CREATE UNIQUE INDEX "delivery_attempts_notification_id_attempt_no_key" ON "delivery_attempts"("notification_id", "attempt_no");

-- CreateIndex
CREATE UNIQUE INDEX "question_sets_version_key" ON "question_sets"("version");

-- CreateIndex
CREATE INDEX "question_responses_student_id_idx" ON "question_responses"("student_id");

-- AddForeignKey
ALTER TABLE "students" ADD CONSTRAINT "students_cro_id_fkey" FOREIGN KEY ("cro_id") REFERENCES "cros"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "triggers" ADD CONSTRAINT "triggers_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "student_events" ADD CONSTRAINT "student_events_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "form_tokens" ADD CONSTRAINT "form_tokens_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "delivery_attempts" ADD CONSTRAINT "delivery_attempts_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_responses" ADD CONSTRAINT "question_responses_student_id_fkey" FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "question_responses" ADD CONSTRAINT "question_responses_question_set_id_fkey" FOREIGN KEY ("question_set_id") REFERENCES "question_sets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
