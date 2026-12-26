-- The name of the file a person picked, shown back to them on their profile. Empty for older uploads.
ALTER TABLE "files" ADD COLUMN "original_name" TEXT;
