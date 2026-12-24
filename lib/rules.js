/**
 * 净稿规则库。
 *
 * 设计原则：
 * 1. 只删“关于这份文件/这次生成过程”的话，不删业务事实、数据来源、风险提示与合规声明。
 * 2. 强规则删整句；前缀规则只削掉“根据您提供的资料，……”这类过程状语。
 * 3. 占位符、未完成标记只报告、不擅自删：它们表示内容真的缺了一块，删掉只会把缺口藏起来。
 * 4. 代码块、行内代码、脚本、样式不参与清洗，避免误伤技术文档。
 */

/** 统一全角/半角空白，便于规则匹配；不改写原文标点。 */
export function normalizeForMatch(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim()
}

/** 强规则：命中即删整句（在段落/单元格内）或整块（整段只有这句）。 */
export const STRONG_RULES = [
  {
    id: 'ai-provenance-zh',
    category: 'ai-provenance',
    message: 'AI 生成/辅助声明',
    pattern: /^(?:[（(【\[]\s*)?(?:注|说明|备注|提示|温馨提示|免责声明|声明|标签)?\s*[：:]?\s*(?:以上|以下|上述|本(?:文|报告|文件|文档|方案|内容|材料|稿件|演示文稿|幻灯片|表格)|该(?:文件|文档|报告|内容|材料)|这份(?:文件|文档|报告|材料|方案)|全(?:文|篇))[^。！？\n]{0,36}?(?:由|系|经|借助|使用|通过|利用)?[^。！？\n]{0,20}?(?:AI|A\.I\.|人工智能|大模型|语言模型|智能助手|AI\s*助手|模型)[^。！？\n]{0,28}?(?:生成|撰写|起草|整理|汇总|辅助|润色|改写|制作|合成|输出|完成)[^。！？\n]{0,45}?(?:[）)】\]]\s*)?[。！？]?$/u,
  },
  {
    id: 'ai-provenance-label-zh',
    category: 'ai-provenance',
    message: 'AI 生成提示标签',
    pattern: /^(?:[（(【\[]\s*)?(?:AI|人工智能|大模型|AIGC)\s*(?:生成|辅助生成|合成|撰写|整理)(?:内容)?(?:提示|声明|说明|标签|标识)?\s*(?:[：:]\s*)?[^。！？\n]{0,34}?(?:仅供参考|请核实|请核对|请检查|请注意|请谨慎|请按实际|请替换|请修改)?[）)】\]]?\s*[。！？]?$/iu,
  },
  {
    id: 'ai-self-reference-zh',
    category: 'ai-provenance',
    message: 'AI 身份自述',
    pattern: /(?:作为(?:一个|一名)?\s*(?:AI|人工智能|大模型|语言模型)|我(?:只)?是(?:一个|一名)?\s*(?:AI|人工智能|语言模型|AI\s*助手)|我(?:无法|不能|没办法)(?:直接)?(?:生成|访问|打开|查看|提供|完成|保证)|由于(?:我|本模型)的(?:限制|能力)|我(?:没有|不具备)(?:能力|权限))/iu,
  },
  {
    id: 'ai-provenance-en',
    category: 'ai-provenance',
    message: 'AI provenance notice',
    pattern: /^(?:note|disclaimer|notice|ai notice|important)?\s*[:\-–—]?\s*(?:this|the above|the following|the entire)?\s*(?:document|report|file|content|text|draft|presentation|deck|workbook|summary|answer|response|material)\b[^.!?\n]{0,80}?\b(?:was|is|has been|were)?\s*(?:generated|written|drafted|created|prepared|produced|compiled|assisted|edited|revised|polished|summari[sz]ed)\b[^.!?\n]{0,55}?\b(?:by|with(?:\s+the\s+help\s+of)?|using)\s+(?:an?\s+)?(?:AI|A\.I\.|artificial intelligence|large language model|LLM|ChatGPT|Claude|Gemini|DeepSeek|AI assistant|language model)\b[^.!?\n]{0,70}[.!?]?$/iu,
  },
  {
    id: 'ai-provenance-short-en',
    category: 'ai-provenance',
    message: 'AI provenance tag',
    pattern: /^(?:[\[(（]\s*)?(?:AI[- ]generated|AI[- ]assisted|Generated (?:by|with) (?:AI|ChatGPT|Claude|Gemini|DeepSeek)|Artificial intelligence[- ]generated)(?:\s+(?:content|document|report|draft|material))?\s*[\]）)]?[.!]?$/iu,
  },
  {
    id: 'assistant-voice-en',
    category: 'assistant-voice',
    message: 'Assistant hand-off language',
    pattern: /\b(?:as an? (?:AI|artificial intelligence|large language model|LLM|AI assistant)|I(?:'m| am) an? AI\b|I hope this (?:helps|is helpful|meets your needs)|let me know if you(?:'d| would)? (?:like|need|want)|feel free to (?:ask|let me know|reach out|adjust|modify|customi[sz]e)|happy to (?:help|make changes|adjust|revise)|please let me know (?:if|whether))\b/iu,
  },
  {
    id: 'handoff-zh',
    category: 'handoff-note',
    message: '对话式交付/收尾话术',
    pattern: /(?:希望(?:这(?:份|个|篇)|以上|本文|上述)[^。！？\n]{0,30}?(?:对您|对你|对大家|对读者)?(?:有所)?帮助|(?:如需|如有)(?:其他|进一步|更多|后续)?(?:需要|调整|修改|帮助|问题|需求)[^。！？\n]{0,28}?(?:随时|请|欢迎|告诉|联系我|提出)|(?:请)?随时(?:告诉|联系|告知|提出)[^。！？\n]{0,25}|(?:如果|若)(?:您|你)(?:还)?(?:需要|想要|希望)[^。！？\n]{0,22}?(?:告诉|联系|调整|修改|补充|完善)[^。！？\n]{0,24}|(?:以下|下面|如下)(?:是|为)(?:我)?(?:为(?:您|你))?(?:整理|修订|优化|润色|完善|生成|改写|撰写)(?:后|过)的(?:最终)?(?:版本|内容|文稿|文本|文档|结果|方案)[^。！？\n]{0,20}[。！？：:]?)/u,
  },
  {
    id: 'handoff-en',
    category: 'handoff-note',
    message: 'Conversational hand-off note',
    pattern: /^(?:here(?:'s| is| are)\s+(?:the|your)\s+(?:final|revised|updated|polished|cleaned|finished)?\s*(?:version|draft|document|report|content|copy)|(?:I have|I've)\s+(?:created|prepared|written|compiled|organi[sz]ed|updated|revised|polished)\s+(?:this|the following|your|a)\b[^.!?\n]{0,100}|(?:please\s+)?(?:feel free|do not hesitate)\s+to\s+(?:ask|reach out|let me know|contact me)\b[^.!?\n]{0,80}|(?:I\s+)?hope\s+(?:this|you find this|the above)\b[^.!?\n]{0,80})[.!?]?$/iu,
  },
  {
    id: 'file-usage-zh',
    category: 'usage-instruction',
    message: '针对本文件的使用/操作说明',
    pattern: /(?:^(?:您|你)?(?:可以|可|请)?\s*(?:直接)?(?:复制|粘贴|下载|保存|另存为|替换|填写|修改|调整|编辑|删除)(?:以下|以下全部|上述|下面|以上|本文件|此文件|该文件|这份|这些|对应|文中|模板中|文档中|表格中|幻灯片中|括号内|标黄|标注)[^。！？\n]{0,38}?(?:即可|使用|查看|内容|文字|信息|数据|占位符|名称|日期|编号|颜色|样式|位置|字段|文件)?[。！？]?$|^(?:如果|若|如)(?:需|需要|您需要|你需要|想)?(?:修改|调整|更改|替换|编辑|删除|补充|使用)[^。！？\n]{0,42}?[，,。！？]?$|^(?:请|建议)?(?:根据|结合)(?:您|你)?的?(?:实际情况|具体需求|实际需求|需要|需求|偏好)(?:进行)?(?:修改|调整|更改|替换|完善|删除|填写|使用)[^。！？\n]{0,34}[。！？]?$|(?:在|用)\s*(?:Word|WPS|Excel|PowerPoint|PPT|PDF\s*阅读器|浏览器)(?:中|里)?(?:打开|查看|编辑|另存|保存|使用)[^。！？\n]{0,36}[。！？]?$|(?:打开|查看|下载|编辑)(?:本文件|此文件|该文件|这个文件|这份文档|该文档|本模板)(?:后)?[^。！？\n]{0,36}?(?:即可|可以|请|使用|查看)[^。！？\n]{0,25}[。！？]?$|^(?:将|把)(?:以下|上面|上述|下面|本文件|该文件|此文件)(?:全部)?(?:内容|文字|文本|表格|代码|数据)?(?:复制|粘贴|替换|填入|填写|保存|下载)[^。！？\n]{0,42}[。！？]?$|(?:复制|粘贴|替换|填入|填写)(?:到|至|进)\s*(?:Word|WPS|Excel|PowerPoint|PPT|记事本|文档|表格|幻灯片|模板)[^。！？\n]{0,32}[。！？]?$|(?:修改|编辑|替换|填写)(?:完成|好)?后(?:，|,)?\s*(?:请)?(?:保存|关闭|重新打开|刷新|删除)[^。！？\n]{0,28}[。！？]?$|(?:请|记得|建议)(?:先|务必)?(?:备份|另存|重命名)(?:原|本|此|该)?(?:文件|文档|模板)[^。！？\n]{0,32}[。！？]?$|(?:请|注意|记得)(?:在)?(?:使用前|交付前|提交前|发送前|外发前)(?:删除|移除|替换|核对|检查|清理)(?:本|此|该|以上|以下|这些)?(?:提示|说明|批注|模板|示例|占位符|内容|文字|备注)[^。！？\n]{0,34}[。！？]?$)/u,
  },
  {
    id: 'file-usage-en',
    category: 'usage-instruction',
    message: 'Instructions for using or editing this file',
    pattern: /^(?:(?:you can|you may|please|simply|just|feel free to)\s+(?:copy|paste|download|edit|modify|replace|customi[sz]e|change|delete|open|save|fill in|update)\b[^.!?\n]{0,100}|(?:to (?:use|edit|view|customi[sz]e|open|update) this (?:document|file|template|report|presentation|workbook|deck))\b[^.!?\n]{0,80}|(?:open|view|edit|save|use)(?: this| the)? (?:file|document|template|report|presentation|workbook|deck) (?:in|with|using) (?:Word|Excel|PowerPoint|WPS|a browser|your browser|Adobe Acrobat)\b[^.!?\n]{0,60}|(?:replace|update|fill in|change)\s+(?:the\s+)?(?:placeholders?|bracketed text|fields?|items marked)\b[^.!?\n]{0,80}|(?:once|after)\s+(?:you have\s+)?(?:edited|updated|filled in|replaced)[^.!?\n]{0,90}(?:save|close|refresh|delete)\b[^.!?\n]{0,50}|(?:remember|be sure|please)\s+to\s+(?:remove|delete|replace|check|review|back up)\s+(?:the\s+)?(?:notes?|instructions?|comments?|placeholders?|prompts?|bracketed text|this file)\b[^.!?\n]{0,80})[.!?]?$/iu,
  },
  {
    id: 'draft-status-zh',
    category: 'draft-status',
    message: '过程稿/草稿状态标记',
    pattern: /^(?:(?:[【\[（(]\s*)?(?:修订建议稿|修订稿|修改稿|建议稿|送审稿|征求意见稿|讨论稿|审议稿|报批稿|评审稿|报审稿|申报稿|送检稿|过程稿|初稿|草稿|工作稿|内部稿|未完成|待审稿|未定稿|测试稿|过程版|内部版|非最终版|非正式版|请勿外发|内部使用|仅供内部(?:使用|参考|讨论)?|交付前请删除|使用前请删除)(?:\s*[】\]）)])?|(?:版本|状态|文档类型|文件类型|标签|版本状态|文档状态)\s*[：:]\s*(?:修订建议稿|修订稿|修改稿|建议稿|送审稿|征求意见稿|讨论稿|审议稿|报批稿|评审稿|报审稿|申报稿|送检稿|过程稿|初稿|草稿|工作稿|DRAFT|WIP|内部稿|未完成|测试版|测试稿|内部版|未定稿))[。！？]?$/iu,
  },
  {
    id: 'draft-status-en',
    category: 'draft-status',
    message: 'Draft / internal-use status label',
    pattern: /^(?:[\[(（]\s*)?(?:draft|working draft|first draft|initial draft|rough draft|process copy|internal draft|work in progress|wip|not final|do not (?:distribute|share|forward|send)|for internal (?:use|review|discussion) only|not for external (?:distribution|sharing|use)|confidential[ -]draft|delete (?:this|these) notes? before (?:sending|sharing|delivery))\b[^.!?\n]{0,70}[.!?）)]?$/iu,
  },
  {
    id: 'file-status-zh',
    category: 'draft-status',
    message: '文件状态/过程说明',
    pattern: /^(?:本文件|此文件|该文件|这份文档|本文档|本报告|本演示文稿|本工作簿)\s*(?:为|是|仅作为|仅用于|属于)\s*[^。！？\n]{0,30}?(?:草稿|初稿|过程稿|工作稿|模板|示例|样例|参考件|演示版|测试版|过程版|内部版|未完成稿)[^。！？\n]{0,36}[。！？]?$/u,
  },
  {
    id: 'file-status-en',
    category: 'draft-status',
    message: 'Document draft/template status',
    pattern: /^this (?:document|file|report|presentation|workbook|deck|template)\s+(?:is|was|serves as)\s+(?:a |an )?(?:draft|template|sample|working draft|placeholder|process copy|example|starter|internal document)\b[^.!?\n]{0,70}[.!?]?$/iu,
  },
  {
    id: 'note-process-zh',
    category: 'process-note',
    message: '带操作/生成/修改提示的注释',
    pattern: /^(?:[（(【\[]\s*)?(?:注|提示|说明|备注|小贴士|温馨提示|Tips?|Note)\s*[：:]\s*[^。！？\n]{0,80}?(?:AI|人工智能|模型生成|生成内容|生成说明|辅助生成|核实后使用|核对后使用|请核实|请核对|请修改|请调整|请删除|请勿外发|复制|粘贴|下载后|保存为|打开后|打开本|草稿|初稿|过程稿|模板|占位|填写|替换|版本状态|过程文件)[^。！？\n]{0,40}[）)】\]]?[。！？]?$/iu,
  },
  {
    id: 'note-process-en',
    category: 'process-note',
    message: 'Process / editing note',
    pattern: /^(?:[\[(（]\s*)?(?:note|tips?|nb|n\.b\.|disclaimer|reminder|please note)\s*[:\-–—]\s*[^.!?\n]{0,100}?(?:AI|generated|draft|placeholder|template|replace|delete this|copy|paste|download|before (?:sending|sharing|delivery)|verify before|edit (?:this|as needed)|as needed|for internal|internal use)[^.!?\n]{0,60}[.!?）)]?$/iu,
  },
  {
    id: 'purpose-narration-zh',
    category: 'meta-commentary',
    message: '写作目的/谋篇说明',
    pattern: /^(?:(?:本(?:文|报告|文件|文档|部分|节|章)|以下|下面)(?:主要)?(?:旨在|试图|意在|拟|将|希望|打算)(?:全面|简要|系统|重点|逐项|详细|深入|完整|主要)?(?:介绍|说明|分析|讨论|梳理|总结|呈现|围绕|从|回答|满足|提供|帮助)[^。！？\n]{0,80}[。！？]?$|(?:综上|总而言之|总的来说|总体而言)\s*[，,]?\s*(?:以上|上述|本文|本报告|我们)[^。！？\n]{0,40}?(?:介绍|分析|讨论|呈现|整理|梳理|总结|说明)[^。！？\n]{0,30}[。！？]?$|(?:在(?:撰写|编写|整理|制作|处理|生成)(?:本|此|该)?(?:文|报告|文件|文档|表格|演示文稿|幻灯片)时)[，,][^。！？\n]{0,70}[。！？]?$|(?:考虑到|鉴于)(?:您|你|用户)的(?:需求|要求|时间|背景|偏好)[，,][^。！？\n]{0,70}[。！？]?$|(?:本(?:文|报告|文件|文档))(?:分为|共分|包括|由)[^。！？\n]{0,30}?(?:部分|章|节|篇|个方面)[^。！？\n]{0,25}[。！？]?$)/u,
  },
  {
    id: 'purpose-narration-en',
    category: 'meta-commentary',
    message: 'Purpose / writing-process narration',
    pattern: /^(?:this (?:report|document|section|chapter|paper|presentation|workbook|file)\s+(?:aims to|seeks to|is intended to|is designed to|will|is meant to)\s+(?:provide|explain|analy[sz]e|describe|discuss|summari[sz]e|cover|introduce|outline|walk you through)\b[^.!?\n]{0,150}|in (?:this|the following) (?:report|section|document|chapter|presentation),?\s+(?:we|I)\s+(?:will|aim to|intend to|examine|discuss|cover)\b[^.!?\n]{0,130}|the purpose of this (?:document|report|section|file|presentation|workbook) is to\b[^.!?\n]{0,130}|this (?:document|report|section|file|presentation|workbook) is (?:organi[sz]ed|structured|divided) (?:as follows|into)\b[^.!?\n]{0,100})[.!?]?$/iu,
  },
  {
    id: 'doc-positioning-zh',
    category: 'document-positioning',
    message: '文件定位/编写缘由说明',
    pattern: /^(?:(?:本|该|此|这(?:份|个)?)(?:文件|文档|说明|报告|材料|文稿|稿件|文本|方案)(?:是|为|属于|作为|用作|系)[^。！？\n]{0,90}?(?:修订建议|修改建议|建议稿|修改稿|草稿|初稿|过程稿|工作稿|讨论稿|配套(?:说明|材料|文件|资料)|前置(?:文件|说明|材料)|附件|支撑材料|参考材料)[^。！？\n]{0,90}[。！？]?$|(?:本|该|此|这(?:份|个)?)(?:文件|文档|说明|报告|材料|文稿|稿件|文本|方案)(?:是|为|系)?[^。！？\n]{0,110}?(?:依据|根据|基于|结合)[^。！？\n]{0,90}?(?:编制|编写|整理|汇总|起草|形成|制作)(?:而成|的)?[。！？]?$|(?:本|该|此|这(?:份|个)?)(?:文件|文档|说明|报告|材料|文稿|稿件|文本|方案)(?:用于|旨在|意在|主要)(?:回应|答复|反馈|说明|解释|交代|介绍|梳理|汇报|支撑)[^。！？\n]{0,90}[。！？]?$|(?:本|该|此|这(?:份|个)?)(?:文件|文档|说明|报告|材料|文稿|稿件|文本|方案)的?(?:定位|用途|编制目的|编写目的|修订目的|适用场景|使用场景|读者对象|目标读者)(?:是|为|在于|如下|包括)[^。！？\n]{0,100}[。！？]?$)/u,
  },
  {
    id: 'doc-positioning-en',
    category: 'document-positioning',
    message: 'Document positioning / writing rationale',
    pattern: /^(?:this|the present)\s+(?:document|file|report|memo|paper|draft|note)\s+(?:is|was|serves as|constitutes)\s+(?:a |an )?[^.!?\n]{0,140}?(?:revision (?:proposal|draft|suggestions?)|draft|working document|supporting document|companion (?:note|document)|preparatory (?:material|document)|pre-read(?:ing)? material|response to (?:feedback|comments?)|basis for)\b[^.!?\n]{0,100}[.!?]?$/iu,
  },
  {
    id: 'source-mapping-zh',
    category: 'document-positioning',
    message: '成稿字段来源/数据拼装说明',
    pattern: /^(?:[^。！？\n]{2,55}?、[^。！？\n]{2,55}?)(?:等)?(?:内容|数据|信息|名称|数值|参数|类型|型式|形式|口径|字段)?(?:取自|摘自|引自|整理自|摘编自|汇总自|改编自|改写自)[^。！？\n]{3,150}[。！？]?$/u,
  },
  {
    id: 'pre-submission-consistency-zh',
    category: 'document-positioning',
    message: '提交/发布前的内部核对与口径统一事项',
    pattern: /^(?:(?:正式|最终|对外|定稿|提交|申报|发布|报批|送审|外发)?(?:提交|申报|发布|报批|送审|定稿|外发|交付)(?:前|之前)[，,]?\s*)(?=[^。！？\n]{0,180}(?:口径|定义|公差|数据源|版本|表述|命名|名称|编号|规格|清单|表格|模板|文件|材料|附录|标签|说明书))[^。！？\n]{2,180}?(?:应|需|须|要|请|建议)[^。！？\n]{0,140}?(?:共同确认|确认|核对|检查|审核|会签|统一|保持一致|同一数据源|更新|补充|完善|修订)[^。！？\n]{0,100}[。！？]?$/u,
  },
  {
    id: 'pre-submission-consistency-en',
    category: 'document-positioning',
    message: 'Pre-submission internal consistency action',
    pattern: /^before (?:formal )?(?:submission|publication|release|delivery|sign-off)\b[^.!?\n]{0,160}?(?:wording|definitions?|tolerances?|data sources?|version|content|parameters?|specifications?|names?|numbers?|tables?|templates?)[^.!?\n]{0,160}?\b(?:should|must|needs? to|please|is required to)\b[^.!?\n]{0,80}?\b(?:confirm|check|review|align|agree|unify|keep consistent|use the same source|update|complete|revise)\b[^.!?\n]{0,80}[.!?]?$/iu,
  },
  {
    id: 'doc-header-meta-zh',
    category: 'document-positioning',
    message: '对应反馈/核对依据等编制过程抬头',
    pattern: /^(?:对应反馈|对应问题|对应意见|反馈事项|反馈来源|反馈内容|修订依据|编制依据|核对依据|编写依据|起草依据|依据文件|参考依据|文件定位|文件用途|文档定位|文档用途|修订记录|修改记录|变更记录|版本记录|编制说明)\s*[：:][^。！？\n]*[。！？]?$/u,
  },
  {
    id: 'doc-header-meta-en',
    category: 'document-positioning',
    message: 'Feedback/basis/process header metadata',
    pattern: /^(?:feedback addressed|response to (?:feedback|comments?)|basis for (?:review|preparation)|prepared (?:by|for|on)|document status|document positioning|purpose of this document|revision history|change log|revision notes|preparation notes)\s*[:\-–—].*$/iu,
  },
  {
    id: 'meta-heading-zh',
    category: 'meta-heading',
    message: '过程说明类小标题',
    pattern: /^(?:#{1,6}\s*)?(?:[【\[（(]\s*)?(?:AI\s*(?:生成)?(?:说明|提示|声明|使用提示)|生成说明|交付说明|文件说明|交付前说明|使用提示|使用说明|使用方法|操作说明|操作指引|操作步骤|编辑说明|编辑提示|阅读说明|下载说明|内容说明（给读者）|修改说明|审核提示|校对提示|版本说明|备注（给读者）|附：使用提示|附：编辑说明|文件定位|文档定位|本文定位|文件用途|文档用途|编制说明|编写说明|修订说明|起草说明|拟稿说明|编写依据|修订依据|起草依据|修订记录|版本记录|变更记录|修改记录)(?:\s*[】\]）)])?\s*[：:]?$/iu,
  },
  {
    id: 'meta-heading-en',
    category: 'meta-heading',
    message: 'Process/usage heading',
    pattern: /^(?:how to use(?: this (?:file|document|template|report|presentation|workbook))?|usage (?:notes|guide|instructions)|editing (?:notes|instructions|tips)|delivery notes|generation notes|ai (?:notice|disclosure|usage notes|generation notes)|notes for the reader|instructions for use|document notes|draft notes|document positioning|document purpose|purpose of this document|preparation notes|revision notes|editorial notes|compiler'?s note|source notes|basis for preparation)\s*[:\-–—]?$/iu,
  },
]

/**
 * 句首过程状语：只削掉状语，保留它后面的业务内容。
 * 例：“根据您提供的资料，2025 年营收增长 18%。”→“2025 年营收增长 18%。”
 */
export const PREFIX_RULES = [
  {
    id: 'prefix-request-zh',
    category: 'meta-commentary',
    message: '“根据您的要求/资料”类过程状语',
    pattern: /^(?:根据|按照|依据|基于|结合)\s*(?:您|你|用户|读者)\s*(?:提供|给出|上传|发送|分享|提交)?\s*的\s*(?:资料|材料|需求|要求|信息|数据|内容|提纲|草稿|思路|背景|安排|指示|反馈|意见)\s*[，,：:]\s*/u,
  },
  {
    id: 'prefix-purpose-zh',
    category: 'meta-commentary',
    message: '“为了满足您的要求”类目的状语',
    pattern: /^(?:为了|为)\s*(?:满足|响应|方便|符合|达成|完成)\s*(?:您|你|用户|读者|甲方|领导)?\s*的?\s*(?:要求|需求|请求|阅读|使用|需要|期待|目标|任务)\s*[，,：:]\s*/u,
  },
  {
    id: 'prefix-request-en',
    category: 'meta-commentary',
    message: '"As requested / based on what you provided"',
    pattern: /^(?:as (?:requested|you requested|instructed|discussed)|per your (?:request|instructions|requirements)|based on (?:the )?(?:information|materials?|data|details|notes) you (?:provided|supplied|shared))\s*[,:\-–—]\s*/iu,
  },
  {
    id: 'prefix-purpose-en',
    category: 'meta-commentary',
    message: '"To meet your requirements"',
    pattern: /^(?:to (?:meet|address|fulfill|fulfil|match)\s+your\s+(?:requirements?|needs?|request|expectations?)|in order to (?:meet|address)\s+your\s+(?:requirements?|needs?))\s*[,:\-–—]\s*/iu,
  },
]

/**
 * 占位符 / 未完成标记。命中后不删原文，只作为交付阻断项。
 * 注意：技术文档中作为概念讨论的“占位符”不命中，必须带括号、冒号或填写动作。
 */
export const PLACEHOLDER_RULES = [
  {
    id: 'placeholder-bracketed-zh',
    category: 'placeholder',
    message: '未填写的方括号/圆括号占位',
    pattern: /(?:【|\[|（|\()\s*(?:(?:此处|这里|本处|在此处?)\s*)?(?:请|建议)?\s*(?:填写|补充|填入|添加|粘贴|插入|替换为?|删除本(?:提示|段|行)?|待补充?|待填写|待填入|待定|请填|请补|可选填)[^】\]）)\n]{0,55}?(?:】|\]|）|\))/u,
  },
  {
    id: 'placeholder-action-zh',
    category: 'placeholder',
    message: '要求读者自行填写的占位提示',
    pattern: /(?:此处|这里|本处)\s*(?:请)?(?:插入|填写|补充|填入|添加|粘贴|替换为?)[^。！？\n]{0,35}|(?:请自行|请手动|请您自行|请你自行)\s*(?:填写|补充|添加|替换|完善|修改)[^。！？\n]{0,30}|(?:请按|请根据)(?:实际|具体)(?:情况|需求)?\s*(?:填写|填入|补充|修改|替换)[^。！？\n]{0,30}|(?:请|需要)(?:替换|填写|补充|填入)为?\s*(?:实际|真实|具体|您的|你的)[^。！？\n]{0,26}|(?:待补充|待填写|待填入|尚未填写|尚未补充|未填写|未补充)(?=$|[\s。！？，,；;）)】\]])|(?:^|[\s（(【\[])(?:待确认|待定|待更新|待完善)(?=$|[\s。！？）)】\]])/u,
  },
  {
    id: 'placeholder-token',
    category: 'placeholder',
    message: 'TODO/TBD 等未完成标记',
    pattern: /(?:^|[\s（(【\[])(?:TODO|TBD|FIXME|WIP)(?=$|[\s：:。！？，,；;）)】\]])|(?:Lorem ipsum dolor sit amet)|(?:占位符\s*[：:]|（占位符）|\(占位符\)|placeholder\s*(?:text|content|here)|XXX\s*(?:请替换|替换为|填写|填入)|(?<![A-Za-z])(?:insert|add|enter)\s+(?:your|the)\s+(?:name|company|title|logo|date|text|content|details?)\s+here\b|\[(?:insert|your|name|date|company|title)[^\]\n]{0,40}\]|to be (?:completed|confirmed|determined|added|filled in)|coming soon)/iu,
  },
]

/**
 * 判断文本是否只是占位符/未完成标记。
 * @param {string} sentence - 已去首尾空白的句子。
 * @returns {{id:string, category:string, message:string, snippet:string}|undefined}
 */
export function matchPlaceholder(sentence) {
  const text = normalizeForMatch(sentence)
  if (text === '') return undefined
  for (const rule of PLACEHOLDER_RULES) {
    const match = rule.pattern.exec(text)
    if (match !== null) {
      return { id: rule.id, category: rule.category, message: rule.message, snippet: match[0].trim() }
    }
  }
  return undefined
}

/**
 * 强规则整句匹配。
 * @param {string} sentence - 已去首尾空白的句子（不含 Markdown 前缀）。
 * @param {{metaHeadings?:boolean}} [options] - 是否把过程说明类小标题也当作整句删除；默认否，由各格式的“孤标题”逻辑处理。
 * @returns {{id:string, category:string, message:string, snippet:string}|undefined}
 */
export function matchStrong(sentence, options = {}) {
  const text = normalizeForMatch(sentence)
  if (text === '') return undefined
  for (const rule of STRONG_RULES) {
    if (rule.category === 'meta-heading' && options.metaHeadings !== true) continue
    const match = rule.pattern.exec(text)
    if (match !== null) {
      return { id: rule.id, category: rule.category, message: rule.message, snippet: match[0].trim() }
    }
  }
  return undefined
}

/**
 * 句首过程状语匹配。
 * @param {string} sentence - 句首已去空白。
 * @returns {{id:string, category:string, message:string, snippet:string, length:number}|undefined}
 */
export function matchPrefix(sentence) {
  for (const rule of PREFIX_RULES) {
    const match = rule.pattern.exec(sentence)
    if (match !== null && match[0].length > 0) {
      return {
        id: rule.id,
        category: rule.category,
        message: rule.message,
        snippet: match[0].trim(),
        length: match[0].length,
      }
    }
  }
  return undefined
}

/** 是否是“过程说明类小标题”（不含业务型“注意事项/安全须知”）。 */
export function isMetaHeading(text) {
  const value = normalizeForMatch(String(text ?? '').replace(/^#{1,6}\s*/, ''))
  return /^(?:[【\[（(]\s*)?(?:AI\s*(?:生成)?(?:说明|提示|声明|使用提示)|生成说明|交付说明|文件说明|交付前说明|使用提示|使用说明|使用方法|操作说明|操作指引|操作步骤|编辑说明|编辑提示|阅读说明|下载说明|内容说明（给读者）|修改说明|审核提示|校对提示|版本说明|备注（给读者）|附：使用提示|附：编辑说明|文件定位|文档定位|本文定位|文件用途|文档用途|编制说明|编写说明|修订说明|起草说明|拟稿说明|编写依据|修订依据|起草依据|修订记录|版本记录|变更记录|修改记录|how to use(?: this (?:file|document|template|report|presentation|workbook))?|usage (?:notes|guide|instructions)|editing (?:notes|instructions|tips)|delivery notes|generation notes|ai (?:notice|disclosure|usage notes|generation notes)|notes for the reader|instructions for use|document notes|draft notes|document positioning|document purpose|purpose of this document|preparation notes|revision notes|editorial notes|compiler'?s note|source notes|basis for preparation)(?:\s*[】\]）)])?\s*[：:]?$/iu.test(value)
}

/**
 * 明确的“关于这份文件自身”的过程小节标题：整节默认删除。
 * 与通用的“使用说明/注意事项”不同，这些标题只可能用于交代编写过程，不是业务正文。
 * @param {string} text - 标题文字（可带 Markdown #）。
 * @returns {boolean} 是否强制按过程小节处理。
 */
export function isStrictProcessHeading(text) {
  const value = normalizeForMatch(String(text ?? '').replace(/^#{1,6}\s*/, ''))
  return /^(?:[【\[（(]\s*)?(?:文件定位|文档定位|本文定位|文件用途|文档用途|编制说明|编写说明|修订说明|起草说明|拟稿说明|编写依据|修订依据|起草依据|修订记录|版本记录|变更记录|修改记录|对应反馈|核对依据|反馈事项|反馈来源|document positioning|document purpose|purpose of this document|preparation notes|revision notes|editorial notes|compiler'?s note|source notes|basis for preparation)(?:\s*[】\]）)])?\s*[：:]?$/iu.test(value)
}

/** 清理句子首尾的悬空空格与重复标点（用于 Markdown/HTML 等整段重写）。 */
export function normalizeText(value) {
  return String(value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([，。！？；：、）】])/g, '$1')
    .replace(/([，。！？；：、（【])[ \t]+/g, '$1')
    .replace(/([，,；;]){2,}/g, '$1')
    .replace(/[，,]\s*([。！？；])/g, '$1')
    .replace(/^[，,；;：:\s]+/g, '')
    .replace(/[ \t]+$/g, '')
    .trim()
}
