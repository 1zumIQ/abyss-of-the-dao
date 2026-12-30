import { defineMessages, type LocalizedMessages } from '@daoyuan/i18n/core';
import { LOCATIONS } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';

/** A land is called what the map calls it. */
const named = (id: string) => LOCATIONS.get(id)?.name ?? id;

export const messages = defineMessages({
  en: {
    encounters: 'Encounters', close: 'Close the index', count: 'found of {p0}', names: 'Show names', go: 'Go there',
    unmet: 'Not found yet', unmetStar: '{p0}, not found yet', nth: '{p0} of {p1}',
    beiming: 'Northern Snowfield', zhongzhou: 'Central Plains', qingmu: 'Eastern Greenwood', ximo: 'Western Desert', nanli: 'Southern Firelands',
    beyond: 'Immortal Realm · Wall', immortal: 'Immortal Realm', wall: 'The Wall',
  },
  zh: {
    encounters: '奇遇录', close: '合上奇遇录', count: '{p0}中已遇', names: '显示名称', go: '前往',
    unmet: '尚未遇见', unmetStar: '{p0}，尚未遇见', nth: '第{p0}遇',
    beiming: named('beiming'), zhongzhou: named('zhongzhou'), qingmu: named('qingmu'), ximo: named('ximo'), nanli: named('nanli'),
    beyond: '仙界 · 界壁', immortal: '仙界', wall: '界壁',
  },
});

type Description = readonly [name: string, place: string, hint: string];
const scene = ([name, place, hint]: Description, [title, where, action]: Description) =>
  defineMessages({ en: { name, place, hint }, zh: { name: title, place: where, hint: action } });

/** What each encounter is called, where it lies and how it is woken. */
export const descriptions = {
  veins: scene(['Nine Dragon Veins', 'Luoyang', 'Touch three different ridges outside the city walls.'], ['九条龙脉', '神都洛阳', '依次点亮城墙外三条不同的山脊，九脉便会汇入洛阳。']),
  city: scene(['The Buried City', 'Western Desert', 'Tap the broken pillars half buried in the dunes.'], ['沙海古城', '西漠佛国', '轻点沙丘间半埋的断壁残柱，等古城在暮色中重现。']),
  monk: scene(['One Sweep', 'Thunderclap Temple', 'Tap the monk beside the golden trees three times in quick succession.'], ['扫地僧', '大雷音寺', '在金树旁的石阶下，快速连点扫地僧三次。']),
  dragon: scene(['Embers of a Dragon', 'Southern Firelands', 'Tap the skull at the end of the bones coiled around the volcano.'], ['龙骸余火', '南离火洲', '轻点环山龙骨东南端的龙首，观察余火沿脊骨蔓延。']),
  kun: scene(['The Great Kun', 'Northern Sea', 'Tap the dark shape in the sea off the northeastern cape.'], ['北冥巨鲲', '北冥雪原', '轻点东北海岬外的深色鱼影，跟随巨鲲越过雪山。']),
  deer: scene(['The Sleeping Deer', 'Eastern Greenwood', 'Tap the little lake between the antler-shaped ridges.'], ['青木巨鹿', '东极青木域', '轻点鹿角形山脊下的小湖，唤醒沉睡的巨鹿。']),
  army: scene(['The Frozen Host', 'Northern Glacier', 'Tap the spears inside the ice beneath the snowfield.'], ['冰封军阵', '北冥冰川', '轻点雪原下方隐约露出枪尖的冰壁，等冰层崩落。']),
  alchemy: scene(['The Alchemy House', 'Apricot Vale', 'Tap the smoking furnace house beyond the eastern ridge.'], ['丹炉炸鼎', '杏临谷', '轻点东岭外冒着青烟的炼丹房。']),
  web: scene(['The Great Web', 'Eastern Greenwood', 'Pluck a strand between the peaks.'], ['千里蛛网', '东极青木域', '轻点两座山峰间的蛛丝，留意远处的山脊。']),
  moons: scene(['Nine Moons', 'Qingyin Lake', 'Brush or tap the reflections one at a time until the ninth moon appears.'], ['九月映湖', '青音湖', '逐次划过或点破水中的月影，等第九轮月亮浮现。']),
  tenth: scene(['The Tenth Floor', 'Treasury Tower', 'Hold still until lightning reveals the window above the roof, then tap it.'], ['遗忘的十层', '万宝楼', '保持画面静止，等闪电照亮楼顶的窗户，再轻点灯窗。']),
  sunset: scene(['A Frozen Sunset', 'Northern Glacier', 'Tap the amber sun in the ice above the inlet.'], ['冰封的日落', '北冥冰川', '轻点海湾冰壁中凝住的琥珀色夕阳。']),
  fox: scene(['Three Wishes', 'Qingqiu', 'Tap the cub under the pine for each of its three attempts.'], ['小狐化形', '青丘国', '轻点松树下的小狐，每试一次，再点一下。']),
  rabbit: scene(['The Jade Rabbit', 'Moon Palace', 'Hover over the rabbit, move away, then tap it three times quickly.'], ['玉兔捣药', '广寒宫', '靠近玉兔再移开，随后快速连点三次。']),
  shed: scene(['The Shed Skin', 'Jade Springs', 'Tap the glint on the southern bank.'], ['温泉蜕鳞', '碧玉温泉', '轻点南岸石头上反光的那片蛇蜕。']),
  falls: scene(['A Severed Waterfall', 'Kunlun', 'Tap the bright line in the jade waterfall.'], ['一剑断瀑', '昆仑神山', '轻点星池下方玉色瀑布中的一线剑光。']),
  hundred: scene(['The Hundredth Floor', 'Tower of Stars', 'Tap the six stars above the spire.'], ['第一百层', '星辰塔', '轻点塔尖上方的六颗星。']),
  bargain: scene(['A Hasty Bargain', 'Treasury Tower', 'Tap the jade bottle at the stall under the second awning.'], ['御剑逃单', '万宝楼', '轻点下层商铺左起第二顶棚布下的玉瓶。']),
  bottle: scene(['A Letter at Sea', 'Penglai Island', 'Tap the green glass bottle bobbing south of the island.'], ['海上漂流瓶', '蓬莱仙岛', '轻点岛南随波起伏的绿色玻璃瓶。']),
  feather: scene(['A Sinking Feather', 'Xuanming Realm', 'Tap the white feather at the first bend below the palace.'], ['弱水沉羽', '玄冥仙域', '轻点宫阶下第一道河湾中的白羽。']),
  ape: scene(['A Star for the Cub', 'Myriad Beasts', 'Tap the star above the young ape on the red peak.'], ['神猿摘星', '万妖山脉', '轻点赤峰上小猿伸手去摘的星光。']),
  desk: scene(['The Unfinished Map', 'Beyond the Wall', 'Tap the brush on the scroll by the lamplight.'], ['画不完的地图', '界壁之外', '轻点灯下画卷上方的毛笔。']),
  chest: scene(['The Glutton Chest', 'Fallen Saints', 'Tap the chest under the giant ribs and see who hangs in it.'], ['饕餮匣', '陨圣乱墟', '轻点巨肋下的宝箱，看看是谁一头栽在里面。']),
  explosion: scene(['The Explosion', 'Central Plains', 'Tap the glint at the feet of the girl on the ridge west of the pavilion.'], ['爆裂魔法', '中央神州', '轻点望河亭西侧山脊上，少女脚边的那点闪光。']),
  ginseng: scene(['Why Would You Put It Back?', 'Eastern Greenwood', 'Hold the flat stone on the left bank below the falls, then let go. Try it four times.'], ['怎么又放回去了', '东极青木域', '按住瀑布下左岸的扁石，再松手，连试四次。']),
  gourd: scene(['Caught!', 'Lingxu Sect', 'Tap the berry or the little beast on the grass below the stone bridge.'], ['收服成功', '灵墟宗', '轻点石桥下草坡上的浆果或小兽。']),
  suns: scene(['Praise the Sun', 'Flame Realm', 'Tap each of the three suns, in any order and at any pace. Somebody waits for that in the mist south of the gate, and praises them one by one.'], ['赞美太阳', '炎极仙域', '轻点三轮太阳，次序快慢随意。宫门南侧的雾中有人久候，会逐一礼赞。']),
  duel: scene(['Swords Against Gold', 'Sword Mound', 'Tap the glint on the great blade that leans against the cliff west of the heap.'], ['剑丘对王财', '庚金剑冢', '轻点剑丘西侧，斜倚崖壁的巨剑上那道寒光。']),
  link: scene(['Logged In', 'The Northwest Wall', 'Tap the hairline in the blue wall northwest of the snowfield. In the gallery the map then stays open until you have found it a second time.'], ['界壁裂隙', '玄天界 · 界壁', '轻点雪原西北界壁上的那道细隙。在图鉴里，要再寻到它一次，才能收起舆图。']),
  market: scene(['The Night Market', 'World Tree', 'Hover over the four lanterns in the hollow, then move away.'], ['树下夜市', '建木', '靠近树洞里的四盏灯，稍作停留后移开。']),
  skiff: scene(['The Sand Skiff', 'Western Desert', 'Approach the boat as it passes the notch below the stupa.'], ['沙海行舟', '西漠佛国', '等小舟驶过白塔下的缺口，再靠近船身。']),
  wedding: scene(['The Wedding Chair', 'Luoyang', 'Tap the red sedan chair as it crosses the bridge.'], ['桥上花轿', '神都洛阳', '等迎亲队伍走上拱桥，轻点红色花轿。']),
  peak: scene(['The Late Mountain', 'Central Plains', 'Drag the valley back and forth, then tap the lagging peak.'], ['迟到的山神', '中央神州', '来回拖动山谷，再轻点跟不上脚步的双松峰。']),
  isle: scene(['The Falling Island', 'Five Elements Rift', 'Hold still over the red streamer above the gate.'], ['坠落浮岛', '五行碎层', '对准门楼上方的红色飘带，保持画面静止。']),
  cranes: scene(['The Two Cranes', 'Apricot Vale', 'Tap a crane as it flies over the long bridge.'], ['双鹤落果', '杏临谷', '在白鹤盘旋经过长桥时轻点其中一只。']),
  fishing: scene(['The Angler', 'Jiankang', 'Tap the red float when it dips under the water.'], ['柳下垂钓', '建康', '等红色鱼漂沉入水下，立即轻点提竿。']),
  caravan: scene(['The Caravan', 'Western Pass', 'Tap the shadow of a moving camel.'], ['商队换影', '西域山口', '轻点走动的骆驼投在地上的影子。']),
  ferry: scene(['The Empty Ferry', 'Nether River', 'Wait for the ferry, then tap its lantern or hull.'], ['无人摆渡', '黄泉冥河', '等渡船靠岸，轻点船灯或船身。']),
  tails: scene(['The Tenth Tail', 'Qingqiu', 'Brush the pink mist above the bamboo grove.'], ['第十条尾巴', '青丘国', '用指针或手指划过竹林上方的粉色雾气。']),
  practice: scene(['Sword Practice', 'Mount Shu', 'Hold still on the ledge left of the pine and leave room to the west.'], ['御剑初学', '蜀山', '对准老松左侧的山崖，停留片刻，给西侧的飞行留出空间。']),
  woodcutter: scene(['The Rusty Sword', 'Sword Mound', 'Hold still over the ford above the lantern bridge.'], ['锈剑寻主', '庚金剑冢', '对准灯桥上方的浅滩，静候樵夫走来。']),
  peaches: scene(['The Peach Grove', 'Peach Blossom Sect', 'Hold still on the path behind the blue roof.'], ['桃下白头', '桃花宗', '对准青瓦屋脊后的山径，静候桃花落下。']),
  dunes: scene(['Stars in the Sand', 'Endless Sands', 'Swipe quickly across the sunlit ridge between the pavilion and the rocks.'], ['沙下星河', '无垠沙海镜像', '快速划过亭子与黑岩之间向阳的沙脊。']),
  ghosts: scene(['Against the Tide', 'Nether River', 'Watch the red scarf on the western bank below the white lilies.'], ['逆行的亡魂', '黄泉冥河引', '留意西岸白花下，队伍中系着红围巾的亡魂。']),
  footprints: scene(['Footprints in the Sky', 'Northern Snowfield', 'Wait for tracks in the snow, then pan west past the cliff.'], ['踏雪无痕', '北冥雪原', '等雪地上出现脚印，再向西平移，跟着脚印越过悬崖。']),
} satisfies Record<EncounterId, LocalizedMessages<'name' | 'place' | 'hint'>>;
