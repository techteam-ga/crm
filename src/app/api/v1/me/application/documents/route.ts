import { z } from "zod";
import { KYC_MAX_BYTES } from "@/lib/customers";
import { AppError } from "@/server/http/errors";
import { json, protectedRoute } from "@/server/http/handler";
import { uploadOnboardingDocument } from "@/server/services/associate-onboarding";
import { createSupabaseKycStorage } from "@/server/storage/kyc-storage";

/** Upload one onboarding document (multipart: `file`, `documentTypeId`) for the signed-in applicant. Validated by content, size and name. */
export const POST = protectedRoute({}, async ({ session, req }) => {
  const length = Number(req.headers.get("content-length"));
  if (!Number.isFinite(length) || length <= 0)
    throw new AppError(411, "LENGTH_REQUIRED", "The upload size could not be determined.");
  if (length > KYC_MAX_BYTES + 512 * 1024)
    throw new AppError(413, "FILE_TOO_LARGE", "The file is larger than 5 MB.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Malformed upload.");
  }
  const file = form.get("file");
  const typeId = z.uuid().safeParse(form.get("documentTypeId"));
  if (!(file instanceof File))
    throw new AppError(422, "VALIDATION", "Choose a file to upload.", {
      file: ["Choose a file to upload."],
    });
  if (!typeId.success)
    throw new AppError(422, "VALIDATION", "Select a document type.", {
      documentTypeId: ["Select a document type."],
    });
  const doc = await uploadOnboardingDocument(createSupabaseKycStorage(), session.authUserId, {
    documentTypeId: typeId.data,
    file: {
      name: file.name,
      declaredType: file.type,
      bytes: new Uint8Array(await file.arrayBuffer()),
    },
  });
  return json({ document: doc }, 201);
});
