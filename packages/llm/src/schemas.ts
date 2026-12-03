import { z } from "zod";

export const InputDomainSchema = z.object({
  name: z.string(),
  kind: z.enum(["decimal", "integer", "text"]),
  min: z.number(),
  max: z.number(),
  scale: z.number(),
  maxLength: z.number().optional(),
});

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
