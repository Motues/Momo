/** 宿主可传入的少量渲染钩子（均为可选，不传时行为与历史版本完全一致） */
export interface CommentHooks {
  /** 在正文 HTML 进入 DOMPurify 之前改写/替换：返回值仍会被 DOMPurify 清洗 */
  content?: (comment: any, contentHtml: string) => string;
  /** 自定义头像地址；返回空值/非字符串时回落到评论自带的 avatar */
  avatar?: (comment: any, defaultAvatar: string) => string;
  /** 追加到单条评论根节点的额外 class（便于宿主做主题/业务标记） */
  className?: (comment: any, depth: number) => string;
}

export interface MomoSubmitSuccessDetail {
  parentId: number | null;
  isReply: boolean;
  message: string;
  code?: unknown;
  data: any;
  comment: any;
}

export interface MomoErrorDetail {
  type: 'load' | 'submit' | 'like';
  message: string;
  status?: number;
  code?: unknown;
  reason?: string;
  error?: unknown;
}
