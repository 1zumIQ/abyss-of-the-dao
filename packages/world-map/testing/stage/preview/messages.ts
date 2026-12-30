import { defineMessages } from '@daoyuan/i18n/core';
import type { EncounterId } from '../../../src/ui/art/encounters';

export const messages = defineMessages({
  en: {
    title: 'Map scenes', library: 'Scene library', search: 'Search scenes or places', clear: 'Clear search',
    all: 'All', wonders: 'Wonders', encounters: 'Encounters', empty: 'No matching scenes',
    preview: 'Playback', live: 'Interact', previous: 'Previous scene', next: 'Next scene', language: '中文',
    shot: 'Screenshot', record: 'Record', stop: 'Stop & save', captureError: 'Could not save this capture.',
    screen: 'Viewport', desktop: 'Desktop', phone: 'Phone', wide: 'Full HD', retina: 'Retina', fit: 'Fit window',
    renderer: 'Renderer', auto: 'Auto', camera: 'Camera', follow: 'Scene camera', fixed: 'Fixed view',
    terrain: 'Terrain', original: 'Original', changed: 'Changed', position: 'View centre', scale: 'Scale', apply: 'Apply',
    hint: 'In the map', loading: 'Loading scene…', seeking: 'Seeking…', waiting: 'Waiting for artwork…',
    failed: 'Could not draw the scene. Check the local artwork and graphics support.', retry: 'Retry',
    still: 'Software rendering detected. This map has reduced motion.', activated: 'Triggered', ready: 'Explore',
    play: 'Play', pause: 'Pause', back: 'Previous frame', forward: 'Next frame', restart: 'Restart', loop: 'Loop',
    speed: 'Speed', timeline: 'Scene time', jump: 'Go to {p0} s', full: 'Full screen', exit: 'Exit full screen',
    locate: 'Recenter', reset: 'Reset visit', zoomIn: 'Zoom in', zoomOut: 'Zoom out', guides: 'Show hit areas',
    gestures: 'Drag to pan, scroll or pinch to zoom', keys: 'Keyboard shortcuts', close: 'Close',
    leftRight: 'Step one frame', toggle: 'Play or pause', focus: 'Search scenes', expand: 'Toggle full screen',
    noVideo: 'This browser cannot record the canvas.', noCodec: 'This scene needs a browser with AV1 or HEVC video decoding.',
    iceHint: 'Tap the exposed ranks to send a light across the spears.', deerHint: 'Tap the mountain above the coast to wake the deer again.',
  },
  zh: {
    title: '舆图彩蛋', library: '场景目录', search: '搜索彩蛋、地点或 ID', clear: '清空搜索',
    all: '全部', wonders: '奇观', encounters: '邂逅', empty: '没有找到匹配的场景',
    preview: '动画预览', live: '真实交互', previous: '上一个场景', next: '下一个场景', language: 'EN',
    shot: '截图', record: '录制', stop: '停止并保存', captureError: '无法保存，请重试。',
    screen: '画面尺寸', desktop: '桌面', phone: '手机', wide: '全高清', retina: '高清桌面', fit: '适应窗口',
    renderer: '渲染器', auto: '自动', camera: '镜头', follow: '自动镜头', fixed: '固定视角',
    terrain: '地貌', original: '原始地貌', changed: '变化后', position: '视图中心', scale: '缩放', apply: '应用',
    hint: '触发方式', loading: '正在绘制场景…', seeking: '正在定位…', waiting: '正在加载画面…',
    failed: '场景绘制失败，请检查本地素材和浏览器的图形支持。', retry: '重试',
    still: '当前浏览器使用软件渲染，地图已减少动态效果。', activated: '已触发', ready: '自由探索',
    play: '播放', pause: '暂停', back: '上一帧', forward: '下一帧', restart: '从头播放', loop: '循环播放',
    speed: '播放速度', timeline: '场景时间', jump: '跳到第 {p0} 秒', full: '全屏', exit: '退出全屏',
    locate: '回到触发点', reset: '重新进入地图', zoomIn: '放大', zoomOut: '缩小', guides: '显示触发区域',
    gestures: '拖动平移，滚轮或双指缩放', keys: '键盘快捷键', close: '关闭',
    leftRight: '逐帧查看', toggle: '播放或暂停', focus: '搜索场景', expand: '切换全屏',
    noVideo: '当前浏览器不支持录制画布。', noCodec: '此场景需要浏览器支持 AV1 或 HEVC 视频解码。',
    iceHint: '轻点冰壁中露出的军阵，让寒光沿枪尖传开。', deerHint: '轻点海岸上方的鹿形山岭，再次唤醒巨鹿。',
  },
});

type Description = readonly [name: string, place: string, hint: string, summary: string];
const describe = ([name, place, hint, summary]: Description) => ({ name, place, hint, summary });
const scene = (en: Description, zh: Description) => defineMessages({ en: describe(en), zh: describe(zh) });

export const descriptions = {
  veins: scene(
    ['Nine Dragon Veins', 'Luoyang', 'Touch three different ridges outside the city walls.', 'Nine dragons gather, and the dynasty prospers.'],
    ['九龙朝阙', '神都洛阳', '神都之外，山脉纵横。寻三处龙气初显之地，引其归城。', '九龙汇聚，皇道昌隆。'],
  ),
  city: scene(
    ['The Buried City', 'Western Desert', 'Tap the broken pillars half buried in the dunes.', 'One dream, a thousand years in the waking world.'],
    ['一枕黄沙', '西漠佛国', '须弥山西南，半截残柱，竟映出昔日城阙的轮廓。', '大梦一场，人间千年。'],
  ),
  monk: scene(
    ['One Sweep', 'Thunderclap Temple', 'Tap the monk beside the golden trees three times in quick succession.', 'One sweep on the steps stirs a thousand miles of sand.'],
    ['扫地僧', '大雷音寺', '金树阶前，老僧扫叶。趁落叶未定，连唤他三声。', '阶前一帚，万里风沙。'],
  ),
  dragon: scene(
    ['Embers of a Dragon', 'Southern Firelands', 'Tap the skull at the end of the bones coiled around the volcano.', 'The bones are mountains now. The fire still burns.'],
    ['上古余烬', '南离火洲', '火山脚下，巨龙空洞的眼窝中偶有余烬明灭。', '骨已成山，火犹未尽。'],
  ),
  kun: scene(
    ['Big Fat Fish', 'Northern Sea', 'Tap the dark shape in the sea off the northeastern cape.', 'Too big for one pot~'],
    ['大肥鱼', '北冥雪原', '北冥之海，深水之下，偶有琥珀色的微光亮起。', '一锅炖不下~'],
  ),
  deer: scene(
    ['A Deer in the Deep Woods', 'Eastern Greenwood', 'Tap the little lake between the antler-shaped ridges.', 'With each breath, forests bloom and fade, rivers rise and fall.'],
    ['林深见鹿', '东极青木域', '林风忽止，飞鸟惊起，湖水之下似有一双眼睛。', '一呼一吸之间，草木荣枯，江河涨落。'],
  ),
  army: scene(
    ['Ten Thousand Years of Frost', 'Northern Glacier', 'Tap the spears inside the ice beneath the snowfield.', 'Five centuries ago, Yaoxi left the Moon Palace alone. A million soldiers have yet to advance a single step.'],
    ['万载霜封', '北冥冰川', '风雪稍歇时，冰壁深处似有残旗与枪影。', '五百年前，瑶汐独出广寒宫。百万魔兵，至今未进半步。'],
  ),
  alchemy: scene(
    ['Ninefold Elixir of Restoration', 'Apricot Vale', 'Tap the smoking furnace house beyond the eastern ridge.', 'At least it restored the house.'],
    ['九转还原丹', '杏临谷', '杏临谷东，孤松旁有一丹房。炉火渐旺，青烟渐浓。', '至少房子还原了。'],
  ),
  web: scene(
    ['The Great Web', 'Eastern Greenwood', 'Pluck a strand between the peaks.', 'A strand quivers. Far beyond the ridge, something answers.'],
    ['一线惊山', '东极青木域', '五色谷以东，雨过群峰，露珠竟悬在两山之间。', '丝动千里，山后有应。'],
  ),
  moons: scene(
    ['Nine Moons', 'Qingyin Lake', 'Brush or tap the reflections one at a time until the ninth moon appears.', 'The moon waxes and wanes. So does a carp’s appetite.'],
    ['九月映湖', '青音湖', '青音湖上，三舟围月。波平再拂，直至九月同辉。', '月有盈亏，鱼有饥饱。'],
  ),
  tenth: scene(
    ['The Tenth Floor', 'Treasury Tower', 'Hold still until lightning reveals the window above the roof, then tap it.', 'Shh.'],
    ['账外一层', '万宝楼', '万宝楼顶，静候雷光。九层飞檐之上，似有一窗灯火。', '嘘。'],
  ),
  sunset: scene(
    ['A Frozen Sunset', 'Northern Glacier', 'Tap the amber sun in the ice above the inlet.', 'Good night, Beiming.'],
    ['冰封的日落', '北冥冰川', '北冥西岸，海湾尽头的幽蓝冰壁中，凝着一轮琥珀色的斜阳。', '晚安，北冥。'],
  ),
  fox: scene(
    ['A Fox Comes of Age', 'Qingqiu', 'Tap the cub under the pine for each of its three attempts.', 'In Qingqiu she grew, unknown to the world.'],
    ['有狐初长成', '青丘国', '青丘南溪，孤松石灯之间，有狐习化形。一唤一变，凡三回。', '养在青丘人未识。'],
  ),
  rabbit: scene(
    ['Waiting for a Rabbit', 'Moon Palace', 'Hover over the rabbit, move away, then tap it three times quickly.', 'Quick as a mortar.'],
    ['守株待兔', '广寒宫', '广寒宫前，桂花随杵而落。循花寻兔，连叩三声。', '动若药臼。'],
  ),
  shed: scene(
    ['In the Jade Depths', 'Jade Springs', 'Tap the glint on the southern bank.', 'One ripple on the surface. What lies beneath?'],
    ['碧玉深处', '碧玉温泉', '碧玉温泉南岸，矮松之右，白石上有一抹鳞光探入水中。', '水面一纹，池底何物？'],
  ),
  falls: scene(
    ['A Severed Waterfall', 'Kunlun', 'Tap the bright line in the jade waterfall.', 'Draw a blade to cut the stream, and the water runs all the faster.'],
    ['一剑断瀑', '昆仑神山', '昆仑三十六瀑皆向下，唯有一线寒光横过水帘。', '抽刀断水水更流'],
  ),
  hundred: scene(
    ['The Hundredth Floor', 'Tower of Stars', 'Tap the silver tip of the spire beneath the six stars.', 'Stars for rafters, the long night for tiles.'],
    ['摘星', '星辰塔', '塔顶飞雪不息，唯有六星不动。六星之下，银针微明。', '繁星为梁，长夜作瓦。'],
  ),
  bargain: scene(
    ['A Moment, Fellow Cultivator', 'Treasury Tower', 'Tap the jade bottle at the stall under the second awning.', 'You haven’t paid yet.'],
    ['道友请留步', '万宝楼', '万宝楼下，左起第二棚。白衣客伸出两指，掌柜摇头，案上玉瓶微明。', '您还没结账。'],
  ),
  bottle: scene(
    ['As If You Were Here', 'Penglai Island', 'Tap the green glass bottle bobbing south of the island.', 'A letter crosses the sea. A lamp in the window says all is well.'],
    ['见字如面', '蓬莱仙岛', '仙岛南桥之外，白花映海，一只碧色琉璃瓶随潮浮沉。', '一纸越沧海，一灯报平安。'],
  ),
  feather: scene(
    ['A Sinking Feather', 'Xuanming Realm', 'Tap the white feather at the first bend below the palace.', 'A white feather sinks past the palaces of dynasties long gone.'],
    ['羽落九幽', '玄冥仙域', '双拱桥右，斜松之前，弱水之上竟有白羽未沉。', '一片白羽，沉过几朝宫阙。'],
  ),
  ape: scene(
    ['I Want That One!', 'Myriad Beasts', 'Tap the young ape reaching for a star on the red peak.', 'Okay.'],
    ['我要那个！', '万妖山脉', '万妖山巅，赤金裸露之处，有只小猿正踮脚够着什么。', '好。'],
  ),
  desk: scene(
    ['The Unfinished Map', 'Beyond the Wall', 'Tap the brush on the scroll by the lamplight.', 'Stop zooming in! I can’t draw that fast.'],
    ['收工！', '界壁之外', '越过东极青木域的东南海角，界壁彼端似有灯火未熄。', '别再放大了，画不过来了。'],
  ),
  chest: scene(
    ['The Glutton Chest', 'Fallen Saints', 'A red chest stirs beneath the giant ribs. Even if there’s only a one-in-a-hundred chance…', 'Nobody knows treasure chests better than I do.'],
    ['葬送的温小暖', '陨圣乱墟', '巨骨之下，红匣微动。即便只有百分之一的可能……', '没有人比我更懂宝箱'],
  ),
  explosion: scene(
    ['The Explosion', 'Central Plains', 'Northeast of Luoyang, west of Wanghe Pavilion, a girl with a demon blade stands between two pines. A glint of light dances at her feet.', 'CanCan Explosion!!!'],
    ['为美好的玄天界献上祝福！', '中央神州', '神都东北，望河亭西。两松之间，有少女负魔剑而立，足下微光隐现。', 'CanCan Explosion!!!'],
  ),
  ginseng: scene(
    ['Why Would You Put It Back?', 'Eastern Greenwood', 'In the Greenwood, on the left bank below the falls, something is trapped under a stone. Give it a lift. Or several.', 'Bonk!'],
    ['呀哈哈！', '东极青木域', '青木域中，飞瀑左岸。有物困于石下，举手之劳，何妨多举几回。', '咚！'],
  ),
  gourd: scene(
    ['Caught!', 'Lingxu Sect', 'A wild little beast appeared under the stone bridge at Lingxu Sect!', 'I choose you!'],
    ['Getto Daze', '灵墟宗', '灵墟宗，石桥下。野生的小兽出现了！', '就决定是你了！'],
  ),
  suns: scene(
    ['Praise the Sun', 'Flame Realm', 'Faith plays no favourites, my friend.', '\\ [T] /'],
    ['赞美太阳太阳太阳', '炎极仙域', '道友，信仰可不能偏心。', '\\ [T] /'],
  ),
  duel: scene(
    ['Swords Against Gold', 'Sword Mound', 'The blades lie broken, yet their spirit lingers. On the western cliff, one sword still longs to sing.', 'Clink clang, clink clang!'],
    ['剑所天成', '庚金剑冢', '残锋遍野，剑意未消。西侧绝壁之上，尚有一剑欲鸣。', '叮叮当当叮叮当当'],
  ),
  link: scene(
    ['Logged In', 'The Northwest Wall', 'Through a rift in the sky, a thread of light flows against the current.', 'Da da da da da'],
    ['渊神，启动！', '玄天界 · 界壁', '天幕有隙，流光逆行。', '哒哒哒哒哒'],
  ),
  market: scene(
    ['Acorns Accepted Here', 'World Tree', 'Hover over the four lanterns in the hollow, then move away.', 'Here, too, the lamps are lit and life goes on.'],
    ['橡子通宝', '建木', '建木根下，四灯相望。人近灯熄，人去市开。', '此间烟火，亦是人间。'],
  ),
  skiff: scene(
    ['Like a Fish in Water', 'Western Desert', 'Approach the boat as it passes the notch below the stupa.', 'A sea of sand is still a sea.'],
    ['如鱼得水', '西漠佛国', '古城以南，白塔脚下。待一叶扁舟驶出沙隙，近前问渡。', '沙海也是海。'],
  ),
  wedding: scene(
    ['Here Comes the Bride', 'Luoyang', 'Tap the red sedan chair as it crosses the bridge.', 'May joy fill her new home.'],
    ['之子于归', '神都洛阳', '神都西南，拱桥之上。一灯引四人，红轿过桥时，不妨道声喜。', '宜其室家。'],
  ),
  peak: scene(
    ['The Foot of the Mountain', 'Central Plains', 'Drag the valley back and forth, then tap the lagging peak.', 'It really does have feet.'],
    ['山脚', '中央神州', '蜀山以东，往复移卷。双松小峰，似乎总慢上半步。', '原来真有。'],
  ),
  isle: scene(
    ['The Falling Island', 'Five Elements Rift', 'Hold still over the red streamer above the gate.', 'No sky above, no ground below.'],
    ['五行皆空', '五行碎层', '天陨坑东门之上，红绸轻扬。且驻足，看那几块碎石落往何处。', '上不着天，下不着地。'],
  ),
  cranes: scene(
    ['Two Cranes Quarrel', 'Apricot Vale', 'Tap a crane as it flies over the long bridge.', 'The herb basket wins.'],
    ['双鹤相争', '杏临谷', '湮丹宗下，两亭一桥。白鹤争逐，待其掠过桥头，轻惊一羽。', '药篓得利。'],
  ),
  fishing: scene(
    ['A Willing Catch', 'Jiankang', 'Tap the red float when it dips under the water.', 'Never go home empty-handed.'],
    ['愿者上钩', '建康', '建康城外，柳下垂纶。红漂没水之际，正是提竿之时。', '永不空军'],
  ),
  caravan: scene(
    ['Inseparable', 'Western Pass', 'Tap the shadow of a moving camel.', 'Sometimes.'],
    ['形影不离', '西域山口', '西域山口，黄沙漫道。两支商队相向而行，却只闻一阵驼铃。', '偶尔。'],
  ),
  ferry: scene(
    ['Night Crossing', 'Nether River', 'Wait for the ferry, then tap its lantern or hull.', 'The travellers stay ashore. Their shadows cross to the underworld.'],
    ['黄泉夜渡', '黄泉冥河', '黄泉东岸，白花成双，三客候舟。待船靠岸，轻叩船舷。', '人留此岸，影赴黄泉。'],
  ),
  tails: scene(
    ['The Tenth Tail', 'Qingqiu', 'Brush the pink mist above the bamboo grove.', 'I thought you said nine tails?'],
    ['青丘十尾', '青丘国', '青丘白殿以北，轻拂幻音竹上的桃花瘴，雾中似有物相随。', '说好的九尾呢？'],
  ),
  practice: scene(
    ['The Hard Road to Shu', 'Mount Shu', 'Hold still on the ledge left of the pine and leave room to the west.', 'That wasn’t so hard!'],
    ['蜀道难', '蜀山', '蜀山瀑下，老松左畔。且待浮峰停稳，往西多留一片云。', '也不是那么难!'],
  ),
  woodcutter: scene(
    ['A Chance at Immortality', 'Sword Mound', 'Hold still over the ford above the lantern bridge.', 'I already have an axe.'],
    ['仙缘', '庚金剑冢', '庚金剑冢，灯桥上游。隔溪稍候，自有负薪人来。', '我有斧子了。'],
  ),
  peaches: scene(
    ['Take My Hand', 'Peach Blossom Sect', 'Hold still on the path behind the blue roof.', 'And grow old with me.'],
    ['执子之手', '桃花宗', '两座石桥，一径桃花。且在青瓦檐后，静候落英。', '与子偕老。'],
  ),
  dunes: scene(
    ['Stars in the Sand', 'Endless Sands', 'Swipe quickly across the sunlit ridge between the pavilion and the rocks.', 'A grain of sand, a sea of stars.'],
    ['沙下星河', '无垠沙海镜像', '无垠沙海的南缘，流沙之下似有星芒，一挥即现。', '一粒尘沙，一方星海。'],
  ),
  ghosts: scene(
    ['One Last Tie', 'Nether River', 'Watch the red scarf on the western bank below the white lilies.', 'The others walk on to the next life. One runs back to this one.'],
    ['尘缘未了', '黄泉冥河引', '黄泉西岸，白花之下。众魂缓行，且看那一抹红去往何处。', '众魂赴来世，一人追此生。'],
  ),
  footprints: scene(
    ['Tracks in the Snow', 'Northern Snowfield', 'Wait for tracks in the snow, then pan west past the cliff.', 'No traveller in sight, only the path they took.'],
    ['踏雪有痕', '北冥雪原', '西海之滨，雪上偶现一行浅印。趁风雪未至，随行一程。', '不见来人，唯见去路。'],
  ),
} satisfies Record<EncounterId, ReturnType<typeof scene>>;
