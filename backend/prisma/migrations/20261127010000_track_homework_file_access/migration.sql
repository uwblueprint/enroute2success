BEGIN;

ALTER TABLE "file_recipients"
    ADD COLUMN "independently_granted" BOOLEAN NOT NULL DEFAULT true;

INSERT INTO "file_recipients" ("file_id", "student_id", "independently_granted")
SELECT DISTINCT attachment."A", homework."receiver", false
FROM "_HomeworkFiles" AS attachment
JOIN "homework" AS homework ON homework."id" = attachment."B"
WHERE homework."sent_at" IS NOT NULL
ON CONFLICT ("file_id", "student_id") DO NOTHING;

COMMIT;
