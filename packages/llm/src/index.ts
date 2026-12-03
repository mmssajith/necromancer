export type {
  InputDomain,
  BusinessRule,
  OutputField,
  ProgramSpec,
} from "./schemas.js";

export {
  InputDomainSchema,
  BusinessRuleSchema,
  OutputFieldSchema,
  ProgramSpecSchema,
} from "./schemas.js";

export {
  createNecromancer,
  extractJson,
  extractTypeScript,
  SpecParseError,
  ResurrectionError,
  typeCheckModule,
} from "./necromancer.js";

// Legacy interface alias kept for reference
export interface Necromancer {
  writeSpec(source: string): Promise<import("./schemas.js").ProgramSpec>;
  resurrect(
    source: string,
    spec: import("./schemas.js").ProgramSpec,
  ): Promise<string>;
}
