import type zh from '../zh-cn/mediaPicker'

const en: Record<keyof typeof zh, string> = {
  'mediaPicker.searchVideoPlaceholder': 'Search video filename / path…',
  'mediaPicker.searchPlaceholder': 'Search filename / path…',
  'mediaPicker.tabBlogVideo': 'Post videos',
  'mediaPicker.tabBlogImage': 'Post images',
  'mediaPicker.tabBlogImageAll': 'All post images',
  'mediaPicker.tabPublicVideo': 'Public videos',
  'mediaPicker.tabPublicImage': 'Public images',
  'mediaPicker.multiTooltip': 'When on, select multiple images and insert them together; when off, click one to insert.',
  'mediaPicker.multi': 'Multi-select',
  'mediaPicker.selectCurrent': 'Select all',
  'mediaPicker.clear': 'Clear',
  'mediaPicker.insertSelected': 'Insert selected',
  'mediaPicker.hintMultiVideo':
    'Pick multiple videos, then click "Insert N"; they are inserted in the order selected, each as an HTML5 <video> block.',
  'mediaPicker.hintMultiImage':
    'Pick multiple images, then click "Insert N"; they are inserted in the order selected. Choose a collage / stack layout below.',
  'mediaPicker.insertStyle': 'Insert style',
  'mediaPicker.styleAuto': 'Auto (site config)',
  'mediaPicker.styleCollage': 'Collage (:::collage)',
  'mediaPicker.styleStack': 'Stack carousel (:::stack)',
  'mediaPicker.hintVideo': 'Click a video to insert an HTML5 snippet: {tag}, with source {src}.',
  'mediaPicker.hintImage':
    'Click an image to insert a reference: {path} (public images use {publicPath})',
  'mediaPicker.selectedVideos': 'Selected: {count}',
  'mediaPicker.selectedImages': 'Selected: {count}',
  'mediaPicker.insertVideos': 'Insert {count}',
  'mediaPicker.insertImages': 'Insert {count}',
  'mediaPicker.videosCount': 'Videos: {count}',
  'mediaPicker.imagesCount': 'Images: {count}',
  'mediaPicker.emptySearchVideo': 'No matching videos',
  'mediaPicker.emptySearchImage': 'No matching images',
  'mediaPicker.emptyBlogVideo':
    'This post ({dir}) has no videos yet. You can move or upload videos here from the media library.',
  'mediaPicker.emptyBlogImage':
    'This post ({dir}) has no images yet. You can move or upload images here from the media library.',
  'mediaPicker.emptyAllBlogImage':
    'No post images yet. Upload one to this post, or add some in the media library.',
  'mediaPicker.emptyPublicVideo':
    'No videos in public yet. Upload videos from the media library first (public/videos recommended).',
  'mediaPicker.emptyPublicImage': 'No images in public yet.',
  'mediaPicker.cardDeselect': '{path}\nClick to deselect (multi-select)',
  'mediaPicker.cardSelect': '{path}\nClick to select (multi-select)',
  'mediaPicker.cardInsertVideo': '{path}\nClick to insert a video snippet',
  'mediaPicker.cardInsertImage': '{path}\nClick to insert {ref}',
  'mediaPicker.kindVideo': 'Video',
  'mediaPicker.unknownSize': 'Unknown size',
  'mediaPicker.defaultTitle': 'Choose images from the media library',
  'mediaPicker.groupCurrent': 'This post',
  'mediaPicker.groupUnfiled': 'Unfiled images',
}

export default en
