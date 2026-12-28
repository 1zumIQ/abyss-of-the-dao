'use client';

import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { SAID, type Said } from './art/legend';

export const messages = defineMessages({
  en: {
    mapHelp: 'Drag to move, scroll to zoom, pick a region or a place to filter', opening: 'Unrolling the map…', resetMap: 'Reset the map', expand: 'Expand to full screen', shrink: 'Shrink to minimap', fold: 'Fold the map away',
    ascend: 'Up to the immortal realm', descend: 'Down to the mortal world', zoom: 'Zoom', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
    show: 'Show {p0} characters', showOne: 'Show 1 character', deselect: 'Deselect',
    sealed: '{p0} (sealed)', wayOut: 'Find the rift in the northwest wall and touch it again.', rift: 'Touch the rift',
    // In the login, in letters drawn for it: `art/thread-type.ts` has only those that stand here.
    sight: 'Sight', hearing: 'Hearing', taste: 'Taste', smell: 'Smell', touch: 'Touch', motto: '一线入界', bound: 'Destination', destination: '玄天界', tongue: 'Language', language: 'English',
  },
  zh: {
    mapHelp: '拖动移动，滚轮缩放，点选地域或地点筛选人物', opening: '舆图徐徐展开…', resetMap: '重置舆图', expand: '展开至全屏', shrink: '缩回小图', fold: '收起舆图',
    ascend: '升至仙界', descend: '回到玄天界', zoom: '缩放', zoomIn: '放大', zoomOut: '缩小',
    show: '查看 {p0} 位人物', showOne: '查看 1 位人物', deselect: '取消选择',
    sealed: '{p0}（已封）', wayOut: '往西北界壁寻回那道裂隙，再触一次。', rift: '触碰裂隙',
    sight: '视', hearing: '听', taste: '味', smell: '嗅', touch: '触', motto: '一线入界', bound: '目的地', destination: '玄天界', tongue: '语言', language: '简体中文',
  },
});

/** What the login says in a language. */
export const sayingsOf = (locale: Locale) => Object.fromEntries(SAID.map((said) => [said, translate(messages, locale, said)])) as Readonly<Record<Said, string>>;
