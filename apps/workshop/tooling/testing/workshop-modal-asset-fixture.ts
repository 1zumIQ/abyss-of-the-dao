import type {
  WorkshopDymodWorldbookEntityV1,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/contracts';

/** Shared valid v4 entity fixture for projector and client-renderer tests. */
export const workshopModalTestIds = Object.freeze({
  packageId: 'dlc:daoyuan.cloud_guest',
  version: '1.2.0',
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
  imageUrl: 'https://assets.example/guest.webp',
  alternateImageUrl: 'https://assets.example/guest-night.webp',
});

export function createWorkshopModalTestDocument(): WorkshopDymodWorldbookEntityV1 {
  return {
    displayName: '云海访客',
    worldbook: {
      id: 1,
      keys: ['云海'],
      secondary_keys: [],
      comment: '角色条目',
      content: '## 来自 Workshop 的正文\n\n这是一段词条内容。',
      constant: false,
      selective: true,
      insertion_order: 100,
      enabled: true,
      position: 'before_char',
      use_regex: true,
      extensions: {
        position: 0,
        exclude_recursion: false,
        display_index: 0,
        probability: 100,
        useProbability: true,
        depth: 4,
        selectiveLogic: 0,
        outlet_name: '',
        group: '',
        group_override: false,
        group_weight: 100,
        prevent_recursion: false,
        delay_until_recursion: true,
        scan_depth: null,
        match_whole_words: null,
        use_group_scoring: false,
        case_sensitive: null,
        automation_id: '',
        role: 0,
        vectorized: false,
        sticky: null,
        cooldown: null,
        delay: null,
        match_persona_description: false,
        match_character_description: false,
        match_character_personality: false,
        match_character_depth_prompt: false,
        match_scenario: false,
        match_creator_notes: false,
        triggers: [],
        ignore_budget: false,
      },
    },
    images: [
      {
        url: workshopModalTestIds.imageUrl,
        theme: '默认',
        tags: [],
        comment: '云海立绘',
      },
      {
        url: workshopModalTestIds.alternateImageUrl,
        theme: '夜景',
        tags: ['night'],
      },
    ],
  };
}
