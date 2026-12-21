-- CreateEnum
CREATE TYPE "golf_handedness" AS ENUM ('left', 'right', 'both');

-- CreateEnum
CREATE TYPE "skill_level" AS ENUM ('beginner', 'intermediate', 'advanced');

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "chess_skill" "skill_level",
ADD COLUMN     "emergency_contact_name" VARCHAR,
ADD COLUMN     "emergency_contact_phone_number" VARCHAR,
ADD COLUMN     "emergency_contact_relationship" VARCHAR,
ADD COLUMN     "golf_handedness" "golf_handedness",
ADD COLUMN     "golf_skill" "skill_level",
ADD COLUMN     "phone_number" VARCHAR;
