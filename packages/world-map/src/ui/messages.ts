'use client';

import { defineMessages } from '@daoyuan/i18n/core';

export const messages = defineMessages({
  en: {
    map: 'Map of the Xuantian and immortal realms', mapHelp: 'Drag to move, scroll or pinch to zoom, arrow keys and plus or minus on the keyboard.', wholeWorld: 'Whole world', ascend: 'Up to the immortal realm',
    zoomIn: 'Zoom in', zoomOut: 'Zoom out', characterCount: '{p0} characters', oneCharacter: '1 character', visit: '{p0}, {p1}', index: 'Places', openIndex: 'Show the list of places', closeIndex: 'Hide the list of places',
    search: 'Search places or characters', noMatches: 'No matching places', filterBy: 'Filter by {p0}', back: 'All places',
    noPosition: 'The lore gives no position. The map draws it from “{p0}”.', unplaced: 'position not recorded', wandering: 'It has no fixed place. The map lets it drift, and follows it.', unrecorded: 'Whereabouts unrecorded', unrecordedNote: 'Rogue cultivators and factions the lore gives no seat.',
    openLatitude: 'The lore does not record how far north it lies. It stands on its land’s middle line.', openLongitude: 'The lore does not record how far east it lies. It stands on its land’s middle line.',
    above: 'High above the ground, drawn above its spot.', below: 'Deep under the ground, drawn below its spot.', directionsOnly: 'The lore records its direction, not its distance.',
    distances: 'Recorded distances', residents: 'Characters here', andMore: '{p0} and others, {p1} in all', select: 'Filter by this place', selected: 'Filtering by this place',
    clear: 'Clear', show: 'Show characters ({p0})', selection: 'Selected places', remove: 'Remove {p0}', opening: 'Unrolling the map…',
  },
  zh: {
    map: '玄天界与仙界舆图', mapHelp: '拖动移动，滚轮或双指缩放，键盘方向键与加减号亦可。', wholeWorld: '玄天全图', ascend: '飞升仙界',
    zoomIn: '放大', zoomOut: '缩小', characterCount: '{p0} 位', oneCharacter: '1 位', visit: '{p0}，{p1}', index: '地点', openIndex: '展开地点列表', closeIndex: '收起地点列表',
    search: '搜索地点或人物', noMatches: '没有匹配的地点', filterBy: '按{p0}筛选', back: '全部地点',
    noPosition: '设定未载其方位，图中依「{p0}」绘出。', unplaced: '方位未载', wandering: '行踪不定，在图上四处飘游，镜头会随之而动。', unrecorded: '行踪未载', unrecordedNote: '散修，以及设定未载驻地的势力。',
    openLatitude: '设定未载其南北方位，绘于所在大陆的中线。', openLongitude: '设定未载其东西方位，绘于所在大陆的中线。',
    above: '高悬其地上空，故绘于上方。', below: '深藏其地之下，故绘于下方。', directionsOnly: '设定只载其方位，未载里程。',
    distances: '所载里程', residents: '此地人物', andMore: '{p0}等 {p1} 位', select: '按此地筛选', selected: '已按此地筛选',
    clear: '清空', show: '查看 {p0} 位人物', selection: '已选地点', remove: '移除{p0}', opening: '舆图徐徐展开…',
  },
});
