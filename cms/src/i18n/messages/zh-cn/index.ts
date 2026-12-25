import common from './common'
import overview from './overview'
import list from './list'
import media from './media'
import memos from './memos'
import editor from './editor'
import config from './config'
import mediaPicker from './mediaPicker'
import newArticle from './newArticle'
import recovery from './recovery'

const zhCN = {
  ...common,
  ...overview,
  ...list,
  ...media,
  ...memos,
  ...editor,
  ...config,
  ...mediaPicker,
  ...newArticle,
  ...recovery,
} as const

export type Translation = typeof zhCN
export type MessageKey = keyof Translation

export default zhCN
