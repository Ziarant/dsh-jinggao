import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { cleanHtml } from '../lib/html.js'
import { cleanMarkdown } from '../lib/markdown.js'
import { applyEdits, planText } from '../lib/plan.js'
import { inspectPdf } from '../lib/pdf.js'
import { matchStrong } from '../lib/rules.js'
import { readZip } from '../lib/zip.js'
import { collectDocuments, processFile, processFiles } from '../lib/engine.js'

const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
const TMP_ROOT = mkdtempSync(join(tmpdir(), 'jinggao-test-'))
test.after(() => {
  rmSync(TMP_ROOT, { recursive: true, force: true })
})

let tempSeq = 0
function workspace() {
  tempSeq += 1
  const dir = join(TMP_ROOT, `case-${tempSeq}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

function copyFixture(name) {
  const dir = workspace()
  const target = join(dir, name)
  copyFileSync(join(FIXTURES, name), target)
  return { dir, target }
}

function xmlText(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'g')
  return [...xml.matchAll(re)]
    .map((m) => m[1])
    .join(' ')
    .replace(/&#x([0-9a-f]+);/gi, (_whole, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_whole, dec) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
}

test('sentence planner removes process framing but preserves facts and legitimate warnings', () => {
  const input = '根据您提供的资料，2026 年营收增长 18%。本报告旨在全面总结年度经营情况。数据来源：经审计的年度报表。投资有风险，决策需谨慎。AI 技术正在改变制造业。'
  const plan = planText(input)
  const cleaned = applyEdits(input, plan.edits)
  assert.equal(cleaned, '2026 年营收增长 18%。数据来源：经审计的年度报表。投资有风险，决策需谨慎。AI 技术正在改变制造业。')
  assert.deepEqual([...new Set(plan.findings.map((f) => f.code))], ['prefix-request-zh', 'purpose-narration-zh'])
  assert.equal(matchStrong('请打开设备电源并按启动键。'), undefined)
  assert.equal(matchStrong('本报告分析 2025 年市场情况。'), undefined)
  assert.equal(matchStrong('As requested, the revenue grew 18%.'), undefined)
})

test('placeholder classifier blocks real gaps without flagging narrative mentions', () => {
  const narrative = '客户反馈中提到的“待补充”事项已关闭，复核记录已归档。'
  assert.equal(planText(narrative).findings.some((f) => f.severity === 'blocker'), false)
  for (const editorialAsides of ['（建议）', '（可选）', '建议采用D×L（建议），长度单位（可选）按需列明。']) {
    assert.equal(planText(editorialAsides).findings.some((f) => f.severity === 'blocker'), false, editorialAsides)
  }
  for (const realGap of ['待补充', '项目状态：待补充', '本页数据待补充', '备注：请根据实际情况修改。', '提示：此处填写公司全称。']) {
    assert.equal(planText(realGap).findings.some((f) => f.severity === 'blocker'), true, realGap)
  }
  for (const realGap of ['（请填写公司名称）', '（待补充）', '（此处填写日期）']) {
    assert.equal(planText(realGap).findings.some((f) => f.severity === 'blocker'), true, realGap)
  }
})

test('Markdown: removes document-positioning section and preparation header without breaking pipe tables or domain hints', () => {
  const input = [
    '# 型号规格划分说明',
    '',
    '修订建议稿',
    '',
    '对应反馈：CH1.5 产品列表（预审查反馈第3条）　|　编制日期：2026年12月24日',
    '',
    '核对依据：《1.5 产品列表20261110》《2.3.1 申报产品各型号间区别》',
    '',
    '## 文件定位',
    '',
    '本文件是CH1.5产品列表前置《型号规格划分说明》的修订建议，依据现行资料中可核实的型号、规格、工作端型式、使用形式与尺寸数据编制。',
    '',
    '使用形式、工作端型式取自2.3.1《申报产品各型号间区别》，型号规格及D/L/L1数值取自20261110产品列表及3.4.2技术要求。',
    '',
    '正式提交前，规格命名口径及D05-C第二直径定义、公差应由研发、注册、质量部门共同确认，并与CH3.4.2附录A/C保持同一数据源。',
    '',
    '## 划分原则',
    '',
    '型号按组件划分。建议规格采用D×L（建议），长度单位（可选）按需列明。',
    '',
    '| 型号 | 规格 |',
    '| --- | --- |',
    '| D04-C | D×L |',
    '',
  ].join('\n')
  const result = cleanMarkdown(input)
  assert.match(result.text, /^# 型号规格划分说明\n\n## 划分原则\n\n型号按组件划分。建议规格采用D×L（建议），长度单位（可选）按需列明。\n\n\| 型号 \| 规格 \|\n\| --- \| --- \|\n\| D04-C \| D×L \|\n$/)
  assert.doesNotMatch(result.text, /修订建议稿|对应反馈|核对依据|文件定位|正式提交前|编制日期|取自2\.3\.1/)
  const codes = new Set(result.findings.filter((f) => f.severity === 'removed').map((f) => f.code))
  for (const code of ['draft-status-zh', 'doc-header-meta-zh', 'meta-heading-section', 'doc-positioning-zh', 'source-mapping-zh', 'pre-submission-consistency-zh']) {
    assert.equal(codes.has(code), true, code)
  }
  assert.equal(result.findings.some((f) => f.severity === 'blocker'), false)
})

test('Markdown: strips front matter/comment/process section/AI notice; keeps data, source and code; blocks placeholders', () => {
  const input = [
    '---',
    'title: 2026 年度经营简报',
    'author: 财务部',
    'generator: python-docx',
    'status: draft',
    '---',
    '',
    '# 2026 年度经营简报',
    '',
    '根据您提供的资料，2026 年营收为 1,280 万元，同比增长 18%。',
    '',
    '本报告旨在全面总结年度经营情况。',
    '',
    '## 使用说明',
    '',
    '您可以复制以下内容到 Word 中，根据实际情况调整。',
    '',
    '## 经营结果',
    '',
    '营收 1,280 万元，毛利率 42%。',
    '',
    '> 数据来源：经审计的 2026 年度财务报表。',
    '',
    '<!-- AI internal note: remove before sharing -->',
    '',
    '注：以上内容由AI生成，仅供参考。',
    '',
    '```js',
    '// TODO: 示例占位，代码里保持原样',
    'const revenue = 1280',
    '```',
    '',
    '### 附录',
    '',
    '- 客户续约率：91%',
    '- 待补充',
    '',
  ].join('\n')
  const result = cleanMarkdown(input)
  assert.equal(result.changed, true)
  assert.match(result.text, /title: 2026 年度经营简报/)
  assert.match(result.text, /author: 财务部/)
  assert.doesNotMatch(result.text, /generator:|status: draft/)
  assert.match(result.text, /2026 年营收为 1,280 万元，同比增长 18%。/)
  assert.doesNotMatch(result.text, /本报告旨在|使用说明|您可以复制|以上内容由AI生成|internal note/)
  assert.match(result.text, /数据来源：经审计的 2026 年度财务报表。/)
  assert.match(result.text, /TODO: 示例占位，代码里保持原样/)
  assert.match(result.text, /- 待补充/)
  const blockers = result.findings.filter((f) => f.severity === 'blocker')
  assert.equal(blockers.length, 1)
  assert.equal(blockers[0].before, '待补充')
})

test('HTML: removes generator meta, comments, empty-shell heading and residue; keeps pre/code/script and blocks TODO', () => {
  const input = '<!doctype html><html><head><meta name="generator" content="ChatGPT"><title>简报</title></head><body>'
    + '<h1>2026 年度经营简报</h1>'
    + '<p>根据您提供的资料，<strong>营收为 1,280 万元</strong>，同比增长 18%。</p>'
    + '<h2>使用说明</h2><ul><li>您可以复制以下内容到 Word 中。</li><li>请根据实际情况调整。</li></ul>'
    + '<p>营收增长主要来自企业客户续约。以上内容由AI生成，仅供参考。</p>'
    + '<p>数据来源：经审计的财务报表。</p>'
    + '<pre><code>const note = "以上内容由AI生成"; // TODO 保留在代码示例里</code></pre>'
    + '<script>const generated = "AI generated text stays in script"</script>'
    + '<!-- internal note -->'
    + '<p>TODO: add chart</p></body></html>'
  const result = cleanHtml(input)
  assert.match(result.text, /<strong>营收为 1,280 万元<\/strong>，同比增长 18%。/)
  assert.doesNotMatch(result.text, /<meta name="generator"|使用说明|<h2>|您可以复制|以上内容由AI生成，仅供参考|<!-- internal note -->/)
  assert.match(result.text, /营收增长主要来自企业客户续约。<\/p>/)
  assert.match(result.text, /数据来源：经审计的财务报表。/)
  assert.match(result.text, /<pre><code>const note = "以上内容由AI生成"; \/\/ TODO 保留在代码示例里<\/code><\/pre>/)
  assert.match(result.text, /<script>const generated = "AI generated text stays in script"<\/script>/)
  assert.match(result.text, /<p>TODO: add chart<\/p>/)
  const blocker = result.findings.find((f) => f.severity === 'blocker')
  assert.ok(blocker)
  assert.equal(blocker.code, 'placeholder-token')
})

test('HTML: removes document-positioning blocks and status/header lines, keeps domain hints and tables', () => {
  const input = '<h1>型号规格划分说明</h1>'
    + '<p>修订建议稿</p><p>对应反馈：CH1.5 产品列表（预审查反馈第3条）</p><p>核对依据：现行产品资料</p>'
    + '<h2>文件定位</h2>'
    + '<p>本文件是CH1.5产品列表前置《型号规格划分说明》的修订建议，依据现行资料中可核实的型号、规格、工作端型式、使用形式与尺寸数据编制。</p>'
    + '<p>使用形式、工作端型式取自2.3.1《申报产品各型号间区别》，型号规格及D/L/L1数值取自20261110产品列表及3.4.2技术要求。</p>'
    + '<p>正式提交前，规格命名口径及D05-C第二直径定义、公差应由研发、注册、质量部门共同确认，并与CH3.4.2附录A/C保持同一数据源。</p>'
    + '<h2>划分原则</h2><p>型号按组件划分。建议规格采用D×L（建议），长度单位（可选）按需列明。</p>'
    + '<table><tr><th>型号</th><th>规格</th></tr><tr><td>D04-C</td><td>D×L</td></tr></table>'
  const result = cleanHtml(input)
  assert.match(result.text, /<h1>型号规格划分说明<\/h1><h2>划分原则<\/h2><p>型号按组件划分。建议规格采用D×L（建议），长度单位（可选）按需列明。<\/p><table>/)
  assert.doesNotMatch(result.text, /修订建议稿|对应反馈|核对依据|文件定位|正式提交前|取自2\.3\.1/)
  const codes = new Set(result.findings.map((f) => f.code))
  for (const code of ['draft-status-zh', 'doc-header-meta-zh', 'doc-positioning-zh', 'source-mapping-zh', 'pre-submission-consistency-zh', 'orphan-meta-heading']) {
    assert.equal(codes.has(code), true, code)
  }
  assert.equal(result.findings.some((f) => f.severity === 'blocker'), false)
})

test('DOCX: cleans paragraphs and metadata, keeps bold run, backs up original, and blocks leftover placeholder', () => {
  const { dir, target } = copyFixture('dirty-docx.docx')
  const original = readFileSync(target)
  const backupDir = join(dir, 'backups')
  const report = processFile(target, { write: true, strict: true, backupDir })
  assert.equal(report.status, 'needs_review')
  assert.equal(report.blocked, true)
  assert.deepEqual(report.summary.blockers, 1)
  assert.ok(report.summary.removed >= 8)
  assert.ok(report.backupPath && existsSync(report.backupPath))
  assert.equal(Buffer.compare(readFileSync(report.backupPath), original), 0)
  const entries = new Map(readZip(readFileSync(target)).map((e) => [e.name, e.data.toString('utf8')]))
  const documentXml = entries.get('word/document.xml')
  const visible = xmlText(documentXml, 'w:t')
  assert.match(visible, /2026 年营收为 1,280 万元，同比增长 18%。/)
  assert.match(visible, /投资有风险，决策需谨慎。/)
  assert.match(visible, /数据来源：经审计的 2026 年度财务报表。/)
  assert.match(visible, /待补充/)
  assert.doesNotMatch(visible, /根据您|本报告旨在|使用说明|您可以复制|以上内容由AI生成|如需进一步修改/)
  assert.match(documentXml, /<w:r><w:rPr><w:b\/>[\s\S]*?<\/w:rPr><w:t[^>]*>1,280 万元<\/w:t><\/w:r>/)
  const core = entries.get('docProps/core.xml')
  assert.doesNotMatch(core, /python-docx|AI assistant|Generated by AI|AI-generated draft/)
  const app = entries.get('docProps/app.xml')
  assert.doesNotMatch(app, /<Application>|<AppVersion>|<Template>/)
  assert.ok(report.findings.some((f) => f.code === 'orphan-meta-heading'))
})

test('DOCX: removes a one-cell 文件定位 callout table and meta sections, keeps the data table and (建议)/(可选) prose', () => {
  const { target } = copyFixture('dirty-positioning.docx')
  const report = processFile(target, { write: true, strict: true })
  assert.equal(report.status, 'cleaned')
  assert.equal(report.blocked, false)
  assert.equal(report.summary.blockers, 0)
  const codes = new Set(report.findings.map((f) => f.code))
  assert.equal(codes.has('meta-callout-table'), true)
  assert.equal(codes.has('draft-status-zh'), true)
  assert.equal(codes.has('doc-header-meta-zh'), true)
  const entries = new Map(readZip(readFileSync(target)).map((e) => [e.name, e.data.toString('utf8')]))
  const documentXml = entries.get('word/document.xml')
  const visible = xmlText(documentXml, 'w:t')
  assert.match(visible, /一、划分原则/)
  assert.match(visible, /现行产品由8类组件构成，共10个型号、65个规格。/)
  assert.match(visible, /1\.3 规格书写规则建议/)
  assert.match(visible, /建议规格列统一采用“D×L”（建议），长度单位（可选）按需列明。/)
  assert.match(visible, /结论：型号与规格按本说明划分。/)
  assert.doesNotMatch(visible, /修订建议稿|对应反馈|核对依据|文件定位|编制说明|正式提交前|取自2\.3\.1|本文件是CH1\.5/)
  const tableCount = (documentXml.match(/<w:tbl>/g) ?? []).length + (documentXml.match(/<w:tbl\s/g) ?? []).length
  assert.equal(tableCount, 1, 'only the real model/spec data table should remain')
  assert.match(visible, /D04-C/)
  assert.match(visible, /D×L/)
})

test('PPTX: cleans slide text and metadata, preserves zip integrity, and blocks notes + placeholder', () => {
  const { target } = copyFixture('dirty-pptx.pptx')
  const report = processFile(target, { write: true, strict: true })
  assert.equal(report.status, 'needs_review')
  const codes = report.findings.filter((f) => f.severity === 'blocker').map((f) => f.code)
  assert.ok(codes.includes('speaker-notes'))
  assert.ok(codes.includes('placeholder-action-zh'))
  const entries = new Map(readZip(readFileSync(target)).map((e) => [e.name, e.data.toString('utf8')]))
  const slide1 = xmlText(entries.get('ppt/slides/slide1.xml'), 'a:t')
  assert.match(slide1, /营收 1,280 万元/)
  assert.match(slide1, /数据来源：经审计的财务报表。/)
  assert.doesNotMatch(slide1, /根据您|以上内容由AI生成/)
  const slide2 = xmlText(entries.get('ppt/slides/slide2.xml'), 'a:t')
  assert.match(slide2, /毛利率 42%/)
  assert.match(slide2, /待补充/)
  assert.doesNotMatch(entries.get('docProps/core.xml'), /python-pptx|generated using python-pptx/)
  assert.match(entries.get('ppt/notesSlides/notesSlide1.xml'), /内部备注/)
})

test('XLSX: cleans shared strings and namespaced core properties; hidden worksheet blocks delivery', () => {
  const { target } = copyFixture('dirty-xlsx.xlsx')
  const report = processFile(target, { write: true, strict: true })
  assert.equal(report.status, 'needs_review')
  assert.ok(report.summary.blockers >= 2)
  const entries = new Map(readZip(readFileSync(target)).map((e) => [e.name, e.data.toString('utf8')]))
  // openpyxl 将文本写为 inlineStr；验证工作表里的 <is><t> 也被清理。
  const inline = xmlText(entries.get('xl/worksheets/sheet1.xml'), 't')
  assert.match(inline, /经审计的 2026 年度财务报表。/)
  assert.doesNotMatch(inline, /以上内容由AI生成|您可以复制/)
  const core = entries.get('docProps/core.xml')
  const creator = /<dc:creator(?:\s[^>]*)?>([\s\S]*?)<\/dc:creator>/.exec(core)
  assert.ok(creator)
  assert.equal(creator[1], '')
  assert.equal(existsSync(join(FIXTURES, 'dirty-xlsx.xlsx')), true)

  // XlsxWriter 使用 sharedStrings；单独验证共享字符串路径与作者元数据。
  const sharedFixture = copyFixture('dirty-xlsx-shared.xlsx')
  const sharedReport = processFile(sharedFixture.target, { write: true, strict: true })
  assert.equal(sharedReport.status, 'cleaned')
  assert.equal(sharedReport.blocked, false)
  const sharedEntries = new Map(readZip(readFileSync(sharedFixture.target)).map((e) => [e.name, e.data.toString('utf8')]))
  assert.ok(sharedEntries.has('xl/sharedStrings.xml'))
  const shared = xmlText(sharedEntries.get('xl/sharedStrings.xml'), 't')
  assert.match(shared, /经审计的 2026 年度财务报表。/)
  assert.doesNotMatch(shared, /以上内容由AI生成|您可以复制/)
  assert.doesNotMatch(sharedEntries.get('docProps/core.xml'), /AI Report Generator|Generated by AI/)

  const hidden = copyFixture('hidden-sheet.xlsx')
  const hiddenReport = processFile(hidden.target, { write: true, strict: true })
  assert.equal(hiddenReport.status, 'needs_review')
  assert.ok(hiddenReport.findings.some((f) => f.code === 'hidden-sheets' && f.severity === 'blocker'))
})

test('strict=false downgrades internal notes/hidden sheets to warnings', () => {
  const hidden = copyFixture('hidden-sheet.xlsx')
  const report = processFile(hidden.target, { write: true, strict: false })
  assert.notEqual(report.status, 'needs_review')
  assert.equal(report.blocked, false)
  assert.equal(report.summary.blockers, 0)
  assert.ok(report.findings.some((f) => f.code === 'hidden-sheets' && f.severity === 'warning'))
})

function makePdf(contentLines, options = {}) {
  const content = contentLines.length === 0
    ? ''
    : `BT /F1 12 Tf 72 720 Td ${contentLines.map((line, i) => `${i === 0 ? '' : '0 -20 Td '}(${line}) Tj`).join(' ')} ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    options.info ?? '<< /Title (Quarterly report) >>',
  ]
  let pdf = '%PDF-1.4\n'
  objects.forEach((object, index) => {
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  pdf += 'trailer\n<< /Root 1 0 R /Info 6 0 R >>\n%%EOF\n'
  return Buffer.from(pdf, 'latin1')
}

test('PDF: audits text and Info metadata, never rewrites bytes; clean and unverified PDFs are distinguished', () => {
  const dir = workspace()
  const dirty = join(dir, 'dirty.pdf')
  const dirtyBytes = makePdf([
    'Our revenue was 12.8 million yuan.',
    'This document was generated by AI. Please review and edit as needed.',
    'Data source: audited financial statements.',
  ], { info: '<< /Producer (ChatGPT) /Title (Quarterly report) >>' })
  writeFileSync(dirty, dirtyBytes)
  const report = processFile(dirty, { write: true, strict: true })
  assert.equal(report.status, 'needs_review')
  const codes = report.findings.filter((f) => f.severity === 'blocker').map((f) => f.code)
  assert.ok(codes.includes('pdf-ai-metadata'))
  assert.ok(codes.includes('pdf-residue'))
  assert.equal(Buffer.compare(readFileSync(dirty), dirtyBytes), 0)

  const clean = join(dir, 'clean.pdf')
  writeFileSync(clean, makePdf(['Revenue was 12.8 million yuan.', 'Data source: audited financial statements.']))
  const cleanReport = processFile(clean, { write: true, strict: true })
  assert.equal(cleanReport.status, 'pass')
  assert.equal(cleanReport.blocked, false)

  const unverified = join(dir, 'no-pages.pdf')
  writeFileSync(unverified, '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n')
  const unverifiedReport = processFile(unverified, { write: true, strict: true })
  assert.equal(unverifiedReport.status, 'unverified')
  assert.equal(unverifiedReport.blocked, false)
  assert.ok(unverifiedReport.findings.some((f) => f.code === 'pdf-unverified'))
  assert.equal(inspectPdf(makePdf(['Plain audit sentence.'])).unverified, false)
})

test('batch processing, relative unsupported skipping, and directory collection ignore build trees', () => {
  const dir = workspace()
  const md = join(dir, 'public.md')
  writeFileSync(md, '# 结论\n\n以上内容由AI生成，仅供参考。\n\n营收 100 万元。\n', 'utf8')
  const skipped = join(dir, 'notes.txt')
  writeFileSync(skipped, '以上内容由AI生成，仅供参考。\n', 'utf8')
  const nested = join(dir, 'docs')
  const ignored = join(dir, 'node_modules')
  mkdirSync(nested)
  mkdirSync(ignored)
  writeFileSync(join(nested, 'index.html'), '<h1>结论</h1><p>营收 100 万元。</p>', 'utf8')
  writeFileSync(join(ignored, 'ignored.md'), '# ignored', 'utf8')
  const collected = collectDocuments(dir)
  assert.equal(collected.includes(md), true)
  assert.equal(collected.includes(join(nested, 'index.html')), true)
  assert.equal(collected.some((p) => p.includes('node_modules')), false)
  assert.equal(collected.includes(skipped), false)
  const batch = processFiles([md, skipped, join(dir, 'missing.docx')], { write: true, strict: true })
  assert.equal(batch.files.length, 3)
  assert.equal(batch.files[0].status, 'cleaned')
  assert.equal(batch.files[1].status, 'skipped')
  assert.equal(batch.files[2].status, 'needs_review')
  assert.equal(batch.ok, false)
  assert.match(readFileSync(md, 'utf8'), /^# 结论\n\n营收 100 万元。\n$/)
})
