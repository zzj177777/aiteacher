import {useEffect, useRef, useState, type PointerEvent} from 'react';
import {Copy, ScanText, X} from 'lucide-react';
import {examOcrError, requestExamOcr} from './examOcrRequest';

type Point = {x: number; y: number};
type Region = Point & {width: number; height: number};

function imagePoint(event: PointerEvent<HTMLElement>): Point {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
    y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)),
  };
}

function selectedRegion(start: Point, end: Point): Region {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y),
  };
}

async function cropImage(image: HTMLImageElement, region: Region) {
  const left = Math.floor(region.x * image.naturalWidth);
  const top = Math.floor(region.y * image.naturalHeight);
  const width = Math.min(image.naturalWidth, Math.ceil((region.x + region.width) * image.naturalWidth)) - left;
  const height = Math.min(image.naturalHeight, Math.ceil((region.y + region.height) * image.naturalHeight)) - top;
  if (width < 20 || height < 20) throw new Error('请框住一段完整文字或算式。');

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('浏览器无法裁切这张图片。');
  context.drawImage(image, left, top, width, height, 0, 0, width, height);
  const imageBlob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!imageBlob || imageBlob.size > 12 * 1024 * 1024) {
    throw new Error('这块区域太大，请缩小选区后再识别。');
  }
  return imageBlob;
}

export default function ExamRegionOcr({
  imageUrl, engine, engineLabel, cloud, onClose, onReplace,
}: {
  imageUrl: string;
  engine: string;
  engineLabel: string;
  cloud: boolean;
  onClose: () => void;
  onReplace?: (text: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const drag = useRef<{pointer: number; start: Point} | null>(null);
  const request = useRef<AbortController | null>(null);
  const [region, setRegion] = useState<Region | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{text: string; warning?: string} | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    return () => request.current?.abort();
  }, []);

  function selectRegion(next: Region | null) {
    setRegion(next);
    setResult(null);
    setCopied(false);
    setError('');
  }

  function startSelection(event: PointerEvent<HTMLDivElement>) {
    if (busy || drag.current || event.button !== 0 || !image.current?.naturalWidth) return;
    const start = imagePoint(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {pointer: event.pointerId, start};
    setDragging(true);
    selectRegion(selectedRegion(start, start));
  }

  function updateSelection(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer === event.pointerId) {
      setRegion(selectedRegion(drag.current.start, imagePoint(event)));
    }
  }

  function finishSelection(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    const next = selectedRegion(drag.current.start, imagePoint(event));
    drag.current = null;
    setDragging(false);
    selectRegion(next.width >= .01 && next.height >= .01 ? next : null);
  }

  async function recognizeRegion() {
    if (!image.current || !region || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    setCopied(false);
    try {
      const crop = await cropImage(image.current, region);
      if (controller.signal.aborted) return;
      const next = await requestExamOcr(crop, engine, controller.signal);
      if (!controller.signal.aborted) setResult(next);
    } catch (failure) {
      if (!controller.signal.aborted) setError(examOcrError(failure));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function copyResult() {
    if (!result?.text.trim()) return;
    try {
      await navigator.clipboard.writeText(result.text);
      setCopied(true);
      setError('');
    } catch {
      setError('无法访问剪贴板，请选中文字后手动复制。');
    }
  }

  return <dialog className="exam-region-dialog" ref={dialog} aria-labelledby="exam-region-title" onCancel={onClose}>
    <header>
      <h2 id="exam-region-title">局部识别</h2>
      <button type="button" aria-label="关闭局部识别" onClick={onClose}><X size={18}/></button>
    </header>
    <p className="exam-region-instructions">
      在原图上拖动框住题目或作答。{cloud ? `仅选中的区域会发送给 ${engineLabel}，按一次识别计费。` : '选中的区域在本机识别。'}
    </p>
    <div className="exam-region-stage">
      <div className="exam-region-image" onPointerDown={startSelection} onPointerMove={updateSelection}
        onPointerUp={finishSelection} onPointerCancel={event => {
          if (drag.current?.pointer !== event.pointerId) return;
          drag.current = null;
          setDragging(false);
          selectRegion(null);
        }}>
        <img ref={image} src={imageUrl} alt="用于框选的试卷原图" draggable={false}/>
        {region && <span className="exam-region-selection" aria-hidden="true"
          style={{left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.width * 100}%`, height: `${region.height * 100}%`}}/>}
      </div>
    </div>
    <div className="exam-actions exam-region-actions">
      <button type="button" disabled={busy} onClick={() => selectRegion({x: 0, y: 0, width: 1, height: .5})}>选上半页</button>
      <button type="button" disabled={busy} onClick={() => selectRegion({x: 0, y: .5, width: 1, height: .5})}>选下半页</button>
      <button type="button" className="exam-primary" disabled={busy || dragging || !region} onClick={() => void recognizeRegion()}>
        <ScanText size={17}/>{busy ? '识别中…' : '识别选区'}
      </button>
    </div>
    {error && <p className="exam-error" role="alert">{error}</p>}
    {result && <>
      {result.warning && <p className="exam-error" role="status">{result.warning}</p>}
      <label className="exam-region-result">
        局部识别结果
        <textarea value={result.text} onChange={event => {
          setResult({...result, text: event.target.value});
          setCopied(false);
        }}/>
      </label>
      <footer className="exam-actions">
        <button type="button" disabled={!result.text.trim()} onClick={() => void copyResult()}><Copy size={16}/>复制局部文字</button>
        {onReplace && <button type="button" disabled={!result.text.trim()} onClick={() => onReplace(result.text)}>替换正文已选文字</button>}
        {copied && <span role="status">已复制</span>}
      </footer>
    </>}
  </dialog>;
}
