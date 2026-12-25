import 'server-only';

/** The names that fall behind the Wiki's site card, a column at a time, each column's drop and shade. */
export const WIKI_SITE_COLUMNS = [
  { top: -60, color: '#3b3b3b', names: ['韩立', '瑶汐', '白薇', '玄虚', '林雪', '绯月'] },
  { top: -20, color: '#5a5a5a', names: ['苏清雪', '陆雪琪', '紫薇', '曦和', '天妤', '龙傲飞'] },
  { top: -110, color: '#474747', names: ['炎帝', '苏琉璃', '慧空', '林若悠', '慕欣心'] },
  { top: -40, color: '#6e6e6e', names: ['希夷', '王林', '萧玉寒', '魏喑', '长孙镜华'] },
  { top: -90, color: '#3f3f3f', names: ['南宫婉', '白小纯', '石昊', '慕清弦', '齐天麟'] },
  { top: -10, color: '#626262', names: ['凌天辰', '袁战天', '楚星绾', '青木璇', '上官玥'] },
  { top: -70, color: '#4b4b4b', names: ['燕重微', '冥霜儿', '李牧', '晏青', '璃杏', '阴丽华'] },
  { top: -30, color: '#555555', names: ['顾长枫', '柳青螭', '百铃', '风梧音', '金玉满'] },
] as const;

/** The covers that fall behind the Workshop's site card: scenes, not works anyone published. */
export const WORKSHOP_SITE_COLUMNS = [
  {
    top: -70,
    covers: [
      {
        height: 256,
        background: '#2f3a4a',
        viewBox: '0 0 375 500',
        art: '<ellipse cx="160" cy="345" rx="130" ry="130" fill="none" stroke="#84888b" stroke-width="5"/><ellipse cx="160" cy="345" rx="130" ry="45" transform="rotate(-28 160 345)" fill="none" stroke="#84888b" stroke-width="5"/><ellipse cx="160" cy="345" rx="130" ry="45" transform="rotate(32 160 345)" fill="none" stroke="#84888b" stroke-width="5"/><ellipse cx="160" cy="345" rx="130" ry="45" transform="rotate(90 160 345)" fill="none" stroke="#84888b" stroke-width="5"/><circle cx="160" cy="345" r="24" fill="#a9aaa6"/><path d="M50 500 96 482H224L270 500Z" fill="#1c222a"/>',
      },
      {
        height: 240,
        background: '#30393a',
        viewBox: '0 0 400 500',
        art: '<path d="M50 230l9 -16 9 16V440h-18Z M36 440h46v9h-46Z M54 449h10v36h-10Z" fill="#626864"/><path d="M104 160l9 -16 9 16V440h-18Z M90 440h46v9h-46Z M108 449h10v36h-10Z" fill="#858881"/><path d="M160 260l9 -16 9 16V440h-18Z M146 440h46v9h-46Z M164 449h10v36h-10Z" fill="#6d716d"/><path d="M216 200l9 -16 9 16V440h-18Z M202 440h46v9h-46Z M220 449h10v36h-10Z" fill="#95968f"/><path d="M276 290l9 -16 9 16V440h-18Z M262 440h46v9h-46Z M280 449h10v36h-10Z" fill="#626864"/><path d="M330 240l9 -16 9 16V440h-18Z M316 440h46v9h-46Z M334 449h10v36h-10Z" fill="#777a76"/><path d="M0 452C120 430 280 430 400 456V500H0Z" fill="#1d2222"/>',
      },
      {
        height: 192,
        background: '#2b2f45',
        viewBox: '0 0 500 500',
        art: '<path d="M0 0H500V130C420 170 320 110 240 150 180 190 120 130 60 160 30 172 10 160 0 150Z" fill="#1c1e2a"/><path d="M196 140 120 300H178L130 470 280 250H212L262 140Z" fill="#aba9a8"/><path d="M0 500 90 440 200 480 310 430 420 470 500 440V500Z" fill="#191b25"/>',
      },
    ],
  },
  {
    top: -150,
    covers: [
      {
        height: 288,
        background: '#33404d',
        viewBox: '0 0 333 500',
        art: '<circle cx="150" cy="190" r="104" fill="#969a98"/><path d="M40 420 90 372H210L260 420Z M96 372 122 338H178L204 372Z" fill="#232a32"/><path d="M72 420H228V500H72Z" fill="#1c2228"/><path d="M0 500 60 440 110 500Z M190 500 270 420 340 500Z M300 500 360 450 400 480V500Z" fill="#5b646b"/>',
      },
      {
        height: 240,
        background: '#36463d',
        viewBox: '0 0 400 500',
        art: '<circle cx="92" cy="150" r="46" fill="#888f83"/><path d="M0 330 70 215 118 275 190 165 262 290 330 292 400 345V500H0Z" fill="#556258"/><path d="M0 400 84 300 150 372 236 268 330 390 400 330V500H0Z" fill="#2b3730"/><path d="M0 462 120 392 210 450 320 400 400 446V500H0Z" fill="#1e2521"/>',
      },
      {
        height: 240,
        background: '#4d3b2a',
        viewBox: '0 0 400 500',
        art: '<circle cx="170" cy="370" r="92" fill="#817262"/><circle cx="170" cy="238" r="58" fill="#817262"/><path d="M156 150H184V190H156Z" fill="#a49887"/><path d="M118 288H222V304H118Z" fill="#b5aa9a"/><circle cx="170" cy="374" r="44" fill="none" stroke="#362a1f" stroke-width="8"/>',
      },
    ],
  },
  {
    top: -30,
    covers: [
      {
        height: 108,
        background: '#2e2e2c',
        viewBox: '0 0 889 500',
        art: '<path d="M0 330C120 250 210 330 330 268 450 206 560 300 890 214V500H0Z" fill="#4b4a46"/><path d="M0 410C160 330 260 420 420 352 580 286 700 372 890 320V500H0Z" fill="#676560"/><path d="M0 470C200 420 330 474 520 430 690 392 780 440 890 420V500H0Z" fill="#949188"/><circle cx="220" cy="150" r="56" fill="#9e9b91"/>',
      },
      {
        height: 288,
        background: '#4a4038',
        viewBox: '0 0 333 500',
        art: '<path d="M60 60l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M130 30l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M180 120l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M90 170l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M220 220l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M40 250l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M150 270l-26 62" stroke="#7f766c" stroke-width="4"/><path d="M20 400C90 390 130 360 170 310 210 360 260 390 330 400L310 420H40Z" fill="#2a2521"/><path d="M70 420H280V500H70Z" fill="#342d28"/><path d="M150 440H200V500H150Z" fill="#aba397"/>',
      },
      {
        height: 240,
        background: '#4b3a2c',
        viewBox: '0 0 400 500',
        art: '<circle cx="110" cy="130" r="40" fill="#9a8e7f"/><path d="M30 262C110 254 180 254 330 262L316 292H44Z" fill="#807263"/><path d="M74 292H100V500H74Z M260 292H286V500H260Z" fill="#807263"/><path d="M60 326H300V346H60Z" fill="#807263"/><path d="M0 500 100 450H260L400 500Z" fill="#2a221b"/>',
      },
    ],
  },
] as const;
