import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
    MUSIC_PLATFORMS,
    musicApiUrl,
    musicSongUrl,
    normalizeMusicServer,
    parseMusicLink,
} from '../src/utils/content/musicPlatform.ts';

test('音乐卡片平台：默认与别名归一化', () => {
    assert.equal(MUSIC_PLATFORMS.length, 5);
    assert.equal(normalizeMusicServer('netease'), 'netease');
    assert.equal(normalizeMusicServer(' QQ '), 'tencent');
    assert.equal(normalizeMusicServer('KUGOU'), 'kugou');
    assert.equal(normalizeMusicServer('kuwo'), 'kuwo');
    assert.equal(normalizeMusicServer('baidu'), 'baidu');
    assert.equal(normalizeMusicServer('unknown'), null);
    assert.equal(normalizeMusicServer(''), null);
    assert.equal(normalizeMusicServer(undefined), null);
});

test('音乐卡片平台：歌曲跳转链接', () => {
    assert.equal(
        musicSongUrl('netease', '30431366'),
        'https://music.163.com/#/song?id=30431366',
    );
    assert.equal(
        musicSongUrl('tencent', '0039MnYb0qxYhV'),
        'https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV',
    );
    assert.equal(
        musicSongUrl('kugou', 'ABC123'),
        'https://www.kugou.com/song/#hash=ABC123',
    );
    assert.equal(
        musicSongUrl('kuwo', '6168313'),
        'https://www.kuwo.cn/play_detail/6168313',
    );
    assert.equal(
        musicSongUrl('baidu', 'T10065404772'),
        'https://music.taihe.com/song/T10065404772',
    );
});

test('音乐卡片 API：播放直链默认 320 码率并编码参数', () => {
    const parsed = new URL(musicApiUrl('kugou', 'url', 'abc/123'));
    assert.equal(parsed.origin + parsed.pathname, 'https://open.motues.top/music');
    assert.equal(parsed.searchParams.get('server'), 'kugou');
    assert.equal(parsed.searchParams.get('type'), 'url');
    assert.equal(parsed.searchParams.get('id'), 'abc/123');
    assert.equal(parsed.searchParams.get('br'), '320');

    const cover = new URL(musicApiUrl('netease', 'cover', '30431366'));
    assert.equal(cover.searchParams.get('type'), 'cover');
    assert.equal(cover.searchParams.get('br'), null);
});

test('音乐链接识别：五个平台的常见歌曲链接', () => {
    const cases = [
        ['netease', '30431366', 'https://music.163.com/#/song?id=30431366'],
        ['netease', '30431366', 'https://music.163.com/song?id=30431366&userid=1'],
        ['netease', '30431366', 'https://y.music.163.com/m/song?id=30431366'],
        ['netease', '30431366', 'music.163.com/song?id=30431366'],
        ['tencent', '0039MnYb0qxYhV', 'https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV'],
        ['tencent', '0039MnYb0qxYhV', 'https://y.qq.com/n/yqq/song/0039MnYb0qxYhV.html'],
        ['tencent', '0039MnYb0qxYhV', 'https://i.y.qq.com/v8/playsong.html?songmid=0039MnYb0qxYhV'],
        ['tencent', '0039MnYb0qxYhV', 'https://y.qq.com/#type=song&mid=0039MnYb0qxYhV'],
        ['kugou', 'ABC123', 'https://www.kugou.com/song/#hash=ABC123&album_id=1'],
        ['kuwo', '6168313', 'https://www.kuwo.cn/play_detail/6168313?from=share'],
        ['kuwo', '6168313', 'https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=6168313'],
        ['baidu', 'T10065404772', 'https://music.taihe.com/song/T10065404772'],
        ['baidu', 'T10065404772', 'https://music.baidu.com/song/T10065404772'],
    ];
    for (const [server, id, link] of cases) {
        const url = /^https?:\/\//i.test(link) ? link : `https://${link}`;
        assert.deepEqual(parseMusicLink(link), { kind: 'recognized', server, id, url }, link);
    }
});

test('音乐链接识别：分享文案与无协议链接', () => {
    assert.deepEqual(
        parseMusicLink('分享单曲: https://music.163.com/song?id=30431366&userid=1 (来自@网易云音乐)'),
        {
            kind: 'recognized',
            server: 'netease',
            id: '30431366',
            url: 'https://music.163.com/song?id=30431366&userid=1',
        },
    );
    assert.deepEqual(
        parseMusicLink('分享歌曲 https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV（来自QQ音乐）'),
        {
            kind: 'recognized',
            server: 'tencent',
            id: '0039MnYb0qxYhV',
            url: 'https://y.qq.com/n/ryqq/songDetail/0039MnYb0qxYhV',
        },
    );
    assert.deepEqual(
        parseMusicLink('www.kugou.com/song/#hash=ABC123'),
        {
            kind: 'recognized',
            server: 'kugou',
            id: 'ABC123',
            url: 'https://www.kugou.com/song/#hash=ABC123',
        },
    );
});

test('音乐链接识别：普通 ID 不视为链接', () => {
    assert.deepEqual(parseMusicLink('30431366'), { kind: 'none' });
    assert.deepEqual(parseMusicLink('0039MnYb0qxYhV'), { kind: 'none' });
    assert.deepEqual(parseMusicLink('   '), { kind: 'none' });
});

test('音乐链接识别：不支持的平台与无法识别的链接', () => {
    assert.deepEqual(parseMusicLink('https://open.spotify.com/track/abc'), {
        kind: 'unsupported',
        url: 'https://open.spotify.com/track/abc',
    });
    assert.deepEqual(parseMusicLink('open.spotify.com/track/abc'), {
        kind: 'unsupported',
        url: 'https://open.spotify.com/track/abc',
    });
    assert.deepEqual(parseMusicLink('https://v.qq.com/x/page/abc.html'), {
        kind: 'unsupported',
        url: 'https://v.qq.com/x/page/abc.html',
    });
    assert.deepEqual(parseMusicLink('https://music.163.com/playlist?id=123'), {
        kind: 'unrecognized',
        url: 'https://music.163.com/playlist?id=123',
        server: 'netease',
    });
    assert.deepEqual(parseMusicLink('https://music.163.com/song?id=abc'), {
        kind: 'unrecognized',
        url: 'https://music.163.com/song?id=abc',
        server: 'netease',
    });
    assert.deepEqual(parseMusicLink('https://www.kugou.com/'), {
        kind: 'unrecognized',
        url: 'https://www.kugou.com/',
        server: 'kugou',
    });
    assert.deepEqual(parseMusicLink('https://www.kuwo.cn/album_detail/1'), {
        kind: 'unrecognized',
        url: 'https://www.kuwo.cn/album_detail/1',
        server: 'kuwo',
    });
    assert.deepEqual(parseMusicLink('https://music.taihe.com/album/1'), {
        kind: 'unrecognized',
        url: 'https://music.taihe.com/album/1',
        server: 'baidu',
    });
    assert.deepEqual(parseMusicLink('https://'), {
        kind: 'unrecognized',
        url: 'https://',
        server: null,
    });
});

test('音乐卡片平台图标：五个平台都有独立图标与深浅配色', () => {
    const css = readFileSync(new URL('../src/styles/music-player.css', import.meta.url), 'utf8');
    const icons = new Map();
    for (const { server } of MUSIC_PLATFORMS) {
        const rule = new RegExp(
            `\\.card-music\\[data-music-server="${server}"\\] \\.music-card::before \\{([^}]*)\\}`,
        ).exec(css);
        assert.ok(rule, `${server} 缺少平台图标规则`);
        const iconData = /--music-platform-icon:\s*url\("data:image\/svg\+xml,([^"]+)"\);/.exec(rule[1])?.[1];
        assert.ok(iconData, `${server} 缺少图标 data URI`);
        assert.doesNotMatch(iconData, /#/, `${server} 图标 data URI 里的 # 需要编码`);
        const svg = decodeURIComponent(iconData);
        assert.match(svg, /^<svg /, `${server} 图标不是合法的 SVG data URI`);
        assert.match(svg, /viewBox='/);
        assert.match(rule[1], /--music-platform-color:\s*#[0-9a-f]{6};/i, `${server} 缺少平台颜色`);
        const dark = new RegExp(
            `\\[data-theme="dark"\\] \\.card-music\\[data-music-server="${server}"\\] \\.music-card::before \\{([^}]*)\\}`,
        ).exec(css);
        assert.ok(dark, `${server} 缺少深色主题配色`);
        assert.match(dark[1], /--music-platform-color:\s*#[0-9a-f]{6};/i, `${server} 缺少深色平台颜色`);
        icons.set(server, svg);
    }
    assert.equal(new Set(icons.values()).size, MUSIC_PLATFORMS.length, '各平台图标不应相同');
    // QQ 音乐必须用 QQ 音乐标志，而不是 QQ 企鹅
    assert.match(icons.get('tencent'), /M123\.8 104/);
    assert.doesNotMatch(icons.get('tencent'), /M21\.395 15\.035/);
    // 百度音乐（现千千音乐）不再使用百度爪印
    assert.doesNotMatch(icons.get('baidu'), /M9\.154 0C7\.71/);
});

test('音乐卡片：播放按钮包含重播图标', async () => {
    const { MusicCardComponent } = await import('../src/plugins/rehype-component-music-card.ts');
    const card = MusicCardComponent({ id: '30431366' }, []);
    const classes = [];
    const stack = [card];
    while (stack.length) {
        const node = stack.pop();
        if (!node || typeof node !== 'object') continue;
        const cls = node.properties?.className ?? node.properties?.class;
        if (Array.isArray(cls)) classes.push(...cls);
        else if (typeof cls === 'string') classes.push(...cls.split(/\s+/));
        if (Array.isArray(node.children)) stack.push(...node.children);
    }
    assert.ok(classes.includes('music-play-icon'), '缺少播放图标');
    assert.ok(classes.includes('music-pause-icon'), '缺少暂停图标');
    assert.ok(classes.includes('music-replay-icon'), '缺少重播图标');
});

test('音乐卡片播放器：移动端中心对齐、重播状态与缓冲进度样式', () => {
    const css = readFileSync(new URL('../src/styles/music-player.css', import.meta.url), 'utf8');
    const mobileBlock = css.slice(css.indexOf('@media (max-width: 776px)'));
    assert.ok(mobileBlock, '缺少移动端媒体查询');
    assert.match(
        mobileBlock,
        /\.momo-music-player\s*\{[^}]*bottom:\s*calc\(5vh - 8px\);/,
        '移动端圆形专辑中心距底应和 FabMenu 一致',
    );
    assert.match(css, /\.card-music\.is-ended \.music-replay-icon/);
    assert.match(css, /\.momo-music-player\.is-ended \.momo-music-toggle-replay/);
    assert.match(css, /--music-buffered:\s*0%/);
    assert.match(css, /var\(--music-buffered-color\) var\(--music-buffered\)/);
});

test('音乐卡片播放器：播放列表、上下首与关闭清空相关结构', () => {
    const css = readFileSync(new URL('../src/styles/music-player.css', import.meta.url), 'utf8');
    assert.match(css, /\.momo-music-player\.is-expanded\.is-list-open\s*\{[^}]*height:/, '缺少展开播放列表时加高面板的样式');
    assert.match(css, /\.momo-music-main\s*\{[^}]*height:\s*calc\(var\(--music-player-height\)/, '控制区高度应固定，列表展开时封面不跟着居中');
    assert.match(css, /\.momo-music-playlist\s*\{[^}]*display:\s*none;/, '播放列表默认隐藏');
    assert.match(
        css,
        /\.momo-music-player\.is-expanded\.is-list-open \.momo-music-playlist\s*\{[^}]*display:\s*flex;/,
        '展开列表时显示播放列表',
    );
    assert.match(css, /\.momo-music-playlist-item\.is-current/, '缺少当前歌曲高亮');
    assert.match(css, /\.momo-music-playlist\s*\{[^}]*margin-left:\s*calc\(-1 \*/, '播放列表应向左铺满面板');
    assert.match(css, /\.momo-music-playlist-cover\s*\{[^}]*border-radius:/, '播放列表应显示圆角方形专辑封面');
    assert.match(
        css,
        /\.momo-music-playlist-title\s*\{[^}]*font-weight:\s*var\(--momo-font-weight-semibold\)/,
        '播放列表歌曲名应加粗',
    );
    assert.match(css, /\.momo-music-playlist-duration/, '播放列表右侧应显示时长');
    assert.match(css, /\.momo-music-icon--prev/, '缺少上一首图标');
    assert.match(css, /\.momo-music-icon--next/, '缺少下一首图标');
    assert.match(css, /\.momo-music-icon--list/, '缺少播放列表按钮图标');

    const core = readFileSync(new URL('../src/utils/client/musicPlayerCore.ts', import.meta.url), 'utf8');
    assert.match(core, /function findPlaylistIndex/, '缺少播放列表去重定位逻辑');
    assert.match(core, /playlistIndex < playlist\.length - 1/, '缺少播完自动下一首的边界判断');
    assert.match(core, /playlist = \[\]/, '关闭播放器时应清空播放列表');
    assert.match(core, /function captureCurrentDuration/, '缺少从音频元数据记录时长的逻辑');
    assert.match(core, /function probeTrackDuration/, '缺少播放列表时长探测逻辑');
});
