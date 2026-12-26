import { h } from 'hastscript';
import type { Element, ElementContent, Properties } from 'hast';
import {
    musicSongUrl,
    normalizeMusicServer,
} from '../utils/content/musicPlatform.ts';

/**
 * 音乐卡片（::music{id="songId"} / ::music{server="tencent" id="songId"}）
 * 数据、封面与播放直链都由客户端 musicPlayerCore 异步获取；server 省略时默认网易云。
 */
export function MusicCardComponent(
    properties: Properties,
    children: ElementContent[],
): Element {
    if (Array.isArray(children) && children.length !== 0) {
        return h('div', { class: 'hidden' }, [
            'Invalid directive. ("music" directive must be leaf type "::music{id="songId"}")',
        ]);
    }

    const songId = typeof properties.id === 'string' ? properties.id.trim() : '';
    if (!songId) {
        return h('div', { class: 'hidden' }, [
            'Invalid song id. ("id" attribute must be provided)',
        ]);
    }

    const rawServer = properties.server;
    const server = rawServer === undefined ? 'netease' : normalizeMusicServer(rawServer);
    if (!server) {
        return h('div', { class: 'hidden' }, [
            'Invalid music server. ("server" must be netease, tencent, kugou, kuwo or baidu)',
        ]);
    }

    const cardUuid = `MC${Math.random().toString(36).slice(-6)}`;

    const nCover = h('div', {
        id: `${cardUuid}-cover`,
        class: 'music-cover',
        'data-music-cover': '',
    });
    const nTitle = h('div', {
        id: `${cardUuid}-title`,
        class: 'music-title',
        'data-music-title': '',
    }, 'Waiting for API...');
    const nArtist = h('div', {
        id: `${cardUuid}-artist`,
        class: 'music-artist',
        'data-music-artist': '',
    }, 'Waiting...');
    const nStatus = h('div', {
        id: `${cardUuid}-status`,
        class: 'music-status',
        'data-music-status': '',
        role: 'status',
        'aria-live': 'polite',
        hidden: true,
    });

    const nLink = h('a', {
        class: 'music-card-link no-styling',
        href: musicSongUrl(server, songId),
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-music-link': '',
    }, [
        h('div', { class: 'music-card' }, [
            h('div', { class: 'music-cover-wrapper', id: `${cardUuid}-cover-wrapper` }, [nCover]),
            h('div', { class: 'music-info' }, [
                h('div', { class: 'music-header' }, [nTitle, nArtist]),
                nStatus,
            ]),
        ]),
    ]);

    const nPlay = h('button', {
        id: `${cardUuid}-play`,
        class: 'music-play-btn',
        type: 'button',
        'data-music-play': '',
        'aria-label': '播放',
        title: '播放',
    }, [
        h('span', { class: 'music-play-icon', 'aria-hidden': 'true' }),
        h('span', { class: 'music-pause-icon', 'aria-hidden': 'true' }),
        h('span', { class: 'music-replay-icon', 'aria-hidden': 'true' }),
    ]);

    return h('div', {
        id: `${cardUuid}-card`,
        class: 'card-music fetch-waiting no-styling',
        'data-song-id': songId,
        'data-music-server': server,
        'data-music-card-id': `${cardUuid}-card`,
    }, [nLink, nPlay]);
}
