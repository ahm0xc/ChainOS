import { z } from "zod";

export const formTokenInput = z.object({ token: z.string().min(1) });

export const submitFormInput = z.object({
  token: z.string().min(1),
  values: z.record(z.string(), z.unknown()),
});

export type SubmitFormValues = z.infer<typeof submitFormInput>;
