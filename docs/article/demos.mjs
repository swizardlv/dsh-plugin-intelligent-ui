// The live demo blocks used on the article page. Each is a real intelligent-ui block.
export const DEMOS = {
  'hero-recipe': `{"type":"Stack","gap":12,"vars":{"n":3},"children":[
  {"type":"Heading","text":"{{ n }} 个贝果的配方","level":2},
  {"type":"Slider","name":"n","label":"份数","min":1,"max":12,"value":3},
  {"type":"Row","gap":24,"children":[
    {"type":"Stat","label":"面粉","value":"{{ n * 75 }} g"},
    {"type":"Stat","label":"水","value":"{{ n * 45 }} g"},
    {"type":"Stat","label":"盐","value":"{{ n * 2 }} g"},
    {"type":"Stat","label":"酵母","value":"{{ n * 1 }} g"}
  ]},
  {"type":"Callout","tone":"warn","text":"份数很多，可能要烤两批。","when":"n > 8"},
  {"type":"Text","text":"拖动上面的滑块，配方会跟着变。"}
]}`,

  'chart-sales': `{"type":"Stack","gap":10,"children":[
  {"type":"Heading","text":"本周销量","level":3},
  {"type":"Chart","kind":"line","values":[3,7,5,12],"labels":["周一","周二","周三","周四"],"unit":"k"},
  {"type":"Row","gap":24,"children":[
    {"type":"Stat","label":"本周合计","value":"27k"},
    {"type":"Badge","text":"+140%","tone":"ok"}
  ]}
]}`,

  'tabs-recipe': `{"type":"Tabs","name":"tab","tabs":[
  {"label":"配方","children":[{"type":"List","items":["面粉 525 g","水 315 g","盐 14 g","酵母 7 g"]}]},
  {"label":"步骤","children":[{"type":"List","ordered":true,"items":["称量","揉面","发酵 1 小时","220°C 烤 25 分钟"]}]},
  {"label":"备注","children":[{"type":"Text","text":"高筋面粉，蛋白质 12% 以上。"}]}
]}`,

  'form-greeting': `{"type":"Stack","gap":8,"children":[
  {"type":"TextInput","name":"q","label":"你的名字","placeholder":"输入名字…"},
  {"type":"Select","name":"unit","label":"单位","options":["g","kg"]},
  {"type":"Text","text":"你好，{{ q || '陌生人' }}！你选了 {{ unit }}。"}
]}`,

  'table-nutrition': `{"type":"Table","title":"每个贝果的营养","columns":["项目","数值"],"rows":[["热量","245 kcal"],["碳水","47 g"],["蛋白质","10 g"],["脂肪","1.5 g"]]}`,

  'js-dice': `{"type":"Js","height":46,"code":"var b=document.createElement('button');b.textContent='掷一颗骰子';b.style.cssText='font:inherit;padding:5px 12px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;cursor:pointer';b.onclick=function(){b.textContent='🎲 '+(1+Math.floor(Math.random()*6))};ui.root.appendChild(b)"}`,

  'jsx-lite': `<Stack gap={10} vars={{n: 3}}>
  <Heading level={2}>JSX-lite</Heading>
  <Text>块体可以直接写 JSX —— 一样的 29 个原语。</Text>
  <Slider name="n" label="份数" min={1} max={12} value={3} />
  <Text>面粉：{n * 75} g</Text>
  <Callout tone="warn" when={n > 8}>份数很多，可能要烤两批。</Callout>
</Stack>`,

  'button-set': `{"type":"Stack","gap":10,"vars":{"count":0},"children":[
  {"type":"Text","text":"count = {{ count }}"},
  {"type":"Row","gap":8,"children":[
    {"type":"Button","label":"+1","set":{"count":"count + 1"}},
    {"type":"Button","label":"×2","set":{"count":"count * 2"}},
    {"type":"Button","label":"重置","set":{"count":0}}
  ]}
]}`,

  'quiz': `{"type":"Stack","gap":10,"vars":{"pick":"","done":false},"children":[
  {"type":"Heading","text":"小测验：7 个贝果的盐放多少？","level":3},
  {"type":"Row","gap":8,"children":[
    {"type":"Button","label":"2 g","set":{"pick":"2"}},
    {"type":"Button","label":"14 g","set":{"pick":"14"}},
    {"type":"Button","label":"100 g","set":{"pick":"100"}}
  ]},
  {"type":"Callout","tone":"ok","text":"答对了：7 个贝果放 14 g 盐。","when":"pick == 14"},
  {"type":"Callout","tone":"err","text":"再想想。","when":"pick != '' && pick != 14"}
]}`,

  'each-list': `{"type":"Stack","gap":8,"vars":{"items":["面粉","水","盐","酵母"]},"children":[
  {"type":"Heading","text":"用 Each 循环","level":3},
  {"type":"Each","of":"items","as":"it","index":"i","children":[{"type":"Text","text":"{{ i + 1 }}. {{ it }}"}]}
]}`,
}

DEMOS['gallery'] = `{"type":"Stack","gap":14,"children":[
  {"type":"Row","gap":8,"children":[
    {"type":"Badge","text":"ok","tone":"ok"},{"type":"Badge","text":"warn","tone":"warn"},
    {"type":"Badge","text":"err","tone":"err"},{"type":"Badge","text":"info"}
  ]},
  {"type":"Row","gap":28,"children":[
    {"type":"Stat","label":"Total","value":"27k"},
    {"type":"Sparkline","values":[3,7,5,12,9,15,11],"label":"visits"},
    {"type":"Progress","label":"完成度","value":72,"max":100}
  ]},
  {"type":"Bar","label":"面粉","value":525,"max":700},
  {"type":"Bar","label":"水","value":315,"max":700},
  {"type":"Timeline","items":[
    {"time":"09:00","title":"称量","text":"面粉 525 g"},
    {"time":"09:30","title":"发酵","text":"约 1 小时"}
  ]},
  {"type":"KeyValue","items":[{"k":"热量","v":"245 kcal"},{"k":"碳水","v":"47 g"}]},
  {"type":"Accordion","items":[
    {"title":"为什么","children":[{"type":"Text","text":"高筋面粉的蛋白质含量更高。"}]},
    {"title":"变体","children":[{"type":"Text","text":"把水换成牛奶，会更软。"}]}
  ]},
  {"type":"Code","text":"npm test  # 221 tests"},
  {"type":"Link","href":"https://github.com/swizardlv/dsh-plugin-intelligent-ui","text":"github.com/swizardlv/dsh-plugin-intelligent-ui"}
]}`

DEMOS['timeline'] = `{"type":"Timeline","items":[
  {"time":"v0.1","title":"fence 层 + 15 原语"},
  {"time":"v0.3","title":"Js 沙箱 iframe"},
  {"time":"v0.5","title":"流式部分渲染"},
  {"time":"v0.6","title":"Button 动作通道"},
  {"time":"v0.7","title":"表达式层"},
  {"time":"v0.8","title":"Chart + 图片预取"},
  {"time":"v0.11","title":"Host 编译投影"},
  {"time":"v0.12","title":"设计重做 + Html 兜底"},
  {"time":"v0.13","title":"跨原语 state 共享 + Button set"},
  {"time":"v0.15","title":"JSX-lite 语法"},
  {"time":"v0.17","title":"Tabs / Accordion 结构糖"},
  {"time":"v0.18","title":"Sparkline / Timeline / Link"},
  {"time":"v0.19","title":"a11y 扫尾"},
  {"time":"v0.19.1","title":"npm 发布 · 收录 awesome-dsh-plugin"}
]}`

DEMOS['button-action'] = `{"type":"Stack","gap":8,"children":[
  {"type":"Text","text":"Button.action 三种：prompt 发一条用户消息，copy 复制，command 跑 DSH 命令。"},
  {"type":"Row","gap":8,"children":[
    {"type":"Button","label":"解释更多","action":{"prompt":"请把 Intelligent UI 的 action 通道讲得更详细些。"}},
    {"type":"Button","label":"复制这句话","action":{"copy":"Intelligent UI 把回答变成界面。"}}
  ]}
]}`
