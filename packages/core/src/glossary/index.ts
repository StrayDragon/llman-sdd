export {
  GLOSSARY_DIR_REL,
  GLOSSARY_ID_RE,
  GLOSSARY_SCHEMA_HEADER_RE,
  GLOSSARY_SCHEMA_URL,
  GLOSSARY_TERM_SIGIL_RE,
  GlossaryDocumentSchema,
  GlossaryTermSchema,
  hasGlossarySchemaHeader,
  normalizeGlossaryTermKey,
  upsertGlossarySchemaHeader,
  type GlossaryDiscoverIo,
  type GlossaryDocument,
  type GlossaryEntry,
  type GlossaryIssue,
  type GlossaryIssueKind,
  type GlossaryIssueLevel,
  type GlossarySourceFile,
  type GlossaryTerm,
  type GlossaryValidationResult,
} from './schema.ts';
export { discoverGlossaryFiles, findGlossaryTerm, validateGlossarySet } from './validate.ts';
export {
  DEFAULT_GLOSSARY_AGENTS_MD,
  renderGlossaryIndexTable,
  renderGlossaryStarterYaml,
  renderGlossaryTermDetail,
} from './format.ts';
export {
  BUILTIN_GLOSSARY,
  BUILTIN_GLOSSARY_DOMAIN,
  BUILTIN_GLOSSARY_FILE_PATH,
  BUILTIN_TAG_DISPLAY_ORDER,
  BUILTIN_TAG_GUIDANCE,
  builtinGlossaryEntries,
  builtinTagLiterals,
  findBuiltinGlossaryTerm,
  type BuiltinTagGuidance,
} from './builtin.ts';
export {
  GUIDANCE_UNIT_TARGETS,
  findGuidanceUnitDrift,
  guidanceColumnsFor,
  renderSpecTagIndexUnit,
  renderSpecTagsUnit,
  type GuidanceUnitDrift,
  type GuidanceUnitIo,
} from './guidance.ts';
