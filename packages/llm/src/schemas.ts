import { z } from "zod";

// min / max / scale only bound numeric inputs; the ritual ignores them for text,
// and models often leave them out there. Require them for numbers only.
export const InputDomainSchema = z
  .object({
    name: z.string(),
    kind: z.enum(["decimal", "integer", "text"]),
    min: z.number().optional(),
    max: z.number().optional(),
    scale: z.number().optional(),
    maxLength: z.number().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.kind === "text") return;
    for (const key of ["min", "max", "scale"] as const) {
      if (d[key] === undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `Required for ${d.kind} inputs` });
      }
    }
  })
  .transform(({ min, max, scale, maxLength, ...rest }) => ({
    ...rest,
    min: min ?? 0,
    max: max ?? 0,
    scale: scale ?? 0,
    ...(maxLength !== undefined ? { maxLength } : {}),
  }));

export const BusinessRuleSchema = z.object({
  description: z.string(),
  cobolLines: z.array(z.number()),
});

export const OutputFieldSchema = z.object({
  name: z.string(),
  description: z.string(),
  picClause: z.string(),
});

export const ProgramSpecSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputs: z.array(InputDomainSchema),
  outputs: z.array(OutputFieldSchema),
  businessRules: z.array(BusinessRuleSchema),
  numericEdgeCases: z.array(z.string()),
});

export type InputDomain = z.infer<typeof InputDomainSchema>;
export type BusinessRule = z.infer<typeof BusinessRuleSchema>;
export type OutputField = z.infer<typeof OutputFieldSchema>;
export type ProgramSpec = z.infer<typeof ProgramSpecSchema>;
