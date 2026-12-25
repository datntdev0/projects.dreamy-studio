export type SkillId =
  | 'dreamy-chapter-scripting'
  | 'dreamy-lookbook-description'
  | 'dreamy-storybook-beats'
  | 'dreamy-novel-dictionary';

export interface SkillDefault {
  skill: SkillId;
  description: string;
  content: string;
}

export interface StoredSkillVersion {
  id: string;
  skill: SkillId;
  name: string;
  description: string;
  content: string;
}

export interface SkillVersion extends StoredSkillVersion {
  builtin: boolean;
}

export interface SkillVersionsFile {
  versions: StoredSkillVersion[];
  active: Partial<Record<SkillId, string>>;
}

export type SkillVersionPatch = Partial<Pick<StoredSkillVersion, 'description' | 'content'>>;

export const SKILL_DESCRIPTION_LIMIT = 500;
export const DEFAULT_SKILL_PREFIX = 'default:';

export function defaultVersionId(skill: SkillId): string {
  return `${DEFAULT_SKILL_PREFIX}${skill}`;
}

export function defaultVersion(skill: SkillId, name: string, def?: SkillDefault): SkillVersion {
  return {
    id: defaultVersionId(skill),
    skill,
    name,
    description: def?.description ?? '',
    content: def?.content ?? '',
    builtin: true,
  };
}
