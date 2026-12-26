/* preview-sync.js — 预览文档里的小脚本（由 server/preview.mjs 原样内联，不是模块）
 *
 * 两件事：
 * 1. 滚动同步：把 iframe 的滚动比例 postMessage 给父窗口，并接受父窗口回写的比例；
 * 2. 增量更新（cms-render）：父窗口每次输入都会重新渲染整篇 HTML，但不再重写 srcdoc，
 *    而是把新 HTML 打补丁进现有 DOM 的 [data-cms-preview-root] —— 逐层比对，
 *    只改真正变了的文字 / 属性 / 节点。
 *    所以预览不会整篇重载：不闪、字体与图片不重新加载、滚动位置不跳、代码块里的横向
 *    滚动位置与复制按钮状态也都留着（以前每次输入都整篇重建，画面会闪一下）。
 *
 * 三个必须知道的坑（改之前先读）：
 * - 解析出来的 <script> 是「已开始」的，插入文档不会执行；而 EC 的模块脚本每个文档只该
 *   跑一次（它自己用 MutationObserver 兜住后加的代码块）。所以这里按脚本正文去重，只补跑
 *   「没见过」的：GitHub 卡片每张都带随机 uuid，正文天然不同，正好各跑各的。
 * - GitHub / 音乐卡片的 id 里带随机 uuid，每渲染一次就不一样。逐节点比对会把它当成
 *   「变了」而重置成 Waiting... 并重新请求，所以这类节点按 data-repo / data-song-id +
 *   data-music-server 当稳定键：键没变就整块不动，键变了才整块换掉（新脚本随之执行）。
 * - 顶层比的是「服务端给的 HTML 原文」而不是 DOM（见 reconcileRoot / patchArticleChildren）：EC 会给能横向滚动的
 *   pre 补 tabindex / role，卡片会写 data-loaded，这些运行期属性让 isEqualNode 永远为 false，
 *   只要有一个就会把整段退化成逐块重写。中间那段还会识别整块插入 / 删除，所以「在文章
 *   中间插一段」不会把后面所有块都换一遍。
 */
;(function () {
  var patchRoot = document.querySelector('[data-cms-preview-root]')
  var root = document.documentElement

  // ---------------- 页脚组件里的链接 ----------------
  // 博客文章页的上下篇 / 相关文章是站内相对链接，预览里点击不应让 iframe 离开当前文档；
  // 许可卡片里的 http(s) 链接交给父窗口新标签打开（srcdoc 沙箱没有 allow-popups）。
  document.addEventListener('click', function (event) {
    var target = event.target
    var link = target && target.closest ? target.closest('[data-cms-footer] a[href]') : null
    if (!link) return
    event.preventDefault()
    var href = link.getAttribute('href') || ''
    if (/^https?:\/\//i.test(href)) {
      parent.postMessage({ type: 'cms-open-link', url: href }, '*')
    }
  }, true)

  // ---------------- 滚动同步 ----------------
  var lastRatio = -1
  var suppressUntil = 0
  var rafId = 0

  function ratioNow() {
    var max = root.scrollHeight - root.clientHeight
    return max > 0 ? window.scrollY / max : 0
  }

  function send() {
    rafId = 0
    if (performance.now() < suppressUntil) return
    var ratio = ratioNow()
    if (Math.abs(ratio - lastRatio) < 0.0001) return
    lastRatio = ratio
    parent.postMessage({ type: 'cms-preview-scroll', ratio: ratio }, '*')
  }

  function schedule() {
    if (!rafId) rafId = requestAnimationFrame(send)
  }

  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('resize', schedule)

  // ---------------- 增量更新 ----------------
  // 已经在这个文档里跑过的脚本（文档加载时执行的那些先登记进来）。
  // 内联脚本按正文去重，外链脚本按 src 去重，避免每次补丁都重复加载。
  function scriptKey(script) {
    var src = script.getAttribute('src')
    if (src) return 'src:' + src
    var text = script.textContent || ''
    return text ? 'inline:' + text : ''
  }

  var executed = []
  ;(function seed() {
    var list = document.querySelectorAll('script')
    for (var i = 0; i < list.length; i++) {
      var key = scriptKey(list[i])
      if (key) executed.push(key)
    }
  })()

  function htmlOf(node) {
    return node.nodeType === 1 ? node.outerHTML : node.nodeValue || ''
  }

  // 当前 DOM 里每个顶层块的 HTML 原文，与 patchRoot 的子节点一一对应（见 reconcileRoot）。
  // 文档刚加载时还没有「服务端原文」，先用序列化结果顶上：只会让第一次补丁多干一点活。
  var applied = []
  ;(function seedBlocks() {
    if (!patchRoot) return
    for (var node = patchRoot.firstChild; node; node = node.nextSibling) applied.push(htmlOf(node))
  })()

  // 正文 article 的子块同样按服务端原文对账（见 patchArticleChildren）：
  // 正文块里的 Mermaid / Expressive Code 会在运行时改 DOM，只靠 isEqualNode 会把没变的块也重新摸一遍。
  var articleApplied = new WeakMap()
  ;(function seedArticleBlocks() {
    var article = patchRoot && patchRoot.querySelector('article.markdown-content')
    if (!article) return
    var blocks = []
    for (var node = article.firstChild; node; node = node.nextSibling) blocks.push(htmlOf(node))
    articleApplied.set(article, blocks)
  })()

  function isExecuted(key) {
    for (var i = 0; i < executed.length; i++) {
      if (executed[i] === key) return true
    }
    return false
  }

  /** 收集「还没跑过」的脚本（内联与外链都包括）；先不执行 */
  function collectScripts(fragment, out) {
    var list = fragment.querySelectorAll('script')
    for (var i = 0; i < list.length; i++) {
      var key = scriptKey(list[i])
      if (!key || isExecuted(key)) continue
      var dup = false
      for (var k = 0; k < out.length; k++) {
        if (scriptKey(out[k]) === key) {
          dup = true
          break
        }
      }
      if (!dup) out.push(list[i])
    }
  }

  /** 补跑：插进 DOM 之后再执行，EC 的脚本会立刻扫一遍 document 把新代码块绑上 */
  function runScripts(list) {
    for (var i = 0; i < list.length; i++) {
      var source = list[i]
      var key = scriptKey(source)
      if (key) executed.push(key)
      var fresh = document.createElement('script')
      for (var a = 0; a < source.attributes.length; a++) {
        fresh.setAttribute(source.attributes[a].name, source.attributes[a].value)
      }
      fresh.textContent = source.textContent
      document.body.appendChild(fresh)
    }
  }

  /** 平台脚本已经加载过时，让它重新扫描新增的嵌入卡片 */
  function refreshSocialEmbeds() {
    var root = patchRoot || document
    try {
      if (
        window.twttr &&
        window.twttr.widgets &&
        typeof window.twttr.widgets.load === 'function' &&
        root.querySelector('blockquote.twitter-tweet')
      ) {
        window.twttr.widgets.load(root)
      }
    } catch (err) {
      /* 平台脚本异常不影响预览更新 */
    }
    try {
      if (
        window.instgrm &&
        window.instgrm.Embeds &&
        typeof window.instgrm.Embeds.process === 'function' &&
        root.querySelector('blockquote.instagram-media')
      ) {
        window.instgrm.Embeds.process()
      }
    } catch (err) {
      /* 同上 */
    }
    try {
      var render = window.tiktokEmbed && window.tiktokEmbed.lib && window.tiktokEmbed.lib.render
      if (typeof render === 'function') {
        var pending = root.querySelectorAll(
          'blockquote.tiktok-embed:not([data-tiktok-rendered]):not([data-cms-tiktok-rendered])',
        )
        if (pending.length) {
          render(pending)
          for (var i = 0; i < pending.length; i++) pending[i].setAttribute('data-cms-tiktok-rendered', '')
        }
      }
    } catch (err) {
      /* 同上 */
    }
  }

  /** 运行时自己拉数据、自己改 DOM 的节点：用稳定属性当键，键没变就整块不动 */
  function stableKey(node) {
    if (!node || node.nodeType !== 1 || !node.getAttribute) return ''
    var repo = node.getAttribute('data-repo')
    if (repo) return 'github:' + repo
    var song = node.getAttribute('data-song-id')
    if (song) {
      var server = node.getAttribute('data-music-server') || 'netease'
      return 'music:' + server + ':' + song
    }
    return ''
  }

  // 运行时由脚本补上的属性不参与「删除多余属性」：EC 会给能横向滚动的 pre 补 tabindex / role
  function runtimeAttr(name) {
    return name === 'tabindex' || name === 'role' || name.indexOf('aria-') === 0
  }

  function syncAttrs(cur, next) {
    var i
    var attr
    for (i = 0; i < next.attributes.length; i++) {
      attr = next.attributes[i]
      if (cur.getAttribute(attr.name) !== attr.value) cur.setAttribute(attr.name, attr.value)
    }
    for (i = cur.attributes.length - 1; i >= 0; i--) {
      attr = cur.attributes[i]
      if (!next.hasAttribute(attr.name) && !runtimeAttr(attr.name)) cur.removeAttribute(attr.name)
    }
  }

  function toArray(list) {
    var out = []
    for (var i = 0; i < list.length; i++) out.push(list[i])
    return out
  }

  /** 两个节点是不是「同一块」：带稳定键的按键比（卡片的运行期内容不算变了），其余整棵深比较 */
  function sameNode(a, b) {
    if (!a || !b || a.nodeType !== b.nodeType) return false
    var key = stableKey(a)
    if (key) return key === stableKey(b)
    return a.isEqualNode(b)
  }

  /**
   * 把 target 这批节点对账进 cur 的子节点：
   * 头尾先对齐（打字时只有中间一小段在变，两边没动的块一个节点都不碰），
   * 中间那段再识别「整块插入 / 删除」，其余就地打补丁。
   * same(a, b) 判断两个节点是不是同一块。
   */
  function reconcile(cur, current, target, same) {
    var start = 0
    while (start < current.length && start < target.length && same(current[start], target[start])) {
      start += 1
    }
    var tail = 0
    while (
      tail < current.length - start &&
      tail < target.length - start &&
      same(current[current.length - 1 - tail], target[target.length - 1 - tail])
    ) {
      tail += 1
    }

    var oldEnd = current.length - tail
    var newEnd = target.length - tail
    var result = []
    var removed = []
    var i = start
    var j = start

    while (j < newEnd) {
      // 同一块：原样留着
      if (i < oldEnd && same(current[i], target[j])) {
        result.push(current[i])
        i += 1
        j += 1
        continue
      }
      // 新插进来一块：current[i] 与 target[j + 1] 对得上
      if (i < oldEnd && j + 1 < newEnd && same(current[i], target[j + 1])) {
        result.push(target[j])
        j += 1
        continue
      }
      // 删掉一块：current[i + 1] 与 target[j] 对得上
      if (i + 1 < oldEnd && same(current[i + 1], target[j])) {
        removed.push(current[i])
        i += 1
        continue
      }
      // 同一位置内容变了：就地打补丁
      if (i < oldEnd) {
        var patched = patchNode(current[i], target[j])
        result.push(patched)
        if (patched !== current[i]) removed.push(current[i])
        i += 1
        j += 1
        continue
      }
      result.push(target[j])
      j += 1
    }
    while (i < oldEnd) {
      removed.push(current[i])
      i += 1
    }

    // 按最终顺序摆位：复用的节点会被 move，新节点会被插入
    for (var k = 0; k < result.length; k++) {
      var at = cur.childNodes[start + k]
      if (at !== result[k]) cur.insertBefore(result[k], at || null)
    }
    // 删掉没被复用的旧节点
    for (var r = 0; r < removed.length; r++) {
      if (removed[r].parentNode === cur) cur.removeChild(removed[r])
    }
  }

  function patchChildren(cur, next) {
    reconcile(cur, toArray(cur.childNodes), toArray(next.childNodes), sameNode)
  }

  function isArticle(node) {
    return (
      !!node &&
      node.nodeType === 1 &&
      node.tagName === 'ARTICLE' &&
      node.classList &&
      node.classList.contains('markdown-content')
    )
  }

  /**
   * 正文 article 的子块按服务端 HTML 原文对账（与顶层同一套算法）。
   * article 现在嵌在 patchRoot 里（full 模式还多一层文章外壳），外层壳每次输入都会变，
   * 不能因此把里面没变的正文块按 isEqualNode 重新处理 —— Mermaid / EC 的运行期状态要留着。
   */
  function patchArticleChildren(cur, next) {
    var current = toArray(cur.childNodes)
    var target = toArray(next.childNodes)
    var blocks = []
    var oldText = new Map()
    var newText = new Map()
    var i
    for (i = 0; i < target.length; i++) {
      var text = htmlOf(target[i])
      blocks.push(text)
      newText.set(target[i], text)
    }
    var oldBlocks = articleApplied.get(cur)
    for (i = 0; i < current.length; i++) {
      oldText.set(current[i], oldBlocks && i < oldBlocks.length ? oldBlocks[i] : htmlOf(current[i]))
    }
    reconcile(cur, current, target, function (a, b) {
      if (oldText.get(a) === newText.get(b)) return true
      var key = stableKey(a)
      return !!key && key === stableKey(b)
    })
    articleApplied.set(cur, blocks)
  }

  /**
   * 顶层对账：比的是「服务端给的 HTML 原文」而不是 DOM。
   * 运行时属性（EC 给能横向滚动的 pre 补的 tabindex、卡片的 data-loaded）会让
   * isEqualNode 永远为 false，只要有一个就整段退化成逐块重写。
   */
  function reconcileRoot(nodes, blocks) {
    if (!patchRoot) return
    var current = toArray(patchRoot.childNodes)
    var oldText = new Map()
    var newText = new Map()
    var i
    for (i = 0; i < current.length; i++) oldText.set(current[i], applied[i])
    for (i = 0; i < nodes.length; i++) newText.set(nodes[i], blocks[i])

    reconcile(patchRoot, current, nodes, function (a, b) {
      if (oldText.get(a) === newText.get(b)) return true
      var key = stableKey(a)
      return !!key && key === stableKey(b)
    })
    applied = blocks
  }

  function patchNode(cur, next) {
    if (cur.nodeType !== next.nodeType) return next
    if (cur.nodeType === 3 || cur.nodeType === 8) {
      if (cur.nodeValue !== next.nodeValue) cur.nodeValue = next.nodeValue
      return cur
    }
    if (cur.nodeType !== 1) return cur
    if (cur.tagName !== next.tagName || cur.namespaceURI !== next.namespaceURI) return next

    var key = stableKey(cur)
    if (key) return key === stableKey(next) ? cur : next

    // 正文 article：属性同步后按服务端原文对账它的子块（保留 Mermaid / EC 运行期状态）
    if (isArticle(cur)) {
      syncAttrs(cur, next)
      patchArticleChildren(cur, next)
      return cur
    }

    // 整棵没变：一个节点都不碰（图片不会重新解码、代码块不会重排）
    if (cur.isEqualNode(next)) return cur
    syncAttrs(cur, next)
    patchChildren(cur, next)
    return cur
  }

  function applyHtml(html) {
    if (!patchRoot) return
    var tpl = document.createElement('template')
    tpl.innerHTML = html
    var fragment = tpl.content
    var scripts = []
    collectScripts(fragment, scripts)
    // 顶层每个块的 HTML 原文（增量比对用，见 reconcileRoot）
    var nodes = []
    var blocks = []
    for (var node = fragment.firstChild; node; node = node.nextSibling) {
      nodes.push(node)
      blocks.push(htmlOf(node))
    }
    reconcileRoot(nodes, blocks)
    runScripts(scripts)
    refreshSocialEmbeds()
    // 拼图组可能是新加 / 换过的：拖拽脚本要重新扫一遍（它自己会跳过已绑定的节点）
    if (typeof window.__cmsPreviewDragScan === 'function') window.__cmsPreviewDragScan()
    // Mermaid 容器同理：新加的图表要渲染，被换掉的画布要重画
    if (typeof window.__cmsPreviewMermaidScan === 'function') window.__cmsPreviewMermaidScan()
    // 堆叠轮播同理：新加的容器要绑定，保留节点上的当前轮播位置不变
    if (typeof window.__momoStackGalleryScan === 'function') window.__momoStackGalleryScan()
    // 音乐卡片同理：新加 / 换掉的卡片重新取数据并绑定播放按钮
    if (typeof window.__momoMusicScan === 'function') window.__momoMusicScan()
    parent.postMessage({ type: 'cms-preview-applied' }, '*')
  }

  window.addEventListener('message', function (e) {
    var d = e.data
    if (!d || typeof d.type !== 'string') return
    if (d.type === 'cms-render') {
      if (typeof d.html === 'string') applyHtml(d.html)
      return
    }
    if (d.type !== 'cms-scroll-to' || typeof d.ratio !== 'number') return
    var max = root.scrollHeight - root.clientHeight
    var y = Math.round(d.ratio * max)
    if (Math.abs(window.scrollY - y) <= 1) return
    // 父窗口驱动的滚动：短时间内不回传，避免和编辑器互相回写
    suppressUntil = performance.now() + 150
    window.scrollTo(0, y)
  })

  parent.postMessage({ type: 'cms-preview-ready' }, '*')
})()
