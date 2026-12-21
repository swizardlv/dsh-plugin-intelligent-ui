import { readFileSync, writeFileSync } from 'node:fs'
import { DEMOS } from './demos.mjs'

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const json = (id) => DEMOS[id]

/** a live demo block: <figure data-iui> with its source in a <script type=text/plain>. */
function demo(id, { session, caption, meta = '', title = '' } = {}) {
  const code = json(id)
  return `
<figure class="demo" data-iui data-session="${session || id}" data-meta="${meta}">
  ${title ? `<div class="demo-title">${title}</div>` : ''}
  <script type="text/plain" class="iui-source">${code.replace(/<\/script>/g, '<\\/script>')}</script>
  <div class="iui-mount"></div>
  <figcaption>${caption || ''}</figcaption>
</figure>`.trim()
}

/** source snippet under a demo, collapsed. */
function src(id, label = '查看这个块的源码') {
  return `<details class="src"><summary>${label}</summary><pre><code>${esc(json(id))}</code></pre></details>`
}

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>把 Intelligent UI 带进 DeepSeek Harness</title>
<meta name="description" content="一个 intelligent-ui 代码块，就是一块能拖、能点、会变的界面。dsh-plugin-intelligent-ui v0.19.1。">
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    font-size: 17px; line-height: 1.75; color: #16181d; background: #fbfaf7;
    -webkit-font-smoothing: antialiased;
    font-feature-settings: "tnum" 0;
  }
  ::selection { background: #dbe6ff; }
  .wrap, .wide { max-width: 720px; margin: 0 auto; padding: 0 24px; }
  a { color: #2f5fd0; text-underline-offset: 3px; text-decoration-thickness: 1px; }
  a:hover { text-decoration-thickness: 2px; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; font-size: 13px; }
  pre { margin: 0; }
  p code, li code { background: #eef1f6; border: 1px solid #e4e8ef; border-radius: 5px; padding: 0 5px; font-size: 0.82em; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }

  /* ---- masthead ---- */
  header.masthead { padding: 30px 0 0; }
  .masthead .brand { display: flex; align-items: center; gap: 10px; font-size: 13px; letter-spacing: .02em; color: #5a6270; }
  .masthead .brand b { color: #16181d; font-weight: 600; }
  .masthead .brand .dot { width: 8px; height: 8px; border-radius: 50%; background: #4176e6; display: inline-block; }
  h1 { font-size: clamp(38px, 6.4vw, 60px); line-height: 1.08; letter-spacing: -0.025em; margin: 60px 0 18px; font-weight: 660; }
  .deck { font-size: clamp(19px, 2.4vw, 23px); line-height: 1.55; color: #3a4250; margin: 0 0 30px; }
  .byline { display: flex; flex-wrap: wrap; gap: 6px 18px; font-size: 13.5px; color: #5a6270; border-top: 1px solid #e3e6ec; padding: 16px 0 0; margin-bottom: 30px; }
  .byline b { color: #16181d; font-weight: 600; }

  /* ---- section headings ---- */
  section { padding: 64px 0 0; }
  h2 { font-size: clamp(27px, 3.6vw, 36px); line-height: 1.18; letter-spacing: -0.015em; margin: 0 0 16px; font-weight: 650; }
  h3 { font-size: 20px; line-height: 1.3; margin: 36px 0 10px; }
  p { margin: 0 0 18px; }
  .kicker { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 650; letter-spacing: .12em; text-transform: uppercase; color: #4176e6; margin: 0 0 12px; }
  .kicker::before { content: ''; width: 18px; height: 1px; background: #4176e6; display: inline-block; }
  ul, ol { margin: 0 0 18px; padding-left: 22px; }
  li { margin: 5px 0; }
  blockquote { margin: 0 0 16px; padding: 2px 0 2px 16px; border-left: 3px solid #c9d2e3; color: #4a5260; }
  dl, dd { margin: 0; }
  hr { border: none; border-top: 1px solid #e3e6ec; margin: 40px 0; }

  /* ---- code snippets ---- */
  pre.code { background: #f4f6fa; border: 1px solid #e3e6ec; border-radius: 12px; padding: 16px 18px; overflow-x: auto; line-height: 1.6; margin: 0 0 20px; }
  details.src { margin: -4px 0 30px; }
  details.src summary { cursor: pointer; font-size: 12.5px; color: #8a93a3; width: fit-content; }
  details.src summary:hover { color: #4176e6; }
  details.src pre { background: #f4f6fa; border: 1px solid #e3e6ec; border-radius: 12px; padding: 16px 18px; overflow-x: auto; margin-top: 12px; line-height: 1.55; }

  /* ---- live demo frame ---- */
  figure.demo { position: relative; margin: 20px 0 10px; border: 1px solid #e2e6ee; border-radius: 18px; background: #ffffff; padding: 26px 28px; box-shadow: 0 1px 0 rgba(16,24,40,.03), 0 22px 46px -30px rgba(16,24,40,.28); }
  figure.demo::before { content: 'live'; position: absolute; top: 14px; right: 18px; font-size: 10px; letter-spacing: .12em; text-transform: uppercase; color: #4176e6; border: 1px solid #c5d3f5; border-radius: 999px; padding: 1px 8px; background: #f5f8ff; }
  figure.demo .demo-title { font-size: 12px; letter-spacing: .1em; text-transform: uppercase; color: #8a93a3; margin-bottom: 12px; }
  figure.demo figcaption { font-size: 12.5px; color: #8a93a3; margin-top: 16px; line-height: 1.60; }
  .demo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
  @media (max-width: 720px) { .demo-grid { grid-template-columns: 1fr; } }

  /* ---- the intelligent-ui theme tokens (DSH-like) ---- */
  :root {
    --dsw-font-family: inherit;
    --ds-font-family-code: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --dsh-content-font-size: 15px;
    --dsw-alias-label-primary: #16181d;
    --dsw-alias-label-secondary: #5a6270;
    --dsw-alias-label-tertiary: #8a93a3;
    --dsw-alias-bg-layer-1: #ffffff;
    --dsw-alias-bg-layer-2: #f3f5f8;
    --dsw-alias-border-l1: #e6e9ef;
    --dsw-alias-border-l2: #d7dce5;
    --dsw-alias-link: #4176e6;
    --dsw-alias-state-success-primary: #1f9d55;
    --dsw-alias-state-warn-primary: #c98a00;
    --dsw-alias-state-error-primary: #d64545;
    --dsw-radius-sm: 6px;
    --dsw-radius-md: 8px;
    --dsw-radius-lg: 12px;
    --dsw-alias-interactive-bg-hover: #f1f4f9;
    --dsw-alias-interactive-bg-hover-solid: #e6ebf3;
    --dsw-elevation-panel: 0 1px 2px rgba(16,24,40,.06);
    --dsw-alias-markdown-code-block: #f6f8fa;
    --dsw-focus-ring-color: rgba(65,118,230,.55);
  }
  @media (prefers-color-scheme: dark) {
    body { background: #101215; color: #e7eaf0; }
    h1, h2, h3 { color: #f2f4f8; }
    .deck { color: #aeb6c4; }
    .masthead .brand, .byline { color: #8d96a6; }
    .masthead .brand b, .byline b { color: #e7eaf0; }
    a { color: #7fa6ff; }
    .kicker { color: #7fa6ff; }
    .kicker::before { background: #7fa6ff; }
    figure.demo { background: #171a20; border-color: #2a2f3a; box-shadow: none; }
    figure.demo::before { background: #1b2335; border-color: #32436e; color: #7fa6ff; }
    figure.demo figcaption, figure.demo .demo-title, table.data th, .big-num span, details.src summary { color: #8d96a6; }
    table.data th, table.data td, .toc, .foot, .byline { border-color: #2a2f3a; }
    .foot { color: #8d96a6; }
    pre.code, details.src pre { background: #181c22; border-color: #2a2f3a; }
    p code, li code { background: #1d222b; border-color: #2c3340; }
    blockquote { color: #aab3c2; border-left-color: #3a4354; }
    ::selection { background: #2c3f66; }
    :root {
      --dsw-alias-label-primary: #e7eaf0;
      --dsw-alias-label-secondary: #aab3c2;
      --dsw-alias-label-tertiary: #7f8899;
      --dsw-alias-bg-layer-1: #171a20;
      --dsw-alias-bg-layer-2: #21252d;
      --dsw-alias-border-l1: #2a2f3a;
      --dsw-alias-border-l2: #3a4150;
      --dsw-alias-link: #7fa6ff;
      --dsw-alias-state-success-primary: #4cc38a;
      --dsw-alias-state-warn-primary: #e3b341;
      --dsw-alias-state-error-primary: #ff7b72;
      --dsw-alias-interactive-bg-hover: #222833;
      --dsw-alias-interactive-bg-hover-solid: #2a3140;
      --dsw-alias-markdown-code-block: #1d222b;
    }
  }

  .big-num { display: flex; flex-wrap: wrap; gap: 28px; margin: 26px 0 8px; }
  .big-num div { min-width: 110px; }
  .big-num b { display: block; font-size: 34px; letter-spacing: -0.02em; line-height: 1.1; font-weight: 650; }
  .big-num span { font-size: 12.5px; color: #8a93a3; }
  table.data { border-collapse: collapse; width: 100%; font-size: 14px; margin: 8px 0 24px; }
  table.data th, table.data td { text-align: left; padding: 9px 10px; border-bottom: 1px solid #e3e6ec; }
  table.data th { font-size: 12px; color: #8a93a3; font-weight: 500; }
  table.data tr:last-child td { border-bottom-color: transparent; }
  .foot { margin: 90px 0 0; padding: 30px 0 60px; border-top: 1px solid #e3e6ec; font-size: 13.5px; color: #5a6270; line-height: 1.8; }
  .toc { border: 1px solid #e3e6ec; border-radius: 14px; padding: 16px 22px; margin: 8px 0 8px; font-size: 14px; line-height: 1.9; }
  .toc ol { margin: 0; }
  .toast { font-size: 12.5px; color: #5a6270; margin-top: 8px; }

  /* ---- hero: a soft wash so the page opens with some air ---- */
  body::before { content: ''; position: absolute; left: 0; right: 0; top: 0; height: 420px; background: radial-gradient(900px 320px at 50% -80px, rgba(65,118,230,.09), transparent 70%); pointer-events: none; z-index: -1; }
  header.masthead { position: relative; }
</style>
</head>
<body>

<div class="wrap">
<header class="masthead">
  <div class="brand"><span class="dot"></span><b>dsh-plugin-intelligent-ui</b> · 发布文章</div>
  <div>
    <h1>把 Intelligent UI 带进<br>DeepSeek Harness</h1>
    <p class="deck">模型的回答，不该只有文字。一个 <code>intelligent-ui</code> 代码块，就是一块能拖、能点、会变的界面。</p>
    <div class="byline">
      <span>2026-12-19</span><span>更新于 2026-12-22 · v0.19.1</span><span>29 个原语</span><span>221 个测试</span><span>MIT</span>
    </div>
  </div>
</header>
</div>

<main>
<div class="wrap">

<section id="hero">
  <div class="wrap" style="padding:0">
    <p class="kicker">拖一下试试</p>
    <p>下面这个块不是图片，也不是录屏。它就是这篇文章里说的 intelligent-ui 代码块，用插件的同一份代码渲染出来的。</p>
  </div>
  ${demo('hero-recipe', { caption: '拖动「份数」，面粉、水、盐、酵母的数字会跟着变；到 9 份以上会多出一条警告。' })}
  ${src('hero-recipe')}
</section>

<nav class="toc" aria-label="目录">
  <ol>
    <li><a href="#what">它是怎么来的</a></li>
    <li><a href="#format">一个代码块，一棵组件树</a></li>
    <li><a href="#expr">会动的数据：表达式层</a></li>
    <li><a href="#interact">交互：点一下，会发生什么</a></li>
    <li><a href="#jsx">三种写法：JSON、表达式、JSX-lite</a></li>
    <li><a href="#stream">流式渲染：边写边看</a></li>
    <li><a href="#gallery">29 个原语</a></li>
    <li><a href="#how">怎么做到的</a></li>
    <li><a href="#versions">从 v0.1 到 v0.19</a></li>
    <li><a href="#install">试试看</a></li>
  </ol>
</nav>

<section id="what">
  <p class="kicker">它是怎么来的</p>
  <h2>从「读」到「用」</h2>
  <p>平常的回答是一段 Markdown。它能说清一件事，却很难让人上手试一试。
  12 月 18 日，OpenAI 介绍了 ChatGPT 的 Intelligent UI —— 让模型用 JSX 写界面，
  由编译器、客户端运行时和平台渲染器把它变成可交互的组件。</p>
  <p>DeepSeek Harness（DSH）的 Markdown 渲染里有一个按语言分发的插槽：<code>conversation.chat.markdown.fence</code>。
  我们注册了一个 <code>key: 'intelligent-ui'</code> 的层。模型写一个 <code>&#96;&#96;&#96;intelligent-ui</code> 代码块，
  DSH 就把它渲染成 React 组件。</p>
  <p>从 v0.1 到 v0.19 的这一天里，这个插件长出了 29 个原语、表达式层、JSX-lite、宿主编译投射和 221 个测试。
  这篇文章里的每一个「活的」块，都来自插件本身。</p>
</section>

<section id="format">
  <p class="kicker">格式</p>
  <h2>一个代码块，一棵组件树</h2>
  <p>块体是一棵 JSON 组件树：每个节点有 <code>type</code>，加上该类型的字段。根节点通常是
  <code>Stack</code>。数字可以写成字符串。</p>
  ${demo('chart-sales', { caption: 'Chart 是手写的 SVG 折线图：网格线、面积、数据点上的 tooltip。' })}
  ${src('chart-sales')}
  <p>同一棵树，换一种排布，就换一个界面。下面这个 <code>Tabs</code> 有三个页签，点一下就能切。</p>
  ${demo('tabs-recipe', { caption: 'Tabs：三个页签，配方 / 步骤 / 备注。' })}
  ${src('tabs-recipe')}
</section>

<section id="expr">
  <p class="kicker">表达式层</p>
  <h2>会动的数据：表达式层</h2>
  <p>组件能读数据。根节点上的 <code>vars</code> 给出作用域，<code>{{ expr }}</code> 做插值，
  <code>when</code> 决定一个节点显不显示，<code>Each</code> 按数组循环。</p>
  <p>交互原语用一个 <code>name</code> 把自己的值绑进作用域：<code>Slider</code> 是数字，
  <code>Toggle</code> 是布尔，<code>Tabs</code> 是下标。开头那块「7 个贝果的配方」就是：
  <code>n * 75</code> 克面粉，<code>n &gt; 8</code> 时显示警告。</p>
  <p>表达式是一门很小的纯数据语言 —— 没有 eval。
  有 <code>+ - * / %</code>、比较、三元、<code>a.b</code> / <code>a[0]</code>，
  以及 <code>sum() map() filter() sortBy()</code> 这样的 helper。</p>
  <p>它的循环：</p>
  ${demo('each-list', { caption: 'Each 对数组的每一项重复 children。' })}
  ${src('each-list')}
</section>

<section id="interact">
  <p class="kicker">交互</p>
  <h2>点一下，会发生什么</h2>
  <p><code>Button</code> 有一个可选的 <code>action</code>：<code>prompt</code> 把一句话作为用户消息发出去，
  <code>copy</code> 复制到剪贴板，<code>command</code> 跑一条 DSH 命令。
  v0.13 加了 <code>set</code> —— 声明式地写作用域：</p>
  ${demo('button-set', { caption: 'Button.set：点一下，count 变成 count + 1；文本里的 {{ count }} 跟着变。' })}
  ${src('button-set')}
  <p>再来一个小测验：<code>when</code> 读着 <code>pick</code>，答对才出现绿色的反馈。</p>
  ${demo('quiz', { caption: '三个按钮各自 set 一个 pick；when 根据 pick 的值显示不同 Callout。' })}
  ${src('quiz')}
  <p>试试这两个动作按钮：第一个把一句话写进「输入框」并「发出」，第二个复制到剪贴板。</p>
  ${demo('button-action', { caption: 'Button.action：prompt 和 copy。' })}
  <p class="toast" data-iui-sent hidden></p>
  ${src('button-action')}
  <p><code>Js</code> 节点是一个沙箱 iframe（<code>sandbox="allow-scripts"</code>，CSP <code>default-src 'none'</code>）。
  它和块里的作用域互通：<code>ui.getVar</code> 读，<code>ui.setVar</code> 写。</p>
  ${demo('js-dice', { caption: 'Js：iframe 里的原生 JS，点一下掷骰子。' })}
  ${src('js-dice')}
</section>

<section id="jsx">
  <p class="kicker">语法</p>
  <h2>三种写法：JSON、表达式、JSX-lite</h2>
  <p>同一块界面可以用两种格式写。默认是 JSON 组件树；从 v0.15 起，块体以 <code>&lt;</code> 开头就当
  JSX-lite —— 组件名就是 type，属性就是字段，文本子节点就是 <code>text</code>。</p>
  ${demo('jsx-lite', { caption: 'JSX-lite：<Stack> <Slider> <Text> {n * 75} …' })}
  ${src('jsx-lite')}
  <p>同一棵树，JSON 与 JSX-lite 的字符数（6 个语料块）：</p>
  <table class="data">
    <thead><tr><th>case</th><th>JSON</th><th>JSX-lite</th><th>省</th></tr></thead>
    <tbody>
      <tr><td>recipe</td><td>326</td><td>263</td><td>19.3%</td></tr>
      <tr><td>chart</td><td>144</td><td>125</td><td>13.2%</td></tr>
      <tr><td>table</td><td>88</td><td>85</td><td>3.4%</td></tr>
      <tr><td>tabs</td><td>110</td><td>107</td><td>2.7%</td></tr>
      <tr><td>each</td><td>167</td><td>117</td><td>29.9%</td></tr>
      <tr><td>form</td><td>235</td><td>197</td><td>16.2%</td></tr>
      <tr><td><b>合计</b></td><td><b>1070</b></td><td><b>894</b></td><td><b>16.4%</b></td></tr>
    </tbody>
  </table>
  <p>还可以写 <code>&lt;Tabs&gt;&lt;Tab label="…"&gt;…&lt;/Tab&gt;&lt;/Tabs&gt;</code>、
  <code>&lt;Accordion&gt;&lt;Section title="…"&gt;…&lt;/Section&gt;&lt;/Accordion&gt;</code> 这样的结构糖。</p>
</section>

<section id="stream">
  <p class="kicker">流式</p>
  <h2>边写边看</h2>
  <p>块还在流式的时候，块体是半截 JSON。插件会把它「修」成能解析的子树，立刻渲染已经完成的那个部分。
  下面是一个可以重放的小演示：<b>点了就开始「流式」写入</b>，看它一块一块长出来。</p>
  <figure class="demo" id="stream-demo">
    <div class="demo-title">streaming replay <span class="live-tag">live</span></div>
    <button id="stream-play" type="button">▶ 重放流式渲染</button>
    <div class="iui-mount" id="stream-mount"></div>
    <figcaption>流式中：已解析的部分立刻渲染。块定稿后与一次性渲染一致。</figcaption>
  </figure>
  <p>几个让它成立的细节：</p>
  <ul>
    <li><b>部分 JSON 修复</b>：扫描块体，记住「已完成值」的切点，再补齐没关的括号和时间。</li>
    <li><b>稳定的块 id</b>：取块体前 120 个字符的 hash。<code>blockIdOf</code>。流式中拖过的滑块，不回弹。</li>
    <li><b>失败前缀的 memo</b>：v0.10 把无效块的流式耗时从 817 ms 降到 107 ms。</li>
  </ul>
  <table class="data">
    <thead><tr><th>无效块 28 KB · 141 chunks</th><th>修复前</th><th>修复后</th></tr></thead>
    <tbody>
      <tr><td>总耗时</td><td>817 ms</td><td>107 ms</td></tr>
      <tr><td>平均 / chunk</td><td>5.8 ms</td><td>0.76 ms</td></tr>
      <tr><td>最差 / chunk</td><td>12 ms</td><td>2 ms</td></tr>
    </tbody>
  </table>
</section>

<section id="gallery">
  <p class="kicker">原语</p>
  <h2>29 个原语</h2>
  <p>布局：Stack、Row、Card。文字：Heading、Text、Callout、Badge、Stat、KeyValue、List、Code。
  数据：Table、Bar、Chart、Sparkline、Progress。交互：Slider、Toggle、Tabs、TextInput、Select、Button。
  内容：Image、Link、Timeline、Accordion、Html、Js。逻辑：Each。</p>
  <p>下面是一张「全家桶」：同一个树里放了几种数据与文字原语。</p>
  ${demo('gallery', { caption: 'Stat / Badge / Bar / Progress / Sparkline / Timeline / KeyValue / Accordion / Code / Link 的活例子。' })}
  ${src('gallery')}
  <p>还有几个：表格带 caption 和列 scope；<code>Html</code> 是内联 HTML 的兜底；<code>Image</code> 可以拉外链图。</p>
  ${demo('table-nutrition', { caption: 'Table：带 caption 的表格。' })}
</section>

<section id="how">
  <p class="kicker">实现</p>
  <h2>怎么做到的</h2>
  <ol>
    <li><b>Client 部分（client.js）</b>：在 <code>conversation.chat.markdown.fence</code> 插槽上注册一层（<code>key: 'intelligent-ui'</code>）。收到 <code>{ code, streaming, meta }</code>。</li>
    <li><b>解析</b>：<code>parseTree</code>（JSON）或 <code>compileJsx</code>（JSX-lite）→ <code>validateTree</code> → <code>bindNodes</code>（表达式求值）→ 递归 <code>renderNode</code>。</li>
    <li><b>Host 部分（index.js）</b>：<code>systemPrompt.section</code> 教模型格式；<code>intelligent_ui_check</code> 工具给模型自查；一个 <code>sessionProjections</code> 单元 <code>intelligentUi</code> 把块编译结果投影给 Client（<code>useProjection</code>）。</li>
    <li><b>状态</b>：<code>name</code> 绑到 named scope，写 <code>localStorage</code>（按 sessionId + blockId）。</li>
    <li><b>安全</b>：块只是数据，没有 eval；<code>Js</code>/<code>Html</code> 走 iframe sandbox；危险键永远不进作用域。</li>
  </ol>
  <p>一次渲染的流水线：</p>
  <pre class="code">fence {code, streaming, meta}
  → parseTree(code)  |  compileJsx(code)   // v0.15 起 < 开头走 JSX
  → validateTree(tree)                        // 同一套 schema，host 与 client 两份一致
  → bindNodes(tree, scope)                    // when / Each / {{ expr }}
  → renderNode(tree)                          // 29 个 React 原语</pre>

  <h3>模型什么时候会用它？</h3>
  <p>插件启用后，Host 为每个 session 注册两样东西：<code>intelligent-ui:format</code> 这段 system-prompt
  section 会被组装进系统提示词（每个 <code>agent/pre-step</code> 都会重建），<code>intelligent_ui_check</code>
  也在模型的工具列表里。</p>
  <p>指南开头那句告诉模型：只有当图表、对比或控件能让回答比纯 Markdown 更清楚时，才用
  <code>intelligent-ui</code> 块 —— 由模型按每次回答自行选择，没有任何东西强制它调用。
  <code>intelligent_ui_check</code> 是可选的：模型可以在发出前用它检查一个块是否合法。</p>
</section>

<section id="versions">
  <p class="kicker">版本</p>
  <h2>从 v0.1 到 v0.19</h2>
  ${demo('timeline', { caption: '时间线本身也是用 Timeline 原语渲染的。' })}
  ${src('timeline')}
</section>

<section id="install">
  <p class="kicker">试试看</p>
  <h2>试一试</h2>
  <pre class="code"># 从 npm 安装（v0.19.1 起）：
npm install @swizard/dsh-plugin-intelligent-ui
dsh plugin add @swizard/dsh-plugin-intelligent-ui

# 或者，在 DSH 的 Plugins 页面把这个目录作为本地 bundle 添加：
plugin_manager action: install_bundle target: /absolute/path/to/dsh-plugin-intelligent-ui</pre>
  <p>npm：<a href="https://www.npmjs.com/package/@swizard/dsh-plugin-intelligent-ui">@swizard/dsh-plugin-intelligent-ui</a> ·
  仓库：<a href="https://github.com/swizardlv/dsh-plugin-intelligent-ui">github.com/swizardlv/dsh-plugin-intelligent-ui</a> ·
  最新版：<a href="https://github.com/swizardlv/dsh-plugin-intelligent-ui/releases/tag/v0.19.1">v0.19.1</a> ·
  要求 DSH <code>^0.3.0-rc.3</code>。</p>
  <p>已收录于 <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin">awesome-dsh-plugin</a> 插件目录（<code>ui</code> 分类）—— 在 DSH 的插件市场（dsh-market）里搜索就能看到。</p>
  <p>源码：<code>client.js</code>（Client 部分）、<code>index.js</code>（Host 部分）、<code>src/</code>（schema、expr、jsx、compile、partial、sandbox）。</p>
</section>

<div class="foot">
  dsh-plugin-intelligent-ui · 2026-12-19 · MIT<br>
  灵感来自 OpenAI 的《How we built Intelligent UI in ChatGPT》。一个独立的实现，与 OpenAI 无关。
</div>

</div>
</main>

<script src="bundle.js"></script>
<script>
// ---- streaming replay: feed the block to the real fence, one slice at a time ----
(function () {
  var btn = document.getElementById('stream-play')
  var mount = document.getElementById('stream-mount')
  if (!btn || !mount) return
  var code = ${JSON.stringify(DEMOS['hero-recipe'])}
  var I = window.__IUI__
  if (!I || !I.Fence) return
  var root = null
  var timer = null

  function start() {
    if (timer) clearInterval(timer)
    if (root) { root.unmount(); root = null }
    root = ReactDOMCreateRoot(mount)
    var i = 0
    timer = setInterval(function () {
      i = Math.min(code.length, i + 24)
      render(i)
      if (i >= code.length) { clearInterval(timer); timer = null }
    }, 40)
  }

  function ReactDOMCreateRoot(el) {
    // createRoot is not exposed; fall back to a tiny wrapper using __IUI__ helpers
    return window.__IUI_ROOT__(el)
  }

  function render(i) {
    var slice = code.slice(0, i)
    root.render(window.__IUI_ELEMENT__(slice, i < code.length))
  }

  btn.addEventListener('click', start)
})()
</script>
</body>
</html>`

writeFileSync(new URL('./index.html', import.meta.url), html)
console.log('wrote index.html', html.length)
