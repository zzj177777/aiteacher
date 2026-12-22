import {useEffect, useRef, useState, type ChangeEvent} from 'react';
import {ArrowDown, ArrowLeft, ArrowUp, Copy, Crop, Download, FileImage, ScanText, Trash2, Upload} from 'lucide-react';
import ExamRegionOcr from './ExamRegionOcr';
import {examOcrError, requestExamOcr} from './examOcrRequest';
import './exam-ocr.css';

type Engine = {id: string; label: string; available: boolean; cloud: boolean};
type PageResult = {text?: string; error?: string; warning?: string};
type Page = {id: string; file: File; results: Record<string, PageResult | undefined>};

const imageTypes = ['image/jpeg', 'image/png', 'image/webp'];
const maxBytes = 12 * 1024 * 1024;
const maxPages = 12;

export default function ExamOcr() {
  const [pages, setPages] = useState<Page[]>([]);
  const [engines, setEngines] = useState<Engine[]>([]);
  const [engine, setEngine] = useState('vision');
  const [engineError, setEngineError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [preview, setPreview] = useState('');
  const [workingOn, setWorkingOn] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cropOpen, setCropOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const transcriptInput = useRef<HTMLTextAreaElement>(null);
  const selection = useRef<{start: number; end: number} | null>(null);
  const running = useRef<AbortController | null>(null);
  const activeIndex = pages.findIndex(page => page.id === selectedId);
  const active = pages[activeIndex];
  const file = active?.file;
  const selectedEngine = engines.find(item => item.id === engine);
  const activeResult = active?.results[engine];
  const pending = pages.filter(page => page.results[engine]?.text === undefined);
  const completed = pages.length - pending.length;
  const needsReview = pages.filter(page => page.results[engine]?.warning).length;
  const transcript = pages.map((page, index) => {
    const text = page.results[engine]?.text?.trim();
    return text && pages.length > 1 ? `第 ${index + 1} 页\n\n${text}` : text;
  }).filter(Boolean).join('\n\n');

  useEffect(() => {
    const controller = new AbortController();
    async function loadEngines() {
      try {
        const response = await fetch('/api/exam-ocr/engines', {signal: controller.signal});
        if (!response.ok) throw new Error();
        setEngines(await response.json() as Engine[]);
      } catch {
        if (!controller.signal.aborted) setEngineError('无法读取识别引擎，请刷新页面重试。');
      }
    }
    void loadEngines();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => () => running.current?.abort(), []);

  function addFiles(files: File[]) {
    if (running.current) return;
    const valid = files.filter(item => imageTypes.includes(item.type) && item.size > 0 && item.size <= maxBytes);
    const added = valid.slice(0, maxPages - pages.length).map(item => ({
      id: crypto.randomUUID(), file: item, results: {},
    }));
    setError(valid.length !== files.length
      ? '有图片未添加。请选择 12 MB 以内的 JPG、PNG 或 WebP。'
      : added.length < valid.length ? '一次最多可以添加 12 张图片。' : '');
    setNotice('');
    if (!added.length) return;
    setPages(current => [...current, ...added]);
    if (!active) setSelectedId(added[0].id);
  }

  function onChoose(event: ChangeEvent<HTMLInputElement>) {
    addFiles(Array.from(event.target.files ?? []));
    event.target.value = '';
  }

  function movePage(offset: number) {
    const reordered = [...pages];
    const nextIndex = activeIndex + offset;
    if (!active || nextIndex < 0 || nextIndex >= pages.length) return;
    reordered.splice(activeIndex, 1);
    reordered.splice(nextIndex, 0, active);
    setPages(reordered);
  }

  function removePage() {
    if (!active) return;
    const remaining = pages.filter(page => page.id !== active.id);
    setSelectedId(remaining[Math.min(activeIndex, remaining.length - 1)]?.id ?? '');
    setPages(remaining);
    setNotice('');
  }

  function updateResult(id: string, engineId: string, result: PageResult) {
    setPages(current => current.map(page => page.id === id
      ? {...page, results: {...page.results, [engineId]: result}}
      : page));
  }

  async function recognize(targets: Page[]) {
    if (running.current || !selectedEngine?.available || !targets.length) return;
    const controller = new AbortController();
    running.current = controller;
    setError('');
    setNotice('');
    try {
      for (const page of targets) {
        setWorkingOn(page.id);
        const previous = page.results[engine];
        updateResult(page.id, engine, {...previous, error: undefined});
        try {
          const result = await requestExamOcr(page.file, engine, controller.signal);
          updateResult(page.id, engine, result);
        } catch (failure) {
          if (controller.signal.aborted) break;
          updateResult(page.id, engine, {...previous, error: examOcrError(failure)});
        }
      }
    } finally {
      running.current = null;
      if (!controller.signal.aborted) setWorkingOn('');
    }
  }

  function openCrop() {
    if (running.current || !selectedEngine?.available) return;
    const input = transcriptInput.current;
    selection.current = input && input.selectionStart < input.selectionEnd
      ? {start: input.selectionStart, end: input.selectionEnd} : null;
    setCropOpen(true);
  }

  function replaceSelection(text: string) {
    const bounds = selection.current;
    if (!active || !bounds || activeResult?.text === undefined) return;
    const current = activeResult.text;
    updateResult(active.id, engine, {
      ...activeResult,
      text: current.slice(0, bounds.start) + text + current.slice(bounds.end),
    });
    setCropOpen(false);
    setNotice('已替换正文中选中的文字。');
  }

  async function copyTranscript() {
    try {
      await navigator.clipboard.writeText(transcript);
      setNotice('已复制试卷文字。');
    } catch {
      setNotice('无法访问剪贴板，可以下载文字文件。');
    }
  }

  function downloadTranscript() {
    const url = URL.createObjectURL(new Blob([transcript], {type: 'text/plain;charset=utf-8'}));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = '试卷文字.txt';
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <main className="exam-ocr">
    <a className="exam-ocr-back" href="/"><ArrowLeft size={17}/>课程中心</a>
    <header className="exam-ocr-heading">
      <div>
        <h1>试卷识别</h1>
        <p>上传试卷照片，按页核对原图与识别文字。</p>
      </div>

    </header>
    <div className="exam-engine">
      <label htmlFor="exam-engine">识别引擎</label>
      <select id="exam-engine" value={engine} disabled={!!workingOn || !engines.length}
        onChange={event => {setEngine(event.target.value); setNotice('');}}>
        {!engines.length && <option value="vision">正在读取引擎…</option>}
        {engines.map(item => <option key={item.id} value={item.id}>
          {item.label}{item.available ? '' : item.cloud ? '（待配置）' : '（当前系统不可用）'}
        </option>)}
      </select>
      <p className="exam-engine-note">
        {selectedEngine?.cloud
          ? '点击识别后，选中的图片会发送给该云服务，可能产生费用。'
          : 'Apple Vision 在本机识别。'}
        {selectedEngine?.cloud && !selectedEngine.available ? ' 请先在服务端配置密钥。' : ''}
      </p>
    </div>
    {engineError && <p className="exam-error" role="alert">{engineError}</p>}
    <input ref={input} type="file" accept={imageTypes.join(',')} multiple hidden onChange={onChoose}/>
    {!pages.length ? <div className="exam-upload"
      onDragOver={event => event.preventDefault()}
      onDrop={event => {event.preventDefault(); addFiles(Array.from(event.dataTransfer.files));}}>
      <FileImage aria-hidden="true" size={36} strokeWidth={1.4}/>
      <h2>添加试卷图片</h2>
      <p>把图片拖到这里，或从设备选择。支持 JPG、PNG、WebP，每张最多 12 MB。</p>
      <button className="exam-primary" onClick={() => input.current?.click()}><Upload size={16}/>选择图片</button>
    </div> : <>
      <div className="exam-toolbar">
        <div className="exam-actions">
          <button disabled={!!workingOn || pages.length >= maxPages} onClick={() => input.current?.click()}><Upload size={16}/>添加图片</button>
          <button className="exam-primary" disabled={!!workingOn || !selectedEngine?.available || !pending.length}
            onClick={() => void recognize(pending)}>
            <ScanText size={18}/>{workingOn ? '识别中…' : '识别未完成页'}
          </button>
          <span role="status">已识别 {completed} / {pages.length} 页{needsReview > 0 && ` · ${needsReview} 页待核对`}</span>
        </div>
        <div className="exam-actions">
          <button disabled={!transcript} onClick={() => void copyTranscript()}><Copy size={15}/>复制文字</button>
          <button disabled={!transcript} onClick={downloadTranscript}><Download size={16}/>下载 TXT</button>
        </div>
      </div>
      <nav className="exam-pages" aria-label="试卷页码">
        {pages.map((page, index) => <button key={page.id} title={page.file.name} aria-pressed={selectedId === page.id}
          onClick={() => setSelectedId(page.id)}>
          第 {index + 1} 页{page.results[engine]?.error ? ' · 待重试' : page.results[engine]?.warning ? ' · 待核对' : ''}
        </button>)}
      </nav>
      {active && <div className="exam-comparison">
        <section className="exam-panel" aria-labelledby="exam-preview-heading">
          <header><h2 id="exam-preview-heading">原图</h2>
            <div className="exam-actions">
              <button disabled={!!workingOn || !selectedEngine?.available || !preview} onClick={openCrop}><Crop size={16}/>局部识别</button>
              <button title="向前移动" aria-label="向前移动当前页" disabled={!!workingOn || activeIndex === 0} onClick={() => movePage(-1)}><ArrowUp size={17}/></button>
              <button title="向后移动" aria-label="向后移动当前页" disabled={!!workingOn || activeIndex === pages.length - 1} onClick={() => movePage(1)}><ArrowDown size={17}/></button>
              <button title="移除" aria-label="移除当前页" disabled={!!workingOn} onClick={removePage}><Trash2 size={17}/></button>
            </div>
          </header>
          <div className="exam-preview">{preview && <img src={preview} alt={`原图第 ${activeIndex + 1} 页`}/>}</div>
        </section>
        <section className="exam-panel" aria-labelledby="exam-text-heading">
          <header><h2 id="exam-text-heading">识别文字</h2>
            {(activeResult?.text === undefined || activeResult.warning) && <button disabled={!!workingOn || !selectedEngine?.available} onClick={() => void recognize([active])}>
              {activeResult?.text !== undefined ? '重新识别本页' : activeResult?.error ? '重试本页' : '识别本页'}
            </button>}
          </header>
          {activeResult?.error && <p className="exam-error" role="alert">{activeResult.error}</p>}
          {activeResult?.warning && <p className="exam-error" role="status">
            {activeResult.warning} 可在原图上框选缺漏的题目，进行局部识别。
          </p>}
          <textarea ref={transcriptInput} aria-labelledby="exam-text-heading" value={activeResult?.text ?? ''} disabled={activeResult?.text === undefined || workingOn === active.id}
            onChange={event => updateResult(active.id, engine, {...activeResult, text: event.target.value})}
            placeholder={workingOn === active.id ? '正在读取这页试卷…' : '识别后，文字将在这里显示。'}/>
          <p className="exam-hint">可直接修改文字。选中错读的正文后打开「局部识别」，可用局部结果替换选中文字。</p>
        </section>
      </div>}
    </>}
    {cropOpen && selectedEngine && preview && <ExamRegionOcr imageUrl={preview} engine={engine}
      engineLabel={selectedEngine.label} cloud={selectedEngine.cloud} onClose={() => setCropOpen(false)}
      onReplace={selection.current ? replaceSelection : undefined}/>}
    {error && <p className="exam-error" role="alert">{error}</p>}
    {notice && <p className="exam-hint" role="status">{notice}</p>}
  </main>;
}
