'use client';

import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { SAID, type Said } from './art/legend';

export const messages = defineMessages({
  en: {
    details: 'Map details', closeDetails: 'Close map details', detailsLoading: 'Loading details…', detailsFailed: 'Details could not load. Reopen the page to try again.',
    mapHelp: 'Drag to move, scroll to zoom, pick a region or a place to filter', opening: 'Unrolling the map…', resetMap: 'Reset the map', expand: 'Expand to full screen', shrink: 'Shrink to minimap', fold: 'Fold the map away',
    ascend: 'Up to the immortal realm', descend: 'Down to the mortal world', zoom: 'Zoom', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
    show: 'Show {p0} characters', showOne: 'Show 1 character', deselect: 'Deselect',
    sealed: '{p0} (sealed)', rift: 'Touch the rift',
    touch: 'Touch', sight: 'Sight', hearing: 'Hearing', taste: 'Taste', smell: 'Smell', language: 'English', destination: '玄天界',
  },
  zh: {
    details: '地图详情', closeDetails: '关闭地图详情', detailsLoading: '正在加载详情…', detailsFailed: '详情加载失败，请刷新页面重试。',
    mapHelp: '拖动移动，滚轮缩放，点选地域或地点筛选人物', opening: '舆图徐徐展开…', resetMap: '重置舆图', expand: '展开至全屏', shrink: '缩回小图', fold: '收起舆图',
    ascend: '升至仙界', descend: '回到玄天界', zoom: '缩放', zoomIn: '放大', zoomOut: '缩小',
    show: '查看 {p0} 位人物', showOne: '查看 1 位人物', deselect: '取消选择',
    sealed: '{p0}（已封）', rift: '触碰裂隙',
    touch: '触觉', sight: '视觉', hearing: '听觉', taste: '味觉', smell: '嗅觉', language: '简体中文', destination: '玄天界',
  },
});

/** What the login says in the reader's language. All else on it is English. */
export const sayingsOf = (locale: Locale) => Object.fromEntries(SAID.map((said) => [said, translate(messages, locale, said)])) as Readonly<Record<Said, string>>;
